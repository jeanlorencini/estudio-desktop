//! Terminal real: ConPTY (conpty.dll + OpenConsole.exe atuais, ao lado do executável)
//! executando `estudio.cmd` sem alteração, com `-c` ou `--session <id>`.
//!
//! O fluxo da PTY também traz os relatórios do próprio pi: o estado (OSC 7501, Program Status)
//! e o comando de retomada (OSC 7577, Program Resume), de onde sai o id da sessão.

use base64::Engine;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Junta a saída por até 4 ms (ou 256 KB) antes de mandar para a interface.
const BATCH_WINDOW: Duration = Duration::from_millis(4);
const BATCH_MAX: usize = 256 * 1024;
/// Limite dos relatórios de estado/identidade; só o envelope 7582 tem o limite de uma lista de etapas.
const OSC_MAX: usize = 4096;

pub struct PtySession {
    pub generation: u64,
    pub alive: Arc<AtomicBool>,
    /// PID do processo raiz desta PTY, usado para identificar a árvore que será encerrada.
    pub pid: Option<u32>,
    io: Io,
}

/// O terminal (ConPTY) ou o chat (pi em `--mode rpc`, por pipes; docs/CHAT.md).
enum Io {
    Pty {
        master: Box<dyn MasterPty + Send>,
        writer: Box<dyn Write + Send>,
        killer: Box<dyn ChildKiller + Send + Sync>,
    },
    Rpc { stdin: Option<std::process::ChildStdin> },
}

impl PtySession {
    pub fn is_rpc(&self) -> bool {
        matches!(self.io, Io::Rpc { .. })
    }

    pub fn write(&mut self, data: &[u8]) -> std::io::Result<()> {
        let w: &mut dyn Write = match &mut self.io {
            Io::Pty { writer, .. } => writer,
            Io::Rpc { stdin: Some(s) } => s,
            Io::Rpc { stdin: None } => return Err(std::io::Error::from(std::io::ErrorKind::BrokenPipe)),
        };
        w.write_all(data)?;
        w.flush()
    }

    pub fn resize(&self, cols: u16, rows: u16) {
        if let Io::Pty { master, .. } = &self.io {
            let _ = master.resize(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 });
        }
    }
}

