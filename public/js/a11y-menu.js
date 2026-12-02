/* THE ACCESSIBILITY MENU'S BRIDGE (DECISIONS 2026-12-01, accessibility
 * part 2). Loaded on demand by /js/a11y-loader.js; it loads the vendored
 * widget (public/js/vendor/sienna/, built by scripts/vendor-sienna.mjs)
 * and repairs it FROM OUTSIDE. The vendor's file is changed in two places
 * only (its font address and its cookie write); everything else it gets
 * wrong is put right here, where a reader can see it.
 *
 * WHAT THE STOCK WIDGET GETS WRONG (measured on 2.1.0, 2026-12-01):
 *  - Space does not open it; Escape does not close it; its Close, Reset
 *    and text-size controls ignore the keyboard, and the text-size
 *    controls have no accessible name.
 *  - aria-expanded and aria-pressed are written once and never updated,
 *    so a screen reader hears every switch as off.
 *  - The menu is outside every landmark and its translations carry no
 *    lang.
 *  - "Stop Animations" writes invalid CSS and stops nothing.
 *  - On load it writes an inline pixel font size on every text element
 *    of the page (238 on a treatment page), at 100% too.
 *  - It raises blocking alert() dialogs (three places, two messages).
 *  - "Page Structure" is a second dialog whose rows are mouse-only, and
 *    it scrolls to the chosen place without moving keyboard focus there.
 *  - Its own launcher and its credit line are links to another site.
 *  - Its read-aloud tool ("Screen Reader", also part of one profile)
 *    cancels every press on the page so that it can speak what was
 *    pressed, sparing only its own launcher and menu. This site shows its
 *    own launcher instead, so with the tool on that launcher, every link
 *    and every button stopped answering, on every page, and the menu
 *    could not be opened to switch the tool off (found on the live site,
 *    2026-12-02; the first release of this file missed it). It also adds
 *    a further copy of that listener at every press in the menu and
 *    never removes the older ones.
 *
 * WHAT THIS FILE DOES ABOUT EACH is marked where it is done. The site's
 * own button (AccessibilityLauncher.astro, made a <button> by the
 * loader) is the only launcher a visitor sees; the vendor's stays in the
 * page, hidden, because pressing it is how the vendor builds its menu.
 *
 * THE MENU AS A DIALOG. While it is open every other child of <body> is
 * inert, so Tab cannot reach the page behind it; past the last control
 * focus goes to the browser's own toolbar and back to the menu's first,
 * as a native dialog does. Closing removes inert from exactly the
 * elements this file marked and returns focus to the site's button.
 *
 * MOTION. The vendor's stop-animations state is mirrored to
 * data-a11y-motion on <html> (global.css stops every animation and
 * transition under it) and announced as an `ng:motion` event on
 * document, which the film scripts answer by pausing what they started.
 */
const VENDOR = '/js/vendor/sienna/sienna-accessibility-2.1.0.umd.js';
const KEY = 'asw-user-settings';
const html = document.documentElement;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

let ready = null; // the vendor loaded and repaired, once
let btn = null; // the site's launcher button
let menu = null; // .asw-menu, once the vendor has built it
let wrap = null; // its parent: the element the vendor shows and hides
let marked = []; // what this file made inert
let live = null; // the status line inside the menu
let note = ''; // a vendor alert raised before the menu existed
let lastTarget = null; // what the vendor last scrolled to
let hooked = false; // the two page-level hooks below are installed once

const states = () => {
  try {
    return (JSON.parse(localStorage.getItem(KEY)) || {}).states || {};
  } catch {
    return {};
  }
};
const calm = () => html.getAttribute('data-a11y-motion') === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Called by the loader: load once, then open or close on a press. */
export function start({ open, button }) {
  btn = button;
  // A failed load is forgotten, so a later press tries again.
  ready =
    ready ||
    boot().catch((err) => {
      ready = null;
      throw err;
    });
  return ready.then(() => {
    if (!open) return;
    if (wrap && wrap.style.display !== 'none') closeMenu();
    else openMenu();
  });
}

function boot() {
  // Before the vendor runs, because it applies saved choices as it starts:
  // (a) its alert() calls become a line of text in the menu, never a
  //     blocking dialog (a saved choice could otherwise raise one on
  //     every page load of a touch device);
  // (b) its one scroll call is watched, so "Page Structure" can hand
  //     keyboard focus to the place it scrolled to, and the smooth scroll
  //     is dropped when animations are stopped.
  if (!hooked) {
    hooked = true;
    window.alert = (m) => {
      note = String(m);
      if (live) live.textContent = note;
    };
    const scrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (o) {
      lastTarget = this;
      return scrollIntoView.call(this, o && typeof o === 'object' && calm() ? { ...o, behavior: 'auto' } : o);
    };
    // (c) its read-aloud listener is never put on the page; this file
    //     keeps it and decides which presses it is given (see READ ALOUD).
    ownReadAloud();
  }
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = VENDOR;
    s.onerror = () => reject(new Error('the menu could not be loaded'));
    s.onload = () => {
      // The vendor starts by itself when added to a loaded page; its
      // launcher appearing is the sign that it has.
      let tries = 0;
      (function wait() {
        const v = $('.asw-menu-btn');
        if (v) {
          // Its launcher is a link to another site: no address, never shown.
          v.removeAttribute('href');
          v.removeAttribute('target');
          v.style.display = 'none';
          afterVendor();
          resolve();
        } else if (tries++ < 200) setTimeout(wait, 25);
        else reject(new Error('the menu did not start'));
      })();
    };
    document.head.append(s);
  });
}

