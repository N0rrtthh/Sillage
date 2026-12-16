// Builds the app exactly as the GitHub Pages workflow does (under /<repo>/, with the
// 404.html fallback) and runs the end-to-end suite against it.
import { copyFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// Empty Supabase values override .env.local, so the tests never touch a real project.
const env = {
  ...process.env,
  GITHUB_PAGES: 'true',
  GITHUB_REPOSITORY: 'local/Sillage',
  E2E_BASE: '/Sillage/',
  VITE_SUPABASE_URL: '',
  VITE_SUPABASE_PUBLISHABLE_KEY: '',
  // the perfume database points at a fake host that e2e/fixtures.ts answers
  VITE_PERFUME_DB_URL: 'https://perfumes.e2e.test',
  VITE_PERFUME_DB_KEY: 'sb_publishable_e2e',
};
const run = (cmd) => {
  const r = spawnSync(cmd, { stdio: 'inherit', shell: true, env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run('npx vite build');
copyFileSync('dist/index.html', 'dist/404.html');
const quote = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
run(`npx playwright test ${process.argv.slice(2).map(quote).join(' ')}`);
