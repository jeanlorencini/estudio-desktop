//! Terminal real: ConPTY (conpty.dll + OpenConsole.exe atuais, ao lado do executável)
//! executando `estudio.cmd` sem alteração.

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::io::{Read, Write};
use std::path::PathBuf;

pub struct PtySession {
    pub generation: u64,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

impl PtySession {
    pub fn write(&mut self, data: &[u8]) -> std::io::Result<()> {
        self.writer.write_all(data)?;
        self.writer.flush()
    }

    pub fn resize(&self, cols: u16, rows: u16) {
        let _ = self.master.resize(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 });
    }
}

impl Drop for PtySession {
    fn drop(&mut self) {
        // Fechar o pseudoconsole (ao soltar `master`) encerra todos os processos ligados a ele;
        // o kill garante o cmd.exe caso ele ignore o CTRL_CLOSE.
        let _ = self.killer.kill();
    }
}

pub fn estudio_cmd() -> PathBuf {
    let home = std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_default();
    home.join(".local").join("bin").join("estudio.cmd")
}

/// Inicia o estúdio na pasta. `on_data` recebe a saída bruta; `on_exit` o código de saída.
pub fn spawn(
    generation: u64,
    folder: &str,
    cols: u16,
    rows: u16,
    mut on_data: impl FnMut(Vec<u8>) + Send + 'static,
    on_exit: impl FnOnce(Option<u32>) + Send + 'static,
) -> Result<PtySession, String> {
    let script = estudio_cmd();
    if !script.is_file() {
        return Err(format!("Não encontrei {}.", script.display()));
    }
    let pair = native_pty_system()
        .openpty(PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 })
        .map_err(|e| format!("Não consegui criar o terminal (ConPTY): {e}"))?;

    // Igual a digitar `estudio` num terminal: o .cmd roda pelo cmd.exe.
    let mut cmd = CommandBuilder::new("cmd.exe");
    cmd.arg("/c");
    cmd.arg(script.as_os_str());
    cmd.cwd(folder);
    // O Windows Terminal faz o pi ligar hyperlinks (WT_SESSION). Aqui o xterm.js também
    // entende OSC 8, então usamos o ajuste documentado do pi em vez de fingir ser o WT.
    cmd.env("PI_HYPERLINKS", "1");
    cmd.env("COLORTERM", "truecolor");

    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("Não consegui iniciar o estúdio: {e}"))?;
    drop(pair.slave);

    let killer = child.clone_killer();
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pair.master.take_writer().map_err(|e| e.to_string())?;

    std::thread::Builder::new()
        .name("pty-read".into())
        .spawn(move || {
            let mut buf = vec![0u8; 64 * 1024];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => on_data(buf[..n].to_vec()),
                }
            }
        })
        .map_err(|e| e.to_string())?;

    std::thread::Builder::new()
        .name("pty-wait".into())
        .spawn(move || {
            let code = child.wait().ok().map(|s| s.exit_code());
            on_exit(code);
        })
        .map_err(|e| e.to_string())?;

    Ok(PtySession { generation, master: pair.master, writer, killer })
}
