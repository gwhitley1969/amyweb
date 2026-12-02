#!/usr/bin/env node
/**
 * Accessibility interaction gate (BUILD_SPEC §12; DECISIONS 2026-12-01).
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
 *      violation, on any page this test opens.
 *
 * THE FILM STAND-IN. Every film file is served from another host
 * (siteConfig.mediaBase), so a test that let films load would both leave
 * the test server and depend on the network. Before any page script runs,
 * play / pause / paused / load on the media element are replaced in the
 * page and a <source>'s address is kept off the wire. The stand-in emits
 * the events the players wait for and keeps a log (window.__film), so the
 * test reads exactly which player was asked to play or pause, and when.
 *
 * `--self-test` proves each check fires, on fixture pages served from
 * memory, before a passing run is trusted. `--firefox` runs the same
 * checks in the installed Firefox (by hand; CI runs Chrome).
 *
 * A TRAP, recorded so it is not rediscovered: in headless Firefox, tabbing
 * past a page's last control hands focus to the browser's toolbar; the
 * page then reports document.hasFocus() false and Enter/Space no longer
 * activate native buttons. So a page that has been walked to its end is
 * never used for another step: each check opens its own page.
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
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const NARROW = { width: 320, height: 640, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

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
  const who = (el) => (el.closest && el.closest('[data-hero-film]') ? 'hero' : el.className || 'video');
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
    size: r.width > 0 && r.height > 0,
    indicator: !!indicator,
    covered,
    outside,
    by,
  };
};

// ---------------------------------------------------------------- harness

let browser;
let base;

async function open(path, viewport, { first = 0.2, before } = {}) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const seen = { console: [], offsite: [] };
  page.on('console', (m) => { if (m.type() === 'error') seen.console.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => seen.console.push(`pageerror ${String(e).slice(0, 160)}`));
  page.on('request', (rq) => {
    const u = rq.url();
    if (/^https?:/.test(u) && !u.startsWith(base)) seen.offsite.push(u.slice(0, 90));
  });
  await page.evaluateOnNewDocument(filmStandIn, first);
  if (before) await page.evaluateOnNewDocument(before);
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
  return { page, hygiene };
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
  const { page, hygiene } = await open(path, DESKTOP);
  const out = [];
  await page.keyboard.press('Tab');
  await sleep(80);
  const first = await page.evaluate(() => (document.activeElement.textContent || '').trim());
  if (first !== 'Skip to content') out.push(`${path}: first Tab stop is "${first.slice(0, 40)}", not the skip link`);
  else {
    await page.keyboard.press('Enter');
    await sleep(150);
    await page.keyboard.press('Tab');
    await sleep(80);
    const r = await page.evaluate(() => ({ hash: location.hash, inMain: !!document.activeElement.closest('#main') }));
    // A page whose main holds no control (the 404 page's is a single link) still moves focus on; the hash is the proof the link ran.
    if (r.hash !== '#main') out.push(`${path}: the skip link did not move to #main`);
  }
  out.push(...(await hygiene()));
  await page.close();
  return out;
}

async function checkIndicators(path) {
  const { page, hygiene } = await open(path, DESKTOP);
  const { stops, trap } = await walk(page);
  const out = [];
  if (trap) out.push(`${path}: keyboard trap at ${trap}`);
  if (stops.length < 3) out.push(`${path}: only ${stops.length} Tab stops found (the walk did not run)`);
  for (const s of stops) {
    if (!s.size) out.push(`${path}: focus on a control with no size: ${s.what}`);
    else if (!s.indicator) out.push(`${path}: no focus indicator on ${s.what}`);
  }
  out.push(...(await hygiene()));
  await page.close();
  return { out, count: stops.length };
}

async function checkNotObscured(path, back) {
  const { page, hygiene } = await open(path, PHONE);
  if (back) {
    // Start from the page's last control, then walk towards the top.
    await page.evaluate(() => {
      const all = [...document.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')]
        .filter((e) => e.getClientRects().length && !e.closest('[inert]'));
      if (all.length) all[all.length - 1].focus();
    });
    await sleep(80);
  }
  const { stops } = await walk(page, { back });
  const out = [];
  for (const s of stops) {
    const inView = 5 - s.outside;
    if (inView === 0) out.push(`${path} (${back ? 'backwards' : 'forwards'}): focused control is off screen: ${s.what}`);
    else if (s.covered === inView) out.push(`${path} (${back ? 'backwards' : 'forwards'}): focused control is hidden behind ${s.by}: ${s.what}`);
  }
  out.push(...(await hygiene()));
  await page.close();
  return { out, count: stops.length };
}

async function checkReflow(path) {
  const { page, hygiene } = await open(path, NARROW);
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
  await page.close();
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

async function checkHero(viewport, label) {
  const out = [];
  const fail = (m) => out.push(`hero button (${label}): ${m}`);
  // --- autoplay allowed
  {
    const { page, hygiene } = await open('/', viewport);
    const shown = await page.waitForSelector('[data-hero-pause]:not([hidden])', { timeout: 8000 }).catch(() => null);
    if (!shown) {
      fail('never appeared');
      await page.close();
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
    const v = await page.evaluate(async () => {
      const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag21a', 'wcag2aa', 'wcag21aa', 'best-practice'] }, rules: { 'target-size': { enabled: true } } });
      return r.violations.map((x) => `${x.id} x${x.nodes.length} ${x.nodes[0].target.join(' ').slice(0, 60)}`);
    });
    for (const x of v) fail(`axe: ${x}`);
    out.push(...(await hygiene()));
    await page.close();
  }
  // --- autoplay refused: the button offers Play, and one press starts the film
  {
    const { page, hygiene } = await open('/', viewport, { before: () => { window.__filmRefuse = true; } });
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
    await page.close();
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
  await expect('focus not obscured', checkNotObscured('/__t/covered', false), (l) => /hidden behind/.test(l));
  await expect('reflow', checkReflow('/__t/wide'), (l) => /scrolls sideways/.test(l));
  await expect('console error', checkReflow('/__t/offsite'), (l) => /console error: fixture error/.test(l));
  await expect('CSP / outside request', checkReflow('/__t/offsite'), (l) => /CSP violation|left the test server/.test(l));
  await expect('skip link', checkSkipLink('/__t/no-skip'), (l) => /not the skip link/.test(l));
  // And the other way: a clean fixture must come back clean, or the checks cry wolf.
  const clean = await checkSkipLink('/__t/wide');
  if (clean.length) throw new Error(`self-test: the skip-link check failed a page that has one (${JSON.stringify(clean)})`);
  console.log('test:a11y-interaction: self-test passed (6 checks fired on their fixtures).');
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
browser = firefox
  ? await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: true, extraPrefsFirefox: { 'ui.prefersReducedMotion': 1 } })
  : await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--force-prefers-reduced-motion', '--mute-audio'] });

let failures = [];
try {
  if (selfTest) await runSelfTest();
  else {
    const say = (label, n, extra = '') => console.log(`  ${n ? 'FAIL' : 'ok  '} ${label}${extra}`);
    for (const p of PAGES) {
      const a = await checkSkipLink(p);
      const b = await checkIndicators(p);
      const c = await checkNotObscured(p, false);
      const d = await checkNotObscured(p, true);
      const all = [...a, ...b.out, ...c.out, ...d.out];
      say(p, all.length, ` (${b.count} stops at 1280, ${c.count} forwards and ${d.count} backwards at 390)`);
      failures.push(...all);
    }
    const pages = builtPages();
    let reflow = [];
    for (const p of pages) reflow.push(...(await checkReflow(p)));
    say(`no sideways scroll at 320px, ${pages.length} built pages`, reflow.length);
    failures.push(...reflow);
    for (const [vp, label] of [[DESKTOP, '1280x900'], [PHONE, '390x844']]) {
      const h = await checkHero(vp, label);
      say(`hero film pause button, ${label}`, h.length);
      failures.push(...h);
    }
  }
} catch (err) {
  failures.push(String(err && err.stack ? err.stack : err));
} finally {
  await browser.close();
  await server.close();
}

if (failures.length) {
  console.error(`\ntest:a11y-interaction: ${failures.length} failure(s)`);
  for (const f of [...new Set(failures)]) console.error(`  - ${f}`);
  process.exit(1);
}
if (!selfTest) console.log(`test:a11y-interaction: passed${firefox ? ' (Firefox)' : ''}.`);
