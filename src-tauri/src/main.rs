// Sem janela de console no build de release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod component;

fn main() {
    let mut args = std::env::args_os().skip(1);
    if args.next().as_deref() == Some(std::ffi::OsStr::new("--install-bgdesk")) {
        // nsExec's Unicode pipe recognizes UTF-16LE, not UTF-8 (which it reads as ANSI).
        use std::io::Write;
        let (message, code) = match component::from_installer(args.next()) {
            Ok(s) => (s, 0),
            Err(s) => (s.to_owned(), 1),
        };
        let bytes: Vec<_> = message.encode_utf16().flat_map(u16::to_le_bytes).collect();
        let _ = std::io::stdout().lock().write_all(&bytes);
        std::process::exit(code);
    }
    estudio_desktop_lib::run()
}
