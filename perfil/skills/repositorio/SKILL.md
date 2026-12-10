---
name: repositorio
description: Prepare a project for a GitHub repository and write, redesign or audit its README, including project-native SVG visuals that render safely on GitHub. Use when the user asks to create, publish or tidy a repository, or to write, improve or illustrate a README.
license: MIT (adapted from oil-oil/beautify-github-readme; see LICENSE-beautify-github-readme.txt and ../../NOTICE.md)
---

# Repository and README

Turn a project into a repository a stranger can understand, run and trust. Treat Markdown as the content layer and deterministic SVG as the visual layer. Resolve paths below against this skill's directory and run its scripts with `python`.

## 1. Take the scope from the request

Choose the mode from what the user asked, without a confirmation question:

- **Repository** — create or prepare the repository for publishing (section 2), then a README if none is useful yet.
- **README** — write or improve the whole README: order, copy, proof, Markdown and visuals.
- **Assets only** — the user asked for a hero, header, diagram, badge or similar. Create the assets and leave the README byte-for-byte unchanged; offer the embed snippet in the summary.
- **Audit** — report findings without editing.

Visual defaults: static, pure SVG. Make a GIF only when the user asks for animation (see `references/motion-production.md`). Use generated raster material only when the user asks for it, or when a configured image tool is available and a generated subject shows the project better than real screenshots, outputs or code-native art (see `references/hybrid-svg-production.md`).

## 2. Prepare the repository

- Inspect what would ship: `git status --ignored`, untracked files, build outputs, dependencies, large binaries, `.env` files and credentials, personal absolute paths, raw logs and transcripts, and private project names. Keep private material out with `.gitignore` and report what you excluded instead of asking.
- Write a `.gitignore` for the stack (dependencies, build output, caches, local environment files, editor and OS files). Never commit secrets; when one was already committed, tell the user it must be rotated.
- Run `git init` and make the first local commit only when the user asked to create the repository. Preserve existing history and unrelated user changes.
- Derive the repository name, one-line description and topics from the project.
- The license is the user's decision; do not stop the work to ask. Finish the local preparation first.
- Creating the GitHub repository, choosing its visibility, pushing, opening PRs and publishing releases have external effects. When the user asked to publish, ask once with questionnaire at the end: visibility, name and, when none exists, the license (for example MIT, Apache-2.0, or none with all rights reserved). Then use `gh` (check `gh auth status`). Otherwise list these choices in the summary. Never force-push or rewrite published history.

## 3. Extract the project story

Read the existing README, tree, manifest, `docs/DESIGN.md`, screenshots, logo, examples and real outputs. Write these before drawing:

```text
Audience:
One-sentence value:
Primary proof:
First successful action:
Visual theme:
```

Do not invent adoption, benchmarks, compatibility, testimonials or features. When proof comes from small or noisy tests, state magnitudes or ranges with the test conditions. Prefer a real screenshot, output, diagram or artifact over decoration. Run the commands you document (install, run, test) or say they were not run.

## 4. Define a project-specific visual system

Read `references/visual-direction.md`; reuse the project's own palette, typography and design document when it has one. Freeze a compact spec:

```text
Palette: background / foreground / primary / accent / muted
Typography: system font stack / scale / weight contrast
Shape: radius / stroke / grid / spacing
Motif: one recurring project-specific visual cue
Composition: calm / editorial / technical / playful / cinematic
```

Derive the motif from the project: a terminal tool may use prompts and cursor marks, an icon system keylines, a research project coordinates and evidence labels. Before designing a hero, read `references/project-native-hero.md` and build it from project content rather than a banner above the proof.

## 5. Write the README

Choose the depth: **full redesign** (new story and visual system) or **visual refresh** (keep the information architecture, replace weak presentation). Use the smallest change that produces a meaningful improvement. A strong default order:

1. Hero: name and plain-language value.
2. Proof: screenshot, output or showcase.
3. What it is: one short explanation.
4. Why it is different: mechanism, not slogans.
5. How it works: a short process or architecture.
6. How to use: requirements, install, first command, test.
7. Limits, compatibility, license and contribution when relevant.

Put the example before the long explanation. Remove repeated promises and internal detail that does not help adoption. Read `references/content-architecture.md` for sequencing and deletion rules. Keep the README in the language the project and its audience use.

## 6. Build the visual layer

Read `references/github-readme-canvas.md` and `references/svg-production.md` before creating assets. Put them under `assets/readme/` unless the project already has a place.

- SVG for the hero, section headers, diagrams and deterministic modules; PNG/WebP for screenshots, generated art and complex compositing; GIF only for requested motion, keeping the SVG as source and fallback.
- Keep body copy, commands, tables and links in Markdown, so the page still works when images fail.
- `1200`-unit `viewBox`, `width="100%"` embeds, system fonts, `<title>`/`<desc>`, meaningful alt text. Size for a `900` CSS-pixel GitHub render: essential text at least `20` SVG units, supporting labels at least `18`. If a `360`-pixel preview makes required labels unreadable, reduce density, split the visual or move the detail into Markdown.
- No scripts, `foreignObject`, remote fonts, essential SVG animation or CSS that GitHub strips. Give every SVG a full background so it reads on GitHub's light and dark themes.
- One component grammar across a set, with a distinct communication job for every asset. Let the hero absorb a real screenshot, output or code fragment when that makes the first screen more useful; when proof would become unreadable inside the hero, follow a concise title with a larger proof image.

## 7. Verify

- `python scripts/audit_readme.py <project>/README.md` for missing images, alt text and unsafe SVG.
- Render the README and every asset in the Playwright browser through a local static page: each image at `900` and `360` CSS pixels, on white (`#ffffff`) and GitHub dark (`#0d1117`). Inspect screenshots for clipped text, legibility, contrast, and decoration that could belong to any project. Without visual inspection, report it as unverified.
- For a GIF, inspect entry, the settled hold, exit and the loop boundary.
- Check that no private material from section 2 appears in the README, its assets or the files that would ship.

## Quality bar

- The first screen explains the project without prior knowledge.
- The design looks native to this project; removing the name should not make the hero reusable for another one.
- Real proof appears before abstract claims, and every visual module has a job.
- The README becomes shorter or clearer, not merely more decorated.
- Documented commands work, and claims have evidence.
- Asset-only work leaves the README unchanged.

Report what changed, what stayed intentionally plain, what was excluded from the repository, and any external action still waiting for the user.
