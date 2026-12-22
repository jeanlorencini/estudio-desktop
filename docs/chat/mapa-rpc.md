# Estúdio Desktop → GUI chat over Pi RPC: map

Date: 2026-12-21. Pi installed: **1.10.0** (`~/.pi-estudio/runtime/node_modules/@earendil-works/pi-coding-agent`). Desktop 0.8.3.
No project files were modified. One throwaway RPC test ran in `%TEMP%\rpcprova`, which was deleted afterwards (§3).

---

## 0. TL;DR

- Each **conversation unit** ("tab" in the code, which is really one chat of a project) is a JS object made by `makeTab()` (`src/main.js:127-175`). It owns one `div.term-pane`, an xterm `Terminal`, and one ConPTY session keyed by `tab.id` in Rust (`AppState.ptys`, `lib.rs:50-75`).
- Rust runs `cmd.exe /d /c %USERPROFILE%\.local\bin\estudio.cmd [-c | --session <id> | --session-id <id>]` in ConPTY (`pty.rs:276-352`). Raw bytes reach the UI through a **Tauri `Channel<InvokeResponseBody>`** (`InvokeResponseBody::Raw`). Status, session id, plan, and add-on acks come from **OSC escapes in the same byte stream** (7501, 7577, 7581, 7582). Rust parses them and re-emits them as Tauri events (`pty-status`, `pty-session`, `pty-plan`, `pty-addons`, `pty-exit`).
- `bridge.js` and `preload.cjs` are **not** an Electron or web layer. They live in `components/complementos/` and are a Pi-side Node preload (`NODE_OPTIONS=--require=preload.cjs`) plus a Pi extension. They enforce the add-on policy and emit the signed OSC reports. The only "web" build is the phone PWA (`celular/`), which the hub serves. There is no Electron.
- RPC launch: `estudio.cmd --mode rpc --session <id|path>` works unchanged, because the `.cmd` forwards `%*` to pi. It gives the same profile, extensions, skills, prompt templates and system prompts.
- **Main problems if you go RPC:**
  - `preload.cjs` marks the process as "not main" when `--mode rpc` is used. As a result there are no add-on acks, no plan (trail) reports, no copy autosave commits (`copia.js`) and no `add_project_folder` tool.
  - `questionnaire` refuses to run outside TUI.
  - The HUD, title and header extensions are TUI-only.
  - Built-in slash commands (`/model`, `/new`, `/compact`, `/reload`, `/login`…) are **not** executed in RPC. The client has to map them.
  - RPC exits if no model or login is available.
- Resume by id works in RPC exactly like TUI. I proved it live. TUI and RPC can be swapped on one session file **sequentially, never concurrently**.

---

## 1. Estúdio architecture for conversation tabs

### 1.1 Files

| File | Lines | What |
|---|---|---|
| `src/main.js` | 1-2539 | Whole UI: units/projects, xterm, PTY wiring, chat menu, copies, panel, boot |
| `src/style.css` | 223-228, 72-177, 412-426 | Terminal area, tab bar, chat bar/menu, overlay/welcome |
| `index.html` | 1-261 | DOM skeleton (topbar, `#term-wrap`, `#panel`, menus, SVG symbols) |
| `src-tauri/src/pty.rs` | 1-653 | ConPTY spawn of estudio.cmd, OSC scanner, shell spawn |
| `src-tauri/src/lib.rs` | 1-1356 | AppState, commands, `pty_start/write/resize/close`, event emission, handler registration |
| `src-tauri/src/recentes.rs` | 1-242 | Session dir computation, chat list, titles, `session_file()` |
| `src-tauri/src/trail.rs` | 1-93 | Parser for OSC 7582 plan reports |
| `src-tauri/src/copias.rs` | 1-932 | Git-worktree "copies" of a conversation |
| `src-tauri/src/config.rs` | 13-17 | `TabCfg { folder, session_id }` (persisted tabs) |
| `src-tauri/src/celular.rs` | 112-125, 221 | Phone hub; `url_agente()`, `registrar_aba()` per tab+generation |
| `src-tauri/src/fontes.rs` | 563-581 | `set_root/remove_root`: visual panel watches the process tree under the PTY root PID |
| `src-tauri/build.rs` | 19-80 | App manifest: list of command names (ACL) |
| `src-tauri/capabilities/ui.json` | all | Per-command `allow-*` permissions for the `ui` webview only |
| `components/complementos/preload.cjs` | 1-174 | Node `--require` preload: rewrites pi argv, decides `main` and the reporters |
| `components/complementos/bridge.js` | 1-316 | Pi extension (`-e bridge.js` injected by the preload): add-on policy, MCP bridge, folders tool |
| `components/complementos/trail.cjs` | 1-89 | `update_plan` → OSC 7582 publisher (TUI only) |
| `components/complementos/copia.js` | 1-78 | Copy notice + git autosave at end of turn (main only) |

### 1.2 State objects (`src/main.js`)

- Globals (`main.js:66-73`):
  - `tabs`: all chat units, across every project.
  - `projects`: tab-bar entries, each `{ id, folder, current, list, unseen, tool, shell }` from `makeProject()` at `:75-79`.
  - `active`: the unit in view.
  - `chatTitles`: Map from session id to title.
  - `nextTabId` and `nextProjectId`.
- Unit object `makeTab(project, sessionId=null, copy=null)` (`main.js:127-175`):
  - Identity: `id: "t<n>"`, `project`, `folder` (the copy path or the project folder), `copy`, `copyState`, `sessionId`.
  - Terminal: `el` (a `div.term-pane` appended to `#term-host`), `term`, `fit`, `webgl`.
  - Generation: `gen`. It is incremented on every (re)start and used to drop stale output and events.
  - Lifecycle flags: `running`, `starting`, `ready`, `exited`, `released`, `releasedAt`, `closing`, `missing`, `error`, `crashes[]`, `crashed`.
  - Pi state: `piState` (working|blocked|done|error|idle, from OSC 7501), `blockedKind` and `blockedMsg`.
  - Input: `draft` (typed but unsent), `pending` and `sending` (write queue).
  - Other: `unseen`, `idleSince`, `resumeAt`, `snap` (panel sources), `panel` (`newPanelState()`), `trail`, `addonChanges`, `addonAck`, `addonKeep`, `terminalUsed`, `exitCode`, `preparing`, `copyError`, `setupFailed`.
- Constants: `IDLE_MS` is 10 min. `MAX_UNUSED=1` background idle unit. `SWEEP_MS` is 10 s. Crash limit is 3 in 5 min (`main.js:53-64`).

### 1.3 Lifecycle functions (`src/main.js`)

