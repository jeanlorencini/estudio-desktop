//! Terminal real: ConPTY (conpty.dll + OpenConsole.exe atuais, ao lado do executável)
//! executando `estudio.cmd` sem alteração.

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Junta a saída por até 4 ms (ou 256 KB) antes de mandar para a interface.
const BATCH_WINDOW: Duration = Duration::from_millis(4);
const BATCH_MAX: usize = 256 * 1024;

pub struct PtySession {
    pub generation: u64,
    pub alive: Arc<AtomicBool>,
    /// PID do cmd.exe da sessão: a raiz da árvore que o painel acompanha.
    pub pid: Option<u32>,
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

fn absolute_env_dir(name: &str) -> Option<PathBuf> {
    std::env::var_os(name).map(PathBuf::from).filter(|p| p.is_absolute())
}

/// `%USERPROFILE%\.local\bin\estudio.cmd`, só se o caminho for absoluto (nunca relativo à pasta do projeto).
pub fn estudio_cmd() -> Option<PathBuf> {
    absolute_env_dir("USERPROFILE").map(|h| h.join(".local").join("bin").join("estudio.cmd"))
}

/// cmd.exe pelo caminho do sistema, nunca pelo PATH.
fn cmd_exe() -> PathBuf {
    absolute_env_dir("SystemRoot")
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"))
        .join("System32")
        .join("cmd.exe")
}

/// Inicia o estúdio na pasta. `on_data` recebe a saída bruta; `on_exit` o código de saída.
pub fn spawn(
    generation: u64,
    folder: &str,
    cols: u16,
    rows: u16,
    playwright_config: Option<&std::path::Path>,
    mut on_data: impl FnMut(Vec<u8>) + Send + 'static,
    on_exit: impl FnOnce(Option<u32>) + Send + 'static,
) -> Result<PtySession, String> {
    let script = estudio_cmd().filter(|p| p.is_file()).ok_or_else(|| {
        "Não encontrei o estúdio em %USERPROFILE%\\.local\\bin\\estudio.cmd.".to_string()
    })?;
    let pair = native_pty_system()
        .openpty(PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 })
        .map_err(|e| format!("Não consegui criar o terminal (ConPTY): {e}"))?;

    // Igual a digitar `estudio` num terminal: o .cmd roda pelo cmd.exe.
    let mut cmd = CommandBuilder::new(cmd_exe());
    cmd.arg("/c");
    cmd.arg(script.as_os_str());
    cmd.cwd(folder);
    // O Windows Terminal faz o pi ligar hyperlinks (WT_SESSION). Aqui o xterm.js também
    // entende OSC 8, então usamos o ajuste documentado do pi em vez de fingir ser o WT.
    cmd.env("PI_HYPERLINKS", "1");
    cmd.env("COLORTERM", "truecolor");
    // O Playwright MCP lê esta config, que só acrescenta --remote-debugging-port=0 ao navegador
    // (decisão de produto 3 do painel). Se a variável já existe, a do usuário prevalece.
    if let Some(cfg) = playwright_config {
        if std::env::var_os("PLAYWRIGHT_MCP_CONFIG").is_none() {
            cmd.env("PLAYWRIGHT_MCP_CONFIG", cfg.as_os_str());
        }
    }

    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("Não consegui iniciar o estúdio: {e}"))?;
    drop(pair.slave);

    let pid = child.process_id();
    let killer = child.clone_killer();
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
    let alive = Arc::new(AtomicBool::new(true));

    let (tx, rx) = mpsc::channel::<Vec<u8>>();
    std::thread::Builder::new()
        .name("pty-read".into())
        .spawn(move || {
            let mut buf = vec![0u8; 64 * 1024];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        if tx.send(buf[..n].to_vec()).is_err() {
                            break;
                        }
                    }
                }
            }
        })
        .map_err(|e| e.to_string())?;

    std::thread::Builder::new()
        .name("pty-send".into())
        .spawn(move || {
            while let Ok(mut batch) = rx.recv() {
                let deadline = Instant::now() + BATCH_WINDOW;
                while batch.len() < BATCH_MAX {
                    let left = deadline.saturating_duration_since(Instant::now());
                    match rx.recv_timeout(left) {
                        Ok(more) => batch.extend_from_slice(&more),
                        Err(RecvTimeoutError::Timeout) => break,
                        Err(RecvTimeoutError::Disconnected) => break,
                    }
                }
                on_data(batch);
            }
        })
        .map_err(|e| e.to_string())?;

    let alive_wait = alive.clone();
    std::thread::Builder::new()
        .name("pty-wait".into())
        .spawn(move || {
            let code = child.wait().ok().map(|s| s.exit_code());
            alive_wait.store(false, Ordering::SeqCst);
            on_exit(code);
        })
        .map_err(|e| e.to_string())?;

    Ok(PtySession { generation, alive, pid, master: pair.master, writer, killer })
}
