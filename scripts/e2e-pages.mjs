// Builds the app exactly as the GitHub Pages workflow does (under /<repo>/, with the
// 404.html fallback) and runs the end-to-end suite against it.
import { copyFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const env = { ...process.env, GITHUB_PAGES: 'true', GITHUB_REPOSITORY: 'local/Sillage', E2E_BASE: '/Sillage/' };
const run = (cmd) => {
  const r = spawnSync(cmd, { stdio: 'inherit', shell: true, env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run('npx vite build');
copyFileSync('dist/index.html', 'dist/404.html');
run(`npx playwright test ${process.argv.slice(2).join(' ')}`);
