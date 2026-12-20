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
        "tabs_save",
        "recent_list",
        "chat_list",
        "addons_catalog",
        "addons_choose",
        "addons_root",
        "addons_folders",
        "addons_github_preview",
        "addons_github_install",
        "addons_add",
        "attention",
        "pick_folder",
        "confirm",
        "set_title",
        "pty_start",
        "pty_write",
        "pty_resize",
        "pty_close",
        "celular_abas",
        "celular_aberta",
        "celular_status",
        "celular_ligar",
        "celular_parear",
        "celular_revogar",
        "shell_start",
        "shell_write",
        "shell_resize",
        "shell_close",
        "shell_activity",
        "clipboard_text",
        "panel_layout",
        "panel_subscribe",
        "panel_watch",
        "panel_state",
        "panel_set_active",
        "panel_wake",
        "panel_frame_done",
        "panel_control",
        "panel_control_close",
        "close_ack",
        "close_cancel",
        "app_exit",
        "open_url",
        "open_folder",
        "copia_precisa",
        "copia_criar",
        "copia_preparar",
        "copia_script",
        "copia_estado",
        "copia_info",
        "copia_ajustes",
        "copia_remover",
        "copia_git_init",
    ];
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(commands)),
    )
    .expect("tauri-build falhou");
}
