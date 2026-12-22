# Tern native agent chat — PART B visual spec (bottom dock)

Source: sparse checkout of stencil-hq/tern. Default chat style is **Reader**
(`tern_surface::Chat::Reader`, class `.sf-chat-reader` on the regions). Rules come from
two layers that stack:

1. role sheets (`app/tern-surface/styles/omp-composer.css`, `omp-tray.css`, `ask.css`,
   `omp-pickers.css`, `omp-panels.css`, `questions.css`, `scroll.css`) — the base look;
2. `app/tern-surface/styles/omp-chat-reader.css` — Reader overrides (wins; this is what you see).
   (`omp-chat-console.css` is the *Console* terminal-look style — NOT the default; ignore unless
   you want the mono look.)

The ACP chat (`app/tern-acpchat/src/view/dock.rs`) emits nodes with `role`s identical to omp's,
so selectors are `[data-role='omp.…']` on Stencil kit classes (`.sf-row`, `.sf-col`,
`.sf-status`, `.sf-seg`, `.sf-spinner`, `.sf-shimmer`, `.sf-elapsed`, `.kbd`, `.sf-meter`).

DOM order of the dock (`dock.rs::nodes`), top → bottom:
```
.sf-dock (region, padding-top 24px)
  .sf-row[omp.hud]            → pill with agents seg + terminal seg (jobs chip, right-aligned)
  .sf-col[omp.queue]          → steering / queued prompts
  .sf-row[omp.hud.activity]   → wraps .sf-col[omp.hud.status] → .sf-row[omp.working]
     (or bare .sf-col[omp.hud.status] when no jobs/tray)
  .sf-col[omp.hud.jobs]       → .sf-row[omp.hud.job] ×≤2, .sf-row[omp.hud.job.more] "+N ›"
  .sf-col[omp.tray]           → subagent cards (if host tray)
  .sf-col (key composer, layout transition)
     .sf-col[omp.dock.dialog] → docked question / approval (optional)
     .sf-col[omp.editor]      → composer glass
        .sf-meter[omp.composer.context]  (context bar "11%" + "475K" total)
        .sf-row[omp.composer.chips]      (attachments)
        .sf-row[omp.composer.line] > .sf-editor (textarea, maxLines 18)
        .sf-row[omp.composer.bar]
           .sf-row[omp.composer.model]  (effort ring or model icon · name · chev)
           .sf-row[omp.composer.mode]   (mode name e.g. "Full access")
           .sf-row[omp.composer.mode] key=config (gear icon only)
           .sf-status[omp.composer.extras] > .sf-seg[omp.composer.fact] (user icon "ChatGPT Plus", 5h/7d limits)
           [omp.composer.usage] ($ cost)
           .kbd[omp.composer.send]  |  [omp.composer.stop]
```
NOTE: in the screenshot you describe, "1m 37s · 475K · 11%" under the working line: in source,
`1m 37s` is a **job row's** elapsed (`omp.hud.job.time`), while **475K/11%** is the composer's
**context meter** (`omp.composer.context`, label = percent, total = window size compacted) which
draws as a hairline across the composer's top edge with its labels at the right. See §1c / §3d.

---

## 0. Theme tokens (default dark, resolved)

From `lib/theme-geist/styles/theme.css` (`light-dark(light, dark)` → dark value given).
Tern's app theme (`app/tern/styles/themes.css`) re-derives per theme; these Geist defaults are
the baseline dark.

| token | dark value |
|---|---|
| `--bg-1` | `#070709` |
| `--bg-2` (page / pane) | `#09090b` |
| `--bg-3` | `#0f0f12` |
| `--bg-4` | `#17171a` |
| `--bg-5` | `#1d1d20` |
| `--bg-6` (popover colour) | `#232326` |
| `--fill-1/2/3/4` | `rgb(255 255 255/3%)`, `/6%`, `/10%`, `/15%` |
| `--l1/l2/l3/l4` (hairlines) | `rgba(255,255,255,.07)`, `.10`, `.15`, `.24` |
| `--t1` | `#ededed` |
| `--t2` | `#a1a1a1` |
| `--t3` | `#8a8a92` |
| `--t4` | `#55555c` |
| `--accent` | `#5a8cff` |
| `--accent-ink` | `#9dbcff` |
| `--accent-fill` | `#2a5fe0` |
| `--a1` / `--a2` | `#44cfff` / `#3b6cff` |
| `--live` | `#a86af4` |
| `--ok` / `--warn` / `--bad` | `#3ecf8e` / `#f5a524` / `#ff6166` |
| `--ok-ink`/`--warn-ink`/`--bad-ink` | `#3ecf8e` / `#f5a524` / `#ff7b7f` |
| `--warn-ring` | `rgb(245 165 36/55%)` |
| `--row-cur` (selection plate) | `var(--fill-3)` = `rgb(255 255 255/10%)` |
| `--row-focus` | `inset 0 0 0 1px rgb(90 140 255/50%)` |
| `--data-3` (dark) | `oklch(68% 0.1 75)` ≈ `#c59a5c` (approx) |
| `--data-4` (dark) | `oklch(68% 0.1 305)` ≈ `#a68fd9` (approx) |
| `--data-7` (dark) | `oklch(68% 0.1 110)` ≈ `#a2a865` (approx) |
| `--composer-face` | `rgb(from --bg-6 r g b/88%)` = `rgba(35,35,38,.88)` |
| `--composer-filter` | `blur(30px) saturate(180%)` (one theme variant: `blur(30px) saturate(160%) brightness(0.85)`) |
| `--composer-shadow-dark` | `0 24px 60px -16px rgba(0,0,0,.75)` (composer actually uses `--pop-shadow`, see §3) |
| `--pop-edge` | `rgb(0 0 0/60%)` |
| `--pop-shadow` | `0 0 0 .5px rgb(0 0 0/60%), 0 1px 2px rgb(0 0 0/35%), 0 3px 8px rgb(0 0 0/30%), 0 8px 21px -7px rgb(0 0 0/55%)` |
| `--modal-shadow` | `0 0 0 .5px rgb(0 0 0/60%), 0 1px 3px rgb(0 0 0/40%), 0 4px 10px rgb(0 0 0/35%), 0 10px 24px -8px rgb(0 0 0/60%)` |
| `--pop-fill` / `--pop-filter` | `transparent` / `glass()` (StencilKit-only) |
| `--rim` (dark) | `linear-gradient(180deg, rgb(255 255 255/4%), rgb(255 255 255/2.5%) 140px, rgb(255 255 255/3%))` |
| `--r-chip/ctl/card/panel` | 6 / 8 / 12 / 16px |
| `--ctl-h-sm/ctl-h/ctl-h-lg` | 24 / 28 / 32px |
| `--ctl-r-sm/ctl-r` | 4px / 6px |
| `--sans` | `'Geist', -apple-system, 'SF Pro Text', system-ui, sans-serif` |
| `--mono` | `'Ioskeley Mono Term', ui-monospace, 'SF Mono', SFMono-Regular, Menlo, monospace` |
| `--fs-chrome/lh-chrome` | 13px / 16px |
| `--fs-meta/lh-meta` | 12px / 16px |
| `--fs-copy/lh-copy` | 14px / 20px |
| `--fs-cap` | 11px |

### Motion tokens (`theme.css` + `lib/theme-geist/styles/motion.css`)
```css
--ease: cubic-bezier(0.2, 0.7, 0.2, 1);
--out:  cubic-bezier(0.16, 1, 0.3, 1);
--spring: spring(500ms, 0);          /* StencilKit-only; ≈ cubic-bezier(0.34,1.2,0.64,1) 500ms, or linear() spring */
--spring-snap: spring(500ms, 0.15);  /* StencilKit; ≈ cubic-bezier(0.3,1.35,0.5,1) */
--leave-pop: 120ms; --leave-modal: 140ms; --leave-sheet: 180ms;
```
motion.css:
```css
@keyframes glassIn { from { background-color: transparent; backdrop-filter: none; box-shadow: none; } }
@keyframes faceIn  { from { opacity: .4; } }
:root :is(.pop:not(.ctx,.mi-subpop), .toast, .tooltip:not(.warm), .mdl):not(.closing) > * {
  animation: faceIn .1s var(--out) backwards; }
@keyframes fadeIn  { from { opacity: 0; } }
:root .closing { animation: leaveOut var(--leave, var(--leave-pop)) var(--ease) both; }
@keyframes leaveOut { to { opacity: 0; filter: blur(2px); backdrop-filter: none; } }
```
Popovers arrive with `glassIn 0.28s var(--out)` + a small travel (e.g. `scale(.97)`), content
`faceIn .1s`; leave with `leaveOut 120ms var(--ease)` (opacity→0 + blur 2px).

`glass()` (StencilKit) → web equivalent:
`background: rgba(35,35,38,.72); backdrop-filter: blur(24px) saturate(180%);` plus
`box-shadow: inset 0 0.5px 0 rgba(255,255,255,.08)` for the lit rim. (Best guess — `glass()`
is a native material, not CSS.)
`-stencil-rim: var(--rim)` (StencilKit) → emulate with a 1px `border-image`-like inner gradient:
`box-shadow: inset 0 1px 0 rgba(255,255,255,.04)` or a `::after` with mask-composite border.
`-stencil-backdrop-sense` / `:-stencil-backdrop-busy` → no web equivalent; ignore (busy just
swaps to the heavier `*-busy` shadow).

