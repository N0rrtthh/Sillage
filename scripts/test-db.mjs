// Runs the database tests against a throwaway local PostgreSQL cluster.
// Needs PostgreSQL's bin folder (initdb, pg_ctl) on PATH or PG_BIN set.
// It applies a stub of Supabase's auth schema, then the real migrations.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import pg from 'pg';

const root = resolve(import.meta.dirname, '..');
const dataDir = join(root, '.pgtest', 'data');
const port = Number(process.env.PGTEST_PORT ?? 54329);
const bin = (name) => (process.env.PG_BIN ? join(process.env.PG_BIN, name) : name);

function run(cmd, args, opts = {}) {
  const r = spawnSync(bin(cmd), args, { stdio: 'inherit', shell: false, ...opts });
  if (r.error) throw r.error;
  return r.status ?? 1;
}

rmSync(join(root, '.pgtest'), { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });
const pwFile = join(root, '.pgtest', 'pw');
writeFileSync(pwFile, 'test');

if (run('initdb', ['-D', dataDir, '-U', 'postgres', '--auth=scram-sha-256', `--pwfile=${pwFile}`, '-E', 'UTF8', '--no-locale']) !== 0) {
  process.exit(1);
}
if (
  run('pg_ctl', [
    '-D',
    dataDir,
    '-o',
    `-p ${port} -c listen_addresses=127.0.0.1`,
    '-l',
    join(root, '.pgtest', 'server.log'),
    '-w',
    'start',
  ]) !== 0
) {
  process.exit(1);
}

let status = 1;
try {
  const url = `postgres://postgres:test@127.0.0.1:${port}/postgres`;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query(readFileSync(join(root, 'tests', 'db', 'supabase-stub.sql'), 'utf8'));
  const migrations = readdirSync(join(root, 'supabase', 'migrations'))
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const m of migrations) {
    await client.query(readFileSync(join(root, 'supabase', 'migrations', m), 'utf8'));
    console.log(`applied ${m}`);
  }
  await client.end();
  const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs');
  const r = spawnSync(process.execPath, [vitest, 'run', '--project', 'db'], {
    stdio: 'inherit',
    cwd: root,
    env: { ...process.env, PGTEST_URL: url },
  });
  status = r.status ?? 1;
} catch (e) {
  console.error(e);
} finally {
  run('pg_ctl', ['-D', dataDir, '-m', 'fast', '-w', 'stop']);
  if (existsSync(join(root, '.pgtest'))) rmSync(join(root, '.pgtest'), { recursive: true, force: true });
}
process.exit(status);