/** READ ALOUD. The vendor's tool is one click listener that speaks what
 * was pressed and cancels the press. Two things are wrong with how it
 * puts that listener on the page:
 *  - it cancels every press outside the vendor's own launcher and menu,
 *    this site's launcher, links and buttons included;
 *  - it adds a new copy every time any setting is pressed while the tool
 *    is on, and only ever takes the newest one off, so the older copies
 *    go on cancelling presses, even after the tool is switched off.
 * So the listener never reaches the page. The vendor names it in a
 * global of its own just before adding it; that add is caught here and
 * the function kept (`reader`), the newest replacing the one before, and
 * the vendor's own remove clears it. One listener of this file's, on
 * window, hands a press to `reader` only when the press is not on
 * something the visitor operates. */
const OPERABLE = 'a[href], button, input, select, textarea, summary, label, video, audio, [role="button"], [role="link"], [tabindex]:not([tabindex="-1"])';
let reader = null; // the vendor's read-aloud listener, while its tool is on
function ownReadAloud() {
  const add = document.addEventListener;
  const remove = document.removeEventListener;
  document.addEventListener = function (type, fn, opt) {
    if (type === 'click' && opt === true && typeof fn === 'function' && fn === window.__asw__onClickScreenReader) {
      reader = fn;
      return undefined;
    }
    return add.apply(this, arguments);
  };
  document.removeEventListener = function (type, fn, opt) {
    if (type === 'click' && opt === true && reader && fn === reader) {
      reader = null;
      return undefined;
    }
    return remove.apply(this, arguments);
  };
  window.addEventListener(
    'click',
    (e) => {
      if (reader && e.target instanceof Element && !e.target.closest(OPERABLE)) reader(e);
    },
    true,
  );
}

function afterVendor() {
  // "Stop Animations": mirror the vendor's class to the site's own flag.
  const mirror = () => {
    const off = html.classList.contains('asw-stop-animations');
    if ((html.getAttribute('data-a11y-motion') === 'off') === off) return;
    if (off) html.setAttribute('data-a11y-motion', 'off');
    else html.removeAttribute('data-a11y-motion');
    document.dispatchEvent(new CustomEvent('ng:motion', { detail: { off } }));
  };
  new MutationObserver(mirror).observe(html, { attributes: true, attributeFilter: ['class'] });
  mirror();
  stripSizes();
  // "Page Structure" is appended to <body> when its switch is pressed.
  new MutationObserver(() => {
    const m = $('.asw-structure-modal');
    if (m && !m.dataset.a11yFixed) fixStructure(m);
  }).observe(document.body, { childList: true });
  // The ad landing pages pin a bar to the foot of a phone's screen, and
  // two of the widget's settings (line height, text size) make that bar
  // taller than the allowance its component declares. While the widget
  // is loaded, the page is told the bar's real height.
  const bar = $('.sticky-actions');
  if (bar && 'ResizeObserver' in window) {
    new ResizeObserver(() => {
      const h = bar.getBoundingClientRect().height;
      if (h > 0) html.style.setProperty('--ng-bottom-bar', `${Math.ceil(h)}px`);
      else html.style.removeProperty('--ng-bottom-bar');
    }).observe(bar);
  }
  // Nothing of the menu is printed.
  const print = document.createElement('style');
  print.textContent = '@media print{.asw-container,.asw-structure-modal,.asw-structure-overlay{display:none!important}}';
  document.head.append(print);
}

/** At 100% the vendor still writes an inline pixel size on every text
 * element; remove it, and keep the base size it recorded beside it (its
 * own scaling needs that). Known limit, recorded and not repaired: once a
 * visitor has enlarged text, resizing the window leaves the sizes as they
 * were captured until the next page load. */
function stripSizes() {
  const st = states();
  if ((st.fontSize || st['font-size'] || 1) !== 1) return;
  for (const el of $$('[data-asw-org-font-size]')) {
    if (el.closest('.asw-container')) continue;
    el.style.removeProperty('font-size');
    if (!el.getAttribute('style')) el.removeAttribute('style');
  }
}

/** State and names a screen reader can trust. */
function sync() {
  if (!menu) return;
  for (const b of $$('.asw-btn, .asw-profile-btn', menu)) {
    b.setAttribute('aria-pressed', String(b.classList.contains('asw-selected')));
  }
  // These four are not switches; their names are the vendor's own
  // (translated) titles.
  for (const b of $$('.asw-minus, .asw-plus, div.asw-menu-reset, .asw-menu-close', menu)) {
    b.removeAttribute('aria-pressed');
    if (b.title) b.setAttribute('aria-label', b.title);
  }
}

