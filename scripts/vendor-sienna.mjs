#!/usr/bin/env node
/**
 * The vendored accessibility widget (DECISIONS 2026-12-01, accessibility
 * part 2): builds the copy the site serves, and proves the committed copy
 * is that build.
 *
 * WHAT IS VENDORED. Sienna Accessibility 2.1.0, the last release under the
 * MIT licence (from 2.2.0 the package ships a proprietary LICENSE file,
 * whatever its package.json says: never bump this without the operator).
 * The upstream file comes from node_modules (a devDependency pinned to the
 * exact version, the gsap/lenis precedent) and is accepted only by its
 * sha256. The served copy differs from it in exactly two places, each of
 * which must be found exactly once or the build stops:
 *
 *   1. the dyslexia font's @font-face rule pointed at another host (which
 *      the site's Content-Security-Policy refuses); it now points at the
 *      copy in this folder;
 *   2. the cookie it writes when browser storage is unavailable is removed
 *      (the site sets no cookie; with storage blocked the menu still works
 *      on the page and simply does not remember).
 *
 * THE FONT is OpenDyslexic, from its author's own repository at a pinned
 * commit, NOT from @fontsource: the font's licence (SIL OFL 1.1) reserves
 * the name, the licence's own FAQ treats a subset as a modified version,
 * and @fontsource ships a subset. The author's compiled file carries no
 * such question. It is accepted only by its sha256.
 *
 * MODES
 *   --check      (CI, no network) rebuild the script in memory and compare
 *                it byte for byte with the committed file; check the
 *                committed font and licence files against their hashes.
 *   --rebuild    (by hand) write the script and its licence from
 *                node_modules, fetch the font and its licence from the
 *                pinned commit, refuse either on a wrong hash.
 *   --self-test  prove the guards fire: a wrong upstream hash, a missing
 *                patch target, a doubled patch target, a tampered copy.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const UPSTREAM_JS = join(root, 'node_modules/sienna-accessibility/dist/sienna-accessibility.umd.js');
const UPSTREAM_LICENSE = join(root, 'node_modules/sienna-accessibility/LICENSE');
const OUT = join(root, 'public/js/vendor/sienna');

export const FILES = {
  js: 'sienna-accessibility-2.1.0.umd.js',
  license: 'LICENSE.txt',
  font: 'OpenDyslexic-Regular.woff2',
  ofl: 'OFL.txt',
};
const FONT_COMMIT = '1824da5c0e41dc3e13ffc7f3a636dcaf695d61b7';
const FONT_BASE = `https://raw.githubusercontent.com/antijingoist/opendyslexic/${FONT_COMMIT}`;
export const SHA256 = {
  upstream: 'b568fcecb068165114fbc9904012789df61348e5fea301e1773a1fe754e4b92b',
  font: '0441bc21071e42db57c217f93fbc48d3b55a2987c02814c94dc93621c42e8695',
  ofl: 'caafcccfb70fc72458fcbda812ec8f0a06cb300cbabb87eabbb30b946124394b',
};

export const PATCHES = [
  {
    name: 'the dyslexia font rule',
    from: '@font-face {font-family: OpenDyslexic3;src: url("https://website-widgets.pages.dev/fonts/OpenDyslexic3-Regular.woff") format("woff"), url("https://website-widgets.pages.dev/fonts/OpenDyslexic3-Regular.ttf") format("truetype");}',
    to: `@font-face {font-family: OpenDyslexic3;src: url("/js/vendor/sienna/${FILES.font}") format("woff2");font-display: swap;}`,
  },
  {
    name: 'the cookie write',
    from: 'document.cookie=e+"="+i+";"+n+";path=/"',
    to: 'void 0',
  },
];

const HEADER = `/*!
 * needlegirlie.com: a vendored copy. Do not edit by hand.
 * Source: sienna-accessibility@2.1.0 (npm), dist/sienna-accessibility.umd.js,
 *   sha256 ${SHA256.upstream}
 *   MIT licence: LICENSE.txt beside this file, and the banner below.
 * Built by scripts/vendor-sienna.mjs, which changes exactly two things:
 *   1. the dyslexia font loads from this folder, not from another host;
 *   2. the cookie fallback write is removed.
 * Rebuild: node scripts/vendor-sienna.mjs --rebuild
 */
