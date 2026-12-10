---
name: estudio
description: Create complete web applications, APIs, services and command-line tools from short ideas, coordinating design documents, visual direction, art, implementation, and real testing; route changes that span specialist domains.
license: Apache-2.0 (adapted from OhMyGame web-game-studio; see ../../NOTICE.md)
---

# Estudio

Use this skill for new projects and work that spans multiple domains or has no clear implementation path. Preserve an existing project's stack and conventions unless the user explicitly asks for a migration.

## Classify The Work

Choose the task mode before choosing technology:

- `create`: deliver a coherent product with a complete main flow, intentional art when it has an interface, clear controls, error or recovery behavior, and user feedback.
- `feature`: trace the existing architecture, define the integration points, implement the requested behavior, and check nearby regressions.
- `bugfix`: reproduce or establish evidence, identify the cause, make the smallest reliable fix, and rerun the affected flow.
- `polish`: tie visual, audio, input, or performance changes to a named user-facing improvement.
- `refactor`: preserve observable behavior while improving internal boundaries.

Do not turn a focused feature or bug request into a redesign of the whole project.

## Create A Project

Apply the requested scope: discussion, design-only, prototype, and explicitly requested minimal scope override the corresponding creation defaults.

1. Read the workspace. Resolve the product fantasy (the experience it promises the user), main flow, controls (screens, endpoints or commands), success/failure/recovery behavior, first working scope, and visual direction. Record these decisions and an asset list with roles, specifications, sources, and runtime destinations in the main design document `docs/DESIGN.md`. Build on an existing design when present.
2. With an interface, use `ui` for visual direction and key screens. Without one, record the contract (requests and responses, commands and flags, output and error formats) in the design document.
3. Connect real input, rules, presentation and persistence in a small working slice before scaling content or asset production. Identify the meaningful choice and feedback in the user's main action; test the riskiest assumption, including representative art or audio when central to the experience. Use the result to revise or continue without adding an approval checkpoint. A prototype is evidence for its purpose, not proof that the product works for its users.
4. Reuse suitable assets and create missing production art for the illustrations, icons, empty states, and themed UI elements the product needs. Use code drawing for simple geometry, particles, and dynamic UI. Share assets and variants where appropriate; cover the product's needs without a fixed image quota. Keep the design document consistent with meaningful implementation decisions.
5. Use `qa` to exercise primary actions, the main flow, failure/recovery, and representative viewports or inputs. Check the asset list against actual files and runtime usage, then inspect screenshots for visual consistency, legibility, missing art, and obstruction. Repair shortcomings and recheck affected states before delivery; empty placeholders and unused files do not establish visual completion.

When a required asset cannot be produced because a tool is unavailable or fails, use a coherent substitute and disclose that gap. Implementation convenience alone is not a reason to replace required production art with placeholders. When visual inspection is unavailable, report what remains unverified. Do not retry an unchanged failing operation indefinitely.

## Route By Domain

Read only the specialist skills needed for the request:

- Architecture, stack choice, state, input, persistence, or performance boundaries: `../fundacoes/SKILL.md`
- Writing, changing, fixing or debugging code, and its verification loop: `../codigo/SKILL.md`, which routes to the skill for the project's language (`javascript`, `rust`, `cpp`, `python`). Once the stack is chosen for a new project, read that language skill before creating its files.
- Visual direction, key screens, menus, responsive layout, or touch controls: `../ui/SKILL.md`
- Browser smoke tests, API or CLI checks, regression checks, visual QA, or user judges when the user asks for them: `../qa/SKILL.md`

When the request already has one clear domain, use that specialist directly. For mixed work, keep one plan and one definition of done across all specialists; reconcile new requests with unfinished commitments. Preserve meaningful user choices when automating repetition.

## Stack Defaults

- Keep the current stack when modifying an existing project. A stack the user names always wins.
- For a new project, first decide where it runs. When the request does not make clear whether it runs in the browser or as an installed Windows program ("an app for..."), ask once with questionnaire before creating files, then continue without further approval checkpoints.
- Browser application: TypeScript with Vite; use React when the interface has meaningful state and composition. Plain HTML, CSS and TypeScript when the scope is small or the user asks for it.
- Windows desktop program: Tauri 2, with the interface in TypeScript and Vite and the core in Rust.
- API or service: Node with TypeScript unless the domain calls for another language.
- Command-line tool: the language of the ecosystem it serves; otherwise Node with TypeScript or Python.
- Data processing, automation, spreadsheets or local AI models: Python, also as the core behind a Tauri or web interface when those libraries are the point.
- Heavy computation, hardware access, or real-time audio and video: Rust; C++ only when an essential library exists only in C++.
- Record the chosen stack and the reason in `docs/DESIGN.md`, then read the language skill before creating the project's files.

## Workspace Contract

- Follow the workspace's `AGENTS.md`. In an existing project, preserve its build tool and output layout unless the user requests a migration.
- Keep run and build commands working.
- Make interfaces responsive without horizontal overflow.
- Do not leave a development server running after the turn.
- Verify in proportion to the change. Never claim visual or behavior checks that were not actually performed.
- Give a new project a short `README.md`: what it is, how to run, test and build it. For a richer README, its visuals, or preparing and publishing the repository, read `../repositorio/SKILL.md`.
