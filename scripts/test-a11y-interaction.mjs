#!/usr/bin/env node
/**
 * Accessibility interaction gate (BUILD_SPEC §12; DECISIONS 2026-12-01,
 * parts 1 and 2).
 *
 * pa11y reads each page once, at rest, at one size. This test USES the
 * pages: it walks them with the keyboard, on a desktop and on a phone,
 * under the headers production sends (scripts/lib/serve-dist.mjs), and
 * fails on what a rule checker cannot see:
 *
 *   1. the skip link is the first stop and works;
 *   2. every stop draws a focus indicator (WCAG 2.4.7);
 *   3. no focused control comes to rest under a fixed bar (2.4.11), walked
 *      forwards and backwards at 390px;
 *   4. no page scrolls sideways at 320px (1.4.10), every built page;
 *   5. the home hero film's pause button (2.2.2): it appears with the film,
 *      says what a press will do, pauses and stays paused, works from the
 *      keyboard, stays in view while the film is, and passes axe once it
 *      is on the page (pa11y scans at load, before it exists);
 *   6. no request leaves the test server, no console error, no CSP
 *      violation, on any page this test opens;
 *   7. THE ACCESSIBILITY MENU (part 2), while it is switched on: the corner
 *      control, the keyboard path into and out of the menu, state and
 *      names a screen reader can trust (in three languages), what it
 *      stores and what it never requests, saved choices, text size, "Page
 *      Structure", the phone bar under the widget's own settings,
 *      "stop animations" on all four film players, and (since the defect
 *      found on the live site on 2026-12-02) that the corner control
 *      opens the menu again after every single setting, and that the
 *      widget's read-aloud tool leaves links, buttons and that control
 *      working. See THE MENU below.
 *
 * THE FILM STAND-IN. Every film file is served from another host
 * (siteConfig.mediaBase), so a test that let films load would both leave
 * the test server and depend on the network. Before any page script runs,
 * play / pause / paused / load on the media element are replaced in the
 * page and a <source>'s address is kept off the wire. The stand-in emits
 * the events the players wait for and keeps a log (window.__film), so the
 * test reads exactly which player was asked to play or pause, and when.
 *
 * Every page gets its own browser context, so what one check saves in
 * localStorage never reaches the next.
 *
 * `--self-test` proves each check fires, on fixture pages served from
 * memory, before a passing run is trusted. `--firefox` runs the same
 * checks in the installed Firefox (by hand; CI runs Chrome). `--only=text`
 * runs just the steps whose label contains the text (by hand, to look at
 * one thing; the gate always runs everything).
 *
 * A TRAP, recorded so it is not rediscovered: in headless Firefox, tabbing
 * past a page's last control hands focus to the browser's toolbar; the
 * page then reports document.hasFocus() false and Enter/Space no longer
 * activate native buttons. So a page that has been walked to its end is
 * never used for another step, and the menu's Tab check counts the menu's
 * stops and never tabs past the last one.
 */
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { findChrome } from './lib/chrome.mjs';
import { serveDist, dist } from './lib/serve-dist.mjs';

const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer');
// The axe build pa11y itself runs, so this gate and that one agree.
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js', { paths: [require.resolve('pa11y')] }), 'utf8');

const PORT = 4327;
const selfTest = process.argv.includes('--self-test');
const firefox = process.argv.includes('--firefox');
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice('--only='.length);
const wanted = (label) => !only || label.includes(only);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGES = [
  '/',
  '/services',
  '/services/laser-treatments',
  '/about',
  '/search',
  '/visit',
  '/privacy',
  '/accessibility',
  '/go/wrinkle-relaxers',
  '/go/skincare',
  '/404.html',
];
const DESKTOP = { width: 1280, height: 900 };
// Firefox takes a size but no phone emulation: there the two phone sizes
// are plain narrow windows, and the one check that needs a touch device
// (the widget's notice) is Chrome's alone.
const PHONE = firefox ? { width: 390, height: 844 } : { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const NARROW = firefox ? { width: 320, height: 640 } : { width: 320, height: 640, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const AXE_TAGS = ['wcag2a', 'wcag21a', 'wcag2aa', 'wcag21aa', 'best-practice'];

// ---------------------------------------------------------------- in-page

/** Installed before any page script (see THE FILM STAND-IN above). */
const filmStandIn = (first) => {
  const state = new WeakMap();
  const log = (window.__film = []);
  window.__filmRefuse = false;
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) =>
    window.__csp.push(`${e.violatedDirective} <- ${(e.blockedURI || 'inline').slice(0, 80)}`),
  );
  const P = HTMLMediaElement.prototype;
  // Which player: the names the menu checks ask about.
  const who = (el) => {
    if (!el.closest) return 'video';
    if (el.closest('[data-hero-film]')) return 'hero';
    if (el.closest('[data-vc-stage]')) return 'carousel';
    if (el.closest('[data-band-film]')) return 'band';
    const t = [...document.querySelectorAll('video[data-autoplay]')].indexOf(el);
    return t > -1 ? `treatment${t}` : 'video';
  };
  Object.defineProperty(P, 'paused', { configurable: true, get() { return state.get(this) !== 'playing'; } });
  Object.defineProperty(HTMLSourceElement.prototype, 'src', {
    configurable: true,
    get() { return this.getAttribute('data-test-src') || ''; },
    set(v) { this.setAttribute('data-test-src', v); },
  });
  P.load = function () {
    log.push(`load ${who(this)}`);
    setTimeout(() => {
      this.dispatchEvent(new Event('loadedmetadata'));
      this.dispatchEvent(new Event('canplay'));
    }, 0);
  };
  P.play = function () {
    if (window.__filmRefuse && !(navigator.userActivation && navigator.userActivation.isActive)) {
      log.push(`refused ${who(this)}`);
      return Promise.reject(new DOMException('play() refused by the test', 'NotAllowedError'));
    }
    log.push(`play ${who(this)}`);
    if (state.get(this) !== 'playing') {
      state.set(this, 'playing');
      this.dispatchEvent(new Event('play'));
      this.dispatchEvent(new Event('playing'));
    }
    return Promise.resolve();
  };
  P.pause = function () {
    log.push(`pause ${who(this)}`);
    if (state.get(this) === 'playing') {
      state.set(this, 'paused');
      this.dispatchEvent(new Event('pause'));
    }
  };
  // Did the home page's pre-paint script ever switch its choreography on?
  window.__motionSeen = false;
  new MutationObserver(() => {
    if (document.documentElement && document.documentElement.classList.contains('motion')) window.__motionSeen = true;
  }).observe(document, { attributes: true, subtree: true, attributeFilter: ['class'] });
  // The hero film attaches data-first seconds after load (5 in the page);
  // the test shortens the wait, not the path.
  if (first != null) {
    new MutationObserver((_, o) => {
      const m = document.querySelector('[data-hero-film]');
      if (m) { m.setAttribute('data-first', String(first)); o.disconnect(); }
    }).observe(document, { childList: true, subtree: true });
  }
};

