/**
 * Restores natural document/window vertical scrolling immediately after any
 * modal, popup, drawer, or print preview closes without turning body or #root
 * into trapped nested scroll containers.
 */
export function restoreBodyScroll(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.height = 'auto';
  document.documentElement.style.overflowY = 'auto';
  document.documentElement.style.overflowX = 'clip';
  document.body.style.height = 'auto';
  document.body.style.overflow = '';
  document.body.style.overflowY = 'visible';
  document.body.style.overflowX = 'clip';
  document.body.style.position = '';
  const rootEl = document.getElementById('root');
  if (rootEl) {
    rootEl.style.height = 'auto';
    rootEl.style.overflow = 'visible';
  }
}
