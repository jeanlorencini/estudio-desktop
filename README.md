<p align="center">
  <b>English</b> · <a href="README.pt-BR.md">Português (Brasil)</a>
</p>

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="Estúdio Desktop: the agent's terminal and the screen it is testing, side by side in one window">
</p>

<p align="center">
  <b>A Windows app for working with the <a href="https://github.com/earendil-works/pi">Pi</a> coding agent: the chat runs in a real terminal, and next to it you watch the browser or app the agent is testing, live.</b>
</p>

<p align="center">
  <a href="#why-estúdio">Why Estúdio</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#what-it-does">What it does</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="docs/DESIGN.md">Design</a>
</p>

<p align="center">
  <img src="./assets/readme/estudio-desktop.jpg" width="100%" alt="Screenshot of Estúdio Desktop: tabs for the cafeteria and api-pedidos projects at the top; on the left, Pi clicks the buttons through Playwright and confirms the total; on the right, the panel shows the cafeteria page with a total of R$ 31.00">
  <br>
  <sub>Real screenshot: we asked the agent to test an ordering page. It clicked through Playwright and checked the total, while the panel showed the same page.</sub>
</p>

> [!NOTE]
> The app interface is currently in Brazilian Portuguese. The agent replies in the language you write in.

## Why Estúdio

The model can be the same one you use in Claude Code or Codex. What changes is **the method that comes with every conversation**, and the choice of **one well-equipped agent instead of an agent factory**.

### What the agent does without being asked

With Claude Code or Codex and no instructions of your own, each item below depends on you remembering to ask. In Estúdio, they live in the [profile prompt](perfil/prompt.md) and [skills](perfil/skills) and apply to every conversation:

| Rule | How Estúdio works |
| --- | --- |
| **Real testing** | Uses the app with real input and screenshots, because "a successful build alone is not a test". Tests web apps through Playwright and Windows apps through BgDesk, in a hidden desktop area that never takes over your screen |
| **Honest wrap-up** | Ends with what changed, what was checked and **what was left unverified** |
| **Complete new projects** | Delivers a design document, visual direction, integrated art and a main flow that works and has been tested, not a sketch |
| **Existing projects preserved** | Makes the smallest reliable change without undoing your edits. Before editing, it maps who uses the affected code with CodeGraph |
| **Design and usability** | Sends `docs/DESIGN.md` along with every message and reviews screens against Nielsen's heuristics and Norman's principles |
| **Lean context** | Shows the JavaScript, Rust, Python or C++ skills only when the project has their files |
| **Built for Windows** | Starts servers on a free port and stops them by PID and start time, without killing any other process |

Relevant changes to the prompt and skills go through a [paired evaluation](scripts/prova/LEIAME.md): same model, same tasks and hidden checks, before and after.

### One agent, not a factory

We tested this before deciding. In an internal trial in December 2026, three real tickets were solved by a single agent and by workflows with more agents (orchestrator, implementer and a Codex reviewer). Quality was measured with hidden tests that no agent could see.

<p align="center">
  <img src="./assets/readme/um-agente.svg" width="100%" alt="Internal trial with 3 tickets: the single agent passed 60 of 81 hidden tests, cost US$ 5.40 and took 19.7 minutes; the orchestrator, implementer and reviewer workflow passed 62 of 81, cost US$ 13.62 plus Codex and took 93.9 minutes">
</p>

- The orchestrated workflow's 2 extra passing tests are most likely noise. On the same ticket, a smaller model working alone passed more tests than the larger one.
- The orchestrated workflow followed the requested process in only 2 of 3 runs. In one, it skipped the review and made a forbidden commit.
- Two intermediate workflows (tests before implementation; plan, review and fix) cost 1.5 to 2.1 times more on the first ticket, with no quality gain.

Each workflow ran once per ticket, so variance was not measured. The results match published research:

