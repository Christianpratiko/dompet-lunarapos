# DESIGN.md

Design system for Dompet Keluarga: an Apple-inspired precision editorial
system, adapted for a household budgeting PWA.

- **Foundation:** Apple's web language (reference surfaces: `apple.com`,
  `/environment`, `/store`, iPhone buy flow, accessories) described below.
- **Implementation:** every token lives in `src/app.css`. Components consume
  tokens; they never hardcode raw values.
- **Motion:** one curve, three durations: `--ease-out`
  `cubic-bezier(0.22, 1, 0.36, 1)` with `--dur-fast` 150ms (press, exits),
  `--dur-med` 240ms (sheet/row enter, flip, spatial transitions),
  `--dur-slow` 300ms (bar fills, count-up), plus `--stagger` 30ms for
  in-place list updates (never on tab entry). Animate only `transform` and
  `opacity`. Tab switches animate only the content pane (`app-view`) in the
  direction of travel; header and dock stay fixed. Opening the account edit
  sheet morphs the active card into the sheet. New transactions flash once
  (`new-row`); count-up plays once per surface per session. Motion reacts to
  OS `prefers-reduced-motion` changes live and disables animation when
  reduced.
- **Platform baseline:** follow
  [Modern Web Guidance](https://github.com/googlechrome/modern-web-guidance):
  `rem` font sizes, container-relative fluid type with `clamp()` + `cqi`,
  dynamic viewport units (`dvh`), `text-wrap: balance` / `pretty`, visible
  `:focus-visible` outlines, `min-block-size` instead of fixed text heights,
  accessible form errors, and `<meta name="text-scale" content="scale">` for
  OS text scaling. Target Baseline Widely Available; no polyfills.
- **Adaptation:** this app has no product photography, so imagery's expressive
  weight moves to typography, amounts, and surface contrast. Where the Apple
  reference deliberately has no semantic status palette (its documented gap),
  this app extends the system with budget status colors, kept strictly scoped.

---

## 1. Visual Theme & Atmosphere

Apple's web language is a precision editorial system that alternates between
gallery-like calm and retail-density information blocks. The visual tone stays
restrained: broad neutral canvases, quiet chrome, and one expressive element
given almost all of the weight.

In this app the expressive element is **the number** (remaining budget in the
hero, envelope amounts in cards) rather than hardware imagery. The interface
is engineered to disappear so money and categories become the narrative
foreground.

The system runs in three gears, all present here:

- **Showcase mode** — the dashboard hero: deep black chapter, one large
  number, minimal supporting copy (`src/routes/+page.svelte`). Onboarding and
  invite screens use the same chapter because they carry a narrative or a
  choice.
- **Transaction mode** — the entry form, settings rows and lists: tighter
  spacing, utility controls, dense labels (`src/lib/components/sheets/*.svelte`,
  `src/routes/styles/*.css`).
- **Welcome mode** — sign-in: a quiet, centered brand lockup on the light
  canvas with one decisive action, no dark chapter and no card around a
  single button (`src/routes/login/+page.svelte`).

Dark chapters frame narrative or data. Do not mount a dark hero on a
single-action sign-in screen: the empty stage it creates reads as unfinished.

Typography is the stabilizer: SF Pro Display carries hero and section
hierarchy with tight line heights and controlled tracking; SF Pro Text handles
metadata, navigation, filters, and dense form UI.

**Key characteristics**

- Neutral triad as structure: `#000000`, `#f5f5f7`, `#ffffff`.
- One blue accent family for action and links: `#0071e3`, `#0066cc`, `#2997ff`.
- Dense commerce-style controls in the same tokens as the cinematic hero.
- Thin chrome: surface separation and borders do most of the layering.
- Capsule/circle geometry as the signature action language (`8px` → `980px`).
- Restrained depth; tonal contrast over shadow stacks.
- Container-driven type: the 393px shell is a query container, so shell
  typography scales with `cqi`, not the desktop viewport.
- Accessible focus: `2px` blue outline with `2px` offset on `:focus-visible`;
  fields keep the border + focus ring.
- Deliberate wrapping: balanced headlines, pretty paragraphs, body lines
  capped around 65–80 characters.

---

## 2. Color Palette & Roles

### Primary

| Name | Value | Role | Token |
|---|---|---|---|
| Absolute Black | `#000000` | Hero chapter canvas | `--ink` |
| Pale Apple Gray | `#f5f5f7` | Light surface, cards, page canvas | `--surface-warm` |
| Near-Black Ink | `#1d1d1f` | Primary text, dark-fill controls | `--fg` |

### Secondary & Accent

| Name | Value | Role | Token |
|---|---|---|---|
| Apple Action Blue | `#0071e3` | Primary action, focus signal | `--accent` |
| Body Link Blue | `#0066cc` | Inline links, pressed action | `--accent-active` |
| High-Luminance Link Blue | `#2997ff` | Links on dark scenes | `--link-dark` |

### Surface & Background

| Name | Value | Role | Token |
|---|---|---|---|
| Pure White Canvas | `#ffffff` | Cards, fields, content surfaces, retail-style lists | `--bg` |

The base canvas is `#f5f5f7` (`--surface-warm`, set on `body`); white is
reserved for cards, fields, and content surfaces. Dark chapters use `--ink`
alone; there is no graphite surface tier until a screen needs one.

### Neutrals & Text

| Name | Value | Role | Token |
|---|---|---|---|
| Secondary Neutral Gray | `#6e6e73` | Secondary copy, helper text | `--muted` |
| Soft Border Gray | `#d2d2d7` | Dividers, muted containment | `--border` |
| Mid Border Gray | `#86868b` | Field outlines, metadata | `--meta` |
| Utility Dark Gray | `#424245` | Label/strong secondary text | `--fg-2` |

`--border-soft` (`#e8e8ed`) is an app addition: a quieter divider for long
lists so `--border` stays meaningful.

### Dark theme (app extension)

`<html data-theme="light|dark">` is set before first paint (inline script in
`src/app.html`) and kept in sync by `src/lib/stores/theme.svelte.ts`
(follows OS `prefers-color-scheme` until toggled; the `Dark Mode` switch
stores `light`/`dark` in `localStorage["theme"]`).
Dark mode only overrides tokens on `:root[data-theme="dark"]` with
`color-scheme: dark`; components keep consuming tokens.

| Token | Dark value | Role |
|---|---|---|
| `--bg` | `#1c1c1e` | Cards, fields, content surfaces |
| `--surface-warm` | `#000000` | Page canvas, sheets |
| `--fg` | `#f5f5f7` | Primary text |
| `--fg-2` | `#d1d1d6` | Strong secondary text |
| `--muted` | `#98989d` | Secondary copy, helper text |
| `--meta` | `#8e8e93` | Metadata, inactive nav |
| `--border` | `#38383a` | Field outlines, dividers |
| `--border-soft` | `#2c2c2e` | Quiet list dividers |
| `--accent` | `#0a84ff` | Primary action, focus |
| `--card-tint-*` | deep tints (`#1b3355`, `#1d3a28`, `#42331a`, `#43222b`, `#332a4d`, `#1b3b3d`) | Account cards (readable with `--fg`) |

`--on-ink` stays `#ffffff` (dark showcase chapters remain black in both
themes). `--brand-tile-bg` stays white in both themes so the logo's dark
outline never sits directly on black. `--toast-bg`/`--toast-fg` and
`--on-fg` are inverted-surface tokens (toast, checked pills, selected cells).
Status colors keep their hues with dark-safe values (`--success #30d158`,
`--warning #ff9f0a`, `--danger #ff453a`). The `Dark Mode` switch lives in the
Rencana settings list (`role="switch"`).

### Semantic (app extension)

Apple's extracted surfaces had no consistent error/warning/success palette.
A budgeting app needs one, so it is defined here and **scoped to budget
state only**:

| Name | Value | Role | Token |
|---|---|---|---|
| Success | `#34c759` | Envelope "aman", sisa anggaran | `--success` |
| Warning | `#ff9f0a` | Envelope "tipis" | `--warning` |
| Danger | `#ff3b30` | Envelope "lewat", expense dot, delete | `--danger` |

Rules: never decorative; always paired with text (a tag label, not color
alone); never used for ordinary actions (that is what blue is for). Form
validation errors may use `--danger` as text and border, but always with an
explicit message.

### Money Movement (app extension)

Every transaction is an expense, so list rows render one shape: `−Rp 12.000`
with a typographic minus and `--fg`. Income is a plan line, not a movement;
account usage renders unsigned as `Rp 12.000`.

### Gradient System

The reference is overwhelmingly solid-surface driven. This app follows: no
persistent UI gradients. Richness comes from typography and surface rhythm.

---

## 3. Typography

### Families

- **Display:** `SF Pro Display` → `SF Pro Icons, Helvetica Neue, Helvetica, Arial, sans-serif`
  (`--font-display`, with `Inter Tight` as a free substitute).
- **Text:** `SF Pro Text` → same fallbacks (`--font-body`, with `Inter` as a
  free substitute).
- **Mono:** `--font-mono` for IDs/code.

Usage split: Display for hero/section headings; Text for navigation,
controls, labels, and dense copy.

When substituting fonts, raise body line-height slightly (+0.02 to +0.06) and
soften negative tracking to preserve readability.

**Implementation rules:** use `rem` for font sizes (never `px` in new or
edited CSS) so browser text-size preferences and zoom work. Use unitless
line-height values. Let `clamp()` combine `rem` minimum/base values with a
small viewport or container unit; keep the maximum no more than 2.5× the
minimum so zoom to 200% still works. On fixed-width shells, prefer
container units (`cqi`) over `vw`.

### Hierarchy (reference scale, adapted)

| Role | Reference | App token / usage |
|---|---|---|
| Hero Display XL | 80px / 600 / 1.00–1.05 / -1.2px | `clamp(2.5rem, 12vw, 5rem)` dashboard hero |
| Hero Display L | 56px / 600 / 1.07 / -0.28px | `--fs-h1: clamp(1.75rem, 4.4vw, 3.5rem)` |
| Section Display | 48px / 500–600 / 1.08 | page titles `clamp(1.875rem, 7vw, 2.75rem)` |
| Product Heading | 40px / 600 / 1.10 | `--fs-h2: clamp(1.4375rem, 3.2vw, 2.375rem)` |
| Card Title | 28px / 600 / 1.14 | envelope name is 1rem; card tier is reserved |
| Utility Heading | 24px / 600 / 1.17 | section heading `--fs-h3: 1.1875rem` |
| Subhead | 19px / 600 / 1.21 | `h3`, list titles |
| Body Primary | 17px / 400 / 1.47 / -0.374px | `--fs-lead: 1.0625rem`, hero subtitle |
| Body Standard | 17px / 400 | `--fs-body: 1rem`, line-height 1.55 |
| Control Label | 14px / 400–600 / 1.29–1.47 | chips, links, nav labels |
| Micro UI | 12px / 400–600 | tag pills, dots' labels; `--fs-meta: 0.8125rem` |
| Legal/Meta | 10px / 400 | reserved |

Reference values are CSS px at the default root size; implementation uses the
`rem` equivalents above.

### Principles

- **Continuity across page types:** the same typographic DNA spans the hero and
  the densest form, so the app never feels like two products.
- **Compression at scale:** display tiers use tight leading and negative
  tracking to feel machined.
- **Readable density:** body text keeps enough rhythm for long lists.
- **Measured weight ladder:** 600 is the dominant emphasis; 400 for body; no
  weight above 600 in the UI.
- **Container-aware scale:** shell-bound headings use
  `clamp(min-rem, base-rem + Ncqi, max-rem)` inside a container with
  `container-type: inline-size` (login title:
  `clamp(1.5rem, 1.1rem + 3.2cqi, 1.875rem)`). Reserve `vw` clamps for
  full-document surfaces; `.auth-shell` is the query container.
- **OS text scale:** `src/app.html` opts in with
  `<meta name="text-scale" content="scale">`; never set a root `font-size`
  and never combine the opt-in with `env(preferred-text-scale)`.
- **Wrap on purpose:** `text-wrap: balance` on headlines and headline-like
  text; `text-wrap: pretty` on body copy. Never apply either to `*`; do not
  balance text inside a visible box where trailing space looks wrong.
- **Caps for reading:** cap paragraph measure around 65–80ch; avoid
  `text-align: justify`; avoid all-caps for emphasis (short overline/kickers
  only; emphasis uses weight 600).

---

## 4. Component Stylings

### Buttons

- **Primary fill action:** `#0071e3` background, white text, 8px radius
  (`.btn-primary`). Decisive actions: save transaction, sign in with Google.
- **Dark fill action:** `#1d1d1f` background, white text (`.btn-dark`).
- **Pill/capsule family:** `--radius-pill` (980px) for the main form submit
  (`.btn-pill`) and chips; `--radius-sm` for compact utilities.
- **Ghost/utility shells:** transparent with `--border` outline (`.btn-ghost`),
  hover fills `--surface-warm`.
- **Google sign-in:** the blue capsule primary at `min-block-size: 56px`, with
  a `28px` white circular badge holding the `16px` Google G mark and a white
  label. Busy swaps the badge for a spinner. No stacked shadow.
- **Pressed behavior:** `scale(var(--press-scale))` (0.97) on `:active`, transform
  transition `--dur-fast`; disabled at 40% opacity. Press feedback, sheet
  enter/exit, and bar fills animate transform/opacity only, using the motion
  tokens above and disabled under `prefers-reduced-motion: reduce`.
- **Hover discipline:** hover styles only match `:hover:not(:disabled)`.
- **Focus:** `:focus-visible` gets a `2px` `--accent` outline with `2px`
  offset. Never remove the indicator without an equally visible replacement;
  keep fields on border + `--focus-ring`. Outline works in forced-colors mode.
- **Height follows text:** use `min-block-size`/padding, never a fixed height
  on a control that contains text, so increased text spacing does not clip.

### Cards & Containers

- **Card surfaces:** white (`--bg`) with a 4% `--fg` border tint, 18px radius,
  `--elev-card` shadow (`.card` in `src/routes/styles/shared.css`, `.hero-card`
  in `src/routes/styles/home.css`); `.list-card` adds `--border-soft` row
  dividers and clips its children.
- **Hero dashboard card:** white card holding the month's usage (unsigned
  total actual), the usage bar, and the three metric columns (`.metric`,
  `.metric-label`, `.metric-value` in `src/routes/styles/home.css`).
