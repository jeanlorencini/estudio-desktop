---
name: cpp
description: Build and change C or C++ projects on Windows with MSVC and CMake (Visual Studio generator, developer environment, vcpkg), and verify with a warning-clean build, ctest and a real run.
metadata:
  facts: cpp
---

# C And C++

## Toolchain

- The compiler is MSVC from Visual Studio. `cl` and `link` are not on the Git Bash PATH, and that is expected.
- CMake projects: configure with `cmake -S . -B build` and build with `cmake --build build --config Debug`. Without `-G`, CMake picks the newest Visual Studio and finds MSVC by itself, with no developer environment needed. Outputs land in `build/Debug/`. Reuse an existing build folder and its generator; a generator change needs a fresh folder. Warning MSB8029 only means the project sits under the Temp folder.
- Anything that calls `cl`, `nmake` or Ninja directly needs the developer environment. Find Visual Studio with `"/c/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe" -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`, then write a small batch file and run it with `cmd //c build.cmd`; inline `cmd //c "call ..."` breaks because Git Bash escapes the quotes. The batch file holds two lines, `@call "<path>\VC\Auxiliary\Build\vcvars64.bat" >nul` and the command, such as `cl /nologo /utf-8 /EHsc main.cpp /Fe:app.exe`. Delete it afterwards unless the project keeps build scripts.
- Visual Studio solutions (`.sln`, `.vcxproj`) build with MSBuild from the same environment: `msbuild App.sln /p:Configuration=Debug /p:Platform=x64 /m`.
- Libraries: use what the project uses (vcpkg manifest `vcpkg.json`, FetchContent, vendored code). Do not download libraries by hand.

## Windows Pitfalls

- Source encoding: MSVC reads files in the system code page, so accented text breaks. Compile with `/utf-8` (in CMake: `add_compile_options(/utf-8)` under `if(MSVC)`).
- Text and paths for the Windows API are UTF-16: use the `W` functions and `std::wstring` at that boundary, or `std::filesystem::path`.
- A running executable locks its file: close it before rebuilding.
- DLLs must sit beside the executable or on PATH at run time; copy them with a post-build step instead of asking the user.

## Writing Code

- New projects: C++20 (`/std:c++20`), `/W4 /permissive-`, and `/utf-8`, set once in CMake for MSVC.
- RAII for every resource: `std::unique_ptr`, containers, scoped handles. No raw `new`/`delete` or manual `CloseHandle` paths that an early return can skip.
- `const` by default, `std::string_view` and `std::span` for non-owning views, `enum class`, no C-style casts, no macros where `constexpr` works.
- Check every Windows API and C library return value; report `GetLastError()` with context.

## Verification

1. Configure and build in Debug. Fix every error and every warning the change introduced (`/W4`).
2. Tests: `ctest --test-dir build -C Debug --output-on-failure` when the project has tests; add a small test or assert-based self-check for new non-trivial logic.
3. Behavior: run console programs from bash with real arguments and check output and exit code. Launch window programs only with the BgDesk launch tool, as `qa` describes.
4. Release builds when the task is about packaging or performance: `cmake --build build --config Release`.

Fix every error and run the failing step again until it passes. Do not report done with a failing step. Do not install clang-tidy or other analyzers unless asked; report what they would have covered.
