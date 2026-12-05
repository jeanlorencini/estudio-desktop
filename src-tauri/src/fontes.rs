//! Fontes do painel: o que o agente DESTA sessão está usando para testar visualmente.
//!
//! - Área de trabalho: as camadas do BgDesk cujas chaves estão na memória dos `bgdesk.exe mcp`
//!   descendentes da sessão (procs.rs). Lista e quadros vêm do `/ws` do BgDesk, por um cliente
//!   nativo que pede só as nossas camadas.
//! - Navegador: o Chrome do Playwright descendente da sessão, que o app faz abrir com
//!   `--remote-debugging-port=0` (PLAYWRIGHT_MCP_CONFIG). Quadros por `Page.startScreencast`.
//!
//! Os quadros só são pedidos enquanto a interface assiste a uma fonte (painel visível); as duas
//! origens só mandam um quadro quando a imagem muda.
//!
//! SEGREDO: o token do BgDesk fica só aqui, em memória, e só vai no cabeçalho do `/ws`.

use crate::{bgdesk, procs};
use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};
use tungstenite::client::IntoClientRequest;
use tungstenite::http::HeaderValue;
use tungstenite::{Message, WebSocket};

const BROWSERS: [&str; 3] = ["chrome.exe", "chrome-headless-shell.exe", "msedge.exe"];

// ---------------------------------------------------------------- o que a interface recebe

#[derive(Clone, Serialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub id: String,
    /// "desktop" | "browser"
    pub kind: &'static str,
    /// Área de trabalho: working | idle | needs | user
    pub state: Option<String>,
    pub doing: Option<String>,
    pub last: Option<String>,
    /// Há quanto tempo foi a última ação do agente, arredondado a 5 s (evita eventos a cada segundo).
    pub last_ago_s: Option<u64>,
    pub help: Option<String>,
    /// Navegador
    pub url: Option<String>,
    pub page_title: Option<String>,
}

#[derive(Clone, Serialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ControlInfo {
    /// Fonte em controle; vazio quando o visualizador mostra todas as camadas.
    pub source: Option<String>,
    /// "control" | "help" | "full"
    pub reason: String,
}

#[derive(Clone, Serialize, PartialEq, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub session: bool,
    pub sources: Vec<Source>,
    /// "on" | "off"
    pub bgdesk: &'static str,
    pub control: Option<ControlInfo>,
    /// A sessão tem o BgDesk, mas a chave da camada não foi achada (formato mudou?).
    pub problem: Option<String>,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Watch {
    pub source: String,
    pub width: u32,
    pub height: u32,
}

// ---------------------------------------------------------------- estado

/// Compartilhado com as threads das conexões: para onde vão os quadros e o que se assiste.
struct Shared {
    frames: Mutex<Option<Channel<InvokeResponseBody>>>,
    watch: Mutex<Option<Watch>>,
}

impl Shared {
    fn watching(&self, source: &str) -> bool {
        self.watch.lock().unwrap().as_ref().map(|w| w.source == source).unwrap_or(false)
    }

    /// Pacote para a interface: u32 (big endian) com o tamanho do cabeçalho, o cabeçalho JSON e o JPEG.
    fn send_frame(&self, source: &str, width: u64, height: u64, jpeg: &[u8]) {
        let Some(ch) = self.frames.lock().unwrap().clone() else { return };
        let header = json!({ "source": source, "w": width, "h": height }).to_string();
        let mut packet = Vec::with_capacity(4 + header.len() + jpeg.len());
        packet.extend_from_slice(&(header.len() as u32).to_be_bytes());
        packet.extend_from_slice(header.as_bytes());
        packet.extend_from_slice(jpeg);
        let _ = ch.send(InvokeResponseBody::Raw(packet));
    }
}

#[derive(Clone)]
struct Root {
    pid: u32,
    ctime: u64,
}

struct KeyScan {
    keys: Vec<String>,
    tries: u8,
    next: Instant,
}

#[derive(Clone)]
struct Target {
    id: String,
    ws: String,
    url: String,
    title: String,
}

struct Browser {
    pid: u32,
    port: u16,
    target: Option<Target>,
}

/// Conexão com o `/ws` do BgDesk.
struct DesktopConn {
    tx: Sender<String>,
    stop: Arc<AtomicBool>,
    alive: Arc<AtomicBool>,
    layers: Arc<Mutex<Option<Vec<Value>>>>,
    sent_watch: String,
}