- **Account pager (Rekening):** one full-width card per account in a mandatory
  x-snap track (`.acct-carousel` in `src/routes/styles/accounts.css`). No peek
  of the next card: a swipe selects the card it lands on, and the pill dots
  (`.acct-dot`) below the track jump between accounts when there is more than
  one. The card focus ring is drawn inside (`outline-offset: -2px`) because the
  track clips its children. Each account may pick a card tint from six tokens
  (`--card-tint-blue/green/amber/rose/violet/teal`); default cards stay `--bg`.
  Tint applies to the inner `.acct-card`, never the snapped `.acct-slide`.
  The compact card carries sisa anggaran, progress, and alokasi/terpakai;
  the page has no heading because the dock marks the active tab. Below the
  card sits one compact action strip with three pills: `+ Rekening` (primary),
  `Default` (disabled/filled when the card is already default), and `Kelola`.
- **Plan (Rencana):** no allocation brief or copy-plan action outside the empty
  state; an empty month shows a compact `Salin Bulan Lalu` hint above the
  sections.
  Each list section has a single-line header (title, total, 32px add icon with
  a 40px hit area) over a `.list-card` whose rows edit name/amount inline.
  Family and account rows share the bottom `.list-card`; family is a full-row
  button and logout stays a ghost pill. No page heading; the dock marks the tab.
