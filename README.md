<p align="center">
  <b>English</b> · <a href="README.pt-BR.md">Português (Brasil)</a>
</p>

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="Estúdio Desktop: one agent, testing your app live, right in front of you. On the right, the app with project tabs, the chat in the terminal and the panel showing the browser the agent is using">
</p>

<p align="center">
  <b>You ask, one agent builds your app and actually tests it, and you watch the test happen right next to the chat.<br>For web and Windows apps, with the model you already use.</b>
</p>

<p align="center">
  <a href="#why-estúdio">Why Estúdio</a> ·
  <a href="#one-agent-beats-the-orchestra">One agent beats the orchestra</a> ·
  <a href="#whats-included">What's included</a> ·
  <a href="#getting-started">Getting started</a>
</p>

<p align="center">
  <img src="./assets/readme/estudio-desktop.jpg" width="100%" alt="Screenshot of Estúdio Desktop: tabs for the cafeteria and api-pedidos projects at the top; on the left, the agent clicks the buttons through Playwright and confirms the total; on the right, the panel shows the cafeteria page with a total of R$ 31.00">
  <br>
  <sub>Real screenshot. We asked the agent to test an ordering page. It clicked the buttons and checked the R$ 31.00 total, while the same page showed up live in the panel.</sub>
</p>

> [!NOTE]
> The app interface is currently in Brazilian Portuguese. The agent replies in the language you write in.

## Why Estúdio

The model can be the same one you use in Claude Code or Codex. What changes is **what happens between your request and the delivery**.

