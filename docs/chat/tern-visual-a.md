# Tern native agent chat (ACP / Codex) — Visual Spec, PART A

Source: github.com/stencil-hq/tern (MIT), sparse checkout. Views: `app/tern-acpchat/src/view/*.rs`
(they emit generic surface nodes with `data-role="omp.*"`); look: `app/tern-surface/styles/*.css`
(`surface.css`, `omp-transcript.css`, `omp-chat-reader.css`, `omp-tools.css`, `message.css`) on top of
the kit tokens `lib/theme-geist/styles/theme.css` + Tern theme channels `app/tern/styles/themes.css`.

**Skin:** three chat styles exist — **Reader (default, `.sf-chat-reader`)**, Spine (`.sf-chat-spine`),
Console (`.sf-chat-console`). This spec describes **Reader**; Spine is mentioned only where noted.

**DOM model you should reproduce** (renderer output of `tern_sdk::ui` nodes):
- `ui::card()` → `<div class="sf-card" data-role="…">`, `ui::col()` → `.sf-col`, `ui::row()` → `.sf-row`
  (`gap("sm"|"md")`, `align(...)` → flex gap/align), `ui::text()` → `.sf-text` with spans.
- `Span::style("muted"|"dim"|"error"|"strong"|"code"|"path"|…)` → `<span class="sf-t-muted">` etc.
  (`app/tern-surface/src/tokens.rs`). Colours: `.sf-t-X { color: var(--sf-c-X) }`; `strong` = weight 600.
- Regions: transcript column is `.sf-region.sf-main.sf-sans.sf-chat-reader` (sans region).
- **Zoom:** every sheet is authored for a 13px UI font; Tern zooms each region by `uiFont/13`
  (CSS `zoom`). At default size: px values are literal.

---

## 1. Global tokens

### 1.1 Default dark theme
Tern's default dark look is the omp theme **`titanium`** (`app/tern/src/themes.rs`: `DEFAULT_DARK = "titanium"`;
JSON in `app/tern/themes/omp.json`). Tern derives the kit tokens from it (contrast-correction + an L* ladder).
Values below: **exact** where the token is a straight copy, **≈** where derived (computed with OKLCH/L* math
following themes.rs; error ±2/255 per channel). If you'd rather use the kit's neutral dark (no theme), the
right column is `lib/theme-geist/styles/theme.css` `light-dark(…, DARK)`.

Source palette (`titanium.vars`):
```
brushedTitanium #151820   darkTitanium #0f1216   electricBlue #00b4ff   deepBlue #003046
linkBlue #349dd0          titaniumGold #dcbe73   brightAluminum #e8ecf4 dimAluminum #9ca3b0
warningAmber #ffb347      readoutGreen #00ff88   alertRed #ff5963       subtleGray #2a3038
```

| Token | Meaning | Titanium (Tern default dark) | Kit neutral dark |
|---|---|---|---|
| `--bg-1` | sunken field (L* −2.5) | ≈ `#10131a` | `#070709` |
| `--bg-2` | page/window (L* −2.0) | ≈ `#11141b` | `#09090b` |
| `--bg-3` (= `--tv-bg`) | **pane the chat sits on** | **`#151820`** exact | `#0f0f12` |
| `--bg-4` | card (L* +3.5) | ≈ `#1c1f28` | `#17171a` |
| `--bg-5` | raised card (+6.5) | ≈ `#22262e` | `#1d1d20` |
| `--bg-6` | popover face (+9.5) | ≈ `#282c34` | `#232326` |
| `--t1` | primary ink | `#e8ecf4` (passes 7:1, unchanged) | `#ededed` |
| `--t2` | secondary ink | ≈ `#adb1b9` (mix 25% toward bg) | `#a1a1a1` |
| `--t3` | meta ink (from `muted`) | ≈ `#9ca3b0` (chroma ≤0.03 kept) | `#8a8a92` |
| `--t4` | faint (from `dim`) | ≈ `#8d94a3` | `#55555c` |
| `--accent` | accent mark | `#00b4ff` | `#5a8cff` |
| `--accent-ink` | accent text | `#00b4ff` | `#9dbcff` |
| `--accent-fill` | under white ink | ≈ `#007bc3` | `#2a5fe0` |
| `--ok` | success mark | ≈ `#25e17b` (neon `#00ff88` calmed to oklch(0.8 0.2 152)) | `#3ecf8e` |
| `--bad` | error mark | `#ff5963` | `#ff6166` |
| `--bad-ink` | error text | ≈ `#ff6b72` (oklch L raised to 0.74) | `#ff7b7f` |
| `--warn` | warning | `#ffb347` | `#f5a524` |
| `--live` | live/running purple | `#a86af4` (kit; titanium sets none) | `#a86af4` |
| `--ok-fill` / `--bad-fill` / `--warn-fill` | under white ink | ≈ `#008a27` / `#dc3647` / `#ac6600` | `#137348` / `#b52c35` / `#9c5c00` |

Ink-derived alphas (Tern themed: `rgb(from var(--t1) r g b / N%)`, i.e. on `#e8ecf4`):
```
--fill-1: rgb(232 236 244 / 3%)   --fill-2: / 6%   --fill-3: / 10%   --fill-4: / 15%
--l1:     rgb(232 236 244 / 6%)   --l2:     / 9%   --l3:     / 14%   --l4:     / 22%
--row-cur: var(--fill-3)   (or theme selection face)
--accent-tint: rgb(0 180 255 / 12%)  --accent-tint-strong: / 20%  --accent-border: / 22%  --accent-ring: / 55%
--ok-tint:  rgb(ok / 12%)   --bad-tint: rgb(255 89 99 / 12%)   --live-tint: rgb(168 106 244 / 12%)
--sf-shade: var(--fill-1)   (row hover)
```
(Kit neutral: fills `rgb(255 255 255/3|6|10|15%)`, lines `rgba(255,255,255,.07|.10|.15|.24)`.)

**omp text tokens** (`--omp-<token>`, set on root from the theme, contrast-corrected to ≥4.5:1 on the pane;
all titanium values already pass, so they are the raw hexes):
```
--omp-accent #00b4ff      --omp-muted #9ca3b0       --omp-dim #8d94a3       --omp-error #ff5963
--omp-success #00ff88     --omp-warning #ffb347     --omp-thinkingText #9ca3b0  --omp-toolOutput #9ca3b0
--omp-mdCode #00ff88 (inline code text!)  --omp-mdCodeBlock #9ca3b0  --omp-mdLink #00b4ff  --omp-mdHeading #00b4ff
--omp-mdListBullet #00b4ff  --omp-mdQuote #9ca3b0
--omp-syntaxComment #8d94a3  --omp-syntaxKeyword #00b4ff  --omp-syntaxFunction #00ff88
--omp-syntaxVariable #e8ecf4 --omp-syntaxString #dcbe73   --omp-syntaxNumber #ffb347
--omp-syntaxType #00b4ff     --omp-syntaxOperator #00b4ff --omp-syntaxPunctuation #9ca3b0
--omp-statusLinePath #e8ecf4 --omp-mdLinkUrl #349dd0  --omp-toolDiffAdded #00ff88  --omp-toolDiffRemoved #ff5963
--omp-bashMode #00ff88
```
`--omp-toolTitle` and `--omp-text` are empty in titanium → fall back (`--t2` / `--t1`). Fills
(`userMessageBg`, `toolSuccessBg` …) are **not** exported as tokens.

Span-token colours (`surface.css`, `@layer defaults :root`):
```css
--sf-c-muted: var(--omp-muted, var(--t3));          /* #9ca3b0 */
--sf-c-dim: var(--omp-dim, var(--t4));              /* #8d94a3 */
--sf-c-accent: var(--omp-accent, var(--accent-ink));/* #00b4ff */
--sf-c-success: var(--omp-success, var(--ok));      /* #00ff88 */
--sf-c-warning: var(--omp-warning, var(--warn));    /* #ffb347 */
--sf-c-error: var(--omp-error, var(--bad));         /* #ff5963 */
--sf-c-info: var(--omp-syntaxType, var(--sf-info)); /* #00b4ff */
--sf-c-link: var(--omp-mdLink, …);                  /* #00b4ff */
--sf-c-num: var(--omp-syntaxNumber, var(--tk-number)); /* #ffb347 */
--sf-c-path: var(--omp-statusLinePath, var(--omp-mdLinkUrl, var(--t1))); /* #e8ecf4 */
--sf-c-key: var(--t2);
--sf-c-code: var(--omp-mdCode, currentColor);       /* #00ff88 */
--sf-card-bg: var(--bg-4);  --sf-shade: var(--fill-1);
--sf-block-gap: 16px;  --sf-inner-gap: 8px;
```