| Study | What it found |
| --- | --- |
| [When Are Parallel Subagents Effective for Coding?](https://arxiv.org/abs/2611.33893) (Lyu et al., 2026) | On randomly drawn tasks, parallel subagents raised hidden-test pass rates by only 1 to 5 points, at up to **3.8×** the cost. **One sentence telling the single agent to check itself** (probe the reference program first) **recovered most of that gain**, at a fraction of the cost. A smaller replication with Opus 5.5 on Claude Code showed similar patterns |
| [Towards a Science of Scaling Agent Systems](https://arxiv.org/abs/2512.08296) (Google Research and DeepMind) | Across 260 configurations, the effect of multiple agents ranged from **+80.8%** on decomposable tasks to **−70%** on sequential planning. Tool-heavy tasks paid a coordination overhead |
| [When to fold subagents into your main agent loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop) (Anthropic, 2026) | Across several deployments, **a single agent with skills** frequently outperformed the subagent design on quality, often at lower cost and latency |
| [Single-Agent versus Multi-Agent LLM Systems for Automated Programming](https://liang-y-yu.github.io/publication/2025-10-01-paper-title-number-10) (Yu et al., 2025, submitted) | On 133 problems, the single agent scored 98.50% and the multi-agent system 97.74%, while taking **4×** longer |
| [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657) (NeurIPS 2025) | Over 1,600 traces from 7 frameworks revealed 14 failure modes, including misalignment between agents and weak verification of the result |

That is why Estúdio follows **single agent first, more agents when it pays off**. The main agent plans, implements and verifies with one shared context, and the self-checking that the first study found worth almost as much as subagents is already in the prompt. Subagents are still available: the usability judges and independent reviews run when you ask, or when a task clearly splits into independent parts.

## What it does

- **One project per tab, each with its own agent.** Leave one project working and switch to another. When reopened, every tab resumes its conversation where it stopped. <kbd>Ctrl+Shift+T</kbd> opens a project, <kbd>Ctrl+Tab</kbd> switches tabs and <kbd>Ctrl+Shift+N</kbd> starts another chat in the same project.
- **The test screen next to the chat.** The panel shows only what the agent in *this* tab is using: the hidden Playwright browser, or the BgDesk area where it tests a Windows app. <kbd>Ctrl+Shift+B</kbd> shows or hides the panel.
- **Tells you when the agent is waiting.** A question, a login or a request for help marks the tab, and the taskbar button flashes if the window is behind another one. From the panel, you can take control and hand it back.
- **Project terminal.** The panel's **+** opens a shell in the project folder (PowerShell 7, Windows PowerShell or `cmd`), so you can run commands without disturbing the agent.
- **Light on memory.** Idle tabs are released from memory and come back through the conversation id. With 3 live tabs, the app used 112 to 114 MB of private memory and at most 270 MB of commit ([measurements, in Portuguese](RELATORIO.md#ram)).

**Task tracking:** in **Ferramentas → Acompanhamento**, see the current and next steps of this conversation’s plan. On resume, **Último registro** distinguishes the last recorded plan from live work. [How it works (Portuguese)](docs/acompanhamento/INTEGRACAO.md).

**Per-project add-ons:** open **Complementos**, type a name (such as `Unreal`), and enable the skill or MCP server for just that folder. The catalog discovers local and built-in items; **Adicionar** can import from a public GitHub repository into the Desktop's private library. [Discovery, pending conversations and connection checks (Portuguese)](docs/COMPLEMENTOS.md).

## How it works

<p align="center">
  <img src="./assets/readme/como-funciona.svg" width="100%" alt="Four steps: project tab, real terminal running estudio.cmd, Pi with the Estúdio profile testing through Playwright or BgDesk, and the live panel">
</p>

The Desktop app is the window (Tauri 2, xterm.js and ConPTY). The agent is Pi with the **Estúdio profile**, versioned in [`perfil/`](perfil/NOTICE.md): prompt, skills, extensions and [pinned versions](perfil/runtime/package.json) of Pi, Session HUD, CodeGraph and Playwright MCP. Setup installs a copy of this profile for each Windows account.

## Getting started

**Requirements:** Windows 11 and Node.js **22.19 or later, 64-bit** (Node 24 LTS recommended). Installing the profile and Desktop app requires neither administrator rights nor a global Pi install.

### 1. Set up the profile

From the root of the clone, in PowerShell:

```powershell
npm.cmd run setup
```

Setup installs the private runtime in `%USERPROFILE%\.pi-estudio`, with the prompts, skills, extensions and the `estudio.cmd` launcher the Desktop app uses.

### 2. Install the app

The Estúdio Desktop 0.8.0 x64 installer includes BgDesk as an option. **If you already use an older BgDesk and want each test area linked directly to its tab**, start with the [migration steps](#migrate-an-existing-bgdesk-install) so you only need to run the installer once.

To **build** the installer from a clone, install the [Tauri prerequisites for Windows](https://v2.tauri.app/start/prerequisites/) (Rust, Visual Studio C++ build tools and WebView2) and the [component's .NET SDK](components/bgdesk/global.json). Set `ESTUDIO_DOTNET` to the SDK's `dotnet.exe` if it is not on PATH. Run:

```powershell
npm.cmd ci
npm.cmd run build
```

Run the NSIS installer generated in `src-tauri/target/release/bundle/nsis/`.

### 3. Connect a model

In a conversation, run `/login` to connect a subscription or API key from one of Pi's providers. Then pick the model and effort in the top-right corner of the input box. `/hud` switches back to Pi's default look.

> [!IMPORTANT]
> Credentials, conversations, logs and personal state never come from the clone. Keep keys in your local configuration or environment, never in Git.

## Web research

The `web_search` tool runs each search in a separate call and returns only the answer with its sources. It searches with Exa and reads pages with Jina Reader, both without an account, and falls back to Anthropic's search through CLIProxyAPI.

If [uv](https://docs.astral.sh/uv/) is installed, setup also installs [Agent-Reach](https://github.com/Panniantong/Agent-Reach) 1.6.2 in `%USERPROFILE%\.pi-estudio\agent-reach`. With it, `web_search` reads YouTube subtitles and Reddit posts with their comments. Without uv, everything else still works. Setup also installs [YouTube.js](https://github.com/LuanRT/YouTube.js) 18.3.0 with npm in `%USERPROFILE%\.pi-estudio\youtubejs`; when Agent-Reach fails on YouTube, or is not installed, `web_search` uses it right away. Reddit needs your login, once:

```bat
%USERPROFILE%\.pi-estudio\agent-reach\agent-reach.cmd add reddit
%USERPROFILE%\.pi-estudio\agent-reach\agent-reach.cmd login reddit
```

The first command downloads a dedicated browser (about 700 MB). The second opens it so you can sign in; a secondary account is safer, because Reddit may restrict accounts used by automation.

## Visual testing tools

| Tool | Used for | Installation |
| --- | --- | --- |
| **Playwright MCP** | Web apps, in your installed Microsoft Edge, isolated and windowless | Comes with setup; no browser download |
| **BgDesk** | Windows apps and screen, keyboard and mouse automation, in a hidden desktop area | Optional Desktop installer component, runtime included |

When the installer asks **“Incluir testes de aplicativos Windows?”** (include Windows app tests):

- **Only testing web apps?** Select **Não** (No). Playwright stays available and nothing is removed.
- **No BgDesk installed yet?** Select **Sim** (Yes). The bundled version keeps **End session** and links each test area to the tab that created it, including areas opened by subagents. There is no separate switch to turn this on.
- **Already have BgDesk?** **Sim** reuses a recognized version without interrupting sessions. With the public 2.0.0 release or the earlier “End session” build, the panel still uses the old matching method. To switch, follow the [migration steps](#migrate-an-existing-bgdesk-install). An unrecognized copy is never overwritten.

With **Sim**, the installer adds `bgdesk` only if it is missing from your existing MCP configuration. If you do not have a Pi profile yet, set it up as described in step 1. In a new tab, `/mcp` shows whether the tool is available.

**First use on a new Windows PC:** enable background sessions once in an elevated PowerShell: `& "$env:LOCALAPPDATA\Programs\BgDesk\bgdesk.exe" enable`. At the first connection, Windows asks for the **account password**, not a PIN. Estúdio does not receive that password.

### Migrate an existing BgDesk install

To switch from an older version to the one bundled with Estúdio, make the backup **before running the installer**:

1. Save work in all BgDesk areas, then close Estúdio and any other clients using those areas. From the BgDesk icon in the system tray, select **Exit**.
2. In File Explorer, open `%LOCALAPPDATA%\Programs` and rename **only the program folder** from `BgDesk` to `BgDesk-backup` (or another unused name). **Do not move `%LOCALAPPDATA%\BgDesk`**: that folder contains user data.
3. Run the current installer and select **Sim**. Open Estúdio and start a new tab: its panel now uses direct per-tab association. You do not need to rerun Pi setup or edit your existing profile.

Silent installation only includes the component with `/BGDESK`. Uninstalling Estúdio leaves the shared BgDesk installation in place. See [component provenance](components/bgdesk/ORIGEM.md).

## Updating an existing install

Running `npm.cmd run setup` again reuses a runtime of the same version and only fills in missing files. It never replaces your preferences, the launcher or the settings in `%USERPROFILE%\.pi-estudio\agent`.

<details>
<summary><b>Switch the launcher or recover an incomplete runtime</b></summary>

- **Use this clone's launcher:** close Estúdio, rename `%USERPROFILE%\.local\bin\estudio.cmd` to keep a copy and run setup again.
- **Incomplete runtime or different version:** close the Desktop app, rename only `%USERPROFILE%\.pi-estudio\runtime` and run setup again. Do not delete the whole profile.

</details>

## Development

```powershell
npm.cmd run dev          # app in development mode (needs the Tauri prerequisites)
npm.cmd run test:setup   # installs into a throwaway profile and checks preservation
```

The design notes are in Portuguese:

| Document | Topic |
| --- | --- |
| [docs/DESIGN.md](docs/DESIGN.md) | Installing from a clone: flow, limits and acceptance |
| [docs/ABAS.md](docs/ABAS.md) · [docs/CHATS.md](docs/CHATS.md) | Project tabs, resumed conversations and multiple chats |
| [docs/PAINEL.md](docs/PAINEL.md) · [docs/AVISOS.md](docs/AVISOS.md) | Session panel and the "waiting for you" notice |
| [DECISOES.md](DECISOES.md) · [RELATORIO.md](RELATORIO.md) | Technical decisions, tests and measured memory |

## License

[MIT](LICENSE). Parts of the profile come from third-party projects and keep their original licenses. The origin of each one is listed in [`perfil/NOTICE.md`](perfil/NOTICE.md).
