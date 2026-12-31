# BUILD_SPEC.md — needlegirlie.com (Website v1)

**Client:** Amy Palacios, FNP — brand: **Needle Girlie** (needlegirlie.com)
**Provider:** Xtend-AI, LLC (solo architect/developer, working through Claude Code)
**Governs:** the Phase 2 Website build under the Needle Girlie Website SOW.
**Companion:** `CLAUDE.md` (repo constitution — its hard constraints always apply).

---

## 1. Overview & goals

Amy Palacios has run her aesthetics practice since 2017. Her services currently
share a website with other independent providers at the same location — some
offering overlapping treatments with their own booking links. This site gives
her brand, **Needle Girlie**, its own dedicated home so there is zero confusion
about who a visitor is booking with.

The site must:

1. Look **premium and glamorous** — "serious glamour": luxury-editorial
   presence carried by a licensed clinician's credibility. Never
   clinical-sterile, never cheap-cute. (Amended 2026-07-18 per client
   direction — see docs/DECISIONS.md.)
2. **Convert** — every page routes cleanly to booking an appointment (the
   online-booking handoff, §9) or requesting a consultation.
3. **Be found** — local SEO for treatment searches near Charlotte / Harrisburg, NC.
4. **Be fast** — Core Web Vitals "good" on mobile; this audience is mobile-first.
5. **Be accessible** — WCAG 2.2 AA as a legal-risk control, not a nice-to-have.
6. **Stay compliant** — every word factual; the claim rulebook in §8 governs all copy.
7. **Be maintainable by one person** — provider-managed content in Git; no CMS in v1.

Explicitly **not** in v1: any backend/server code, the AI assistant (Phase 3,
mobile app), user accounts, e-commerce/payments, before/after galleries (one
scoped exception, 2026-08-21: the weight-loss page's three client photo
pairs under operator override — §8.3/§8.9; and, 2026-10-02, the laser
page's IPL-session film, whose closing shots show a client's skin after
a treatment — operator override, same sections; and, 2026-10-29, the home
carousel's ATTIVA reel, which carries the device maker's three
results-comparison photo pairs — operator override, same sections; since
2026-11-06 the same film also plays on /services/body-contouring),
testimonials, contact
forms, any other provider's services.

## 2. Architecture

```
Visitor (mobile-first)
   │
   ▼
Azure Front Door (Standard) ── client's subscription (needlegirlie tenant)
   │  custom domains: needlegirlie.com (canonical) + www (301 → apex)
   │  managed TLS · HTTPS redirect · edge cache · compression
   │  [Phase 3 will add /api/* → Container Apps — NOT built now]
   ▼
Azure Static Web Apps (Standard) — origin, locked to Front Door in production
   │  (allowedIpRanges: AzureFrontDoor.Backend + required X-Azure-FDID header)
   ▲
GitHub Actions ── build → quality gates → deploy → purge Front Door cache
   ▲
GitHub repo ── Astro 5 static site, content in Markdown/MDX
```

Facts already true: DNS for needlegirlie.com is hosted in Azure DNS in the
client's subscription (`needlegirlie.onmicrosoft.com` tenant). The domain is
registered. `needlegirl.com` is owned but is **not** used in v1 (there will be a redirect in DNS on Azure, where www.needlegirl.com will point to www.needlegirlie.com).
`needlegirly.com`, a misspelling Amy bought on 2026-10-31, is redirect-only
in the same way: it and its www 301 to the apex at Front Door (DECISIONS
2026-10-31).

Canonicalization: **apex `needlegirlie.com` is canonical**; `www` 301-redirects
to apex at Front Door (Azure DNS alias record supports apex → Front Door).
All HTTP → HTTPS at the edge.

SWA notes: Standard tier (per-PR preview environments — public since
2026-07-21 at operator direction, noindexed via preview.json header;
99.95% SLA). Deployment size limit ~500 MB. The escape valve for heavy
media — a dedicated Blob origin behind the same Front Door — was
**BUILT 2026-08-17** (operator decision, external-audit Finding 5):
films serve as `media.needlegirlie.com/<file>.mp4` (route `media` →
storage container `media`, Bicep in `infra/storage.bicep` +
`infra/frontdoor.bicep`; publish procedure in docs/RUNBOOK.md
"Publishing a film"). The stable hostname is deliberate: PR previews
play exactly what production plays. WebVTT captions stay in-repo
(public/media/, same-origin — compliance audit trail; no CORS needed),
and `media-src` in both CSP templates admits the media host.

## 3. Repo structure

As mapped in CLAUDE.md. Additional conventions:

- `src/content/treatments/` — one MDX file per treatment line (9 files), schema in §7.
- `src/content/config.ts` — zod schemas; treat schema changes as reviewed changes.
- `public/` — favicon set (`favicon.ico` 16/32/48 + `icons/apple-touch-icon.png`,
  derived from the logo 2026-09-15), robots.txt (generated), official store
  badges (Phase 4 asset — placeholder only for now).
- Brand logo source files are provided by the operator — since 2026-09-15 the
  client's transparent-background raster master (the "b" delivery, RGBA,
  2172px wide), archived in `src/assets/brand/source/` (docs/BRAND-ASSETS.md;
  DECISIONS same date). Derive favicon/OG variants from it by cropping
  (`scripts/derive-logo.mjs`); never redraw or restyle the logo. *Scoped
  override (operator, 2026-09-15, after the flag — DECISIONS the fifth
  addendum): the script re-maps the master's colour to the home hero's
  "made personal." accent (pink-300 lettering over the neon-500 glow) by a
  recorded OKLCH transform; shapes and alpha are untouched. Changing the
  target colours or dropping the re-map requires the human operator.* Ask
  for transparent exports, never files on solid black: keying is possible
  but its derivatives break the image budgets (DECISIONS 2026-09-15).

## 4. Technical configuration requirements

### Astro

- Astro 5.x, `output: 'static'`, `site: 'https://needlegirlie.com'`.
- Integrations: `@astrojs/sitemap`, `@astrojs/mdx`, Tailwind v4 (Vite plugin).
- `trailingSlash: 'never'` (pick once, keep canonical URLs consistent).
- View Transitions optional; only if it costs no JS budget and respects
  `prefers-reduced-motion`.

### staticwebapp.config.json — generated, two variants

`scripts/generate-swa-config.mjs` writes the config into the build output from
templates in `config/swa/`:

- **production.json** — includes the Front Door lockdown:
  - `networking.allowedIpRanges: ["AzureFrontDoor.Backend"]`
  - `forwardingGateway.requiredHeaders["X-Azure-FDID"] = {{FRONT_DOOR_ID}}`
  - `forwardingGateway.allowedForwardedHosts = ["needlegirlie.com", "www.needlegirlie.com"]`
- **preview.json** — **no** lockdown (PR previews must stay reachable);
  previews are PUBLIC (password protection removed at operator direction,
  DECISIONS 2026-07-21 — the auth cookie looped in Chrome and blocked
  reviews) and carry `X-Robots-Tag: noindex, nofollow` so unapproved
  drafts never index. Share preview links with Amy directly.

Both variants set:

