/* HOME CONCEPT (2026-09-03, DECISIONS same date): sets html.motion BEFORE
 * first paint so the choreographed elements can start hidden without a
 * flash. Off under reduced motion (the page is then the CSS-only home
 * from the same branch). Self-cancels if /js/home-motion.js never
 * reports in, so nothing can stay hidden if a script fails to load.
 * Loaded synchronously in the head from ConceptHome's head slot; the
 * operator lifted the zero-JS rule for this branch only.
 *
 * Since 2026-12-01 (accessibility part 2; DECISIONS same date) it also
 * stands down when the visitor has saved "stop animations" in the
 * accessibility menu. It runs before the menu's loader (this file is
 * synchronous, the loader is deferred), so it reads the saved choice
 * itself; and only when the loader's tag is on the page, so that
 * switching the menu off (siteConfig.accessibilityMenu) switches this
 * off with it. */
(function () {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  try {
    if (document.querySelector('script[src="/js/a11y-loader.js"]')) {
      var saved = JSON.parse(localStorage.getItem('asw-user-settings'));
      if (saved && saved.states && saved.states['stop-animations']) return;
    }
  } catch (e) {
    /* storage blocked or unreadable: carry on as before */
  }
  var h = document.documentElement;
  h.classList.add('motion');
  setTimeout(function () {
    if (!window.__ncMotionReady) h.classList.remove('motion');
  }, 4000);
})();