### 1.2 Radii, sizes
```
--r-chip 6px  --r-ctl 8px  --r-card 12px  --r-panel 16px  --row-r 6px  --win-r 16px
--ctl-h-sm 24px  --ctl-h 28px  --ctl-h-lg 32px  --ctl-r-sm 4px  --ctl-r 6px
```
StencilKit: `corner-shape: continuous` on `*` (Apple squircle corners). Standard CSS: omit (or
`corner-shape: superellipse(1.3)` where supported).

### 1.3 Fonts
```css
--sans: 'Geist', -apple-system, 'SF Pro Text', system-ui, sans-serif;
--mono: 'Ioskeley Mono Term', ui-monospace, 'SF Mono', SFMono-Regular, Menlo, monospace;
```
`lib/theme-geist/styles/fonts.css` faces: `Geist` = `GeistVariable.ttf` (100–900) + `GeistItalicVariable.ttf`;
`Ioskeley Mono Term` = `IoskeleyMonoTerm-Regular.ttf` (400) + `IoskeleyMonoTerm-Medium.ttf` (500–600);
all `font-display: swap`.

Type scale (`theme.css`; "no half-px sizes"):
```
chrome 13px/16px (--fs-chrome/--lh-chrome)   meta 12px/16px   copy 14px/20px   caps 11px
body { font: 400 13px/16px var(--sans); letter-spacing: -0.003em; -webkit-font-smoothing: antialiased; }
.mono { font-family: var(--mono); letter-spacing: 0; }
```
Surface regions: mono region `font-size: var(--sf-fs, 12px); line-height: var(--sf-lh, 17px)`;
sans region (`.sf-region.sf-sans`, the chat): `font: 400 13px/18px var(--sans); letter-spacing: -0.003em`.
Code inside a sans region (`.sf-shell`, `.sf-code`, `.sf-diff`, `.sf-ansi`, md fences…) switches back to
`var(--mono)` at `--sf-fs` (terminal size, **12px default**) / `--sf-grid-lh` (≈17px).
Inline code in prose: `font-family: var(--mono); font-size: 13px; letter-spacing: 0`.
Numbers in `.sf-t-mono/.sf-t-num`: `font-variant-numeric: tabular-nums`.

Icons: `.ico { width:16px; height:16px; stroke: currentColor; fill: none; stroke-width: 1.45;
stroke-linecap: round; stroke-linejoin: round }` (Lucide-style line icons).

Misc: `::selection { background: rgb(from var(--accent) r g b/22%) }`; `:focus-visible { box-shadow: 0 0 0 1px
var(--accent), 0 0 0 4px rgb(from var(--accent) r g b/18%) }`; scrollbars `scrollbar-width: thin;
scrollbar-color: var(--l3) transparent`. Chrome text `user-select:none`; `.sf-main` is `user-select:text`.

### 1.4 Motion tokens
`theme.css`:
```css
--ease: cubic-bezier(0.2, 0.7, 0.2, 1);     /* general ease-out */
--out:  cubic-bezier(0.16, 1, 0.3, 1);      /* expo-out, arrivals */
--spring: spring(500ms, 0);                 /* StencilKit-only */
--spring-snap: spring(500ms, 0.15);         /* StencilKit-only */
--leave-pop: 120ms;  --leave-modal: 140ms;  --leave-sheet: 180ms;   /* exit fade durations */
```
`spring(duration, bounce)` is a StencilKit timing function (retargetable). Closest web equivalent:
`500ms cubic-bezier(0.22, 1, 0.36, 1)` for bounce 0; for 0.15 bounce
`500ms linear(0, 0.25 8%, 0.68 20%, 0.97 33%, 1.06 45%, 1.03 60%, 1 100%)`.

`lib/theme-geist/styles/motion.css`:
```css
@keyframes glassIn  { from { background-color: transparent; backdrop-filter: none; box-shadow: none; } }
@keyframes faceIn   { from { opacity: 0.4; } }   /* card children: 0.1s var(--out) backwards */
@keyframes fadeIn   { from { opacity: 0; } }
:root .closing { animation: leaveOut var(--leave, var(--leave-pop)) var(--ease) both; }
@keyframes leaveOut { to { opacity: 0; filter: blur(2px); backdrop-filter: none; } }
```
`@media (prefers-contrast: more)` forces `--t1:#fff --t2:#ddd --t3:#bbb --t4:#aaa`, lines `rgba(255,255,255,.3/.4/.55)`.
Note `glass()` (`--pop-filter`) is a StencilKit material; web: `backdrop-filter: blur(24px) saturate(160%)`
over `rgb(from var(--bg-6) r g b / 70%)`.

---

## 2. Welcome header (`omp.welcome`)

View: `app/tern-acpchat/src/view/welcome.rs`. CSS: `omp-transcript.css` ≈ lines 3154–3360.
It is the first block of the transcript (`Entry::Welcome`), **a splash, not a card**.

### 2.1 DOM
```html
<div class="sf-card" data-role="omp.welcome">
  <div class="sf-card-body">                                   <!-- column, centered -->
    <div class="sf-row" data-role="omp.welcome.lockup">         <!-- gap md, align center -->
      <img/svg data-role="omp.welcome.logo" width=52 height=52 alt="Codex">   <!-- .sf-img-svg inside -->
      <div class="sf-col" data-role="omp.welcome.mark">
        <span data-role="omp.welcome.wordmark" class="sf-t-strong">Codex</span>   <!-- wrap none -->
        <span data-role="omp.welcome.version"  class="sf-t-dim">0.x.y</span>     <!-- only if non-empty -->
      </div>
    </div>
    <div class="sf-row" data-role="omp.welcome.tip">           <!-- gap sm, align start -->
      <i class="ico" data-role="omp.welcome.tip-icon">lightbulb</i>
      <span data-role="omp.welcome.tip-text">…i18n "welcome.tip"…</span>
    </div>
  </div>
</div>
```
Logo: the agent's registry icon (`AgentIcon::Named` → a Tern icon SVG, else cached SVG file), uploaded as
`image/svg+xml` blob, node sized `.w(52).h(52)`.

### 2.2 CSS (verbatim, trimmed)
```css
.sf-card[data-role='omp.welcome'] { overflow: visible; border-radius: 0; background: none; box-shadow: none; }
.sf-card[data-role='omp.welcome'] > .sf-card-body {
  align-items: center; gap: 0; padding: 28px 16px 12px;          /* flex column */
}
[data-role='omp.welcome.lockup'] {
  flex-wrap: wrap; justify-content: center; align-items: center;
  gap: 0 14px; height: 52px; overflow: hidden;   /* narrow pane: mark wraps & is clipped → logo alone */
}
[data-role='omp.welcome.logo'] { margin: 0; animation: omp-welcome-rise 0.7s var(--out) both; }
[data-role='omp.welcome.logo'] .sf-img-svg { width: 52px !important; height: 45px !important; }
[data-role='omp.welcome.mark'] {
  align-items: flex-start; gap: 3px;                             /* column, left-aligned text */
  animation: omp-welcome-slide 0.6s var(--out) 0.25s both;
}
[data-role='omp.welcome.wordmark'] { font: 600 40px/0.9 var(--sans); letter-spacing: -0.045em; color: var(--t1); }
[data-role='omp.welcome.version']  { font: 12px/1.2 var(--sans); color: var(--t4); }
[data-role='omp.welcome.tip'] {
  justify-content: center; width: 100%; max-width: 560px; margin-top: 12px;
  font: 13px/1.45 var(--sans); color: var(--t3);
  animation: omp-welcome-tip 9s var(--ease) both;               /* fades in, holds, fades OUT (line keeps its space) */
}
[data-role='omp.welcome.tip-icon'] { flex: none; width: 14px; height: 14px; margin-top: 2px; color: var(--warn); }
[data-role='omp.welcome.tip-text'] { flex: 0 1 auto; text-align: center; }
```
Resolved (titanium): wordmark `#e8ecf4` Geist 600 40px, line-height 36px, tracking −1.8px; version ≈`#8d94a3`
Geist 400 12px/14.4px; tip ≈`#9ca3b0` 13px/18.85px, bulb `#ffb347`.
So the visual is: **[52px logo] 14px gap [ "Codex" big bold / "v0.x" small dim under it ]**, the lockup
centred horizontally, 28px top padding, tip 12px below (transient).

### 2.3 Keyframes
```css
@keyframes omp-welcome-rise  { from { opacity: 0; transform: translateY(6px) scale(0.94); } to { opacity: 1; transform: none; } }
@keyframes omp-welcome-slide { from { opacity: 0; transform: translateX(-8px); }            to { opacity: 1; transform: none; } }
@keyframes omp-welcome-tip {
  0%, 12% { opacity: 0; transform: translateY(4px); }
  18%, 82% { opacity: 1; transform: none; }
  100% { opacity: 0; transform: none; }
}
```
Timeline: logo rises 0–700ms (expo-out); wordmark/version slide from −8px 250–850ms; tip visible ≈1.6s–7.4s
of a 9s ease, then fades to 0 (keep `both` so it stays invisible but occupies its line).

