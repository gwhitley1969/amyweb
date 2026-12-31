/* THE ACCESSIBILITY MENU'S LOADER (DECISIONS 2026-12-01, accessibility
 * part 2). On every page, deferred, ahead of every other script in the
 * document (BaseLayout places its tag before the head slot).
 *
 * It does three small things and fetches nothing unless it has to:
 *
 *  1. If the visitor has saved "stop animations" (by the switch or by a
 *     profile that includes it), it puts data-a11y-motion="off" on <html>
 *     before any film or motion script runs. global.css and the film
 *     scripts obey that flag.
 *  2. It swaps the corner link (a real link to /accessibility, which is
 *     what works with no script) for a button with the same class and
 *     the same inner markup.
 *  3. It loads the menu (/js/a11y-menu.js, which loads the vendored
 *     widget) when the visitor presses that button, or by itself when the
 *     visitor has a saved choice to apply. A first-time visitor who never
 *     opens the menu never downloads it.
 *
 * WHAT COUNTS AS A SAVED CHOICE. The widget keeps one item in
 * localStorage, "asw-user-settings": {lang, states, activeProfile}.
 * Opening the menu stores nothing. A switch that was turned off stays in
 * `states` as false, and text size back at 100% stays as the number 1, so
 * "the item exists" is not a choice. A choice is a profile, or any state
 * that is truthy and is not 1. A saved language alone is not one: it only
 * matters when the menu opens.
 *
 * IF IT CANNOT LOAD. A visitor's own press that fails, or that has opened
 * nothing after ten seconds, goes to /accessibility, the page the link
 * led to in the first place. A failed automatic load does nothing: the
 * page is simply the page without the saved choice. With storage blocked
 * the menu still works on the page and does not remember.
 *
 * The page and this file can be five minutes apart at the edge after a
 * release (RUNBOOK "Manual cache purge"): with no corner link on the page
 * the script stops after step 1.
 */
(function () {
  var html = document.documentElement;
  var saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('asw-user-settings'));
  } catch (e) {
    saved = null;
  }
  var states = (saved && saved.states) || {};
  var hasChoice = !!(
    saved &&
    (saved.activeProfile ||
      Object.keys(states).some(function (k) {
        return states[k] && states[k] !== 1;
      }))
  );
  if (states['stop-animations']) html.setAttribute('data-a11y-motion', 'off');

  var link = document.querySelector('a[data-a11y-launcher]');
  if (!link) return;
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = link.className;
  btn.setAttribute('data-a11y-launcher', '');
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = link.innerHTML;
  link.replaceWith(btn);

  var menu = null;
  var busy = false;
  function load(open) {
    menu = menu || import('/js/a11y-menu.js');
    return menu.then(function (m) {
      return m.start({ open: open, button: btn });
    });
  }
  function giveUp() {
    if (location.pathname.replace(/\/$/, '') !== '/accessibility') location.href = '/accessibility';
  }
  btn.addEventListener('click', function () {
    if (busy) return;
    busy = true;
    btn.setAttribute('aria-busy', 'true');
    var timer = setTimeout(giveUp, 10000);
    var done = function () {
      clearTimeout(timer);
      busy = false;
      btn.removeAttribute('aria-busy');
    };
    load(true).then(done, function () {
      done();
      menu = null; // a later press tries again instead of reusing the failure
      giveUp();
    });
  });

  if (hasChoice)
    load(false).catch(function () {
      menu = null;
    });
})();