/** What has focus, whether a focus indicator is drawn, and what covers it. */
const describeFocus = () => {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return { body: true };
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 50);
  const indicator = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
  const fixedOver = (x, y) => {
    const top = document.elementFromPoint(x, y);
    if (!top || top === el || el.contains(top) || top.contains(el)) return '';
    for (let p = top; p && p !== document.documentElement; p = p.parentElement) {
      const pos = getComputedStyle(p).position;
      if (pos === 'fixed' || pos === 'sticky') return `${p.tagName.toLowerCase()}.${String(p.className).split(/\s+/)[0]}`;
    }
    return '';
  };
  const pts = [
    [r.left + r.width / 2, r.top + r.height / 2],
    [r.left + 2, r.top + 2],
    [r.right - 2, r.top + 2],
    [r.left + 2, r.bottom - 2],
    [r.right - 2, r.bottom - 2],
  ];
  let covered = 0;
  let outside = 0;
  let by = '';
  for (const [x, y] of pts) {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) { outside++; continue; }
    const c = fixedOver(x, y);
    if (c) { covered++; by = by || c; }
  }
  return {
    key: `${el.tagName}|${el.getAttribute('href') || ''}|${name}|${Math.round(r.top + scrollY)}|${Math.round(r.left)}`,
    what: `${el.tagName.toLowerCase()} "${name}"`,
    tag: el.tagName,
    launcher: el.hasAttribute('data-a11y-launcher'),
    size: r.width > 0 && r.height > 0,
    indicator: !!indicator,
    covered,
    outside,
    by,
  };
};

// ---------------------------------------------------------------- harness

let browser; // prefers-reduced-motion forced on, like the pa11y gate
let motionBrowser; // not forced: the path most visitors take
let base;

async function open(path, viewport, { first = 0.2, before, storage, on, js = true } = {}) {
  const ctx = await (on || browser).createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport(viewport);
  if (!js) await page.setJavaScriptEnabled(false);
  const seen = { console: [], offsite: [], vendor: 0, font: [], dialogs: [] };
  page.on('console', (m) => { if (m.type() === 'error') seen.console.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => seen.console.push(`pageerror ${String(e).slice(0, 160)}`));
  page.on('dialog', async (d) => { seen.dialogs.push(d.message().slice(0, 80)); await d.dismiss().catch(() => {}); });
  page.on('request', (rq) => {
    const u = rq.url();
    if (/^https?:/.test(u) && !u.startsWith(base)) seen.offsite.push(u.slice(0, 90));
    if (u.includes('/js/vendor/sienna/sienna-accessibility')) seen.vendor++;
  });
  page.on('response', (rs) => { if (rs.url().includes('/js/vendor/sienna/OpenDyslexic-Regular.woff2')) seen.font.push(rs.status()); });
  if (js) {
    await page.evaluateOnNewDocument(filmStandIn, first);
    if (storage !== undefined) {
      await page.evaluateOnNewDocument((v) => { try { localStorage.setItem('asw-user-settings', v); } catch { /* blocked */ } }, storage);
    }
    if (before) await page.evaluateOnNewDocument(before);
  }
  await page.goto(base + path, { waitUntil: 'load', timeout: 60000 });
  await sleep(500);
  /** Check 6, read when a step is done with the page. */
  const hygiene = async () => {
    const out = [];
    const csp = await page.evaluate(() => window.__csp || []).catch(() => []);
    for (const c of seen.console) out.push(`${path}: console error: ${c}`);
    for (const o of seen.offsite) out.push(`${path}: request left the test server: ${o}`);
    for (const c of csp) out.push(`${path}: CSP violation: ${c}`);
    return out;
  };
  const done = async () => {
    await page.close().catch(() => {});
    await ctx.close().catch(() => {});
  };
  return { page, hygiene, seen, done };
}

/** Tab (or Shift+Tab) until focus leaves the page or comes round again. */
async function walk(page, { back = false } = {}) {
  const stops = [];
  const seen = new Set();
  let last = '';
  let same = 0;
  for (let i = 0; i < 400; i++) {
    if (back) await page.keyboard.down('Shift');
    await page.keyboard.press('Tab');
    if (back) await page.keyboard.up('Shift');
    await sleep(40);
    const f = await page.evaluate(describeFocus);
    if (f.body) break;
    if (f.key === last) {
      // A native <video controls> holds several inner stops; anything else
      // that keeps focus this long is a keyboard trap.
      if (++same > 16) return { stops, trap: f.what };
      continue;
    }
    same = 0;
    last = f.key;
    if (seen.has(f.key)) break;
    seen.add(f.key);
    stops.push(f);
  }
  return { stops };
}

// ---------------------------------------------------------------- checks

async function checkSkipLink(path) {
  const { page, hygiene, done } = await open(path, DESKTOP);
  const out = [];
  await page.keyboard.press('Tab');
  await sleep(80);
  const first = await page.evaluate(() => (document.activeElement.textContent || '').trim());
  if (first !== 'Skip to content') out.push(`${path}: first Tab stop is "${first.slice(0, 40)}", not the skip link`);
  else {
    await page.keyboard.press('Enter');
    await sleep(150);
    // The hash is the proof the link ran, whatever the page's main holds.
    if ((await page.evaluate(() => location.hash)) !== '#main') out.push(`${path}: the skip link did not move to #main`);
  }
  out.push(...(await hygiene()));
  await done();
  return out;
}

async function checkIndicators(path, { launcher = false } = {}) {
  const { page, hygiene, done } = await open(path, DESKTOP);
  const { stops, trap } = await walk(page);
  const out = [];
  if (trap) out.push(`${path}: keyboard trap at ${trap}`);
  if (stops.length < 3) out.push(`${path}: only ${stops.length} Tab stops found (the walk did not run)`);
  if (launcher && !(stops[1] && stops[1].launcher)) out.push(`${path}: the accessibility control is not the second Tab stop (found ${stops[1] ? stops[1].what : 'nothing'})`);
  for (const s of stops) {
    if (!s.size) out.push(`${path}: focus on a control with no size: ${s.what}`);
    else if (!s.indicator) out.push(`${path}: no focus indicator on ${s.what}`);
  }
  out.push(...(await hygiene()));
  await done();
  return { out, count: stops.length };
}

async function checkNotObscured(path, back, { storage, label = '' } = {}) {
  const { page, hygiene, done } = await open(path, PHONE, { storage });
  const tag = `${path}${label ? ` with ${label}` : ''} (${back ? 'backwards' : 'forwards'})`;
  const out = [];
  if (storage !== undefined) {
    // A saved choice loads the widget by itself; wait for it to settle.
    await page.waitForSelector('.asw-menu-btn', { timeout: 15000 }).catch(() => out.push(`${tag}: the saved choice was not applied`));
    await sleep(500);
    const lap = await page.evaluate(() => {
      const l = document.querySelector('[data-a11y-launcher]');
      const bar = document.querySelector('.sticky-actions');
      if (!l || !bar || !bar.getBoundingClientRect().height) return 0;
      return Math.round(l.getBoundingClientRect().bottom - bar.getBoundingClientRect().top);
    });
    if (lap > 0) out.push(`${tag}: the accessibility control overlaps the Book and Call bar by ${lap}px`);
  }
  if (back) {
    // Start from the page's last control, then walk towards the top.
    await page.evaluate(() => {
      const all = [...document.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')]
        .filter((e) => e.getClientRects().length && !e.closest('[inert]') && !e.closest('.asw-container'));
      if (all.length) all[all.length - 1].focus();
    });
    await sleep(80);
  }
  const { stops } = await walk(page, { back });
  for (const s of stops) {
    const inView = 5 - s.outside;
    if (inView === 0) out.push(`${tag}: focused control is off screen: ${s.what}`);
    else if (s.covered === inView) out.push(`${tag}: focused control is hidden behind ${s.by}: ${s.what}`);
  }
  out.push(...(await hygiene()));
  await done();
  return { out, count: stops.length };
}

async function checkReflow(path) {
  const { page, hygiene, done } = await open(path, NARROW);
  // Measured against the width the test set, never against innerWidth: a
  // phone browser answers content that is too wide by zooming the layout
  // out, innerWidth grows with it, and the difference reads as zero.
  const over = await page.evaluate(async (width) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let worst = document.documentElement.scrollWidth - width;
    const h = document.documentElement.scrollHeight;
    for (let y = 0; y < h; y += 1200) { scrollTo(0, y); await wait(60); worst = Math.max(worst, document.documentElement.scrollWidth - width); }
    return worst;
  }, NARROW.width);
  const out = over > 1 ? [`${path}: scrolls sideways by ${over}px at 320px`] : [];
  out.push(...(await hygiene()));
  await done();
  return out;
}

const heroState = () => {
  const b = document.querySelector('[data-hero-pause]');
  return b ? { hidden: b.hidden, state: b.dataset.state, label: b.getAttribute('aria-label') } : null;
};
const heroInView = () => {
  const b = document.querySelector('[data-hero-pause]').getBoundingClientRect();
  const m = document.querySelector('.nc-hero__media').getBoundingClientRect();
  const hero = document.querySelector('.nc-hero').getBoundingClientRect();
  return {
    y: Math.round(scrollY),
    inView: b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth,
    heroShown: Math.max(0, Math.min(hero.bottom, innerHeight) - Math.max(hero.top, 0)),
    photoBottom: Math.round(m.bottom),
  };
};
const runAxe = (page) =>
  page.evaluate(async (tags) => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, rules: { 'target-size': { enabled: true } } });
    return r.violations.map((x) => `${x.id} x${x.nodes.length} ${x.nodes[0].target.join(' ').slice(0, 60)}`);
  }, AXE_TAGS);