The omp-specific logo animations (`.trace` stroke draw 1.5s, `.mark` fill 1.3s, gradient stops `.s0/.s1/.s2`
sweeping `--data-4 → --data-7 → --data-3 → --t1` over 2.4s) only apply to omp's own SVG (classes
`trace`, `mark`, `s0..s2`); a Codex logo SVG has none of these, so it just rises. The Reader "intro burst"
(`omp-chat-reader.css` ~970–1060, `omp-intro()` StencilKit paint function, `.sf-slot.open::before`) is
scoped to `[data-app='omp']` / no data-app — ACP chats carry their own `data-app`, so **ignore it**.
Standard-CSS note: if you want the Codex logo to follow ink, inline the SVG with `fill: currentColor;
color: var(--t1)`.

---

## 3. Transcript column

View: `app/tern-acpchat/src/view/transcript.rs`. Region element:
`<div class="sf-region sf-main sf-sans sf-chat-reader" data-surface="acp" data-app="codex">`.
Reader's sans region: `.sf-region:is(.sf-chat-reader, .sf-chat-spine) { font-family: var(--sans) }`,
`.sf-region.sf-sans { font: 400 13px/18px var(--sans); letter-spacing: -0.003em }`,
text colour `var(--omp-text, var(--tv-fg, var(--t1)))` → `#e8ecf4`. Pane background `--bg-3` `#151820`.

### 3.1 Measure, centering, rhythm (`omp-chat-reader.css` 1–60)
```css
.sf-chat-reader { --rd-ring: var(--l2); --rd-line: var(--l1);            /* dark values */
                  --rd-measure: 880px; --rd-composer: calc(var(--rd-measure) - 144px); }  /* 736px */
.sf-chat-reader.sf-width-wide { --rd-measure: 1000px; }
.sf-chat-reader.sf-width-full { --rd-measure: 100%; }
.sf-chat-reader.sf-main {
  --rd-gap: 20px;
  display: flex; flex-direction: column;       /* from .sf-main */
  align-items: center; gap: var(--rd-gap);     /* 20px between blocks */
  padding: 24px 16px 20px;
  user-select: text; isolation: isolate;
  --sf-turn-gap: 4px;                          /* extra margin-top before every user message */
  --sf-work-gap: var(--rd-gap);
}
.sf-chat-reader.sf-main > * { align-self: center; width: 100%; max-width: var(--rd-measure); }
```
So: one 880px column centred, 16px side gutters, blocks 20px apart, a user message gets
`margin-top: 4px` more (24px from the previous answer).

Block order of a turn (`turn()`): optional `omp.turn.source` row → reply `.sf-col[data-role=omp.assistant]`
(its parts: thinking sections, markdown, images) → each tool call as its **own block** between replies →
closing reply holding `Interrupted` / error card / warning / usage footer / status line.

### 3.2 Arrival animation (every new user/assistant/error block)
```css
.sf-main > :is([data-role='omp.user'], [data-role='omp.assistant'], [data-role='omp.error']) {
  animation: omp-arrive 0.28s var(--out) backwards;
}
@keyframes omp-arrive { from { opacity: 0; filter: blur(3px); } to { opacity: 1; filter: blur(0px); } }
/* work-fold blocks (tool steps) */
.sf-chat-reader.sf-main > .sf-work { animation: sf-work-arrive 0.22s var(--out) backwards; }
@keyframes sf-work-arrive { from { opacity: 0; filter: blur(2px); } to { opacity: 1; filter: blur(0px); } }
```
"Text never slides in" — no translate. `prefers-reduced-motion` kills shimmer/spinners.

### 3.3 User message bubble (`omp.user`)
DOM (from `user_node`):
```html
<div class="sf-card" data-role="omp.user" data-tone="user">
  <div class="sf-card-body">
    <div class="sf-row" data-role="omp.user.tools">  copy-icon · pencil-icon · "·" · <span class="sf-t-dim" data-role="omp.user.time">09:45 PM</span></div>
    <div class="sf-md"><div class="md"><p>prompt text</p></div></div>
    [images row data-role=omp.user.images, gap xs] [attachments row gap sm]
  </div>
</div>
```
CSS (Reader):
```css
.sf-card[data-role='omp.user'] {
  display: flex; flex-direction: column; align-items: flex-end;   /* right-aligned */
  background: none; box-shadow: none; border-radius: 0;
}
.sf-card[data-role='omp.user'] > .sf-card-body {
  position: relative; max-width: 540px;
  padding: 10px 16px;
  border-radius: 18px 18px 6px 18px;     /* "tail" corner bottom-right */
  background: var(--fill-3);              /* rgb(232 236 244 / 10%) ≈ #2a2d35 over #151820 */
  /* base .sf-card-body: display:flex; flex-direction:column; gap: 8px */
}
.sf-card[data-role='omp.user'] .sf-md { gap: 8px; }
.sf-card[data-role='omp.user'] .sf-md .md {
  font: 14px/1.5 var(--sans);            /* 14px / 21px */
  letter-spacing: -0.003em;
  font-variant-ligatures: common-ligatures contextual;
}
.sf-card[data-role='omp.user'] .sf-md .md p { margin: 0 0 8px; }
.sf-card[data-role='omp.user'] .sf-md .md > *:last-child { margin-bottom: 0; }
```
No border/ring, colour = ink `#e8ecf4`. Note it is **not** a full pill (radius 18/18/6/18).
Not `message.css`: that sheet is the generic chat-message kind (`.sf-message`, accent-tint bubble,
`sf-msg-arrive 0.28s var(--out)`); the ACP transcript uses the `omp.user` card above.

Hover footer (copy / edit / time), hung under the bubble's bottom-left, never moves layout:
```css
[data-role='omp.user.tools'] {
  position: absolute; top: 100%; left: 0; z-index: 1; flex: none;
  padding-top: 5px; font: 12px/1.3 var(--sans); font-variant-numeric: tabular-nums;
  color: var(--t4); opacity: 0;
  transition: opacity 0.1s var(--ease) 0.5s;            /* out: after 0.5s linger */
}
[data-role='omp.user.tools'] > * { pointer-events: none; }
.sf-card[data-role='omp.user']:hover [data-role='omp.user.tools'] {
  opacity: 1; transition: opacity 0.18s var(--out) 0.4s; /* in: after 0.4s rest */
}
```
Icons 14–16px line icons, `gap: xs` (≈4px).

### 3.4 Assistant prose (`omp.assistant` > `.sf-md .md`)
```css
[data-role='omp.assistant'] { --sf-reply-gap: 10px; gap: 10px; padding: 0; position: relative; }  /* flex column */
[data-role^='omp.assistant'] > .sf-md {
  gap: 10px; font: 14px/20px var(--sans); letter-spacing: -0.006em;
  font-variant-ligatures: common-ligatures contextual;
}
.md p { margin: 0 0 10px; }      /* last child margin 0 */
.md strong { font-weight: 600; }
.md a { color: var(--accent-ink); text-decoration-color: transparent; transition: text-decoration-color .15s var(--ease); }
.md a:hover { text-decoration-color: var(--accent-ring); transition-duration: 0s; }
```
Colour: `#e8ecf4` (ink). Headings (Sized, default): `margin: 14px 0 10px; font-weight: 600; line-height: 1.35;
letter-spacing: -0.016em;` h1 20px, h2 17px, h3 15px, h4 14px; colour `--t1` (Plain markdown colours).
Lists: `ul` bullets are custom: `li { position: relative; padding-left: 16px; margin: 0 0 4px }`,
`li::marker { color: transparent }`, `li::before { content:''; position:absolute; left:4px; top:8px; width:4px;
height:4px; border-radius:50%; background: var(--t3) }`; nested bullets hollow (`box-shadow: inset 0 0 0 1px var(--t3)`),
nested `li` colour `--t2`; `ol` `padding-left: 22px`. Blockquote `padding-left: 14px`.

**Inline code chip** (`` `.usmap` ``):
```css
[data-role^='omp.assistant'] > .sf-md .md :not(pre) > code {
  font: 13px/1 var(--tv-font, var(--mono));   /* Ioskeley Mono Term 13px */
  padding: 1px 5px; border-radius: 5px;
  background: var(--fill-3);                  /* rgb(232 236 244 / 10%) */
  box-shadow: none;
}
```
Colour: Reader's default "Markdown colors: Plain" sets
`.sf-region:is(.sf-chat-reader,…):not(.sf-md-theme) { --omp-mdHeading: var(--t1); --omp-mdListBullet: var(--t3); --omp-mdCode: var(--t1); }`
→ inline code ink `#e8ecf4` (with Theme colours it would be titanium `mdCode #00ff88`).