impl Drop for PtySession {
    fn drop(&mut self) {
        match &mut self.io {
            // Fechar o pseudoconsole (ao soltar `master`) encerra todos os processos ligados a ele;
            // o kill garante o cmd.exe caso ele ignore o CTRL_CLOSE.
            Io::Pty { killer, .. } => {
                let _ = killer.kill();
            }
            // Fechar a entrada é o encerramento ordenado do modo RPC; o que sobrar depois de 3 s
            // é encerrado por `end_session`, pela árvore.
            Io::Rpc { stdin } => drop(stdin.take()),
        }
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

/// Id de sessão do pi (UUID). Só isso vai para a linha de comando: nada do relatório é executado.
pub fn valid_session_id(id: &str) -> bool {
    id.len() == 36
        && id.chars().enumerate().all(|(i, c)| if [8, 13, 18, 23].contains(&i) { c == '-' } else { c.is_ascii_hexdigit() })
}

// ---------------------------------------------------------------- relatórios do pi

#[derive(Debug, PartialEq)]
pub enum Report {
    /// working | done | error | idle
    Status(String),
    /// O pi espera uma decisão (um diálogo aberto). `kind`: question | permission | auth; `message`:
    /// a primeira linha do título do diálogo, limpa e curta (só texto, mostrado como texto).
    Blocked { kind: Option<String>, message: Option<String> },
    /// Sessão em uso, com o PID do pi que mandou o relatório (conferido depois na árvore da aba).
    Session { pid: u32, id: String },
    /// A ponte da TUI leu esta revisão; None invalida a confirmação em /reload ou troca de sessão.
    Addons { pid: u32, revision: Option<u64>, trusted: bool },
    Plan { pid: u32, plan: crate::trail::Plan },
}

/// Texto do relatório para a interface: uma linha, sem caracteres de controle, até 160 caracteres.
fn clean_message(text: &str) -> Option<String> {
    let line: String = text.lines().next().unwrap_or("").chars().filter(|c| !c.is_control()).collect();
    let one = line.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.is_empty() {
        return None;
    }
    let mut out: String = one.chars().take(160).collect();
    if one.chars().count() > 160 {
        out.push('…');
    }
    Some(out)
}

pub(super) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Lê os OSC 7501, 7577, 7581 e 7582 do fluxo, sem mexer nele (o xterm ignora esses códigos).
/// Um relatório pode vir cortado entre dois pedaços: o começo dele espera o resto.
pub struct OscScanner {
    carry: Vec<u8>,
    token: String,
    addon_token: String,
    addon_seq: u64,
    plan_seq: u64,
}

impl OscScanner {
    pub fn new(token: String, addon_token: String) -> Self {
        Self { carry: Vec::new(), token, addon_token, addon_seq: 0, plan_seq: 0 }
    }

    pub fn feed(&mut self, data: &[u8]) -> Vec<Report> {
        const START: &[u8] = b"\x1b]75";
        let mut buf = std::mem::take(&mut self.carry);
        buf.extend_from_slice(data);
        let mut out = Vec::new();
        let mut i = 0;
        let mut keep: Option<usize> = None;
        while let Some(off) = find(&buf[i..], START) {
            let pos = i + off;
            let body_start = pos + 2;
            // Fim: BEL ou ESC \ .
            let mut end = None;
            let mut cut = false;
            let mut j = body_start;
            let limit = if buf[body_start..].starts_with(b"7582;") { crate::trail::OSC_MAX } else { OSC_MAX };
            while j < buf.len() && j - body_start <= limit {
                if buf[j] == 0x07 {
                    end = Some((j, j + 1));
                    break;
                }
                if buf[j] == 0x1b {
                    if j + 1 >= buf.len() {
                        cut = true;
                        break;
                    }
                    end = Some((j, if buf[j + 1] == b'\\' { j + 2 } else { j }));
                    break;
                }
                j += 1;
            }
            match end {
                Some((stop, next)) => {
                    if next > stop {
                        if let Ok(body) = std::str::from_utf8(&buf[body_start..stop]) {
                            if let Some(r) = self.parse(body) {
                                out.push(r);
                            }
                        }
                    }
                    i = next;
                }
                None => {
                    // Cortado no fim do pedaço: espera o resto. Longo demais: descarta.
                    if j < buf.len() && !cut { i = j; continue; }
                    if buf.len() - body_start <= limit + 1 { keep = Some(pos); }
                    i = buf.len();
                    break;
                }
            }
        }
        if keep.is_none() {
            // Um começo de relatório no fim do pedaço ("\x1b", "\x1b]", "\x1b]7").
            for n in (1..START.len()).rev() {
                if buf.len() >= n && buf.len() - n >= i && buf.ends_with(&START[..n]) {
                    keep = Some(buf.len() - n);
                    break;
                }
            }
        }
        if let Some(k) = keep {
            self.carry = buf[k..].to_vec();
        }
        out
    }

    fn parse(&mut self, body: &str) -> Option<Report> {
        if body.starts_with("7582;") {
            let (pid, plan) = crate::trail::parse(body, &self.addon_token, self.plan_seq)?;
            self.plan_seq = plan.seq;
            return Some(Report::Plan { pid, plan });
        }
        if let Some(rest) = body.strip_prefix("7581;") {
            // Campos decimais limitados, sem nomes, caminhos, prompts ou conteúdo da configuração.
            const MAX_SAFE: u64 = (1 << 53) - 1;
            if self.addon_token.is_empty() || rest.len() > 128 { return None; }
            let (signed, mac) = rest.rsplit_once(';')?;
            let mut f = signed.split(';');
            let pid = f.next()?.parse::<u32>().ok()?;
            let seq = f.next()?.parse::<u64>().ok()?;
            let revision = match f.next()? { "-" => None, v => Some(v.parse::<u64>().ok()?) };
            let trusted = match f.next()? { "0" => false, "1" if revision.is_some() => true, _ => return None };
            if f.next().is_some() || pid == 0 || seq <= self.addon_seq || seq > MAX_SAFE || revision.is_some_and(|n| n > MAX_SAFE) { return None; }
            if mac != hex(&Sha256::digest(format!("{signed}:{}", self.addon_token).as_bytes())) { return None; }
            self.addon_seq = seq;
            return Some(Report::Addons { pid, revision, trusted });
        }
        if let Some(rest) = body.strip_prefix("7501;") {
            let field = |name: &str| rest.split(':').find_map(|kv| kv.strip_prefix(name));
            let state = field("state=")?;
            if state == "blocked" {
                let kind = field("kind=").filter(|k| matches!(*k, "question" | "permission" | "auth")).map(str::to_string);
                let message = field("msg=")
                    .and_then(|m| base64::engine::general_purpose::STANDARD.decode(m).ok())
                    .and_then(|b| String::from_utf8(b).ok())
                    .and_then(|m| clean_message(&m));
                return Some(Report::Blocked { kind, message });
            }
            return matches!(state, "working" | "done" | "error" | "idle").then(|| Report::Status(state.to_string()));
        }
        let rest = body.strip_prefix("7577;")?;
        if self.token.is_empty() {
            return None;
        }
        // O pi assina o relatório: sha256("<corpo>:<token>"). O token só existe no ambiente do pi
        // (ele apaga ao ler), então um programa que imprime no terminal não consegue forjar.
        let (signed, mac) = rest.rsplit_once(":mac=")?;
        let want = hex(&Sha256::digest(format!("{signed}:{}", self.token).as_bytes()));
        if !mac.eq_ignore_ascii_case(&want) {
            return None;
        }
        let mut pid = None;
        let mut argv = None;
        for kv in signed.split(':') {
            if let Some(v) = kv.strip_prefix("pid=") {
                pid = v.parse::<u32>().ok();
            } else if let Some(v) = kv.strip_prefix("argv=") {
                argv = Some(v);
            }
        }
        let args: Vec<String> = argv?
            .split(',')
            .filter_map(|a| base64::engine::general_purpose::STANDARD.decode(a).ok())
            .filter_map(|b| String::from_utf8(b).ok())
            .collect();
        let at = args.iter().position(|a| a == "--session")?;
        let id = args.get(at + 1)?;
        let pid = pid?;
        valid_session_id(id).then(|| Report::Session { pid, id: id.clone() })
    }
}

fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

fn random_token() -> String {
    let mut b = [0u8; 32];
    if getrandom::fill(&mut b).is_err() {
        // Sem fonte aleatória, o relatório de retomada simplesmente não é aceito.
        return String::new();
    }
    hex(&b)
}

// ---------------------------------------------------------------- sessão

/// O que o launcher recebe, igual nos dois modos: o mesmo ambiente vai para a PTY e para os pipes.
trait Launch {
    fn add_arg(&mut self, a: &std::ffi::OsStr);
    fn set_env(&mut self, k: &str, v: &std::ffi::OsStr);
    fn rm_env(&mut self, k: &str);
    fn env_now(&self, k: &str) -> Option<std::ffi::OsString>;
}

impl Launch for CommandBuilder {
    fn add_arg(&mut self, a: &std::ffi::OsStr) { self.arg(a); }
    fn set_env(&mut self, k: &str, v: &std::ffi::OsStr) { self.env(k, v); }
    fn rm_env(&mut self, k: &str) { self.env_remove(k); }
    fn env_now(&self, k: &str) -> Option<std::ffi::OsString> { self.get_env(k).map(|v| v.to_os_string()) }
}

impl Launch for std::process::Command {
    fn add_arg(&mut self, a: &std::ffi::OsStr) { self.arg(a); }
    fn set_env(&mut self, k: &str, v: &std::ffi::OsStr) { self.env(k, v); }
    fn rm_env(&mut self, k: &str) { self.env_remove(k); }
    fn env_now(&self, k: &str) -> Option<std::ffi::OsString> {
        match self.get_envs().find(|(n, _)| n.eq_ignore_ascii_case(k)) {
            Some((_, v)) => v.map(|v| v.to_os_string()),
            None => std::env::var_os(k),
        }
    }
}

/// Ambiente e argumentos de uma conversa (docs/CHATS.md, COPIAS.md, CELULAR.md). Devolve os tokens
/// dos relatórios assinados (7577 e 7581/7582), para o leitor dos OSC.
#[allow(clippy::too_many_arguments)]
fn configure(
    cmd: &mut impl Launch,
    project: &str,
    copia: Option<&str>,
    session: Option<&std::ffi::OsStr>,
    new_id: bool,
    playwright_config: Option<&Path>,
    bgdesk_session: &str,
    preload: &Path,
    addon_store: &Path,
    celular: Option<(String, String)>,
) -> Result<(String, String), String> {
    let script = estudio_cmd().filter(|p| p.is_file()).ok_or_else(|| {
        "Não encontrei o estúdio em %USERPROFILE%\\.local\\bin\\estudio.cmd.".to_string()
    })?;
    // Igual a digitar `estudio -c` num terminal: o .cmd roda pelo cmd.exe e repassa os argumentos ao pi.
    for a in ["/d", "/c"] {
        cmd.add_arg(a.as_ref());
    }
    cmd.add_arg(script.as_os_str());
    match session {
        Some(s) => {
            cmd.add_arg((if new_id { "--session-id" } else { "--session" }).as_ref());
            cmd.add_arg(s);
        }
        None => cmd.add_arg("-c".as_ref()),
    }
    addon_env(cmd, Path::new(project), preload, addon_store)?;
    match copia {
        Some(c) => cmd.set_env("ESTUDIO_COPIA", c.as_ref()),
        None => cmd.rm_env("ESTUDIO_COPIA"),
    }
    cmd.set_env("ESTUDIO_BGDESK_SESSION", bgdesk_session.as_ref());
    // Hub do celular: a extensão celular.ts liga esta conversa ao app (docs/CELULAR.md). Nunca um valor herdado.
    match celular {
        Some((url, token)) => {
            cmd.set_env("ESTUDIO_CELULAR_URL", url.as_ref());
            cmd.set_env("ESTUDIO_CELULAR_TOKEN", token.as_ref());
        }
        None => {
            cmd.rm_env("ESTUDIO_CELULAR_URL");
            cmd.rm_env("ESTUDIO_CELULAR_TOKEN");
        }
    }
    // O Windows Terminal faz o pi ligar hyperlinks (WT_SESSION). Aqui o xterm.js também
    // entende OSC 8, então usamos o ajuste documentado do pi em vez de fingir ser o WT.
    cmd.set_env("PI_HYPERLINKS", "1".as_ref());
    cmd.set_env("COLORTERM", "truecolor".as_ref());
    // O pi informa o estado (working, blocked, done...) e a sessão em uso: ajustes documentados
    // dele (docs/terminal-setup.md, "Program status" e "Program resume").
    cmd.set_env("PI_PROGRAM_STATUS", "1".as_ref());
    let token = random_token();
    if !token.is_empty() {
        cmd.set_env("OSC7577_TOKEN", token.as_ref());
    }
    // O Playwright MCP lê esta config, que só acrescenta --remote-debugging-port=0 ao navegador
    // (decisão de produto 3 do painel). Quem chama decide se ela vale (ver lib.rs).
    if let Some(cfg) = playwright_config {
        cmd.set_env("PLAYWRIGHT_MCP_CONFIG", cfg.as_os_str());
    }
    let addon_token = random_token();
    cmd.set_env("ESTUDIO_ADDON_ACK_TOKEN", addon_token.as_ref()); // nunca reutilizar o token OSC 7577, nem um valor herdado
    Ok((token, addon_token))
}

/// Inicia o estúdio na pasta: `--session <id>` para voltar à conversa exata; com `new_id`,
/// `--session-id <id>` (abre a conversa com esse id ou cria uma nova com ele, docs/CHATS.md);
/// sem id, `-c` (a última conversa da pasta). `on_data` recebe a saída bruta; `on_report` os relatórios do pi;
/// `on_exit` o código de saída. Numa cópia da conversa (docs/COPIAS.md), `folder` é a cópia, `project`
/// a pasta do projeto (dona dos complementos) e `copia` o JSON que a ponte lê em ESTUDIO_COPIA.
#[allow(clippy::too_many_arguments)]
pub fn spawn(
    generation: u64,
    folder: &str,
    project: &str,
    copia: Option<&str>,
    session: Option<&str>,
    new_id: bool,
    cols: u16,
    rows: u16,
    playwright_config: Option<&std::path::Path>,
    bgdesk_session: &str,
    preload: &Path,
    addon_store: &Path,
    celular: Option<(String, String)>,
    mut on_data: impl FnMut(Vec<u8>) + Send + 'static,
    mut on_report: impl FnMut(Report) + Send + 'static,
    on_exit: impl FnOnce(Option<u32>) + Send + 'static,
) -> Result<PtySession, String> {
    let mut cmd = CommandBuilder::new(cmd_exe());
    cmd.cwd(folder);
    let session = session.filter(|s| valid_session_id(s)).map(std::ffi::OsStr::new);
    let (token, addon_token) = configure(
        &mut cmd, project, copia, session, new_id, playwright_config, bgdesk_session, preload, addon_store, celular,
    )?;
    let mut scanner = OscScanner::new(token, addon_token);
    run_pty(generation, cols, rows, cmd, "o estúdio", move |batch| {
        for report in scanner.feed(&batch) {
            on_report(report);
        }
        on_data(batch);
    }, on_exit)
}

/// O chat da conversa: o mesmo launcher e o mesmo ambiente do terminal, com `--mode rpc` e pipes
/// (docs/chat/mapa-rpc.md). `session` é o arquivo da conversa (evita a pergunta do pi sobre sessão
/// de outra pasta, que leria a entrada JSON) ou, em conversa nova, o id com `new_id`.
/// A saída padrão vai inteira, em linhas JSON, para `on_data`. A saída de erro passa pelo leitor
/// dos OSC (o pi desvia para ela o que extensões escrevem na saída padrão) e cada linha de texto
/// vira um evento `{"type":"estudio_stderr","line":…}` no mesmo fluxo, para a tela dizer o motivo de uma falha.
#[allow(clippy::too_many_arguments)]
pub fn spawn_rpc(
    generation: u64,
    folder: &str,
    project: &str,
    copia: Option<&str>,
    session: Option<&std::ffi::OsStr>,
    new_id: bool,
    playwright_config: Option<&Path>,
    bgdesk_session: &str,
    preload: &Path,
    addon_store: &Path,
    celular: Option<(String, String)>,
    mut on_data: impl FnMut(Vec<u8>) + Send + 'static,
    mut on_report: impl FnMut(Report) + Send + 'static,
    on_exit: impl FnOnce(Option<u32>) + Send + 'static,
) -> Result<PtySession, String> {
    use std::io::BufRead;
    use std::os::windows::process::CommandExt;
    use std::process::Stdio;
    let mut cmd = std::process::Command::new(cmd_exe());
    cmd.current_dir(folder);
    let (token, addon_token) = configure(
        &mut cmd, project, copia, session, new_id, playwright_config, bgdesk_session, preload, addon_store, celular,
    )?;
    cmd.add_arg("--mode".as_ref());
    cmd.add_arg("rpc".as_ref());
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| format!("Não consegui iniciar o estúdio: {e}"))?;
    let pid = Some(child.id());
    let stdin = child.stdin.take();
    let stdout = child.stdout.take().ok_or("sem saída do estúdio")?;
    let stderr = child.stderr.take().ok_or("sem saída do estúdio")?;
    let alive = Arc::new(AtomicBool::new(true));

    let (tx, rx) = mpsc::channel::<Vec<u8>>();
    let tx_err = tx.clone();
    std::thread::Builder::new()
        .name("rpc-read".into())
        .spawn(move || {
            let mut r = std::io::BufReader::with_capacity(64 * 1024, stdout);
            loop {
                let mut line = Vec::new();
                match r.read_until(b'\n', &mut line) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {
                        if !line.ends_with(b"\n") {
                            line.push(b'\n');
                        }
                        if tx.send(line).is_err() {
                            break;
                        }
                    }
                }
            }
        })
        .map_err(|e| e.to_string())?;