async function checkHero(viewport, label) {
  const out = [];
  const fail = (m) => out.push(`hero button (${label}): ${m}`);
  // --- autoplay allowed
  {
    const { page, hygiene, done } = await open('/', viewport);
    const shown = await page.waitForSelector('[data-hero-pause]:not([hidden])', { timeout: 8000 }).catch(() => null);
    if (!shown) {
      fail('never appeared');
      await done();
      return out;
    }
    let s = await page.evaluate(heroState);
    if (s.state !== 'playing' || s.label !== 'Pause the film') fail(`after the film started it reads ${JSON.stringify(s)}`);
    // it stays in view while the film does
    const geo = await page.evaluate(() => {
      const hero = document.querySelector('.nc-hero').getBoundingClientRect();
      const m = document.querySelector('.nc-hero__media').getBoundingClientRect();
      return { heroBottom: Math.round(hero.bottom + scrollY), photoBottom: Math.round(m.bottom + scrollY) };
    });
    const wide = viewport.width >= 900;
    const end = wide ? geo.heroBottom - 160 : geo.photoBottom - 70;
    for (const y of [0, 120, Math.round(end * 0.35), Math.round(end * 0.7), end]) {
      if (y < 0) continue;
      await page.evaluate((y) => window.scrollTo(0, y), y);
      await sleep(350);
      const v = await page.evaluate(heroInView);
      const filmOnScreen = wide ? v.heroShown >= 120 : v.photoBottom >= 60 && v.photoBottom <= viewport.height;
      if (filmOnScreen && !v.inView) fail(`out of view at scroll ${v.y} while the film is on screen`);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(350);
    // a press pauses
    await page.click('[data-hero-pause]');
    await sleep(150);
    s = await page.evaluate(heroState);
    if (s.state !== 'paused' || s.label !== 'Play the film') fail(`after a press it reads ${JSON.stringify(s)}`);
    if (!(await page.evaluate(() => window.__film.includes('pause hero')))) fail('a press did not pause the film');
    // and it stays paused through the scroll observer
    const mark = await page.evaluate(() => window.__film.length);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await sleep(500);
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(700);
    const after = await page.evaluate((mark) => window.__film.slice(mark), mark);
    if (after.includes('play hero')) fail('the film restarted by itself after the visitor paused it');
    if ((await page.evaluate(heroState)).state !== 'paused') fail('the button no longer reads paused after scrolling away and back');
    // the keyboard: reach the button with Tab, as a keyboard user does (a
    // scripted focus() is not keyboard focus to Firefox, which then draws
    // no ring, and the check would fail a button that is fine)
    await page.evaluate(() => {
      const b = document.querySelector('[data-hero-pause]');
      const all = [...document.querySelectorAll('a[href], button:not([disabled])')].filter((e) => e.getClientRects().length);
      all[all.indexOf(b) - 1].focus();
    });
    await page.keyboard.press('Tab');
    if (!(await page.evaluate(() => document.activeElement.hasAttribute('data-hero-pause')))) fail('Tab from the control before it did not reach it');
    if (!(await page.evaluate(() => { const b = document.querySelector('[data-hero-pause]'); const cs = getComputedStyle(b); return cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0; }))) fail('no focus indicator');
    await page.keyboard.press('Enter');
    await sleep(150);
    if ((await page.evaluate(heroState)).state !== 'playing') fail('Enter did not start the film');
    await page.keyboard.press(' ');
    await sleep(150);
    if ((await page.evaluate(heroState)).state !== 'paused') fail('Space did not pause the film');
    // axe, now that the button exists (pa11y scans before it does)
    await page.evaluate(axeSource);
    for (const x of await runAxe(page)) fail(`axe: ${x}`);
    out.push(...(await hygiene()));
    await done();
  }
  // --- autoplay refused: the button offers Play, and one press starts the film
  {
    const { page, hygiene, done } = await open('/', viewport, { before: () => { window.__filmRefuse = true; } });
    await page.evaluate(() => { window.__filmRefuse = true; });
    const shown = await page.waitForSelector('[data-hero-pause]:not([hidden])', { timeout: 8000 }).catch(() => null);
    if (!shown) fail('never appeared when autoplay was refused');
    else {
      const s = await page.evaluate(heroState);
      if (s.state !== 'paused' || s.label !== 'Play the film') fail(`with autoplay refused it reads ${JSON.stringify(s)}`);
      const mark = await page.evaluate(() => window.__film.length);
      await page.click('[data-hero-pause]');
      await sleep(200);
      const log = await page.evaluate((mark) => window.__film.slice(mark), mark);
      const s2 = await page.evaluate(heroState);
      if (s2.state !== 'playing') fail(`one press after a refused autoplay left it ${JSON.stringify(s2)} (log: ${log.join(', ')})`);
      if (log.filter((l) => l === 'play hero').length !== 1 || log.includes('pause hero')) fail(`one press should start the film once and not pause it (log: ${log.join(', ')})`);
    }
    out.push(...(await hygiene()));
    await done();
  }
  return out;
}

// ---------------------------------------------------------------- THE MENU
//
// The widget's keys below (its profiles' and switches' data-key values) are
// named here because this is where they are tested. They are the vendor's
// identifiers, not site copy.

const launcherPress = async (page, key) => {
  await page.focus('[data-a11y-launcher]');
  await page.keyboard.press(key);
  await page.waitForSelector('.asw-menu[data-a11y-ready]', { timeout: 15000 });
  await sleep(150);
};
const menuState = () => {
  const m = document.querySelector('.asw-menu');
  const a = document.activeElement;
  const others = [...document.body.children].filter((e) => !/asw-(container|structure)/.test(String(e.className)));
  return {
    shown: m ? m.parentElement.style.display !== 'none' : false,
    focusInMenu: !!(a && a.closest('.asw-container')),
    focusOnLauncher: !!(a && a.hasAttribute && a.hasAttribute('data-a11y-launcher')),
    expanded: document.querySelector('[data-a11y-launcher]').getAttribute('aria-expanded'),
    inertOthers: others.filter((e) => e.inert).length,
    others: others.length,
    htmlLang: document.documentElement.lang,
  };
};
/** Every control in the menu: does state match what is shown, and has it a name? */
const menuAudit = () => {
  const m = document.querySelector('.asw-menu');
  const bad = [];
  for (const b of m.querySelectorAll('.asw-btn, .asw-profile-btn')) {
    if (b.getAttribute('aria-pressed') !== String(b.classList.contains('asw-selected'))) bad.push(`aria-pressed is wrong on ${b.dataset.key}`);
  }
  for (const c of m.querySelectorAll('button, [role="button"], select, a[href]')) {
    const name = (c.getAttribute('aria-label') || c.textContent || '').trim();
    if (!name) bad.push(`no accessible name on ${c.tagName.toLowerCase()}.${String(c.className).split(/\s+/)[0]}`);
  }
  return bad;
};
const pressMenu = (page, key) => page.evaluate((key) => document.querySelector(`.asw-menu [data-key="${key}"]`).click(), key);

async function checkMenuBasics(path, viewport, label) {
  const out = [];
  const fail = (m) => out.push(`menu (${path}, ${label}): ${m}`);
  const { page, hygiene, seen, done } = await open(path, viewport);
  const wide = viewport.width >= 768;
  // a first-time visitor has downloaded nothing of the widget
  if (seen.vendor) fail('the widget was requested before the visitor asked for it');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  if (!(await page.evaluate(() => document.activeElement.hasAttribute('data-a11y-launcher')))) fail('the corner control is not the second Tab stop');
  await page.keyboard.press(' ');
  if (!(await page.waitForSelector('.asw-menu[data-a11y-ready]', { timeout: 15000 }).catch(() => null))) {
    fail('Space did not open the menu');
    await done();
    return out;
  }
  await sleep(150);
  let s = await page.evaluate(menuState);
  if (!s.focusInMenu) fail('focus did not move into the menu');
  if (s.expanded !== 'true') fail(`aria-expanded is ${s.expanded} while the menu is open`);
  if (s.inertOthers !== s.others) fail(`${s.others - s.inertOthers} part(s) of the page behind the menu can still take focus`);
  // Tab stays inside. Count the menu's own stops and stay short of the last.
  const stops = await page.evaluate(() => [...document.querySelectorAll('.asw-menu button, .asw-menu [role="button"], .asw-menu select, .asw-menu a[href]')].filter((e) => e.getClientRects().length).length);
  for (let i = 0; i < Math.min(26, stops - 2); i++) {
    await page.keyboard.press('Tab');
    if (!(await page.evaluate(() => !!document.activeElement.closest('.asw-container')))) { fail(`Tab left the menu at press ${i + 1}`); break; }
  }
  // the rule checker, with the menu open
  await page.evaluate(axeSource);
  for (const x of await runAxe(page)) fail(`axe with the menu open: ${x}`);
  // state and names, in English, Spanish and Arabic
  for (const x of await page.evaluate(menuAudit)) fail(x);
  for (const [lang, dir] of [['es', 'ltr'], ['ar', 'rtl'], ['en', 'ltr']]) {
    await page.select('#asw-language', lang);
    await sleep(450);
    const l = await page.evaluate(() => ({ lang: document.querySelector('.asw-menu').lang, dir: document.querySelector('.asw-menu').dir, htmlLang: document.documentElement.lang, htmlDir: document.documentElement.dir }));
    if (l.lang !== lang || l.dir !== dir) fail(`with ${lang} chosen the menu is lang="${l.lang}" dir="${l.dir}"`);
    if (l.htmlLang !== 'en' || l.htmlDir) fail(`choosing ${lang} changed the page itself (lang="${l.htmlLang}" dir="${l.htmlDir}")`);
    for (const x of await page.evaluate(menuAudit)) fail(`${lang}: ${x}`);
  }
  // every switch reports its state (the page-structure one opens a dialog and has its own check)
  const keys = await page.evaluate(() => [...document.querySelectorAll('.asw-menu .asw-btn[data-key]')].map((b) => b.dataset.key).filter((k) => k !== 'page-structure'));
  if (keys.length < 15) fail(`only ${keys.length} switches found`);
  for (const k of keys) {
    await pressMenu(page, k);
    await sleep(120);
    if ((await page.evaluate((k) => document.querySelector(`.asw-menu [data-key="${k}"]`).getAttribute('aria-pressed'), k)) !== 'true' && !(k === 'image-tooltips' && viewport.hasTouch)) fail(`${k} switched on is not reported as pressed`);
    for (const x of await page.evaluate(menuAudit)) fail(`after ${k} on: ${x}`);
    await pressMenu(page, k);
    await sleep(120);
    for (const x of await page.evaluate(menuAudit)) fail(`after ${k} off: ${x}`);
  }
  for (const k of await page.evaluate(() => [...document.querySelectorAll('.asw-menu .asw-profile-btn')].map((b) => b.dataset.key))) {
    await pressMenu(page, k);
    await sleep(250);
    if ((await page.evaluate((k) => document.querySelector(`.asw-menu .asw-profile-btn[data-key="${k}"]`).getAttribute('aria-pressed'), k)) !== 'true') fail(`profile ${k} switched on is not reported as pressed`);
    for (const x of await page.evaluate(menuAudit)) fail(`with profile ${k}: ${x}`);
    await pressMenu(page, k);
    await sleep(250);
  }
  if (seen.dialogs.length) fail(`a browser dialog was raised: ${seen.dialogs[0]}`);
  // what it stores, and where
  const store = await page.evaluate(() => ({ keys: Object.keys(localStorage), cookie: document.cookie, href: document.querySelector('.asw-menu-btn').getAttribute('href'), out: [...document.querySelectorAll('.asw-container a[href]')].map((a) => a.href).filter((h) => !h.startsWith(location.origin)) }));
  if (store.keys.some((k) => k !== 'asw-user-settings')) fail(`unexpected localStorage keys: ${store.keys.join(', ')}`);
  if (store.cookie) fail(`a cookie was set: ${store.cookie}`);
  if (store.href !== null) fail('the vendor launcher still carries its address');
  if (store.out.length) fail(`the menu links to another site: ${store.out[0]}`);
  // closing, three ways, each on the first press
  const closed = async (how) => {
    await sleep(250);
    s = await page.evaluate(menuState);
    if (s.shown) fail(`${how} did not close the menu`);
    if (s.inertOthers) fail(`${how} left ${s.inertOthers} part(s) of the page unusable`);
    if (s.expanded !== 'false') fail(`aria-expanded is ${s.expanded} after ${how}`);
    if (!s.focusOnLauncher) fail(`${how} did not return focus to the corner control`);
  };
  await page.focus('.asw-menu .asw-btn');
  await page.keyboard.press('Escape');
  await closed('Escape');
  await launcherPress(page, 'Enter');
  if (!(await page.evaluate(menuState)).shown) fail('Enter did not reopen the menu');
  if ((await page.evaluate(() => document.querySelectorAll('.asw-menu').length)) !== 1) fail('a second menu was built');
  await page.focus('.asw-menu-close');
  await page.keyboard.press('Enter');
  await closed('Close');
  if (wide) {
    await launcherPress(page, ' ');
    await page.mouse.click(viewport.width - 60, 300);
    await closed('a press on the dimmed page');
  }
  if ((await page.evaluate(() => document.documentElement.lang)) !== 'en') fail('the page lang changed');
  out.push(...(await hygiene()));
  await done();
  return out;
}

async function checkMenuNoScript() {
  if (firefox) return [];
  const { page, done } = await open('/privacy', DESKTOP, { js: false });
  const l = await page.evaluate(() => { const e = document.querySelector('[data-a11y-launcher]'); return e ? { tag: e.tagName, href: e.getAttribute('href') } : null; });
  await done();
  return l && l.tag === 'A' && l.href === '/accessibility' ? [] : [`menu: with scripts off the corner control is ${JSON.stringify(l)}, not a link to /accessibility`];
}

async function checkMenuFont() {
  const out = [];
  const { page, hygiene, seen, done } = await open('/services/laser-treatments', DESKTOP);
  await launcherPress(page, 'Enter');
  await page.select('#asw-language', 'es');
  await sleep(300);
  await pressMenu(page, 'readable-font');
  await sleep(1500);
  const family = await page.evaluate(() => getComputedStyle(document.querySelector('main p')).fontFamily);
  if (!/^"?OpenDyslexic3/.test(family)) out.push(`menu: the dyslexia font was not applied (${family.slice(0, 40)})`);
  if (!seen.font.length || seen.font.some((c) => c !== 200)) out.push(`menu: the dyslexia font was not served from the site (${JSON.stringify(seen.font)})`);
  out.push(...(await hygiene()));
  await done();
  return out;
}

async function checkMenuStorageBlocked() {
  const out = [];
  const { page, hygiene, done } = await open('/privacy', DESKTOP, {
    before: () => {
      Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('storage blocked by the test', 'SecurityError'); } });
    },
  });
  try {
    await launcherPress(page, 'Enter');
    await pressMenu(page, 'highlight-links');
    await sleep(250);
    if ((await page.evaluate(() => document.querySelector('.asw-menu [data-key="highlight-links"]').getAttribute('aria-pressed'))) !== 'true') out.push('menu: with storage blocked a switch did not switch on');
    if (await page.evaluate(() => document.cookie)) out.push('menu: with storage blocked a cookie was written');
  } catch (e) {
    out.push(`menu: with storage blocked the menu did not open (${String(e).slice(0, 80)})`);
  }
  out.push(...(await hygiene()));
  await done();
  return out;
}