| Function | Lines | Role |
|---|---|---|
| `makeProject(folder)` | 75-79 | Project/tab-bar entry |
| `makeTab(project, sessionId, copy)` | 127-175 | Chat unit + DOM pane |
| `ensureTerm(tab)` | 182-262 | Creates the xterm (font, theme, `windowsPty: conpty`). Hooks: `onData` → `trackDraft` + `send`; `onResize` → `pty_resize` (80 ms debounce); `paste` with no text → sends `\x16` (raw Ctrl+V, so pi pastes an image); right-click copy/paste |
| `attachWebgl/detachWebgl/disposeTerm` | 264-303 | One WebGL context per live unit |
| `send(tab,data)` / `flush(tab)` | 306-322 | Ordered writes via `invoke("pty_write", {tab, generation, data})` |
| `trackDraft` | 329-340 | Marks text as typed but not sent |
| `startSession(tab, {resume})` | 405-475 | Bumps `gen` and resets flags. Creates `new Channel()` whose `onmessage` → `tab.term.write(new Uint8Array(buf))`. Runs `prepareCopy`, then `invoke("pty_start", {tab, folder, project, generation, session: tab.sessionId, cols, rows, onData: channel})`. A 60 s fallback clears `starting` |
| `prepareCopy/refreshCopy` | 478-512 | `copia_preparar` / `copia_estado` |
| `retrySession` | 515-519 | Resets crashes, then `startSession(resume)` |
| `tabOf(payload)` | 527-530 | Finds the unit by `payload.tab` **and** `payload.generation === tab.gen` |
| `listen("pty-addons")` | 532-538 | `recordAddonAck` |
| `listen("pty-exit")` | 540-578 | Crash logic and auto-reopen. Writes the messages into xterm |
| `listen("pty-status")` | 580-618 | `ready`, metrics, `piState`, `blockedKind/Msg`, `unseen`, copy refresh, `queueChatRefresh` |
| `identifyChat(tab,id)` | 620-627 | Sets `tab.sessionId`, then `saveTabs()`, `queueChatRefresh` |
| `listen("pty-session")` / `listen("pty-plan")` | 631-641 | Session id from 7577 / plan restore (7582) also sets the id |
| `busyReasons(tab)` | 644-656 | "Busy" reasons (working, blocked, draft, visual test, phone viewing…) |
| `release(tab)` | 658-678 | Idle release: `gen++`, `pty_close`, `disposeTerm`. Background units are dropped |
| `dropUnit(tab)` | 680-690 | Removes the unit, `pty_close`, `el.remove()` |
| `sweep()` | 693-712 | Idle release every 10 s |
| `renderTabs()` | 836-902 | Builds `.ptab` > `.ptab-main` (`.sig`, `.ptab-name`) + `.ptab-x`, with `data-signal` |
| `renderOverlay()` | 904-927 | `#tab-overlay` card states (copy error, preparing, missing, error, crashed, "Continuando a conversa…") |
| `renderAll()` | 929-934 | tabs + overlay + panel + phone |
| `celularAcao` | 966-990 | Phone requests reuse `openProject/newChat/openChat/retrySession` |
| `saveTabs()` | 1001-1006 | `tabs_save` with `{folder, sessionId}` of each project's current unit |
| `activate(tab)` | 1009-1046 | Show pane, `panel_set_active`, fit/focus. **A released unit → `startSession(tab, {resume:true})`** |
| `openProject(folder)` | 1054-1064 | One tab per folder; new unit with `sessionId=null` → `-c` |
| `newChat(project, {copy})` | 1070-1081 | `makeTab(project, crypto.randomUUID())` → `--session-id <uuid>` (or a copy first) |
| `createCopy/cancelCopyTab` | 1083-1118 | Copy creation |
| `openChat(project, sessionId, copyFolder)` | 1120-1128 | Opens a saved chat: unit with `released=true`, then `activate` → resume |
| `refreshChats/queueChatRefresh` | 1131-1149 | `chat_list` → `project.list`, `chatTitles` |
| `closeTab/closeProject` | 1151-1193 | Confirm if busy, then drop units |
| `listen("close-requested")` | 1196-1215 | Window-close confirmation |
| `renderChatBar/openChatMenu/renderChatMenu` | 1317-1444 | `#chat-bar`, `#chat-menu` |
| `askCopyAgent(kind)` | 1531-1538 | **Injects a prompt into the PTY**: `send(t, "\x1b[200~"+text+"\x1b[201~")` then `"\r"` 120 ms later. An RPC equivalent is `{type:"prompt"}` |
| `copyPiCommand` | 2397-2402 | `/reload`, `/mcp` are copied to the clipboard for the user to type. An RPC replacement is needed |
| addons `reload` callback | 2403-2430 | Restarts the PTY (`startSession(resume)`) to reload add-ons |
| `__TEST_BRIDGE__` | 2477-2512 | Test hook (`text(id)` reads the xterm buffer) |
| `boot()` | 2514-2539 | `init`, then restores projects as released units with `sessionId` and activates the saved one |

### 1.4 DOM structure and CSS classes

`index.html`:
- `#topbar` contains:
  - `#tabbar` with `.ptab[data-tab][data-signal][aria-selected]` > `.ptab-main` (`.sig`, `.ptab-name`), and `.ptab-x`.
  - `#new-tab`.
  - `#chat-bar`: `#chat-btn` (`#chat-title`), `#new-chat`, `#copy-bar` (`#copy-badge`, `#copy-bring`, `#copy-more`).
  - `#attention`, `#src-status`, `#addons-btn`, `#celular-btn`, `#panel-btn`.
- `main#body` (l.57):
  - `section#term-wrap` (l.58) contains:
    - `#term-host` (l.59). The **`div.term-pane` children are created per unit by `makeTab`**.
    - `#tab-overlay` (l.60), a `.card` with `#overlay-spin`, `#overlay-title`, `#overlay-text`, `#overlay-retry`, `#overlay-anyway`, `#overlay-close`.
    - `#welcome` (l.72).
  - `#splitter` (l.88).
  - `aside#panel` (l.90): tool tabs (trail, bgdesk, terminal).
- Menus: `#menu` (l.190), `#chat-menu` (l.201, `.chat-items`, `.chat-item[data-signal]`), `#tool-menu`, `#copy-menu` (l.249).
- Script: `/src/main.js` (l.259).

`src/style.css`:
- `#body{flex:1;display:flex}` (223).
- `#term-wrap{position:relative;flex:1;min-width:0;background:var(--crust)}` (224).
- `#term-host{position:absolute;inset:0}` (226).
- `.term-pane{position:absolute;inset:8px}` (227).
- `.term-pane .xterm-viewport` (228).
- Tab bar `.ptab*` (72-96), signals `.sig` / `[data-signal=...]` (99-148), chat bar/menu (150-177), menus (180-201), `.card`/`#welcome`/`#tab-overlay` (412-426).
- Theme: CSS vars at `:root` (4-22, Catppuccin Mocha).
- Focus handling relies on `e.target.closest(".term-pane")` (main.js keydown handler near 2451) and on `active.term.focus()` in many places. A GUI pane needs an equivalent `focus()` target.

A GUI chat view would most naturally be another child of `#term-host` (e.g. `div.chat-pane`) per unit, toggled with `el.hidden`, like `term-pane`.