    let mut scanner = OscScanner::new(token, addon_token);
    std::thread::Builder::new()
        .name("rpc-err".into())
        .spawn(move || {
            let mut r = std::io::BufReader::new(stderr);
            loop {
                let mut line = Vec::new();
                match r.read_until(b'\n', &mut line) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {
                        for report in scanner.feed(&line) {
                            on_report(report);
                        }
                        let text = strip_escapes(&String::from_utf8_lossy(&line));
                        let text = text.trim_end();
                        if text.trim().is_empty() {
                            continue;
                        }
                        let ev = serde_json::json!({ "type": "estudio_stderr", "line": text });
                        let mut bytes = ev.to_string().into_bytes();
                        bytes.push(b'\n');
                        if tx_err.send(bytes).is_err() {
                            break;
                        }
                    }
                }
            }
        })
        .map_err(|e| e.to_string())?;

    std::thread::Builder::new()
        .name("rpc-send".into())
        .spawn(move || {
            while let Ok(mut batch) = rx.recv() {
                let deadline = Instant::now() + BATCH_WINDOW;
                while batch.len() < BATCH_MAX {
                    let left = deadline.saturating_duration_since(Instant::now());
                    match rx.recv_timeout(left) {
                        Ok(more) => batch.extend_from_slice(&more),
                        Err(_) => break,
                    }
                }
                on_data(batch);
            }
        })
        .map_err(|e| e.to_string())?;

    let alive_wait = alive.clone();
    std::thread::Builder::new()
        .name("rpc-wait".into())
        .spawn(move || {
            let code = child.wait().ok().and_then(|s| s.code()).map(|c| c as u32);
            alive_wait.store(false, Ordering::SeqCst);
            on_exit(code);
        })
        .map_err(|e| e.to_string())?;

    Ok(PtySession { generation, alive, pid, io: Io::Rpc { stdin } })
}