/// Screencast de uma página do navegador.
struct Stream {
    source: String,
    target: String,
    size: (u32, u32),
    stop: Arc<AtomicBool>,
    alive: Arc<AtomicBool>,
}

pub enum ControlMode {
    Layer { key: String, source: String },
    Full,
}

pub struct Control {
    pub mode: ControlMode,
    pub reason: String,
    pub saw_user: bool,
    pub opened: Instant,
}

struct Inner {
    root: Option<Root>,
    keys: HashMap<(u32, u64), KeyScan>,
    chrome: HashMap<(u32, u64), Option<PathBuf>>,
    browsers: Vec<Browser>,
    desktop: Option<DesktopConn>,
    stream: Option<Stream>,
    token: Option<(u16, String)>,
    token_retry: Option<Instant>,
    control: Option<Control>,
    last: Snapshot,
    layers_cache: Vec<Value>,
}

pub struct Fontes {
    inner: Mutex<Inner>,
    shared: Arc<Shared>,
    wake_tx: Mutex<Sender<()>>,
    wake_rx: Mutex<Option<Receiver<()>>>,
}

impl Fontes {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel();
        Self {
            inner: Mutex::new(Inner {
                root: None,
                keys: HashMap::new(),
                chrome: HashMap::new(),
                browsers: Vec::new(),
                desktop: None,
                stream: None,
                token: None,
                token_retry: None,
                control: None,
                last: Snapshot { bgdesk: "off", ..Default::default() },
                layers_cache: Vec::new(),
            }),
            shared: Arc::new(Shared { frames: Mutex::new(None), watch: Mutex::new(None) }),
            wake_tx: Mutex::new(tx),
            wake_rx: Mutex::new(Some(rx)),
        }
    }

    pub fn wake(&self) {
        let _ = self.wake_tx.lock().unwrap().send(());
    }

    /// Nova sessão do estúdio (cmd.exe aberto pelo app).
    pub fn set_root(&self, pid: Option<u32>) {
        let root = pid.and_then(|pid| procs::creation_time(pid).map(|ctime| Root { pid, ctime }));
        let mut inner = self.inner.lock().unwrap();
        inner.root = root;
        drop(inner);
        self.wake();
    }

    pub fn subscribe(&self, ch: Channel<InvokeResponseBody>) {
        *self.shared.frames.lock().unwrap() = Some(ch);
    }

    pub fn set_watch(&self, watch: Option<Watch>) {
        *self.shared.watch.lock().unwrap() = watch;
        self.wake();
    }

    pub fn snapshot(&self) -> Snapshot {
        self.inner.lock().unwrap().last.clone()
    }

    /// Chave da camada de uma fonte "desktop:<chave>" desta sessão.
    pub fn layer_key(&self, source: &str) -> Option<String> {
        let inner = self.inner.lock().unwrap();
        inner.last.sources.iter().find(|s| s.id == source && s.kind == "desktop")?;
        source.strip_prefix("desktop:").map(str::to_string)
    }

    pub fn set_control(&self, control: Option<Control>) {
        self.inner.lock().unwrap().control = control;
        self.wake();
    }

    pub fn take_wake_rx(&self) -> Option<Receiver<()>> {
        self.wake_rx.lock().unwrap().take()
    }

    // ------------------------------------------------------------ o ciclo

    /// Uma volta: processos da sessão, conexões, controle e o retrato para a interface.
    /// Devolve o retrato se ele mudou, e o pedido de fechar o visualizador.
    pub fn tick(&self, viewer_open: bool) -> (Option<Snapshot>, bool) {
        let mut guard = self.inner.lock().unwrap();
        let inner = &mut *guard;
        let shared = self.shared.clone();
        let root = inner.root.clone();

        // 1. Processos da sessão.
        let desc = match &root {
            Some(r) => procs::descendants(&procs::snapshot(), r.pid, r.ctime),
            None => Vec::new(),
        };
        let session = root.is_some() && root.as_ref().and_then(|r| procs::creation_time(r.pid)) == root.as_ref().map(|r| r.ctime);
        let now = Instant::now();
        let mut keys: Vec<String> = Vec::new();
        let mut bgdesk_procs = 0;
        let mut live_ids = Vec::new();
        for (p, ctime) in &desc {
            if p.name == "bgdesk.exe" {
                bgdesk_procs += 1;
                live_ids.push((p.pid, *ctime));
                let scan = inner.keys.entry((p.pid, *ctime)).or_insert(KeyScan { keys: Vec::new(), tries: 0, next: now });
                if scan.keys.is_empty() && scan.tries < 6 && now >= scan.next {
                    scan.keys = procs::scan_agent_keys(p.pid);
                    scan.tries += 1;
                    scan.next = now + Duration::from_secs(5);
                }
                for k in &scan.keys {
                    if !keys.contains(k) {
                        keys.push(k.clone());
                    }
                }
            }
        }
        inner.keys.retain(|id, _| live_ids.contains(id));

        // 2. Navegadores com porta de depuração (o Playwright desta sessão).
        let mut seen_chrome = Vec::new();
        let mut browsers: Vec<Browser> = Vec::new();
        for (p, ctime) in &desc {
            if !BROWSERS.contains(&p.name.as_str()) {
                continue;
            }
            seen_chrome.push((p.pid, *ctime));
            let udd = inner
                .chrome
                .entry((p.pid, *ctime))
                .or_insert_with(|| {
                    let cmd = procs::command_line(p.pid)?;
                    if cmd.contains("--type=") || !cmd.contains("--remote-debugging-port=") {
                        return None;
                    }
                    procs::arg_value(&cmd, "--user-data-dir").map(PathBuf::from)
                })
                .clone();
            let Some(udd) = udd else { continue };
            let port = std::fs::read_to_string(udd.join("DevToolsActivePort"))
                .ok()
                .and_then(|s| s.lines().next().and_then(|l| l.trim().parse::<u16>().ok()));
            let Some(port) = port else { continue };
            let target = http_get(port, "/json/list").and_then(|body| pick_page(&body));
            browsers.push(Browser { pid: p.pid, port, target });
        }
        inner.chrome.retain(|id, _| seen_chrome.contains(id));
        inner.browsers = browsers;

        // 3. BgDesk: conexão só enquanto a sessão tem uma camada para mostrar e o host está ligado.
        let bg_port = bgdesk::read_port();
        let bg_on = bgdesk::port_alive(bg_port);
        let want_desktop = bg_on && !keys.is_empty();
        if inner.desktop.as_ref().map(|d| !d.alive.load(Ordering::SeqCst)).unwrap_or(false) {
            inner.desktop = None;
        }
        if !want_desktop {
            if let Some(d) = inner.desktop.take() {
                d.stop.store(true, Ordering::SeqCst);
            }
            inner.layers_cache.clear();
        } else if inner.desktop.is_none() {
            let have = inner.token.as_ref().map(|(p, _)| *p == bg_port).unwrap_or(false);
            let can_retry = inner.token_retry.map(|t| now >= t).unwrap_or(true);
            if !have && can_retry {
                // Só com o host já ligado: `workplace --print` nunca liga o BgDesk aqui.
                inner.token = bgdesk::print_link().ok().and_then(|l| l.token().map(|t| (l.port, t.to_string())));
                if inner.token.is_none() {
                    inner.token_retry = Some(now + Duration::from_secs(10));
                }
            }
            if let Some((port, token)) = inner.token.clone() {
                if inner.token_retry.map(|t| now >= t).unwrap_or(true) {
                    match desktop_connect(port, &token, shared.clone()) {
                        Some(conn) => {
                            inner.token_retry = None;
                            inner.desktop = Some(conn);
                        }
                        None => {
                            // Token recusado (host reiniciado?) ou porta ocupada: pede de novo daqui a pouco.
                            inner.token = None;
                            inner.token_retry = Some(now + Duration::from_secs(5));
                        }
                    }
                }
            }
        }
        if let Some(d) = &inner.desktop {
            if let Some(list) = d.layers.lock().unwrap().clone() {
                inner.layers_cache = list;
            }
        }

        // 4. As fontes, na ordem: áreas de trabalho, depois navegadores.
        let mut sources = Vec::new();
        for key in &keys {
            let Some(l) = inner.layers_cache.iter().find(|l| l["key"].as_str() == Some(key)) else { continue };
            let s = |n: &str| l[n].as_str().filter(|v| !v.is_empty()).map(str::to_string);
            sources.push(Source {
                id: format!("desktop:{key}"),
                kind: "desktop",
                state: s("state"),
                doing: s("doing"),
                last: s("last"),
                last_ago_s: l["lastAgoMs"].as_u64().map(|ms| ms / 5000 * 5),
                help: s("help"),
                url: None,
                page_title: None,
            });
        }
        for b in &inner.browsers {
            sources.push(Source {
                id: format!("browser:{}", b.pid),
                kind: "browser",
                state: None,
                doing: None,
                last: None,
                last_ago_s: None,
                help: None,
                url: b.target.as_ref().map(|t| t.url.clone()),
                page_title: b.target.as_ref().map(|t| t.title.clone()).filter(|t| !t.is_empty()),
            });
        }

        // 5. Quadros: o que a interface assiste.
        let watch = shared.watch.lock().unwrap().clone().filter(|w| sources.iter().any(|s| s.id == w.source));
        // Área de trabalho: `watch` no /ws só da camada assistida.
        if let Some(d) = inner.desktop.as_mut() {
            let spec = match &watch {
                Some(w) if w.source.starts_with("desktop:") => {
                    let key = &w.source["desktop:".len()..];
                    json!({ "type": "watch", "layers": { key: { "mode": "focus", "width": w.width.clamp(320, 1440), "quality": 70 } } })
                }
                _ => json!({ "type": "watch", "layers": {} }),
            }
            .to_string();
            if spec != d.sent_watch {
                let _ = d.tx.send(spec.clone());
                d.sent_watch = spec;
            }
        }
        // Navegador: um screencast só, da página assistida.
        let want_stream = watch.as_ref().filter(|w| w.source.starts_with("browser:")).and_then(|w| {
            let pid: u32 = w.source["browser:".len()..].parse().ok()?;
            let b = inner.browsers.iter().find(|b| b.pid == pid)?;
            let t = b.target.clone()?;
            Some((w.clone(), b.port, t))
        });
        let keep = match (&inner.stream, &want_stream) {
            (Some(s), Some((w, _, t))) => {
                s.alive.load(Ordering::SeqCst) && s.source == w.source && s.target == t.id && same_size(s.size, (w.width, w.height))
            }
            _ => false,
        };
        if !keep {
            if let Some(s) = inner.stream.take() {
                s.stop.store(true, Ordering::SeqCst);
            }
            if let Some((w, _port, t)) = want_stream {
                inner.stream = Some(stream_start(&w, &t, shared.clone()));
            }
        }

        // 6. Visualizador original (controle): fecha ao devolver, ao dispensar o pedido ou se a camada sumiu.
        let mut close_viewer = false;
        if !viewer_open && inner.control.as_ref().map(|c| c.opened.elapsed() > Duration::from_secs(15)).unwrap_or(false) {
            inner.control = None;
        }
        let layers_known = inner.desktop.is_some() && !inner.layers_cache.is_empty();
        if let Some(c) = inner.control.as_mut() {
            if let ControlMode::Layer { key, .. } = &c.mode {
                match inner.layers_cache.iter().find(|l| l["key"].as_str() == Some(key)) {
                    None => {
                        if layers_known || !bg_on {
                            close_viewer = true;
                        }
                    }
                    Some(l) => {
                        let st = l["state"].as_str().unwrap_or("");
                        let help = l["help"].as_str().map(|h| !h.is_empty()).unwrap_or(false);
                        if st == "user" {
                            c.saw_user = true;
                        } else if c.saw_user || (c.reason == "help" && !help && c.opened.elapsed() > Duration::from_secs(2)) {
                            close_viewer = true;
                        }
                    }
                }
            }
        }
        if close_viewer {
            inner.control = None;
        }

        let control = inner.control.as_ref().map(|c| ControlInfo {
            source: match &c.mode {
                ControlMode::Layer { source, .. } => Some(source.clone()),
                ControlMode::Full => None,
            },
            reason: c.reason.clone(),
        });
        let problem = (bgdesk_procs > 0
            && keys.is_empty()
            && inner.keys.values().all(|k| k.tries >= 2))
        .then(|| "Não consegui identificar a camada do BgDesk desta sessão.".to_string());
        let snap = Snapshot { session, sources, bgdesk: if bg_on { "on" } else { "off" }, control, problem };
        let changed = snap != inner.last;
        inner.last = snap.clone();
        (changed.then_some(snap), close_viewer)
    }

    /// Para o visualizador original travado numa camada: a âncora que ele deve ter.
    pub fn locked_fragment(&self) -> Option<String> {
        let inner = self.inner.lock().unwrap();
        match &inner.control.as_ref()?.mode {
            ControlMode::Layer { key, .. } => Some(format!("/layer/{key}")),
            ControlMode::Full => None,
        }
    }
}

