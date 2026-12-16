const SEEN = 'sillage:launched';

/**
 * Fades out the launch screen from index.html once the shelf has loaded. The first launch in a
 * session lets its animation play through; later reloads only show it briefly, and reduced
 * motion skips the wait.
 */
export function hideSplash(): void {
  const el = document.getElementById('splash');
  if (!el || el.classList.contains('out')) return;
  let first = true;
  try {
    first = !sessionStorage.getItem(SEEN);
    sessionStorage.setItem(SEEN, '1');
  } catch {
    // storage blocked: treat every launch as the first
  }
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const min = reduce ? 0 : first ? 1500 : 450;
  window.setTimeout(
    () => {
      el.classList.add('out');
      window.setTimeout(() => el.remove(), 600);
    },
    Math.max(0, min - performance.now()),
  );
}
