---
description: Atualiza os componentes fixados do Estúdio com revisão das notas, testes e registro
argument-hint: "[componente]"
---
Update ${@:-the pinned components of the Estúdio that have a newer version}. Work only in the Estúdio Desktop clone (the folder with `perfil/runtime/package.json` and `src-tauri/`). If the current folder is not it, tell me to open that project and run /atualizar there, and stop.

1. **What is pinned and in use:** `perfil/runtime/package.json` (installed copy in `%USERPROFILE%\.pi-estudio\runtime`), the packages that `%USERPROFILE%\.pi-estudio\agent\mcp.json` runs (they may be the global npm ones), and the `npm:name@version` extensions in `%USERPROFILE%\.local\bin\estudio.cmd`. Compare each with `npm view <name> version`.
2. **Read the release notes** of every version between the current one and the new one (GitHub releases or CHANGELOG), not only the latest. Sort each change into: fix, security, memory or speed gain; or breaking change, new default behavior, new access to files, credentials or network. Quote what you read.
3. **Pi (`@earendil-works/pi-coding-agent`):** `components/complementos/preload.cjs` accepts one exact version, so a Pi update means changing the preload and the extensions, running `npm run test:complementos` and the `scripts/prova` checks, and building a new installer. Report it as its own task with that cost; do not mix it into this update.
4. **Ask before applying** (questionnaire, with what you read) any update with a breaking change, a new default behavior or new access to credentials or private files. Apply fixes, security and gains without asking.
5. **Apply** each update the same way the CodeGraph 1.6.7 update was applied (`DECISOES.md`, 2026-12-21):
   - Runtime: set the exact version in `perfil/runtime/package.json`, run `npm install --package-lock-only --ignore-scripts --legacy-peer-deps` there, and check in the lockfile diff that only the intended packages changed. Back up the installed `runtime\package*.json` (`.bak-<date>-<name>`), copy the two files there and run `npm install --ignore-scripts --include=optional --legacy-peer-deps --no-audit --no-fund` with `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`. Both copies must end up identical, or `npm run setup` refuses the runtime.
   - Global package used by `mcp.json`: `npm install -g <name>@<version>`. It fails while a process of that package runs. Stop only the processes this session started. For processes of other sessions (Claude Code, other tabs, other programs), ask me first and say which ones they are.
   - `npm:` extension in the installed launcher: back up `estudio.cmd` (`.bak-<date>-<name>`), change only the version, keep CRLF and confirm with a diff that only that line changed.
   - CodeGraph: if the notes say the index must be rebuilt (extraction or schema version), run `codegraph index` in every project that has a `.codegraph` folder, after the global and the runtime copies are on the same version.
6. **Verify in proportion to what changed:** `npm run test:setup`, `npm run test:complementos`, the `perfil/extensions/*.check.ts` that touch the component, and, for an MCP server, a real session that calls one of its tools (the scripts in `scripts/prova`). For Playwright, also check the live browser panel. Confirm the new version with `--version` or the installed `package.json`.
7. **Record:** one entry in `DECISOES.md` per update (versions, what the notes said, checks run, backups) and the version change in `perfil/NOTICE.md` when the component is listed there. Preserve each file's line endings.

End with what was updated, what was left out and why, the checks and their results, and what I must do for it to take effect (a new conversation for the profile, the NSIS installer for the app).