/// Tira as sequências ESC (cores, OSC) de uma linha da saída de erro, para mostrar só o texto.
fn strip_escapes(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut it = s.chars().peekable();
    while let Some(c) = it.next() {
        if c != '\x1b' {
            if !c.is_control() || c == '\t' {
                out.push(c);
            }
            continue;
        }
        match it.next() {
            Some('[') => {
                for d in it.by_ref() {
                    if ('@'..='~').contains(&d) {
                        break;
                    }
                }
            }
            Some(']') => {
                while let Some(d) = it.next() {
                    if d == '\x07' {
                        break;
                    }
                    if d == '\x1b' {
                        it.next();
                        break;
                    }
                }
            }
            _ => {}
        }
    }
    out
}

/// Somente o lançador do Pi e seus filhos herdam a política. Nada passa pelo `%*` do cmd.
fn addon_env(cmd: &mut impl Launch, project: &Path, preload: &Path, store: &Path) -> Result<(), String> {
    let invalid = "Caminho inválido ao preparar os complementos da conversa.";
    // O parser de NODE_OPTIONS consome barras invertidas entre aspas.
    let file = preload.to_str().ok_or(invalid)?.replace('\\', "/");
    if !Path::new(&file).is_absolute() || file.contains('"') || file.chars().any(char::is_control)
        || !project.is_absolute() || !store.is_absolute() {
        return Err(invalid.into());
    }
    // Consumir a chave antes de um --require herdado que possa iniciar processos auxiliares.
    let mut options = std::ffi::OsString::from(format!("--require=\"{file}\""));
    if let Some(rest) = cmd.env_now("NODE_OPTIONS").filter(|v| !v.is_empty()) { options.push(" "); options.push(rest); }
    cmd.set_env("NODE_OPTIONS", &options);
    cmd.set_env("ESTUDIO_ADDON_STORE", store.as_os_str());
    cmd.set_env("ESTUDIO_ADDON_PROJECT", project.as_os_str());
    Ok(())
}

