//! Acesso ao BgDesk só pelo que ele já oferece: `bgdesk workplace --print` e o host.json.
//!
//! SEGREDO: o link impresso contém o token do visualizador. Ele só existe em memória,
//! é entregue direto à webview do painel e nunca vai para log, arquivo, evento ou mensagem de erro.

use std::io::Read;
use std::net::{SocketAddr, TcpStream};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::Duration;

pub const DEFAULT_PORT: u16 = 47631;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Ligar o host do zero levou ~36 s no teste; damos folga.
const PRINT_TIMEOUT: Duration = Duration::from_secs(120);

/// %LOCALAPPDATA%, só se for absoluto (um caminho relativo apontaria para a pasta atual).
fn local_app_data() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from).filter(|p| p.is_absolute())
}

/// O identificador de correlação é novo em cada PTY; não é o token do visualizador nem o do OSC.
pub fn new_session_tag() -> Result<String, String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| "Não consegui identificar a nova sessão do Estúdio.".to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn exe() -> Option<PathBuf> {
    local_app_data().map(|d| d.join("Programs").join("BgDesk").join("bgdesk.exe"))
}

/// Porta real anunciada pelo host (host.json → webPort); 47631 se não houver.
pub fn read_port() -> u16 {
    local_app_data()
        .and_then(|d| std::fs::read_to_string(d.join("BgDesk").join("host.json")).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("webPort")?.as_u64())
        .and_then(|p| u16::try_from(p).ok())
        .filter(|p| *p != 0)
        .unwrap_or(DEFAULT_PORT)
}

/// Porta do visualizador se o host do BgDesk está ligado de fato: `host.json` diz "connected" (ou
/// "logged-in", o estado pronto quando o BgDesk usa uma sessão filha do Windows),
/// o PID dele é um `bgdeskw.exe` vivo e a porta responde. Só então `workplace --print` é seguro:
/// com o host desligado, esse comando o ligaria (o app nunca liga o BgDesk sozinho).
pub fn host_up() -> Option<u16> {
    let v: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(local_app_data()?.join("BgDesk").join("host.json")).ok()?).ok()?;
    if !matches!(v.get("state")?.as_str()?, "connected" | "logged-in") {
        return None;
    }
    let pid = u32::try_from(v.get("pid")?.as_u64()?).ok()?;
    let args = crate::procs::argv(&crate::procs::command_line(pid)?);
    let image = std::path::Path::new(args.first()?).file_name()?.to_string_lossy().to_lowercase();
    if image != "bgdeskw.exe" {
        return None;
    }
    let port = read_port();
    port_alive(port).then_some(port)
}

pub fn port_alive(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(400)).is_ok()
}

/// Link do visualizador. Mantém o valor em memória; erros nunca incluem a saída do processo.
pub struct ViewerLink {
    pub url: String,
    pub port: u16,
}

impl ViewerLink {
    /// O token do link (vai só no cookie do `/ws`, em memória).
    pub fn token(&self) -> Option<&str> {
        self.url.split_once("?t=").map(|(_, t)| t).filter(|t| !t.is_empty())
    }
}

impl std::fmt::Debug for ViewerLink {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "ViewerLink {{ port: {}, url: <oculto> }}", self.port)
    }
}

/// Roda `bgdesk workplace --print` (liga o host se preciso) e captura o link em memória.
pub fn print_link() -> Result<ViewerLink, String> {
    let Some(exe) = exe().filter(|p| p.is_file()) else {
        return Err("O BgDesk não está instalado neste usuário.".into());
    };
    let mut child = Command::new(&exe)
        .args(["workplace", "--print"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|_| "Não consegui executar o bgdesk.".to_string())?;

    let mut stdout = child.stdout.take().expect("stdout");
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut out = String::new();
        let _ = stdout.read_to_string(&mut out);
        let _ = tx.send(out);
    });
    let out = match rx.recv_timeout(PRINT_TIMEOUT) {
        Ok(out) => out,
        Err(_) => {
            let _ = child.kill();
            return Err("O BgDesk demorou demais para ligar.".into());
        }
    };
    let status = child.wait().ok();
    let link = out.lines().map(str::trim).find_map(parse_link);
    match link {
        Some(link) => Ok(link),
        None => Err(match status.and_then(|s| s.code()) {
            Some(0) | None => "O bgdesk não devolveu o link do visualizador.".into(),
            Some(code) => format!("O bgdesk falhou (código {code})."),
        }),
    }
}

/// Aceita apenas `http://127.0.0.1:<porta>/?t=<token>`.
fn parse_link(line: &str) -> Option<ViewerLink> {
    let rest = line.strip_prefix("http://127.0.0.1:")?;
    let (port, tail) = rest.split_once('/')?;
    let port: u16 = port.parse().ok()?;
    let token = tail.strip_prefix("?t=")?;
    if token.is_empty() || !token.chars().all(|c| c.is_ascii_alphanumeric() || "-_.~%".contains(c)) {
        return None;
    }
    Some(ViewerLink { url: line.to_string(), port })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_only_loopback_links() {
        let l = parse_link("http://127.0.0.1:47631/?t=abc_DEF-1").unwrap();
        assert_eq!(l.port, 47631);
        assert!(parse_link("http://localhost:47631/?t=abc").is_none());
        assert!(parse_link("http://127.0.0.1:47631/?t=").is_none());
        assert!(parse_link("http://127.0.0.1:47631/x?t=abc").is_none());
        assert!(parse_link("http://127.0.0.1:47631/?t=a b").is_none());
        assert!(!format!("{l:?}").contains("abc_DEF"));
        assert_eq!(l.token(), Some("abc_DEF-1"));
    }
}