---
## 1. Working / status line

### 1a. Placement (Reader)
All dock rows above the composer share one column: centred, `width: calc(100% - 32px);
max-width: calc(var(--rd-composer) - 16px)` where `--rd-measure: 880px` (wide: 1000px; full:
100%) and `--rd-composer: calc(var(--rd-measure) - 144px)` = **736px** → rows are max **720px**,
i.e. 8px inside the composer on each side. The composer is 736px max; transcript measure 880px.
```css
.sf-dock { padding-top: 24px; }                    /* reader */
[omp.hud.activity], .sf-dock > [omp.hud.status] { min-height: 26px; margin-bottom: 4px; }
/* base sheet: margin 0 12px 6px; activity row gap 12px */
```
Status column `[omp.hud.status]`: `flex: 1 1 0; min-width: 0`.

### 1b. Working row `.sf-row[data-role='omp.working']`
Children in order (dock.rs `working()`): `.sf-spinner` (style starburst, tone accent) ·
`.sf-elapsed` ("7m 28s", format short) · `[omp.working.sep]` · `.sf-shimmer[omp.working.label]`
("Working") · grow filler · `[omp.working.stop]` (esc kbd + "Stop") — **hidden**
(`display:none`); Stop lives in the composer.

```css
/* base (omp-composer.css) */
.sf-row[data-role='omp.working'] {
  height: 26px; padding: 0 6px 0 16px; gap: 8px;
  font: 400 13px/1 var(--sans); color: var(--t2);
  align-items: baseline;                 /* text kids on the baseline, others align-self:center */
}
/* reader override (wins) */
.sf-chat-reader .sf-row[data-role='omp.working'] {
  height: 26px; padding: 0 2px; font: 13px/1 var(--sans); color: var(--t3);
}
.sf-chat-reader [omp.working] :is(.sf-shimmer,[omp.working.label]) { font: 13px/26px var(--sans); }
[omp.working] .sf-shimmer, [omp.working.label] {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  letter-spacing: -0.003em; }
[omp.working] .sf-elapsed { font: 12px/26px var(--sans); font-variant-numeric: tabular-nums; color: var(--t3); }
```
→ resolved: row ink `#8a8a92`, elapsed 12px `#8a8a92` tabular, label 13px Geist.

**Separator** (reader: a hairline, not the "·" glyph):
```css
.sf-chat-reader [data-role='omp.working.sep'] {
  width: 1px; height: 14px; margin: 0 2px; align-self: center;
  overflow: hidden; font-size: 0; color: transparent; background: var(--l2); /* rgba(255,255,255,.10) */
}
```
So total horizontal rhythm: spinner ─8px─ "7m 28s" ─8px─ [2px│1px│2px] ─8px─ "Working".

**Spinner** (`.sf-spinner` with `.sf-spindle` inside — the "Spindle" mark). StencilKit paints it
natively from 36 pre-rasterised frames (kinds/motion.rs). Size: `.sf-spindle { width: .92em;
height: 1.4em }` → at 13px ≈ **12×18px**. Colour: `currentColor` (`[omp.working] .sf-spinner {
color: currentColor }` → `--t3`), with brand tints that bloom mid-turn.
Mark geometry (viewBox `42 6 116 176`): a vertical pen/axle line x=100 y30→172, stroke 12,
round cap; nib circle r=14 at (100,26); three 2:1 isometric diamonds (100×50) centred at
y=70/100/130 that each rotate a quarter turn in their own plane. Loop **1200ms**, each layer
lagging **0/120/240ms**, turn occupies first 80% of its loop with sine ease-in-out
(deg per tenth: 0,2.2,8.59,18.55,31.09,45,58.91,71.45,81.41,87.8,90). While turning each layer's
colour crossfades from ink (opacity .4) to its tint: top `#38bdf8`, middle `#818cf8`,
bottom `#c084fc` (tint opacity peaks 1.0 mid-turn). Repaints at 30fps.
**Web fallback**: an inline SVG of the three diamonds + axle, each `<polygon>` animated with
`@keyframes` rotating `transform: rotate(0→90deg)` inside a `scale(1,.5)` group, 1.2s, delays
0/.12/.24s, `ease-in-out`, plus `fill` keyframe `currentColor → #38bdf8/#818cf8/#c084fc → currentColor`.
Simpler fallback used by Stencil for other starbursts: a frame strip
`["·","✢","✳","✶","✻","✽","✻","✶","✳","✢"]` stepped with `animation: sf-strip 1.2s steps(10) infinite`
(`@keyframes sf-strip { to { transform: translateY(-100%) } }`) in a `1.2em × line-height` window.
Spinner column width reader: natural; base gives it its own column.

### 1c. Shimmer on "Working" (`.sf-shimmer > .sf-fx-shimmer > span`)
ACP passes `palette {high:"accent", low:"dim", mid:"muted"}` → custom props
`--sh-hi: var(--sf-c-accent)` = `--accent-ink` **#9dbcff**, `--sh-lo: var(--sf-c-dim)` = `--t4`
**#55555c**, `--sh-mid: var(--sf-c-muted)` = `--t3` **#8a8a92**. Mode `classic` (one-way sweep).
Exact CSS (surface.css):
```css
.sf-fx-shimmer {
  --sh-edge: var(--sh-lo, var(--t3));
  --sh-half: var(--sh-mid, var(--t2));
  --sh-peak: var(--sh-hi, var(--t1));
  --sh-w: var(--sh-band, 5em);              /* band ≈ 10 chars wide */
  background-image: linear-gradient(90deg,
    var(--sh-edge) calc(50% - 0.5 * var(--sh-w)),
    color-mix(in srgb, var(--sh-half) 29%, var(--sh-edge)) calc(50% - 0.375 * var(--sh-w)),
    var(--sh-half) calc(50% - 0.25 * var(--sh-w)),
    color-mix(in srgb, var(--sh-peak) 71%, var(--sh-half)) calc(50% - 0.125 * var(--sh-w)),
    var(--sh-peak) 50%,
    color-mix(in srgb, var(--sh-peak) 71%, var(--sh-half)) calc(50% + 0.125 * var(--sh-w)),
    var(--sh-half) calc(50% + 0.25 * var(--sh-w)),
    color-mix(in srgb, var(--sh-half) 29%, var(--sh-edge)) calc(50% + 0.375 * var(--sh-w)),
    var(--sh-edge) calc(50% + 0.5 * var(--sh-w)));
  background-size: calc(200% + 2 * var(--sh-pad, var(--sh-w))) 100%;
  -webkit-background-clip: text; background-clip: text;
  /* (color is left transparent by the text-clip; in browsers add color: transparent) */
  animation: sf-sh 2s linear infinite;
}
@keyframes sf-sh { from { background-position: 100% 0; } to { background-position: 0% 0; } }
.sf-shimmer { white-space: pre; }
.sf-shimmer.kitt { --sh-pad: 0em; }  .sf-shimmer.kitt .sf-fx-shimmer { animation-direction: alternate; }
```
Raised-cosine band: edges `#55555c`, quarter points mixes, mid `#8a8a92`, centre `#9dbcff`.
Duration **2s linear infinite**, direction left→right (position 100%→0%), regardless of text length.
Browser note: put `color: transparent` on `.sf-fx-shimmer` (Stencil paints clipped text with
the gradient only). The base span also has `.style("muted")` (fallback ink `--t3`).

**Label swap / arrival motion** (omp-composer.css, "activity line motion"):
```css
[omp.hud.activity] { --sf-exit:110ms; --sf-glide-in:300ms; --sf-glide-out:200ms; }
[omp.working] > :is(.sf-spinner,.sf-meter) { animation: omp-act-pop 450ms spring(350ms,.15) backwards; }
[omp.working] > .sf-elapsed { animation: omp-act-in 260ms var(--out) 40ms backwards; }  /* + digits roll */
[omp.working.sep]           { animation: omp-act-grow 240ms var(--out) 70ms backwards; }
[omp.working.label]         { animation: omp-act-resolve 420ms var(--out) 90ms backwards; } /* blur-reveal per char */
.sf-ghost (leaving row)     { animation: omp-act-out 110ms var(--ease) both; }
@keyframes omp-act-pop  { from {opacity:0; transform:scale(.6); filter:blur(2px)} to {opacity:1; transform:scale(1); filter:blur(0)} }
@keyframes omp-act-in   { from {opacity:0; transform:translateY(2px); filter:blur(2px)} to {opacity:1; transform:none; filter:blur(0)} }
@keyframes omp-act-grow { from {opacity:0; transform:scaleY(0)} to {opacity:1; transform:scaleY(1)} }
@keyframes omp-act-out  { from {transform:scale(1); filter:blur(0)} to {opacity:0; transform:scale(.98); filter:blur(4px)} }
@keyframes omp-act-blur-in { from {opacity:0; filter:blur(4px)} to {opacity:1; filter:blur(0)} }
```
StencilKit-only: `-stencil-text-effect: numeric` on the elapsed (changed digits roll up
`offset 0 7px`, blur 1.5px, 320ms) and `-stencil-text-effect: reveal` on the label (per-glyph
reveal, offset `0 3px`, blur 4px, stagger .012; a new label: old text in `.sf-was` unresolves
over 120ms (`offset 0 -3px`), new one resolves 300ms `var(--out)` 30ms delay).
Web equivalents: `omp-act-blur-in` with `translateY(3px)` on the label (span-per-char with
`animation-delay: calc(i * 12ms)`); digits: per-digit span with `translateY(7px)→0`, blur 1.5px, 320ms.
`spring(350ms,.15)` ≈ `cubic-bezier(.34,1.35,.64,1)` 350ms (StencilKit spring).