async function checkMenuSaved() {
  const out = [];
  const settle = () => sleep(1500);
  for (const [why, storage] of [
    ['only text at 100% saved', '{"lang":"en","states":{"fontSize":1,"contrast":false,"readable-font":false},"activeProfile":""}'],
    ['only a language saved', '{"lang":"es","states":{},"activeProfile":""}'],
  ]) {
    const { page, hygiene, seen, done } = await open('/services/laser-treatments', DESKTOP, { storage });
    await settle();
    if (seen.vendor) out.push(`menu: the widget was loaded with ${why}`);
    if (await page.evaluate(() => document.documentElement.hasAttribute('data-a11y-motion'))) out.push(`menu: the stop-animations flag was set with ${why}`);
    out.push(...(await hygiene()));
    await done();
  }
  const fresh = await open('/services/laser-treatments', DESKTOP);
  const h1 = await fresh.page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('h1')).fontSize));
  await fresh.done();
  const { page, hygiene, seen, done } = await open('/services/laser-treatments', DESKTOP, { storage: '{"lang":"en","states":{"contrast":"monochrome","fontSize":1.2},"activeProfile":""}' });
  await page.waitForSelector('.asw-menu-btn', { timeout: 15000 }).catch(() => {});
  await sleep(500);
  const r = await page.evaluate(() => ({ cls: document.documentElement.className, h1: parseFloat(getComputedStyle(document.querySelector('h1')).fontSize), menu: !!document.querySelector('.asw-menu'), active: document.activeElement.tagName, launcher: document.querySelector('.asw-menu-btn') ? getComputedStyle(document.querySelector('.asw-menu-btn')).display : 'absent' }));
  if (!seen.vendor) out.push('menu: a saved choice did not load the widget');
  if (!/aws-filter/.test(r.cls)) out.push('menu: the saved colour mode was not applied');
  if (Math.abs(r.h1 - h1 * 1.2) > 1) out.push(`menu: saved text size 120% gave a ${r.h1}px heading (${h1}px at 100%)`);
  if (r.menu) out.push('menu: applying a saved choice opened the menu');
  if (r.active !== 'BODY') out.push(`menu: applying a saved choice moved focus to ${r.active}`);
  if (r.launcher !== 'none') out.push(`menu: the vendor launcher is showing (${r.launcher})`);
  out.push(...(await hygiene()));
  await done();
  return out;
}