function openMenu() {
  if (!menu) {
    // The vendor builds its menu inside its own launcher's click.
    $('.asw-menu-btn').click();
    menu = $('.asw-menu');
    if (!menu) throw new Error('the menu was not built');
    wrap = menu.parentElement;
    repair();
  }
  wrap.style.display = 'block';
  marked = [...document.body.children].filter((el) => !/asw-(container|structure)/.test(el.className) && !el.inert);
  for (const el of marked) el.inert = true;
  btn.setAttribute('aria-expanded', 'true');
  sync();
  menu.focus({ preventScroll: true });
  menu.setAttribute('data-a11y-ready', '');
}

function closeMenu(focus = true) {
  if (!wrap) return;
  wrap.style.display = 'none';
  for (const el of marked) el.inert = false;
  marked = [];
  btn.setAttribute('aria-expanded', 'false');
  menu.removeAttribute('data-a11y-ready');
  if (focus) btn.focus();
}

/** Once, when the menu is first built. */
function repair() {
  menu.setAttribute('role', 'dialog');
  menu.setAttribute('aria-modal', 'true');
  menu.tabIndex = -1;
  // The title keeps its element (the vendor re-translates it in place)
  // and gains a heading's role and the dialog's name.
  const title = $('.asw-menu-title', menu);
  title.id = 'a11y-menu-title';
  title.setAttribute('role', 'heading');
  title.setAttribute('aria-level', '2');
  menu.setAttribute('aria-labelledby', title.id);
  const reset = $('div.asw-menu-reset', menu);
  if (reset) {
    reset.setAttribute('role', 'button');
    reset.tabIndex = 0;
  }
  // The credit stays, as text; its link to another site goes. The link
  // added beside it is the site's own statement.
  const credit = $('.asw-footer a', menu);
  if (credit) {
    const text = document.createElement('span');
    text.textContent = credit.textContent.replace(/\s+/g, ' ').trim();
    credit.replaceWith(text);
    const statement = document.createElement('a');
    statement.href = '/accessibility';
    statement.textContent = 'Accessibility statement';
    statement.style.cssText = 'display:block;margin-top:8px;color:#0848ca;text-decoration:underline';
    text.after(statement);
  }
  // Where a vendor alert() goes.
  live = document.createElement('p');
  live.setAttribute('role', 'status');
  live.style.cssText = 'margin:0 16px;color:#111;font-size:14px';
  live.textContent = note;
  $('.asw-menu-content', menu).prepend(live);
  // The keyboard: Escape closes; Enter and Space press the controls that
  // are not real buttons.
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu();
      return;
    }
    const b = e.target.closest('[role="button"]');
    if (b && b.tagName !== 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      b.click();
    }
  });
  // The vendor's own Close and its dimmed backdrop hide the menu; this
  // file still has to give the page back. Any other press may have
  // changed a state.
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('.asw-menu-close, .asw-overlay')) setTimeout(closeMenu, 0);
    else
      setTimeout(() => {
        sync();
        stripSizes();
      }, 0);
  });
  // The menu's language is the menu's alone: the page's lang never moves.
  const select = $('#asw-language', menu);
  const setLang = () => {
    menu.lang = select.value;
    menu.dir = /[֐-ࣿ]/.test(title.textContent) ? 'rtl' : 'ltr';
    sync();
  };
  if (select) {
    select.addEventListener('change', () => setTimeout(setLang, 0));
    setLang();
  }
  new MutationObserver(sync).observe(menu, { subtree: true, attributes: true, attributeFilter: ['class'] });
}

/** "Page Structure": a second dialog the vendor appends to <body>. */
function fixStructure(modal) {
  modal.dataset.a11yFixed = '1';
  modal.tabIndex = -1;
  const heading = $('#asw-structure-title', modal);
  if (heading) {
    heading.setAttribute('role', 'heading');
    heading.setAttribute('aria-level', '2');
  }
  const box = $('.asw-container');
  box.inert = true; // the menu behind it
  lastTarget = null;
  for (const row of $$('.asw-structure-item', modal)) {
    const hit = row.firstElementChild;
    if (!hit) continue;
    hit.setAttribute('role', 'button');
    hit.tabIndex = 0;
  }
  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      const close = $('.asw-structure-close', modal);
      if (close) close.click();
      return;
    }
    const hit = e.target.closest('[role="button"]');
    if (hit && hit.tagName !== 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      hit.click();
    }
  });
  // When the vendor removes the dialog: a chosen row scrolled somewhere,
  // so close the menu too and put keyboard focus where it scrolled.
  // Otherwise the visitor backed out: return to the switch.
  const gone = new MutationObserver(() => {
    if (document.body.contains(modal)) return;
    gone.disconnect();
    box.inert = false;
    if (lastTarget && document.body.contains(lastTarget)) {
      const target = lastTarget;
      closeMenu(false);
      if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
      target.focus({ preventScroll: true });
    } else {
      const back = menu && $('.asw-btn[data-key="page-structure"]', menu);
      if (back && wrap.style.display !== 'none') back.focus();
    }
  });
  gone.observe(document.body, { childList: true });
  modal.focus();
}
