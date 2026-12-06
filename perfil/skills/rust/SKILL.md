---
name: rust
description: Build and change Rust projects on Windows, including Tauri 2 apps (commands, capabilities, the debug executable), and verify with cargo check, clippy, fmt, tests and a real launch through BgDesk.
metadata:
  facts: rust tauri
---

# Rust

## Toolchain

- rustup and cargo target MSVC on Windows; cargo finds Visual Studio's linker by itself. `link.exe not found` means the Visual Studio C++ build tools are missing: report it instead of switching to the GNU toolchain.
- First builds are slow: give `cargo build` a timeout of 10 minutes or more. Do not run `cargo clean` without a reason; it throws away minutes of compiled dependencies.
- Add dependencies with `cargo add`, using crates the project already depends on first.

## Windows Pitfalls

- A running executable locks its file: a rebuild fails with `Access is denied (os error 5)` or `failed to remove file`. Close the app (BgDesk `desktop_stop`) before rebuilding.
- Paths: use `std::path::Path` and `PathBuf`, never string concatenation with `/` or `\`.
- Console text: Windows terminals may not be UTF-8; keep log output ASCII-safe or write to files.

## Writing Code

- Return `Result` and propagate with `?`. No `unwrap()` in non-test code; use `expect("why this cannot fail")` only for real invariants. Use `thiserror` or `anyhow` only if the project already does.
- Keep ownership simple: borrow where possible, clone deliberately, avoid `Rc<RefCell<…>>` webs. No `unsafe` unless the task requires it, with a `// SAFETY:` comment.
- Shared state across threads: `Arc<Mutex<…>>` held briefly; never hold a lock across `.await`.

## Tauri 2

- Layout: front end at the root (`package.json`, read `../javascript/SKILL.md`), Rust in `src-tauri/` with `tauri.conf.json`, `Cargo.toml` and `capabilities/`.
- A command needs three things: `#[tauri::command]` on the function, its name in `tauri::generate_handler![...]` in the builder, and permission in a capability file when it comes from a plugin. A missing step fails only at runtime ("command not found" or "not allowed").
- Arguments are camelCase in JavaScript `invoke("save", { filePath })` and snake_case in Rust `file_path`. Return `Result<T, String>` or a serializable error so the front end gets a message, not a panic.
- Keep heavy work out of the main thread: async commands or `tauri::async_runtime::spawn`.
- Do not run `tauri dev` from bash: it opens a window on the user's screen. Build the debug executable and launch it through BgDesk.
- Fast visual iteration: `npm run dev` serves the front end alone, and the Playwright tools can check layout and screens that do not call Rust. Outside Tauri every `invoke` fails, so a browser check never verifies a flow that reaches Rust and never replaces the final check below.

## Verification

1. `cargo check` (in Tauri: `cargo check --manifest-path src-tauri/Cargo.toml`). Fix every error.
2. `cargo clippy --all-targets` and fix the warnings the change introduced; `cargo fmt` to format (`cargo fmt --check` when the project enforces it in CI).
3. `cargo test` for the changed behavior; add a unit test for new non-trivial logic.
4. Behavior, always for Tauri apps before reporting done: build with `cargo build` or, in Tauri, `npm run tauri build -- --debug --no-bundle` (front end included) and launch `target/debug/<name>.exe` (Tauri: `src-tauri/target/debug/<name>.exe`) with the BgDesk launch tool, as `qa` describes. Close it with `desktop_stop` before the next build.

Fix every error and run the failing step again until it passes. Do not report done with a failing step.
