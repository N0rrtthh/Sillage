-- Sillage schema: fragrances, holdings (ownership history), wears, relations.
--
-- Sync model
--   * Clients write with upsert on (user_id, id). Rows are never hard-deleted by
--     the app; deleted_at is a tombstone so deletes reach every device.
--   * Conflicts resolve last-writer-wins on updated_at, enforced HERE: an update
--     carrying an older updated_at than the stored row is skipped, so a stale
--     device can't overwrite newer data no matter what order pushes arrive in.
--   * Every insert/update draws a fresh sync_seq. Clients pull "sync_seq > my
--     cursor", which is immune to client clock skew.
--   * Tenancy: every primary and foreign key includes user_id, and RLS limits
--     every row to auth.uid(). A child can only point at its owner's parent.

create sequence if not exists public.sync_seq as bigint;

-- ---------------------------------------------------------------- fragrances
create table public.fragrances (
  user_id        uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id             uuid        not null,
  name           text        not null check (char_length(btrim(name)) between 1 and 120),
  house          text        not null check (char_length(btrim(house)) between 1 and 120),
  concentration  text        not null check (concentration in ('extrait','parfum','edp','edt','edc','oil','other')),
  family         text                 check (family in ('floral','amber','woody','fresh','citrus','aromatic','chypre','gourmand','leather','aquatic','green','spicy','musky','fruity')),
  notes_top      text[]      not null default '{}' check (cardinality(notes_top) <= 40),
  notes_heart    text[]      not null default '{}' check (cardinality(notes_heart) <= 40),
  notes_base     text[]      not null default '{}' check (cardinality(notes_base) <= 40),
  seasons        text[]      not null default '{}' check (seasons <@ array['spring','summer','autumn','winter']),
  occasions      text[]      not null default '{}' check (occasions <@ array['daily','work','evening','date','formal','casual','sport']),
  rating         smallint             check (rating between 1 and 5),
  wishlist       boolean     not null default false,
  personal_notes text        not null default '' check (char_length(personal_notes) <= 4000),
  release_year   smallint             check (release_year between 1700 and 2100),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  sync_seq       bigint      not null default nextval('public.sync_seq'),
  primary key (user_id, id)
);
create index fragrances_pull_idx on public.fragrances (user_id, sync_seq);

-- ------------------------------------------------------------------ holdings
create table public.holdings (
  user_id       uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id            uuid        not null,
  fragrance_id  uuid        not null,
  format        text        not null check (format in ('bottle','travel','decant','sample')),
  size_ml       numeric(8,2)         check (size_ml > 0 and size_ml <= 5000),
  acquired_on   date,
  acquired_how  text        not null check (acquired_how in ('bought','gift','swap','free_sample','other')),
  price         numeric(12,2)        check (price >= 0 and price <= 1000000),
  currency      text                 check (currency ~ '^[A-Z]{3}$'),
  source        text        not null default '' check (char_length(source) <= 200),
  released_on   date,
  released_how  text                 check (released_how in ('finished','sold','gifted','swapped','lost','other')),
  notes         text        not null default '' check (char_length(notes) <= 2000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  sync_seq      bigint      not null default nextval('public.sync_seq'),
  primary key (user_id, id),
  foreign key (user_id, fragrance_id) references public.fragrances (user_id, id) on delete cascade,
  check ((released_on is null) = (released_how is null)),
  check (released_on is null or acquired_on is null or released_on >= acquired_on)
);
create index holdings_pull_idx on public.holdings (user_id, sync_seq);
create index holdings_fragrance_idx on public.holdings (user_id, fragrance_id);

-- --------------------------------------------------------------------- wears
create table public.wears (
  user_id       uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id            uuid        not null,
  fragrance_id  uuid        not null,
  worn_on       date        not null,
  occasion      text                 check (occasion in ('daily','work','evening','date','formal','casual','sport')),
  rating        smallint             check (rating between 1 and 5),
  note          text        not null default '' check (char_length(note) <= 1000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  sync_seq      bigint      not null default nextval('public.sync_seq'),
  primary key (user_id, id),
  foreign key (user_id, fragrance_id) references public.fragrances (user_id, id) on delete cascade
);
create index wears_pull_idx on public.wears (user_id, sync_seq);
create index wears_fragrance_idx on public.wears (user_id, fragrance_id, worn_on desc);

-- ----------------------------------------------------------------- relations
create table public.relations (
  user_id     uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id          uuid        not null,
  from_id     uuid        not null,
  to_id       uuid        not null,
  kind        text        not null check (kind in ('similar','layers_with','flanker_of','dupe_of','inspired_by')),
  note        text        not null default '' check (char_length(note) <= 500),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  sync_seq    bigint      not null default nextval('public.sync_seq'),
  primary key (user_id, id),
  foreign key (user_id, from_id) references public.fragrances (user_id, id) on delete cascade,
  foreign key (user_id, to_id)   references public.fragrances (user_id, id) on delete cascade,
  check (from_id <> to_id),
  -- symmetric kinds are stored with endpoints in a fixed order (see src/domain/ids.ts)
  check (kind not in ('similar','layers_with') or from_id < to_id)
);
create index relations_pull_idx on public.relations (user_id, sync_seq);
create index relations_from_idx on public.relations (user_id, from_id);
create index relations_to_idx on public.relations (user_id, to_id);

-- ------------------------------------------------------------ sync triggers
create or replace function public.sync_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A client clock far in the future must not win every conflict forever.
  if new.updated_at > now() + interval '5 minutes' then
    new.updated_at := now();
  end if;

  if tg_op = 'UPDATE' then
    -- Last writer wins: skip updates older than what we already hold.
    if new.updated_at < old.updated_at then
      return null;
    end if;
    -- Identity and history columns are immutable.
    new.user_id := old.user_id;
    new.id := old.id;
    new.created_at := old.created_at;
  end if;

  new.sync_seq := nextval('public.sync_seq');
  return new;
end;
$$;

create trigger fragrances_sync before insert or update on public.fragrances
  for each row execute function public.sync_before_write();
create trigger holdings_sync before insert or update on public.holdings
  for each row execute function public.sync_before_write();
create trigger wears_sync before insert or update on public.wears
  for each row execute function public.sync_before_write();
create trigger relations_sync before insert or update on public.relations
  for each row execute function public.sync_before_write();

-- ----------------------------------------------------- row-level security
alter table public.fragrances enable row level security;
alter table public.holdings   enable row level security;
alter table public.wears      enable row level security;
alter table public.relations  enable row level security;

do $$
declare t text;
begin
  foreach t in array array['fragrances','holdings','wears','relations'] loop
    execute format('create policy "own rows: select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: delete" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end
$$;

revoke all on sequence public.sync_seq from anon;
grant usage on sequence public.sync_seq to authenticated;
