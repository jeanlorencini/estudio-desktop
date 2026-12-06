---
name: javascript
description: Build and change JavaScript or TypeScript projects on Windows (Node, Vite, React, Tauri front ends) with the project's package manager, and verify with the type checker, linter, tests and build.
metadata:
  facts: javascript
---

# JavaScript And TypeScript

## Toolchain

- The lockfile decides the package manager: `package-lock.json` npm, `pnpm-lock.yaml` pnpm, `yarn.lock` yarn, `bun.lock` bun. Never mix them or create a second lockfile. A new project uses npm.
- Declare every dependency in `package.json` with the manager's own command (`npm install x`, `npm install -D x`). Do not install packages globally for a project.
- TypeScript is not installed globally: run the project's own copy with `npx tsc` or its scripts.
- Respect `"type": "module"` and the project's module style; do not mix `require` into ESM code.

## Windows Pitfalls

- npm scripts run in `cmd.exe`: no `rm -rf`, `cp`, `&&`-chained `VAR=value cmd` or single-quoted arguments inside `package.json` scripts. Use Node scripts or tools the project already has.
- Stopping a background dev server: killing the npm process leaves Vite or Node children alive and the port busy. Record the PID and stop the tree with `taskkill //PID <pid> //T //F`, then confirm the port is free.
- Test runners default to watch mode in a terminal: use `npx vitest run` or `npx jest --watchAll=false`, never a bare `vitest`, which never returns.
- Case-insensitive file system: an import whose case differs from the file name works here and breaks on Linux CI. Match case exactly.

## Writing Code

- New TypeScript projects use `"strict": true`. Do not silence errors with `any`, `// @ts-ignore` or non-null `!`; narrow with checks, and type external data as `unknown` until validated.
- React: follow the rules of hooks, give list items stable keys, keep effects for synchronizing with outside systems only and clean them up; Strict Mode runs effects twice in development.
- Handle rejected promises: `await` inside `try` where the error can be reported, never a floating promise.
- Tauri front ends call Rust through `invoke`; read `../rust/SKILL.md` for the command contract and how to run the app.

## Verification

Run, in order, using the project's scripts when they exist:

1. Types: the `typecheck` script, or `npx tsc --noEmit` (`npx tsc -b` for project references). Fix every error.
2. Lint: the `lint` script when the project has one (ESLint, Biome). Fix what the change introduced. Do not add a linter the project does not use.
3. Tests: the `test` script in run mode (`npx vitest run`, `npx jest --watchAll=false`) for the changed behavior.
4. Build: `npm run build` (or the project's manager) when dependencies, configuration, imports or bundling changed. Read its warnings.
5. Behavior: start the dev server in the background, verify with the Playwright tools as `qa` describes, and stop the server tree before the turn ends. In a Tauri app the browser only previews screens; the final behavior check is the built executable through BgDesk, as `../rust/SKILL.md` describes.

Fix every error and run the failing step again until it passes. Do not report done with a failing step.