- **Riwayat (history):** one search field at the top, then a single toolbar
  row with a pill `Filter` button (count badge when filters are active) and a
  compact sort select. All range/account/category/amount filters live in a
  bottom sheet (`HistoryFilterSheet`, opened from the toolbar) with quick
  period presets and stacked form rows; active filters collapse into removable
  chips under the toolbar plus `Hapus semua`. The summary card carries total
  spend and count; per-category totals are a single horizontally scrolling
  chip row (`ketuk untuk filter`), not a wrapping wall of pills.
- **Laporan:** full-screen route (`/laporan`) without the top header or bottom
  dock. A thin sticky bar at the top holds a 40px circular back button (top
  left, `goto('/rencana')`) and the `Laporan` title; it gains a hairline/shadow
  once the content scrolls under it. Content uses `.report-view` with the
  regular view gutters.
- **Family management sheet:** compact name card with an inline `Simpan`
  button; member rows use a trailing role tag on the email line and a 30px
  remove icon instead of a stacked text action. `+ Undang` sits in the members
  header and opens a collapsible invite panel that generates the link on first
  open, with `Salin` beside the URL. Leave/delete actions fold into a
  `Keluar atau hapus keluarga` disclosure so destructive controls stay out of
  the default scroll.
- **Base primitives:** `.card` in `src/app.css` is the flat bordered panel;
  `.showcase` is the dark chapter used by onboarding/invite.
