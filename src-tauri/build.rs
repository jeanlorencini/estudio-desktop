use std::path::{Path, PathBuf};

fn main() {
    // Em desenvolvimento, o conpty.dll e o OpenConsole.exe atuais (NuGet
    // Microsoft.Windows.Console.ConPTY, MIT) precisam ficar ao lado do executável,
    // como o instalador faz pelos "resources" do tauri.conf.json.
    if let Ok(out) = std::env::var("OUT_DIR") {
        // OUT_DIR = target/<perfil>/build/<pacote>/out
        let profile_dir: PathBuf = Path::new(&out).ancestors().nth(3).unwrap().to_path_buf();
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("conpty");
        let _ = std::fs::create_dir_all(profile_dir.join("x64"));
        let _ = std::fs::copy(src.join("conpty.dll"), profile_dir.join("conpty.dll"));
        let _ = std::fs::copy(
            src.join("x64").join("OpenConsole.exe"),
            profile_dir.join("x64").join("OpenConsole.exe"),
        );
    }
    println!("cargo:rerun-if-changed=conpty");
    // ACL do app: cada comando precisa de permissão explícita na capability (só a webview "ui" tem).
    let commands = &[
        "init",
        "pick_folder",
        "confirm_restart",
        "pty_start",
        "pty_write",
        "pty_resize",
        "panel_layout",
        "panel_subscribe",
        "panel_watch",
        "panel_state",
        "panel_frame_done",
        "panel_control",
        "panel_control_close",
        "open_url",
    ];
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(commands)),
    )
    .expect("tauri-build falhou");
}