### 1.5 Rust: how `pty.rs` spawns estudio.cmd

`pty::spawn()` (`pty.rs:276-352`):
- Script: `estudio_cmd()` → `%USERPROFILE%\.local\bin\estudio.cmd`, absolute only (`:57-59`). It runs through `cmd_exe()` = `%SystemRoot%\System32\cmd.exe` (`:62-67`), never through PATH.
- Args: `cmd.exe /d /c <estudio.cmd>`, then one of:
  - `--session <id>` (resume an existing file).
  - `--session-id <id>` when `new_id` is set. `lib.rs:719` sets `new_id` when `recentes::session_file(folder,id)` is None, meaning a new chat with no file yet.
  - `-c` when there is no id.
  - Ids must pass `valid_session_id()` (36-char UUID, `:70-73`).
- `cwd` = `folder`: the copy folder for copies, otherwise the project folder.
- Env:
  - `addon_env()` (`:355-371`): `NODE_OPTIONS=--require="<resources>/complementos/preload.cjs" <inherited>`, `ESTUDIO_ADDON_STORE=<config dir>`, `ESTUDIO_ADDON_PROJECT=<project folder>`.
  - `ESTUDIO_COPIA`: JSON `{pasta, projeto, ramo, base, baseSha}`, or removed.
  - `ESTUDIO_BGDESK_SESSION=<bgdesk::new_session_tag()>`.
  - `ESTUDIO_CELULAR_URL=ws://127.0.0.1:<port>/agente` and `ESTUDIO_CELULAR_TOKEN=<per tab+generation>`, or removed.
  - `PI_HYPERLINKS=1`, `COLORTERM=truecolor`.
  - `PI_PROGRAM_STATUS=1`: pi emits OSC 7501 state.
  - `OSC7577_TOKEN=<random 64 hex>`: pi signs its OSC 7577 resume report.
  - `PLAYWRIGHT_MCP_CONFIG=<file>`: optional; see `playwright_for_session`, `lib.rs:193`.
  - `ESTUDIO_ADDON_ACK_TOKEN=<random>`: the preload signs OSC 7581/7582 with it.
- `run_pty()` (`:431-503`):
  - `portable_pty` `openpty(rows, cols)` then `spawn_command`.
  - Thread `pty-read` reads 64 KB chunks. Thread `pty-send` batches 4 ms or 256 KB, then calls `on_data(batch)`. The `spawn` wrapper first runs `OscScanner::feed(&batch)` → `on_report(report)`.
  - Thread `pty-wait`: `child.wait()` → `alive=false`, `on_exit(code)`.
  - Returns `PtySession { generation, alive, pid, master, writer, killer }` (`:23-50`). `write()` and `resize()` are on it. `Drop` kills the child.
- `Report` enum (`:78-90`): `Status(String)`, `Blocked{kind,message}`, `Session{pid,id}`, `Addons{pid,revision,trusted}`, `Plan{pid,plan}`.
- `OscScanner` (`:111-253`):
  - 7501 is `state=<working|done|error|idle|blocked>[:kind=..][:msg=<b64>]`. It is **unsigned** and emitted by the Pi TUI because of `PI_PROGRAM_STATUS`.
  - 7577 is signed with `OSC7577_TOKEN`. It carries `pid=…:argv=<b64,…>:mac=…`. The session id is the arg after `--session` in the reported resume argv. The TUI emits it once the session has a file.
  - 7581 is the add-on ack and 7582 is the plan. Both are signed with `ESTUDIO_ADDON_ACK_TOKEN` and emitted by `preload.cjs`/`trail.cjs`.

### 1.6 Tauri commands for PTY (`lib.rs`)

