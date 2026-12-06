---
name: python
description: Build and change Python projects on Windows with uv or a project virtual environment, UTF-8 safe I/O, and verify with ruff, a type checker, pytest and a real run; package Windows executables with PyInstaller.
metadata:
  facts: python
---

# Python

## Toolchain

- The project decides the tool: `uv.lock` uv, `poetry.lock` Poetry, `requirements.txt` a `.venv` with pip. A new project uses uv: `uv init`, `uv add <package>`, `uv run <script>`.
- Never install packages into the global Python. Without uv, create `.venv` with `python -m venv .venv` and call `.venv/Scripts/python` directly; activation scripts are unreliable from Git Bash.
- The `py` launcher picks versions (`py -3.12`); respect `requires-python` and `.python-version`.

## Windows Pitfalls

- Encoding: the console and `open()` default to the Windows code page, so accented text raises `UnicodeEncodeError` or turns into mojibake. Always pass `encoding="utf-8"` to `open()`, `read_text()` and `write_text()`, and run scripts with `PYTHONUTF8=1`.
- Paths: `pathlib.Path`, never string joins with `\`. `subprocess` with a list of arguments and `shell=False`.
- Window programs (tkinter, PySide, pywebview) start only through the BgDesk launch tool, with `.venv/Scripts/pythonw.exe` or `uv run` as the command.

## Writing Code

- Type hints on public functions; `dataclass` or `TypedDict` for structured data instead of loose dicts.
- Catch specific exceptions; never a bare `except:` or `except Exception: pass`. Use `with` for files, locks and connections.
- Keep entry points under `if __name__ == "__main__":` and logic in importable functions so it can be tested.
- Command-line tools: `argparse` with clear `--help`, exit codes, and errors on stderr.

## Packaging

For a Windows executable, use PyInstaller from the project environment (`uv run pyinstaller --onefile --windowed main.py` for GUI programs, without `--windowed` for console ones). Test the built `dist/*.exe`, not only the script: launch GUI builds through BgDesk, and run console builds with real arguments.

## Verification

Use the project's configured tools first. Otherwise `uvx` runs these without adding them to the project:

1. Lint and syntax: `uvx ruff check .` (and `uvx ruff format --check .` when the project uses ruff formatting). Fix what the change introduced.
2. Types: the project's checker (`mypy`, `pyright`), or `uvx pyright <changed files>` for typed code. Fix every error in changed code.
3. Tests: `uv run pytest -q` or `.venv/Scripts/python -m pytest -q` for the changed behavior; add a small test for new non-trivial logic.
4. Behavior: run the program for real with `PYTHONUTF8=1`, with representative input including accented text; GUI programs through BgDesk, as `qa` describes.

Fix every error and run the failing step again until it passes. Do not report done with a failing step.
