/**
 * The animated splash lives inline in index.html so it shows on the very first frame.
 * Fade it out once the first real screen is rendered, but never before its intro has played
 * (dots in, light sweep, wordmark), counted from the moment the splash was parsed.
 */
const INTRO_MS = 1800;
let hidden = false;

export function hideSplash(immediate = false) {
  if (hidden) return;
  const el = document.getElementById('splash');
  if (!el) return;
  hidden = true;
  const shownAt = (window as { __splashT?: number }).__splashT ?? 0;
  const wait = immediate ? 0 : Math.max(0, shownAt + INTRO_MS - performance.now());
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 500);
  }, wait);
}
