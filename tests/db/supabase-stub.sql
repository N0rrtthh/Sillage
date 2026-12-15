-- The parts of a Supabase database the migrations rely on, for local tests:
-- the anon/authenticated roles, auth.users and auth.uid() reading the JWT claims
-- exactly the way Supabase's PostgREST sets them.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid
  language sql stable
  as $$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
