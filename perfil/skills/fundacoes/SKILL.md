---
name: fundacoes
description: Set or repair application architecture, including stack choice, state ownership, input, assets, persistence, debugging, and performance boundaries.
license: Apache-2.0 (adapted from OhMyGame web-game-foundations; see ../../NOTICE.md)
---

# Fundacoes

Use this skill for architecture decisions or cross-cutting changes. For focused work in an established project, preserve its working boundaries and change only what the request requires.

## Choose The Stack

- Preserve the existing stack for features and bug fixes unless it blocks the requested outcome.
- For a new project, follow the stack defaults in `../estudio/SKILL.md` (browser, Windows desktop with Tauri 2, API, command-line, data, heavy computation), including its rule to ask once when it is unclear whether the product runs in the browser or as a Windows program.
- Prefer React only when React state and composition are genuine requirements.
- Keep a working framework or custom runtime when the user or project has already chosen it.

## Stable Boundaries

- Keep rules, entity identity, timers, workflows and persisted data independent of UI wording and view lifetimes. Share transitions across input paths; define relevant pause, resume, retry and reconnect behavior. Presentation adapts this state into the product's screens, audio and UI.
- Map keyboard, pointer, and touch inputs to named actions in one place.
- Keep text-heavy UI in DOM unless the visual design requires canvas or WebGL.
- Address assets through stable keys rather than scattering file paths through application code.
- Preserve existing saved data. Store versioned, serializable state; migrate on load and refuse destructive writes when data cannot be read. Verify recovery with the actual identity and storage location. Isolate test data from the user's data.
- Keep debug and performance probes removable or easy to disable.

Use the stack's existing boundaries; add layers only when ownership or lifecycle requires them. Validate external input, saved data, permissions and shared writes; trust established internal types and contracts. Add guards, retries, fallbacks or compatibility only for concrete failure modes, with explicit recovery; never hide errors with defaults.

## Before Implementation

For a new or substantially changed project, establish:

- product fantasy and primary actions
- main flow, success, failure, and recovery behavior
- input model (screens, endpoints or commands)
- state and rendering ownership
- asset organization and loading states
- interface surfaces
- persistence, debug, and performance expectations

Once the stack is clear, continue with the relevant skill rather than expanding the architecture indefinitely.