fn same_size(a: (u32, u32), b: (u32, u32)) -> bool {
    let close = |x: u32, y: u32| (x as f64 - y as f64).abs() <= (x.max(y) as f64) * 0.15;
    close(a.0, b.0) && close(a.1, b.1)
}

// ---------------------------------------------------------------- HTTP mínimo (DevTools)

fn http_get(port: u16, path: &str) -> Option<String> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_millis(300)).ok()?;
    s.set_read_timeout(Some(Duration::from_millis(800))).ok()?;
    s.set_write_timeout(Some(Duration::from_millis(300))).ok()?;
    write!(s, "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n").ok()?;
    let mut raw = Vec::new();
    let _ = s.take(4 << 20).read_to_end(&mut raw);
    let text = String::from_utf8_lossy(&raw);
    let (head, body) = text.split_once("\r\n\r\n")?;
    head.starts_with("HTTP/1.1 200").then(|| body.to_string())
}

/// A página que o agente está usando: a primeira "page" da lista (o Chrome põe a mais recente antes).
fn pick_page(body: &str) -> Option<Target> {
    let list: Vec<Value> = serde_json::from_str(body).ok()?;
    list.iter()
        .filter(|t| t["type"].as_str() == Some("page"))
        .filter(|t| {
            let u = t["url"].as_str().unwrap_or("");
            !u.starts_with("devtools://") && !u.starts_with("chrome-extension://")
        })
        .find_map(|t| {
            let ws = t["webSocketDebuggerUrl"].as_str()?;
            // Só conecta em 127.0.0.1 (a lista vem de um processo local, mas não custa conferir).
            if !ws.starts_with("ws://127.0.0.1:") {
                return None;
            }
            Some(Target {
                id: t["id"].as_str()?.to_string(),
                ws: ws.to_string(),
                url: t["url"].as_str().unwrap_or("").to_string(),
                title: t["title"].as_str().unwrap_or("").to_string(),
            })
        })
}

