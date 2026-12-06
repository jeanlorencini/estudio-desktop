---
name: ui
description: Design visual direction and key screens and implement restrained, themed interfaces with intentional art, responsive layouts, touch controls, and clear feedback.
license: Apache-2.0 (adapted from OhMyGame game-ui-frontend; see ../../NOTICE.md)
---

# UI

Build interface surfaces that support the user's task rather than turning the product into a generic dashboard. Preserve an established visual language when modifying an existing project.

## Visual Direction

Before substantial UI work, identify the product's fantasy, primary actions, information hierarchy, material language, typography, palette, and motion tone. Use CSS variables for shared theme values.

Make key screens depict real information and actions. Carry the world's shapes, materials, and palette into icons, frames, and buttons.

## Layout Rules

- Protect the main content and the primary action area.
- Keep only information needed for current decisions persistent. Group secondary information and rare actions in contextual panels or menus; avoid simultaneous button strips along the top, side, and bottom.
- Prefer icons with values or short labels. Keep short labels for unfamiliar icons and put explanations in tooltips, onboarding, or help. Use contextual prompts and transient feedback instead of permanent instruction panels.
- Keep content readable over motion without flattening it beneath excessive panels or blur.
- Do not use landing-page heroes inside an application, generic dashboard grids, decorative card stacks, or large explanatory text over the working area.

## UI Art

- Prefer generated art for theme-specific icons, button skins, frames, and panel textures when configured media tools are available. Reuse approved assets and shared visual references; check readability at actual scale.
- Keep dynamic text, numbers, layout, hit areas, and interaction states in code, using DOM for text-heavy surfaces. Prepare transparent or scalable skins as needed; keep simple bars and geometric controls lightweight.

## Responsive And Input Behavior

- Design at both wide and narrow sizes without horizontal overflow.
- Respect safe areas and ensure the smallest supported viewport remains usable.
- Provide touch targets and control placement appropriate to mobile use when mobile is in scope.
- Block background input under menus, dialogs, and overlays.
- Make focus, loading, pause, and resume states explicit.
- Respect reduced-motion preferences for nonessential UI motion.

## Change Modes

- For a feature, connect UI state to the actual state owner rather than duplicating it locally.
- For a visual bug, reproduce the affected viewport and state before changing layout rules.
- For polish, give feedback a priority and lifetime. Keep critical events discoverable without frequent flashes, sounds or popups overwhelming use. Preserve the intended style and meaningful participation; visual restraint must not remove expressive art, useful labels or desired controls.

Inspect affected screens and overlay states on supported viewports. Use `../qa/SKILL.md` to select relevant visual checks.