async function checkMenuTextSize() {
  const out = [];
  const { page, hygiene, done } = await open('/', DESKTOP);
  await launcherPress(page, 'Enter');
  const inline = () => page.evaluate(() => [...document.querySelectorAll('[style*="font-size"]')].filter((e) => !e.closest('.asw-container')).length);
  if (await inline()) out.push(`menu: opening the menu left an inline font size on ${await inline()} page elements`);
  const over = (w) => page.evaluate((w) => document.documentElement.scrollWidth - w, w);
  for (const pct of [110, 120]) {
    await page.focus('.asw-plus');
    await page.keyboard.press('Enter');
    await sleep(300);
    if ((await over(DESKTOP.width)) > 1) out.push(`menu: text at ${pct}% scrolls sideways at 1280px`);
  }
  if (!(await inline())) out.push('menu: text size 120% changed nothing');
  await page.setViewport({ width: 390, height: 844 });
  await sleep(500);
  if ((await over(390)) > 1) out.push(`menu: text at 120% scrolls sideways by ${await over(390)}px after resizing to 390px`);
  await page.setViewport(DESKTOP);
  await page.focus('.asw-minus');
  await page.keyboard.press(' ');
  await page.keyboard.press(' ');
  await sleep(300);
  if (await inline()) out.push(`menu: back at 100%, ${await inline()} page elements still carry an inline font size`);
  out.push(...(await hygiene()));
  await done();
  return out;
}

async function checkMenuStructure() {
  const out = [];
  const fail = (m) => out.push(`menu, page structure: ${m}`);
  const { page, hygiene, done } = await open('/services/laser-treatments', DESKTOP);
  await launcherPress(page, 'Enter');
  await page.focus('.asw-menu [data-key="page-structure"]');
  await page.keyboard.press('Enter');
  await sleep(800);
  const a = await page.evaluate(() => { const m = document.querySelector('.asw-structure-modal'); return { modal: !!m, focusInside: !!document.activeElement.closest('.asw-structure-modal'), rows: m ? m.querySelectorAll('.asw-structure-item > [role="button"]').length : 0, menuInert: document.querySelector('.asw-container').inert }; });
  if (!a.modal) { fail('Enter on its switch opened nothing'); await done(); return out; }
  if (!a.focusInside) fail('focus did not move into the panel');
  if (!a.menuInert) fail('the menu behind the panel can still take focus');
  if (a.rows < 5) fail(`only ${a.rows} rows can be reached from the keyboard`);
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    if (!(await page.evaluate(() => !!document.activeElement.closest('.asw-structure-modal')))) { fail(`Tab left the panel at press ${i + 1}`); break; }
  }
  const want = await page.evaluate(() => { const rows = [...document.querySelectorAll('#asw-panel-headings .asw-structure-item > [role="button"]')]; const row = rows[Math.min(6, rows.length - 1)]; row.focus(); return row.querySelector('.asw-structure-text').textContent.trim(); });
  await page.keyboard.press('Enter');
  await sleep(1200);
  const b = await page.evaluate(() => { const x = document.activeElement; const r = x.getBoundingClientRect(); return { modalGone: !document.querySelector('.asw-structure-modal'), menuShown: document.querySelector('.asw-menu').parentElement.style.display !== 'none', inert: [...document.body.children].filter((e) => e.inert).length, tag: x.tagName, text: x.textContent.trim().replace(/\s+/g, ' '), inView: r.top >= 0 && r.bottom <= innerHeight }; });
  if (!b.modalGone) fail('choosing a heading did not close the panel');
  if (b.menuShown) fail('choosing a heading did not close the menu');
  if (b.inert) fail(`choosing a heading left ${b.inert} part(s) of the page unusable`);
  if (!/^H[1-6]$/.test(b.tag) || b.text !== want.replace(/\s+/g, ' ')) fail(`keyboard focus is on ${b.tag} "${b.text.slice(0, 30)}", not on the chosen heading "${want.slice(0, 30)}"`);
  if (!b.inView) fail('the chosen heading is not in view');
  // and backing out
  await launcherPress(page, 'Enter');
  await page.focus('.asw-menu [data-key="page-structure"]');
  await page.keyboard.press(' ');
  await sleep(800);
  await page.keyboard.press('Escape');
  await sleep(500);
  const c = await page.evaluate(() => ({ modalGone: !document.querySelector('.asw-structure-modal'), menuShown: document.querySelector('.asw-menu').parentElement.style.display !== 'none', key: document.activeElement.dataset.key || '', menuInert: document.querySelector('.asw-container').inert }));
  if (!c.modalGone || !c.menuShown || c.key !== 'page-structure' || c.menuInert) fail(`Escape from the panel left ${JSON.stringify(c)}`);
  out.push(...(await hygiene()));
  await done();
  return out;
}