/// O prompt do usuário (do perfil dele ou o padrão) ganha só o aviso de pasta atual do Windows
/// Terminal (OSC 9;9), para o Estúdio reabrir o terminal liberado na mesma pasta.
const PS_PROMPT_HOOK: &str = r#"$global:__EstudioPrompt = $function:prompt
function global:prompt {
  $l = $ExecutionContext.SessionState.Path.CurrentLocation
  $o = & $global:__EstudioPrompt
  if ($l.Provider.Name -eq 'FileSystem') { "$([char]27)]9;9;`"$($l.ProviderPath)`"$([char]27)\" + ($o -join '') } else { $o }
}"#;

/// PowerShell 7 instalado (sistema, usuário ou PATH absoluto), como o Windows Terminal prefere.
fn pwsh() -> Option<PathBuf> {
    let mut found = ["ProgramFiles", "LOCALAPPDATA"]
        .iter()
        .filter_map(|v| absolute_env_dir(v))
        .map(|d| if d.ends_with("Local") { d.join("Programs") } else { d })
        .map(|d| d.join("PowerShell").join("7").join("pwsh.exe"))
        .collect::<Vec<_>>();
    if let Some(path) = std::env::var_os("PATH") {
        found.extend(std::env::split_paths(&path).filter(|d| d.is_absolute()).map(|d| d.join("pwsh.exe")));
    }
    // O alias da Microsoft Store é um ponto de reanálise: só `symlink_metadata` o enxerga.
    found.into_iter().find(|p| std::fs::symlink_metadata(p).is_ok())
}

fn encoded_command(script: &str) -> String {
    let utf16: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    base64::engine::general_purpose::STANDARD.encode(utf16)
}

/// Shell manual do projeto, sem o launcher nem os relatórios OSC do Pi. Usa o PowerShell 7 se
/// houver, senão o Windows PowerShell, senão o cmd; o perfil do usuário carrega como num terminal comum.
pub fn spawn_shell(
    generation: u64,
    folder: &std::path::Path,
    cols: u16,
    rows: u16,
    on_data: impl FnMut(Vec<u8>) + Send + 'static,
    on_exit: impl FnOnce(Option<u32>) + Send + 'static,
) -> Result<PtySession, String> {
    let cmd_path = cmd_exe();
    let windows_ps = cmd_path.with_file_name("WindowsPowerShell").join("v1.0").join("powershell.exe");
    let powershell = pwsh().or_else(|| windows_ps.is_file().then_some(windows_ps));
    let mut cmd = if let Some(ps) = powershell {
        let mut cmd = CommandBuilder::new(ps);
        cmd.args(["-NoLogo", "-NoExit", "-EncodedCommand"]);
        cmd.arg(encoded_command(PS_PROMPT_HOOK));
        cmd
    } else {
        let mut cmd = CommandBuilder::new(cmd_path);
        cmd.arg("/d");
        cmd.env("PROMPT", "$E]9;9;$P$E\\$P$G");
        cmd
    };
    cmd.cwd(folder);
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    run_pty(generation, cols, rows, cmd, "o terminal do projeto", on_data, on_exit)
}

fn run_pty(
    generation: u64,
    cols: u16,
    rows: u16,
    cmd: CommandBuilder,
    subject: &str,
    mut on_data: impl FnMut(Vec<u8>) + Send + 'static,
    on_exit: impl FnOnce(Option<u32>) + Send + 'static,
) -> Result<PtySession, String> {
    let pair = native_pty_system()
        .openpty(PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 })
        .map_err(|e| format!("Não consegui criar o terminal (ConPTY): {e}"))?;
    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("Não consegui iniciar {subject}: {e}"))?;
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

    Ok(PtySession { generation, alive, pid, io: Io::Pty { master: pair.master, writer, killer } })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn b64(s: &str) -> String {
        base64::engine::general_purpose::STANDARD.encode(s)
    }

    fn resume(token: &str, id: &str) -> Vec<u8> {
        let argv = ["pi", "--agent-dir", r"C:\x", "--session", id].map(b64).join(",");
        let body = format!("pid=4242:time=1796471400:argv={argv}");
        let mac = hex(&Sha256::digest(format!("{body}:{token}").as_bytes()));
        format!("\x1b]7577;{body}:mac={mac}\x1b\\").into_bytes()
    }

    #[test]
    fn reads_status() {
        let mut s = OscScanner::new("t".into(), String::new());
        let r = s.feed(b"abc\x1b]7501;state=working:app=pi\x1b\\def\x1b]7501;state=done:app=pi:msg=eA==\x07");
        assert_eq!(r, vec![Report::Status("working".into()), Report::Status("done".into())]);
        assert!(s.feed(b"\x1b]7501;state=hacked\x07").is_empty());
        assert!(s.carry.is_empty());
    }

    #[test]
    fn reads_blocked_with_kind_and_question() {
        let mut s = OscScanner::new("t".into(), String::new());
        let msg = base64::engine::general_purpose::STANDARD.encode("Qual   layout?\u{7}\nlinha 2");
        let r = s.feed(format!("\x1b]7501;state=blocked:app=pi:kind=question:msg={msg}\x1b\\").as_bytes());
        assert_eq!(r, vec![Report::Blocked { kind: Some("question".into()), message: Some("Qual layout?".into()) }]);
        let r = s.feed(b"\x1b]7501;state=blocked:kind=evil:msg=%%%\x07");
        assert_eq!(r, vec![Report::Blocked { kind: None, message: None }]);
        let long = base64::engine::general_purpose::STANDARD.encode("x".repeat(300));
        match &s.feed(format!("\x1b]7501;state=blocked:msg={long}\x07").as_bytes())[0] {
            Report::Blocked { message: Some(m), .. } => assert_eq!(m.chars().count(), 161),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn status_split_between_chunks() {
        let mut s = OscScanner::new("t".into(), String::new());
        assert!(s.feed(b"texto \x1b").is_empty());
        assert!(s.feed(b"]75").is_empty());
        assert!(s.feed(b"01;state=id").is_empty());
        assert_eq!(s.feed(b"le\x1b").len(), 0);
        assert_eq!(s.feed(b"\\resto"), vec![Report::Status("idle".into())]);
        assert!(s.carry.is_empty());
    }

    #[test]
    fn resume_needs_valid_mac_and_uuid() {
        let id = "01a2460a-1710-7070-96a2-1656c890bcff";
        let mut s = OscScanner::new("segredo".into(), String::new());
        assert_eq!(s.feed(&resume("segredo", id)), vec![Report::Session { pid: 4242, id: id.into() }]);
        // Token errado (relatório forjado por quem não tem o token): recusado.
        assert!(s.feed(&resume("outro", id)).is_empty());
        // Id que não é UUID (um caminho, ou algo para injetar argumentos): recusado.
        assert!(s.feed(&resume("segredo", "--extension=x")).is_empty());
        // Sem token (falha da fonte aleatória), nada é aceito.
        let mut s = OscScanner::new(String::new(), String::new());
        assert!(s.feed(&resume("", id)).is_empty());
    }

    #[test]
    fn addon_ack_is_scoped_bounded_and_invalidated_in_order() {
        let frame = |body: &str, key: &str| {
            let mac = hex(&Sha256::digest(format!("{body}:{key}").as_bytes()));
            format!("\x1b]7581;{body};{mac}\x07").into_bytes()
        };
        let mut s = OscScanner::new("resume".into(), "addons".into());
        let ack = frame("42;1;0;1", "addons");
        assert!(s.feed(&frame("42;1;0;1", "resume")).is_empty());
        assert!(s.feed(&ack[..4]).is_empty());
        assert_eq!(s.feed(&ack[4..]), vec![Report::Addons { pid: 42, revision: Some(0), trusted: true }]);
        for body in ["42;2;9007199254740992;1", "42;2;2;2", "42;2;-;1", "0;2;0;0", "42;2;0;1;extra"] {
            assert!(s.feed(&frame(body, "addons")).is_empty());
        }
        assert_eq!(s.feed(&frame("42;2;-;0", "addons")), vec![Report::Addons { pid: 42, revision: None, trusted: false }]);
        assert!(s.feed(&ack).is_empty(), "replay depois de /reload");
        assert_eq!(s.feed(&frame("42;3;9007199254740991;0", "addons")), vec![Report::Addons { pid: 42, revision: Some(9007199254740991), trusted: false }]);
        assert!(OscScanner::new("addons".into(), String::new()).feed(&ack).is_empty());
        // Um OSC sem terminador ou grande demais não autentica nem engole o próximo relatório.
        let mut broken = frame("42;50;9;1", "addons"); broken.pop();
        broken.extend_from_slice(b"\x1b[0m\x1b]7581;"); broken.extend(vec![b'x'; OSC_MAX + 20]);
        broken.extend(frame("42;4;4;1", "addons"));
        assert_eq!(s.feed(&broken), vec![Report::Addons { pid: 42, revision: Some(4), trusted: true }]);
    }

    #[test]
    fn plan_is_scoped_ordered_and_survives_a_split_full_unicode_list() {
        let id = "01a2460a-1710-7070-96a2-1656c890bcff";
        let frame = |seq, branch, kind, data: serde_json::Value, key| {
            let signed = format!("7582;42;{seq};{id};{branch};{kind};{}", b64(&data.to_string()));
            let mac = hex(&Sha256::digest(format!("{signed}:{key}")));
            format!("\x1b]{signed};{mac}\x1b\\").into_bytes()
        };
        let full = serde_json::Value::Array((0..12).map(|_| serde_json::json!({"step":"🧭".repeat(500), "status":"pending"})).collect());
        let mut s = OscScanner::new("pi".into(), "desk".into());
        let good = frame(1, 1, "restore", full.clone(), "desk");
        let reports: Vec<_> = good.chunks(397).flat_map(|part| s.feed(part)).collect();
        assert!(matches!(&reports[..], [Report::Plan { pid: 42, plan }] if plan.seq == 1));
        assert!(s.feed(&good).is_empty());
        assert!(s.feed(&frame(2, 1, "update", full, "pi")).is_empty());
        for data in [serde_json::json!([]), serde_json::json!([{"step":"x","status":"unknown"}]),
            serde_json::json!([{"step":"a","status":"in_progress"},{"step":"b","status":"in_progress"}]),
            serde_json::json!([{"step":"x".repeat(501),"status":"pending"}])] {
            assert!(s.feed(&frame(2, 1, "update", data, "desk")).is_empty());
        }
        assert!(matches!(&s.feed(&frame(2, 1, "leave", serde_json::json!([]), "desk"))[..], [Report::Plan { plan, .. }] if plan.seq == 2));
    }

    #[test]
    fn pi_preload_survives_spaces_and_reaches_a_node_child_without_skill_argv() {
        use std::process::Command;
        use std::os::windows::process::CommandExt;
        let temp = tempfile::tempdir().unwrap();
        let resources = temp.path().join("Estúdio & 100%");
        let dir = resources.join("complementos");
        let project = temp.path().join("pasta do projeto");
        let store = temp.path().join("preferências");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::create_dir(&project).unwrap();
        std::fs::write(dir.join("preload.cjs"), "global.estudioProbe = [process.env.ESTUDIO_ADDON_PROJECT, process.env.ESTUDIO_ADDON_STORE];").unwrap();
        let preload = crate::catalog::packaged(&resources.canonicalize().unwrap(), "preload.cjs").unwrap();
        let mut pi = CommandBuilder::new(cmd_exe());
        pi.env("NODE_OPTIONS", "--no-warnings");
        let argv = pi.get_argv().clone();
        addon_env(&mut pi, &project, &preload, &store).unwrap();
        assert_eq!(*pi.get_argv(), argv);
        let opts = pi.get_env("NODE_OPTIONS").unwrap().to_str().unwrap();
        assert!(opts.starts_with("--require=\"") && opts.ends_with("\" --no-warnings"));
        let mut node = Command::new(crate::catalog::node_exe(std::slice::from_ref(&project)).unwrap());
        for key in ["NODE_OPTIONS", "ESTUDIO_ADDON_STORE", "ESTUDIO_ADDON_PROJECT"] {
            node.env(key, pi.get_env(key).unwrap());
        }
        let output = node.current_dir(&project).creation_flags(0x0800_0000).args(["-e",
            "process.stdout.write(require('node:child_process').execFileSync(process.execPath, ['-p', 'JSON.stringify(global.estudioProbe)'], {windowsHide:true}));"
        ]).output().unwrap();
        assert!(output.status.success());
        assert_eq!(serde_json::from_slice::<serde_json::Value>(&output.stdout).unwrap(), serde_json::json!([project, store]));
    }

    #[test]
    fn session_ids() {
        assert!(valid_session_id("01a2460a-1710-7070-96a2-1656c890bcff"));
        assert!(!valid_session_id("01a2460a17107070-96a2-1656c890bcff-"));
        assert!(!valid_session_id("../../x"));
    }
}