- `globalHeaders`:
  - `Content-Security-Policy` — strict; `default-src 'self'`; allow the
    analytics script origin (§11), `frame-src https://www.youtube-nocookie.com`
    (only if video embeds ship in v1); no `unsafe-inline` scripts (Astro
    inline styles may require `style-src 'unsafe-inline'` — minimize).
    *Since 2026-10-12 (operator decision after the flag — DECISIONS same
    date): `script-src` also carries `'wasm-unsafe-eval'`, for site
    search's WebAssembly engine (Pagefind). It allows compiling
    WebAssembly only; script sources stay `'self'` and inline scripts
    stay refused.*
    *Consequence, learned 2026-08-14 (DECISIONS): Astro inlines component
    scripts under 4KB into the HTML, which this CSP silently kills on the
    host while header-less local servers pass them. Site scripts therefore
    live as static files in `public/js/`, referenced by literal
    `is:inline src` tags; local testing of built pages must apply the
    generated SWA headers. Never fix via `assetsInlineLimit: 0` — it
    un-inlines page CSS and regresses LCP budgets.*
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy` — deny camera, microphone, geolocation, interest-cohort.
- Cache headers: `/_astro/*` → `Cache-Control: public, max-age=31536000, immutable`;
  HTML → short max-age (rely on Front Door purge on deploy).
- Custom 404 page (branded, helpful, routes to Home / Book).
- One vendored third-party script (2026-12-01; DECISIONS same date): the
  accessibility menu's widget, in `public/js/vendor/sienna/`, built and
  checked by `scripts/vendor-sienna.mjs` (`npm run check:vendor`). It is
  same-origin like every script, so the headers above are unchanged by
  it; `src/styles/global.css` keeps that folder out of Tailwind's class
  scan (`@source not`), because a scanned script adds rules to the
  stylesheet.

Preview builds additionally set `<meta name="robots" content="noindex, nofollow">`
site-wide via `PUBLIC_ENV !== 'production'`.

## 5. Design system & design process

### Process (mandatory, before any UI code)

Work in two passes. First produce a **design plan**: 4–6 named palette hex
values, the two typefaces and their roles, a one-paragraph layout concept per
key template (Home, Treatment page), and **one signature element** the site
will be remembered by. Then **self-critique the plan**: if any part of it is
what you'd produce for any generic med-spa or any generic "premium" site,
revise it and say what changed. Only then build, following the plan exactly.
Avoid the templated AI looks (cream + serif + terracotta; near-black + acid
accent; broadsheet hairlines) — none of them fit this brand anyway.

### Brand direction

**Serious glamour.** (Amended 2026-07-18 per client direction — see
docs/DECISIONS.md; supersedes "medical-grade playful." Surface amendment
2026-07-23, client-approved: the light interiors wear the **ombre
canvas**.) The brand is bold, pink, and composed — luxury-editorial
carried by a licensed clinician's credibility and her own photography. A
noir shell (header / hero / CTA bands / footer) with light editorial
interiors; oversized Playfair display; uppercase tracked eyebrow labels.
The light ambient surface is the site-wide ombre canvas (2026-07-23,
client direction from her own reference image): each page ramps
blush-50 at the top to brand pink-500 at 80% of the document — pink is
now the atmosphere, so the functional accents invert to ink: eyebrows,
accent rules, links (underline/border-distinguished), outline CTAs, and
focus rings are ink-900 on the canvas; noir surfaces keep their pink-300
family. (Since the 2026-08-27 chip rounds no outline CTA renders on the
light canvas — the black brand chip, `.cta--chip`, took those
placements; the re-ink stands as defense-in-depth, tokens.css COMPANION
RE-INK.) The ramp may never exceed pink-500 (the deepest surface holding
the recorded ink-900 pair, 4.88 — tokens.css OMBRE CANVAS governs).
Noir-bodied pages (/404 — the construction home was the other until it
retired at C8, 2026-08-04) stay flat black. Brand-pink
CTA fills under ink text, hairline rules, a static neon aura on the
sign, and a soft shimmer on the noir accent phrase carry on unchanged.
Photography wears a house grade — cinema-noir on dark bands, a light
wash on light bands. Since 2026-08-17 every photo also wears the arch
frame (`.ng-arch`, global.css — the category-door window generalized
sitewide at the client's direction; DECISIONS 2026-08-17), with four
standing exemptions: the home hero backdrop, all film stages and
posters (the Evolus films' burned-in safety information ships complete
and uncropped; since 2026-08-21 Amy's own site-authored films may wear
the arch's 12px foot corners + hairline via `TreatmentVideo`'s bare
frame when they sit inside a media row — never the arch, and
manufacturer stages stay unmasked), the homepage Instagram post (the
client's named exception), and the lip style-guide diagram. The arch family has one
wide sibling (2026-08-18, DECISIONS same date): the segmental arch —
curve pinned to the top third over straight feet — for a landscape
frame that must show its full content (first use: the
wrinkle-relaxers band, at the client's "everyone visible" direction). Two
2026-08-21 additions (weight-loss, DECISIONS same date): the per-image
crop knob gained its first ASPECT use — a 3:4 arch for a 3:4 master
whose head and feet both matter (the InBody frame) — and `.pair-gallery`,
a block OUTSIDE the arch family for side-by-side client photo pairs:
full frames never cropped or arched (a dome would clip faces; a cropped
pair is an altered pair), the bare film frame's hairline + 12px
corners, stacked and centred at a 30rem cap so every source stays at or
above 2× (retina rule). Since 2026-09-27 the /about lead portrait is the
second frame shown at its master's own shape: a 2:3 arch for a
full-length 2:3 master, which the 4:5 window would cut at the ankles
(operator direction; DECISIONS same date). Motion is scroll-driven
and sparse; nothing pulses except the sign's slow breath (since 2026-09-03 the
vocabulary also carries four transform-only moves — the hero still's one-shot
settle, a scroll-scrubbed drift on full-bleed band photos (no consumer since
2026-09-25, when the home van band's photo became a film panel — DECISIONS same
date; the primitive stays), a staggered rise for
rows of plates, and a 1.03 hover scale on arched photos inside whole-card links,
none of which pulse; the carousel's slide settle was withdrawn 2026-09-04 with
the band's concept composition; DECISIONS 2026-09-03). Since 2026-09-04 the HOME
page also carries a scripted layer — self-hosted GSAP + Lenis, the neon switch-on,
the word-by-word headline and openers, the hero film's fade-in (since 2026-09-17 one looping file — no scripted dissolves), the scrubbed hero
exit, the dealt doors, the arch reveals, the band parallax (retired 2026-09-25 with
the band photo), the cursor light — the
one scripted exception to the closed CSS vocabulary (the global.css motion header;
CLAUDE.md's fourth consumer; DECISIONS 2026-09-03, the home entry's adoption
paragraph).
Since 2026-08-14 the noir shell includes
the home's cinematic video stage — seven films crossfading
chromeless on full-bleed noir (the operator's "Audi treatment";
DECISIONS 2026-08-14; the fourth film joined 2026-08-17, the fifth —
the Evolysse film, played first — 2026-09-25, the sixth — Amy's ATTIVA
reel, played fourth — 2026-10-29, the seventh — a Re-Q Health reel,
played fourth, ATTIVA moving to fifth — 2026-11-03; the
stage-surface question, noir vs
arch-on-ombre, is an open client call — docs/REDESIGN.md). Playfulness is retired from
the design language; personality lives in the type, the photography, and
Amy's singular voice.

**Signature elements:** the section opener — an eyebrow label over a short
magenta accent rule that traces in — and the sign's static aura. The
chevron motif is retired from UI chrome (client, 2026-07-18 — see
docs/DECISIONS.md) and, since the 2026-09-15 logo, from the logo artwork
too — the new mark carries no chevron run (DECISIONS same date).

### Color tokens (sampled from the 2026-07 logo sources; values retained unchanged for the 2026-09-15 metallic mark — DECISIONS same date)

| Token | Provisional value | Role |
|---|---|---|
| `--ng-pink-500` | `#EC4899`-range (sample logo) | Brand hot pink — display text ≥ 24px bold, graphics, motifs only |
| `--ng-magenta-600` | `#D6127D`-range (sample logo) | Deep brand magenta — large accents, display-accent text on light (service-card edge/ring role retired 2026-07-22 — fails non-text contrast on the client card pinks) |
| `--ng-pink-300` | `#F9A8D4`-range | Tints, chevrons, decorative |
| `--ng-blush-50` | `#FDF2F8`-range | Ombre canvas start (site-wide, 2026-07-23) + soft ambient bands (ConceptHome) |
| `--ng-ink-900` | near-black w/ warm cast (e.g. `#221820`) | Body text |
| `--ng-ink-pink` | darkened magenta achieving **≥ 4.5:1 on white** (e.g. `#B00A67`-range — verify) | Links, small-text accents, button text pairings |

**Contrast rules (hard):** brand hot pinks fail WCAG AA on white at body sizes.
Body-size pink text uses `--ng-ink-pink` only. Buttons: white text on
`--ng-magenta-600`/`--ng-ink-pink` fills, verified ≥ 4.5:1. Every token pair
used for text is contrast-verified before use; record the verified pairs in
`src/styles/tokens.css` comments.

**Service-card state pair (client-picked, 2026-07-22 — final after a
four-round preview iteration, DECISIONS same date):** the /services
cards rest on `--ng-card-rest: #f4cae2` and deepen to
`--ng-card-hover: #efb1d5` when highlighted; the highlight draws a 2px
`--ng-ink-pink` ring on all four sides and colors the title the same
(3.81:1 on the highlight pink — every pair in the tokens.css header
table). Client-trialed and rejected for the ring/title role: `#ff4f8b`
(2.13:1) and the logo-lips neon `#fe019a` (2.10:1) — both fail WCAG —
and plum `#a83b71` (passes, declined on looks). These exact hexes are
client decisions: do not re-derive them from the palette ramp.

**Site-wide boxes (client direction, 2026-07-22, later the same day):**
every box on every page wears the service-card resting pink —
`--ng-card` points at `--ng-card-rest` `#f4cae2` (product cards, deck,
router card, disclaimer block, investigational notice, location card,
about facts). All box edge rules moved magenta-600 → ink-pink
(magenta is 3.11:1 on the card pink, margin-thin against the 3.0
non-text bar; the disclaimer's pink-300 top rule was 1.24:1). In-box
links/tags were ink-pink at 4.60:1 under an operator-accepted
exception to the house 4.7 link-headroom bar (chosen over a darker
in-box pink after the flag, DECISIONS same date) — since the
2026-07-23 site-wide ombre re-inked `--ng-link` to ink-900 on every
light page, in-box links render ink at 11.80:1 and the exception is
dormant (it applies again only if a non-ombre light surface returns).
Blush-50's ambient-band role (ConceptHome) continues; since
2026-07-23 it is also the site-wide ombre canvas start. Noir boxes
stay transparent-outlined.

**Editorial menu cards (client direction, 2026-07-23; photo cards
2026-08-18; compact tiles same day, rev 2):** the services grid
renders as a categorized treatment menu — three groups (Injectables ·
Skin & Body · Wellness, 4/4/4 in `serviceLines` array order, which is
also the 01–12 numbering order), each opened by the section-opener
signature. Grid density (operator scale correction after the first
preview read huge): 2-across compact tiles on phones, one 4-card row
per group from `lg` up. Card anatomy: the client's per-line photo in
the house arch (her mockup, 2026-08-18 — the door anatomy's 4:5
server crop, decorative `alt=""` to the labeled link; photo map +
screening pointer in ServiceLineGrid; srcset [400/640/880] capped at
each photo's crop width so sharp never upscales — 880 serves the
640–1023 two-across band's DPR2 tablets, and `sizes` describes the
IMAGE width), then the Playfair index numeral (ink-pink, 4.60:1 on
the resting pink, decorative `aria-hidden`), Playfair title and
summary (the summary was sans until the 2026-08-15 one-family move —
§5 Typography; on phones the summary is HIDDEN — operator decision —
so the tile is arch + numeral + title + microline, and it returns
from 640px), and a "More information ›" microline pinned to the card
foot (client wording, 2026-07-23) — the microline is ink-900, not
ink-pink (contrast on the hover plate), compacted on the photo tiles
with a phone step that stacks two composed lines only at the 344px
Z Fold cover. All type measures compact ONLY under the `--photo`
variant; text-only cards keep the editorial anatomy. Hover adds a
2px ink-pink rule drawing across the card top (the traced-rule
signature at card scale). The state pair, the ring, and every recorded
contrast pair above are unchanged. Perf: the 12-card photo menu gets
a scoped LHCI budget carve-out on /services + /styleguide only
(assertMatrix, image 384KB / total 512KB — tightened same day from
the initial 640/940 when the compact tiles halved the picks;
measured 298/317KB — DECISIONS 2026-08-18); all other pages keep
the §13 budgets.

**Raised plates (client direction, 2026-07-27):** the menu cards are
elevated, not flat — a two-layer ink-900 shadow with a 1px lit top
facet, rising on hover/focus and settling on press (`.ng-lift`,
global.css). The reason is arithmetic, not taste: the card fill sits
between the ombre canvas endpoints, so plate and canvas cross equal
luminance at 19.6% of the document and bottom at **1.001:1** across an
8–32% band — a band containing the Injectables group, the first cards
seen (tokens.css ELEVATION + OMBRE CANVAS). **Elevation is scoped to
whole-card LINKS only** — the twelve cards and the concept-home
category doors — so it reads as affordance; static boxes and every
compliance block stay flat, because a raised disclaimer implies a
press target that does not exist. This deliberately narrows the
2026-07-22 "every box matches the /services boxes" direction. Derived
from the house framed-print shadow, **never its tilt**. Plates keep
square corners; the 2px radius stays the controls'. An ink-pink-tinted
shadow is banned for this role (1.24:1 at ramp depth). Colors, the
state pair, the ring, and every recorded contrast pair remain
unchanged.

### Typography

**One family — Playfair Display** (variable, upright, self-hosted
@fontsource, WOFF2, `font-display: swap`, latin weight preloaded): the
wordmark's own face carries display AND body/UI, so the site speaks in
the logo's voice everywhere. *(As amended 2026-08-15 — Amy's direction;
DECISIONS same date. Supersedes the original serif-display +
humanist-sans split and the 2026-07-08 DM Sans body choice; DM Sans is
retired. If small tracked-caps microcopy ever shimmers on low-DPI
screens, the fix is weight via the variable axis (400–900), never a
second family.)*
*(One scoped exception, 2026-12-01, DECISIONS same date: the
accessibility menu's dyslexia font, OpenDyslexic. No page loads it by
itself and no site text is set in it; it is fetched and applied only
when a visitor switches it on in the menu, and then it replaces the
page's text face for that visitor. The menu's corner control wears the
widget's own blue (`#0848ca`) with a white figure and ring, the
operator's choice: not a token pair of this section, and not to be
reused anywhere else.)*

- **Display:** Playfair Display at scale, weight 500, tight tracking.
  Used with restraint: headings and the hero.
- **Body/UI:** Playfair Display, weight 400, 17px base (1.0625rem),
  line-height 1.65 — the readability bump that shipped with the
  single-family move.
- The type scale keeps its deliberate 1.25 ratio; generous line-height
  for body (≥ 1.6), tight and confident for display.

### Component inventory (build in Phase B)

Header/nav (as built, redesign round 2026-08-15: a dual-brand header —
the Mobile Aesthetics badge far left, an SVG vector rebuild of the
practice mark that links out to yourmobileaesthetics.com in a new tab
under the constraint-2 scoped exception; the NG wordmark + credential
centered in the row's slack, home link; a persistent outlined Book CTA
and the popover menu button on the right. HYBRID NAV: the zero-JS
Popover-API menu carries Services / About Amy / Visit Amy / Tox Together /
Training at EVERY width (the two "Amy" labels since 2026-09-19 and
2026-09-23; "Tox Together" since 2026-09-27 — it read "Tox To Go" for
a day and, before that, "Mobile", for /mobile, from 2026-09-02) —
there is no inline desktop nav — and Book never hides. Since 2026-09-15
(client direction, DECISIONS the seventh addendum of that date) PHONES
STACK: below 640px the mark sits alone on top, centred, spanning the
container (`min(100vw - 2rem, 380px)` — 358×98 at 390) with the credential
line under it, and the badge (as tall as the wordmark + credential line
since 2026-09-25, Amy's request — 127px from 412px, 121 at 390, 102 at 320;
it was 72px from 2026-09-23), Book, and menu form a utility row beneath;
the header is ~274px tall there at 390 (~286 from 412) and is not sticky.
From 640px the single row holds: wordmark 44vw between 281 and
340px with the badge exactly as tall as the wordmark + credential line
(101–117px); from 1024px the wordmark is `clamp(420px, 46vw, 600px)` beside
the badge, still level with the wordmark + credential line (152–187px), so
the badge never sets the header's height there (the 600px cap is the same
day's "bigger than the badge" direction — the mark still leads at ~3× the
badge's width; the header is ~236px). The one-breakpoint mobile shell of
2026-08-15 fixed the Z Fold-class collision, DECISIONS 2026-08-15), Footer (NAP, social, legal
links, Get-the-App slot), Hero, TreatmentCard, ServiceLineGrid, CTAButton
(variants: book / consult / call), DisclaimerBlock, InvestigationalNotice,
BioteDisclaimer, LocationCard (address, hours, directions link-out),
GetTheApp (feature-flagged, §9), DraftBanner (§7), SEO head component,
JSON-LD component (§10), Breadcrumbs (treatment pages), FAQ block (optional,
only with approved content), BookLink and PracticeLink (the two links a
sentence may hold: "book" to Amy's booking page since 2026-09-19, and —
since 2026-09-27, under CLAUDE.md constraint 2's seventh scoped exception
— the practice's name to the practice site, wherever visible text says
it: the Footer's and the LocationCard's address blocks, three /about
sentences, a skincare sentence and FAQ answer, and the home carousel's
heading. In plain strings both are written as markers,
`src/lib/inlineLinks.ts`. `npm run lint:practice-link`, the last of the
fast gates, fails a built page that names the practice in visible text
outside that link; an FAQ question is the one place the name stays plain).

Quality floor without announcing it: responsive to 360px, visible keyboard
focus on every interactive element, `prefers-reduced-motion` respected (for
every decorative move; the films are the scoped exception — CLAUDE.md
constraint 6, DECISIONS 2026-09-03), no layout shift from fonts or images.

## 6. Sitemap & page specs

| Route | Page | Purpose / key content | Primary CTA |
|---|---|---|---|
| `/` | Home | Hero (brand thesis — see below; since 2026-08-14 the hero photo is Amy's studio-counter portrait; since 2026-09-04 — the adopted home concept, DECISIONS 2026-09-03 and its tweaks — the hero is a film facade over that portrait: the portrait paints (the LCP element, unchanged) and holds the hero alone for `data-first` 5s, then the hero film fades in and loops — since 2026-09-17 the purpose-made living-portrait film (`hero-living-portrait-v10.mp4`, about 11s, 24fps, native loop; since 2026-09-18, at the founders' request, it opens on the hair shot; since 2026-09-30, at Amy's request, the closing portrait is a still under a slow camera drift, the turn and the smile gone, and her pink-scrubs portrait joins the stills — with its loop point inside a white flash; AI-assisted and disclosed, DECISIONS 2026-09-17, its 2026-09-18 addendum and 2026-09-30 with its addendum — it replaced the studio reel's three screened passages at 0.5×, their freeze-frame dissolves, and the `data-still` portrait beat); the headline rises word by word and the wordmark switches on (GSAP, the home URL only — the fourth sanctioned script consumer, §13; the CSS-only home is the fallback if the scripts fail); the lead is one sentence ("One clinician, every appointment. Amy Palacios, FNP, in medical aesthetics since 2017."); the section openers step up to display sizes over one-sentence decks; and a noir statement band — "Amy comes to you." until 2026-09-26, since then the party page's door (Tox Together since the 2026-09-27 rename; it read Tox To Go for a day): the name, its tagline, one sentence, "Book your Tox Together party" calling Amy's phone, and "See the hostess perk ›" to /tox-together, the page that carries the offer ("Tox" allowed in this band by operator decision — DECISIONS 2026-09-26, the band entry, then the page entry; for a day on the same PR the band carried the whole offer with "How a party works ›" to /mobile, superseded before anything merged); beside the van interior photo until 2026-09-25 (the fifth arch exemption), since then beside Amy's van-trip film in a 9:16 panel (the whole 2:50 clip looping, muted, with its own sound one tap away: Amy's own voice and, back since 2026-10-04 under the operator's override of the music position, the clip's two songs — DECISIONS 2026-10-04; AI-upscaled and disclosed; DECISIONS 2026-09-25) — sits between the doors and the visit beat; docs/HOME-CONCEPT.md is the working record and carries the knobs); **video carousel** directly below the hero (2026-08-14, fourth film added 2026-08-17, the Evolysse film added FIRST 2026-09-25, films two and three replaced 2026-09-27 by Amy's promo and her billboard-day reel, Amy's ATTIVA reel added fourth 2026-10-29, and a Re-Q Health reel added fourth 2026-11-03: seven films on a cinematic noir stage — autoplay muted on visibility, crossfade rotation, WCAG 2.2.2 pause, facade-loaded; since 2026-09-30 the films carry their own sound, one tap away on a Sound button, with a captions (CC) button beside it; DECISIONS each date); "Meet Amy" trust block (FNP, since 2017, Biote-certified); **three category doors** routing to /services (amended 2026-07-25: the home ROUTES, it does not reprint the 12-card menu — DECISIONS same date); location strip; Get-the-App slot — satisfied by the sitewide footer block, not a home section | Book an appointment |
| `/services` | Services index | Short factual intro per line, linking to the 12 detail pages | Per-line → detail |
| `/services/weight-loss-glp-1` | Weight Loss & GLP-1 Therapy | §7 brief | Book / Consult (2026-07-21, operator — was consult-routed) |
| `/services/peptide-therapy` | Peptide Therapy | §7 brief — public list is `{{PEPTIDES_PUBLIC_LIST}}` | Request a consultation |
| `/services/wrinkle-relaxers` | Neurotoxins (Tox) (client wording 2026-10-29, replacing "Neurotoxins - Wrinkle Relaxers" of 2026-08-19; the menu card and, at the operator's direction, seo.title carry the same name) | §7 brief | Book / Consult |
| `/services/dermal-fillers` | Dermal Fillers | §7 brief | Book / Consult |
| `/services/biostimulators` | Biostimulators | §7 brief | Request a consultation |
| `/services/regenerative` | Regenerative Treatments | §7 brief | Request a consultation |
| `/services/skin-rejuvenation` | Skin Rejuvenation | §7 brief (added 2026-07-19, Vagaro alignment) | Request a consultation |
| `/services/body-contouring` | Body Contouring | §7 brief (added 2026-07-19, Vagaro alignment) | Request a consultation |
| `/services/laser-treatments` | Laser Treatments & Hair Removal (client wording 2026-10-29; the menu card and seo.title carry the same name) | §7 brief (added 2026-07-22, Venus Versa; renamed Venus Versa Pro 2026-08-04; priced + Venus Epileve laser hair removal added 2026-08-21) | Request a consultation (hair removal: Book with Amy) *(copy amended 2026-09-19, operator override: the page's booking FAQ now says all services can be booked — the §8.7 scoped exception; DECISIONS same date)* |
| `/services/iv-therapy` | IV Therapy & Vitamin Support | §7 brief | Book an appointment |
| `/services/hormone-optimization` | Hormone Optimization (Biote) | §7 brief — FDA disclaimer required | Request a consultation |
| `/services/skincare` | Skincare (Skinbetter Science) | Overview + storefront link-out; since 2026-11-06 a Re-Q Health section with the carousel's Re-Q reel (§7.9; DECISIONS same date) | Shop (link-out) |
| `/go/[slug]` | Ad landing pages (2026-10-12, operator-directed; DECISIONS same date; spec docs/superpowers/specs/2026-10-12-landing-pages-design.md and its §13 addendum of 2026-10-13 and §14 of 2026-11-05) | One page per slug enabled in `src/lib/landing.ts`, rendering the treatment entry's approved frontmatter through `LandingLayout`: place line, title, the lead (`schemaDescription ?? summary`, or the summary where a `lead` rule says so — regenerative, the constraint-3 extension of 2026-10-13), chip Book + chip Call, the home hero portrait in the arch, the Evolus plaque on wrinkle-relaxers and dermal-fillers only (the constraint-3 extension), the product cards, the flag-driven notices, DE|RIVE's award graphic on regenerative only (the `awardCard` rule, the constraint-3 scope of 2026-11-05), the visit steps, the FAQ minus page-scoped exceptions (the laser booking answer, by rule), the router card, the disclaimer, the noir close, a landing footer (address block + legal links) and a sticky Book/Call bar on phones. No deck, MDX body, film, entry photo (the one exception: that graphic, at the operator's direction after the flag), breadcrumbs, nav or badge, so page-scoped overrides stay on their pages. `noindex, nofollow` in every build (meta + `X-Robots-Tag` on `/go/*`), out of the sitemap, robots.txt untouched; no script of its own (zero JS until 2026-12-01, when the accessibility menu's loader joined every page — DECISIONS same date). Enabled: all twelve lines — wrinkle-relaxers, dermal-fillers, biostimulators, laser-treatments, skin-rejuvenation, body-contouring, skincare, iv-therapy (2026-10-12), then regenerative, weight-loss-glp-1, peptide-therapy, hormone-optimization (2026-10-13, at Amy's request; DECISIONS same date). Google's ad rules are unchanged and Amy's to settle: PRP is not an ad destination on Google, and the other three carry the prescription-drug certification question (Amy holds no LegitScript certification). The peptide page's time-span price lines and the regenerative lead are constraint-3 extensions of 2026-10-13; the skin-rejuvenation page's EXO|E card (the stem-cell name and Amy's first sentence) is a constraint-3 scope of 2026-11-05, kept on the landing page after the flag that Google's experimental-treatment ad policy names stem-cell therapy; the regenerative page's DE|RIVE card (its name and Amy's first sentence) and award graphic are constraint-3 scopes of 2026-11-05, on a page Google does not take as an ad destination; the weight-loss page publishes no Retatrutide (card, notice and FAQ item kept off by rule at Amy's direction, the notice being mandatory wherever the product is published) | The entry's own CTA (Book / Shop / consult) + Call |
| `/about` | About / Credentials | Amy's story + credentials (facts from `{{AMY_BIO}}`); the opening section's two pictures since 2026-09-27 (operator direction; DECISIONS same date) — the lead portrait of Amy on her studio counter to the right of the text, shown whole, and her family portrait (client-requested 2026-07-23) at two-thirds of its old size under the section's last paragraph, above the Book button; on phones the lead portrait follows the opening line; factual note that she practices within a multi-provider location; the EvolusLaurel ranking plaque + the ICON film (the film and the old recognition plate moved from wrinkle-relaxers at the client's direction 2026-08-18, superseding the 2026-07-21 ranking-free placement; the plate gave way to the Laurel 2026-08-25 — the same swap dermal-fillers made 2026-08-21 — retiring the resolved `{{EVOLUS_CLAIM}}` sentence sitewide, its `allowedStrings` entry withdrawn; §8.4); the Girl Team still + "Girl Team!" keystone plate (the site's first text-over-photo) + the "Visit Mobile Aesthetics" button — the second sanctioned yourmobileaesthetics.com link (constraint-2 fourth scoped exception, direct from Amy 2026-08-25; DECISIONS same date); below the button, the Mobile Aesthetics team film in a sounded rendition (`girl-team-film-wide.mp4` since 2026-08-26 — a 16:9 center crop of the master at operator direction, replacing the portrait `girl-team-film.mp4`; the carousel team film's constraint-2 second exception widened to this placement 2026-08-25; site-authored and speech-free, so its `autoplay="inview"` is in-contract, unlike the ICON film's override; DECISIONS both dates) | Request a consultation |
| `/injector-training` | Private Injector Training | Professional-audience page (added 2026-08-04, operator-directed; DECISIONS same date): four hands-on, one-on-one courses for licensed medical professionals, prices flyer-verbatim (three at $5,000, Radiesse $7,500; three hours each, product included); curriculum topics under the fifth `allowedStrings` authorization (§8.1); outside the treatments collection and the clinician flag gate — Amy reviews via the sign-off doc's non-gated section; "Training" nav item. Since 2026-08-25 (DECISIONS same date): the dedicated hero portrait `amy-evolysse-cart.jpg` — a second Jeuveau-banner frame, headline/indication/partial ISI legible, its own pixel override — and Amy's training reel (`training-reel`, 19.8s, music bed) under the "Four courses" heading, carried as-is under operator override (burned-in curriculum cards + a legible per-vial quantity + the on-screen practice-site URL, constraint-2 fifth exception; all on-camera releases confirmed), autoplay in-class | Call (phone/Instagram routed — neither booking nor consultation language) |
| `/tox-together` | Tox Together | The private-party page (added 2026-09-26, operator-directed, replacing /mobile, as `/tox-to-go`, "Tox To Go"; renamed and moved 2026-09-27, the operator again — DECISIONS both dates): the operator's party document as written, under the new name — host a private Tox Party at your place and Amy brings the Tox experience to you; a $600 hostess service credit when the party meets three requirements (a minimum of 7 guests, an average service purchase of $300 per guest, the services provided during the scheduled party — "a minimum of $2,100 in services among your guests"); "Book your Tox Together party" calls Amy's phone, her number printed under it. No photo and no film (the /mobile media were offered and declined): the page is type on its surfaces — the opening on the canvas, the offer on a noir band with the credit in the accent and the requirements as numbered plates, "Gather your people" as a two-column split, the noir close. "Tox" is allowed on this page and in the home band (operator decision 2026-09-26 — the scoped exception to the 2026-07-19 shorthand rule); the name "Tox Together" reaches the page title, the meta description (and so the OG tags), the JSON-LD Service name and the nav item, and nothing else on the site says it; the competitor brand name the shorthand stands in for never appears. "Party" stays allowed (2026-09-02). Outside the treatments collection and the clinician flag gate — Amy confirms the terms via the sign-off doc's non-gated section; "Tox Together" nav item after Visit Amy | Call — "Book your Tox Together party" dials Amy (the one Book-worded button that calls; party booking is by phone, not the booking page) |
| `/mobile` | RETIRED (2026-09-26, operator) | Was the party-and-van page (2026-09-02 → 2026-09-26; DECISIONS 2026-09-02 ×2, 2026-09-03 and 2026-09-26): "Amy comes to you." over the van interior, "How a party works" in three steps, "Bring the people you'd bring anyway." beside the viewfinder film, and a noir close — copy that stated only what her public posts established and left the terms unwritten. Replaced by the party page (`/tox-to-go` that day, `/tox-together` since 2026-09-27), which states the terms; its van-interior photo and its viewfinder film retired with it (the film's Blob object stays on the media origin, unreferenced; the seated guest's release stays on file), as did the three steps, the friends copy, the open questions for Amy and the "Mobile" nav label. Deleted before ever serving in production; its URL swapped for `/tox-to-go` in the pa11y and Lighthouse gate lists (25 and 8, unchanged; `/tox-together` there since 2026-09-27); no redirect (the /book precedent) | — |
| `/book` | RETIRED (2026-07-21, operator) | Was the Vagaro-handoff explainer; every "Book with Amy" now opens Vagaro directly, so the page was deleted before ever serving in production | — |
| `/visit` | Visit Amy (the SOW's "Visit Us" — the site never says "us", CLAUDE.md's voice rule) | Address (hours are NOT listed — Amy's decision 2026-08-04, `{{HOURS}}` CLOSED; no page copy may promise or imply hours), parking note, "Get directions" link-out (no map iframe) | Directions / Book |
| `/accessibility` | Accessibility statement (2026-12-01; DECISIONS same date) | On the legal-page template, linked from every footer. How the site is built, its known limits, the phone number for a barrier or for the information in another form. No conformance claim. Its text speaks for Amy and is hers to approve (CLINICIAN-SIGN-OFF, the not flag-gated section); counsel review with the other legal pages. Carries its own effective date. Since part 2 (same date) it also describes the accessibility menu, in plain words and without the widget's profile names, while the menu is switched on | — |
| `/privacy`, `/terms`, `/medical-disclaimer` | Legal | Provider-drafted, launch form effective 2026-08-04 (draft markers removed at operator acceptance — DECISIONS same date; counsel review post-launch). Decided 2026-10-05 (DECISIONS same date): /privacy and /terms name Aesthetic Record where they named Vagaro, and each carries its own effective date, the day that version went live; the medical disclaimer is unchanged and keeps 2026-08-04 | — |
| `/404` | Not found | Branded, routes home/book | — |

Language conventions (site-wide, hard rule): **"consultation"** is used only
for clinical-routing contexts ("is this right for me → request a
consultation"); **"appointment"** is used for booking/conversion contexts
("book an appointment"). Do not mix them.

Place name (Amy's direction, relayed by the operator, 2026-09-30;
DECISIONS same date): the place where Amy works is **"the medspa"**,
one word, never "studio", in all rendered text: copy, alt text, film
labels, meta and share descriptions. One exception, the operator's
choice: the /about Girl Team photo's alt text keeps "studio" (a photo
studio). Not gated. File names, code comments and earlier records keep
the old word.

CTA label amendment (operator, 2026-07-20): every conversion button is
labeled **"Book with Amy"**, including consult-routed ones. The table's
"Request a consultation" cells describe routing intent in prose, not
button behavior; since 2026-09-19 the booking FAQ answers on
biostimulators, regenerative, skin-rejuvenation, and laser-treatments also
say yes to booking directly (DECISIONS 2026-09-19 and its addendum);
consult-variant buttons pointed at `/book` until the
2026-07-21 routing amendment below.

Routing amendment (operator, 2026-07-21): a button reading "Book with
Amy" always opens the Vagaro booking page directly. The weight-loss
line flipped first (operator direction after seeing the consult-routed
button on the preview); the operator then retired the `/book`
double-hop sitewide — the consult variant keeps its outline emphasis
but books directly. The `/book` page, left with no inbound links, was
then retired the same day (operator decision, microcopy cushion
declined) — deleted before ever serving in production, its URL removed
from the pa11y/Lighthouse gate lists. Suitability language in prose
still routes to consultation, and Retatrutide remains
consultation-introduced in copy (§7 brief 1).

Destination note (operator, decided 2026-10-05 — DECISIONS same date):
Amy left Vagaro. The booking page every such button opens is now the
Aesthetic Record page of her practice (§9); the routing above is
otherwise unchanged.

Home hero: open with the most characteristic thing in this brand's world — the
Needle Girlie identity itself (wordmark energy, the chevron/syringe motif, a
confident one-line promise about *her* care), not a generic stock-spa hero.
No claims in the hero (no outcomes, no "#1" until substantiated).

## 7. Content model & workflow

### Collection schema (`treatments`)

```ts
{
  title: string,
  line: enum(12 lines),
  summary: string,            // 1–2 sentences, factual
  schemaDescription?: string, // Service JSON-LD description ONLY (2026-09-19); absent = summary. Keeps structured data factual when a lead ships under a claims override
  deck?: string,              // editorial standfirst card (2026-07-20, replaced AtAGlance); §8 applies
  products: string[],         // named products only, from this spec
  ctaType: 'book' | 'consult' | 'shop',
  investigational: boolean,   // true → InvestigationalNotice REQUIRED (layout enforces)
  investigationalProduct?: string, // names the compound in the notice (2026-07-19)
  bioteDisclaimer: boolean,   // true → BioteDisclaimer REQUIRED (layout enforces)
  pricingDisplay: 'none' | 'consult' | 'startingAt',   // default 'consult' — see {{PRICING_DISPLAY_MODE}}
  clinicianApproved: boolean, // default false — ONLY the human operator flips this
  draft: boolean,             // true → excluded from build entirely
  seo: { title, description } // claim rulebook applies here too
}
```

### Approval workflow (compliance as code)

- Treatment layout **always** injects `DisclaimerBlock`; schema flags inject
  `InvestigationalNotice` / `BioteDisclaimer`. Pages cannot opt out.
- Any page with `clinicianApproved: false` renders a visible **DraftBanner**
  ("Draft — pending clinician review") and `noindex` in preview environments.
- `scripts/check-approvals.mjs` runs in the **production** deploy job and
  **fails the deploy** if any non-draft treatment page has
  `clinicianApproved: false`.
- Claude Code never sets `clinicianApproved: true`. Content edits to approved
  pages reset the flag to `false` in the same commit (re-approval required).
- **Scope note (2026-08-17, external-audit Finding 3):** the flag attests
  to file COPY. CSS-level presentation changes (typeface, the arch
  motif's display crops, frames, spacing) do not reset flags **by
  design** — visual passes deliberately avoid MDX so they don't reset
  twelve flags at once (the arch selector-mirror precedent). Rendered
  presentation therefore carries its own separate, manual record:
  docs/CLINICIAN-SIGN-OFF.md "Two kinds of approval", whose dated
  presentation entries are a relaunch hard gate (docs/RELAUNCH.md).

### Per-line content briefs (draft only from these; the rulebook in §8 governs)

All copy pattern: *what it is → who it's generally for, in general factual
terms → individualized under clinician supervision → CTA*. No mechanisms-of-
action hype, no outcomes, no dosing, ever.

*(Amended 2026-09-19, operator direction: the literal clause "under
clinician supervision" no longer appears on any treatment page or on
the /services menu — "there is no doctor on staff", and the clause can
read as a supervising physician (§8.8: state credentials exactly). The
beat is carried by "Amy … plans and performs every treatment herself".
The weight-loss line's "medically supervised program" wording (§7.1) is
unchanged. DECISIONS 2026-09-19, the addendum.)*

*(Amended 2026-10-02, operator decision after the flag: on
/services/laser-treatments the beat reads "Amy … plans every treatment
herself", and the page says the treatment is performed by Amy or by a
member of her own staff — with no supervision clause, the 2026-09-19
reading kept. The /services lead and one /about sentence say Amy plans
every service. The staff wording is team wording under CLAUDE.md
constraint 2's ninth exception: those two laser-page lines only.
DECISIONS 2026-10-02.)*

1. **Weight Loss & GLP-1 Therapy** — prescription medications offered in
   a medically supervised weight-management program: **Semaglutide**,
   **Tirzepatide**, **Phentermine**, and **Retatrutide** (menu confirmed
   against the live Vagaro listing, operator decision 2026-07-19).
   Authorized product facts (2026-07-20, vetted from the client's product
   sheet — the sheet itself is a hard-constraint-8-class document:
   view-only, never committed or quoted): receptor-class descriptions
   (Semaglutide first-generation single agonist; Tirzepatide dual
   agonist, GLP-1 + GIP; Retatrutide triple agonist, GLP-1 + GIP +
   glucagon) and the mg-keyed price tiers enumerated in
   `compliance/banned-patterns.json` `allowedStrings` (operator override
   2026-07-20 — supersedes the earlier "mg tiers never appear" note for
   those EXACT strings only; every other quantity stays banned). The
   sheet's reconstitution and dosing columns are prohibited content; its
   duration/tolerability wording is a safety claim — banned; its Uses
   wording contains banned angles — receptor-class facts only.
   Retatrutide is **investigational (not FDA-approved)** — if published,
   `investigational: true`, factual naming only, no benefit claims of any
   kind, consultation-introduced in copy (the disclosure line routes it
   to consultation; the page-level CTA may book directly — operator
   routing amendment 2026-07-21); final wording subject to attorney
   review (`{{RETATRUTIDE_COUNSEL}}`). Phentermine: factual naming only — never
   describe its mechanism (the appetite-language ban applies). Banned
   angles: weight-loss numbers, "powerful results",
   blood-sugar/hypoglycemia claims, appetite mechanics as promises.
   Page media since 2026-08-21 (DECISIONS same date): the InBody
   weigh-in frame from behind, shipped as-is under the fourth photo
   override (the aftercare sign's text), and the client photo-pairs
   section — three client-supplied side-by-side pairs under operator
   override (§8.3/§8.9 scoped exception; releases + HIPAA marketing
   authorizations on file for every pictured person; headed "They
   showed up for themselves" — the allowlist entry briefly authorized
   for the original heading was withdrawn the same day; an intro that
   carries consent and individuality in copy; no numbers, dates, or
   names — ever).
2. **Peptide Therapy** — publish only `{{PEPTIDES_PUBLIC_LIST}}` (candidates
   from the current public site: Glow Stack, GHK-Cu, NAD). Factual
   descriptions of what each is; **no** recovery, healing, anti-inflammatory,
   anti-aging-outcome, or performance claims; no off-label positioning.
   *(Amended 2026-08-01, operator: the nine productDetails card sentences
   ship the client's supplied definitions near-verbatim under a recorded
   override of this brief's no-benefit-claims rule — DECISIONS 2026-08-01.
   Scope: those card sentences as shipped, nothing further; new or edited
   copy reverts to the rule. The gate-blocked vocabulary stayed out —
   anti-aging, healing, and libido; no pattern, allowlist, or inverse
   check was touched.)*
   *(Amended 2026-10-02, operator: a tenth card, KLOW — a blend of
   KPV, GHK-Cu, BPC-157 and TB-500 — written to this brief's rule:
   what it is, nothing about what it does. The 2026-08-01 override
   still covers the nine card sentences as shipped and nothing
   further. The GLOW and KLOW price lines read "$265 for six weeks"
   under §8 rule 1's scoped exception — DECISIONS 2026-10-02.)*
3. **Neuromodulators ("wrinkle relaxers")** — prescription injectable
   treatments for temporary softening of dynamic lines: **Jeuveau**,
   **Xeomin**, **Daxxify** (`{{NEUROMOD_LIST}}` RESOLVED 2026-07-19 from
   the live Vagaro menu — each has its own booking category). Common
   treatment areas may be listed factually (forehead, frown lines,
   crow's feet). Authorized product facts (2026-07-21, vetted from the
   client's product sheet, Neuromodulators tab — same
   hard-constraint-8-class source rules as brief 1): manufacturer names
   (Evolus / Merz / Revance), indication-style phrasing ("used to
   temporarily smooth moderate to severe frown lines / facial
   wrinkles"), public formulation facts (Jeuveau developed specifically
   for aesthetics; Xeomin purified down to the bare active protein;
   Daxxify peptide-stabilized), Daxxify's duration ONLY as the hedged
   label fact ("labeled for results lasting up to six months — how
   long it holds varies person to person"), and the two per-unit price
   strings enumerated in `allowedStrings` (operator override
   2026-07-21). The sheet's "FDA-approved" phrasing stays banned —
   render it as "prescription"; "neurotoxin" normalizes to
   "neuromodulator" *(superseded PAGE-WIDE at the client's direction,
   2026-08-18 menu line / 2026-08-19 the rest: this page now says
   "neurotoxin" throughout — title, card leads, body intro, FAQ. The
   normalize rule stands for every other page — DECISIONS both
   dates)*. The §8.4 Evolus ranking sentence (the standalone
   EvolusCallout noir plate) and the Evolus ICON event film shipped on
   this page 2026-07-21 → 2026-08-18, then moved to /about at the
   client's direction (DECISIONS 2026-08-18; exception terms
   unchanged). Since 2026-08-19 the page carries the EvolusLaurel
   ranking plaque instead — two new ranking sentences under §8.4's
   second scoped exception (operator authorization, DECISIONS same
   date), rendered between the deck and the product cards by the
   frontmatter-gated layout slot. *(Amended 2026-07-30, client
   direction after the compliance flag: the words "temporary" /
   "temporarily" do not appear in rendered site copy — Amy sets
   duration expectations directly in consultation. The indication-style
   phrasing above renders without the adverb; the hedged Daxxify label
   fact and Phentermine's "short-term use" wording are unchanged.
   DECISIONS 2026-07-30.)*
4. **Dermal Fillers** — injectable gel fillers for volume/contour:
   Evolysse Smooth & Form (Evolus) and Revanesse Versa+ & Lips+
   (Prollenium); common areas factually (lips, cheeks, jawline, chin,
   under-eyes). Authorized facts (2026-07-21, from the operator's filler
   briefs in C:\Amy\scans\Fillers — constraint-8-class, view-only, never
   committed): hyaluronic-acid gels; Evolysse cold-temperature
   processing designed to preserve the HA molecule (never claim
   "first"); Smooth softens and smooths lines, Form is designed to lift
   and support; Revanesse formulated with lidocaine — Versa+ for facial
   lines and folds, Lips+ for lip augmentation; adults 22 and older;
   Evolysse duration ONLY as the hedged label fact ("labeled for results
   lasting up to a year — how long it holds varies person to person");
   price string "$650 or $325 (half-syringe)" (trips no banned pattern —
   published with no allowlist entry). Brochure dosing tables, trial
   statistics, testimonials, award claims, and "FDA-approved" phrasing
   stay out — render "prescription". The lip style-guide graphic
   (text-free version since 2026-07-21) ships under the DECISIONS
   2026-07-21 override; the Evolus-produced Evolysse film that shipped
   beside it under the same date's as-is override was REMOVED from the
   page at the client's direction 2026-08-21 (DECISIONS same date) — the
   page carries no video (the film returned 2026-09-25 as the home
   carousel's first film, not here — §8 and DECISIONS same date), and its photography is Amy's round-5 picks
   (two hand-mirror frames and the lip-injection detail beside "Lips,
   styled"). The §8.4 Evolus ranking sentence
   was authorized on this page 2026-07-21 → 2026-08-21 (the standalone
   EvolusCallout noir plate since 2026-07-30); at the client's direction
   2026-08-21 that plate gave way to the EvolusLaurel ranking plaque,
   rendered in-body in the plate's exact spot under "What they are"
   (operator placement choice; §8.4's second scoped exception widened
   to this page — DECISIONS same date). The "#1" sentence then
   rendered on /about only, until 2026-08-25, when /about made the
   same swap and the sentence retired sitewide (its `allowedStrings`
   entry withdrawn — DECISIONS same date).
5. **Biostimulators** — collagen-stimulating treatments: PDO Threads,
   Radiesse. Factual description of category; no "lifting results" promises.
   Radiesse is a **biostimulator, not a dermal filler**, for this catalog —
   it lives on this page, not Dermal Fillers (operator-confirmed 2026-07-21
   via radiesse.com, which markets it as "the first and only injectable
   biostimulator"). That superlative and "FDA-approved" stay off-site (§8);
   PDO threads are the VSoft Lift line. Media (2026-08-21, DECISIONS
   same date): two of Amy's own reels play in the page's media rows
   via `TreatmentVideo` (`frame="bare"`, sounded, `autoplay="inview"` —
   muted on approach, tap for sound; no printed caption) — the
   Radiesse-visit film beside "A longer view of structure" and her
   Instagram reel beside "Individualized, with Amy" — each under its
   recorded operator overrides (§8.3 exception list; CLAUDE.md
   constraints 2 and 3). The page carries no photographs.
6. **Regenerative Treatments** — PRP, and PRP with microneedling
   (trimmed to the live Vagaro menu, operator decision 2026-07-19; PRF,
   PDRN, Illuma, VAMP, and Rejuran return only if Amy confirms them as
   current offerings). Describe what the treatments are; no
   healing/repair outcome claims. *(Amended 2026-08-01, operator: PRP on
   its own is used for stimulating hair growth — operator-confirmed
   fact — and PRP with microneedling is the skin-focused pairing. The
   two productDetails definition sentences ship verbatim as client
   wording under a recorded override of this brief's no-outcome-claims
   rule, scoped to those two exact sentences; anything further reverts
   to the rule — DECISIONS 2026-08-01.)*
   *(Amended 2026-09-19, operator override after the compliance flag: the
   page's lead states outcomes — "…to stimulate hair re-growth and reduce
   the signs of skin aging" — as client wording, verbatim, visible text
   only; `schemaDescription` keeps the structured-data description
   factual. Scope: that one sentence; anything further reverts to the
   rule. DECISIONS 2026-09-19, the addendum.)*
   *(Amended 2026-11-05, operator override after the compliance flags:
   a third offering, **DE|RIVE** — AMP's plant-derived scalp and hair
   system — with Amy's own text word for word in a section between
   "Who they're generally for" and "Individualized, with Amy", a third
   card (her first sentence; "$800 per treatment" since the same
   evening, the operator's price; "$800 per treatment with post care
   kit" since 2026-11-11, Amy's wording) on the page and on
   /go/regenerative, and AMP's award graphic beside the text and under
   the landing card, carried as-is. The text's effect claims and the
   graphic's superiority line and package size are recorded overrides;
   the product is named plainly elsewhere; no site text says how it is
   applied. CLAUDE.md constraint 3; DECISIONS 2026-11-05, DE|RIVE.)*
   *(Amended 2026-11-11, operator decisions after the compliance flags:
   two more PRP offerings on the operator's word, **PRP Under the Eyes**
   ($600) and **PRP Full Face and Neck** ($900), as the third and
   fourth cards on the page and on /go/regenerative. Each line says
   what the treatment is and what it is used to improve the appearance
   of. This brief carries no appearance-wording permission, so that
   wording is authorized here for those two exact lines only; a plain
   wording (what it is, which concerns it is used for) was recommended
   and declined. The second line's "early signs of aging" is the
   anti-aging angle, a scoped exception. The concerns listed are the
   operator's own research; Amy's read of both cards on the preview is
   the control. Anything further reverts to the rule. Exact strings and
   scope: CLAUDE.md constraint 3; DECISIONS 2026-11-11.)*
7. **IV Therapy & Vitamin Support** — Myers' Cocktail, Immunity IV, vitamin
   shots, Glutathione, B12, NAD IV. **Glutathione: absolutely no disease
   claims** (no neuroprotective / Alzheimer's / Parkinson's / chemotherapy
   language in any form). "Immunity IV" is a product name; do not extend it
   into immune-benefit claims.
8. **Hormone Optimization (Biote)** — Amy is a Biote-certified provider
   offering bioidentical hormone replacement therapy. Symptom-awareness
   framing (fatigue, sleep, mood, etc.) is permitted **only** with the FDA
   disclaimer Biote itself uses, rendered via `BioteDisclaimer`. Logo /
   co-marketing usage ~~pending `{{BIOTE_PERMISSION}}` — text-only until
   then~~ — **RESOLVED 2026-10-02** (operator: Amy has Biote's OK to show
   its banner and logo; DECISIONS same date, the Biote film entry). The
   claim rules still govern what any Biote imagery may carry.
   *(Updated 2026-07-22 — `{{BIOTE_FDA_DISCLAIMER}}` RESOLVED §17. The
   disclaimer had been rendering as a visible placeholder token, so the
   symptom-awareness permission was never actually usable; it is now.
   The permission covers the linter's symptom vocabulary — fatigue, low
   energy, night sweats, hot flashes, brain fog, libido, mood swings,
   trouble sleeping, poor sleep, weight gain. It does **not** extend to
   disease names: heart disease, diabetes, osteoporosis, anxiety,
   depression, PTSD, cognition and bone-density claims stay banned here
   exactly as everywhere else, disclaimer or not. Biote's post-procedure
   timeline — insertion intervals, procedures per year, lab cadence — is
   frequency/protocol material and never appears on the site.)*
   *(Amended 2026-09-19 — the clinician's direction, operator decision
   after the compliance flag: the page no longer renders the FDA
   disclaimer box (`bioteDisclaimer: false`) while keeping its
   symptom-awareness language; the linter exempts this one file by exact
   path, the operator's own edit. The rest of this brief stands —
   symptom vocabulary here and nowhere else, disease and condition names
   banned, no protocol material; the lab-draw card lists test names
   only. DECISIONS 2026-09-19.)*
9. **Skincare (Skinbetter Science)** — medical-grade skincare available
   through Amy's partner storefront; shop link-out (`{{SKINBETTER_URL}}`).
   *(Since 2026-11-06, operator decisions after the compliance flags —
   DECISIONS same date: a second brand, in one section only. A "Re-Q
   Health" section after the storefront plate carries the home
   carousel's Re-Q reel and Amy's text in house form: "Available at the
   medspa."; fibroblasts named as the cells that make collagen and
   elastin, the formulas "designed to support" them and the skin's own
   production; the three supporting ingredients; and "Designed for the
   appearance of firmness, elasticity, texture and radiance, and to
   support the skin's barrier." Her own wording, with mechanism and
   result sentences stated as fact, was flagged and the operator chose
   the rewrite. The lead, search description, product cards and
   /go/skincare stay Skinbetter-only; the "Which products suit your
   skin" consultation route follows the section.)*
10. **Skin Rejuvenation** *(added 2026-07-19, Vagaro alignment; expanded
    2026-07-22 from the operator-supplied Rohrer brief — a constraint-8-class
    view-only source, never committed)* — **PiXel8-RF** (Rohrer Aesthetics):
    an FDA-cleared device pairing fine microneedles with 4 MHz
    radiofrequency energy; mechanism stated as design ("designed to prompt
    the skin's own collagen and elastin production"); indication areas
    appearance-hedged (appearance of skin laxity/crepiness, uneven tone and
    texture, acne scarring, stretch marks; face, neck, and body); "designed
    for all skin types and tones" permitted as a manufacturer design fact
    (never "safe and effective"). Price shows as **$1,500 per session**
    and **$3,900 for a package of three sessions**, and the card says a
    session covers one area combination (face, neck and chest; buttocks
    and legs; or stomach and arms) — from Amy's flyer, operator direction
    2026-10-29, superseding the bare $1,500 of 2026-07-22. The package is
    a unit of sale (the §7.11 reading); the "How many treatments" answer
    says it is a way to buy, not a prescription. The flyer's "save"
    arithmetic and its benefit lines are not used. **Medical-grade chemical peels** (clinician-applied
    exfoliating solutions) — **starting at $180**. Since 2026-10-30 the
    "Chemical peels" section shows three peel cards: Crystal Peel, Milk
    Peel, and Activa & Mela Peel Forte. Each shows its composition (acid
    percentages) and its indications, verbatim from the maker's peel
    reference cards, under the operator's overrides after the compliance
    flags (§8 rules 1 and 2; CLAUDE.md constraints 3 and 8; DECISIONS
    same date). Nothing else from those cards is used, and per-peel
    pricing is still `{{CHEMICAL_PEELS_MENU}}`. **Stem-Cell Facial with
    EXO|E Exosomes** (since 2026-11-05) — **$450**: a facial with EXO|E,
    the plant-derived exosome serum system from Aesthetic Management
    Partners. Its section after the peels, its "What Amy offers" card
    (also on /go/skin-rejuvenation) and its name carry Amy's own text
    word for word, under the operator's decision after the compliance
    flags: the stem-cell name, "patented", a mechanism claim, a bare
    collagen claim, downtime and recovery promises, and concern words
    without the appearance hedge (§8 rules 2–4; CLAUDE.md constraint 3;
    DECISIONS same date). A consultation sentence follows it. Beside it
    sits EXO|E's own reel, carried as edited (its closing card rebuilt
    with Amy's photo and handle; the maker's OK on record), with its
    music, autoplaying muted in view. Everywhere else the treatment is
    named plainly ("EXO|E facials"), and no site text states its
    regulatory status. The maker's treatment protocol is never used.
    Line-specific exclusions: no needle depths/pin counts/tip specs
    (dosing-class — one pixel-scoped carve-out, operator override after
    the compliance flag, DECISIONS 2026-08-21: the page's cart photo
    `amy-pixel8-cart.jpg` shows the console readout, a suggested depth
    range included, and ships as-is; no value is ever restated in text;
    the page's other photo is the handpiece-in-hand menu-card frame,
    reused), no session counts or scheduling intervals
    (protocol-class), no results timelines or downtime promises, no PIH
    claims (one carve-out, the operator's override after the flag,
    DECISIONS 2026-10-30: the peel cards' indication lists name PIH
    verbatim, those cards only), no "first and only"/MHz comparisons (superiority), no
    third-party med-spa names from the brochure. Factual device/procedure
    descriptions only; no resurfacing/anti-aging outcome claims; consult
    routing.
11. **Body Contouring** *(added 2026-07-19, Vagaro alignment)* — Evolve,
    a non-invasive device-based treatment; describe by intended design
    (skin tightening, muscle toning) only — never as outcomes. No
    body-fat or measurement language of any kind. Consult routing.
    Page visual since 2026-08-21: Amy's own Evolve reel — a
    site-authored film in the session row (bare frame, autoplay-muted
    opt-in; screening record DECISIONS same date) — which replaced the
    2026-08-04 Reel-screenshot photo.
    **ATTIVA** *(added 2026-11-06, operator direction — DECISIONS same
    date)*: its own section after the Evolve sections, described by
    intended design in the operator's sentence, verbatim: "ATTIVA is a
    minimally invasive, non-surgical radiofrequency (RF) skin-tightening
    and rejuvenation treatment." A second paragraph, the operator's
    description of the device in the house form chosen after the flag
    (the same addendum): "ATTIVA uses a tiny, flexible micro-cannula to
    deliver controlled radiofrequency energy directly beneath the skin.
    The heat is designed to tighten existing collagen and to support the
    skin's own production of new collagen and elastin." Design intent
    only: never an immediate result, a time frame, or fibroblast
    activity. A line above it reads "Now at Mobile Aesthetics." (ATTIVA
    bookable since 2026-12-14, operator; "Coming soon to Mobile
    Aesthetics." before; the practice's name linked through
    `PracticeLink`, constraint 2's seventh exception), and no booking
    link sits in the section: the page's own Book buttons serve it.
    Beside it, the home carousel's ATTIVA reel (constraint 3's
    overrides, extended to this page), its burned-in heading "Now at
    Mobile Aesthetics" since 2026-12-15, as the line above says
    (DECISIONS same date). Under it, since 2026-12-14
    (operator direction — DECISIONS same date), Amy's own ATTIVA menu,
    in her ATTIVA ad's own words and prices, after a lead line ("ATTIVA
    prices: per treatment, with the exact area defined at your
    consultation."): a Face & Eyes table (five areas and the Glow Up
    Special for face, neck and eyes) and a Body table (four areas, two
    with her own notes), side by side where both fit. Since 2026-12-15
    (operator direction — DECISIONS same date) the rows run in the
    operator's order, not the ad's: Upper OR lower eyes, Eyes, Neck
    add-on, Neck, Face, Glow Up Special; and Small areas, Arms, Stomach,
    Buttocks. The menu replaced the
    2026-11-06 table, which had carried the proposal slide's seven
    areas at the top of each range and an eye-area note routing those
    rows to Amy's suitability assessment; the note came off with it, to
    match the ad, after the flag (keeping it was recommended). Nothing
    else from the ad comes onto the site. No regulatory status is ever
    stated for the device (none could be confirmed, DECISIONS
    2026-10-29); no session counts, intervals, downtime or results
    timelines. Five of the menu's areas, and the Glow Up Special, are on
    the face or around the eyes, on a page named for the body: the
    operator's placement, recorded after the flag. The Evolve lines
    that had spoken for the whole page were scoped to Evolve: the deck
    opens "Evolve:", and "means one thing" became "starts with". The
    lead, search description, /services menu line and /go/ page stay
    Evolve-only.
12. **Laser Treatments** *(added 2026-07-22, from the operator-supplied
    Venus Versa brochures — a constraint-8-class view-only source, never
    committed)* — **Venus Versa Pro** (Venus Concept), a device platform
    *(named "Venus Versa" until 2026-08-04; the Pro naming rests on the
    operator's photo of Amy's own console and Amy's approval on the
    PR #85 preview — DECISIONS 2026-08-04)*.
    The line title "Laser Treatments" is the operator's naming choice
    (2026-07-22, chosen after the accuracy flag: the applicators are
    intense pulsed light and radiofrequency, not laser — body copy
    states the physics factually as the mitigation). Three
    applications, all appearance-hedged, mechanism as design intent:
    **NanoFractional RF resurfacing** (appearance of wrinkles, enlarged
    pores, uneven texture, scarring; "designed for all skin types and
    tones" permitted as a manufacturer design fact — never "safe and
    effective"); **IPL photo-rejuvenation** (appearance of sun damage,
    brown spots, small capillaries, redness; applicators stated as
    FDA-cleared — the accurate device term, no indication lists);
    **Multi-Polar RF + PEMF** (appearance of facial fine lines and
    wrinkles; FDA-cleared applicator). Line-specific exclusions: the
    manufacturer's marketing name for the third application (a banned
    angle) never appears anywhere in the repo; no session counts or
    scheduling intervals (protocol-class — a series price keyed by its
    count is a unit of sale, the §7.11 reading, operator decision
    2026-08-21); no downtime or results-timeline promises; no
    "lesions"/Fitzpatrick indication detail; no pin counts or
    device-spec figures; no brochure before/after cases or their named
    med-spas; no blanket platform-clearance claim. **Pricing (2026-08-21,
    resolving `{{VENUS_VERSA_MENU}}`):** transcribed from the two
    operator-supplied Mobile Aesthetics pricing flyers (`Laser_Hair.jpg`,
    `Venus_Versa_Pro.jpg` — constraint-8-class view-only sources, never
    committed; their marketing copy never transfers) as `priceLines` on
    the product cards: per area/applicator, single and series. **Menu
    item names are flyer-verbatim under operator override** (DECISIONS
    2026-08-21): "Isolated Lesion (up to 3)", "Under Eye & Brow Lift",
    "Eye Laxity", and the minute-keyed fine-line items are admitted as
    menu item names only — the exclusions above otherwise stand, and
    the manufacturer-name rule stands. The three Versa Pro applications
    stay consult-routed.
    *(Amended 2026-09-19, operator override after the compliance flag:
    the page's booking FAQ answers "Yes! All services can be booked with
    the expectation of a procedure." — the §8.7 scoped exception.
    `ctaType` stays `consult`, and "Three tools, one conversation" plus
    the skin-types FAQ still route suitability to a consultation.
    DECISIONS 2026-09-19.)*
    *(Media, 2026-10-02 — operator overrides after the compliance
    flags, DECISIONS same date: Amy's own film of a client's IPL
    session (`ipl-visit`) plays beside "Photo-rejuvenation" via
    `TreatmentVideo` (`frame="bare"`, `autoplay="inview"`, captions
    showing), carried whole with its sound. Its spoken words override
    four of this brief's exclusions for the film only — an unhedged
    list of concerns, one of them not in the IPL copy above; a count of
    treatments; a results timeline; and when to schedule — and its
    closing shots are after-treatment content. None of it is restated
    in copy. A sentence beside the film carries consent, individuality
    and the consultation route. The page's who-performs lines say Amy
    plans every treatment and that Amy or a member of her own staff
    performs it. §8.3, §8.7, §8.9; CLAUDE.md constraints 2 and 3.)*
    **Venus Epileve laser hair removal** *(added 2026-08-21 — the
    line's fourth service and its one true laser; operator-confirmed as
    offered)*: a laser hair-removal device, described by that fact alone
    (no wavelength, spec, or mechanism copy); priced by area — small /
    medium / large / extra-large tiers with their flyer area lists, plus
    women's and men's packages — single treatment and series of six
    (unit of sale; all three guide columns shown — single, full series
    of six, full series at ~15% off — in the `PriceSheet` ledger, round 2
    of 2026-08-21). Bookable directly: the section carries its own Book CTA
    (operator decision 2026-08-21); the page-level CTA stays consult.
    Pixel-level carve-out, operator override after the compliance flag
    (DECISIONS 2026-08-21): the page's Epileve photo
    `amy-epileve-window.jpg` shows the device console's settings
    readout legibly and ships as-is; no value is ever restated in text.

## 8. Content compliance rulebook (governs every string in the repo)

**Never, anywhere** (page copy, meta, alt text, JSON-LD, OG, microcopy):

1. Dosing in any form: doses, units, mg/mcg quantities, reconstitution,
   frequency, duration protocols, titration. *Scoped exceptions
   (operator overrides after the compliance flags — DECISIONS
   2026-07-20 and 2026-07-21): the exact price strings enumerated in
   `compliance/banned-patterns.json` `allowedStrings` — mg-keyed GLP-1
   vial tiers and per-unit neuromodulator prices — may appear as
   product pricing. Fifth authorization (DECISIONS 2026-08-04): the
   four Private Injector Training curriculum-topic strings, enumerated
   in exact `<li>`-wrapped source form, on /injector-training only —
   course-topic titles containing no quantities, flyer-verbatim at the
   operator's direction over the recommended paraphrase. Pixel-level
   (operator override after the flag — DECISIONS 2026-08-21):
   `amy-pixel8-cart.jpg` on /services/skin-rejuvenation only, whose
   PiXel8-RF console readout — settings values and a suggested
   needle-depth range — is legible in the served source; no value is
   ever restated in text. And `amy-epileve-window.jpg` on
   /services/laser-treatments only (DECISIONS 2026-08-21), whose Venus
   Epileve console readout — fluence, pulse-duration, and speed values
   with units — is legible in the served source; same terms. And the
   /injector-training reel `training-reel` (DECISIONS 2026-08-25),
   whose burned-in course cards restate that page's authorized
   curriculum vocabulary in pixels and whose jar shot shows a per-vial
   "100 U" quantity legibly — carried as-is; the film's label,
   captions, and comments never restate either; same terms. And
   `prp-syringes.jpg` on /services/regenerative only (DECISIONS
   2026-08-25), in which two diluent vials' labels — product name with
   concentration, a 30 mL multiple-dose line, an NDC number,
   diluent-use fine print — are legible in the served source beside
   the prepared PRP syringes; the recommended crop-out and defocus
   bakes were declined; no text from the packaging is ever restated in
   site text; same terms. And the home band's van-trip film
   (`van-trip`, DECISIONS 2026-09-25), carried with its prep shot: a
   rolling tray of syringes in printed, labelled slots, one
   injection-area label legible, with a vial and syringe in Amy's
   hands (the prep-workflow class the 2026-07-23 rubric excluded); no
   label or packaging text from it is ever restated in site text, the
   player's label and the captions file included; same terms. And the
   /services menu photos of cards 01
   (`amy-jeuveau-vial-evolysse.jpg`) and 02
   (`amy-evolysse-form-banner.jpg`) (DECISIONS 2026-09-25), committed
   exactly as supplied: a Jeuveau vial's per-vial unit count and
   Evolysse cartons' fill-volume line are legible in the served card
   derivatives (02's Jeuveau banner headline is a claims-class
   override, CLAUDE.md constraint 3); the recommended defocus bake was
   declined; no text from the vials, the cartons, or the banner is ever
   restated in site text; same terms. And the home carousel's second
   film (`commercial-van-promo`, DECISIONS 2026-09-27), Amy's own promo,
   carried as-is with its studio segment: a tray of syringes in printed,
   labelled slots, several injection-area labels legible, syringes in
   Amy's hands, and product cartons with no quantity legible (the
   prep-workflow and product-box classes the 2026-07-23 rubric
   excluded); no label or packaging text from it is ever restated in
   site text, the slide's label and the captions file included; same
   terms. And the home carousel's fourth film from 2026-10-29, fifth
   since 2026-11-03 (`commercial-attiva-now` since 2026-12-15,
   `commercial-attiva` before; DECISIONS 2026-10-29), Amy's ATTIVA reel, carried whole: the
   device's screen (in the opening shot and on the poster) and the
   maker's brochure page show thermal readouts with power, time,
   temperature and energy values (the console-readout class of the
   PiXel8 and Epileve frames); no value from them is ever restated in
   site text, the slide's label, the player's label and the captions
   file included; same terms; since 2026-11-06 the same film and poster
   also play in the ATTIVA section of /services/body-contouring under
   these terms (DECISIONS same date). And the home carousel's fourth film since 2026-11-03
   (`commercial-req`, DECISIONS same date), a Re-Q Health reel carried
   as edited: the bottle's net-contents line is legible (package size,
   not a dose, filed with the quantity classes as the Evolysse cartons'
   fill volume was); the value is never restated in site text, the
   slide's label and the captions file included; same terms. Since
   2026-11-06 the same film and poster also play in the Re-Q section of
   /services/skincare (DECISIONS same date), under the same terms, the
   player's label included. And AMP's
   DE|RIVE award graphic on /services/regenerative and /go/regenerative
   (DECISIONS 2026-11-05, DE|RIVE): the bottle's package-size line is
   legible (package size, not a dose, filed with the quantity classes as
   Re-Q's was); the value is never restated in site text, the alt
   included; same terms. And one price line (operator decision after the compliance
   flag — DECISIONS 2026-10-02): "$265 for six weeks" on the GLOW and
   KLOW cards of /services/peptide-therapy only — a time span beside a
   price, duration-class under this rule. It states no amount, no
   frequency and no cycle; the wording is exact, the scope is those
   two price lines, it is never restated elsewhere, and no other time
   span appears on that page or any other. And the composition lines of
   the three peel cards on /services/skin-rejuvenation (operator
   decision after the compliance flag — DECISIONS 2026-10-30), acid
   percentages included, the exact strings enumerated in CLAUDE.md
   constraint 3. A concentration is a quantity under this rule, and no
   other concentration appears anywhere. Nothing else.*
2. Disease claims: treat / cure / prevent / diagnose; disease names in benefit
   context (Alzheimer's, Parkinson's, cancer/chemotherapy, diabetes, etc.).
   *Scoped exception (operator decision after the compliance flag —
   DECISIONS 2026-10-30): the indication lists of the three peel cards
   on /services/skin-rejuvenation, verbatim from the maker's peel
   reference cards (melasma, solar and senile lentigines, PIH, mild acne,
   hyperkeratosis, keratosis pilaris, superficial pigmented lesions, fine
   lines, dull complexion, loss of tone; the exact lists are in CLAUDE.md
   constraint 3). A consultation-routing sentence follows the cards.
   These names are never restated anywhere else. And Amy's EXO|E
   paragraph on the same page (operator decision after the compliance
   flag — DECISIONS 2026-11-05), her own words: its concern words (fine
   lines, uneven skin texture, pigmentation, overall radiance) stand
   without the appearance hedge, in that section only. "Fine lines"
   there stands on this exception, not the peel cards'. The peel cards'
   routing sentence, directly above the section, routes suitability to
   a consultation (the section's own routing sentence came off at the
   operator's direction the same evening). Exact text and scope are in
   CLAUDE.md constraint 3. And Amy's DE|RIVE paragraph on
   /services/regenerative (operator decision after the compliance
   flags — DECISIONS 2026-11-05, DE|RIVE): "calm inflammation" names a
   condition in benefit context, in that section only. The page's "Who
   they're generally for" paragraph, directly above, routes suitability
   to a consultation (the section's own routing sentence came off at the
   operator's direction the same evening). Exact text and scope are in
   CLAUDE.md constraint 3. Nothing else.*
   *Scoped exception (operator decision after the compliance flag —
   DECISIONS 2026-12-01, accessibility part 2): the accessibility
   menu's own wording, inside the vendored widget and nowhere else.
   Its six profiles are named for conditions and each carries a line
   saying what the tools do for a person who has one. No linter reads
   a script in `public/`, so no gate sees them. The exact strings, the
   test one of them rests on, and the fixed terms are in CLAUDE.md
   constraint 3. Site text never uses those names. Nothing else.*
3. Efficacy/outcome promises: guarantees, specific results, numbers,
   before/after implications, "powerful results", "proven results".
   *Scoped exception (operator override — DECISIONS 2026-07-21): the
   Evolus ICON event film on /about (moved from wrinkle-relaxers at the
   client's direction 2026-08-18, exception terms unchanged; carried
   as-is; its
   comparative-efficacy remarks are the manufacturer's own and its
   captions transcribe the event speech faithfully). And, site-authored
   (DECISIONS 2026-08-21): Amy's Radiesse-visit reel on
   /services/biostimulators, whose cut reads as a before/after sequence
   and whose carton shot shows a per-vial unit quantity — carried as-is
   under operator override, client release on file (her Instagram reel
   on the same page carries no claims content). And the Evolus-produced
   Evolysse film: on /services/dermal-fillers under the same as-is
   exception from 2026-07-21 until 2026-08-21, when the client removed it
   from the site (DECISIONS 2026-08-21); RE-ADDED 2026-09-25 by the
   operator, after the compliance flag, as the home carousel's FIRST film
   (`commercial-evolysse`) and nowhere else — carried as-is (its
   before/after segment, the location's co-branding with its phone
   number, QR code, and microsite, and a spelling error on Amy's title
   card). It starts muted like every carousel film; since 2026-09-30
   (operator direction, DECISIONS same date) the carousel's Sound button
   plays its own sound, so its spoken risk statement is one tap away;
   the caption file transcribes the voiceover, off by default and one
   tap away on the CC button (operator decision after the flag;
   DECISIONS 2026-09-25).
   And the SOUND of Amy's promo, the carousel's second film
   (`commercial-van-promo`; operator override after the compliance flag,
   DECISIONS 2026-09-30): a re-worded song whose words make an outcome
   promise with a time frame and speak as a collective, carried as-is
   in the film's sound and in its caption file's cues (the sung words,
   confirmed by ear) and restated nowhere else in site text.
   And Amy's billboard-day reel, the home carousel's third film since
   2026-09-27 (`commercial-billboard`; operator override after the
   compliance flag, DECISIONS same date), carried as-is: its opening
   photo of her Evolysse billboard, whose outcome-promise headline and
   brand lockup are legible; a wall poster titling a competitor brand
   the site's own copy never names; and the manufacturer's boxes; both
   people on camera besides Amy released; no text from the billboard,
   the poster, or the boxes is ever restated in site text.
   And Amy's own film of a client's IPL session on
   /services/laser-treatments (`ipl-visit`; operator override after the
   compliance flag, DECISIONS 2026-10-02), carried whole with its
   sound: its spoken words name what the treatment is for, promise a
   result with a count of treatments, and say when to schedule; its
   closing shots show a client's skin after the treatment; a mirrored
   recognition plaque is in the room; the client's release and HIPAA
   authorization are on file; the words live in the film's sound and
   in its caption cues, which show by default, and are restated nowhere
   else in site text.
   And Amy's own reel announcing the ATTIVA device, the home carousel's
   fourth film from 2026-10-29 and fifth since 2026-11-03
   (`commercial-attiva-now` since 2026-12-15, its heading changed from
   "Coming to" to "Now at Mobile Aesthetics" by a local edit with no
   AI, DECISIONS that date; `commercial-attiva` before; operator
   overrides after the compliance flags, DECISIONS 2026-10-29; cutting the maker's
   material was recommended and declined), carried whole: three of the
   maker's slides, each a results-comparison photo pair labelled as
   taken immediately after a treatment (eyes, neck, and a body area),
   with bullets that include a recovery claim, and a page of the
   maker's provider brochure whose mechanism, efficacy and
   practice-growth claims are legible; the pictured patients are the
   maker's, their consent not on this site's record; the device's
   regulatory status is unconfirmed and no site text states one; the
   two guests on camera are released and are not providers at the
   location; no text from the slides, the brochure or the device's
   screens is ever restated in site text. Since 2026-11-06 (operator
   decisions after the compliance flags, DECISIONS same date; the cut
   was recommended again for this page and declined) the same film
   also plays, whole, in the ATTIVA section of /services/body-contouring,
   directly above that page's ATTIVA price menu (Amy's own since
   2026-12-14), so the maker's results-comparison slides play beside
   prices; same terms.
   And a Re-Q Health reel of its skincare, the home carousel's fourth
   film since 2026-11-03 (`commercial-req`; operator overrides after the
   compliance flags, DECISIONS same date), carried as edited (the
   maker's rep's Instagram handle replaced with Amy's by a local edit
   with no AI; Re-Q's or its rep's OK on record): the maker's packaging,
   whose product name implies a result, and a brand the site's copy had
   never named. Amy sells it at the medspa, so the slide's label names
   the brand. Since 2026-11-06 (operator decisions after the compliance
   flags, DECISIONS same date) the same rendition also plays in a "Re-Q
   Health" section of /services/skincare, whose heading, text and
   player label name the brand too (§7.9); no other site text does. No
   other text from the bottle, the product's name included, is ever
   restated in site text.
   And — operator override after the compliance flag,
   DECISIONS 2026-08-21 — the client photo-pairs section ("They showed
   up for themselves") on /services/weight-loss-glp-1: three
   client-supplied side-by-side photo pairs, the site's first
   before/after content (also carved out of §1 and §8.9) — the
   allowlist entry briefly authorized for its original heading was
   withdrawn the same day — with an intro carrying consent and
   individuality in copy, and all pictured
   people's releases + HIPAA authorizations on file. And — operator
   override after the compliance flag, DECISIONS 2026-08-23 and
   2026-08-24 — the exact `deck` sentence on
   /services/wrinkle-relaxers: `Wave good-bye to your crow's feet,
   "11's" between your eyes and forehead frown lines!` It is a
   second-person promise of a named result on named areas, which no
   prior exception here covers (the two film exceptions carry the
   manufacturer's or Amy's own published content; the photo-pairs
   exception is imagery). It was flagged 2026-08-23, the operator
   chose a compliant rewrite that day, and reversed that choice on
   the 24th after seeing the page rendered. It contains no token the
   outcome-promise patterns can see, so the authorization is recorded
   here, in CLAUDE.md constraint 3, and in DECISIONS — NOT in
   `allowedStrings`, which holds nothing for it. Scope: that field,
   that page. The vocabulary is never restated in body copy, FAQ
   answers, alt text, comments, meta descriptions, OG tags, or
   JSON-LD. Note the coupling: the same page's band photo
   (`jeuveau-banner-studio.jpg`, §8 pixel override 2026-08-18) has
   the Jeuveau banner headline this sentence paraphrases legible in
   the served file, so the two overrides now bear on each other.
   And — operator override after the compliance flag, DECISIONS
   2026-10-02 — Amy's Biote film (`biote-why`) on
   /services/hormone-optimization, carried as-is: the Biote banner's
   outcome-promise lines and the wall's symptom poster legible in its
   pixels and on its poster, and her spoken lines promising a plan that
   "gives you the results that you need" and "is what works for you"
   (the blur of the banner's claim lines was declined). Her words live
   in the film's caption cues only; nothing from the banner, the poster
   or her spoken claims is ever restated in site text. Scope: this film
   and its poster, on this page.
   And — operator decision after the compliance flags, DECISIONS
   2026-11-05 — Amy's own EXO|E text on /services/skin-rejuvenation,
   word for word. It includes a bare collagen claim, downtime and
   recovery promises, a mechanism claim and the stem-cell name; the
   name and its first sentence also appear on the /go/skin-rejuvenation
   card. EXO|E's reel beside it is carried as edited (its closing card
   rebuilt with Amy's photo and handle; the maker's OK on record). Its
   burned-in outcome, natural-ingredient, formulation and health claims
   are never restated in site text. Exact strings and scope are in
   CLAUDE.md constraint 3.
   And — operator decision after the compliance flags, DECISIONS
   2026-11-05, DE|RIVE — Amy's own DE|RIVE text on
   /services/regenerative, word for word: effects on the body (calming
   inflammation, increasing blood flow, clearing dead skin cells around
   follicles, stimulating cell activity with Cytokeratin-15 named, which
   implies regrowth) and free-from claims ("hormone-free",
   "chemical-free"); the name and its first sentence also appear on the
   /go/regenerative card. AMP's award graphic beside it is carried
   as-is (the maker's OK on record). Exact strings and scope are in
   CLAUDE.md constraint 3.
   And — operator decisions after the compliance flags, DECISIONS
   2026-11-11 — the lines of the two PRP area cards on
   /services/regenerative and /go/regenerative ("PRP Under the Eyes",
   "PRP Full Face and Neck"): each says what the treatment is used to
   improve the appearance of, wording that page's brief (§7.6) does not
   otherwise allow, and the second ends on the anti-aging angle. The
   concerns are the operator's own research. Exact strings and scope
   are in CLAUDE.md constraint 3.
   Nothing else.*
4. Unsubstantiated superiority: "#1", "best", "top-rated" — banned.
   *Scoped exception ({{EVOLUS_CLAIM}} resolved 2026-07-21, operator
   override after the flag — DECISIONS): the exact sentence
   "Charlotte's #1 Evolus provider", enumerated in `allowedStrings`,
   published unattributed at the operator's direction — on
   wrinkle-relaxers to 2026-08-18, then /about only (dermal-fillers
   swapped it for the Laurel plaque 2026-08-21). RETIRED 2026-08-25:
   /about made the same swap at the client's direction, the entry was
   withdrawn with the operator's authorization (an authorization
   nothing uses is a loophole), and the ranking vocabulary is banned
   everywhere again; re-adding the sentence requires the human
   operator. Basis while live: operator's
   confirmation that the designation comes from Evolus + the same claim
   live on the practice's own site. Second scoped
   exception (operator authorization 2026-08-19 — DECISIONS same
   date): the two ranking sentences rendered by the EvolusLaurel
   plaque on /services/wrinkle-relaxers (layout slot); since
   2026-08-21 at the operator's direction, /services/dermal-fillers
   (in-body, the retired "#1" plate's spot — DECISIONS same date);
   and since 2026-08-25 at the operator's direction, /about (the
   plate-for-plaque swap above — DECISIONS same date),
   nowhere else — "The Top Evolus
   Injector in Charlotte." and "And among the Top 50 in the United
   States." — published unattributed at the operator's direction
   (the attribution kicker was offered and declined, consistent with
   2026-07-21). Basis: the operator's verification with Evolus,
   which covers both the Charlotte designation and the national
   standing. Neither sentence contains a token the superiority
   patterns can see, so the authorization is recorded here and in
   CLAUDE.md constraint 3 rather than in `allowedStrings` (the
   photo-override precedent); the ranking never appears in meta
   descriptions, OG tags, alt text, or JSON-LD. Nothing else.*
   *(Third scoped exception, 2026-09-19 — operator override after the
   compliance flag: one sentence in the /about hero carries a quoted
   ranking phrase as client wording, verbatim. Exact sentence and scope
   in CLAUDE.md constraint 3; DECISIONS 2026-09-19, the /about
   addendum.)*
   *(Fourth, 2026-11-05 — operator decision after the compliance flag:
   "patented" in Amy's EXO|E sentence on /services/skin-rejuvenation
   and its /go/ card, unsourced, since sellers' listings disagree and
   some say patent-pending. It contains no token the patterns can see.
   Exact sentence and scope are in CLAUDE.md constraint 3; DECISIONS
   2026-11-05.)*
   *(Fifth, 2026-11-05 — operator decisions after the compliance flags:
   AMP's DE|RIVE award graphic on /services/regenerative and
   /go/regenerative, whose pixels carry an award line with "Best in
   Industry" and a three-year streak resting on the maker's own release
   (the Aesthetic Guide's 2024 list names DE|RIVE in a different
   category); and its alt text, which reads the award out for
   accessibility through one exact `allowedStrings` entry — the only
   place those words are written in site text. Exact terms in CLAUDE.md
   constraint 3; DECISIONS 2026-11-05, DE|RIVE.)*
5. Off-label promotion (e.g., positioning any product for an unapproved use).
6. Presenting investigational compounds as approved, safe, or effective.
7. Medical advice or suitability answers — "is this right for me" always
   routes to a consultation.
   *Scoped exception (operator override after the compliance flag —
   DECISIONS 2026-09-19): the exact laser-treatments FAQ answer "Yes! All
   services can be booked with the expectation of a procedure." — that
   answer, that page. Recorded here and in CLAUDE.md constraint 3, NOT
   in `allowedStrings` (no pattern sees it).*
   *Second scoped exception (operator override after the compliance
   flag — DECISIONS 2026-10-02): the spoken invitation to schedule in
   the IPL-session film on that same page, in its sound and its caption
   cues; never restated in site text; the sentence beside the film
   keeps the consultation route. Nothing else.*
8. Credential inflation: Amy is an **FNP** (nurse practitioner). Never imply
   physician status; state credentials exactly.
9. Testimonials, reviews, or before/after content (deferred by SOW).
   *Operator-overridden exceptions — see §8.3: the weight-loss page's
   client photo-pairs section (2026-08-21), and the laser page's
   IPL-session film, whose closing shots show a client's skin after a
   treatment (2026-10-02), and the home carousel's ATTIVA reel, which
   carries the device maker's three results-comparison photo pairs
   (2026-10-29; since 2026-11-06 also on /services/body-contouring,
   beside that page's ATTIVA prices). Two films carried as-is also hold content of
   this class: the Evolysse film's segment and the Radiesse-visit
   film's cut (§8.3). The SOW deferral itself is the operator's
   document to amend.*

**Always:** factual "what it is / who it's generally for" framing;
DisclaimerBlock on every treatment page; consultation routing as the clinical
fallback; the consultation/appointment language convention (§6).

**Enforcement — `scripts/lint-claims.mjs`:** scans every text file under
`src/` — content, pages, components, layouts, lib, and styles, comments
included — against `compliance/banned-patterns.json` (regex classes for
dosing vocabulary, disease names, guarantee language, superiority claims,
banned product angles). Inverse checks: `investigational: true` files must
contain the investigational disclosure string; `bioteDisclaimer: true` files
must not contain symptom lists unless the disclaimer component is present.
*(Since 2026-09-19 one file is exempt by exact path —
/services/hormone-optimization, the operator's own gate edit; §7.8.)*
Runs in `npm run verify` and CI. The banned list only ever grows; loosening it
requires the human operator. The registry's `allowedStrings` entry
(2026-07-20 override) strips its exact strings from a line before the
categories run — boundary-guarded and self-tested so any quantity beyond
the enumerated strings still fails; the entry changes only by operator
action.

## 9. Integrations (all outbound; no data exchange)

- **Booking → Aesthetic Record** (operator, decided 2026-10-05, when Amy
  left Vagaro — DECISIONS same date; Vagaro and `{{VAGARO_URL}}` before):
  `siteConfig.booking.url`, the one address every booking link opens —
  must be **Amy's own** booking link, not the shared location handle
  (ownership settled 2026-07-23: the practice is hers). New tab,
  `rel="noopener"`, tracked (`book_click`). The page was screened
  2026-10-05: Amy is offered on every service, and the provider step of
  six laser and device services also offers three other people by name,
  so the link ships under CLAUDE.md constraint 2's tenth scoped
  exception — that one address, never a link to a single service or to
  the provider step, and screened again when its content is known to
  have changed. Screened again 2026-12-02 (DECISIONS same date; the
  links stay as they are): the page opens on a choice of two
  locations, Amy is still offered on every service at both, the three
  other people are on eight services at Harrisburg, and a staff page
  one click from the landing shows them by name; that page is never
  linked either. No service-level deep links
  (`{{VAGARO_SERVICE_LINKS}}` retired with Vagaro).
- **Products → Skinbetter storefront:** connect.skinbetter.com/MobileAesthetics
  (resolved `{{SKINBETTER_URL}}` — the practice storefront carrying her
  businessPartner id, verified in-browser 2026-07-23). New tab, tracked
  (`skinbetter_click`). Second handoff surface (2026-08-25,
  operator-directed): a QR tile on the /services/skincare storefront
  callout encoding the operator-supplied skinbetter.com registration
  deep link (her businessPartner id attached) — a static SVG,
  round-trip decode-verified; the shop button remains the click path
  and the QR is never the only route (DECISIONS 2026-08-25;
  regeneration procedure in RUNBOOK).
- **Phone:** `tel:` links with `{{PHONE}}`, tracked (`call_click`).
- **Social:** `{{SOCIAL_LINKS}}` (Instagram, Facebook, YouTube, Yelp, TikTok —
  Amy's own handles only).
- **Directions:** Google Maps **link-out** (no iframe) to the practice
  address, tracked (`directions_click`).
- **Get the App (feature-flagged):** `siteConfig.appLinks.enabled = false` in
  v1. Coming-soon state shows a text treatment ("The Needle Girlie app is
  coming to the App Store and Google Play") — **do not display official store
  badges until the links are live** (badge guidelines prohibit non-functional
  or modified badges). At activation (later phase): official Apple/Google
  badge artwork, real URLs, `app_badge_click` events per store. Module
  appears on Home and in the footer. Since 2026-09-16 (co-founder
  request, DECISIONS same date) the coming-soon state shows the app's
  own icon above the text — the client's artwork, not a store badge, so
  the badge rule is untouched.
- **Video (only if `{{MEDIA_SCOPE}}` includes it):** `youtube-nocookie.com`
  embeds, lazy-loaded facade pattern (thumbnail + click-to-load) to protect
  CWV and privacy.
- **Home video carousel (2026-08-14, DECISIONS same date):** seven
  self-hosted films on the media origin (`media.needlegirlie.com`,
  §2 — in `public/media/` until 2026-08-17). In order since
  2026-09-27: the Evolus-produced Evolysse film, played FIRST since
  2026-09-25, carried as-is under operator override after the
  compliance flag (§8; its voiceover, one tap away since 2026-09-30, is
  transcribed in its caption file, off by default — DECISIONS same
  date); Amy's own
  Mobile Aesthetics promo (the studio, then the van and the location's
  other providers — CLAUDE.md constraint 2's eighth exception and
  constraint 3's eleventh pixel-level override) and her billboard-day
  reel (§8), both since 2026-09-27 under operator overrides after the
  compliance flags, with releases confirmed for everyone on camera
  (DECISIONS same date); a Re-Q Health reel, fourth since 2026-11-03,
  carried as edited under operator overrides after the compliance flags
  (the maker's rep's handle replaced with Amy's by a local edit with no
  AI, the first exception to the carried-as-is posture, EXO|E's reel on
  /services/skin-rejuvenation the second, 2026-11-05; its packaging and
  a brand the site's copy had never named — §8; no people — DECISIONS
  same date); Amy's ATTIVA reel, fourth from 2026-10-29 and fifth since
  2026-11-03,
  carried whole under operator overrides after the compliance flags
  (the maker's slides and brochure page and the device's screen
  readouts — §8; its two guests released and not providers at the
  location — DECISIONS same date; since 2026-11-06 the same rendition,
  poster and caption file also play on /services/body-contouring,
  DECISIONS same date; since 2026-12-15 its heading reads "Now at
  Mobile Aesthetics", a local edit, DECISIONS same date); an Evolus co-op Jeuveau spot carried AS-IS
  with complete FDA safety information (never trimmed or cropped;
  `object-fit: contain` is a compliance requirement); and the Mobile
  Aesthetics team film (2026-08-17: constraint-2 operator override
  after the compliance flag; team releases confirmed on file; no claims
  content — DECISIONS same date). The promo and the billboard-day reel
  replaced the first Jeuveau spot (`commercial-j1`) and Amy's studio
  reel, which ran from 2026-08-14; both new films sit below the 2×
  sharpness rule at
  the stage's largest size (a recorded exception, DECISIONS
  2026-09-27), and so do the 720px ATTIVA and Re-Q reels (the promo's
  exception, DECISIONS 2026-10-29 and 2026-11-03). The stage is
  full-width (`width: 100%`) so that 16:9 film presents large while
  the portrait films keep their size. Facade-loaded per the pattern above: zero video
  elements and zero video bytes until the stage scrolls into view.
  SOUND (2026-09-30, Amy's request — DECISIONS same date): the
  renditions carry each film's own sound (`commercial-<name>-sound.mp4`;
  the picture is the earlier silent file's, copied bit for bit; the
  ATTIVA reel, added 2026-10-29, never had a silent file:
  `commercial-attiva-now.mp4` (since 2026-12-15) is encoded from the
  heading's edit of its master, with the master's sound; the Re-Q
  reel's `commercial-req.mp4`, added 2026-11-03, never had one either:
  its picture is the approved edit's, copied bit for bit; one
  plain volume offset per film brings them to a common level) and
  still START muted; a Sound button beside pause turns sound on for
  the film playing and every film after it, never at load and never
  stored; a film the browser refuses to start with sound plays muted.
  Five of the films carry music with no licence on record (operator
  override of the music position; the fourth, the ATTIVA reel's, since
  2026-10-29; the fifth, the Re-Q reel's, since 2026-11-03) and the promo's song carries words the site's own
  copy may not (operator override — §8 and CLAUDE.md constraints 2
  and 3). CAPTIONS: a CC button shows each film's track (not
  `default`); each file is faithful to the sound — the Evolysse file
  its voiceover with its on-screen text, the Jeuveau file its
  on-screen text with a music note, the billboard-day reel's, the
  Re-Q reel's, the ATTIVA reel's and the team film's bounded `[Music]` cues, the promo's its sung words; a
  film with NO audio track would still ship a track with no cues (the
  2026-09-20 rule, DECISIONS same date)
  (public/media/*.vtt — outside lint scope, controlled by the per-film
  override entries); since 2026-09-03 the films autoplay under
  reduced motion too (operator decision — content with a pause control;
  only the crossfade stands down) and a refused play() retries inside
  the person's first gesture on phones (DECISIONS 2026-09-03); before
  that date reduced motion served posters + play-on-request.
  Treatment-page films (`TreatmentVideo`) are click-to-play with sound
  by default; the `autoplay="inview"` opt-in (2026-08-21, the two
  biostimulators reels — operator direction, DECISIONS same date) plays
  a film MUTED and looping while ~a third of it is on screen via the
  static `public/js/treatment-video.js` (~3KB; the native controls are
  the pause and the tap-for-sound; since 2026-09-03 it plays under
  reduced motion too and retries a refused play() inside the person's
  first gesture — the carousel's phone policy, operator decision,
  DECISIONS same date). Opt in only for Amy's own speech-free films — never a
  manufacturer film or one with narration. One scoped exception
  (operator override after the flag — DECISIONS 2026-08-25): the
  Evolus ICON film on /about autoplays muted at the client's
  direction; its "sound on" caption stays as the tap-for-sound nudge.
  A second on this player (operator override after the flag —
  DECISIONS 2026-10-02): Amy's Biote film on
  /services/hormone-optimization, placed by the frontmatter `film`
  field above "What Amy offers", speaking to camera throughout, her
  words in the default-on captions (the home band's van-trip film,
  DECISIONS 2026-09-25, is the same class of exception on its own
  player; since 2026-10-04 its exception also covers the clip's two
  songs, sung words and all — DECISIONS same date). A third on this
  player (operator override after the flag —
  DECISIONS 2026-10-02): Amy's own film of a client's IPL session on
  /services/laser-treatments, a film with speech, autoplays muted with
  its captions showing, sound one tap away (the rule's fourth
  exception, counting the van-trip film). A fourth on this player
  (operator direction — DECISIONS 2026-10-02, the IV lounge film
  addendum; recorded here 2026-11-05 as record repair): the IV lounge
  film on /services/iv-therapy, its song with sung words, autoplays
  muted, sound one tap away (the rule's fifth). A fifth on this player
  (operator override after the flag — DECISIONS 2026-11-05): EXO|E's
  reel on /services/skin-rejuvenation, a manufacturer film carried as
  edited, with music and no words or speech, autoplays muted, sound one
  tap away (the rule's sixth, and the first maker film without
  narration on this list). A sixth on this player (operator decision
  after the flag — DECISIONS 2026-11-06): the carousel's Re-Q reel in a
  second placement, the Re-Q section of /services/skincare, a
  manufacturer film carried as edited, with music and no words or
  speech, autoplays muted, sound one tap away (the rule's seventh).
  The rule stands for every other film. In-contract consumers added
  2026-08-25: the team film's sounded rendition on /about
  (`girl-team-film-wide.mp4` since the 2026-08-26 widescreen re-render
  — site-authored, music bed only, no speech; the operator's
  confirmation is the record, DECISIONS 2026-08-25 + 2026-08-26) and
  the /injector-training training reel (`training-reel` — Amy's own,
  speech-free, no exception needed; DECISIONS same date).
  No carousel film sets a playback rate now: Amy's studio reel played
  at 0.5× via per-slide `data-rate`/playbackRate until it retired
  2026-09-27 (operator/Amy tuning 2026-08-15 — DECISIONS same date; the
  master file untouched, captions track media time). Rates are for Amy's
  own films ONLY — the manufacturer films always play at 1×; their
  presentation is part of the carried-as-is posture (one recorded edit:
  the Re-Q reel's handle, DECISIONS 2026-11-03).
  Add/replace procedure: docs/RUNBOOK.md ("Adding or replacing a
  homepage commercial" + "Publishing a film"). The Blob media origin
  (§2) is BUILT — films upload to Blob, captions ship by PR.

## 10. SEO specification

- Consistent **NAP** site-wide: Needle Girlie / Amy Palacios, FNP —
  **Mobile Aesthetics** (the studio's name, on its own line between the
  brand line and the address since 2026-08-17 — footer and location
  card; the constraint-2-permitted factual note) —
  `{{ADDRESS_DISPLAY}}` (4350 Main Street, Suite 224, Harrisburg, NC 28075) /
  `{{PHONE}}`.
- **JSON-LD** via a single `schema.ts` source: sitewide `LocalBusiness`
  (subtype `MedicalBusiness`/`HealthAndBeautyBusiness` — pick one pairing and
  keep it stable) with NAP, geo, hours, sameAs (social); per-treatment-page
  `Service` (factual name + description only — the rulebook applies to schema
  text); `FAQPage` only where real approved FAQs exist; `BreadcrumbList` on
  treatment pages.
- Per-page unique `<title>` (pattern: `{Treatment} in Harrisburg & Charlotte, NC | Needle Girlie`)
  and meta description (claim-clean), canonical URLs, Open Graph + Twitter
  cards with a branded OG image (generate from the logo assets).
  *(The OG image is the link-share card since 2026-09-25, re-made on
  the site's canvas 2026-09-26 and with a black panel 2026-09-27. Since
  2026-09-26 `og:title` and `twitter:title` may differ from `<title>`
  through the head's share title, set on the home page only: "Mobile
  Aesthetics Harrisburg, NC" since 2026-09-27, its halves held by
  no-break spaces; the home `<title>` kept its search wording —
  DECISIONS 2026-09-26, the link-share card entry, and 2026-09-27 —
  until 2026-10-05, when it took the practice's name at the operator's
  direction: "Needle Girlie | Mobile Aesthetics in Harrisburg &
  Charlotte, NC" (DECISIONS same date, the home-title entry; the
  service phrase stays in the description and the H1).)*
- `sitemap.xml` (@astrojs/sitemap), `robots.txt` (allow all in production;
  previews are noindexed via meta).
- The ad landing pages (`/go/*`, 2026-10-12) are `noindex, nofollow` in
  EVERY build (SeoHead's `noindex` prop and an `X-Robots-Tag` route in both
  SWA templates), filtered out of the sitemap, and NOT disallowed in
  robots.txt (a disallow would hide the tag from Google). Canonical is
  self; no second `Service` JSON-LD node.
- Semantic heading hierarchy; one `h1` per page; descriptive internal link text.
- Local intent: each treatment page naturally references the Charlotte /
  Harrisburg service area once or twice — no keyword stuffing.
- Google Business Profile is out of repo scope (`{{GBP_STATUS}}` — operator
  handles); the site just keeps NAP consistent with it.

## 11. Analytics specification

- **Cookieless, consent-banner-free.** `{{ANALYTICS_PROVIDER}}` resolved
  NONE at launch (2026-08-04); **Plausible chosen and fully prepped
  2026-08-17** (operator decision, external-audit Finding 6 — billing
  sits with the client per the engagement's pass-through model, ~$9/mo).
  The wiring ships DARK: the tracker is **self-hosted**
  (`public/js/plausible.js` — the static-script rule; `script-src`
  stays `'self'`), BaseLayout emits it only when `siteConfig.analytics`
  is enabled, the privacy page swaps its analytics bullet in the same
  build, and `generate-swa-config.mjs` admits `plausible.io` in
  `connect-src` only when the built page actually shipped the script.
  The flip is the operator's act. It was planned for relaunch and was
  NOT made then: the 2026-10-05 relaunch went out with analytics off
  (operator decision, DECISIONS same date) — procedure in
  docs/RUNBOOK.md "Turning on analytics". Abstraction stands:
  `src/lib/analytics.ts` (`track(event, props?)`) so the vendor can
  change without touching components; nothing calls `track()` yet
  (zero client-side component code) — pageviews are the v1 signal.
- **Events:** `book_click`, `call_click`, `skinbetter_click`,
  `directions_click`, `app_badge_click` (later), plus per-treatment page
  views (automatic).
- **Prohibited:** GA4 by default, Meta/TikTok pixels, any retargeting or
  ad pixels, fingerprinting, session recording. Especially prohibited on
  treatment pages (health-adjacent audience).
- **Device storage (2026-12-01, DECISIONS same date).** The
  accessibility menu keeps a visitor's display choices in
  `localStorage` on their own device (CLAUDE.md constraint 5, its
  scoped exception). Analytics never reads that item, and no event
  carries any part of it: which tools a visitor switched on is not a
  signal this site collects.

## 12. Accessibility specification (WCAG 2.2 AA)

- Semantic landmarks (`header/nav/main/footer`), skip-to-content link,
  logical heading order.
- Contrast ≥ 4.5:1 body text, ≥ 3:1 large text/UI components — enforced via
  the token pairs in §5; no exceptions for brand pink.
- Full keyboard operability incl. mobile nav; visible focus (custom focus
  style consistent with brand, never `outline: none` without replacement);
  target size ≥ 24×24 CSS px (2.2 criterion).
- Meaningful alt text (decorative images `alt=""`); motifs/chevrons are
  decorative.
- `prefers-reduced-motion` disables all non-essential animation — the
  films are content, not animation, and keep autoplaying muted with
  their pause control (the 2026-09-03 scoped exception, CLAUDE.md
  constraint 6). Every film has one: the carousel its toggle, the
  treatment and band films the native controls, and since 2026-12-01
  the home hero film its own button (until then it had none: a record
  repair, DECISIONS same date).
- Keyboard focus is never left under a bar pinned to the foot of the
  screen (2.4.11): the page carries a scroll padding there, and a
  component that pins such a bar sets `--ng-bottom-bar` to its height
  (2026-12-01; DECISIONS same date).
- An accessibility statement at `/accessibility`, linked from every
  footer (2026-12-01): how the site is built, its known limits, and the
  phone number for a barrier. It states what is tested and does not
  claim conformance.
- The accessibility menu (2026-12-01, part 2; DECISIONS same date): a
  corner control on every page opens a menu of display tools, a third
  party's widget that is vendored, pinned and repaired from outside
  (`scripts/vendor-sienna.mjs`, `public/js/a11y-menu.js`). It is an
  extra: every requirement in this section holds without it, and the
  site is never made to depend on it. With no script the control is a
  link to the statement. "Stop animations" in the menu is honoured by
  the stylesheet and by every film script. No tool in the menu may
  leave the corner control, a link or a button unable to answer: the
  widget's read-aloud tool did on the day it shipped, and has been kept
  from it since 2026-12-02 (DECISIONS same date, the read-aloud entry).
- Announce external links pattern (icon + visually-hidden "opens in new tab").
- **Testing:** `npm run test:a11y` runs axe (via @axe-core/cli or pa11y-ci)
  against the built site's key templates; manual keyboard + screen-reader
  spot-check on Home, one treatment page, Book — recorded in the launch
  checklist. *(Booking has opened on another company's pages since
  2026-10-05, so the third stop of that spot-check is now the booking
  links themselves; the checklist for the pass is in docs/RUNBOOK.md.)*
  Since 2026-12-01 (DECISIONS same date) the axe run includes the
  `target-size` rule, which enforces the 24×24 line above, and reads
  ten pages at a phone's size as well; and `npm run
  test:a11y-interaction` uses the pages instead of reading them:
  keyboard walks at two sizes under the production headers, focus never
  left under a pinned bar, no sideways scroll at 320px on any built
  page, the hero film's pause button, and the accessibility menu, where
  since 2026-12-02 the corner control has to open the menu again after
  every single setting. Since 2026-08-17 the audit Chrome runs
  `--force-prefers-reduced-motion` — contrast is judged on each
  element's settled colors, not a scroll-animation mid-state
  (DECISIONS 2026-08-17; the flake class is documented in
  docs/RUNBOOK.md Troubleshooting).

## 13. Performance budget (CI-enforced via Lighthouse CI)

- LCP < 2.5 s, CLS < 0.1, INP < 200 ms on emulated mid-tier mobile.
- Total JS ≤ 30 KB (target ~0); no client framework hydration. *(First
  consumer, 2026-08-14: the home carousel's static script
  (public/js/video-carousel.js; ~3KB at first, 10,460 B raw and 3,781 B
  compressed since the 2026-09-30 Sound and captions buttons, 11,246 B
  and 4,042 B since the 2026-12-01 stop-animations hooks) — the
  budget and the no-hydration rule
  are unchanged; DECISIONS same date. Third consumer, 2026-08-21: the
  treatment-film autoplay-in-view script, public/js/treatment-video.js,
  3,648 B raw, rendered only on pages whose films opt in — today
  /services/biostimulators, /services/body-contouring, /about
  (the ICON film, 2026-08-25 — the §5 film-class override above — and,
  same date, the Girl Team unit's team film, in-contract),
  /injector-training (the training reel, 2026-08-25, in-class),
  /services/regenerative (the PRP-visit reel, 2026-08-25, in-class),
  /services/hormone-optimization (the Biote film, 2026-10-02),
  /services/laser-treatments (the IPL-session film, 2026-10-02) — two
  films with speech, the §9 exceptions — /services/iv-therapy (the IV
  lounge film, 2026-10-02, a song with sung words; added to this list
  2026-11-05 as record repair), /services/skin-rejuvenation (EXO|E's
  reel, 2026-11-05, a maker film with music) and /services/skincare
  (the Re-Q reel's second placement, 2026-11-06, a maker film with
  music) — all three §9 exceptions; the
  second consumer is the dark Plausible tracker, §11. Fourth consumer,
  2026-09-04 — the operator-adopted home concept (DECISIONS 2026-09-03,
  the home entry): the home page's motion layer, self-hosted GSAP 3.15
  + Lenis 1.3 + public/js/home-motion.js, ~69KB gzipped, on the home
  URL only, with an 80KB script row in the Lighthouse matrix for that
  URL; every other page keeps this 30KB budget. Site search, 2026-10-12
  (DECISIONS same date): /search alone loads public/js/site-search.js and
  public/js/site-search-text.js (2,942 B by Lighthouse, inside the house
  30KB row); Pagefind's runtime, its worker and its WebAssembly file
  load only after the first keystroke. The accessibility menu,
  2026-12-01 (DECISIONS same date): public/js/a11y-loader.js on every
  page (1,700 B compressed), inside every row. The bridge and the
  vendored widget load only for a visitor who opens the menu or has a
  saved choice, so no Lighthouse run sees them; a visitor with a saved
  choice carries about 64KB more script on every page, by decision.)*
- Hero image: optimized, `fetchpriority="high"`, explicit dimensions;
  everything below fold lazy.
- Fonts: 1 family (Playfair Display — since 2026-08-15), subsetted
  WOFF2, preloaded latin weight, swap. *(A second file, OpenDyslexic,
  exists for the accessibility menu since 2026-12-01; no page requests
  it unless a visitor switches that font on, so no budget row sees it.)*
- Lighthouse scores ≥ 95 Performance / ≥ 95 Accessibility / ≥ 95 SEO /
  ≥ 95 Best Practices on Home and one treatment page (budgets in
  `lighthouserc` config; PRs fail below budget).

## 14. CI/CD (GitHub Actions)

**PR workflow:** checkout → `npm ci` → `npm run verify` (build, check,
lint:claims, test:a11y, Lighthouse budgets; since 2026-12-01 also
check:vendor and test:a11y-interaction) → deploy preview to SWA
(Azure/static-web-apps-deploy, `preview.json` SWA config, `PUBLIC_ENV=preview`)
→ comment preview URL. PR close → tear down preview environment.

**Production workflow (main):** same gates **plus** `check-approvals.mjs` →
deploy to SWA production (`production.json` config, `PUBLIC_ENV=production`)
→ `azure/login` (OIDC federated credential, SP scoped to the Front Door
profile only) → `az afd endpoint purge --content-paths '/*'`.

Secrets: SWA deployment token; OIDC client/tenant/subscription IDs. No
secrets in the repo, ever. `{{FRONT_DOOR_ID}}` (the FDID GUID) is a repo
variable injected into the production SWA config at build.

**Relaunch guard (takedown-era, 2026-08-17 — external-audit Finding
1; RETIRED 2026-10-05 in the follow-up PR right after the relaunch,
with its two required checks — DECISIONS same date; what follows
describes it as it was):** `relaunch-guard.yml` ran two jobs
with NO paths filter, both **required status checks** (the repo's
first branch protection): `takedown-revert-guard` (PRs into `phase-c`
+ pushes to it — fails if the takedown revert is reachable) and
`gutted-merge-guard` (PRs into `main` — fails if a phase-c-derived
merge drops any phase-c file). Never mark `verify-and-deploy`
required: its docs paths-ignore means docs-only PRs would wait
forever on a check that never reports. Full rationale: DECISIONS
2026-08-17; procedure: docs/RUNBOOK.md "Relaunching after the
takedown".

## 15. Infrastructure (Bicep, `/infra` — optional but preferred)

Provisioned in the **client's** subscription (needlegirlie tenant). The
operator may provision manually; if asked to write Bicep, produce:

- `frontdoor.bicep` — Front Door **Standard** profile + endpoint; origin group
  → SWA default hostname (certificate-name-check on); route `/*` → SWA with
  caching + compression; custom domains apex + www with managed TLS; rule set:
  HTTP→HTTPS redirect, www→apex 301.
- `swa.bicep` — Static Web App **Standard**, region `{{AZURE_REGION}}`.
- `dns.bicep` — apex **alias A record** → Front Door endpoint; `www` CNAME;
  domain-validation TXT records. (Zone already exists — reference, don't recreate.)
- `budget.bicep` — subscription/resource-group budget with alert thresholds
  (client is billed directly by Microsoft; alerts protect her). The
  budget `startDate` is IMMUTABLE after creation — every re-deploy
  passes the live budget's own anchor, `2026-07-01` (learned
  2026-08-17; the RUNBOOK's deploy command pins it).
- `storage.bicep` (added 2026-08-17, §2 media origin) — LRS storage
  account, container `media` with anonymous blob-read; serves the
  .mp4 films as `media.needlegirlie.com` via the Front Door `media`
  route (`frontdoor.bicep`) + `media` CNAME/TXT (`dns.bicep`).
- No APIM. No WAF policy unless instructed (`{{WAF_DECISION}}`). Nothing for
  Phase 3 (Container Apps, Postgres, OpenAI) — not now.

## 16. Definition of done (launch checklist)

> **RELAUNCHED 2026-10-05** — operator sign-off commit `0363603` (PR
> #254) → the two-step relaunch PR #255 (`fdf19db`) → Production run
> 37356241933 green (gates + approvals + locked build + deploy +
> purge). Verified live the same hour: six clean probe passes over all
> 21 pages, the films, the redirects and the origin lock, a live
> Lighthouse spot-run (home 1.00 in all four categories, LCP 1732 ms).
> The analytics line below stands as it did on 2026-08-04: the operator
> launched with analytics off. The one open box is unchanged. DECISIONS
> 2026-10-05.

> **LAUNCHED 2026-08-05** — operator sign-off commit ad8fbde (PR #93)
> → launch merge PR #5 (`aae51ba`) → Production run 30981190812 green
> (verify + approvals + locked build + deploy + purge). Boxes record
> launch-day verification; the one left open is a standing post-launch
> item. DECISIONS 2026-08-05.

- [x] All §6 pages built; every treatment page `clinicianApproved: true`
      (Amy's written sign-off logged by the operator — commit ad8fbde,
      2026-08-05, all twelve plus the non-gated /injector-training).
- [x] Legal pages present and marked as reviewed by counsel (operator confirms).
      *(AMENDED 2026-08-04 — operator accepted launching with
      provider-drafted pages; DraftBanners removed, effective dates set,
      counsel review moved post-launch. DECISIONS same date.)*
- [x] `npm run verify` green; approvals check green (both in Production
      run 30981190812, 2026-08-05).
- [x] Lighthouse budgets met on Home + a treatment page (mobile).
      *(Launch-day live spot-run on needlegirlie.com: 1.00 across all
      four categories, LCP 1749 ms, CLS 0.0062; CI medians across 7
      URLs green in the same run.)*
- [ ] Manual a11y pass done (keyboard + screen reader spot-check).
      *(2026-12-01: the keyboard half is now a gate,
      `test:a11y-interaction`; the screen-reader half is still a
      person's to do, from the checklist in docs/RUNBOOK.md.)*
      *(STANDING POST-LAUNCH ITEM — automated axe is 24/24 green;
      the human keyboard + screen-reader pass remains open.)*
- [x] All outbound handoffs verified to **Amy's** destinations (Vagaro URL is
      hers, not the shared location's; Skinbetter partner link correct).
      Ownership clause satisfied 2026-07-23 — Mobile Aesthetics is Amy's own
      practice (sole owner; DECISIONS 2026-07-23); link reachability is
      still verified at launch. *(2026-08-05: Skinbetter 200; Vagaro
      serves browsers but 403s non-browser clients (bot protection) —
      it is Amy's live booking page.)* *(Decided 2026-10-05: Amy left
      Vagaro; the booking handoff is the Aesthetic Record page of her
      practice, screened that day and checked in a browser — it too
      403s non-browser clients. DECISIONS same date. Live that day at
      22:10 UTC; the last visible mention of Vagaro left the site at
      22:48 UTC — the shipped record.)*
- [x] Analytics events verified firing in the provider dashboard.
      *(AMENDED 2026-08-04 — resolved as none-at-launch; the line is
      satisfied by the recorded no-provider decision, DECISIONS same
      date. Front Door edge reports carry traffic visibility.)*
- [x] Front Door lockdown verified: SWA default hostname returns 403 direct;
      site serves only via needlegirlie.com; www → apex 301; HTTP → HTTPS.
      *(Observed 2026-08-05: the platform answers direct default-hostname
      hits with **404** and zero site content rather than the documented
      403 — the config is the documented forwardingGateway form and the
      security property holds; www → apex 301 and HTTP → HTTPS 307
      verified live.)*
- [x] OG/Twitter cards render correctly; sitemap submitted-ready; previews
      noindexed, production indexable. *(2026-08-05: five og: properties
      live; production has zero noindex.)*
- [x] 404 page works at the edge (2026-08-05: branded, 404 status).
- [x] Runbook written: deploy, roll back, purge cache, edit content, the
      approval workflow, and the preview-link process for Amy's reviews
      (previews are public + noindexed since 2026-07-21).
      *(docs/RUNBOOK.md; the approval workflow lives in
      docs/CLINICIAN-SIGN-OFF.md, now executed.)*

## 17. Placeholder registry

Use these tokens verbatim in code/content. Never invent values for them.

| Token | What it is | Status |
|---|---|---|
| `{{VAGARO_URL}}` | Amy's own Vagaro booking URL (NOT the shared location handle) | RESOLVED 2026-07-18 (siteConfig) — supplied handle is the shared location's; §9 flag stands, revisit at §16. SUPERSEDED, decided 2026-10-05: Amy left Vagaro; the booking address is the Aesthetic Record page in `siteConfig.booking.url` (§9; DECISIONS same date) |
| `{{VAGARO_SERVICE_LINKS}}` | Optional per-service deep links | RETIRED, decided 2026-10-05, with Vagaro: none was ever supplied, and the new booking link is one address by the terms of constraint 2's tenth exception |
| `{{SKINBETTER_URL}}` | Amy's partner storefront URL | Resolved 2026-07-23: connect.skinbetter.com/MobileAesthetics (QR decode, verified; DECISIONS 2026-07-23) |
| `{{PHONE}}` / `{{HOURS}}` / `{{ADDRESS_DISPLAY}}` | NAP details as displayed | PHONE resolved 2026-07-07; ADDRESS resolved 2026-07-18; **HOURS CLOSED 2026-08-04 — Amy's decision: hours are not listed on the website, anywhere. Not a pending value: the siteConfig field, the LocationCard line, and the JSON-LD openingHours property were all removed (DECISIONS 2026-08-04). Listing hours later is a deliberate re-add, not a token resolve.** |
| `{{SOCIAL_LINKS}}` | Verified handles (IG, FB, YouTube, Yelp, TikTok) | RESOLVED 2026-07-18 (FB/IG/Yelp only; Yelp is the location's — flagged) |
| `{{AMY_BIO}}` | Approved bio facts & credentials | RESOLVED 2026-07-19 (operator-supplied listing; Amy's wording confirmation pending — DECISIONS) |
| `{{PEPTIDES_PUBLIC_LIST}}` | Which peptides appear publicly | RESOLVED 2026-07-21 (operator — Amy's nine-item injectable menu: BPC-157/TB-500, GHK-Cu, GLOW, Glutathione, Ipamorelin, MOTS-c, NAD+, Sermorelin, Tesamorelin; DECISIONS 2026-07-21. Registry status flip operator-authorized 2026-08-01. KLOW added 2026-10-02, operator — ten items; DECISIONS 2026-10-02) |
| `{{NEUROMOD_LIST}}` | Confirmed neuromodulator products | RESOLVED 2026-07-19 (live Vagaro menu, operator-confirmed: Jeuveau, Xeomin, Daxxify) |
| `{{PRICING_DISPLAY_MODE}}` | none / consult / startingAt (default: consult) | Open decision |
| `{{CHEMICAL_PEELS_MENU}}` | Peel menu from Amy (brands, tiers, per-peel pricing beyond the $180 start) | Partly resolved 2026-10-30: three peels (Crystal Peel, Milk Peel, Activa & Mela Peel Forte) with composition and indications on the page (DECISIONS same date). Per-peel pricing still open; the page keeps "Peels start at $180" |
| `{{VENUS_VERSA_MENU}}` | Laser-treatments menu from Amy (which Venus Versa applications are priced, and how) | **Resolved 2026-08-21** — the two Mobile Aesthetics pricing flyers (view-only); all four cards priced, Epileve laser hair removal added (§7.12) |
| `{{EVOLUS_CLAIM}}` | "#1 Evolus provider" substantiation outcome | RESOLVED 2026-07-21 (operator override — exact sentence in `allowedStrings`, two Evolus product pages; §8.4). RETIRED 2026-08-25 — the sentence's last consumer swapped for the EvolusLaurel plaque; entry withdrawn (§8.4) |
| `{{BIOTE_FDA_DISCLAIMER}}` | Biote's exact required FDA wording, rendered by `BioteDisclaimer` | RESOLVED 2026-07-22 (operator-authorized — Biote's own printed brochure wording; exact sentence in `allowedStrings`, fourth authorization. Had been shipping as a *visible placeholder token* on the hormone page; §7.8) |
| `{{BIOTE_PERMISSION}}` | Biote logo/co-marketing permission | RESOLVED 2026-10-02 (operator: Amy has Biote's OK to show its banner and logo; DECISIONS same date, the Biote film entry — also covers the 2026-08-18 /services card photo) |
| `{{RETATRUTIDE_COUNSEL}}` | Attorney-approved investigational wording | Open decision |
| `{{MEDIA_SCOPE}}` | How much photo/video goes on-site | RESOLVED 2026-08-04 — closed as the practice already in force: every photo/film ships on a per-item operator approval, recorded in DECISIONS (no blanket scope; C8 prerequisite (c) satisfied) |
| `{{ANALYTICS_PROVIDER}}` | Plausible (default) or alternative | RESOLVED in two steps: NONE at launch (2026-08-04, operator-delegated); **Plausible chosen 2026-08-17** (operator, external-audit Finding 6) and fully prepped SHIPS-DARK — the flip is a two-value `siteConfig.analytics` edit (~$9/mo starts then; procedure RUNBOOK "Turning on analytics"; §11 has the design). **Not flipped at the 2026-10-05 relaunch**: the operator chose to launch without it (DECISIONS same date) |
| `{{FRONT_DOOR_ID}}` | X-Azure-FDID GUID after FD provisioning | After infra |
| `{{AZURE_REGION}}` | Deployment region | Operator to supply |
| `{{WAF_DECISION}}` | Front Door WAF at launch: yes/no | Open decision |
| `{{GBP_STATUS}}` | Google Business Profile ownership | Operator handles |

## 18. Build phases (work in this order; plan → approve → build each)

- **Phase A — Scaffold & pipeline:** Astro scaffold, Tailwind v4, repo
  structure, SWA config generation (both variants), GitHub Actions (preview +
  production skeleton), compliance linter + approvals check stubs wired into
  `verify`, optional Bicep. Exit: a "hello, Needle Girlie" page deploys to a
  preview environment and to production behind Front Door. (Previews were
  password-protected when Phase A closed; protection was removed
  2026-07-21 — §14, DECISIONS.)
- **Phase B — Design system:** design plan (per §5 process, present for
  approval) → tokens, typography, component inventory, base layouts with
  disclaimer injection.
- **Phase C — Pages & content drafts:** all §6 pages; treatment copy drafted
  from §7 briefs (all `clinicianApproved: false`, DraftBanners visible);
  legal-page drafts; integrations wired with placeholders.
- **Phase D — Hardening:** SEO (JSON-LD, meta, sitemap), analytics events,
  a11y pass + fixes, performance to budget, 404, OG images.
- **Phase E — Launch readiness:** placeholder resolution, approvals flipped by
  operator after Amy's sign-off, §16 checklist executed, runbook delivered.