### 1d. Job lines `[omp.hud.jobs] > .sf-row[omp.hud.job]` (the running command line)
Up to two rows, then `[omp.hud.job.more]` "+N ›". Each: (hook) · dot · name (command/description,
truncated end) · elapsed "1m 37s". Click opens the tool.
```css
.sf-col[data-role='omp.hud.jobs'] { --job-trunk: 22px; --job-bend: 6px;
  --job-line: rgb(from var(--t4) r g b/55%); margin: 0 12px 6px; }
.sf-chat-reader [omp.hud.jobs] { --job-trunk: 8px; margin-bottom: 4px; }  /* + same 720px column */
[omp.hud.activity]:has(+ [omp.hud.jobs]) { margin-bottom: 0; }
.sf-row:is([omp.hud.job],[omp.hud.job.more]) {
  height: 22px; box-sizing: border-box; max-width: 100%; padding: 0 8px 0 0; gap: 8px;
  font: 400 12px/22px var(--sans); letter-spacing: -0.003em; color: var(--t3); cursor: pointer; }
/* without tree hook: */ padding-left: calc(var(--job-trunk) - 3px);   /* reader → 5px */
:hover → color var(--t1); name → --t1; tail → --t2 (no fill)
[omp.hud.job.dot] { width:6px; height:6px; border-radius:50%; background: var(--accent); /* #5a8cff */
  animation: sf-pulse 1.6s var(--ease) infinite; }
@keyframes sf-pulse { 0%,100% {opacity:1} 50% {opacity:.45} }
[omp.hud.job.dot.queued] { border: 1px solid var(--t4); background: none; }
[omp.hud.job.name] { flex: 0 1 auto; min-width: 0; color: var(--t2); }   /* #a1a1a1, ellipsis */
[omp.hud.job.tail] { flex: 0 4 auto; min-width: 0; color: var(--t4); }   /* latest output line */
[omp.hud.job.time] { flex: none; font: 11px/22px var(--sans); font-variant-numeric: tabular-nums; color: var(--t4); }
.sf-row[omp.hud.job.more] { color: var(--t4); }
```
Elapsed sits right after the name (not pushed right) — the row isn't `justify-content:space-between`.
If you want "1m 37s" flush-right as in your screenshot, give the name `flex:1`.
**Tree** (when a turn is running, `hook` boxes are emitted): trunk drops from the spinner's
centre and branches to each job line:
```css
[omp.hud.job.hook] { position:relative; flex:none; align-self:stretch; width:12px;
  margin-left: calc(var(--job-trunk) - .5px); }
[hook]::before,[hook]::after { content:''; position:absolute; left:0; top:0; box-sizing:border-box;
  border:0 solid var(--job-line); }                    /* rgba(85,85,92,.55) */
[hook]::before { bottom:0; border-left-width:1px; }  /* trunk */
.sf-row:first-child > [hook]::before { top:-6px; }    /* reaches up to working row */
.sf-row:last-child  > [hook]::before { display:none; }
[hook]::after { left:1px; right:0; height:50%; border-bottom-width:1px; }  /* branch stub */
.sf-row:last-child > [hook]::after { left:0; border-left-width:1px; border-bottom-left-radius: var(--job-bend); } /* elbow */
```

### 1e. "475K" and "11%" — the context meter (`.sf-meter[omp.composer.context]`)
Not a separate progress bar under the job: a **1px line lying on the composer's top edge**
(first child of the composer), filled to usage, with the share label riding at the fill's end and
the context-window size (`total`, compacted, e.g. "475K") at the right end. Thresholds warn .6 / bad .85.
```css
.sf-meter[data-role='omp.composer.context'] {
  --ctx-rail: color-mix(in srgb, var(--t1) 9%, transparent);   /* ≈ rgba(237,237,237,.09) */
  --ctx-fill: color-mix(in srgb, var(--t1) 42%, transparent);  /* ≈ rgba(237,237,237,.42) */
  position: absolute; left: 16px; right: 16px; top: -11.5px; z-index: 3;
  display: block; height: 14px; }
.sf-chat-reader .sf-meter[omp.composer.context] { left: 28px; right: 28px; }
.sf-mt-track { position:absolute; left:0; right:0; top:11.5px; height:1px; border-radius:1px;
  transition: height .18s var(--ease), top .18s var(--ease); }    /* → sits ON the border */
.sf-mt-rail { background: var(--ctx-rail); }
:is(.sf-mt-fill,.sf-mt-part) { border-radius:1px; background-color: var(--ctx-fill); }
[data-level='bad'] { --ctx-fill: var(--bad); }  /* ≥85% red #ff6166; label --bad-ink */
:is(.sf-mt-lbl,.sf-mt-total) { position:absolute; top:-2px; font: 400 11px/14px var(--sans);
  font-variant-numeric: tabular-nums; color: var(--t3); transition: color .15s var(--ease); }
.sf-mt-lbl { left: calc(var(--sf-meter) * 100%); width: 32px; margin-left: -16px; text-align: center; } /* "11%" centred over fill end */
.sf-mt-total { right: 0; }                                         /* window, e.g. "272K" */
:hover .sf-mt-track { top: 11px; height: 2px; }   :hover { --ctx-rail: color-mix(in srgb, var(--t1) 13%, transparent); }
:is(:hover,:focus-visible) :is(.sf-mt-lbl,.sf-mt-total) { color: var(--t1); transition-duration: 0s; }
```
So labels float ~12px above the composer border, 11px `#8a8a92`. Title tooltip
"Context 11% used\n52K of 475K tokens".
**Running comet** (composer `[data-tone='pending']` while a turn runs):
```css
[omp.editor][data-tone='pending'] [omp.composer.context] .sf-mt-track { overflow: hidden; }
… .sf-mt-track::after { content:''; position:absolute; top:0; bottom:0; left:0; width:24%; z-index:2;
  background: linear-gradient(90deg, transparent, var(--t1) 70%, transparent); opacity:.85;
  animation: omp-comet 2.2s var(--ease) infinite; }
@keyframes omp-comet { from { transform: translateX(-100%) } to { transform: translateX(420%) } }
```
(For a standalone thin progress bar, kit `.sf-progress`: track `height 4px; border-radius 999px;
background var(--fill-3)`, fill `var(--accent)` clipped by `clip-path: inset(0 calc((1 - var(--v))*100%) 0 0 round 999px)`
with `transition: clip-path spring(500ms,0)`; label `.lbl` `--t3` tabular, gap 10px;
indeterminate: fill 30% wide `sf-indet 1.3s var(--ease) infinite` translateX(-100%→340%).)

### 1f. Queue / steering rows `[omp.queue] > [omp.queue.item]`
```css
.sf-col[omp.queue] { margin: 0 12px 6px; gap: 4px; }
.sf-row[omp.queue.item] { height: 26px; gap: 8px; padding: 0 5px 0 10px; border-radius: var(--ctl-r) /*6px*/;
  background: var(--fill-2); font: 13px/1 var(--sans); color: var(--t2);
  animation: omp-rise .22s var(--out) both; }
@keyframes omp-rise { from { opacity: 0; transform: translateY(6px); } }
[omp.queue.item] > .sf-icon { 14×14; color: var(--t3); }   /* corner-down-right */
[omp.queue.edit] { gap:5px; height:20px; padding:0 8px 0 4px; border-radius:4px; font:500 12px/1 var(--sans); color:var(--t3); }
  :hover { background: var(--fill-3); color: var(--t1); }   :active { background: var(--fill-4); transform: scale(.97); }
  .kbd { height: 15px; min-width: 18px; font-size: 10px; }
/* reader: sent → omp-queue-sent 140ms var(--ease): opacity 1→0, translateY(0→-4px), blur(0→4px) */
```

---
## 2. Transcript fade / blur behind the dock

Implemented natively by the grid host (`lib/termview/src/dock.rs`, constants in
`lib/termview/src/lib.rs`), not by a stylesheet: inline `mask-image` + a StencilKit
`variable-blur()` filter on `.tv-blocks` (the transcript layer).

Reader specifics: `Chat::underlap() = 24px` (Reader), `Docking::Floating` → the transcript runs
on under the **entire** dock, to the pane's bottom (the composer floats over it; the scrollbar
also runs beside it). Dock region keeps `padding-top: 24px` as the clear fade band.
Constants: `EDGE_BLUR = 2px`, `EDGE_TAIL = 6` (×24 = 144px), `EDGE_RUN = 30px`, `EDGE_STEPS = 8`,
`RISE_MS = 320` (ease `--out` when rows above the composer appear/disappear).