Fenced code (`.md .code`): `margin: 4px 0 12px; border-radius: 12px; background: var(--bg-4);
box-shadow: inset 0 0 0 1px var(--l2)`; header `.code-head` 32px, `padding: 0 5px 0 13px`, `font: 12px/1 var(--sans)`,
`color: var(--t3)`, bottom border `--l1`, Copy button right (22px high, 0 8px); `pre { padding: 12px 14px;
font: 13px/1.65 var(--mono) }`.

### 3.5 Thinking disclosure (`omp.thinking`) — "Thought for 12s ›"
DOM: `.sf-section[data-role=omp.thinking].collapsible.collapsed > .sf-section-head(.sf-head span.sf-t-muted "Thought for 12s", .sf-chev) + .sf-section-body(.sf-md)`.
Live: `omp.thinking.live`, head = starburst spinner + "Thinking" (muted) + elapsed timer, body streaming, expanded.
```css
.sf-section { display: flex; flex-direction: column; min-width: 0; }
.sf-section-head { display: flex; align-items: center; gap: 6px; min-height: var(--sf-lh); color: var(--t2); }
.sf-section.collapsible > .sf-section-head { border-radius: 6px; margin: 0 -4px; padding: 0 4px; }
/* Reader */
.sf-section[data-role^='omp.thinking'] > .sf-section-head {
  gap: 4px; min-height: 24px; font: italic 13px/1.3 var(--sans); letter-spacing: -0.003em; color: var(--t3);
  transition: background-color .15s var(--ease), color .15s var(--ease);
}
.sf-section[data-role^='omp.thinking'].collapsible > .sf-section-head:hover { color: var(--t1); transition-duration: 0s; }
/* (base hover also paints background: var(--fill-2)) */
.sf-chev { width: 16px; height: 16px; display: grid; place-items: center; color: var(--t4);
           transition: transform 0.2s var(--out); }          /* icon inside 12×12 chevron-down */
.sf-section.collapsed > .sf-section-head .sf-chev { transform: rotate(-90deg); }   /* › */
.sf-section[data-role^='omp.thinking'] > .sf-section-body {
  margin: 4px 0 2px; padding: 0 0 0 22px; box-shadow: none;
  font: italic 13px/20px var(--sans); color: var(--omp-thinkingText, var(--t3));  /* #9ca3b0 */
}
.sf-section.collapsed > .sf-section-body { display: none; }
```

### 3.6 Work fold head — "Worked for 7m 54s ›" (`tern-surface/src/fold.rs`)
Consecutive tool calls + thought-only replies of a turn fold under one head (Tern "Fold tool calls").
While the agent works the label reads "Working" with a shimmer. DOM:
```html
<div class="sf-deco sf-work-head [open]" role="group">
  <span class="sf-work-label" role="button" tabindex="0">Worked for 7m 54s</span>
  <span class="sf-work-counter" role="button">  <span class="sf-work-stat add">+120</span><span class="sf-work-stat del">−40</span></span>
  <span class="sf-work-spot sf-hidden">…</span>
  <span class="sf-chev"><svg class="ico">chevron</svg></span>
</div>
<div class="sf-deco sf-work-more" title="Show the work">    <!-- the collapsed group summary row -->
  <span class="sf-work-more-ic">[icon]</span> ×≤4 (distinct tool icons) <span class="sf-work-more-count">+8</span>
</div>
<div class="sf-deco sf-work-line" data-state="done|running|error">…one per step (see §4.1)…</div>
```
CSS (base `omp-transcript.css` + Reader overrides merged):
```css
.sf-work-head {
  display: flex; align-items: center; gap: 4px; min-height: 24px;
  border-radius: 7px; cursor: pointer; user-select: none;
  font: 500 13px/1.3 var(--sans); letter-spacing: -0.003em; color: var(--t2);   /* Reader */
  transition: color 0.15s var(--ease);
  align-self: center; width: 100%; max-width: var(--rd-measure);
}
.sf-work-head:hover { color: var(--t1); transition-duration: 0s; }
.sf-work-head .sf-work-label {
  align-self: stretch; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  text-box: trim-both cap alphabetic; align-content: center;
}
.sf-work-head .sf-chev { width: 14px; height: 14px; color: var(--t3);
  transform: rotate(-90deg); transition: transform 0.26s var(--out); }        /* › closed */
.sf-work-head .sf-chev .ico { width: 12px; height: 12px; }
.sf-work-head.open .sf-chev { transform: none; }                               /* ⌄ open */
.sf-work-counter { display: flex; align-items: center; gap: 4px; min-height: 22px; padding: 0 4px; border-radius: 5px; }
.sf-work-counter:hover { background: var(--fill-2); }
.sf-work-stat { font-variant-numeric: tabular-nums; }
.sf-work-stat.add { color: var(--omp-toolDiffAdded, var(--ok-ink)); }   /* #00ff88 */
.sf-work-stat.del { color: var(--omp-toolDiffRemoved, var(--bad-ink)); }/* #ff5963 */
/* Commentary leads straight into its work: the head pulls up by the gap */
.sf-main > [data-role^='omp.assistant'] > .sf-md + .sf-work-head,
.sf-main > .sf-col[data-role^='omp.assistant']:not(:has(> [data-role='omp.turn.usage'])) + .sf-work-head
  { margin-top: calc(0px - var(--sf-work-gap)); }    /* −20px → flush under the prose */
```
Shimmer ("Working…", running step text), `.sf-fx-shimmer`:
```css
.sf-fx-shimmer {
  --sh-w: 5em;
  background-image: linear-gradient(90deg,
     var(--t3) calc(50% - 2.5em), color-mix(in srgb, var(--t2) 29%, var(--t3)) calc(50% - 1.875em),
     var(--t2) calc(50% - 1.25em), color-mix(in srgb, var(--t1) 71%, var(--t2)) calc(50% - 0.625em),
     var(--t1) 50%,
     color-mix(in srgb, var(--t1) 71%, var(--t2)) calc(50% + 0.625em), var(--t2) calc(50% + 1.25em),
     color-mix(in srgb, var(--t2) 29%, var(--t3)) calc(50% + 1.875em), var(--t3) calc(50% + 2.5em));
  background-size: calc(200% + 10em) 100%;
  -webkit-background-clip: text; background-clip: text;  color: transparent;  /* add for web */
  animation: sf-sh 2s linear infinite;
}
@keyframes sf-sh { from { background-position: 100% 0; } to { background-position: 0% 0; } }
```
StencilKit-only: `text-box: trim-both cap alphabetic` (now standard CSS `text-box`, Chrome 133+/Safari 18.2;
fallback: `line-height: 1; display:flex; align-items:center`).

Group summary row (`.sf-work-more`, "[icons] +8"):
```css
.sf-main .sf-work-more {
  display: flex; align-items: center; gap: 4px; min-height: 26px;
  margin-top: calc(0px - var(--sf-work-gap));   /* stacks flush under the head */
  border-radius: 7px; cursor: pointer; user-select: none;
  font: 13px/1.3 var(--sans); letter-spacing: -0.003em; color: var(--t3);   /* Reader */
  transition: color 0.15s var(--ease);
}
.sf-work-more:hover { color: var(--t1); transition-duration: 0s; }
.sf-work-more .sf-work-more-ic { display: grid; place-items: center; width: 14px; height: 14px; }
.sf-work-more .sf-work-more-ic .ico { width: 14px; height: 14px; }
.sf-work-more .sf-work-more-count { margin-left: 2px; font-variant-numeric: tabular-nums; text-box: trim-both cap alphabetic; }
```
Up to 4 distinct tool icons (first-seen order), then "+N" (the number of held steps). "+1" stubs are suppressed.

Fold close animation (engine sets `--sf-room` = measured height, `--sf-give` = margin to return):
```css
.sf-closing { animation: sf-fold-close 260ms var(--out) forwards; }
@keyframes sf-fold-close {
  from { height: var(--sf-room); min-height: 0; clip-path: inset(-40px -40px 0px -40px); }
  to   { height: 0; min-height: 0; margin-bottom: var(--sf-give); clip-path: inset(-40px -40px 0px -40px); opacity: 0; }
}
```
Opening: unfolded lines/steps arrive with `sf-work-arrive 0.22s var(--out)` (opacity+blur 2px), no height tween.
Web: set `--sf-room` via JS (`el.offsetHeight`) before adding `.sf-closing`, remove node on `animationend`.