// ---------------------------------------------------------------- WebSocket

fn ws_open(url: &str, headers: &[(&'static str, String)]) -> Option<WebSocket<TcpStream>> {
    let mut req = url.into_client_request().ok()?;
    for (k, v) in headers {
        req.headers_mut().insert(*k, HeaderValue::from_str(v).ok()?);
    }
    let authority = req.uri().authority()?.as_str().to_string();
    let addr: SocketAddr = authority.parse().ok()?;
    if !addr.ip().is_loopback() {
        return None;
    }
    let stream = TcpStream::connect_timeout(&addr, Duration::from_millis(800)).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(3))).ok()?;
    stream.set_nodelay(true).ok()?;
    let (ws, _) = tungstenite::client(req, stream).ok()?;
    ws.get_ref().set_read_timeout(Some(Duration::from_millis(200))).ok()?;
    Some(ws)
}

fn timed_out(e: &tungstenite::Error) -> bool {
    matches!(e, tungstenite::Error::Io(io) if matches!(io.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut))
}

fn desktop_connect(port: u16, token: &str, shared: Arc<Shared>) -> Option<DesktopConn> {
    let origin = format!("http://127.0.0.1:{port}");
    let mut ws = ws_open(&format!("ws://127.0.0.1:{port}/ws"), &[("Cookie", format!("bgdesk={token}")), ("Origin", origin)])?;
    let (tx, rx) = mpsc::channel::<String>();
    let stop = Arc::new(AtomicBool::new(false));
    let alive = Arc::new(AtomicBool::new(true));
    let layers = Arc::new(Mutex::new(None));
    let (stop2, alive2, layers2) = (stop.clone(), alive.clone(), layers.clone());
    std::thread::Builder::new()
        .name("painel-bgdesk".into())
        .spawn(move || {
            'outer: while !stop2.load(Ordering::SeqCst) {
                while let Ok(m) = rx.try_recv() {
                    if ws.send(Message::text(m)).is_err() {
                        break 'outer;
                    }
                }
                match ws.read() {
                    Ok(Message::Text(t)) => {
                        if let Ok(v) = serde_json::from_str::<Value>(t.as_str()) {
                            if v["type"] == "layers" {
                                let list = v["layers"].as_array().cloned().unwrap_or_default();
                                *layers2.lock().unwrap() = Some(list);
                            }
                        }
                    }
                    Ok(Message::Binary(b)) => {
                        if b.len() < 4 {
                            continue;
                        }
                        let n = u32::from_be_bytes([b[0], b[1], b[2], b[3]]) as usize;
                        if b.len() < 4 + n {
                            continue;
                        }
                        let Ok(h) = serde_json::from_slice::<Value>(&b[4..4 + n]) else { continue };
                        let (Some(layer), Some("focus")) = (h["layer"].as_str(), h["mode"].as_str()) else { continue };
                        let source = format!("desktop:{layer}");
                        if shared.watching(&source) {
                            shared.send_frame(&source, h["width"].as_u64().unwrap_or(0), h["height"].as_u64().unwrap_or(0), &b[4 + n..]);
                        }
                    }
                    Ok(Message::Close(_)) => break,
                    Ok(_) => {}
                    Err(e) if timed_out(&e) => {}
                    Err(_) => break,
                }
            }
            let _ = ws.close(None);
            let _ = ws.flush();
            alive2.store(false, Ordering::SeqCst);
        })
        .ok()?;
    Some(DesktopConn { tx, stop, alive, layers, sent_watch: String::new() })
}