async function checkMenuNotice() {
  if (firefox) return [];
  // On a touch device one profile switches on a tool that cannot work there;
  // the stock widget answers with a blocking alert().
  const out = [];
  const { page, hygiene, seen, done } = await open('/services', PHONE);
  await page.tap('[data-a11y-launcher]');
  await page.waitForSelector('.asw-menu[data-a11y-ready]', { timeout: 15000 });
  await pressMenu(page, 'blind');
  await sleep(500);
  const note = await page.evaluate(() => (document.querySelector('.asw-menu [role="status"]') || {}).textContent || '');
  if (seen.dialogs.length) out.push(`menu: a blocking browser dialog was raised on a phone: ${seen.dialogs[0]}`);
  if (!note) out.push('menu: the notice the widget raises on a phone was not shown in the menu');
  out.push(...(await hygiene()));
  await done();
  return out;
}

/** A real press on the page: a finger where the build emulates one, the mouse elsewhere. */
const pressPage = (page, sel) => (PHONE.hasTouch ? page.tap(sel) : page.click(sel));
const pressLauncher = async (page) => {
  await pressPage(page, '[data-a11y-launcher]');
  return !!(await page.waitForSelector('.asw-menu[data-a11y-ready]', { timeout: 4000 }).catch(() => null));
};

async function checkMenuReopens() {
  // Every profile and switch, one at a time: on, close the menu, press the
  // corner control again. One of the widget's tools catches every press on
  // the page (see checkMenuReadAloud); whatever a tool does, the control
  // that opens the menu has to stay out of its reach, or the visitor cannot
  // switch that tool off again.
  const out = [];
  const { page, hygiene, done } = await open('/services', PHONE);
  if (!(await pressLauncher(page))) {
    out.push('menu: the corner control did not open the menu');
    await done();
    return out;
  }
  const keys = await page.evaluate(() => [...document.querySelectorAll('.asw-menu .asw-profile-btn[data-key], .asw-menu .asw-btn[data-key]')].map((b) => b.dataset.key));
  if (keys.length < 20) out.push(`menu: only ${keys.length} profiles and switches were found to try`);
  for (const key of keys) {
    await pressMenu(page, key);
    await sleep(120);
    // "Page Structure" opens a second panel: back out of it first.
    await page.evaluate(() => { const c = document.querySelector('.asw-structure-close'); if (c) c.click(); });
    await page.evaluate(() => document.querySelector('.asw-menu-close').click());
    await sleep(150);
    if ((await page.evaluate(menuState)).shown) out.push(`menu: Close did not close the menu with "${key}" on`);
    if (await pressLauncher(page)) {
      // back to nothing chosen, so the next one is judged alone
      await page.evaluate(() => document.querySelector('.asw-menu div.asw-menu-reset').click());
      await sleep(120);
      if (!(await page.evaluate(menuState)).shown && !(await pressLauncher(page))) {
        out.push(`menu: after Reset following "${key}" the corner control did not open the menu`);
        break;
      }
    } else {
      out.push(`menu: with "${key}" on, the corner control no longer opens the menu`);
      await page.evaluate(() => localStorage.removeItem('asw-user-settings'));
      await page.reload({ waitUntil: 'load' });
      await sleep(500);
      if (!(await pressLauncher(page))) {
        out.push('menu: the corner control did not open the menu after a clean reload');
        break;
      }
    }
  }
  out.push(...(await hygiene()));
  await done();
  return out;
}

async function checkMenuReadAloud() {
  // The widget's read-aloud tool ("screen-reader", also part of one
  // profile) speaks whatever is pressed and cancels the press. Left as its
  // maker wrote it, on this site it cancelled the corner control, every
  // link and every button, on every page, for as long as the choice stayed
  // saved (found on the live site, 2026-12-02). Text is still read; what a
  // visitor operates has to keep working.
  const out = [];
  const fail = (m) => out.push(`menu, read aloud: ${m}`);
  const { page, hygiene, done } = await open('/services/laser-treatments', PHONE, {
    // What the page asks the device to say is kept; a test speaks nothing.
    before: () => {
      window.__said = [];
      if (window.speechSynthesis) window.speechSynthesis.speak = (u) => { window.__said.push(String(u.text).replace(/\s+/g, ' ').trim()); };
    },
  });
  const said = () => page.evaluate(() => (window.__said || []).slice());
  const readAloudOn = () => page.evaluate(() => typeof window.__asw__onClickScreenReader === 'function');
  const centre = (sel) => page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: 'center' }), sel);
  if (!(await pressLauncher(page))) {
    fail('the corner control did not open the menu');
    await done();
    return out;
  }
  await pressMenu(page, 'screen-reader');
  await sleep(300);
  if (!(await readAloudOn())) {
    // A browser with no speech never switches the tool on: nothing to hold it to.
    console.log('  --   read aloud did not switch on in this browser: its checks did not run');
    await done();
    return out;
  }
  // A visitor rarely stops at one setting. Every further press in the menu
  // makes the widget apply all its settings again, and with them a second
  // and a third copy of its read-aloud listener, which it never takes off
  // (found from the operator's iPhone test of the first repair, 2026-12-02:
  // after one more switch, links and the corner control were dead again).
  await pressMenu(page, 'highlight-title');
  await sleep(150);
  await pressMenu(page, 'highlight-title');
  await sleep(150);
  await page.evaluate(() => document.querySelector('.asw-menu-close').click());
  await sleep(200);

  // 1. Text is read, and the page stays where it is.
  const heading = await page.evaluate(() => document.querySelector('main h1').textContent.replace(/\s+/g, ' ').trim());
  const n1 = (await said()).length;
  await centre('main h1');
  await pressPage(page, 'main h1');
  await sleep(300);
  const heard = (await said()).slice(n1);
  if (!heard.some((t) => t.includes(heading.slice(0, 12)))) fail(`pressing the page's heading ("${heading.slice(0, 30)}") did not read it aloud (asked to say: ${JSON.stringify(heard)})`);

  // 2. A button still does its job.
  await centre('.site-nav-toggle');
  await pressPage(page, '.site-nav-toggle');
  await sleep(300);
  if (!(await page.evaluate(() => document.getElementById('mobile-nav').matches(':popover-open')))) fail('the phone menu button did not open the phone menu');
  await page.evaluate(() => { const n = document.getElementById('mobile-nav'); if (n.matches(':popover-open')) n.hidePopover(); });

  // 3. A question still opens.
  await centre('summary');
  await pressPage(page, 'summary');
  await sleep(300);
  if (!(await page.evaluate(() => document.querySelector('summary').parentElement.open))) fail('a question in the FAQ did not open');

  // 3b. And after those presses the tool is still on: text is read again.
  const n3 = (await said()).length;
  await centre('main h1');
  await pressPage(page, 'main h1');
  await sleep(300);
  if (!(await said()).slice(n3).some((t) => t.includes(heading.slice(0, 12)))) fail('after a button and a question were pressed, text was no longer read aloud');

  // 4. A link is still followed.
  await centre('footer a[href="/accessibility"]');
  await Promise.all([page.waitForNavigation({ waitUntil: 'load', timeout: 6000 }).catch(() => null), pressPage(page, 'footer a[href="/accessibility"]')]);
  await sleep(500);
  const at = new URL(page.url()).pathname.replace(/\/$/, '');
  if (at !== '/accessibility') {
    fail(`a link to /accessibility was not followed (still at ${at})`);
    await page.goto(`${base}/accessibility`, { waitUntil: 'load', timeout: 60000 });
    await sleep(500);
  }

  // 5. On the next page the saved choice switches the tool on by itself, and
  //    the corner control still opens the menu: by touch or mouse, and by key.
  if (!(await page.waitForFunction(() => typeof window.__asw__onClickScreenReader === 'function', { timeout: 15000 }).catch(() => null))) fail('the saved choice did not switch read aloud on, on the next page');
  const byPress = await pressLauncher(page);
  if (!byPress) fail('with read aloud saved, the corner control does not open the menu on the next page');
  else {
    await page.keyboard.press('Escape');
    await sleep(200);
  }
  await page.focus('[data-a11y-launcher]');
  await page.keyboard.press('Enter');
  const byKey = !!(await page.waitForSelector('.asw-menu[data-a11y-ready]', { timeout: 4000 }).catch(() => null));
  if (!byKey) fail('with read aloud saved, Enter on the corner control does not open the menu');

  // 6. Switched off again, nothing more is read and nothing is cancelled.
  if (byKey) {
    await pressMenu(page, 'screen-reader');
    await sleep(300);
    await page.evaluate(() => document.querySelector('.asw-menu-close').click());
    await sleep(200);
    if (await readAloudOn()) fail('switching read aloud off left its listener on the page');
    const n6 = (await said()).length;
    await centre('main h1');
    await pressPage(page, 'main h1');
    await sleep(300);
    if ((await said()).length !== n6) fail('switched off, a press was still read aloud');
    // and a press is a press again: nothing of the tool is left to cancel it
    const cancelled = await page.evaluate(() => {
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 });
      document.querySelector('main h1').dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    if (cancelled) fail('switched off, a press on the page was still cancelled');
  }
  out.push(...(await hygiene()));
  await done();
  return out;
}