- **Brand tile:** `72px` white square, `--border-soft`, `--radius-lg`, and
  `--elev-soft`, holding the `52px` logo. Do not place the logo PNG directly
  on black; its dark outline disappears.
- Larger `28px` shells are reserved for the hero chapter's bottom corners.

### Inputs & Forms

- Fields: white background, dark text, border-led containment (`--border`),
  `12px` radius (`--radius-md`), `min-block-size: 48px`; focus keeps the
  border + `--focus-ring`. A hairline `--border` reads calmer than a `--meta`
  outline and matches Apple's quiet form rows.
- Labels are persistent `<label for>` elements; placeholders are hints only.
- Focus: blue border + 4px focus ring (`--focus-ring`); other controls use the
  `2px` outline.
- Validation: errors are text + `--danger`, linked with `aria-invalid` and
  `aria-describedby`; after a failed submit, focus the first invalid field or
  error summary. Do not rely on color alone.
- Autofill: set `autocomplete` on fields collecting personal information.
- Currency prefix (`Rp`) is positioned inside the field (`.amount-wrap`), so the
  amount reads as one unit.
- Density strategy: fields stay quiet; the amount is the one loud element
  (26px, 600).

### Auth / Welcome Lockup

`src/routes/login/+page.svelte` is the reference for Welcome mode:

- **Canvas:** full-height `--surface-warm` inside the phone shell; CSS grid
  rows `1fr auto auto` (lockup, action, footer), gap `--space-4`, padding
  `--space-6` / `--space-5`. The lockup sits alone in the flexible row; a
  `max-height: 32rem` query switches it to top alignment so short screens
  never clip.
- **Lockup:** centered `56px` brand tile holding a `40px` logo, `12px`
  uppercase kicker in `--muted`, display title
  `clamp(1.5rem, 1.1rem + 3.2cqi, 1.875rem)` / 600 / balanced / max `14ch`,
  one-line `1rem` lead in `--muted` capped at `24ch` / pretty. Square-ish
  type, short copy: the lockup is the only thing in its row.
- **Action:** one full-width blue capsule (`min-block-size: 56px`) inside a
  `21rem`-max centered column, with the Google G in a `28px` white circular
  badge. Loading, error, and unconfigured states occupy the same slot so
  layout does not jump.
- **Footer:** thin `--border-soft` divider, `13px` `--muted` credit with the
  LunaraPOS link in `--fg-2`; no boxed card around the action.
- **Do not:** add a dark hero chapter, a second action, or decorative imagery.
  Onboarding and invite keep the dark showcase chapter because they present a
  narrative or a choice.

### Navigation