fn stream_start(w: &Watch, t: &Target, shared: Arc<Shared>) -> Stream {
    let stop = Arc::new(AtomicBool::new(false));
    let alive = Arc::new(AtomicBool::new(true));
    let (stop2, alive2) = (stop.clone(), alive.clone());
    let (source, ws_url, size) = (w.source.clone(), t.ws.clone(), (w.width, w.height));
    let source2 = source.clone();
    let _ = std::thread::Builder::new().name("painel-navegador".into()).spawn(move || {
        if let Some(mut ws) = ws_open(&ws_url, &[]) {
            let start = json!({
                "id": 1, "method": "Page.startScreencast",
                "params": { "format": "jpeg", "quality": 70, "maxWidth": size.0.clamp(320, 2560), "maxHeight": size.1.clamp(200, 1600), "everyNthFrame": 1 }
            });
            let mut next_id = 2u64;
            if ws.send(Message::text(start.to_string())).is_ok() {
                while !stop2.load(Ordering::SeqCst) {
                    match ws.read() {
                        Ok(Message::Text(t)) => {
                            let Ok(v) = serde_json::from_str::<Value>(t.as_str()) else { continue };
                            if v["method"] != "Page.screencastFrame" {
                                continue;
                            }
                            let p = &v["params"];
                            let ack = json!({ "id": next_id, "method": "Page.screencastFrameAck", "params": { "sessionId": p["sessionId"] } });
                            next_id += 1;
                            if ws.send(Message::text(ack.to_string())).is_err() {
                                break;
                            }
                            if let Some(Ok(jpeg)) = p["data"].as_str().map(|d| base64::engine::general_purpose::STANDARD.decode(d)) {
                                let m = &p["metadata"];
                                let dw = m["deviceWidth"].as_f64().unwrap_or(0.0) as u64;
                                let dh = m["deviceHeight"].as_f64().unwrap_or(0.0) as u64;
                                if shared.watching(&source2) {
                                    shared.send_frame(&source2, dw, dh, &jpeg);
                                }
                            }
                        }
                        Ok(Message::Close(_)) => break,
                        Ok(_) => {}
                        Err(e) if timed_out(&e) => {}
                        Err(_) => break,
                    }
                }
                let _ = ws.send(Message::text(json!({ "id": next_id, "method": "Page.stopScreencast" }).to_string()));
            }
            let _ = ws.close(None);
            let _ = ws.flush();
        }
        alive2.store(false, Ordering::SeqCst);
    });
    Stream { source, target: t.id.clone(), size, stop, alive }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_first_page() {
        let body = r#"[
            {"type":"browser_ui","id":"u","url":"chrome://omnibox-popup.top-chrome/","webSocketDebuggerUrl":"ws://127.0.0.1:9/devtools/page/u"},
            {"type":"page","id":"p1","url":"https://example.com/","title":"Example","webSocketDebuggerUrl":"ws://127.0.0.1:9/devtools/page/p1"},
            {"type":"page","id":"p2","url":"about:blank","title":"","webSocketDebuggerUrl":"ws://127.0.0.1:9/devtools/page/p2"}
        ]"#;
        let t = pick_page(body).unwrap();
        assert_eq!(t.id, "p1");
        assert_eq!(t.title, "Example");
        assert!(pick_page(r#"[{"type":"page","id":"x","url":"a","webSocketDebuggerUrl":"ws://10.0.0.1:9/x"}]"#).is_none());
    }

    #[test]
    fn size_tolerance() {
        assert!(same_size((800, 600), (820, 610)));
        assert!(!same_size((800, 600), (1200, 600)));
    }
}