- `pty_start(webview, app, tab, folder, project?, generation, session?, cols, rows, on_data: Channel<InvokeResponseBody>)` (`lib.rs:676-797`, `#[tauri::command(async)]`):
  - Validates the folder. Resolves the copy (`copias.da_pasta`) and `project`. Gets `catalog::pi_paths()` (preload, store; `catalog.rs:41-44`).
  - Ends the old session for this tab. Resets `fontes` and closes the BgDesk viewer.
  - Computes `new_id`, the bgdesk tag and the phone token, then calls `pty::spawn`.
  - `on_data` → `on_data.send(InvokeResponseBody::Raw(bytes))`.
  - `on_report`:
    - `Status` / `Blocked` → emit `pty-status` with `TabEvent{tab,generation,state,kind,message}`.
    - `Session` → only if `in_tree(root,pid)` (`:640-653`, the PID is a descendant of this tab's root) → emit `pty-session` `{tab,generation,sessionId}`.
    - `Addons` → `pty-addons` `{tab,generation,revision,trusted}`.
    - `Plan` → `pty-plan` `{tab,generation,plan}`.
    - Everything goes through `emit_to(EventTarget::webview("ui"), …)`.
  - `on_exit` → `pty-exit` `{tab,generation,code}`.
  - After spawn: stores `root=(pid,ctime)`, `fontes.set_root(tab, pid, …)`, `copias.abrir/fechar`, inserts into `state.ptys`, and `touch_recent(project)`.
- `TabEvent` (`:655-673`): camelCase fields `tab, generation, state?, sessionId?, code?, kind?, message?`.
- `pty_write(tab, generation, data: String)` (`:801-811`) checks the generation, then `s.write(data.as_bytes())`.
- `pty_resize(tab, generation, cols, rows)` (`:813-822`).
- `pty_close(tab)` (`:824-838`): `fontes.remove_root`, `copias.fechar`, `celular.fechar_aba`, then `end_session(old)`.
- `end_session()` (`:122-150`): snapshots the descendant tree (`procs::descendants`, which excludes the BgDesk host), drops the session (closes the pseudoconsole), then force-terminates anything left after 3 s. `end_all_sessions()` (`:152-161`) runs on `RunEvent::Exit`.
- Other commands registered in `generate_handler!` (`lib.rs:1205-1262`):
  - Core: `init`, `tabs_save`, `recent_list`, `chat_list`.
  - Add-ons: `catalog::addons_catalog/choose/root/folders/github_preview/github_install`, `addons_add`.
  - Window and dialogs: `attention`, `pick_folder`, `confirm`, `set_title`.
  - PTY: `pty_start/write/resize/close`.
  - Phone: `celular_abas/aberta/status/ligar/parear/revogar`.
  - Project shell: `project_shell::shell_start/write/resize/close/activity`, `clipboard_text`.
  - Panel: `panel_layout/subscribe/watch/state/set_active/wake/frame_done/control/control_close`.
  - App lifecycle: `close_ack`, `close_cancel`, `app_exit`, `open_url`, `open_folder`.
  - Copies: `copia_precisa/criar/preparar/script/estado/info/ajustes/remover/git_init`.
- **A new command requires three edits:**
  1. Add it to `generate_handler!`.
  2. Add it to the `commands` list in `src-tauri/build.rs:19-75` (app manifest; this autogenerates `permissions/autogenerated/<cmd>.toml`).
  3. Add `"allow-<cmd-with-dashes>"` to `src-tauri/capabilities/ui.json`.
  Every command also calls `ensure_ui(&webview)` (`lib.rs:78-85`).
- Capabilities: `capabilities/ui.json` applies to webview `ui` only. Permissions are `core:event:allow-listen/unlisten` plus the per-command allow list. CSP in `tauri.conf.json`: `connect-src ipc: http://ipc.localhost`, `withGlobalTauri:false`.

### 1.7 Session ids: discovery and consumers

- The source is pi itself. TUI OSC 7577 → `Report::Session` → `pty-session` → `identifyChat()`. The OSC 7582 `restore` plan also carries `sessionId` (`main.js:635-641`).
- New chat: the UI mints `crypto.randomUUID()` and passes it as `session`. Rust picks `--session-id` because no file exists yet (`lib.rs:717-719`).
- `-c`: the id is unknown until pi reports it, so `chatName` shows "Última conversa".
- Files: `recentes::sessions_dir(folder)` = `%USERPROFILE%\.pi-estudio\agent\sessions\--<path with / \ : → ->--` (`recentes.rs:28-37`). `<timestamp>_<id>.jsonl`; `session_file(folder,id)` (`:149-156`); `chats(folder, 40)` reads the first and last 64 KB to get titles (`:160-182`); `info(folder)` for recents.
- Persisted tabs: `TabCfg{folder, session_id}` (`config.rs:13-17`) via `tabs_save` and `init`.
- Copies: `copias.da_conversa(project, session)` finds which copy holds a session file (`copias.rs:595-597`). `copia_preparar` (with `session`) restores a collapsed copy before resuming (`main.js:478-504`). `copias.rs:436,531` use the session dir mtime to judge activity.
- Trail: `trail.rs` validates `session_id` in 7582. `trail.js`/`acceptPlan` accepts only the tab's branch.
- Recents and the chat menu depend only on session files plus `sessionId`, **not** on the PTY. The **trail/plan, add-on ack, status, blocked, and session id** all depend on PTY OSC output.
- `fontes` (visual panel) depends on the **PID of the process root** (`set_root(tab, pid, …)`), not on the PTY. Any child process with a PID works.

### 1.8 bridge.js / preload.cjs

- `components/complementos/preload.cjs` (bundled to `resources/complementos/`, `tauri.conf.json` resources) is loaded via `NODE_OPTIONS --require` into **every** Node child. It only acts in pi's bin (`piPackage`, version must equal `PI_VERSION='1.10.0'`, `:11`).
- `invocation()` (`:64-108`) rewrites argv:
  - Removes the base `--skill` and `-e mcp-sob-demanda`.
  - Adds `--no-skills`, `--no-mcp`, and `-e bridge.js`.
  - Computes `tui: !print && (!mode || mode === 'text')`. **`--mode rpc` makes `tui=false`.**
- `activate()` (`:130-172`):
  - Requires the cwd to be inside the project (or extra folders), otherwise it exits 2.
  - `main = call.tui && same(workdir, cwd)`.
  - `reportAddons = main ? reporter(token) : undefined`, and `reporter()` additionally requires `process.stdin.isTTY && process.stdout.isTTY` (`:113-123`).
  - `openPlan` only when `reportAddons` is set.
  - `copy: main ? copy : undefined`.
- `bridge.js` default export (`:294-316`):
  - `bindPlan` only if `scope.openPlan` (TUI main).
  - `bindCopy` only if `scope.copy` (TUI main).
  - `bindFolders` only if `scope.main`.
  - `bindBridge` is always bound: add-on and MCP policy, `input`/`tool_call` blocking. Its add-on reports are gated by `ctx.mode === 'tui'` (`bridge.js:31`).
- `trail.cjs` `restore()` returns early when `ctx.mode !== 'tui'`.
- **Consequences under RPC with today's code:**
  - The add-on policy is still enforced (good).
  - No 7581 ack: the Complementos panel cannot confirm what the session loaded.
  - No 7582 plan: the trail panel stays empty. In RPC you can derive the plan directly from `tool_execution_end` with `toolName=="update_plan"` → `result.details.plan.steps`.
  - **No copy autosave commit per turn** and no copy notice.
  - No `add_project_folder` tool.
- In RPC mode pi replaces `process.stdout.write` with a writer to **stderr** (`core/output-guard.js` `takeOverStdout`). Any OSC the preload writes would therefore land on stderr, not on the JSONL stdout. If the preload is relaxed for RPC (accepting `mode==='rpc'` and dropping the TTY check), the host can scan **stderr** with the existing `OscScanner`.

### 1.9 estudio.cmd

- `perfil/estudio.cmd` is a template (`@@NODE@@`, `@@PI@@`, `@@CODEGRAPH@@`). The installed one is `%USERPROFILE%\.local\bin\estudio.cmd`. The only diff from the template is the filled paths plus an extra `-e npm:@pi-plugins/fast-mode@0.2.3` line in the installed copy.
- The installed file (CRLF, keep it that way):

```bat
set "ESTUDIO=%USERPROFILE%\.pi-estudio"
set "NODE=C:\nvm4w\nodejs\node.exe"
set "PI=%ESTUDIO%\runtime\node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js"
set "CODEGRAPH=%ESTUDIO%\runtime\node_modules\@colbymchenry\codegraph\npm-shim.js"
set "PI_SKIP_VERSION_CHECK=1"
:: EXTRA = --append-system-prompt "<user-instructions preface>" --append-system-prompt "%ESTUDIO%\minhas-instrucoes.md" (if non-empty)
if exist ".git" if not exist ".codegraph" "%NODE%" "%CODEGRAPH%" init . >nul 2>&1
"%NODE%" "%PI%" --agent-dir "%ESTUDIO%\agent" ^
  --no-skills --skill "%ESTUDIO%\skills" ^
  --no-extensions -e "%ESTUDIO%\extensions\mcp-sob-demanda\index.ts" -e builtin:tool-search ^
  -e ...\design-context.ts -e ...\plan.ts -e ...\subagent\index.ts -e ...\questionnaire.ts ^
  -e ...\session-images.ts -e ...\fatos.ts -e ...\sessao-paralela.ts -e ...\compactar-pausa.ts -e ...\memoria.ts ^
  -e ...\pesquisa-web.ts -e ...\celular.ts -e ...\identidade.ts -e ...\atualizacoes.ts ^
  -e "%ESTUDIO%\runtime\node_modules\@tmustier\pi-session-hud\pi-session-hud.ts" ^
  -e npm:@pi-plugins/fast-mode@0.2.3 ^
  --no-prompt-templates --prompt-template "%ESTUDIO%\prompts" --append-system-prompt "%ESTUDIO%\prompt.md" %EXTRA% ^
  %*
```

- **Launching RPC with an identical profile:** keep the same Rust env (`addon_env`, `ESTUDIO_COPIA`, `ESTUDIO_BGDESK_SESSION`, `ESTUDIO_CELULAR_*`, `PLAYWRIGHT_MCP_CONFIG`, tokens) and the same cwd. Then run `cmd.exe /d /c estudio.cmd --mode rpc --session <id>`, or `-c`, or `--session-id <id>`. Use `std::process::Command` with `stdin/stdout/stderr = piped` and `CREATE_NO_WINDOW`, not ConPTY: RPC needs non-TTY pipes, and the preload's reporters are TTY-gated anyway. `@echo off`, and the codegraph init is `>nul`, so stdout carries only pi's JSONL.
  - `DECISOES.md:331,354` records that the installed launcher already ran in RPC mode (25 s with no errors).
  - Alternative: call `node cli.js` directly with the same args. This duplicates the `.cmd` and is not recommended (principle "uma regra num lugar só").
- Per-extension behaviour in RPC (`ctx.mode==="rpc"`, `ctx.hasUI===true`):
  - `questionnaire.ts:115`: returns the error "UI not available" whenever `ctx.mode !== "tui"`. This is **the agent's main way to ask the user**. It needs an RPC path: `ctx.ui.select/input` per question, or a custom channel. It also announces on `pi.events` `celular:pergunta` (`:169`), but only after the mode check.
  - `identidade.ts:62,71`: title and header are TUI-only, so they are skipped.
  - `plan.ts:23`: `ctx.ui.setWidget("estudio-plan", planLines(steps))` → RPC `setWidget` request with string lines. The GUI can show these.
  - `atualizacoes.ts:29,48`: `notify` → RPC notify.
  - `subagent/index.ts:696`: `ctx.ui.confirm` → RPC confirm.
  - `pi-session-hud.ts`: `setFooter`, `setEditorComponent` and `custom` are no-ops. Build the HUD from `get_session_stats` and `message_update.usage`.
  - `celular.ts`: env-driven and mode-agnostic. It keeps working: the phone injects with `pi.sendUserMessage`, and `abort` works.
- Project trust: in RPC the initial trust prompt has `hasUI=false` (`main.js` dist 687-694). Untrusted projects that have project resources stay untrusted silently, with no prompt.

---

## 2. Pi RPC protocol (1.10.0)

Sources: `docs/rpc.md`, `rpc-commands.md`, `rpc-extension-ui.md`, `json.md` (events), `message-types.md`, `session-format.md`. Implementation: `dist/modes/rpc/rpc-mode.js` (676 lines), `rpc-client.js`, `rpc-types.d.ts`, `jsonl.js`.

### 2.1 Start

- `pi --mode rpc [normal CLI flags]`. All normal flags apply: `--agent-dir`, `-e`, `--skill`, `--prompt-template`, `--append-system-prompt`, `--session`, `--session-id`, `-c`, `--fork`, `--session-dir`, `--name`, `--model`, `--thinking`, `--no-session`, `--offline`.
- `@file` args are rejected.
- **No model available → exits 1** with the login guidance on stderr. The TUI would open anyway and allow `/login`.
- Background model-catalog refresh at start unless `--offline`.
- Shutdown:
  - **Close stdin** → orderly dispose → exit.
  - SIGTERM/SIGHUP also work; a 2nd signal forces exit.
  - An extension can call `ctx.shutdown()`.
  - On Windows, close stdin, then rely on `end_session` tree-kill after a grace period.

### 2.2 Framing

- Strict JSONL: one object per line, LF-terminated. Strip a trailing CR.
- **Split only on `\n`.** Do not use Node `readline`, because U+2028/2029 can appear inside strings. Rust `BufRead::read_until(b'\n')` is fine.
- Read stdout continuously, because pi honors backpressure. stdout carries protocol only. Diagnostics, `console.log`, and anything extensions write to stdout go to **stderr**.
- Record families:
  - stdin: commands, and `extension_ui_response`.
  - stdout: `response`, session events, `extension_ui_request`, `extension_error`.
- Correlation: an optional string `id` on commands is echoed in `response`. Responses are async, so correlate by id. Events have no id, except `bash_execution_update`, which carries the bash command's id.
- Errors:
  - Command failure: `{"id","type":"response","command":"<type>","success":false,"error":"..."}`.
  - Bad JSON: `{"type":"response","command":"parse","success":false,"error":"Failed to parse command: ..."}`.
  - Unknown command: `success:false`, `error:"Unknown command: x"`.

### 2.3 Commands (stdin) → responses (`data`)

Prompting:
- `prompt` `{type:"prompt", message, images?: ImageContent[], streamingBehavior?: "steer"|"followUp"}` → `{disposition: "started"|"queued"|"handled"}`.
  - The response is emitted after preflight. It does not mean the run finished; wait for `agent_settled`. If `handled`, no run starts.
  - While streaming, `streamingBehavior` is **required**, otherwise `success:false` ("Agent is already processing…").
  - Order of processing:
    1. Extension commands (`/name args`) run immediately, even while streaming → `handled`.
    2. `input` extension handlers can consume the text (`handled`) or transform it.
    3. `/skill:name args` → `<skill …>` block, and `/template args` expands prompt templates (e.g. `/passagem`, `/prove`, `/revisar`, `/atualizar`, `/elegante`, `/entrevista` from `%ESTUDIO%\prompts`).
    4. Otherwise the text is sent **literally to the LLM**.
  - **TUI built-ins (`/model`, `/new`, `/compact`, `/reload`, `/login`, `/tree`, `/resume`, `/settings`, `/name`, `/session`, `/copy`, `/export`, `/quit`, `/mcp`, `/trust`…) are NOT handled.** They go to the model as plain text. The client must intercept them (mapping in §2.8).
  - Fails if compaction is in progress, or if there is no model or auth (error before acceptance → `success:false`).
- `steer` `{message, images?}` → `{disposition:"queued"|"handled"}`. Extension commands are not allowed; skills and templates are expanded.
- `follow_up` `{message, images?}` → same.
- `abort` → `{}` once idle.
- `clear_queue` → `{steering: string[], followUp: string[]}`. For Esc behavior, send `clear_queue` and then `abort`, and restore the text into the editor.
- `new_session` `{parentSession?}` → `{cancelled}`.

State:
- `get_state` → `{model?: Model, thinkingLevel, isStreaming, isCompacting, steeringMode, followUpMode, sessionFile, sessionId, sessionName?, autoCompactionEnabled, messageCount, pendingMessageCount}`. **This is how to get the session id and file.** There is no session header in RPC.
- `get_messages` → `{messages: AgentMessage[]}` (active branch context, post-compaction).
- `get_entries` `{since?: entryId}` → `{entries: SessionEntry[], leafId}`. It covers all entries including other branches. `since` works as a durable cursor.
- `get_tree` → `{tree: [{entry, children, label?, labelTimestamp?}], leafId}`.
- `get_last_assistant_text` → `{text|null}`.
- `get_commands` → `{commands:[{name, description?, source:"extension"|"prompt"|"skill", sourceInfo:{path,source,scope,origin,baseDir?}}]}`. Skills are named `skill:<name>`. Built-ins are not included. Use this for the slash autocomplete. Verified live: it lists the Estúdio prompt templates.

Model and thinking:
- `set_model` `{provider, modelId}` → `Model`, or an error "Model not found: p/m".
- `cycle_model` → `{model, thinkingLevel, isScoped} | null`.
- `get_available_models` → `{models: Model[]}`.
  - `Model` = `{id, name, api, provider, baseUrl, reasoning, input:["text","image"], contextWindow, maxTokens, cost{input,output,cacheRead,cacheWrite}, thinkingLevelMap?}`.
- `set_thinking_level` `{level: off|minimal|low|medium|high|xhigh|max}` → `{}`.
- `cycle_thinking_level` → `{level}|null`.
- `get_available_thinking_levels` → `{levels}`.

Queue modes:
- `set_steering_mode` and `set_follow_up_mode` `{mode:"all"|"one-at-a-time"}`.

Compaction and retry:
- `compact` `{customInstructions?}` → `{summary, firstKeptEntryId, tokensBefore, estimatedTokensAfter, usage?, details}`.
- `set_auto_compaction` `{enabled}`.
- `set_auto_retry` `{enabled}`.
- `abort_retry`.

Bash (user `!cmd`):
- `bash` `{id?, command, excludeFromContext?}` streams `bash_execution_update{id, delta}`, then responds `{output, exitCode, cancelled, truncated, fullOutputPath?, fullOutputError?}`.
- The output enters the context on the **next** prompt as a `bashExecution` message converted to user text.
- `abort_bash`.

Session:
- `get_session_stats` → `{sessionFile, sessionId, userMessages, assistantMessages, toolCalls, toolResults, totalMessages, tokens{input,output,cacheRead,cacheWrite,total}, cost, contextUsage?{tokens|null, contextWindow, percent|null}}`. **This is the HUD source.** `contextUsage` is null right after compaction until the next response.
- `export_html` `{outputPath?}` → `{path}`.
- `switch_session` `{sessionPath}` → `{cancelled}`.
- `fork` `{entryId}` → `{text, cancelled}`.
- `clone` → `{cancelled}`.
- `get_fork_messages` → `{messages:[{entryId,text}]}`.
- `set_session_name` `{name}`.
- After `new_session`, `switch_session`, `fork` or `clone` there is **no event announcing the new session id**. Call `get_state` afterwards. Extension commands (e.g. ones that call `ctx.newSession()`) can also switch silently, so re-query `get_state` after `handled` prompts and on `agent_settled`.

Missing compared with the TUI: no `navigate_tree` (only via extension `ctx.navigateTree`), no `reload`, no login/logout, no settings, no MCP management, no trust.

### 2.4 Events (stdout, no `id`)

Agent and turn:
- `agent_start`.
- `agent_end{messages, willRetry}`.
- **`agent_settled{aborted}`**: the real "idle" signal. Retries, compaction recovery and queues have all finished.
- `turn_start`.
- `turn_end{message, toolResults}`.

Messages:
- `message_start{message}`. This covers user, assistant (`stopReason:"pending"`, empty content), toolResult, custom, bashExecution, and so on.
- `message_update{usage, assistantMessageEvent}`. It is delta-only: no `message` and no `partial`. `assistantMessageEvent.type` is one of:
  - `text_start{contentIndex}`, `text_delta{contentIndex, delta}`, `text_end{contentIndex, content}`.
  - `thinking_start`, `thinking_delta{contentIndex, delta}`, `thinking_end{contentIndex, content}`.
  - `toolcall_start{contentIndex, id, toolName}`, `toolcall_delta{contentIndex, delta}` (JSON args fragment), `toolcall_end{contentIndex, toolCall}`.
  - `done{reason,message}` and `error{reason,error}`. These are normally translated to message_end.
  - `usage` is cumulative for that response and can stay 0 until the end.
- `message_end{message}`: the authoritative final message. Replace the partial with it.

Tools:
- `tool_execution_start{toolCallId, toolName, args, parentToolCallId?}`.
- `tool_execution_update{toolCallId, toolName, args, partialResult, parentToolCallId?}`. `partialResult` has the tool's own shape, typically `{content:[...], details}`.
- `tool_execution_end{toolCallId, toolName, result:{content, details}, isError, durationMs?, parentToolCallId?}`.
- `parentToolCallId` marks nested calls (`ctx.executeTool`, e.g. codemode or subagent).

Queue and state:
- `queue_update{steering: string[], followUp: string[]}` (the full current queue).
- `entry_appended{entry}` (extension `appendEntry`).
- `session_info_changed{name?}`.
- `thinking_level_changed{level}`.

Compaction:
- `compaction_start{reason: manual|threshold|overflow}`.
- `compaction_end{reason, result?, aborted, willRetry, errorMessage?}`.

Retry:
- `auto_retry_start{attempt, maxAttempts, delayMs, errorMessage}`.
- `auto_retry_end{success, attempt, finalError?}`.
- `summarization_retry_scheduled{attempt, maxAttempts, delayMs, errorMessage}`.
- `summarization_retry_attempt_start{source:"compaction", reason}` or `{source:"branchSummary"}`.
- `summarization_retry_finished`.

RPC-only:
- `bash_execution_update{id?, delta}`.
- `extension_error{extensionPath, event, error}`. Extension command failures arrive as `extensionPath:"command:<name>"`, `event:"command"`.

Message shapes (`message-types.md`):
- `UserMessage{role:"user", content: string | (Text|Image)[], timestamp}`.
- `AssistantMessage{role:"assistant", content:(Text|Thinking|ToolCall)[], api, provider, model, responseModel?, usage, stopReason: pending|stop|length|toolUse|error|aborted|deferred, errorMessage?, thinkingLevel?, timestamp}`.
- `ToolResultMessage{role:"toolResult", toolCallId, toolName, content:(Text|Image)[], details?, usage?, nestedCalls?, isError, timestamp}`.
- `BashExecutionMessage{role:"bashExecution", command, output, exitCode, cancelled, truncated, fullOutputPath?, excludeFromContext?}`.
- `CustomMessage{role:"custom", customType, content, display, details?}`. Render it only when `display`.
- `BranchSummaryMessage{role:"branchSummary", summary, fromId}`.
- `CompactionSummaryMessage{role:"compactionSummary", summary, tokensBefore}`.
- `SystemMessage{role:"system", …}`. Don't render it.
- Content blocks:
  - `{type:"text", text}`
  - `{type:"thinking", thinking, redacted?}`
  - `{type:"toolCall", id, name, arguments}`
  - `{type:"image", data(base64), mimeType}`
- `Usage{input, output, cacheRead, cacheWrite, cacheWrite1h?, reasoning?, totalTokens, cost{input,output,cacheRead,cacheWrite,total}}`.
- Tolerate unknown roles.

Status mapping for the existing tab signals (which today come from OSC 7501):
- `agent_start` → working.
- `agent_settled` → done or idle; `aborted` → idle.
- A pending dialog `extension_ui_request` (select/confirm/input/editor) → blocked (kind=question; message = `title`).
- An assistant `message_end` with `stopReason:"error"` → error.

### 2.5 Extension UI sub-protocol

stdout requests always have `{"type":"extension_ui_request","id":"<uuid>","method":…}`.

Dialogs (they **block** until a response arrives; with `timeout`, pi auto-resolves by itself):
- `{"method":"select","title":"…","options":["A","B"],"timeout":10000?}` → `{"type":"extension_ui_response","id":"…","value":"A"}` or `{"…","cancelled":true}`.
- `{"method":"confirm","title":"…","message":"…","timeout"?}` → `{"type":"extension_ui_response","id":"…","confirmed":true}`, or `cancelled:true` (which becomes false).
- `{"method":"input","title":"…","placeholder":"…","timeout"?}` → `value` or `cancelled`.
- `{"method":"editor","title":"…","prefill":"…"}` → `value` or `cancelled`. It has no timeout or signal.

Fire-and-forget (no response):
- `{"method":"notify","message":"…","notifyType":"info"|"warning"|"error"}`.
- `{"method":"setStatus","statusKey":"k","statusText":"…"}`. If `statusText` is absent, clear that key.
- `{"method":"setWidget","widgetKey":"k","widgetLines":["…"],"widgetPlacement":"aboveEditor"|"belowEditor"}`. If `widgetLines` is absent, clear the widget. Only string arrays are sent; component factories are dropped.
- `{"method":"setTitle","title":"…"}`.
- `{"method":"set_editor_text","text":"…"}`. `pasteToEditor` uses this too.

Behaviour notes:
- An abort signal or timeout on the pi side resolves the dialog with its default. The client should drop the dialog when it sees the request is stale: track the ids and remove them on `agent_settled`.
- Unsupported in RPC: `custom()` returns undefined, `onTerminalInput`, `setWorking*`, `setHiddenThinkingLabel`, `setFooter`, `setHeader`, `setEditorComponent`, `addAutocompleteProvider`, `setToolsExpanded`, and themes. `getEditorText()` returns "".

### 2.6 Images

`images: [{"type":"image","data":"<base64 no data: prefix>","mimeType":"image/png"}]` on `prompt`, `steer`, or `follow_up`. The model must have `input` including `"image"` (see `Model.input`). Today the terminal sends a raw `\x16` and lets pi's TUI read the clipboard. A GUI would read the clipboard or drop image as a Blob, convert it to base64, and send it inline.

### 2.7 Session id/file and HUD

- Session id and file: `get_state` → `sessionId`, `sessionFile`. They are available immediately, even before the file exists. The file is created on the first persisted user or assistant message (`session-manager.js:823-843`, `openSync(...,"wx")`).
- HUD:
  - `get_session_stats.contextUsage{tokens, contextWindow, percent}`, `tokens`, `cost`.
  - Model and thinking from `get_state`.
  - Live usage from `message_update.usage`.
  - `thinking_level_changed`, `session_info_changed`.
  - Refresh stats on `turn_end` or `agent_settled` and after `compaction_end`.

### 2.8 Slash commands typed by the user

- **Prompt templates** (`/passagem args` and the rest) and **`/skill:x`** expand inside `prompt`, `steer` and `follow_up`.
- **Extension commands** (e.g. `/hud`, `/status`, `/header`, `/rate-limit-retry`, `/fast`, the `/mcp` stub, and any others) run via `prompt` → `handled`. Their UI is limited to the RPC UI methods.
- **Built-ins have to be mapped by the client:**

| TUI | RPC |
|---|---|
| `/model [p/m]` | `get_available_models` + `set_model` |
| `/thinking [l]` | `set_thinking_level` |
| `/new` | `new_session` |
| `/resume` | `switch_session{sessionPath}` (list from `chat_list`) |
| `/name x` | `set_session_name` |
| `/session` | `get_session_stats` |
| `/compact [i]` | `compact{customInstructions}` |
| `/fork` | `get_fork_messages` + `fork` |
| `/clone` | `clone` |
| `/tree` | `get_tree` (no navigate) |
| `/copy` | `get_last_assistant_text` |
| `/export` | `export_html` |
| `/quit` | close stdin |
| `/reload` | restart the process with `--session <id>` |
| `/login`, `/logout`, `/settings`, `/mcp` (built-in), `/trust`, `/hotkeys`, `/scoped-models`, `/llama`, `/share`, `/bug`, `/import`, `/changelog` | none. Open a terminal tab, or hide them |

### 2.9 Minimal example exchange

```jsonl
→ {"id":"1","type":"get_state"}
← {"id":"1","type":"response","command":"get_state","success":true,"data":{"model":{"id":"claude-opus-5-5","provider":"cliproxy","contextWindow":1000000,"input":["text","image"],"reasoning":true,…},"thinkingLevel":"medium","isStreaming":false,"isCompacting":false,"steeringMode":"one-at-a-time","followUpMode":"one-at-a-time","sessionFile":"C:\\Users\\voce\\.pi-estudio\\agent\\sessions\\--E--proj--\\2026-…_0199….jsonl","sessionId":"0199…","autoCompactionEnabled":true,"messageCount":2,"pendingMessageCount":0}}
→ {"id":"2","type":"prompt","message":"Liste os arquivos"}
← {"id":"2","type":"response","command":"prompt","success":true,"data":{"disposition":"started"}}
← {"type":"agent_start"}
← {"type":"turn_start"}
← {"type":"message_start","message":{"role":"user","content":"Liste os arquivos","timestamp":…}}
← {"type":"message_end","message":{"role":"user",…}}
← {"type":"message_start","message":{"role":"assistant","content":[],"stopReason":"pending",…}}
← {"type":"message_update","usage":{…},"assistantMessageEvent":{"type":"thinking_delta","contentIndex":0,"delta":"…"}}
← {"type":"message_update","usage":{…},"assistantMessageEvent":{"type":"toolcall_start","contentIndex":1,"id":"call_1","toolName":"bash"}}
← {"type":"message_update","usage":{…},"assistantMessageEvent":{"type":"toolcall_end","contentIndex":1,"toolCall":{"type":"toolCall","id":"call_1","name":"bash","arguments":{"command":"ls"}}}}
← {"type":"message_end","message":{"role":"assistant","stopReason":"toolUse",…}}
← {"type":"tool_execution_start","toolCallId":"call_1","toolName":"bash","args":{"command":"ls"}}
← {"type":"tool_execution_end","toolCallId":"call_1","toolName":"bash","result":{"content":[{"type":"text","text":"a.txt\n"}],"details":{}},"isError":false,"durationMs":40}
← {"type":"message_start","message":{"role":"toolResult",…}} / {"type":"message_end",…}
← {"type":"turn_end","message":{…},"toolResults":[…]}
← {"type":"turn_start"} … text_delta … {"type":"turn_end",…}
← {"type":"agent_end","messages":[…],"willRetry":false}
← {"type":"agent_settled","aborted":false}
← {"type":"extension_ui_request","id":"u1","method":"confirm","title":"Incluir pasta?","message":"…"}   (if an extension asks)
→ {"type":"extension_ui_response","id":"u1","confirmed":true}
→ (close stdin)  → pi disposes and exits 0
```

---

## 3. Resume by id in RPC, and TUI/RPC swap

### Code path

The code path is the same in every mode. `dist/main.js:323-391` `createSessionManager()` runs before the mode split:
- `--session <arg>` → `resolveSessionPath` (`:232-256`), which tries, in order: a path (if it contains `/`, `\` or ends in `.jsonl`), an exact local id, a local prefix, then a global match.
  - local → `SessionManager.open` (resumes in the session's cwd).
  - **global** (a session from another directory) → `promptConfirm` via readline on **stdin**. In RPC this would read a JSONL line as the answer, giving "no" → exit 0. Avoid this case: pass the **file path** (`recentes::session_file()`), or make sure the id is local to the cwd.
  - not found → `No session found matching '<id>'`, exit 1 (stderr).
- `--session-id <id>` opens the local file if it exists. Otherwise it warns on stderr and creates a new session with that id.
- `-c` → `continueRecent(cwd)`.
- If the session's cwd is missing → non-interactive modes exit 1 (`MissingSessionCwdError`). The TUI would ask instead.

### Live proof

Run on 2026-12-21 with the installed pi, `--agent-dir` of the profile, `--no-extensions --no-skills --no-mcp --offline --session-dir <temp>`, and a synthetic 3-line session:
- `--mode rpc --session <id>` → `get_state` returned the right `sessionId`/`sessionFile`. `get_messages` returned the 2 messages. `get_session_stats` returned the contextUsage. Exit 0 on stdin EOF.
- `--mode rpc --session-id <new>` → stderr warning, a new session, `get_state` OK, and no file created (nothing was persisted).
- `--mode rpc --session <unknown>` → stderr `No session found matching …`, exit 1.
- `get_commands` with `--prompt-template %ESTUDIO%\prompts` listed `atualizar` and the other Estúdio templates.
- **Side effect seen:** just opening the session appended one entry, `{"type":"thinking_level_change",…}`, because the stored model `x/x` could not be restored and pi fell back. Opening a session in either mode can append `model_change` or `thinking_level_change` entries.

### Swapping TUI and RPC

- Both use the same `SessionManager` and the same JSONL file. On `open` the leaf is the last entry, and every append is `appendFileSync` with `parentId = in-memory leaf`.
- There is **no file locking and no re-read**. Two processes on one file at the same time would each append from their own stale leaf. The result is a silent fork or interleaved branches; the file stays valid JSONL, but the history diverges. A brand-new file is created with `openSync(…,"wx")`, so the second creator would throw EEXIST.
- **So the swap must be sequential:**
  1. Wait for idle (`agent_settled`, or the TUI's `piState` is idle or done).
  2. End the old process (`pty_close` or close stdin, then `end_session` tree-kill).
  3. Start the other mode with `--session <id-or-path>` (`--session-id` for a never-persisted new chat).
- The existing "release/resume" flow (`release()` → `activate()` → `startSession(resume)`) already does exactly this, so a per-unit "mode" toggle can reuse it.
- What does not survive a swap: TUI in-memory state such as the draft in the editor and queued steering. RPC `clear_queue` returns that text, so you can carry it over.

---

## 4. Implementation checklist

1. **Rust**
   - Add a module, e.g. `rpc.rs`: `spawn_rpc(...)`. Build the command the same way as `pty::spawn` (shared env builder; factor out `addon_env`, the copy, bgdesk, phone and playwright env, and the tokens), with `--mode rpc` + `--session <path|id>` / `--session-id` / `-c`.
   - Use `std::process::Command` with piped stdio, `CREATE_NO_WINDOW` (0x0800_0000) and `cwd`.
   - Threads:
     - stdout reader: split on `\n`, forward each line, or a 4 ms batch of lines, through `Channel` (`InvokeResponseBody::Raw` of the bytes, or `Json`).
     - stderr reader: keep a tail for error display. If the preload is relaxed for RPC, run `OscScanner` on stderr to keep 7581 and 7582.
     - waiter: emit `pty-exit`.
   - Storage: `AppState.ptys` holds `PtySession`, so either make it an enum (`Pty | Rpc`) or add `rpcs: Mutex<HashMap<String, RpcSession>>`. `end_session` needs only `pid` and a drop that closes stdin or kills.
   - Keep `fontes.set_root(tab, pid, …)` and `copias.abrir`, plus `touch_recent`, unchanged.
   - Commands: `rpc_start(tab, folder, project, generation, session, on_data: Channel)`, `rpc_send(tab, generation, line: String)` (validate it is one JSON object; append `\n`), `rpc_close(tab)`. Register each one in `generate_handler!`, `build.rs`, and `capabilities/ui.json`.
2. **preload.cjs and bridge**
   - Decide RPC behaviour: `tui` → "main" should include `mode==='rpc'`. Reporters write through `process.stdout.write`, which goes to stderr in RPC, so the TTY check can't stay.
   - At minimum, keep `copy`/`bindCopy` (autosave commits) and `bindFolders` for RPC main.
   - `trail.cjs` `restore()` and `bridge.js:31` gate on `ctx.mode==='tui'`.
   - These files belong to the app (instalador NSIS). `PI_VERSION` is pinned.
3. **questionnaire.ts** (profile): give it an RPC path through `ctx.ui.select`/`ctx.ui.input`, or a dedicated `pi.events` → Desktop channel. This change goes through the AGENTS.md process: NOTICE.md and DECISOES.md, keep CRLF, and preserve the original text.
4. **Frontend**
   - Add a `div.chat-pane` per unit in `#term-host`, with the transcript built from `get_messages` at start and then from events. `celular/app.js` (`htmlItem`, `md`) and `celular-core.ts` (`transcricao`) already turn pi messages into chat items and can be reused.
   - Composer: `prompt`, or `steer` when streaming. Esc → `clear_queue` + `abort`. Images go in as base64.
   - Dialogs from `extension_ui_request`. Map the slash commands. HUD from `get_session_stats`.
   - Status mapping (§2.4) feeds the existing `piState`, `blocked*`, `ready` and `unseen` logic.
   - Session id from `get_state` → `identifyChat()`.
   - `askCopyAgent` becomes a prompt; `copyPiCommand('/reload')` becomes a restart.
5. **Gaps to surface in the UI:**
   - No model or login → RPC exits 1. Offer to "open in terminal" for `/login`.
   - Untrusted projects get no trust prompt.
   - The `/mcp` and `/settings` built-ins are unavailable.