/** Text a visitor can see is still visible: the set of text-bearing elements hidden after a full scroll. */
const hiddenAfterScroll = async (page) => {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < h; y += 500) { await page.evaluate((y) => window.scrollTo(0, y), y); await sleep(120); }
  await sleep(900);
  return page.evaluate(() => {
    const out = [];
    for (const e of document.querySelectorAll('main *')) {
      if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      for (let p = e; p && p !== document.documentElement; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (parseFloat(cs.opacity) < 0.05 || cs.visibility === 'hidden') { out.push(`${e.tagName}:${e.textContent.trim().slice(0, 30)}`); break; }
      }
    }
    return out;
  });
};

async function checkMenuMotion() {
  const out = [];
  const fail = (m) => out.push(`menu, stop animations: ${m}`);
  const KEYS = ['stop-animations', 'seizure-safe', 'adhd-friendly'];
  const PLAYERS = {
    '/': [['hero', '.nc-hero__media', 0], ['carousel', '[data-vc-stage]', 0], ['band', '[data-band-film]', 0]],
    '/services/laser-treatments': [['treatment0', 'video[data-autoplay]', 0]],
    '/about': [['treatment0', 'video[data-autoplay]', 0], ['treatment1', 'video[data-autoplay]', 1]],
  };
  const playing = (page, who) =>
    page.evaluate((who) => {
      const pick = { hero: '[data-hero-film] video', carousel: '[data-vc-stage] .vc-slide.is-active video', band: '[data-band-film] video' };
      const v = who.startsWith('treatment') ? document.querySelectorAll('video[data-autoplay]')[Number(who.slice(9))] : document.querySelector(pick[who]);
      return v ? !v.paused : false;
    }, who);
  const bring = async (page, sel, i) => {
    await page.evaluate((sel, i) => { const r = document.querySelectorAll(sel)[i].getBoundingClientRect(); window.scrollTo(0, Math.max(0, scrollY + r.top - Math.max(0, (innerHeight - r.height) / 2))); }, sel, i);
    await sleep(900);
  };
  const away = async (page, sel, i) => {
    await page.evaluate((sel, i) => { const r = document.querySelectorAll(sel)[i].getBoundingClientRect(); const top = scrollY + r.top; window.scrollTo(0, top > innerHeight * 2 ? 0 : document.documentElement.scrollHeight); }, sel, i);
    await sleep(600);
  };
  const input = async (page) => { await page.mouse.move(300, 300); await page.keyboard.press('Shift'); };

  // 1. Mid-visit, each control, each player.
  for (const [path, players] of Object.entries(PLAYERS)) {
    const { page, hygiene, done } = await open(path, DESKTOP, { on: motionBrowser });
    await input(page);
    await launcherPress(page, 'Enter'); // builds the menu
    await page.keyboard.press('Escape');
    await sleep(200);
    for (const [who, sel, i] of players) {
      for (const key of KEYS) {
        await bring(page, sel, i);
        if (!(await playing(page, who))) { fail(`${path}: ${who} was not playing before ${key} was tried`); continue; }
        const mark = await page.evaluate(() => window.__film.length);
        await pressMenu(page, key);
        await sleep(450);
        if (await playing(page, who)) fail(`${path}: ${key} did not pause ${who}`);
        await away(page, sel, i);
        await bring(page, sel, i);
        const log = await page.evaluate((mark) => window.__film.slice(mark), mark);
        if (log.includes(`play ${who}`)) fail(`${path}: ${who} started by itself while ${key} was on`);
        await pressMenu(page, key);
        await sleep(600);
        if (!(await playing(page, who))) fail(`${path}: ${who} did not resume when ${key} was switched off`);
      }
    }
    out.push(...(await hygiene()));
    await done();
  }

  // 2. Nothing a visitor could see before is lost when the switch is thrown mid-visit.
  {
    const a = await open('/', DESKTOP, { on: motionBrowser });
    const normal = new Set(await hiddenAfterScroll(a.page));
    await a.done();
    const b = await open('/', DESKTOP, { on: motionBrowser });
    await launcherPress(b.page, 'Enter');
    await pressMenu(b.page, 'stop-animations');
    await b.page.keyboard.press('Escape');
    await sleep(300);
    if ((await b.page.evaluate(() => document.documentElement.getAttribute('data-a11y-motion'))) !== 'off') fail('the switch did not set the flag on the page');
    const lost = (await hiddenAfterScroll(b.page)).filter((x) => !normal.has(x));
    if (lost.length) fail(`with the switch on, ${lost.length} piece(s) of text are hidden that show normally: ${lost.slice(0, 3).join(' | ')}`);
    const running = await b.page.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running').length);
    if (running) fail(`${running} animation(s) still running with the switch on`);
    out.push(...(await b.hygiene()));
    await b.done();
  }

  // 3. A fresh page with the choice already saved: nothing ever starts.
  for (const path of Object.keys(PLAYERS)) {
    const { page, hygiene, done } = await open(path, DESKTOP, { on: motionBrowser, storage: '{"lang":"en","states":{"stop-animations":true,"contrast":"low-saturation"},"activeProfile":"seizure-safe"}' });
    await input(page);
    const flagEarly = await page.evaluate(() => document.documentElement.getAttribute('data-a11y-motion'));
    if (flagEarly !== 'off') fail(`${path}: a saved choice did not set the flag at load`);
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < h; y += 450) { await page.evaluate((y) => window.scrollTo(0, y), y); await sleep(160); }
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(900);
    const r = await page.evaluate(() => ({ plays: window.__film.filter((l) => l.startsWith('play ')), motion: window.__motionSeen }));
    if (r.plays.length) fail(`${path}: with the choice saved, a film was started by the page: ${[...new Set(r.plays)].join(', ')}`);
    if (r.motion) fail(`${path}: with the choice saved, the page still switched its choreography on`);
    out.push(...(await hygiene()));
    await done();
  }
  return out;
}

