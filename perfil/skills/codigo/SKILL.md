---
name: codigo
description: Write, change, fix, review or debug code in any language with construction discipline and a verification loop (compiler, type checker, linter, tests) that must pass before work is done. Routes to the skill for the project's language.
license: MIT (references/code-complete.mini.md from ciembor/agent-rules-books; see LICENSE-agent-rules-books.txt)
---

# Codigo

Use this skill whenever a task writes or changes code. It covers how to build; `fundacoes` covers architecture and `qa` covers behavior checks.

## Language Skill

Read the skill for each language the change touches. They hold the toolchain, Windows setup and the exact check commands:

- JavaScript or TypeScript, Node, Vite, React: `../javascript/SKILL.md`
- Rust, including Tauri back ends: `../rust/SKILL.md`
- C or C++, CMake, MSVC: `../cpp/SKILL.md`
- Python: `../python/SKILL.md`

Only the skills for the project's files are listed; a new project sees all of them until its files exist. For a language without a skill, find the project's own build, lint and test commands in its manifest, README or CI files and use them the same way.

## Before Writing

- Read the code the change touches and its callers. In a project with `.codegraph`, use codegraph to find symbols, callers and usages before editing.
- Follow the project's conventions: layout, naming, error handling, formatting, dependencies. Do not introduce a second style or a new dependency for a few lines.
- In an existing project, make the smallest complete change: reach every caller, test and config the change affects; add nothing the task does not need. In a new project, the `estudio` definition of done sets the scope (complete main flow, production art, real testing); this rule never shrinks it.

## Construction Discipline

For non-trivial construction (a new module, a complex routine, risky refactoring, debugging without an obvious cause, performance work), read and apply `references/code-complete.mini.md`. One-line fixes and copy changes do not need it.

Always keep:

- validation at trust boundaries (user input, files, network, other processes), and errors handled where they can be recovered or reported with context; never silently continue from corrupted state.
- names and types that make meaning and units explicit, shallow control flow, and comments only for intent the code cannot show.
- bug fixes at the root cause: reproduce, isolate, explain, fix, verify.

## Verification Loop

Code is not done until the project's own checks pass:

1. Run the language skill's check command (compiler or type checker, then linter) on the changed code. Use the project's configured scripts first.
2. Fix every error and warning the change introduced, then run the check again. Repeat until clean. Report pre-existing warnings you left untouched instead of hiding them.
3. Run the tests that cover the changed behavior; add one small test or assert-based self-check for new non-trivial logic (a parser, a branch-heavy rule, money, security).
4. Then use `qa` to verify real behavior: the app on screen, the API over HTTP, the command-line tool with real commands. A clean compile is not a behavior check.

Never claim a check you did not run. When a tool is missing, say which one and what remains unverified.

## Windows Shell

Commands run in Git Bash on Windows. Quote paths with spaces, prefer forward slashes, and give long builds an explicit timeout. Start desktop applications only through the BgDesk launch tool, never from bash.
