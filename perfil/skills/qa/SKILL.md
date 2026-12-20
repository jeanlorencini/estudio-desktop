---
name: qa
description: Test web applications, Windows desktop applications, APIs, command-line tools, and projects that automate a browser, keyboard, mouse or clipboard or reach sites behind Cloudflare, through boot, input, states, regression paths, responsive layouts, screenshots, and structured user-facing QA.
license: Apache-2.0 (adapted from OhMyGame game-playtest; see ../../NOTICE.md)
---

# QA

Choose checks for affected risks, not a full pass by default. Reuse project checks and honor required checks. Add tests for meaningful behavior, regressions or boundaries, not wording or implementation trivia. After checks pass, repeat or broaden only for relevant changes, failures or new evidence.

## Choose The Pass

- `smoke`: start, reach the first actionable state and confirm primary input; build when the task requires it.
- `feature`: exercise the new behavior, its entry and exit states, failure cases, and nearby systems.
- `bug regression`: reproduce the old failure when possible, verify the fix, and check the nearest related paths.
- `visual`: capture representative states and inspect content visibility, hierarchy, clipping, and feedback.
- `performance`: measure the reported bottleneck with browser or runtime diagnostics before recommending optimization.

## Workflow

1. Read existing scripts and tests; select the relevant checks for the changed behavior. Build when compilation or packaging is at issue.
2. For browser checks, start the dev server in the background, use the Playwright tools, reuse one browser session, and close it and stop the server in the same turn even after failure. Inspect loading errors, failed requests and the affected state. For browser, input or clipboard automation, or a site behind Cloudflare or anti-bot protection, follow Protected Sites And Real Input Automation below. For a Windows desktop application, build it with bash but start it only with the BgDesk launch tool, then use its screenshot, click, key and type tools, and close it with desktop_stop. For an API, make real HTTP requests; for a command-line tool, run the real commands.
3. Exercise changed actions and related transitions with real input. Capture affected rendered states; DOM inspection alone cannot verify Canvas or WebGL output.
4. Check representative supported viewports when layout or input changes. Inspect built assets when packaging changes.

## Playwright Policy

- The Playwright tools (`mcp__playwright__*`) are the path for browser interaction and verification: navigate, snapshot, click, type, press keys, take screenshots, read console messages and network requests, and close.
- Prefer semantic targets such as role, name, test ID, or text for DOM controls. Use coordinates for canvas areas without a semantic target.
- For touch input, open a touch context inside `browser_run_code_unsafe` and use `tap`: `const ctx = await page.context().browser().newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const m = await ctx.newPage();` Close the context when done.
- Use a test-only bridge (`snapshot`, `reset`, `setSeed` or `step`) only as needed to reach or assert a state; still verify the relevant input and rendered result. Add a minimal test-only bridge only when real input cannot reliably reach or identify the affected state; normal behavior must not depend on it.
- The BgDesk tools (`mcp__bgdesk__*`) are the path for desktop applications: your own private desktop area that the user does not see. Never start a desktop application from bash, because it would open on the user's screen and take their input.
- Fall back to automation already owned by the project when the Playwright tools are unavailable, except for the cases in the next section.
- Do not install Playwright, Puppeteer, browser binaries, or other automation packages only to complete a check. Add test infrastructure only when the user asks for it or it is part of the requested implementation.
- If no visual runtime is available, use relevant existing checks and report the visual gap.

## Protected Sites And Real Input Automation

Mandatory when the project itself automates a browser, mouse, keyboard or clipboard, or accesses a site behind Cloudflare or other anti-bot protection. An ordinary web app tested through its own UI still uses the Playwright tools.

1. **BgDesk only.** Every test that reaches the real protected site, or exercises the project's own browser, input or clipboard automation, runs in BgDesk with the `mcp__bgdesk__*` tools, in your own area, which the user watches in the panel. Playwright and headless browsers do not count for these sites.
2. **No hidden BgDesk.** Never call `bgdesk.exe` or any BgDesk CLI from bash, and never create areas the panel does not show. If the project has its own BgDesk layer, start the project's process with `mcp__bgdesk__launch` and follow it with screenshots.
3. **Simulation is not verification.** Unit tests with a simulated browser, keyboard or clipboard are regression checks only. Before declaring an automation fix done, run a real, representative flow in BgDesk and capture screenshots of the key states. If that is impossible, say plainly that the fix was not verified in practice and why.
4. **Side effects.** If the real run sends e-mail, writes data or publishes anything, look for the project's test, dry-run or sandbox mode first; otherwise ask with questionnaire before running. Never skip the real test silently.
5. **No assumed blocking.** Do not name Cloudflare, captchas or blocking as a risk or a reason not to test unless you saw it in BgDesk. If it happens, use `mcp__bgdesk__ask_user` so the user takes over the screen, then continue.
6. **Cleanup and report.** Close your area with `desktop_stop`. In the summary, separate what was verified in BgDesk (with screenshots) from what only simulated tests covered.

## Judges

Judges are subagents that use the product as one kind of user and return PASS or FAIL with findings. Each one is a full separate session, so run them only when the user asks for judges, never on your own initiative. When a new project or a changed main flow would benefit, you may mention once in the final answer that they are available.

- `juiz-apressado`: hurried user who scans and clicks the first plausible thing.
- `juiz-novato`: first-time user with no explanation.
- `juiz-sabotador`: wrong input, repeats, interruptions, restarts and data loss.
- `juiz-veterano`: daily user repeating the main task, keyboard use and realistic data volume.

Run the judges the user names; when they ask for judges without naming any, run the ones the change affects. Run them in parallel. Give each one task message with everything it needs, because it sees nothing of this conversation: how to open the product (a URL with the dev server already running in the background, the built executable's absolute path for its own BgDesk launch, or the commands and folder for a command-line tool), the main task in the user's words from `docs/DESIGN.md`, where test data can go, and what changed. Keep the dev server running until every judge returns, then stop it.

Fix blocker and major findings, recheck them yourself, and run again only the judges that failed. Report minor findings you left open. A PASS from a judge is evidence from one simulated user, not proof that real users succeed.

Protect user data and sessions before resets or destructive setup. Check relevant clocks, independent invariants and rejected actions; report setup that skips part of the journey. Test continuous transitions when earlier state affects later use.

## Review Focus

Select only areas affected by the change:

- first actionable screen and control discoverability
- input feedback, timing, and state transitions
- obstruction, clipping, and responsive behavior
- screen or route transitions and reset behavior
- loading, missing assets, console errors, and blank states
- modal focus and touch controls where relevant
- status codes, output and error formats, and exit codes for APIs and command-line tools

Report issues by severity, reproduction, user impact and owner. Distinguish compilation, simulation, interaction, screenshots, listening, device checks and user feedback. A build or one screenshot is not a full test; automated metrics do not prove usability, sound quality or retention.

## Gotchas

- Git Bash's `/tmp` is not `/tmp` for the other tools: a file bash wrote to `/tmp/x.png` is not found by read, and Playwright only writes under the project or `.playwright-mcp`. Save screenshots and scratch files inside the project, or pass `cygpath -m` paths to read, and delete them before the turn ends.