- **All widths:** a floating frosted pill dock at the bottom of the 393px
  shell (`src/routes/styles/dock.css`), with 3 destinations (Ringkasan /
  Rekening / Rencana) plus the blue circular FAB for a new transaction
  (`src/lib/components/TabBar.svelte`). There is no desktop sidebar.
- Active tab = `--accent`; rest = `--meta`. Tabs are 19px stroke icons above
  10px labels.

### Progress & Status

- Progress bar: 8px capsule on `--border-soft`, fill colored by status, width
  clamped to 100%, exposed via `role="progressbar"` and `aria-valuenow`.
- Status tag: 11px uppercase capsule; text is the source of truth
  ("aman" / "tipis" / "lewat" / "kosong"), color only reinforces it.

### Image Treatment

The app carries no photography. The equivalent rule: whatever stands in for
imagery must be the strongest visual layer. Here that is the money figure and
its type treatment — keep chrome around it thin.

---

## 5. Layout Principles

### Spacing System

8px base unit with micro-steps for precision: tokens `--space-1` 4, `-2` 8,
`-3` 12, `-4` 16, `-5` 20, `-6` 24, `-8` 32, `-12` 48.

### Grid & Container

- Constrained readable core: `--container-max: 1024px`, centered.
- The app shell is a fixed `393px` device canvas; `.auth-shell` is also a
  query container (`container-type: inline-size`). Components inside use
  `cqi` fluid type/spacing instead of viewport units.
- Gutter `--gutter`: 16px mobile → 18px (≥640) → 22px (≥1024).
- Showcase sections breathe (`--space-8` top, `--space-5` sides); transaction
  sections compress.
- **Do not:** add a second server-rendered convention — the app is a static
  SPA; shell styles live in `src/routes/styles/*.css` (imported via
  `src/routes/styles/index.css`), tokens in `src/app.css`.
- Welcome mode centers the lockup in the flexible first row and anchors the
  single action above the footer; never float a tiny card in a large void.
- Category and kantong lists are single-column rows inside `.list-card` at every
  width.
- Use logical properties (`padding-inline`, `margin-block`, `min-block-size`)
  for new CSS so translations and writing modes adapt cleanly.

### Whitespace Philosophy

- Scene pacing for chapters (hero, sections) with generous vertical rhythm.
- Information compaction where it helps scanning (lists, form rows).
- Contrast-led separation: sections are divided by surface changes and thin
  `--border-soft` lines, not decorative separators.
- Sign-in uses centered calm with one anchored action; blank space is balanced
  by the lockup and footer, not left as a post-hero void.

### Border Radius Scale

| Radius | Token | Use |
|---|---|---|
| 5px | — | tiny utility tags |
| 8px | `--radius-sm` | fields, buttons, compact utilities |
| 12px | `--radius-md` | compact panels |
| 18px | `--radius-lg` | cards, list rows |
| 28px | `--radius-xl` | hero chapter corners |
| 980px | `--radius-pill` | capsules, tags, progress bars |
| 50% | — | circular controls |

---

## 5.5 Dark Theme