`;

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const lf = (text) => text.replace(/\r\n?/g, '\n');

/** The served script, from the upstream bytes. Throws on anything unexpected. */
export function build(upstream, { expected = SHA256.upstream, patches = PATCHES } = {}) {
  const got = sha256(upstream);
  if (got !== expected) {
    throw new Error(`upstream file is not the pinned one: sha256 ${got}, expected ${expected}`);
  }
  let text = upstream.toString('utf8');
  for (const p of patches) {
    const n = text.split(p.from).length - 1;
    if (n !== 1) throw new Error(`patch target found ${n} times, expected exactly once: ${p.name}`);
    text = text.replace(p.from, () => p.to);
  }
  for (const p of patches) {
    if (text.includes(p.from)) throw new Error(`patch target still present after patching: ${p.name}`);
  }
  return Buffer.from(HEADER + text, 'utf8');
}

/** Problems with the committed copies; an empty list means they are the build. */
export function check({ upstream, upstreamLicense, read }) {
  const problems = [];
  const built = build(upstream);
  const committed = read(FILES.js);
  if (!committed) problems.push(`${FILES.js} is missing: run --rebuild`);
  else if (!committed.equals(built)) problems.push(`${FILES.js} is not what the build produces (edited by hand, or built from another file): run --rebuild`);
  const lic = read(FILES.license);
  if (!lic) problems.push(`${FILES.license} is missing`);
  else if (lf(lic.toString('utf8')) !== lf(upstreamLicense.toString('utf8'))) problems.push(`${FILES.license} is not the upstream licence text`);
  for (const key of ['font', 'ofl']) {
    const f = read(FILES[key]);
    if (!f) problems.push(`${FILES[key]} is missing`);
    else if (sha256(key === 'ofl' ? Buffer.from(lf(f.toString('utf8'))) : f) !== SHA256[key]) problems.push(`${FILES[key]} is not the pinned file (sha256 mismatch)`);
  }
  return problems;
}

function selfTest() {
  const fake = Buffer.from(`/* banner */ a(){${PATCHES[0].from}} b(){${PATCHES[1].from}}`);
  const opt = { expected: sha256(fake) };
  const throws = (name, fn, re) => {
    try { fn(); } catch (e) { if (re.test(e.message)) return; throw new Error(`self-test: "${name}" failed for the wrong reason: ${e.message}`); }
    throw new Error(`self-test: "${name}" did not fire`);
  };
  // 1. the happy path really patches both places
  const out = build(fake, opt).toString('utf8');
  if (out.includes('website-widgets.pages.dev') || out.includes('document.cookie=') || !out.includes(`/js/vendor/sienna/${FILES.font}`) || !out.includes('void 0')) throw new Error('self-test: the build did not apply both patches');
  // 2. a file that is not the pinned one
  throws('wrong upstream hash', () => build(fake), /not the pinned one/);
  // 3. a patch target that is gone
  const gone = Buffer.from(fake.toString().replace(PATCHES[1].from, 'x'));
  throws('missing patch target', () => build(gone, { expected: sha256(gone) }), /found 0 times/);
  // 4. a patch target that appears twice
  const twice = Buffer.from(fake.toString() + PATCHES[1].from);
  throws('doubled patch target', () => build(twice, { expected: sha256(twice) }), /found 2 times/);
  // 5. a committed copy that was edited
  if (existsSync(UPSTREAM_JS)) {
    const upstream = readFileSync(UPSTREAM_JS);
    const good = build(upstream);
    const tampered = Buffer.from(good.toString('utf8').replace('void 0', 'void 1'));
    const files = { [FILES.js]: tampered };
    const problems = check({ upstream, upstreamLicense: readFileSync(UPSTREAM_LICENSE), read: (n) => files[n] ?? null });
    if (!problems.some((p) => /not what the build produces/.test(p))) throw new Error('self-test: a tampered copy was not caught');
    if (!problems.some((p) => /is missing/.test(p))) throw new Error('self-test: a missing file was not caught');
  }
  console.log('check:vendor: self-test passed (5 guards fired).');
}

async function rebuild() {
  if (!existsSync(UPSTREAM_JS)) throw new Error('node_modules/sienna-accessibility not found: run `npm ci` first.');
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, FILES.js), build(readFileSync(UPSTREAM_JS)));
  writeFileSync(join(OUT, FILES.license), lf(readFileSync(UPSTREAM_LICENSE, 'utf8')));
  for (const [key, path] of [['font', `compiled/${FILES.font}`], ['ofl', 'OFL.txt']]) {
    const res = await fetch(`${FONT_BASE}/${path}`);
    if (!res.ok) throw new Error(`could not fetch ${path}: HTTP ${res.status}`);
    const body = Buffer.from(await res.arrayBuffer());
    const got = sha256(body);
    if (got !== SHA256[key]) throw new Error(`${path} is not the pinned file: sha256 ${got}`);
    writeFileSync(join(OUT, FILES[key]), body);
  }
  console.log(`check:vendor: rebuilt ${Object.values(FILES).join(', ')} in public/js/vendor/sienna/.`);
}

const args = process.argv.slice(2);
try {
  if (args.includes('--self-test')) selfTest();
  else if (args.includes('--rebuild')) await rebuild();
  else if (args.includes('--check')) {
    if (!existsSync(UPSTREAM_JS)) throw new Error('node_modules/sienna-accessibility not found: run `npm ci` first.');
    const read = (name) => (existsSync(join(OUT, name)) ? readFileSync(join(OUT, name)) : null);
    const problems = check({ upstream: readFileSync(UPSTREAM_JS), upstreamLicense: readFileSync(UPSTREAM_LICENSE), read });
    if (problems.length) {
      console.error(`check:vendor: ${problems.length} problem(s)`);
      for (const p of problems) console.error(`  - ${p}`);
      process.exit(1);
    }
    console.log('check:vendor: the vendored widget, its font and both licence files are the pinned builds.');
  } else {
    console.error('usage: node scripts/vendor-sienna.mjs --check | --rebuild | --self-test');
    process.exit(2);
  }
} catch (err) {
  console.error(`check:vendor: ${err.message}`);
  process.exit(1);
}