// ---------------------------------------------------------------- self-test

const fixture = (body, head = '') => ({
  type: 'text/html; charset=utf-8',
  body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>fixture</title>${head}</head><body><a href="#main">Skip to content</a><main id="main">${body}</main></body></html>`,
});
const FIXTURES = {
  '/__t/no-ring': fixture('<p><a href="/a">one</a> <a href="/b" style="outline:none">two</a> <a href="/c">three</a></p>'),
  '/__t/covered': fixture('<div style="height:2400px"></div><p><a href="/a">under the bar</a></p><div style="position:fixed;left:0;right:0;bottom:0;height:160px;background:#000"></div>'),
  '/__t/wide': fixture('<div style="width:480px;height:40px;background:#ccc"></div>'),
  '/__t/offsite': fixture('<p>text</p><script src="/__t/noisy.js"></script>'),
  '/__t/no-skip': {
    type: 'text/html; charset=utf-8',
    body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>fixture</title></head><body><a href="/a">Home</a><main id="main"><p><a href="/b">one</a></p></main></body></html>',
  },
  '/__t/noisy.js': { type: 'text/javascript', body: 'console.error("fixture error"); new Image().src = "https://example.invalid/x.png";' },
};

async function runSelfTest() {
  const expect = async (name, promise, test) => {
    const r = await promise;
    const lines = Array.isArray(r) ? r : r.out;
    if (!lines.some(test)) throw new Error(`self-test: the "${name}" check did not fire on its fixture (got: ${JSON.stringify(lines)})`);
  };
  await expect('focus indicator', checkIndicators('/__t/no-ring'), (l) => /no focus indicator on a "two"/.test(l));
  await expect('second Tab stop', checkIndicators('/__t/no-ring', { launcher: true }), (l) => /not the second Tab stop/.test(l));
  await expect('focus not obscured', checkNotObscured('/__t/covered', false), (l) => /hidden behind/.test(l));
  await expect('reflow', checkReflow('/__t/wide'), (l) => /scrolls sideways/.test(l));
  await expect('console error', checkReflow('/__t/offsite'), (l) => /console error: fixture error/.test(l));
  await expect('CSP / outside request', checkReflow('/__t/offsite'), (l) => /CSP violation|left the test server/.test(l));
  await expect('skip link', checkSkipLink('/__t/no-skip'), (l) => /not the skip link/.test(l));
  // And the other way: a clean fixture must come back clean, or the checks cry wolf.
  const clean = await checkSkipLink('/__t/wide');
  if (clean.length) throw new Error(`self-test: the skip-link check failed a page that has one (${JSON.stringify(clean)})`);
  console.log('test:a11y-interaction: self-test passed (7 checks fired on their fixtures).');
}

// ---------------------------------------------------------------- run

function builtPages() {
  const out = [];
  const walkDir = (dir) => {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      if (statSync(p).isDirectory()) { if (e !== 'pagefind' && e !== '_astro') walkDir(p); }
      else if (e.endsWith('.html')) {
        const rel = relative(dist, p).split(sep).join('/');
        out.push(rel === 'index.html' ? '/' : rel.endsWith('/index.html') ? `/${rel.slice(0, -'/index.html'.length)}` : `/${rel}`);
      }
    }
  };
  walkDir(dist);
  return out.sort();
}

const server = await serveDist(PORT, selfTest ? FIXTURES : {});
base = server.base;
const launch = (reduced) =>
  firefox
    ? puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: true, extraPrefsFirefox: { 'ui.prefersReducedMotion': reduced ? 1 : 0 } })
    : puppeteer.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--mute-audio', ...(reduced ? ['--force-prefers-reduced-motion'] : [])] });
browser = await launch(true);
// The menu is tested only while it is on the built site (siteConfig.accessibilityMenu).
const menuOn = !selfTest && readFileSync(join(dist, 'index.html'), 'utf8').includes('data-a11y-launcher');
if (menuOn) motionBrowser = await launch(false);

let failures = [];
try {
  if (selfTest) await runSelfTest();
  else {
    const say = (label, n, extra = '') => console.log(`  ${n ? 'FAIL' : 'ok  '} ${label}${extra}`);
    for (const p of PAGES) {
      if (!wanted(p)) continue;
      const a = await checkSkipLink(p);
      const b = await checkIndicators(p, { launcher: menuOn });
      const c = await checkNotObscured(p, false);
      const d = await checkNotObscured(p, true);
      const all = [...a, ...b.out, ...c.out, ...d.out];
      say(p, all.length, ` (${b.count} stops at 1280, ${c.count} forwards and ${d.count} backwards at 390)`);
      failures.push(...all);
    }
    const pages = wanted('no sideways scroll at 320px') ? builtPages() : [];
    let reflow = [];
    for (const p of pages) reflow.push(...(await checkReflow(p)));
    if (pages.length) say(`no sideways scroll at 320px, ${pages.length} built pages`, reflow.length);
    failures.push(...reflow);
    for (const [vp, label] of [[DESKTOP, '1280x900'], [PHONE, '390x844']]) {
      if (!wanted(`hero film pause button, ${label}`)) continue;
      const h = await checkHero(vp, label);
      say(`hero film pause button, ${label}`, h.length);
      failures.push(...h);
    }
    if (!menuOn) console.log('  --   the accessibility menu is switched off in this build: its checks did not run');
    else {
      const step = async (label, fn) => {
        if (!wanted(label)) return;
        const r = await fn();
        say(label, r.length);
        failures.push(...r);
      };
      await step('menu: keyboard, state, names, storage, closing (home, 1280)', () => checkMenuBasics('/', DESKTOP, '1280x900'));
      await step('menu: the same on a landing page at 390', () => checkMenuBasics('/go/wrinkle-relaxers', PHONE, '390x844'));
      await step('menu: with scripts off the control is a link', checkMenuNoScript);
      await step('menu: the dyslexia font comes from the site', checkMenuFont);
      await step('menu: storage blocked, no cookie', checkMenuStorageBlocked);
      await step('menu: saved choices', checkMenuSaved);
      await step('menu: text size', checkMenuTextSize);
      await step('menu: page structure by keyboard', checkMenuStructure);
      await step('menu: no blocking dialog on a phone', checkMenuNotice);
      await step('menu: the corner control reopens the menu after every setting', checkMenuReopens);
      await step('menu: read aloud leaves links, buttons and the corner control working', checkMenuReadAloud);
      for (const [label, storage] of [['line height on', '{"lang":"en","states":{"line-height":true},"activeProfile":""}'], ['text at 120%', '{"lang":"en","states":{"fontSize":1.2},"activeProfile":""}']]) {
        await step(`menu: the phone bar with ${label}`, async () => [
          ...(await checkNotObscured('/go/wrinkle-relaxers', false, { storage, label })).out,
          ...(await checkNotObscured('/go/wrinkle-relaxers', true, { storage, label })).out,
        ]);
      }
      await step('menu: stop animations on all four film players', checkMenuMotion);
    }
  }
} catch (err) {
  failures.push(String(err && err.stack ? err.stack : err));
} finally {
  await browser.close();
  if (motionBrowser) await motionBrowser.close();
  await server.close();
}

if (failures.length) {
  console.error(`\ntest:a11y-interaction: ${failures.length} failure(s)`);
  for (const f of [...new Set(failures)]) console.error(`  - ${f}`);
  process.exit(1);
}
if (!selfTest) console.log(`test:a11y-interaction: passed${firefox ? ' (Firefox)' : ''}.`);