Dark mode reuses the same structure, radius, spacing, and typography; only
color tokens switch via `:root[data-theme="dark"]` (`color-scheme: dark`).
The dark chapter (`--ink #000000`) stays black; the canvas becomes black
(`--surface-warm`) and cards step up to `#1c1c1e` (`--bg`), mirroring the
light theme's canvas-to-card contrast in reverse. Blue stays scarce; dark
accent shifts to `#0a84ff` for contrast on black. Elevation shadows deepen
so borders and tonal contrast still separate quiet surfaces.

## 6. Depth & Elevation

| Level | Treatment | Use | Token |
|---|---|---|---|
| 0 | Flat neutral surface | page, chapters | `--bg`, `--surface-warm`, `--ink` |
| 1 | Border containment | cards, fields | `--elev-ring` |
| 2 | Soft shadow | brand tiles, splash tile | `--elev-soft` |
| 3 | Dark-surface stepping | overlays, dark clusters | reserved |
| 4 | Raised shadow | floating/spotlight elements only | `--elev-raised` |
| A11y | Blue focus signal | keyboard/selection | `--focus-ring` (fields) + `2px` outline |

Depth is intentionally restrained: prefer tonal contrast and surface stepping.
Translucent glass appears only in the mobile navigation. Static auth cards have
no shadow; the app-icon tile alone may use `--elev-soft`.

---

## 7. Do's and Don'ts

### Do

- Use the neutral triad (`#000000`, `#f5f5f7`, `#ffffff`) as the foundation.
- Reserve blue for genuine action and navigation semantics.
- Keep typography tight and deliberate, especially at display scales.
- Maintain capsule/circle geometry for key actions.
- Let the money figure carry the drama; keep chrome understated.
- Use border-led containment in dense contexts instead of card ornamentation.
- Keep showcase and transactional modules visually distinct but token-shared.
- Use tabular numerals for every aligned amount (`.money`).
- Use `rem` + container-relative `clamp()` for shell typography; let the
  shell container, not the desktop viewport, drive scale.
- Use `text-wrap: balance` on headlines and `pretty` on body copy.
- Use `min-block-size`, logical properties, and `:focus-visible` outlines.
- Scope hover to `:hover:not(:disabled)`.
- Keep one decisive blue action on sign-in; use the quiet Welcome lockup.

### Don't

- Don't introduce a competing accent palette. Status colors are not accents.
- Don't overuse shadows, glows, or decorative gradients.
- Don't mix font families or loosen tracking indiscriminately.
- Don't flatten every corner to one radius.
- Don't overload dense modules with thick borders or loud effects.
- Don't drop the dark/light chapter cadence.
- Don't treat the dashboard and the form as separate design systems.
- Don't reintroduce household- or person-specific content into labels or seeds.
- Don't mount a dark hero or a card around a single sign-in action.
- Don't use fixed heights for text controls or `vw` alone for font sizes.
- Don't apply `text-wrap` to `*` or use all-caps for emphasis.
- Don't place the logo directly on black; use the white brand tile.
- Don't style hover states for disabled controls or remove focus outlines.

---

## 8. Responsive Behavior

### Breakpoints

 | Name | Width | App changes |
 |---|---|---|
 | Small mobile | ≤374px | single column, tightened controls, centered auth lockup |
 | Mobile | 375–639px | bottom dock, 393px shell fills the viewport, gutter 16px |
 | Tablet | 640–1023px | 393px phone frame (844px tall, 44px radius) on the stage, gutter 18px |
 | Desktop | 1024–1240px | same phone frame, gutter 22px |
 | Desktop wide | 1241px+ | same phone frame, extra breathing room |

Dynamic viewport units (`100dvh`) are used for the shell so mobile browser
chrome does not clip it; auth pages scroll inside `.auth-shell` rather than
locking `block-size`. Text scales with the OS preference via
`<meta name="text-scale" content="scale">`; all auth type and spacing use
`rem`/`em` so 200% text zoom reflows without clipping. On coarse pointers,
keep primary controls ≥44px (auth CTA 56px) and chips ≥40px.