- **You see the result instead of just reading about it.** The agent uses the app the way a person would, with clicks, typing and screenshots. The browser or app it is testing shows up live next to the chat. A passing build does not count as a test.
- **The method comes built in.** Real testing, design before code, a usability review and a note of what was left unverified apply to every conversation. You don't have to remember to ask or maintain your own prompt.
- **One well-equipped agent, not a herd.** We measured it: the same result for less than half the cost and in a fifth of the time ([proof below](#one-agent-beats-the-orchestra)).

### Compared with the alternatives

|  | **Estúdio** | Claude Code or Codex, unconfigured | Multi-agent orchestrators |
| --- | --- | --- | --- |
| **Who does the work** | One agent with a single context, from plan to test | One agent | Several agents handing work to each other |
| **Delivery method** | Built in: design, real testing, UX review and an honest summary | You write and maintain the instructions | Set by the workflow; agents sometimes skip steps |
| **Testing Windows apps** | In a hidden desktop area that doesn't take over your screen, one per conversation | Computer use runs on your screen | Depends on what you integrate |
| **Watching the test live** | A panel next to the chat that follows the tab | A browser pane in the Claude app | Logs and reports |
| **Cost and time** | Measured: 2.5× cheaper and 4.8× faster than an orchestrated workflow | Same as Estúdio, without the method | More model calls and more waiting |
| **Model** | Any Pi provider: Claude, OpenAI, Gemini, local models… | The vendor's | Varies |
| **Code** | Open and local; the whole profile is versioned in the repository | Closed | Varies |

Claude Code has come a long way and now also offers worktrees, phone control and a browser pane. Estúdio doesn't compete on the longest feature list. It bets on **a way of working that ships tested apps**, in a window where you can watch it happen.

## One agent beats the orchestra

We tested before deciding. Three real tickets were solved by a single agent and by a workflow with an orchestrator, an implementer and a reviewer (with Codex). Quality was measured by hidden tests no agent could see.

<p align="center">
  <img src="./assets/readme/um-agente.svg" width="100%" alt="Internal test with 3 tickets: the single agent passed 60 of 81 hidden tests, cost US$ 5.40 and took 19.7 minutes; the orchestrator, implementer and reviewer workflow passed 62 of 81, cost US$ 13.62 plus Codex and took 93.9 minutes">
</p>

- **Same quality.** The orchestrated workflow's two extra tests are within the noise: on the same ticket, a smaller model working alone passed more tests than the larger one.
- **Less discipline in the orchestrated workflow.** It followed the requested process in only 2 of 3 runs. In one, it skipped the review and made a forbidden commit.
- **Extra steps didn't help either.** Writing tests first, or planning, reviewing and adjusting, cost 1.5 to 2.1 times more on the first ticket, with no quality gain.

It was one run per workflow on each ticket, so variance was not measured. But the result matches published research:

<details>
<summary><b>What the studies found</b></summary>

| Study | What it found |
| --- | --- |
| [When Are Parallel Subagents Effective for Coding?](https://arxiv.org/abs/2611.33893) (Lyu et al., 2026) | On sampled tasks, parallel subagents raised the hidden-test rate by only 1 to 5 points, at up to **3.8×** the cost. **One sentence asking the single agent to check itself recovered most of the gain**, for a fraction of the cost |
| [Towards a Science of Scaling Agent Systems](https://arxiv.org/abs/2512.08296) (Google Research and DeepMind) | Across 260 configurations, the multi-agent effect ranged from **+80.8%** on decomposable tasks to **−70%** on sequential planning. Tool-heavy tasks suffered from coordination overhead |
| [When to fold subagents into your main agent loop](https://claude.com/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop) (Anthropic, 2026) | Across several deployments, **one agent with skills** often beat the subagent design on quality, frequently with lower cost and latency |
| [Single-Agent versus Multi-Agent LLM Systems for Automated Programming](https://liang-y-yu.github.io/publication/2025-10-01-paper-title-number-10) (Yu et al., 2025, submitted) | On 133 problems, the single agent scored 98.50% and the multi-agent system 97.74%, taking **4×** longer |
| [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657) (NeurIPS 2025) | Over 1,600 runs of 7 frameworks revealed 14 failure modes, including misalignment between agents and faulty verification of the result |

</details>

That's why Estúdio's rule is **one agent first, several when it pays off**. The self-check the first study found to be worth almost as much as subagents is already part of the method. Subagents remain available for independent reviews and the usability judges, when you ask or when the task demonstrably splits.

## What's included

### Testing you can watch

- **Web apps** through Playwright, in an isolated browser with no window. **Windows apps** through BgDesk, in a hidden desktop area: the agent clicks and types there while you keep using your PC.
- **The panel follows the tab.** It shows only what the agent in *this* conversation is using. <kbd>Ctrl+Shift+B</kbd> shows or hides it.
- **It asks for help when it needs it.** On a login, captcha or payment, the tab gets a mark and the taskbar button flashes. You take over the test area from the panel and hand it back.

### A product that's good to use, not just working

- **Design before code.** Every new project ships with a design document, visual direction, integrated art and a tested main flow, not a sketch.
- **Usability as part of done.** The UX skills (Norman's principles and Nielsen's heuristics) shape the screens and the review. Four judges simulate the hurried user, the beginner, the saboteur and the veteran.
- **An honest summary.** Every delivery ends with what changed, what was verified and **what was left unverified**.

### Many fronts, no mess

- **One project per tab**, each with its own agent. When you reopen, each tab resumes its conversation where it stopped. Idle tabs leave memory: with 3 live tabs, the app stayed between 112 and 114 MB ([measurements](RELATORIO.md#ram)).
- **Conversation copies.** When you open a second conversation in the same project, it works in an isolated copy (a *git worktree* on its own branch). Two conversations never edit the same file at the same time, and one button brings the work back when you decide.
- **Progress view.** In **Ferramentas** (Tools), see the current and next step of each conversation's plan without rereading the terminal.

### Your way

- **From your phone.** Continue the conversations open on your PC from an installable app (PWA), over a private Tailscale network, with no port open to the internet. The agent's questions reach you there too. [How it works](docs/CELULAR.md) (in Portuguese).
- **Add-ons per project.** Turn a skill or an MCP server on for the current folder only, or import one from a public GitHub repository. Other projects don't carry the extra context. [Details](docs/COMPLEMENTOS.md) (in Portuguese).
- **Included tools.** CodeGraph, so the agent maps who uses the code before touching it. Web search with sources, which also reads YouTube videos and Reddit threads. Optional memory across projects, from a notes vault of your own.

### A measured method, not an opinion

Changes to the method go through a [paired test](scripts/prova/LEIAME.md): same model, same tasks and hidden checks, before and after. Two examples: memory across projects took a test from 0 of 3 to 3 of 3, and one sentence telling the agent to check the computer before asking or assuming did the same.

## How it works

<p align="center">
  <img src="./assets/readme/como-funciona.svg" width="100%" alt="Four steps: project tab, real terminal running estudio.cmd, Pi with the Estúdio profile testing through Playwright or BgDesk, and the live panel">
</p>

The Desktop is the window (Tauri 2, xterm.js and ConPTY). The agent is [Pi](https://github.com/earendil-works/pi) with the **Estúdio profile**, versioned in [`perfil/`](perfil/NOTICE.md): prompt, skills, extensions and the [pinned versions](perfil/runtime/package.json) of Pi, Session HUD, CodeGraph and Playwright MCP. The terminal stays real: everything Pi does is still available.

## Getting started

**Requirements:** Windows 11 and **64-bit** Node.js **22.19 or later** (recommended: Node 24 LTS). No administrator rights or global Pi install needed.

**1. Prepare the profile.** From the clone root, in PowerShell:

```powershell
npm.cmd run setup
```

It installs the private runtime in `%USERPROFILE%\.pi-estudio`, with the prompt, skills, extensions and the `estudio.cmd` the Desktop uses.

**2. Install the app.** Build the installer from the clone. This needs the [Tauri prerequisites for Windows](https://v2.tauri.app/start/prerequisites/) (Rust, Visual Studio C++ tools and WebView2) and the [component's .NET SDK](components/bgdesk/global.json). If the SDK isn't on PATH, point `ESTUDIO_DOTNET` at `dotnet.exe`.

```powershell
npm.cmd ci
npm.cmd run build
```

Run the NSIS installer generated in `src-tauri/target/release/bundle/nsis/`. When it asks **"Incluir testes de aplicativos Windows?"** (include Windows app testing?), choose **Sim** (yes) to install BgDesk, or **Não** (no) if you only test web apps.

**3. Connect a model.** In a conversation, use `/login` to connect a subscription or an API key. Pick the model and effort in the corner of the text box.

> [!IMPORTANT]
> Credentials, conversations, logs and personal state don't come with the clone. Keep keys only in local configuration or the environment, never in Git.

<details>
<summary><b>BgDesk: first use, existing install and migration</b></summary>

**First use on a new Windows install:** enable background sessions once, in PowerShell as administrator: `& "$env:LOCALAPPDATA\Programs\BgDesk\bgdesk.exe" enable`. On the first connection, Windows asks for the **account password**, not the PIN. Estúdio never receives that password.

**Already have BgDesk?** **Sim** reuses a recognized version without interrupting sessions. An unknown copy is never overwritten. The installer only adds the `bgdesk` entry if it is missing from the MCP configuration. In a new tab, `/mcp` shows whether the tool is available.

**To replace an older version with the bundled one**, which links each test area to the tab that created it:

1. Save your work in the BgDesk areas and close Estúdio and other clients. From the BgDesk icon next to the clock, choose **Exit**.
2. In `%LOCALAPPDATA%\Programs`, rename **only the program folder** from `BgDesk` to `BgDesk-backup`. **Don't move `%LOCALAPPDATA%\BgDesk`**: that's the data folder.
3. Run the installer and choose **Sim**. In a new tab, the panel already uses the direct link.

A silent install only includes the component with `/BGDESK`. Uninstalling Estúdio keeps BgDesk. See the [origin of the bundled version](components/bgdesk/ORIGEM.md).

</details>

<details>
<summary><b>Web search: YouTube and Reddit</b></summary>

The `web_search` tool searches through Exa and reads pages through Jina Reader, both without an account, and falls back to Anthropic's search through CLIProxyAPI. If [uv](https://docs.astral.sh/uv/) is installed, setup also installs [Agent-Reach](https://github.com/Panniantong/Agent-Reach) 1.6.2, which reads YouTube captions and Reddit threads. [YouTube.js](https://github.com/LuanRT/YouTube.js) 18.3.0 is the YouTube fallback. Reddit needs your login, once:

```bat
%USERPROFILE%\.pi-estudio\agent-reach\agent-reach.cmd add reddit
%USERPROFILE%\.pi-estudio\agent-reach\agent-reach.cmd login reddit
```

The first command downloads its own browser (about 700 MB). A secondary account is safer, since Reddit may restrict accounts used for automation.

</details>

<details>
<summary><b>Update or recover an install</b></summary>

Running `npm.cmd run setup` again reuses a runtime of the same version and only fills in missing files. It never replaces your preferences, the launcher or the settings in `%USERPROFILE%\.pi-estudio\agent`.

- **Use this clone's launcher:** close Estúdio, rename `%USERPROFILE%\.local\bin\estudio.cmd` to keep a copy, and run setup again.
- **Incomplete runtime or a different version:** close the Desktop, rename only `%USERPROFILE%\.pi-estudio\runtime`, and run setup again. Don't delete the whole profile.

</details>

## Development

```powershell
npm.cmd run dev          # app in development mode (needs the Tauri prerequisites)
npm.cmd run test:setup   # installs into a throwaway profile and checks preservation
```

| Document | Topic |
| --- | --- |
| [docs/DESIGN.md](docs/DESIGN.md) · [docs/IDENTIDADE.md](docs/IDENTIDADE.md) | Installing from the clone and Estúdio's identity |
| [docs/ABAS.md](docs/ABAS.md) · [docs/CHATS.md](docs/CHATS.md) · [docs/COPIAS.md](docs/COPIAS.md) | Tabs, conversations and conversation copies |
| [docs/PAINEL.md](docs/PAINEL.md) · [docs/AVISOS.md](docs/AVISOS.md) | Session panel and the "waiting for you" notice |
| [DECISOES.md](DECISOES.md) · [RELATORIO.md](RELATORIO.md) | Technical decisions, tests and measured memory |

The design documents are in Portuguese.

## License

[MIT + NO CLAUDE (MITNC-1.0)](LICENSE). Anyone may use, change and distribute the project, except Anthropic and its affiliates, which get no rights to it, including for AI training. People who use Claude as a tool in their own work are not restricted. This is a source-available license, not an OSI-approved open source license. Versions published before December 22, 2026 were released under MIT.

Parts of the profile come from third-party projects and keep their original licenses. The origin of each one is listed in [`perfil/NOTICE.md`](perfil/NOTICE.md).