### 3.7 "Interrupted", errors, status, usage footer
```css
[data-role='omp.assistant.abort'] { font-family: var(--sans); font-size: 13px; letter-spacing: -0.003em; }  /* Reader (base 12px) */
.sf-t-error { color: var(--sf-c-error); }   /* --omp-error #ff5963 */
```
`Interrupted` = `<span class="sf-t-error">Interrupted</span>` as a wrapped text, the last part of the closing reply
(10px below previous part). Status line `omp.turn.status`: `.sf-t-muted` (#9ca3b0) word-wrapped.
Turn usage footer `omp.turn.usage` (`⧉ · 12.4s …`): same hover-footer rules as §3.3 (abs. under the reply,
`12px/1.3 Geist`, `--t4`, 0.4s delayed fade-in `0.18s var(--out)`, 0.5s linger, `0.1s` fade-out).
Error card `omp.error`: frame with `.sf-t-error.sf-t-strong` title "Request failed", code + message (see Part B).

---

## 4. Tool rows

Views: `app/tern-acpchat/src/view/tools/{mod,shell,generic}.rs` build one `ui::tool(name)` node per call
(`data-role="omp.tool.<name>"`, `status` = `pending|running|done|error|cancelled`, `frame` = `card|inline`,
`title`, `target`/`targetKind`, `meta`, `took` when settled else `age`, `preview`, children = body).
Renderer: `app/tern-surface/src/kinds/tool.rs`; look: `omp-tools.css` + Reader overrides
(`omp-chat-reader.css` 443–660). Icons by name (`tern-surface/src/icons.rs`): `bash`/`shell` → `Icon::Terminal`
(square-terminal line glyph), MCP/unknown → plug.

Two presentations exist, both in the Reader transcript:
- **(a) Work-fold lines** (default with Tern's "Fold tool calls"): each call collapses to a `.sf-work-line`
  under the "Worked for …" head (§3.6). This is the compact "icon · Bash · command · 1.2s" row.
- **(b) The tool block itself** (`.sf-tool`), shown when a step is opened from its line (then its own head is
  hidden — `.sf-work-open > .sf-tool-head { display:none }` — the line acts as head) or when folding is off.

Per-tool data: **bash** (`shell.rs`) title `Bash` (or `PowerShell`), target = the call's `description` (text
kind; Codex usually sends none), `command` prop = the command line (prefixed `cd <dir> &&` outside the cwd),
`preview: children`, body = one run box (§4.3). **generic** (`generic.rs`): title = MCP `server/tool` or the
tool name, target = args summary (`key="value"` text), body = content (md / ansi / json), `preview: {lines: 4}`.
Failure: `tone=error`; inline tools put `— first line of error` (muted) in meta.

### 4.1 Work-fold line (`.sf-work-line > .sf-work-row`)
```html
<div class="sf-deco sf-work-line [bare] [open] [inert]" data-state="done|running|error" role="button" tabindex="0">
  <div class="sf-work-row">
    <span class="sf-work-ic" [data-access="write|execute"]><svg class="ico">terminal</svg></span>
    <span class="sf-work-text [sf-fx-shimmer when running]">Bash</span>  <!-- intent, else title -->
    <span class="sf-work-stat add">+12</span><span class="sf-work-stat del">−3</span>   <!-- edits only -->
    <span class="sf-work-cmd">cargo build --release 2>&1 | tail -n 40</span>
    <span class="sf-work-time">1.2s</span>
    <span class="sf-work-spot sf-hidden"></span>
    <span class="sf-chev"><svg class="ico">chevron-down</svg></span>
  </div>
</div>
```
```css
.sf-main .sf-work-line {
  display: flex; flex-direction: column; min-width: 0;
  margin-top: calc(0px - var(--sf-work-gap));      /* −20px: lines stack flush, no gap */
  border-radius: 7px; cursor: pointer; user-select: none;
  font: 13px/1.3 var(--sans); letter-spacing: -0.003em; color: var(--t3);    /* Reader */
  transition: color 0.15s var(--ease);
}
.sf-work-line:not(.inert):hover { color: var(--t1); transition-duration: 0s; }   /* no bg plate */
.sf-work-line.inert { cursor: default; }
.sf-work-line > .sf-work-row { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 26px; }
.sf-work-row > .sf-work-ic { position: relative; display: grid; place-items: center; flex: none;
  width: 14px; height: 14px; color: var(--t3); }
.sf-work-row > .sf-work-ic .ico { width: 14px; height: 14px; }                   /* stroke 1.45 */
.sf-work-line[data-state='error'] > .sf-work-row > .sf-work-ic { color: var(--sf-c-error); }   /* #ff5963 */
.sf-work-row > .sf-work-ic[data-access]::after {   /* bash that wrote files (amber) / ran a program (accent) */
  content: ''; position: absolute; right: -3px; bottom: -2px; width: 6px; height: 6px; border-radius: 50%;
  box-shadow: 0 0 0 1.5px var(--tv-bg, var(--bg-3)); background: var(--omp-warning, var(--warn));
}
.sf-work-row > .sf-work-ic[data-access='execute']::after { background: var(--sf-c-accent); }
.sf-work-row > .sf-work-text {
  flex: 0 1 auto; align-self: stretch; align-content: center; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-box: trim-both cap alphabetic;
}
.sf-work-row > .sf-work-cmd, .sf-work-row > .sf-work-time {
  font: 11.5px/17px var(--tv-font, var(--mono)); white-space: nowrap;
}
.sf-work-row > .sf-work-cmd { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--t4); }
.sf-work-row > .sf-work-time { flex: none; margin-left: auto; font-variant-numeric: tabular-nums; color: var(--t4); }
/* command + time + chevron wait for the pointer; a line with no intent ("bare") always shows its command */
.sf-work-row > :is(.sf-work-cmd, .sf-work-time, .sf-chev) { opacity: 0; transition: opacity 0.15s var(--ease); }
.sf-work-line:is(:hover, :focus-visible, .open) > .sf-work-row > :is(.sf-work-cmd, .sf-work-time, .sf-chev),
.sf-work-line.bare > .sf-work-row > .sf-work-cmd { opacity: 1; transition-duration: 0s; }
.sf-work-row > .sf-chev { display: none; width: 14px; height: 14px; color: var(--t4); transform: rotate(-90deg);
  transition: transform 0.26s var(--out), opacity 0.15s var(--ease); }
.sf-work-line.open > .sf-work-row > .sf-chev { display: grid; transform: none; }  /* only an open line shows ⌄ */
.sf-work-line:focus-visible { box-shadow: 0 0 0 1px var(--accent); }
```
Resolved: icon/text `#9ca3b0` → hover `#e8ecf4`; cmd/time ≈`#8d94a3` mono 11.5px. Duration text is
`clock::format(ms, Short)` → `1.2s`, `48s`, `7m 54s`. Rendered as one line (26px tall), the label in Geist
**400** (the line is not bold; the bold `Bash` is the tool head below).
Running step: `.sf-work-text.sf-fx-shimmer` (§3.6 shimmer, 2s linear loop).

### 4.2 Tool head (`.sf-tool-head`) — "[⌨] **Bash**  description …… 1.2s ⌄"
```html
<div class="sf-tool card|inline [collapsible] [collapsed] [clamped] [clamp-children] st-done" data-role="omp.tool.bash">
  <div class="sf-tool-head" role="button" tabindex="0">
    <span class="sf-tool-ic"><svg class="ico">terminal</svg></span>
    <span class="sf-tool-line">
      <span class="sf-tool-title">Bash</span>
      <span class="sf-tool-target text|command|path|pattern|query">Run unit tests</span>
      <span class="sf-tool-sp"></span><span class="sf-tool-meta">+3 −1</span><span class="sf-tool-note">timed out</span>
    </span>
    <span class="sf-tool-time [fast]">1.2s</span> <span class="sf-tool-st"></span>
    <button class="sf-tool-copy"><svg class="ico">copy</svg></button>
    <span class="sf-chev">…</span>
  </div>
  <div class="sf-tool-body">…</div>
  <button class="sf-tool-more">…</button>
</div>
```
Base (`omp-tools.css`) → Reader override:
```css
.sf-tool { position: relative; display: flex; flex-direction: column; min-width: 0; flex: none; }
.sf-tool.card { border-radius: 12px; box-shadow: inset 0 0 0 1px var(--l2); }      /* Reader: */
.sf-chat-reader .sf-tool.card, .sf-chat-reader .sf-tool.card:is(.st-running,.st-pending,.st-error,.st-ask)
  { border-radius: 0; background: none; box-shadow: none; }                         /* NO frame, NO tint */
.sf-tool > .sf-tool-head {                                                           /* Reader */
  display: flex; align-items: center; gap: 8px; min-width: 0;
  min-height: 24px; margin: 0 -6px; padding: 0 6px; border-radius: 7px;
}
.sf-tool.collapsible > .sf-tool-head { transition: background-color 0.15s var(--ease); }
.sf-tool.collapsible > .sf-tool-head:hover { background: var(--sf-shade); transition-duration: 0s; } /* fill-1 ≈ #1b1e26 */
.sf-tool.collapsible > .sf-tool-head:active:not(:has(button:active)) { background: var(--fill-3); }
.sf-tool-head:focus-visible { outline: none; box-shadow: 0 0 0 1px var(--accent); }
.sf-tool-ic { flex: none; display: grid; place-items: center; width: 14px; height: 14px; color: var(--t3);  /* Reader 14 (base 16, --omp-toolTitle/--t2) */
  transition: color 0.18s var(--ease); }
.sf-tool.st-running .sf-tool-ic { color: var(--live-ink); }          /* ≈ #c386ff */
.sf-tool.st-error   .sf-tool-ic { color: var(--bad-ink); }           /* ≈ #ff6b72  (red when failed) */
.sf-tool.st-cancelled .sf-tool-ic { color: var(--t3); }
.sf-tool.st-running > .sf-tool-head > .sf-tool-ic .ico { animation: sf-pulse 1.6s var(--ease) infinite; }
@keyframes sf-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.45; } }
.sf-tool-line { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 8px; overflow: hidden; white-space: nowrap; }
.sf-tool-title { flex: none; font: 500 13px/1.3 var(--sans); letter-spacing: -0.003em; color: var(--t1); }  /* Reader (base 550 13px/1) */
.sf-tool-line:has(> .sf-tool-title + .sf-tool-sp) { align-self: stretch; align-items: center; }
.sf-tool-line:has(> .sf-tool-title + .sf-tool-sp) > .sf-tool-title { text-box: trim-both cap alphabetic; }
.sf-tool-target { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis;
  font-family: var(--sans); font-size: 13px; color: var(--t2); }    /* ≈ #adb1b9 */
.sf-tool-target:is(.query,.text) { font: 13px/1.3 var(--sans); }
.sf-tool-sp { flex: 1 1 0; min-width: 0; }                /* pushes meta/time right */
.sf-tool-line > .sf-tool-sp { order: 1 } .sf-tool-line > .sf-tool-meta { order: 2 } .sf-tool-line > .sf-tool-note { order: 3 }
:is(.sf-tool-meta, .sf-tool-time) { font: 12px/1 var(--sans); font-variant-numeric: tabular-nums; color: var(--t4); }
.sf-tool.st-running .sf-tool-time { color: var(--t2); }   /* live timer brighter */
.sf-tool:not(.st-running):not(.st-pending) .sf-tool-time.fast { opacity: 0; transition: opacity .15s var(--ease); }
.sf-tool-head:hover .sf-tool-time.fast { opacity: 1; }    /* sub-threshold times only on hover */
.sf-tool-meta .add { color: var(--omp-toolDiffAdded, var(--ok-ink)); } .sf-tool-meta .del { color: var(--omp-toolDiffRemoved, var(--bad-ink)); }
.sf-tool-note { flex: none; font: 12px/1 var(--sans); color: var(--t3); }
.sf-tool-head > .sf-chev { opacity: 0; transition: opacity .15s var(--ease), transform .2s var(--out); }
.sf-tool.collapsible > .sf-tool-head:hover > .sf-chev { opacity: 1; }
.sf-tool.collapsed > .sf-tool-head > .sf-chev { transform: rotate(-90deg); }
.sf-tool-copy { width: 22px; height: 22px; border-radius: 6px; color: var(--t3); opacity: 0; display: grid; place-items: center;
  transition: opacity .15s var(--ease), background-color .15s var(--ease), color .15s var(--ease), transform .3s var(--out); }
.sf-tool-head:hover > .sf-tool-copy { opacity: 1; }
.sf-tool-copy:hover { color: var(--t1); background: var(--fill-2); }
.sf-tool-copy:active { background: var(--fill-3); transform: scale(0.97); transition: transform .1s var(--out); }
.sf-tool-copy .ico { width: 13px; height: 13px; }
/* bash (preview: children → .clamp-children) hides head time/status by default; Reader shows the time again: */
.sf-tool.clamp-children > .sf-tool-head :is(.sf-tool-time, .sf-tool-st, .sf-tool-exit, .sf-tool-note) { display: none; }
:is(.sf-chat-reader, .sf-chat-spine) .sf-tool.clamp-children > .sf-tool-head .sf-tool-time { display: inline; }
```
Command targets (`targetKind: command`, e.g. when a tool shows its command in the head) are tokenised:
```css
.sf-tool-target.command .cmd  { color: var(--omp-syntaxFunction, var(--t1)); font-weight: 600; } /* #00ff88 */
.sf-tool-target.command .flag { color: var(--omp-syntaxKeyword, var(--t2)); }                    /* #00b4ff */
.sf-tool-target.command .str  { color: var(--omp-syntaxString, var(--sf-c-success)); }           /* #dcbe73 */
.sf-tool-target.command .var  { color: var(--omp-syntaxVariable, var(--sf-c-info)); }            /* #e8ecf4 */
.sf-tool-target.command .op   { color: var(--omp-syntaxOperator, var(--t3)); }                   /* #00b4ff */
.sf-tool-target.path .dir { color: var(--t3) } .path .name { color: var(--t1); font-weight: 550 } .path .ln { color: var(--t3) }
```

### 4.3 Expanded shell card — the run box (`.sf-col[data-role='omp.run']`)
Body structure (`shell.rs bash()`):
```html
<div class="sf-tool-body">                       <!-- Reader: margin: 6px 0 0; padding: 0; gap: 8px -->
  <div class="sf-col" data-role="omp.run" [data-tone="error|warning"]>
    <div class="sf-code|sf-shell" data-role="omp.tool.bash.command">…command, lang bash, wrap, preview 6 lines… <button class="sf-code-more">Expand ⌄</button></div>
    <div class="sf-ansi" data-role="omp.tool.bash.output"> <button class="sf-ansi-more tail">…</button> <div class="sf-term-clip">…mono output…</div></div>
    <div class="sf-row" data-role="omp.run.foot">
      <span data-role="omp.run.state" data-tone="pending|success|error|warning|muted">Running|Done|Exit code 1|Timed out|Cancelled</span>
      <span data-role="omp.run.time">1.2s</span>
      <span data-role="omp.run.facts">job b7x · …</span>
    </div>
  </div>
</div>
```
**Box (base):**
```css
.sf-tool .sf-col[data-role='omp.run'] {
  gap: 0; min-width: 0; overflow: hidden;
  border-radius: var(--run-r, 10px); background: var(--bg-4);              /* ≈ #1c1f28 */
  box-shadow: inset 0 0 0 1px var(--run-ring, var(--l2));
}
.sf-tool [data-role='omp.run'] > * { padding: var(--run-py, 8px) var(--run-px, 12px); }
.sf-tool [data-role='omp.run'] > * + * { box-shadow: inset 0 1px 0 var(--run-line, var(--l1)); }  /* separators */
.sf-tool [data-role='omp.run'] > .sf-ansi { color: var(--omp-toolOutput, var(--t2)); }           /* #9ca3b0 */
.sf-tool .sf-col[data-role='omp.run'][data-tone='error'] { box-shadow: inset 0 0 0 1px rgb(from var(--omp-error, var(--bad)) r g b/45%); }
/* Reader tokens */
.sf-chat-reader .sf-tool [data-role='omp.run'] { --run-r: 12px; --run-px: 14px; --run-py: 10px; --run-ring: var(--l2); --run-line: var(--l1); }
.sf-chat-reader .sf-tool { --line-axis: 7px; --line-text: 22px; }
```
**Reader/Spine "tools on the line" override** — this is where the coloured left bar comes from. The box opens
on the left onto a vertical line at x = 7px (the icon axis); a 2px stretch on that line carries the state:
```css
:is(.sf-chat-reader, .sf-chat-spine) .sf-tool {
  --line-rest: rgb(from var(--t3) r g b/45%);                      /* ≈ #525761 on the pane */
}
.sf-tool.clamp-children > .sf-tool-body {                          /* bash body */
  position: relative; margin-left: 0; padding-left: 0; box-shadow: none;
}
.sf-tool.clamp-children > .sf-tool-body::before {                  /* resting 1px line down the whole body */
  content: ''; position: absolute; left: 6.5px; top: 0; bottom: 0; width: 1px; background: var(--line-rest);
}
.sf-tool .sf-col[data-role='omp.run'] {
  --run-lead: 20px;
  --run-end: calc(var(--run-py) + 8px);                            /* 18px: stretch ends mid last line */
  position: relative; z-index: 0;
  margin-left: calc(var(--line-axis) - var(--run-lead));           /* −13px */
  border-radius: 0 12px 12px 0;                                    /* square on the line side */
  background: linear-gradient(90deg, transparent var(--run-lead), var(--bg-4) var(--run-lead));
  box-shadow: none;                                                /* no ring in Reader */
}
.sf-tool .sf-col[data-role='omp.run']::before {                    /* resting line through the box */
  content: ''; position: absolute; left: 19.5px; top: 0; bottom: 0; width: 1px; background: var(--line-rest);
}
.sf-tool .sf-col[data-role='omp.run'] > * { margin-left: 20px; padding-left: 15px; }   /* (22 − 7) */
.sf-tool .sf-col[data-role='omp.run'] > [data-role='omp.run.foot'] { min-height: 0; padding-top: 0; padding-bottom: 0; box-shadow: none; }
[data-role='omp.run.facts'] { padding: 2px 0 10px; } [data-role='omp.run.facts']:empty { display: none; }
[data-role='omp.run.time'] { font-size: 0; }                       /* time lives in the head instead */
[data-role='omp.run.state'] {
  --run-tone: var(--t3); position: static; font-size: 0; color: transparent;   /* word hidden… */
  transition: color 0.25s var(--ease) 0.35s;
}
[data-role='omp.run.state'][data-tone='pending'] { --run-tone: var(--live); }                    /* #a86af4 */
[data-role='omp.run.state'][data-tone='success'] { --run-tone: var(--omp-success, var(--ok)); }  /* #00ff88 */
[data-role='omp.run.state'][data-tone='error']   { --run-tone: var(--omp-error, var(--bad)); }   /* #ff5963 */
[data-role='omp.run.state'][data-tone='warning'] { --run-tone: var(--omp-warning, var(--warn)); }/* #ffb347 */
[data-role='omp.run.state']:is([data-tone='error'],[data-tone='warning'],[data-tone='muted']) {   /* …except failures */
  margin: 2px 0 10px; font: 500 12px/16px var(--sans); font-variant-numeric: tabular-nums; color: var(--run-tone);
}
/* the stretch: 2px bar from top to --run-end, in the state's colour */
[data-role='omp.run.state']::before {
  content: ''; position: absolute; left: 19px; top: 0; bottom: var(--run-end); width: 2px; border-radius: 1px;
  transform-origin: 50% 0; background: var(--run-tone);
  transition: background-color 0.3s var(--ease) 0.4s, box-shadow 0.5s var(--ease);
}
[data-role='omp.run.state'][data-tone='pending']::before {        /* running: glowing purple, draws down */
  box-shadow: 0 0 10px var(--live-ring);                          /* rgb(168 106 244 / 55%) */
  animation: sf-run-draw 0.6s var(--out) backwards;
}
/* the dot at the newest output */
[data-role='omp.run.state']::after {
  content: ''; position: absolute; left: 16.5px; bottom: calc(var(--run-end) - 3.5px);
  width: 7px; height: 7px; border-radius: 50%; background: var(--run-tone);
  opacity: 0; transform: scale(0.4); transition: opacity .15s var(--ease), transform .15s var(--ease);
}
[data-role='omp.run.state'][data-tone='pending']::after {
  opacity: 1; transform: none;
  animation: sf-run-dot-in 0.35s var(--out) 0.3s backwards, sf-run-breathe 2s var(--ease) 0.8s infinite;
}
[data-role='omp.run.state']:is([data-tone='error'],[data-tone='warning'],[data-tone='muted'])::after {
  opacity: 1; transform: none; transition: background-color 0.2s var(--ease) 0.3s;   /* failure keeps its dot */
}
[data-role='omp.run.state'][data-tone='success']::after {          /* success: dot blooms away */
  transform: scale(2.6);
  transition: background-color .2s var(--ease) .3s, opacity .6s var(--out) .35s, transform .6s var(--out) .35s;
}
/* outcome wash: second bar (on the time span) scales down from the top */
[data-role='omp.run.state'] + [data-role='omp.run.time']::before {
  content: ''; position: absolute; left: 19px; top: 0; bottom: var(--run-end); width: 2px; border-radius: 1px;
  transform-origin: 50% 0; transform: scaleY(0); transition: transform 0.5s var(--out);
}
[data-tone='success'] + [data-role='omp.run.time']::before { transform: none; background: var(--omp-success, var(--ok)); }
[data-tone='error']   + [data-role='omp.run.time']::before { transform: none; background: var(--omp-error, var(--bad)); }
[data-tone='warning'] + [data-role='omp.run.time']::before { transform: none; background: var(--omp-warning, var(--warn)); }
[data-tone='muted']   + [data-role='omp.run.time']::before { transform: none; background: var(--t3); }
/* a live run box resolves in place */
.sf-tool:is(.st-running, .st-pending) .sf-col[data-role='omp.run'] { animation: sf-run-in 0.35s var(--out) backwards; }

@keyframes sf-run-draw    { from { transform: scaleY(0); } }
@keyframes sf-run-dot-in  { from { opacity: 0; transform: scale(0.4); } }
@keyframes sf-run-breathe { from { box-shadow: 0 0 0 0 var(--live-ring); } 70%, to { box-shadow: 0 0 0 6px transparent; } }
@keyframes sf-run-in      { from { opacity: 0; filter: blur(2px); } }
```
So: running = purple (#a86af4) glowing 2px bar + breathing dot; done = green (#00ff88) bar washing down in
0.5s, dot blooms (scale 2.6 + fade); failed = red (#ff5963) bar, dot stays, `Exit code 1` / `Failed` word in red
500 12px Geist. Positions: the `::before/::after` are relative to the run box (its `position: relative`), the
bar sits at x=19–21px of the box = the tool's icon axis (7px). Non-bash tools (`:not(.clamp-children)` body)
get the same idea in the light version: body `padding-left: 22px`, `::before` 1px `--line-rest` at 6.5px,
running → 2px `--live` with `0 0 10px var(--live-ring)` glow + `sf-run-draw .45s`, error → 2px red with dot,
done → back to the 1px gray.

**Command segment + syntax colours.** The command is `ui::code(cmd).lang("bash").wrap(true)` with a 6-line
preview, drawn in the run box as Tern's semantic shell view (`.sf-shell`, `kinds/shell.rs`) or plain `.sf-code`;
mono at the terminal size (`--sf-fs`, fallback 12px / `--sf-lh` ≈17px), `color: var(--t1)`, no fill of its own.
Token classes → colours (`kinds/shell.rs` mapping + `surface.css .sf-region .tk-*` + titanium tokens):

| shell segment style | class | colour var | titanium |
|---|---|---|---|
| `cmd`, `fn` (program name) | `.tk-function` | `--omp-syntaxFunction` | `#00ff88` |
| `flag` (`-n`, `--release`) | `.tk-operator` | `--omp-syntaxOperator` | `#00b4ff` |
| `path`, `str` (paths & quoted strings) | `.tk-string` | `--omp-syntaxString` | `#dcbe73` |
| `var` (`$HOME`) | `.tk-variable` | `--omp-syntaxVariable` | `#e8ecf4` |
| `kw`, `subst` (`if`, `$(…)`) | `.tk-keyword` | `--omp-syntaxKeyword` | `#00b4ff` |
| `op`, `redir` (`|`, `&&`, `>`) | `.tk-operator` | `--omp-syntaxOperator` | `#00b4ff` |
| `num` | `.tk-number` | `--omp-syntaxNumber` | `#ffb347` |
| `comment` | `.tk-comment` | `--omp-syntaxComment` | `#8d94a3` |
| plain words | — | `--t1` | `#e8ecf4` |
(Kit fallbacks without an omp theme: function/keyword/type → `--accent-ink`, string → `--ok-ink`, number →
`--warn-ink`, operator/punct → `--t2`, comment → `--t3`. If your reference screenshot shows *paths blue and
strings yellow*, that is a different theme's syntaxString/Keyword; keep the mapping, swap the hexes.)

**Collapsed clamp + fade + centred "Expand" pill.** Clamps: command 6 lines (head, fade at bottom), output
10 lines (**tail**: last lines, fade at top). Engine sets `--sf-clamp` / `--sf-clip` (px). Masks:
```css
.sf-code.clamped > .sf-code-body { box-sizing: content-box; max-height: var(--sf-clamp);
  mask-image: linear-gradient(180deg, #000 calc(100% - 2.2 * var(--sf-lh)), transparent); }
.sf-term-clip.clamped { height: var(--sf-clip); overflow: hidden; }
.sf-term-clip.clamped.fade-top { mask-image: linear-gradient(0deg, #000 calc(100% - 2.2 * var(--sf-lh)), transparent); }
.sf-tool.clamped > .sf-tool-body { overflow: hidden; max-height: calc(var(--sf-clamp) + 6px);   /* Reader (+14px base) */
  mask-image: linear-gradient(180deg, #000 calc(100% - 2.2 * var(--sf-lh)), transparent); }
```
Button base (`data.css`): 
```css
.sf-ansi-more, .sf-code-more {
  display: inline-flex; align-items: center; gap: 6px; height: 22px; margin: 2px 0 0 -8px; padding: 0 8px;
  border: 0; border-radius: 6px; background: transparent;
  font: 500 12px/1 var(--sans); letter-spacing: -0.003em; color: var(--t3); user-select: none;
  transition: background-color .15s var(--ease), color .15s var(--ease);
}
.sf-ansi-more:hover, .sf-code-more:hover { background: var(--fill-2); color: var(--t1); transition-duration: 0s; }
.sf-ansi-more .ico, .sf-code-more .ico { width: 12px; height: 12px; transition: transform .2s var(--out); }  /* chevron-down */
.sf-code-more.open .ico { transform: rotate(180deg); }
.sf-ansi-more.tail .ico { transform: rotate(180deg); }      /* tail button points up at earlier lines */
.sf-tool :is(.sf-ansi-more, .sf-code-more):active { background: var(--fill-3); transform: scale(0.97); transition: transform .1s var(--out); }
```
Reader (collapsed tool, desktop) rides the pill **centred on the hairline** it folds at:
```css
.sf-chat-reader .sf-tool.collapsed [data-role='omp.run'] > :is(.sf-code,.sf-shell):has(+ :not([data-role='omp.run.foot'])) > .sf-code-more,
.sf-chat-reader .sf-tool.collapsed [data-role='omp.run'] > .sf-ansi > .sf-ansi-more.tail {
  position: absolute; left: 50%; translate: -50% 0; z-index: 1; height: 20px; margin: 0;
  border-radius: 6px; background: var(--bg-4); box-shadow: inset 0 0 0 1px var(--run-ring, var(--l2));
}
/* hover / active: background: linear-gradient(var(--fill-2|3), var(--fill-2|3)), var(--bg-4); */
/* command's pill: bottom: -10px (on the hairline under it); output's pill: top: -10px (on the hairline above) */
/* the segments make room: command padding-bottom: calc(var(--run-py) + 6px) = 16px; output padding-top: 16px;
   both get position: relative; overflow: visible */
.sf-tool.collapsed [data-role='omp.run'] > :has(+ .sf-ansi > .sf-ansi-more.tail:not(.sf-hidden)) > .sf-code-more { display: none; }
```
Label: `Expand` (i18n `code.expand` / `shell.expand`) + 12px chevron. One pill per box when output exists.
Tool-level "N more lines" (`.sf-tool-more`): `height: 22px; padding: 0 6px; border-radius: 4px; font: 12px/1 Geist;
color: --t3`; Reader `margin: 4px 0 0 calc(var(--line-text) - 6px)` (16px).

**Output block.** `.sf-ansi` mini terminal (`.tv-mini`, transparent bg) in the mono face at `--sf-fs`/`--sf-grid-lh`,
colour `--omp-toolOutput` `#9ca3b0`, ANSI colours from the theme's terminal palette (titanium ansi:
`#3b424d #ff5963 #00ff88 #f0c040 #00b4ff #d06fed #13d1cd #c3c9d3 / bright #8d94a3 #ff7b86 #6bffb0 #fddb72 #6ec9ff #e69dfc #75efea #f7f9fc`).
Reader `.sf-tool-body > .sf-ansi { padding: 8px 12px }` (in a run box the segment padding `10px 14px` +15px lead applies).

**Expand / collapse animation.** No height tween on the tool itself (collapsed body `display:none` /
`max-height` clamp swap). The settled output glides between preview and full:
```css
.sf-tool:not(.st-running,.st-pending) [data-role='omp.run'] > .sf-ansi > .sf-term-clip { height: var(--sf-clip, auto); overflow: hidden; }
.sf-term-clip.glide { transition: height 0.3s var(--out); }
.sf-term-clip.glide > .tv-mini { transition: margin-top 0.3s var(--out); }   /* tail lines ride up */
```
Chevrons rotate `−90deg ↔ 0` in 0.2s `--out` (tool head) / 0.26s (work fold); pills' icons rotate 180° in 0.2s.
Web: measure `scrollHeight`, set `--sf-clip` px for both states, toggle a `.glide` class.

### 4.4 Separators and spacing summary
- Between work-fold head, `+N` row and lines: 0 (negative margins eat the 20px gap); rows 24/26/26px tall.
- Tool body sections: `.sf-tool-hr::before` 1px `--l1` 5px above the section; run box segments: `inset 0 1px 0 var(--l1)`.
- Tool body below head: 6px (Reader); parts inside the body 8px apart; non-run content on the 22px text column.

---

## 5. StencilKit-only features → standard CSS

| StencilKit | Where | Web equivalent |
|---|---|---|
| `@scope (A) to (B)` | every sheet | supported in Chromium 118+/Safari 17.4; or prefix selectors `.sf-chat-reader …` |
| `light-dark()` | tokens | standard (set `color-scheme: dark`) or use the dark values above |
| `rgb(from X r g b / a)`, `oklch(from …)` | tokens | standard relative colour syntax (Chrome 119+, Safari 16.4+) or precomputed rgba |
| `corner-shape: continuous` | `*` | omit, or `corner-shape: superellipse(1.3)` (Chrome 139+) |
| `spring(500ms, b)` | `--spring*` | `cubic-bezier(.22,1,.36,1)` / `linear(…)` |
| `glass()` / `-stencil-backdrop-sense` / `-stencil-rim` | floating chrome | `backdrop-filter: blur(24px) saturate(160%)` + `rgb(from var(--bg-6) r g b/70%)`; rim = `inset 0 1px 0 rgb(255 255 255/4%)` |
| `text-box: trim-both cap alphabetic` | labels | standard `text-box` (Chrome 133+, Safari 18.2+); else `line-height:1` + flex centre |
| `-stencil-text-effect: morph` (+scale/blur/duration) | spotlight counter | number swap: `opacity/filter: blur(1.5px)/scale(.96)` 180ms |
| `-stencil-font-thicken`, `--tv-thicken` | code lines | omit |
| `omp-intro()` paint | Reader intro (omp only) | n/a for ACP |
| engine exits (`.closing`, `.sf-closing`, `--sf-room/--sf-give`) | folds/popovers | JS: set vars, add class, remove on `animationend` |
| region `zoom` = uiFont/13 | regions | `zoom` or scale px if UI font ≠ 13px |
| `.sf-back` / `.sf-covered` `animation-delay: -60s` | virtualised scroll | add class to skip arrivals for re-mounted blocks |

---

## 6. Fonts and licences (`git ls-tree -r --name-only HEAD | grep -iE 'ofl|license'`)
Font files: `lib/theme-geist/fonts/GeistVariable.ttf`, `GeistItalicVariable.ttf`,
`IoskeleyMonoTerm-Regular.ttf`, `IoskeleyMonoTerm-Medium.ttf` (also `Excalifont-Regular.ttf`).
Licences (SIL OFL 1.1 for fonts):
- `lib/theme-geist/fonts/Geist-OFL.txt` (also `docs/theme/fonts/Geist-OFL.txt`, `bench/perf/gpui/fonts/Geist-OFL.txt`)
- `lib/theme-geist/fonts/IoskeleyMono-OFL.txt` (also `docs/theme/fonts/IoskeleyMono-OFL.txt`)
- `lib/theme-geist/fonts/Excalifont-OFL.txt`
- web fallbacks: `lib/theme-geist/fonts/web/Inter-OFL.txt`, `DejaVuSans-LICENSE.txt`, `Twemoji-LICENSE.md`; `tools/licenses/noto-web-OFL.txt`
- icon fonts: `lib/fonts-symbols/licenses/*` (codicons, devicons, font-awesome, material-design-icons, nerd-fonts, octicons, …)
- repo: `LICENSE` (MIT), `sdk/LICENSE`, `THIRD-PARTY-NOTICES.txt`; omp themes: `app/tern/themes/NOTICE.md`.
Geist is also on Google Fonts / npm `geist`; Ioskeley Mono is an Iosevka build (OFL) — ship the TTFs with their OFL text.

---

## 7. Quick reference (titanium dark, Reader)
```
pane #151820 | ink #e8ecf4 | t2 ≈#adb1b9 | t3 #9ca3b0 | t4 #8d94a3 | bg-4 ≈#1c1f28
fill-1 #1b1e26 fill-2 #22252d fill-3 #2a2d35 (flattened over pane) | l1 6% l2 9% ink
accent #00b4ff | ok/success #00ff88 (omp) ≈#25e17b (kit --ok) | bad #ff5963 | warn #ffb347 | live #a86af4
column 880px centred, padding 24 16 20, block gap 20, user +4
user bubble: max 540, pad 10/16, radius 18 18 6 18, bg fill-3, Geist 14/21
prose: Geist 14/20 −0.006em, p gap 10; inline code: mono 13px, pad 1px 5px, r5, bg fill-3, ink colour
thinking/work head: Geist 13 (italic for thoughts, 500 for "Worked for"), t3/t2 → t1 on hover, chevron 12px
work line: 26px, icon 14 t3, Geist 13 t3, cmd mono 11.5 t4 (hover), time mono 11.5 t4 right
tool head: 24px, icon 14 t3, title Geist 500 13 t1, target 13 t2, time Geist 12 t4 right; hover bg fill-1, r7
run box: bg-4, r 0 12 12 0, segments 10px/14px (+20 lead +15 text pad), hairlines l1, state bar 2px at x=7
motion: --ease (.2,.7,.2,1) --out (.16,1,.3,1); arrive .28s blur 3px; work-arrive .22s blur 2px;
        fold close 260ms; chevrons .2/.26s; hover in 0s / out .15s; footers in .18s after .4s, out .1s after .5s
```