Geometry (px measured **up from the pane bottom**): `D` = dock height; `R` = top of the first
floating row (working row/HUD) = `D − 24`; `reach` = min(distance still scrollable to end, 30)
— **0 when scrolled to the bottom ⇒ no mask at all** (mask only appears while content is under the dock).
Mask (alpha of transcript, `linear-gradient(180deg, …)`):
- alpha **1** at `D + reach` (up to 30px above the dock's top edge),
- eased (smoothstep of `u = t(0.8+0.2t)`) down to **0.32** at `R` (24px below dock top),
- **0.16** at `R − 36px`, **0** at `R − 144px` (so the "faint trail" beside/behind the composer).
Blur: `variable-blur(2px, mask)`, strength mask: 0 at `D−3`, .25 at `D−12`, 1 at `D−24`,
1 down to `D−144`, 0 at `D−168`.

**Web reproduction** (scrolled-up state; `--dock-h` = measured dock height):
```css
.transcript {               /* the scroller sits full-height under the dock */
  -webkit-mask-image: linear-gradient(180deg,
     #000 calc(100% - var(--dock-h) - 30px),
     rgb(0 0 0/.86) calc(100% - var(--dock-h) - 18px),
     rgb(0 0 0/.55) calc(100% - var(--dock-h) - 4px),
     rgb(0 0 0/.32) calc(100% - var(--dock-h) + 24px),
     rgb(0 0 0/.16) calc(100% - var(--dock-h) + 60px),
     transparent    calc(100% - var(--dock-h) + 168px));
          mask-image: /* same */;
}
/* blur band: an absolutely-positioned strip behind the dock */
.dock::before { content:''; position:absolute; left:0; right:0; top:0; height:168px;
  backdrop-filter: blur(2px);
  -webkit-mask-image: linear-gradient(180deg, transparent 3px, rgb(0 0 0/.25) 12px, #000 24px, #000 144px, transparent 168px);
  pointer-events:none; z-index:-1; }
```
Remove the mask (transition none) when scrollTop is at the end. The composer glass itself
additionally blurs (`blur(30px) saturate(180%)`) whatever passes behind it.

---

## 5. "Scroll to bottom" button (`.tv-back`, lib/termview/styles/termview.css)

A 28px glass disc with a down arrow at the pane's bottom-right, lifted above the dock;
its label ("Latest"/"Jump to latest") is hidden by a clip and revealed leftward on hover.
```css
.tv-back {
  position: absolute; right: calc(20px + var(--tv-aside, 0px)); bottom: 12px; z-index: 4;
  display: none; flex-direction: row-reverse; align-items: center;
  height: 28px; min-width: 28px; padding: 0 7px; border-radius: 999px;
  clip-path: inset(0 0 0 calc(100% - 28px) round 14px);       /* shows only the disc */
  font: 500 12px/1 var(--sans); letter-spacing: -0.003em; font-variant-numeric: tabular-nums;
  color: var(--t3);                    /* inside glass: --glass-t3 = oklch(.78 0 0) ≈ #b9b9b9 */
  background: var(--pop-fill); backdrop-filter: var(--pop-filter);  /* glass() */
  box-shadow: var(--tv-chip-shadow);   /* = var(--pop-shadow) */
  transition: color .15s var(--ease), box-shadow .15s var(--ease),
              clip-path .2s var(--ease), transform .3s var(--out);
  animation: tvBack .1s var(--ease);   /* @keyframes tvBack { from { opacity: 0 } } */
}
.tv .tv-back.scrolled { display: inline-flex; bottom: calc(12px + var(--tv-dock-h, 0px)); }
.tv-back:hover, .tv-back:focus-visible { clip-path: inset(0 round 14px); }
.tv-back:hover { color: var(--t1) /* glass-t1 ≈ #f2f2f2 */;
  transition: color 0s, box-shadow .15s var(--ease), clip-path .4s var(--out), transform .3s var(--out); }
.tv-back:active { transform: scale(.97); transition: color 0s, transform .1s var(--out); }
.tv-back:focus-visible { outline: none; box-shadow: 0 0 0 1px var(--accent), 0 0 0 4px var(--accent-border); }
.tv-back .ico { flex: none; width: 14px; height: 14px; }          /* arrow-down glyph */
.tv-back .lbl { max-width: 0; padding: 0; overflow: hidden; white-space: nowrap; color: var(--t1);
  transition: max-width 0s .2s, padding 0s .2s; }
.tv-back:hover .lbl { max-width: 160px; padding: 0 10px 0 3px; transition: max-width 0s, padding 0s; }
```
Appear: just `display` flip + 100ms opacity fade (no travel). Disappear: instant (display none).
`--tv-dock-h` = dock height (incl. cut), set inline by the grid → in Reader the button sits 12px
above the dock's top. Glass on web: `background: rgba(35,35,38,.72); backdrop-filter: blur(20px) saturate(180%)`.
It stands 3px clear of the scrollbar platter (right: 20px).

---

## 6. Overlay scrollbar + prompt markers (`.tv-bar`, kit rail)

Painted rail (StencilKit `-stencil-rail-*` colour longhands); thumb and marks drawn natively.
```css
.tv-bar { --tv-bar-end: 3px; --tv-bar-r: 7px;
  position: absolute; top: max(3px, calc(var(--tv-corner-tr,0px) - 7px)); right: calc(var(--tv-aside,0px) + 3px);
  bottom: max(3px, …); z-index: 4; box-sizing: border-box;
  width: 14px; padding: 3px 3px 3px 5px; border-radius: 7px;
  visibility: hidden; opacity: 0; pointer-events: none;
  -stencil-rail-thumb: var(--t3); -stencil-rail-mark: var(--t3);
  -stencil-rail-lit: var(--accent); -stencil-rail-hover: var(--t1);
  transition: opacity .35s var(--ease), padding-left .15s var(--ease), backdrop-filter .15s var(--ease),
              box-shadow .15s var(--ease), -stencil-rail-thumb .15s var(--ease); }
.tv-bar.docked { bottom: calc(var(--tv-dock-h) + var(--tv-py,0px) + 3px); } /* ends above the dock */
.tv-bar.has { visibility: visible; pointer-events: auto; }
.tv-bar.on { opacity: 1; transition: opacity 0s, …; }        /* shows on the scroll frame, fades .35s after */
.tv-bar:hover, .tv-bar.drag { opacity:1; padding-left:3px; -stencil-rail-thumb: var(--t2);
  background-color: var(--pop-fill); backdrop-filter: var(--pop-filter); box-shadow: var(--pop-shadow); } /* glass platter */
/* chat with prompt marks: */
.tv-bar.has.marked { --tv-bar-r: 6px; opacity: 1; right: calc(var(--tv-aside,0px) + 1px);
  padding: 2px 0 2px 2px; -stencil-rail-thumb: transparent;
  transition: right .35s var(--ease), padding-right .35s var(--ease), …, -stencil-rail-thumb .35s var(--ease); }
.tv-bar.has.marked:is(.on,:hover,.drag) { right: calc(var(--tv-aside,0px) + 3px); padding-right: 2px; }
.tv-bar.has.marked.on    { -stencil-rail-thumb: var(--l2); }   /* thumb = soft lens rgba(255,255,255,.10) */
.tv-bar.has.marked:hover { -stencil-rail-thumb: var(--l3); }   /* rgba(255,255,255,.15) */
```
Thumb: rounded rect filling the content box (concentric, radius 4px).
**Markers** ("Landmark" = each user prompt, kit `lib/kit/src/rail.rs`): horizontal dashes,
right-aligned **2px short of the content box's right edge**, height = max(mark length, 2px)
≈ **2px**, radius 1px; length **6px** plain, **9px** for the turn being read (lit), **12px**
under the pointer; colour `--t3` (#8a8a92) → lit `--accent` (#5a8cff) → hover `--t1`;
eases 180ms `--out`. Other mark lanes: find hits/errors = 3px-wide points at the right edge;
change bands fill `4px..w-3px`. At rest (not `.on`) the marked bar sits 2px further right
(`right:1px`) and slides in.
Web: draw with a `<div class=rail>` of absolutely-positioned `<i>` dashes; thumb a div with
`background: rgba(255,255,255,.10); border-radius: 4px`. Hide native scrollbar (`scrollbar-width: none`).

---
## 3. Floating composer (`.sf-col[data-role='omp.editor']`)

### 3a. Container
Width: **narrower than the transcript** — `max-width: var(--rd-composer)` = **736px** (transcript
880px), `width: calc(100% - 24px)`, centred. (Wide: 856px; Full: `max(100% - 144px, 736px)`.)
```css
/* base (omp-composer.css) */
.sf-col[data-role='omp.editor'] {
  position: relative; isolation: isolate;
  min-height: 44px;
  background: var(--composer-face);          /* rgba(35,35,38,.88) — painted face, not glass() */
  backdrop-filter: var(--composer-filter);   /* blur(30px) saturate(180%) */
  -stencil-rim: var(--rim);                  /* StencilKit lit 0.5px rim, see §0 */
  --composer-shadow: var(--pop-shadow);
  box-shadow: var(--composer-shadow);        /* the 4-layer pop shadow, see §0 */
  transform-origin: 50% 100%;
  transition: box-shadow .3s var(--ease), padding .32s var(--ease), gap .32s var(--ease);
}
/* specular (light theme only; dark = none) */
.sf-col[omp.editor]::before { content:''; position:absolute; inset:0; border-radius:inherit; z-index:-1;
  background: light-dark(radial-gradient(120% 90% at 22% -30%, rgba(255,255,255,.55), transparent 55%), none); }
/* reader (wins) */
.sf-chat-reader .sf-col[omp.editor] {
  align-self: center; width: calc(100% - 24px); max-width: var(--rd-composer);
  margin: 0 auto 10px;
  padding: 14px 12px 10px 18px;    /* top right bottom left */
  gap: 8px;
  border-radius: 22px;
  animation-name: omp-reader-droplet;   /* duration set by kit on mount */
  transition: box-shadow .3s var(--ease), padding .32s var(--ease), gap .32s var(--ease),
              border-radius var(--rd-glide);
}
```
Web border: no CSS border — the edge is the `0 0 0 .5px rgb(0 0 0/60%)` shadow ring plus the
rim; add `box-shadow: inset 0 0 0 .5px rgba(255,255,255,.06)` (or `inset 0 1px 0 rgba(255,255,255,.04)`)
to emulate `-stencil-rim` in dark.

**Arrival ("droplet")**:
```css
@keyframes omp-reader-droplet {
  0%   { opacity: 0; transform: translateY(12px) scale(.9, .72); border-radius: 28px; }
  55%  { opacity: 1; transform: translateY(-2px) scale(1.012, 1.04); }
  78%  { transform: translateY(0) scale(.996, .99); }
  100% { transform: none; border-radius: 22px; }
}
```
(duration not set in the sheet; use ~0.5s `var(--out)`.)
**Empty chat (fresh)** variant: `padding: 18px 14px 12px 22px; border-radius: 26px; editor min-height: 66px`,
sits centred in the pane and glides down on first send (`--rd-glide`, a spring); a one-shot
coloured "horizon" line + aurora under it (not needed for the docked state).

### 3b. Growth
The draft grows line by line (22px per line) and caps at
`min(lines*22px, 12*22px = 264px, (paneHeight − 2*pad) * 0.4)` then scrolls
(`.sf-editor.capped .sf-ed-scroll { max-height: … }`); ACP sets `maxLines: 18`.
Height changes are not animated by CSS (Stencil lays out once; the transcript above glides on
transforms — `--sf-glide-in 300ms` / `--sf-glide-out 200ms`). Web: `textarea { field-sizing: content; max-height: 264px; }`
or JS autosize; optionally `transition: height .18s var(--ease)`.

### 3c. Focus / fold
- No focus ring at all: `.sf-col[omp.editor] .sf-editor.focused { box-shadow: none }`. Caret: 2px beam,
  radius 1px, colour `var(--tv-cur, var(--accent))` (#5a8cff), `opacity: .3` unfocused, `1` focused
  with `animation: sf-blink 1.06s steps(2) infinite`. Selection `--accent-tint-strong`
  (≈ `rgb(90 140 255/20%)`, radius 2px).
- **Unfocused pane** (`foldUnfocused: true` → `.sf-folded`): the composer folds to a **36px pill**
  of popover glass (`--pop-fill`/`--pop-filter`, rim none), text rows fade (`opacity 0, .18s var(--ease)`)
  and collapse (`max-height`, ~.32s), bar chips shrink to 24px, a caption (session title, 13px,
  letter-spacing -.006em) fades in. Reader: `min-height: 36px; padding: 6px 12px 6px 18px; gap: 0`.
  Bar `min-height: 24px; margin: 0 -2px 0 -8px`. While working, the folded caption title shimmers
  (`--sh-lo: --t2; --sh-mid: --t2`).

### 3d. Context meter on the top edge
See §1e (`left/right: 28px` in Reader; labels 11px `--t3` floating 12px above the top edge).

### 3e. Textarea / placeholder
```css
.sf-chat-reader .sf-col[omp.editor] .sf-editor {
  --sf-lh: 22px; min-height: 22px;
  font: 14px/22px var(--sans), 'Ioskeley Mono Term';   /* Geist, mono fallback for ⇧⏎ glyphs */
  letter-spacing: -0.006em; color: var(--t1);           /* #ededed */
  padding: 0; border-radius: 0; background: none; box-shadow: none;
  transition: box-shadow 0s, background .15s var(--ease), min-height var(--rd-glide);
}
.sf-chat-reader .sf-col[omp.editor] .sf-ed-ph { color: var(--t3); }  /* #8a8a92 (base sheet: --t4) */
.sf-editor.code /* shell-mode draft */ { font: 13px/22px var(--mono); letter-spacing: 0; }
[omp.composer.line] { flex: none; align-items: flex-start; gap: 10px; flex-wrap: wrap; row-gap: 10px; }
[omp.composer.line] > .sf-editor { flex: 1 1 0; min-width: 60%; }
```
Placeholder content (`app/tern-acpchat/src/app/render.rs`): when the session has a title →
the title **in curly quotes, italic**: `ui::span("“{title}”").style("em")` → `“Resume conversation”`
rendered `font-style: italic`, colour `--t3`. Without a title → "Ask {agent}, / for commands, @ for files"
style hint (i18n `app_render.ask_commands_files`), upright.
Ghost completion text: `.sf-ed-ghost { color: var(--t4) }`.

### 3f. Bottom bar `.sf-row[omp.composer.bar]`
```css
/* reader */
.sf-row[omp.composer.bar] { align-items: center; min-height: 32px; gap: 6px; margin: 2px -2px 0 -8px; position: relative; }
```
Order: model chip · mode text ("Full access") · gear chip · extras (flex 1, right-aligned facts:
"ChatGPT Plus", 5h/7d) · usage ($) · send | stop (`margin-left: auto`).
Responsive: items drop whole when short of room (priority: facts 5 first, account 3).

**Model chip** `.sf-row[omp.composer.model]` (reader pill):
```css
display: inline-flex; align-items: center; flex: 0 1 auto;
height: 28px; gap: 6px; padding: 0 9px 0 10px;
border-radius: 999px; background: none;
box-shadow: inset 0 0 0 1px var(--l2);              /* hairline rgba(255,255,255,.10) */
font: 500 13px/1 var(--sans); letter-spacing: -0.003em; color: var(--t1); white-space: pre;
transition: background-color .15s var(--ease), box-shadow .15s var(--ease), color .15s var(--ease),
            transform .2s var(--ease), height .32s var(--ease), opacity .16s var(--ease), scale .3s var(--out);
:hover  { background: var(--fill-2); box-shadow: inset 0 0 0 1px var(--l3); color: var(--t1); transition-duration: 0s (colors) }
:active { background: var(--fill-3); scale: .97; scale transition .1s var(--out) }
```
Children: lead = effort ring `.sf-effort[omp.composer.model.effort]` **13×13** (own click target:
steps the level; hover `box-shadow: 0 0 0 3px var(--l2)`) or, with no effort, icon `model`
13×13 `--t3`; name `.sf-text` (ellipsis, `text-box: trim-both cap alphabetic` — web: just centre);
chevron icon `chev` **12×12** `--t3`.
Effort ring (kinds/effort.rs, `.sf-effort` 14px → 13px here): SVG ring, `stroke-width: 2`,
track `stroke: var(--l3)` (hover `--l4`), arc `stroke-linecap: round`, gradient `.lo` stop
`var(--omp-thinkingMax, var(--bad))` → `.hi` `var(--warn)`, fills rung by rung
(`transition: stroke-dasharray .45s var(--out)`); unknown → track `stroke-dasharray: 1.6 1.7`;
at max a "blaze" stroke 2.2 fades in .35s and a crown rises (`scale(.7,.2)→1`, .5s `--out`).
(Your "circle/spinner icon" before "6.2 Sol" is this ring.)

**Mode** (`.sf-row[omp.composer.mode]` in the bar — text only, e.g. "Full access"):
```css
.sf-row[omp.composer.bar] > [omp.composer.mode] { align-self: stretch; font: 12px/1 var(--sans); color: var(--t3); }
  :hover { color: var(--t1); }
```
(No pill in source. If your reference shows a pill, reuse the model-chip pill at height 28px.)
**Config/gear** (`key=config`, same role, icon `gear` only, title "Session settings"): same rule;
icon `.sf-icon` 16px box / `.ico` 14px (`[omp.composer.mode] .sf-icon .ico` → 13×13), `--t3` → hover `--t1`.

**Facts / account** `.sf-status[omp.composer.extras] > .sf-seg[omp.composer.fact]`
("ChatGPT Plus" with `user` icon, title = email · org · plan):
```css
.sf-status[omp.composer.extras] { flex: 1 1 0; height: 28px /*reader*/; padding: 0; background: none;
  box-shadow: none; font: 12px/1 var(--sans); color: var(--t4); }          /* reader: #55555c */
  .sf-st-row { justify-content: flex-end; }   .sf-st-l, .sf-st-r { gap: 1px; }
.sf-seg { height: 22px; gap: 4px; padding: 0 5px; border-radius: 6px; color: var(--t4) /*reader*/; }
.sf-seg-t { font: 12px/1 var(--sans); font-variant-numeric: tabular-nums; color: inherit; }
.sf-seg-ic { width: 12px; height: 12px; color: var(--t4); }   /* user / gauge icon 12px */
.sf-seg.sf-act:hover  { background: var(--fill-2); color: var(--t1); transition-duration: 0s; }
.sf-seg.sf-act:active { background: var(--fill-3); }
```
Not signed in → span style `warning` (`--warn-ink` #f5a524). Limit facts "5h 42%" muted, ≥80% warning, rejected error.
**Usage** `[omp.composer.usage]` ("$0.42"): reader `padding: 0 6px 0 4px; font: 12px/1 var(--sans); tabular-nums`, colour `--t3`.

### 3g. Send / Stop (one slot, swapped)
**Send** (`.kbd[omp.composer.send]` showing ⏎, reader):
```css
[omp.composer.send] { margin-left: auto; }
[omp.composer.send] .kbd { width: 32px; min-width: 32px; height: 32px; border-radius: 50%;
  font-size: 13px; color: var(--t1); background: var(--fill-3); box-shadow: none;    /* rgba(255,255,255,.10) disc */
  transition: height .32s var(--ease), background-color .15s var(--ease), color .15s var(--ease), scale .3s var(--out); }
[omp.composer.send]:hover .kbd { color: rgb(from var(--bg-2) r g b/1) /* #09090b */; background: var(--t1) /* #ededed */;
  transition: height .32s var(--ease), background-color 0s, color 0s, scale .3s var(--out); }
[omp.composer.send]:active .kbd { scale: .95; transition: …, scale .1s var(--out); }
```
**Stop** (`[omp.composer.stop]`, while a turn runs; label only in tooltip "Stop (Esc)"):
```css
[omp.composer.stop] { position: relative; flex: none; width: 32px; height: 32px; margin-left: auto; padding: 0;
  overflow: hidden; border-radius: 50%; font-size: 0; color: transparent;
  background: var(--t1);                          /* #ededed "white" disc */
  box-shadow: none;
  transition: height .32s var(--ease), background-color .15s var(--ease), color .15s var(--ease), scale .3s var(--out); }
[omp.composer.stop]::before { content: ''; position: absolute; left: 11px; top: 11px; width: 10px; height: 10px;
  border-radius: 2px; background: rgb(from var(--bg-2) r g b/1); }   /* #09090b square */
[omp.composer.stop]:hover  { background: var(--t2); }                 /* #a1a1a1 */
[omp.composer.stop]:active { scale: .95; }
```
**Swap** between Send/Stop (`--sf-exit: 250ms` keeps the old one as a ghost):
```css
.bar > :is(send,stop,skip).sf-ghost { position: absolute; top: 50%; right: 0; margin: 0; translate: 0 -50%;
  pointer-events: none; animation: omp-swap-out 90ms var(--ease) both; }
.bar:has(> .sf-ghost) > :is(send,stop,skip):not(.sf-ghost) { animation: omp-swap-in 160ms spring(160ms, .15) 90ms backwards; }
@keyframes omp-swap-out { from { opacity: 1; scale: 1 } to { opacity: 0; scale: .8 } }
@keyframes omp-swap-in  { from { opacity: 0; scale: .8 } to { opacity: 1; scale: 1 } }
```
`spring(160ms,.15)` web ≈ `cubic-bezier(.3,1.3,.6,1)` 160ms.
Skip & send (ask pending + draft): 32px ring `inset 0 0 0 1px var(--warn-ring)`, 10px skip glyph `--warn` via clip-path.
Folded: send/stop shrink to 24px.

### 3h. Attachments `[omp.composer.chips]` (above the line, wraps, gap 8px)
Pill attachments (kit `attachment` variant pill) or image cards (`ui::card` head "#1", × remove,
thumb + "W×H" caption). "+" attach button (touch only): reader 28px ringed circle
`box-shadow: inset 0 0 0 1px var(--l2)`, hover `--fill-2` + `--l3`.

---

## 4. Background-jobs / agents chip `.sf-row[omp.hud]` (above composer, right)

```css
.sf-row[data-role='omp.hud'] { justify-content: flex-end; flex-wrap: wrap; gap: 6px; margin: 0 12px 6px; }
/* reader: same 720px column as the other dock rows (align-self:center; width calc(100% - 32px); max-width 720px) */
.sf-row[data-role='omp.hud.pill'] { flex: none; height: 24px; gap: 0; padding: 0 2px;
  border-radius: var(--ctl-r) /*6px*/; box-shadow: inset 0 0 0 1px var(--l2);   /* hairline box, no fill */
  font: 500 12px/1 var(--sans); font-variant-numeric: tabular-nums; color: var(--t2);
  animation: omp-rise .28s var(--out) both; }          /* from {opacity:0; translateY(6px)} */
.sf-row[data-role='omp.hud.seg'] { position: relative; height: 20px; gap: 5px; padding: 0 8px;
  border-radius: var(--ctl-r-sm) /*4px*/;
  transition: background-color .15s var(--ease), color .15s var(--ease); }
.sf-row[omp.hud.seg]:hover { background: var(--fill-2); color: var(--t1); }
.sf-row[omp.hud.seg] + .sf-row[omp.hud.seg]::before { content:''; position:absolute; top:5px; bottom:5px;
  left:-.5px; width:1px; background: var(--l2); }      /* divider between agents | jobs */
[omp.hud.seg] > .sf-icon { width: 13px; height: 13px; }
```
Segments: agents (`users` icon, `data-tone='accent'` → `--tc: var(--accent)` = **#5a8cff**; count hidden when 0) and processes (`terminal` icon 13px in **#5a8cff** + count "1" in `--t2` #a1a1a1, 12px/500 tabular).
Title/aria "Running · 1". Click → open the job (or page through when > 2).
NB: with jobs, Reader places it on the 720px column right edge, above the activity row.

---
## 7. Questions & approvals docked over the composer

Sources: `app/tern-acpchat/src/overlays/ask.rs` (form elicitation, Codex questions, Cursor
`ask_question`), `overlays/permission.rs` (tool approval), `overlay.rs` (`option_list`,
`actions_row`), CSS `omp-panels.css` (§ "agent questions", "dock dialog", ask option rows) +
reader overrides. Both overlays are `docked() == true`: **inline over the composer**, never a
dimmed modal. The composer folds to its 36px pill under it (`folded: true`) and the context
meter hides (`opacity: 0`).

### 7a. Dock dialog card `.sf-col[omp.dock.dialog]` (wraps the overlay col)
```css
.sf-col[data-role='omp.dock.dialog'] {
  position: relative; isolation: isolate; overflow: hidden;
  margin: 0 12px 8px; border-radius: 16px;
  background: var(--composer-face);  backdrop-filter: var(--composer-filter);   /* same material as composer */
  -stencil-rim: var(--rim); box-shadow: var(--pop-shadow); transform-origin: 50% 100%;
  animation: omp-dock-dialog-rise .32s var(--out) backwards;     /* + opacity fade from the layout transition */
}
/* reader: composer's width and corners */
.sf-chat-reader.sf-dock > .sf-col > .sf-col[omp.dock.dialog] { width: calc(100% - 24px); max-width: var(--rd-composer) /*736px*/;
  margin: 0 auto 8px; border-radius: 22px; }
@keyframes omp-dock-dialog-rise { from { transform: translateY(10px) scale(.97); } to { transform: none; } }
.sf-col.sf-leaving[omp.dock.dialog] { bottom: 100%; margin-bottom: 8px; animation: omp-dock-dialog-sink .2s var(--ease) forwards; }
@keyframes omp-dock-dialog-sink { to { transform: translateY(10px) scale(.97); } }   /* + fade out */
/* the inner sheet gives up its own chrome */
.sf-col[omp.dock.dialog].sf > .sf { margin:0; border-radius:0; background:none; backdrop-filter:none; box-shadow:none; }
```
Stack: dialog card → 8px gap → folded composer pill (36px). Web: enter with
`opacity 0→1` + the rise keyframe (.32s `--out`), exit .2s.

### 7b. Inner sheet `.sf-col:is([omp.overlay.permission],[omp.overlay.ask],[omp.overlay.login])`
```css
{ --aq-x: 18px;  /* reader: 20px */
  gap: 0; max-height: 60vh; padding: 0; overflow: hidden;
  font: 13px/1.4 var(--sans); letter-spacing: -0.003em; color: var(--t1); }
> .sf-text[omp.sheet.head] { padding: 14px var(--aq-x) 0; font: 550 14px/1.35 var(--sans); letter-spacing: -.012em; }  /* reader head 600 */
> .sf-col /* body, scrolls */ { flex: 0 1 auto; min-height: 0; gap: 12px; padding: 14px var(--aq-x) 16px;
  overflow-y: auto; overscroll-behavior-y: contain; scroll-padding: 12px 0; }
> .sf-col > .sf-md[omp.ask.question] { font: 550 14px/1.4 var(--sans); letter-spacing: -.012em; color: var(--t1); }
> .sf-row[omp.actions]:last-child /* footer */ { gap: 8px; padding: 9px 10px 9px 12px; flex-wrap: nowrap;
  box-shadow: inset 0 1px 0 var(--l1); }          /* full-bleed hairline rgba(255,255,255,.07) on top */
```
Approval: body = question (md) + detail (command `.sf-code` / `.sf-diff`, scrolls in its own box:
`max-height: min(12 lines + 8px, 40vh)`). Footer buttons = one per option, in agent order; the
default (allow) is **primary** (accent), the reject option mapped to Esc; others digits 1–9.

### 7c. Footer buttons `[omp.btn]` (actions_row: spacer then buttons, right-aligned)
```css
.sf-row[omp.actions] { gap: 6px /*reader 8px*/; padding-top: 4px; flex-wrap: wrap; }
:is(.sf-row,.sf-button)[omp.btn] { flex: none; gap: 6px; height: 28px; padding: 0 10px;
  border-radius: var(--ctl-r) /*6px*/; font: 500 13px/1 var(--sans); color: var(--t1);
  background: var(--fill-2); box-shadow: none; user-select: none;
  transition: background-color .15s var(--ease), color .15s var(--ease), filter .15s var(--ease), transform .3s var(--out); }
/* reader: */ height: 30px; padding: 0 12px;   [data-tone='accent'] padding: 0 14px;
:hover  { background: var(--fill-3); transition-duration: 0s (colors) }
:active { background: var(--fill-4); transform: scale(.97); transition: transform .1s var(--out); }
:focus-visible { outline: none; box-shadow: 0 0 0 1px var(--accent) !important; }
[data-tone='accent'] { color: #fff; background: var(--accent-fill) /*#2a5fe0*/; }
  :hover  → var(--accent-fill-hover) = color-mix(in oklab, #2a5fe0, white 12%) ≈ #4a76e5
  :active → var(--accent-fill-press) = color-mix(in oklab, #2a5fe0, white 20%) ≈ #5c84e8
[data-tone='error'] { color: var(--bad-ink); background: var(--bad-tint); } :hover → --bad-tint-strong
/* reader muted (unavailable): */ color: rgb(from var(--t2) r g b/45%); background: var(--fill-2);
```
**Keyboard hints**: each button has a `.sf-kbd` after its label, but in sheets it is
`display: none` — the key lives only in the tooltip (`title: "Allow  enter"`). Do not show
"↵ / esc" legends. (Kbd look where shown: `.sf-kbd .kbd { height: 18px; min-width: 18px; font: 11px var(--sans) }`;
in composer queue edit: 15px tall, 10px font.)
Ask footer: Decline/Skip (ctrl+d) · Cancel (esc) · **Submit** (enter, primary); hint "enter" or
"enter/tab next field" when several fields.

### 7d. Question form body (`[omp.ask.form]` → per field `[omp.ask.field]`)
```css
[omp.overlay.ask] > .sf-col[omp.ask.form] { gap: 8px; }
  > [omp.ask.field] { margin-top: 12px; }     /* each question */
[omp.ask.field] { gap: 6px; }                  /* ui gap "sm" */
[omp.ask.heading] /* field label */ { font: 550 14px/20px var(--sans); letter-spacing: -.006em; color: var(--t1); }
  required marker " *" span style dim → --t4
[omp.ask.note]  { muted span → --t3 }         /* description under the label, 13px */
[omp.ask.label] { font: 500 13px/18px var(--sans); color: var(--t1); }  /* the "Other" row label */
[omp.ask.error] { font: 13px/17px var(--sans); color: var(--bad-ink) /*#ff7b7f*/; }
.sf-list[omp.ask.options] { margin: 0 -12px; }  /* rows bleed into the inset so the mark aligns with the text */
[omp.ask.other] { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 8px; } > .sf-input { flex: 1 1 200px; }
```
Text inputs (`.sf-input[omp.ask.input]`, variant field) — wells:
`padding: 8px 12px; border-radius: 6px; background: var(--bg-1) /*#070709*/; box-shadow: inset 0 0 0 1px var(--l1); font: 14px/20px var(--sans)`.

### 7e. Option rows `.sf-list[omp.ask.options] > .sf-item[omp.ask.option|omp.ask.check]`
Radio rows (enums/booleans, single choice) or check rows (multi). Click picks; ↑↓ moves highlight;
Space/Enter pick; digits.
```css
.sf.sf-list[omp.ask.options] { --ask-row-y: 8px /*reader dialog: 6px*/; --ask-mark: 16px; --ask-line: 20px; }
  .sf-list-slot { gap: 2px; }
.sf-item { position: relative; flex-wrap: wrap; align-items: baseline; column-gap: 10px; row-gap: 1px;
  min-height: 36px /*reader dialog: 32px*/;
  padding: var(--ask-row-y) 12px var(--ask-row-y) 38px;     /* 38px left gutter for the mark */
  border-radius: 10px /*reader: 12px*/; }
.sf-item::before /* radio ring */ { content:''; position:absolute; left:12px;
  top: calc(var(--ask-row-y) + (20px - 16px)/2); width:16px; height:16px; border-radius:50%;
  box-shadow: inset 0 0 0 1.5px var(--l4); }               /* rgba(255,255,255,.24) ring, no transition */
.sf-item:hover { background-color: color-mix(in srgb, var(--fill-2) 60%, transparent); }  /* ≈ rgba(255,255,255,.036) */
.sf-item:hover::before { box-shadow: inset 0 0 0 1.5px var(--t3); }
.sf-item.sel, .sf-item.sel:hover /* keyboard highlight */ { background-color: var(--row-cur) /*rgba(255,255,255,.10)*/; box-shadow: none; }
.sf-item[omp.ask.check]::before { border-radius: 5px; }    /* checkbox = rounded square */
/* chosen (tone success/accent) */
.sf-item[data-tone]::before { background: radial-gradient(circle, #fff 0 2.5px, var(--accent-fill) 3px); box-shadow: none; } /* blue disc + white 5px dot */
.sf-item[omp.ask.check][data-tone]::before { background: var(--accent-fill); }  /* + white check icon */
.sf-item-ic { position:absolute; left:12px; top: …same; width:16px; height:16px; color: var(--t2); } .ico { 12×12 }
.sf-item[data-tone] .sf-item-ic { color: #fff; }
.sf-item-label { flex: 0 1 auto; font: 500 14px/20px var(--sans); letter-spacing: -.006em; color: var(--t1); white-space: normal; }
/* in the dock dialog form: label flex 1 1 0; font-weight 400 */
.sf-item-detail { order: 9; flex: 1 0 100%; font: 13px/18px var(--sans); color: var(--t3); white-space: normal; } /* 2nd line */
.sf-item-value /* "Recommended" badge */ { margin-left: auto; height: 20px; padding: 0 8px; border-radius: 999px;
  font: 500 12px/20px var(--sans);
  /* reader: */ color: var(--t2); background: none; box-shadow: inset 0 0 0 1px var(--l2); }
.sf-item[omp.ask.other*] .sf-item-label { color: var(--t2); }   /* "Other…" quieter */
```
Highlight ≠ choice: highlight is the neutral plate; choice is the filled blue radio. "(Recommended) "
prefix on an option label is stripped and shown as the pill.
Multi-question tabs (`.sf-tabs[omp.ask.questions]`): tab `height: 26px` (reader 28px), `padding: 0 10px`
(reader 11px), radius 4px, `font: 500 13px/1 var(--sans)`, `--t3`; `.on` → `--t1` on `--fill-3`;
answered tab shows a check in `--ok-ink`; overflow scrolls with a 56px right mask fade.

---
## 8. Model / effort picker (model switcher)

Source: `app/tern-acpchat/src/overlays/picker.rs` (switcher → `size: md`, `anchor: composer`,
`search: list`, `density: snug`, plus a `level` prop for the thought level, label icon `brain`,
keys ←/→), kit `app/tern-surface/src/kinds/picker.rs`, CSS `omp-pickers.css` + reader overrides.
DOM: `.sf-picker.sz-md.at-composer.snug > [div.pk-dim, div.pk-sheet(role=dialog) > .pk-head,
.pk-list > .pk-scroll > .pk-rows(listbox) > [.pk-selbar, .pk-row…], .pk-level, footer]`.

### 8a. Backdrop + sheet (a drop-up from the composer)
```css
.pk-dim { position: absolute; inset: 0; background: var(--modal-dim) /* rgba(0,0,0,.55) */;
  backdrop-filter: var(--modal-dim-filter) /* blur(3px) */; }    /* modal: the pane dims */
.pk-sheet { position: relative; isolation: isolate; display: flex; flex-direction: column; overflow: hidden;
  border-radius: var(--r-panel) /*16px*/;
  background: var(--modal-fill); backdrop-filter: var(--modal-filter);  /* glass() */
  box-shadow: var(--modal-shadow); }
.sf-picker.sz-md.at-composer .pk-sheet {
  position: absolute; left: 0; translate: var(--pk-left, 8px) 0;       /* left edge = composer's left */
  bottom: var(--pk-edge, 8px);                                         /* bottom edge just above composer top */
  width: var(--pk-w, min(820px, calc(100% - 16px)));                   /* ≈ 2/3 of composer width (~490px) */
  height: min(380px, var(--pk-room, 380px), var(--pk-fit, 380px));     /* fits rows, max 380px */
  margin: 0; transform-origin: 0 100%; }
/* drops below the composer if no room above (.drop): top: var(--pk-edge); transform-origin: 0 0 */
@keyframes pk-rise { from { opacity: 0; transform: scale(.97) translateY(3px); backdrop-filter: glass(regular 0%); } }
/* arrival: pk-rise .22s var(--out) (popover arrival); leave: leaveOut 120–140ms var(--ease) (opacity 0, blur 2px) */
```
Snug density: the sheet's contents are CSS-`zoom`ed by **0.92** (rows 30px, group headers 26px).
Web glass: `background: rgba(35,35,38,.78); backdrop-filter: blur(28px) saturate(180%)`.

### 8b. Head (the search is the head)
```css
.pk-head { flex: none; display: flex; align-items: center; gap: 10px; height: 52px; padding: 0 14px 0 18px;
  box-shadow: inset 0 -1px 0 var(--l1); }
/* reader */ .pk-head { gap: 12px; padding: 0 16px 0 20px; }   /* snug: height 46px */
.pk-ic { 18×18; color: var(--t3); } .pk-ic .ico { 16×16; }
.pk-search { flex: 1; min-width: 120px; height: 24px; font-size: 15px; letter-spacing: -.006em /*reader*/; }
.sf-picker.no-title .pk-search { margin-left: 0; padding-left: 0; box-shadow: none; }  /* switcher has no title */
.pk-search .q { color: var(--t1); }   .pk-search .ph { color: var(--t3); }   /* placeholder "Search models" */
.pk-search .caret { width: 1.5px; height: 18px; border-radius: 1px; background: var(--t1) /*reader*/; }
.pk-search .q.sel { border-radius: 3px; background: var(--accent-tint-strong); }
```
No field box, no focus ring.

### 8c. List rows
```css
.pk-scroll { overflow-y: auto; scrollbar-width: thin; padding: 2px 0 8px; }
.pk-rows { position: relative; margin: 0 10px /*reader; base 8px*/; }
.pk-selbar /* the one selection plate, positioned under the selected row */ {
  position: absolute; left: 0; right: 0; top: 0; border-radius: 8px; background: var(--row-cur) /*rgba(255,255,255,.10)*/; }
.sf-chat-reader .pk-selbar::before { display: none; }   /* no accent edge in Reader */
.pk-row { position: relative; display: flex; align-items: center; gap: 10px; padding: 0 10px 0 12px;
  border-radius: 8px; white-space: nowrap; height: 30px /*snug, set inline*/; }
.pk-row:not(.grp):hover { background: var(--fill-2) /*reader; base: color-mix(fill-2 60%)*/; }
.pk-row.sel, .pk-row.sel:hover { background: none; }   /* plate comes from .pk-selbar */
.pk-row.off .pk-txt, .pk-row.off .pk-lead, .pk-row.off .pk-facts { opacity: .5; }
.pk-lead { 18×18; color: var(--t3); } .pk-lead .ico { 15×15; }  .pk-row.sel .pk-lead { color: var(--t1); }
.pk-label { font-size: 14px /*reader*/; color: var(--t1); overflow: hidden; text-overflow: ellipsis; margin-right: 2px; }
.pk-detail { font-size: 13px; color: var(--t3); }   /* inline after label, drops out under 40px */
.sf-picker .pk-fact { font-size: 12px; color: var(--t3); } .pk-fact.f-dim, .f-time { color: var(--t4); } .pk-row.sel .pk-fact { color: var(--t2); }
.pk-cur /* current model's check, trailing slot */ { width: 14px; height: 14px; color: var(--ok-ink) /*reader #3ecf8e*/; } .ico 14px
/* group header */
.pk-row.grp { align-items: flex-end; padding-bottom: 7px; border-radius: 0; height: 26px /*snug*/; }
.pk-gl { font: 500 13px/1 var(--sans) /*reader*/; color: var(--t3); }  .pk-gc { font: 11px/1 var(--sans); tabular; color: var(--t4); }
.pk-sticky { height: 32px; padding: 0 18px 7px 20px; backdrop-filter: blur(24px); box-shadow: 0 1px 0 var(--l1); }
/* row set changes: pk-arrive .1s var(--ease) (opacity 0→1), no stagger; under a query rows just show */
```
Selection moves instantly with arrow keys (no slide easing on the plate).

### 8d. Effort control (`.pk-level`, one row at the sheet's foot)
Label (icon `brain` 16px `--t3`) then a pill slider track whose fill runs to the chosen step,
with a dark value chip in the middle (effort ring + level name in mono lowercase). ←/→ step it;
drag (`cursor: ew-resize`).
```css
.sf-picker .pk-level { flex: none; display: flex; align-items: center; gap: 14px; height: 44px /*snug 38px*/;
  padding: 0 14px 0 20px; box-shadow: inset 0 1px 0 var(--l1); user-select: none; }
.pk-level.dis { opacity: .5; }
.pk-lv-l { font: 12.5px var(--sans); color: var(--t2); } .pk-lv-l.ic { color: var(--t3); } .ico 16px
.pk-lv-track { position: relative; flex: 1; height: 26px /*snug 24px*/; border-radius: 999px;
  background: var(--fill-2); box-shadow: inset 0 0 0 1px var(--l1); cursor: ew-resize; }
.pk-lv-fill, .pk-lv-glow { position: absolute; top: 0; bottom: 0; left: 0; min-width: 26px /*snug 24px*/;
  border-radius: 999px; transition: width .26s var(--out); }
.pk-lv-fill { overflow: hidden; box-shadow: inset 0 1px 0 rgb(255 255 255/18%);
  background: flux(0, var(--t4), var(--t3)); }                 /* heat 0: grey */
  [data-heat='1'] → flux(.2, var(--data-0), var(--data-4))      /* sky → violet-ish */
  [data-heat='2'] → flux(.4, var(--accent-fill), var(--accent)) /* #2a5fe0 → #5a8cff */
  [data-heat='3'] → flux(.6, var(--live-fill), var(--live))     /* #6d37b5 → #a86af4 */
  [data-heat='4'] → flux(.8, var(--data-7), var(--data-3))
  [data-heat='5'] → flux(1, var(--bad), var(--warn))            /* #ff6166 → #f5a524 fire */
.pk-lv-glow { opacity: 0; }
  [heat=3] { opacity:1; box-shadow: 0 0 10px rgb(146 104 247/45%); animation: pk-lv-breathe 2.4s var(--ease) infinite alternate; }
  [heat=4] { box-shadow: 0 0 14px 1px rgb(232 65 143/55%); animation: pk-lv-breathe 1.4s … }
  [heat=5] { box-shadow: 0 0 18px 2px rgb(255 160 60/65%), 0 0 6px rgb(240 68 26/80%); animation: pk-lv-flicker .32s steps(2) infinite alternate; }
@keyframes pk-lv-breathe { from { opacity: .45 } to { opacity: 1 } }
@keyframes pk-lv-flicker { from { opacity: .7 } to { opacity: 1 } }
.pk-lv-tick /* one dot per step */ { position: absolute; left: calc(var(--pk-lv-step) - var(--pk-lv-r, 13px)); bottom: 4px;
  width: 3px; height: 3px; margin-left: -1.5px; border-radius: 50%; background: var(--t4); }
  .lit { background: #fff; opacity: .55; }  .mid { display: none; }
.pk-lv-chip { position: absolute; left: 50%; top: 50%; transform: translate(-50%,-50%);
  display: inline-flex; align-items: center; gap: 6px; height: 18px; padding: 0 9px 0 5px; border-radius: 999px;
  background: rgb(0 0 0/42%); box-shadow: inset 0 0 0 1px rgb(255 255 255/18%); pointer-events: none; }
  .sf-effort { 12×12 } .sf-eff .track { stroke: rgb(255 255 255/28%) } .sf-eff .arc { stroke: #fff }
.pk-lv-name { font: 500 11.5px/1 var(--mono); text-transform: lowercase; color: #fff; }  /* "high"; morphs 280ms (StencilKit text morph) */
.pk-lv-note { font: 11.5px/1 var(--sans); color: #fff; opacity: .6; }   /* e.g. provider/id */
```
`flux(energy, a, b)` is a StencilKit animated shader (drifting energy, filaments from 3, sparks at 5,
clock `pk-lv-clock 60s linear infinite`). **Web fallback**: `background: linear-gradient(90deg, a, b)`
with `background-size: 200% 100%` and `animation: flow calc(6s - energy*4s) linear infinite`
(background-position 0→200%).
Heat mapping: steps spread over 0–5 by index (e.g. minimal/low/medium/high/xhigh ≈ 1/2/3/4/5).

### 8e. Mode / session-settings pickers
Same picker (`size: lg` with a title when not the switcher): `.sz-lg` sheet top-centred
`width: calc(100% - 48px); max-width: 1120px; height: calc(100% - 56px); max-height: 760px; margin-top: 28px`;
reader title `.pk-title .t { font: 600 15px; letter-spacing: -.014em }`. A `sz-md` non-anchored
sheet: `max-width: 680px; height: min(540px, 100% - 96px, fit); margin-top: 72px`.

---

## 9. Implementation checklist (plain HTML/CSS)

1. Root vars from §0 on `:root { color-scheme: dark; }`; fonts Geist + Ioskeley Mono / ui-monospace.
2. Pane = scroller (full height) + absolutely positioned dock at bottom (`padding-top: 24px`, flex column,
   items centred on 720/736px columns). Transcript `padding-bottom` = dock height so the last message
   clears the composer at the end; mask per §2 only while scrolled up.
3. Working row (§1b) with shimmer label (§1c) — `color: transparent` + gradient text-clip, 2s linear.
4. Job rows (§1d) under it; HUD chip (§4) right-aligned above; queue (§1f).
5. Composer (§3): 22px radius, `rgba(35,35,38,.88)` + `blur(30px) saturate(180%)`, pop shadow,
   padding `14px 12px 10px 18px`, gap 8px; context hairline on top edge (§1e) with comet while running.
6. Bar: pill model chip (28px, inset 1px `--l2`), plain mode text 12px `--t3`, gear, facts 12px `--t4`,
   32px send disc / white stop disc with 10px #09090b square; swap animation.
7. `.tv-back` disc 28px at `right: 20px; bottom: dockH + 12px` (§5); overlay rail 14px wide (§6).
8. Ask/approval cards replace the composer's body: dialog card over a folded 36px composer pill (§7).
9. Model switcher: modal dim + glass drop-up anchored to the composer's top-left (§8).
