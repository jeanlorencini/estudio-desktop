---
description: Revisão independente da mudança em duas ondas, com subagentes de contexto limpo
argument-hint: "[foco ou intervalo do git]"
---
Review ${@:-the uncommitted changes and the commits of this conversation} with fresh context windows, in two waves.

Wave 1, in parallel, one `reviewer` subagent per angle. Give each the exact scope (the git range or file list), what the change is supposed to do in my words, and the paths of the project's rules (`AGENTS.md`, `docs/DESIGN.md` and the relevant skill files), because it sees nothing of this conversation:
- correctness: bugs, broken edge cases and error handling in the changed behavior;
- callers and regressions: every caller, test and config the change touches, and behavior that used to work;
- project rules: what the change violates in the rules and documents you passed.

Wave 2: one more `reviewer` subagent that receives every finding from wave 1 and tries to refute each one by reading the code. Keep only the findings it confirms.

Then fix the confirmed critical findings and warnings, verify the fixes, and report what was confirmed, what was refuted and what you left open.
