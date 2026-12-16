// Builds a local-only bundle and runs the end-to-end suite against it. Empty Supabase values
// override .env.local (variables already set win over .env files), so the tests never touch a
// real project; the tests that need cloud features mock it themselves.
import { spawnSync } from 'node:child_process';

// The perfume database points at a fake host that e2e/fixtures.ts answers.
const env = {
  ...process.env,
  VITE_SUPABASE_URL: '',
  VITE_SUPABASE_PUBLISHABLE_KEY: '',
  VITE_PERFUME_DB_URL: 'https://perfumes.e2e.test',
  VITE_PERFUME_DB_KEY: 'sb_publishable_e2e',
};
const run = (cmd) => {
  const r = spawnSync(cmd, { stdio: 'inherit', shell: true, env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run('npx vite build');
// the command goes through a shell (npx is a .cmd on Windows), so quote arguments with spaces
const quote = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
run(`npx playwright test ${process.argv.slice(2).map(quote).join(' ')}`);