### Touch Targets

- Primary actions ≥44px tall; chips 40px; delete control 30px with a padded
  circle as its hit region.
- Navigation items span full grid cells, so the label is never the only target.

### Collapsing Strategy

- Hero typography scales down in tiers (`clamp`) while keeping hierarchy.
- Category lists stay stacked rows with all status info intact.
- Navigation is always the floating bottom dock inside the 393px shell.
- Form option clusters wrap into vertical sequences.

### The Shell Owns the Frame

`src/routes/+page.svelte` renders the `.stage` / `.app-shell` frame and the
floating dock; individual views must not set their own shell width or margins.

---

## 9. Agent Prompt Guide

### Quick Color Reference

- Primary action: `#0071e3`
- Inline link: `#0066cc`
- Dark chapter canvas: `#000000`
- Light chapter canvas: `#f5f5f7`
- Primary text: `#1d1d1f`
- Secondary text: `#6e6e73`
- Border soft: `#d2d2d7`
- Border strong: `#86868b`

### Example Component Prompts

- "Design a budget hero on black (`#000000`): SF Pro Display 600 at 56–80px
  for the remaining amount, 13px uppercase kicker, one bright-blue
  (`#2997ff`) supporting line, 28px bottom corner radius."
- "Create a transaction form on white: 44px fields with `#86868b` borders,
  an 8px focus ring in `#0071e3`, capsule chips for type and category, one
  capsule primary submit."
- "Build an envelope grid alternating white cards and `#f5f5f7` tiles,
  18px radius, soft `#e8e8ed` borders, text-first status tags and an 8px
  progress bar."
- "Compose a mixed page rhythm: dark showcase chapter → light stat band →
  dense list module, keeping blue only for actions."
- "Design a sign-in welcome screen inside the 393px shell on `#f5f5f7`: 56px
  white app-icon tile, 12px uppercase overline, balanced display heading
  `clamp(1.5rem, 1.1rem + 3.2cqi, 1.875rem)`, one-line 16px muted lead max
  24ch, one full-width 56px blue capsule Google button with a white 28px G
  badge, footer credit separated by `--border-soft`. No dark hero, no card
  around the button, no second action."

### Iteration Guide

1. Lock the neutral foundation (`#000000`, `#f5f5f7`, `#ffffff`) before tuning
   accents.
2. Keep blue scarce; if everything is blue, hierarchy collapses.
3. Tune typography in order: display scale → body readability → micro labels.
4. Match radius by component class (field, card, capsule, circle).
5. Increase density only when moving from showcase to transactional sections.
6. Re-check that the money figure is still the strongest visual layer.
7. Check the container, not just the desktop: 320px, 393px shell, desktop
   phone frame, and 200% text zoom with no horizontal scroll or clipping.
8. Tab through every control: visible `2px` outline; errors have text,
   `aria-invalid`, and an alert/live announcement.
9. Re-run `npm run check` (a11y included) after any component change.

### Known Gaps (inherited and resolved)

- The Apple reference had no semantic status colors. **Resolved here** with a
  scoped success/warning/danger set (§2), still text-backed.
- Interaction micro-states vary by module. **Partially resolved**: buttons and
  chips share `:hover:not(:disabled)`, active and disabled tokens; list rows
  rely on hover only.
- Retail-specific typography overrides do not apply: this app has no
  commerce density, only form and list density.
- Modern Web Guidance baseline applied: rem tokens, container-relative
  `clamp()` on shell surfaces, `dvh`, `text-wrap`, `min-block-size`,
  `:focus-visible` outlines, and accessible validation attributes. Container
  queries/units and `dvh` are Baseline Widely Available; `vw` clamps remain
  only for full-document surfaces.
- Legacy CSS may still contain `px` font sizes in unvisited components; any
  component touched or added uses `rem` and the rules above.
