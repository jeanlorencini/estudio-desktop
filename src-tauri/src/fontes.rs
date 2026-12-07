//! Fontes do painel: o que o agente de cada aba está usando para testar visualmente. O painel mostra
//! as da aba ativa; as das outras abas viram o sinal na própria aba (teste visual, precisa de você).
//!
//! - Área de trabalho: as camadas do BgDesk cujas chaves estão na memória dos `bgdesk.exe mcp`
//!   descendentes da sessão (procs.rs). Lista e quadros vêm do `/ws` do BgDesk, por um cliente
//!   nativo que pede só as nossas camadas. Também as áreas nomeadas (`bgdesk call` com `layer`)
//!   que um processo da sessão usou: é assim que um projeto roda o próprio trabalho no BgDesk.
//! - Navegador: o Chrome do Playwright descendente da sessão, que o app faz abrir com
//!   `--remote-debugging-port=0` (PLAYWRIGHT_MCP_CONFIG). Quadros por `Page.startScreencast`.
//!
//! Os quadros só são pedidos enquanto a interface assiste a uma fonte; as duas origens só mandam
//! um quadro quando a imagem muda, e só um quadro por vez fica a caminho da interface.
//!
//! Travas: `public` é curta (comandos da interface e o gancho da âncora, na thread principal);
//! `work` é só da thread do painel, que faz a E/S lenta sem segurar `public`.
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
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};
use tungstenite::client::IntoClientRequest;
use tungstenite::http::HeaderValue;
use tungstenite::{Message, WebSocket};

const BROWSERS: [&str; 3] = ["chrome.exe", "chrome-headless-shell.exe", "msedge.exe"];
/// No máximo 8 quadros por segundo para a interface: cada quadro grande passa pela busca (fetch)
/// do IPC do Tauri, e a memória do WebView2 crescia com o número de quadros (medido a 60/s).
const FRAME_GAP: Duration = Duration::from_millis(125);

/// Trava que sobrevive a um pânico em outra thread (o app usa panic=abort, mas não custa).
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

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
    /// Área nomeada pelo projeto (`bgdesk call` com `layer`); vazio na camada do agente.
    pub area: Option<String>,
    /// Navegador: endereço sem query nem âncora (podem levar códigos e tokens).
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
    /// Aba dona da sessão.
    pub tab: String,
    /// Geração da sessão (a da interface): retratos de sessões antigas são descartados lá.
    pub generation: u64,
    pub session: bool,
    pub sources: Vec<Source>,
    /// "on" | "off"
    pub bgdesk: &'static str,
    /// Só no retrato da aba que tem o visualizador aberto.
    pub control: Option<ControlInfo>,
    /// Algo que impede o painel de mostrar uma fonte (dito na interface, não escondido).
    pub problem: Option<String>,
    pub browser_note: Option<String>,
    /// Processos do projeto rodando na árvore da aba (um servidor que o agente deixou ligado, por
    /// exemplo): fechar ou soltar a aba os encerraria.
    pub extra: Vec<String>,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Watch {
    pub source: String,
    pub width: u32,
    pub height: u32,
}

// ---------------------------------------------------------------- quadros

#[derive(Clone)]
struct Frame {
    source: String,
    w: u64,
    h: u64,
    jpeg: Arc<Vec<u8>>,
}

/// Entrega nativa de um quadro à interface (memória compartilhada do WebView2): cabeçalho JSON e JPEG.
pub type Poster = Box<dyn Fn(String, Arc<Vec<u8>>) + Send + Sync>;

/// Para onde vão os quadros: memória compartilhada, ou o `Channel` do Tauri como reserva.
enum Sink {
    Native(Poster),
    Channel(Channel<InvokeResponseBody>),
}

/// Compartilhado com as threads das conexões: para onde vão os quadros e o que se assiste.
struct Shared {
    frames: Mutex<Option<Arc<Sink>>>,
    watch: Mutex<Option<Watch>>,
    /// Janela à vista (nem minimizada nem escondida): sem isso, nenhum quadro sai.
    visible: AtomicBool,
    /// Um quadro por vez a caminho da interface; o mais novo espera aqui.
    in_flight: Mutex<Option<Instant>>,
    pending: Mutex<Option<Frame>>,
    last_sent: Mutex<Option<Instant>>,
    /// O último quadro de cada fonte: a área de trabalho só manda quadro quando muda, então ao
    /// voltar a assistir uma tela parada a imagem vem daqui.
    cache: Mutex<HashMap<String, Frame>>,
    /// Áreas nomeadas achadas pela thread das áreas (aba, geração, chave), esperando a próxima volta.
    named_hits: Mutex<Vec<(String, u64, String)>>,
    /// Só o protocolo antigo precisa observar novos processos da CLI.
    legacy_bgdesk: AtomicBool,
    /// Raiz da sessão de cada aba, para a thread das áreas.
    trees: Mutex<HashMap<String, TreeRoot>>,
}

/// Geração da sessão e (PID, hora de criação) do cmd.exe dela.
type TreeRoot = (u64, (u32, u64));

impl Shared {
    fn watching(&self, source: &str) -> bool {
        self.visible.load(Ordering::SeqCst) && lock(&self.watch).as_ref().map(|w| w.source == source).unwrap_or(false)
    }

    fn frame(&self, source: &str, w: u64, h: u64, jpeg: Vec<u8>) {
        let f = Frame { source: source.to_string(), w, h, jpeg: Arc::new(jpeg) };
        lock(&self.cache).insert(f.source.clone(), f.clone());
        if self.watching(source) {
            self.deliver(f);
        }
    }

    /// Entrega já, se o caminho está livre e o intervalo passou; senão o quadro espera (o mais
    /// novo substitui o anterior) e o marcapasso o entrega. A última imagem nunca se perde.
    fn deliver(&self, f: Frame) {
        if self.can_send() {
            self.mark_sent();
            self.send(&f);
        } else {
            *lock(&self.pending) = Some(f);
        }
    }

    fn can_send(&self) -> bool {
        // Se a interface não confirmou em 2 s (recarregou?), o caminho é dado como livre.
        let free = lock(&self.in_flight).map(|t| t.elapsed() >= Duration::from_secs(2)).unwrap_or(true);
        free && lock(&self.last_sent).map(|t| t.elapsed() >= FRAME_GAP).unwrap_or(true)
    }

    fn mark_sent(&self) {
        let now = Instant::now();
        *lock(&self.in_flight) = Some(now);
        *lock(&self.last_sent) = Some(now);
    }

    /// Chamado pelo marcapasso: entrega o quadro que espera, quando pode.
    fn pace(&self) {
        if lock(&self.pending).is_none() || !self.can_send() {
            return;
        }
        let Some(f) = lock(&self.pending).take() else { return };
        if self.watching(&f.source) {
            self.mark_sent();
            self.send(&f);
        }
    }

    fn send(&self, f: &Frame) {
        let Some(sink) = lock(&self.frames).clone() else { return };
        let header = json!({ "source": f.source, "w": f.w, "h": f.h }).to_string();
        match &*sink {
            Sink::Native(post) => post(header, f.jpeg.clone()),
            Sink::Channel(ch) => {
                // Pacote: u32 (big endian) com o tamanho do cabeçalho, o cabeçalho JSON e o JPEG.
                let mut packet = Vec::with_capacity(4 + header.len() + f.jpeg.len());
                packet.extend_from_slice(&(header.len() as u32).to_be_bytes());
                packet.extend_from_slice(header.as_bytes());
                packet.extend_from_slice(&f.jpeg);
                let _ = ch.send(InvokeResponseBody::Raw(packet));
            }
        }
    }

    fn frame_done(&self) {
        *lock(&self.in_flight) = None;
        self.pace();
    }
}

// ---------------------------------------------------------------- estado

#[derive(Clone)]
struct Root {
    pid: u32,
    ctime: u64,
}

/// A sessão do estúdio de uma aba.
#[derive(Clone)]
struct TabRoot {
    root: Option<Root>,
    bgdesk_session: Option<String>,
    generation: u64,
    browser_note: Option<String>,
}

#[derive(Clone)]
pub enum ControlMode {
    Layer { key: String, source: String },
    Full,
}

#[derive(Clone)]
pub struct Control {
    id: u64,
    /// Aba que abriu o visualizador (sempre a ativa): trocar de aba o fecha.
    tab: String,
    mode: ControlMode,
    reason: String,
    saw_user: bool,
    opened: Instant,
    /// A primeira carga vem com `/?t=` (o servidor troca por cookie e redireciona); depois, nunca mais.
    first_load_done: bool,
    last_redirect: Option<Instant>,
}

/// Estado lido e escrito pelos comandos: trava sempre curta.
struct Public {
    roots: HashMap<String, TabRoot>,
    active: Option<String>,
    control: Option<Control>,
    opening: bool,
    layer_present: bool,
    last: HashMap<String, Snapshot>,
}

/// Área nomeada que um processo da aba usou. Fica enquanto existir no BgDesk.
struct Named {
    key: String,
    generation: u64,
    seen: Instant,
}

struct KeyScan {
    mcp: bool,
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

struct ChromeInfo {
    udd: PathBuf,
    port: Option<u16>,
}

struct Browser {
    tab: String,
    pid: u32,
    target: Option<Target>,
}

#[derive(Clone, Copy, Default, PartialEq, Eq)]
enum LayerProtocol {
    #[default]
    Unknown,
    Legacy,
    Tagged,
}

#[derive(Clone, Default)]
struct LayerList {
    protocol: LayerProtocol,
    layers: Vec<Value>,
}

impl LayerList {
    fn from_wire(message: &Value) -> Self {
        let Some(layers) = message["layers"].as_array().filter(|_| message["agent"] == true) else { return Self::default() };
        let protocol = match &message["sessionTags"] {
            v if v.as_u64() == Some(1) => LayerProtocol::Tagged,
            Value::Null if layers.iter().any(|l| l.get("studioSession").is_some()) => LayerProtocol::Tagged,
            Value::Null => LayerProtocol::Legacy,
            _ => LayerProtocol::Unknown,
        };
        Self { protocol, layers: layers.clone() }
    }

    fn keys_for(&self, tag: Option<&str>, legacy: &[String]) -> Vec<String> {
        if self.protocol == LayerProtocol::Legacy { return legacy.to_vec(); }
        let Some(tag) = tag.filter(|t| !t.is_empty() && self.protocol == LayerProtocol::Tagged) else { return Vec::new() };
        let mut keys: Vec<String> = self.layers.iter().filter_map(|l| {
            let key = l["key"].as_str()?;
            let safe = key != "main" && !key.is_empty() && key.len() <= 64 && key.chars().all(|c| c.is_alphanumeric() || "-_.".contains(c));
            (safe && l["studioSession"].as_str() == Some(tag)).then(|| key.to_owned())
        }).collect();
        keys.sort_by_key(|k| !k.starts_with("agent-"));
        keys
    }
}

// Uma área nomeada pode voltar com a mesma chave em outra sessão. O último quadro da
// antiga não pode entrar no cache da nova. Só a chave (antes de ':') vai ao visualizador.
fn desktop_source(key: &str, tag: Option<&str>) -> String {
    match tag {
        Some(t) if t.len() == 32 && t.bytes().all(|c| c.is_ascii_hexdigit()) => format!("desktop:{key}:{t}"),
        _ => format!("desktop:{key}"),
    }
}

fn desktop_key(source: &str) -> Option<&str> {
    source.strip_prefix("desktop:")?.split(':').next()
}

/// Conexão com o `/ws` do BgDesk.
struct DesktopConn {
    tx: Sender<String>,
    stop: Arc<AtomicBool>,
    alive: Arc<AtomicBool>,
    layers: Arc<Mutex<Option<LayerList>>>,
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

/// Estado da thread do painel (ninguém mais trava isto).
struct Work {
    keys: HashMap<(u32, u64), KeyScan>,
    chrome: HashMap<(u32, u64), Option<ChromeInfo>>,
    /// Processo da árvore que não é do estúdio (None = conhecido; Some(nome) = do projeto).
    kinds: HashMap<(u32, u64), Option<String>>,
    /// Página preferida de cada navegador e quantas voltas seguidas outra apareceu primeiro.
    preferred: HashMap<u32, (String, u8)>,
    browsers: Vec<Browser>,
    desktop: Option<DesktopConn>,
    desktop_lost: Option<Instant>,
    stream: Option<Stream>,
    token: Option<(u16, String)>,
    token_retry: Option<Instant>,
    token_backoff: u64,
    layers_cache: LayerList,
    named: HashMap<String, Vec<Named>>,
}

pub struct Fontes {
    public: Mutex<Public>,
    work: Mutex<Work>,
    shared: Arc<Shared>,
    next_control: AtomicU64,
    wake_tx: Mutex<Sender<()>>,
    wake_rx: Mutex<Option<Receiver<()>>>,
}

/// Classifica um processo da árvore de uma aba: o estúdio e as ferramentas dele (None), ou um
/// processo do projeto (Some(nome)), que fechar ou soltar a aba encerraria.
fn classify(p: &procs::Proc) -> Option<String> {
    const KNOWN: [&str; 9] = [
        "cmd.exe",
        "conhost.exe",
        "openconsole.exe",
        "bgdesk.exe",
        "chrome.exe",
        "chrome-headless-shell.exe",
        "msedge.exe",
        "chrome_crashpad_handler.exe",
        "crashpad_handler.exe",
    ];
    if KNOWN.contains(&p.name.as_str()) {
        return None;
    }
    if p.name == "node.exe" {
        let args = procs::command_line(p.pid).map(|c| procs::argv(&c)).unwrap_or_default();
        let joined = args.join(" ").to_lowercase().replace('/', "\\");
        // O pi (e os subagentes), o codegraph e o Playwright MCP do estúdio.
        if ["pi-coding-agent", "codegraph", "@playwright\\mcp"].iter().any(|k| joined.contains(k)) {
            return None;
        }
        let script = args
            .iter()
            .skip(1)
            .find(|a| !a.starts_with('-'))
            .and_then(|a| std::path::Path::new(a).file_stem().map(|s| s.to_string_lossy().into_owned()));
        return Some(match script {
            Some(s) => format!("node ({s})"),
            None => "node".into(),
        });
    }
    Some(p.name.trim_end_matches(".exe").to_string())
}

impl Fontes {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel();
        Self {
            public: Mutex::new(Public {
                roots: HashMap::new(),
                active: None,
                control: None,
                opening: false,
                layer_present: false,
                last: HashMap::new(),
            }),
            work: Mutex::new(Work {
                keys: HashMap::new(),
                chrome: HashMap::new(),
                kinds: HashMap::new(),
                preferred: HashMap::new(),
                browsers: Vec::new(),
                desktop: None,
                desktop_lost: None,
                stream: None,
                token: None,
                token_retry: None,
                token_backoff: 5,
                layers_cache: LayerList::default(),
                named: HashMap::new(),
            }),
            shared: Arc::new(Shared {
                frames: Mutex::new(None),
                watch: Mutex::new(None),
                visible: AtomicBool::new(true),
                in_flight: Mutex::new(None),
                pending: Mutex::new(None),
                last_sent: Mutex::new(None),
                cache: Mutex::new(HashMap::new()),
                named_hits: Mutex::new(Vec::new()),
                legacy_bgdesk: AtomicBool::new(false),
                trees: Mutex::new(HashMap::new()),
            }),
            next_control: AtomicU64::new(1),
            wake_tx: Mutex::new(tx),
            wake_rx: Mutex::new(Some(rx)),
        }
    }

    /// Marcapasso dos quadros (uma thread leve, acordando a cada 40 ms).
    pub fn start_pacer(&self) {
        let shared = self.shared.clone();
        let _ = std::thread::Builder::new().name("painel-quadros".into()).spawn(move || loop {
            std::thread::sleep(Duration::from_millis(40));
            shared.pace();
        });
    }

    /// Áreas nomeadas: um `bgdesk call` dura ~200 ms e a volta do painel é de 1 s. A cada 50 ms
    /// esta thread pega só a lista de PIDs (~0,06 ms; a foto completa leva 16–19 ms) e olha os
    /// processos novos: se for um `bgdesk call` com `layer` descendente da sessão de uma aba, a
    /// área entra no painel dela. Só roda com uma sessão aberta e o BgDesk ligado. Um Job Object
    /// por aba avisaria sem espiar, mas o host do BgDesk, ao nascer numa aba, ficaria preso nele
    /// (DECISOES.md).
    pub fn start_areas(&self) {
        let shared = self.shared.clone();
        let wake = lock(&self.wake_tx).clone();
        let _ = std::thread::Builder::new().name("painel-areas".into()).spawn(move || {
            // PIDs da volta anterior, em ordem (busca binária; mais barato que montar um conjunto).
            let mut known: Vec<u32> = Vec::new();
            loop {
                if !shared.legacy_bgdesk.load(Ordering::Relaxed) {
                    known.clear();
                    std::thread::sleep(Duration::from_millis(250));
                    continue;
                }
                std::thread::sleep(Duration::from_millis(50));
                let trees = lock(&shared.trees).clone();
                let (Some(exe), false) = (bgdesk::exe(), trees.is_empty()) else {
                    known.clear();
                    continue;
                };
                let mut now = procs::pids();
                now.sort_unstable();
                // Primeira volta: só a base (o que já rodava não é novo).
                let fresh: Vec<u32> = if known.is_empty() {
                    Vec::new()
                } else {
                    now.iter().copied().filter(|p| known.binary_search(p).is_err()).collect()
                };
                known = now;
                let mut found = false;
                for pid in fresh {
                    if procs::exe_name(pid).as_deref() != Some("bgdesk.exe") {
                        continue;
                    }
                    let (Some(ct), Some(layer)) = (
                        procs::creation_time(pid),
                        procs::command_line(pid).and_then(|c| procs::bgdesk_call_layer(&procs::argv(&c), &exe)),
                    ) else {
                        continue;
                    };
                    for (tab, (generation, root)) in &trees {
                        if procs::descends_from(pid, ct, *root) {
                            lock(&shared.named_hits).push((tab.clone(), *generation, layer.clone()));
                            found = true;
                        }
                    }
                }
                if found {
                    let _ = wake.send(());
                }
            }
        });
    }

    /// A raiz da sessão de cada aba, para a thread das áreas nomeadas.
    fn watch_tree(&self, tab: &str, generation: u64, root: Option<&Root>) {
        let mut trees = lock(&self.shared.trees);
        match root {
            Some(r) => trees.insert(tab.to_string(), (generation, (r.pid, r.ctime))),
            None => trees.remove(tab),
        };
    }

    pub fn wake(&self) {
        let _ = lock(&self.wake_tx).send(());
    }

    pub fn take_wake_rx(&self) -> Option<Receiver<()>> {
        lock(&self.wake_rx).take()
    }

    /// Nova sessão do estúdio numa aba (cmd.exe aberto pelo app), com a geração da interface.
    pub fn set_root(&self, tab: &str, pid: Option<u32>, generation: u64, browser_note: Option<String>, bgdesk_session: Option<String>) {
        let root = pid.and_then(|pid| procs::creation_time(pid).map(|ctime| Root { pid, ctime }));
        self.watch_tree(tab, generation, root.as_ref());
        let mut p = lock(&self.public);
        p.roots.insert(tab.to_string(), TabRoot { root, generation, browser_note, bgdesk_session });
        if p.control.as_ref().map(|c| c.tab == tab).unwrap_or(false) {
            p.control = None;
        }
        let old: Vec<String> = p.last.remove(tab).map(|s| s.sources.into_iter().map(|x| x.id).collect()).unwrap_or_default();
        drop(p);
        lock(&self.shared.cache).retain(|id, _| !old.contains(id));
        self.wake();
    }

    /// A aba foi fechada ou solta: a sessão dela sai do painel.
    pub fn remove_root(&self, tab: &str) {
        self.watch_tree(tab, 0, None);
        let mut p = lock(&self.public);
        p.roots.remove(tab);
        if p.control.as_ref().map(|c| c.tab == tab).unwrap_or(false) {
            p.control = None;
        }
        let old: Vec<String> = p.last.remove(tab).map(|s| s.sources.into_iter().map(|x| x.id).collect()).unwrap_or_default();
        drop(p);
        lock(&self.shared.cache).retain(|id, _| !old.contains(id));
        self.wake();
    }

    /// A aba à vista: o painel e o controle são dela. Trocar de aba fecha o visualizador da outra.
    pub fn set_active(&self, tab: Option<String>) {
        let mut p = lock(&self.public);
        if p.control.as_ref().map(|c| Some(&c.tab) != tab.as_ref()).unwrap_or(false) {
            p.control = None;
        }
        p.active = tab;
        drop(p);
        self.wake();
    }

    /// Janela à vista ou não (minimizada ou escondida): sem quadros enquanto não estiver.
    pub fn set_visible(&self, visible: bool) -> bool {
        let was = self.shared.visible.swap(visible, Ordering::SeqCst);
        if was != visible && visible {
            // Ao voltar, a última imagem aparece na hora.
            let source = lock(&self.shared.watch).as_ref().map(|w| w.source.clone());
            if let Some(f) = source.and_then(|s| lock(&self.shared.cache).get(&s).cloned()) {
                self.shared.deliver(f);
            }
        }
        was != visible
    }

    pub fn subscribe(&self, ch: Channel<InvokeResponseBody>) {
        *lock(&self.shared.frames) = Some(Arc::new(Sink::Channel(ch)));
        *lock(&self.shared.in_flight) = None;
    }

    pub fn subscribe_native(&self, post: Poster) {
        *lock(&self.shared.frames) = Some(Arc::new(Sink::Native(post)));
        *lock(&self.shared.in_flight) = None;
    }

    pub fn set_watch(&self, watch: Option<Watch>) {
        let source = watch.as_ref().map(|w| w.source.clone());
        *lock(&self.shared.watch) = watch;
        *lock(&self.shared.pending) = None;
        // Ao passar a assistir uma fonte, a última imagem dela aparece na hora.
        if self.shared.visible.load(Ordering::SeqCst) {
            if let Some(f) = source.and_then(|s| lock(&self.shared.cache).get(&s).cloned()) {
                self.shared.deliver(f);
            }
        }
        self.wake();
    }

    pub fn frame_done(&self) {
        self.shared.frame_done();
    }

    /// Os retratos de todas as abas.
    pub fn snapshots(&self) -> Vec<Snapshot> {
        lock(&self.public).last.values().cloned().collect()
    }

    /// Chave da camada de uma fonte "desktop:<chave>" que está no retrato atual da aba ativa.
    pub fn layer_key(&self, source: &str) -> Option<String> {
        let p = lock(&self.public);
        let snap = p.last.get(p.active.as_deref()?)?;
        snap.sources.iter().find(|s| s.id == source && s.kind == "desktop")?;
        desktop_key(source).map(str::to_string)
    }

    /// Começa a abrir o visualizador (para a aba ativa); devolve o id do controle.
    pub fn begin_control(&self, mode: ControlMode, reason: String) -> u64 {
        let id = self.next_control.fetch_add(1, Ordering::SeqCst);
        let mut p = lock(&self.public);
        let tab = p.active.clone().unwrap_or_default();
        p.control = Some(Control {
            id,
            tab,
            mode,
            reason,
            saw_user: false,
            opened: Instant::now(),
            first_load_done: false,
            last_redirect: None,
        });
        p.opening = true;
        drop(p);
        self.wake();
        id
    }

    /// Terminou de abrir. Devolve se o controle ainda é este (senão o visualizador deve fechar).
    pub fn end_opening(&self, id: u64, ok: bool) -> bool {
        let mut p = lock(&self.public);
        p.opening = false;
        let current = p.control.as_ref().map(|c| c.id == id).unwrap_or(false);
        if !ok && current {
            p.control = None;
        }
        drop(p);
        self.wake();
        current && ok
    }

    pub fn clear_control(&self) {
        lock(&self.public).control = None;
        self.wake();
    }

    /// Gancho da âncora (thread principal): para onde mandar o visualizador, se ele saiu da camada
    /// desta sessão. É uma barreira de interface: a página do BgDesk tem o cookie e os dados de
    /// todas as camadas; a trava só impede que a grade com as outras sessões fique na tela.
    pub fn lock_redirect(&self, current: &str, port: u16) -> Option<String> {
        let mut p = lock(&self.public);
        let present = p.layer_present;
        let c = p.control.as_mut()?;
        let ControlMode::Layer { key, .. } = &c.mode else { return None };
        let frag = format!("/layer/{key}");
        let u = url::Url::parse(current).ok()?;
        let same_origin = u.scheme() == "http" && u.host_str() == Some("127.0.0.1") && u.port() == Some(port);
        let first = !c.first_load_done && u.query().map(|q| q.starts_with("t=")).unwrap_or(false);
        if same_origin && u.query().is_none() {
            c.first_load_done = true;
        }
        let ok = same_origin && u.path() == "/" && u.fragment() == Some(frag.as_str()) && (u.query().is_none() || first);
        // Camada sumindo: o tick fecha o visualizador; sem redirecionar em laço até lá.
        if ok || !present || c.last_redirect.map(|t| t.elapsed() < Duration::from_millis(400)).unwrap_or(false) {
            return None;
        }
        c.last_redirect = Some(Instant::now());
        Some(format!("http://127.0.0.1:{port}/#{frag}"))
    }

    // ------------------------------------------------------------ o ciclo

    /// Uma volta: processos de todas as abas (uma foto só), conexões, controle e os retratos.
    /// Devolve os retratos que mudaram, e se o visualizador deve fechar.
    pub fn tick(&self, viewer_open: bool) -> (Vec<Snapshot>, bool) {
        let (roots, active, control) = {
            let p = lock(&self.public);
            (p.roots.clone(), p.active.clone(), p.control.clone())
        };
        let mut guard = lock(&self.work);
        let w = &mut *guard;
        let shared = self.shared.clone();
        let now = Instant::now();
        let visible = shared.visible.load(Ordering::SeqCst);

        // Áreas nomeadas: as novas chegam da thread das áreas; as de sessões que acabaram saem.
        for (tab, generation, key) in lock(&shared.named_hits).drain(..) {
            let list = w.named.entry(tab).or_default();
            match list.iter_mut().find(|n| n.key == key && n.generation == generation) {
                Some(n) => n.seen = now,
                None => list.push(Named { key, generation, seen: now }),
            }
        }
        w.named.retain(|tab, list| {
            let generation = roots.get(tab).filter(|r| r.root.is_some()).map(|r| r.generation);
            list.retain(|n| Some(n.generation) == generation);
            !list.is_empty()
        });

        // 1. Processos de cada aba (uma foto da máquina por volta).
        let all = if roots.values().any(|r| r.root.is_some()) { procs::snapshot() } else { Vec::new() };
        let legacy = w.desktop.as_ref().is_some_and(|d| d.alive.load(Ordering::SeqCst) && lock(&d.layers).as_ref().is_some_and(|s| s.protocol == LayerProtocol::Legacy));
        shared.legacy_bgdesk.store(legacy, Ordering::Relaxed);
        let bgdesk_exe = bgdesk::exe();
        struct TabWork {
            session: bool,
            keys: Vec<String>,
            mcp_procs: usize,
            /// Alguma chave desta aba ainda está sendo procurada (menos de 2 tentativas).
            scanning: bool,
            extra: Vec<String>,
            chromes: Vec<(u32, u64)>,
        }
        let mut per_tab: HashMap<String, TabWork> = HashMap::new();
        let mut alive_ids = Vec::new();
        let mut seen_chrome = Vec::new();
        let mut alive_kinds = Vec::new();
        for (tab, tr) in &roots {
            let session = tr.root.as_ref().map(|r| procs::creation_time(r.pid) == Some(r.ctime)).unwrap_or(false);
            let desc = match (&tr.root, session) {
                (Some(r), true) => procs::descendants(&all, r.pid, r.ctime),
                _ => Vec::new(),
            };
            let mut tw = TabWork { session, keys: Vec::new(), mcp_procs: 0, scanning: false, extra: Vec::new(), chromes: Vec::new() };
            for (p, ctime) in &desc {
                alive_kinds.push((p.pid, *ctime));
                if let Some(name) = w.kinds.entry((p.pid, *ctime)).or_insert_with(|| classify(p)).clone() {
                    if !tw.extra.contains(&name) && tw.extra.len() < 4 {
                        tw.extra.push(name);
                    }
                }
                if BROWSERS.contains(&p.name.as_str()) {
                    tw.chromes.push((p.pid, *ctime));
                    seen_chrome.push((p.pid, *ctime));
                }
                if !legacy || p.name != "bgdesk.exe" {
                    continue;
                }
                alive_ids.push((p.pid, *ctime));
                let scan = w.keys.entry((p.pid, *ctime)).or_insert_with(|| KeyScan {
                    // Só o `bgdesk.exe mcp` instalado tem a camada de um agente; `bgdesk call` usa a `main`.
                    mcp: match (&bgdesk_exe, procs::command_line(p.pid)) {
                        (Some(exe), Some(cmd)) => procs::is_bgdesk_mcp(&procs::argv(&cmd), exe),
                        _ => false,
                    },
                    keys: Vec::new(),
                    tries: 0,
                    next: now,
                });
                if !scan.mcp {
                    continue;
                }
                tw.mcp_procs += 1;
                if scan.keys.is_empty() && scan.tries < 6 && now >= scan.next {
                    let found = procs::scan_agent_keys(p.pid);
                    // Exatamente uma chave por processo; mais de uma é ambíguo e nada é mostrado.
                    scan.keys = if found.len() == 1 { found } else { Vec::new() };
                    scan.tries += 1;
                    scan.next = now + Duration::from_secs(5);
                }
                if scan.keys.is_empty() && scan.tries < 2 {
                    tw.scanning = true;
                }
                for k in &scan.keys {
                    if !tw.keys.contains(k) {
                        tw.keys.push(k.clone());
                    }
                }
            }
            per_tab.insert(tab.clone(), tw);
        }
        w.keys.retain(|id, _| alive_ids.contains(id));
        w.kinds.retain(|id, _| alive_kinds.contains(id));

        // 2. Navegadores com porta de depuração (o Playwright de cada aba).
        let mut browsers = Vec::new();
        for (tab, tw) in &per_tab {
            for &(pid, ctime) in &tw.chromes {
                let info = w.chrome.entry((pid, ctime)).or_insert_with(|| {
                    let args = procs::argv(&procs::command_line(pid)?);
                    if procs::arg_value(&args, "--type").is_some() || procs::arg_value(&args, "--remote-debugging-port").is_none() {
                        return None;
                    }
                    let udd = PathBuf::from(procs::arg_value(&args, "--user-data-dir")?);
                    // Só pasta local: um caminho de rede faria o app acessar outra máquina.
                    procs::local_absolute(&udd).then_some(ChromeInfo { udd, port: None })
                });
                let Some(info) = info else { continue };
                if info.port.is_none() {
                    info.port = std::fs::read_to_string(info.udd.join("DevToolsActivePort"))
                        .ok()
                        .and_then(|s| s.lines().next().and_then(|l| l.trim().parse::<u16>().ok()))
                        .filter(|p| *p != 0);
                }
                let Some(port) = info.port else { continue };
                let pages = http_get(port, "/json/list").map(|b| pages(&b)).unwrap_or_default();
                let pref = w.preferred.entry(pid).or_insert_with(|| (String::new(), 0));
                let target = if pref.0.is_empty() { choose_page(&pages, None) } else { choose_page(&pages, Some(&mut *pref)) };
                if let Some(t) = &target {
                    if pref.0 != t.id {
                        *pref = (t.id.clone(), 0);
                    }
                }
                browsers.push(Browser { tab: tab.clone(), pid, target });
            }
        }
        w.chrome.retain(|id, _| seen_chrome.contains(id));
        w.preferred.retain(|pid, _| browsers.iter().any(|b| b.pid == *pid));
        w.browsers = browsers;

        // As áreas nomeadas entram depois das camadas do agente (sem repetir uma chave).
        let problems: HashMap<String, String> = per_tab
            .iter()
            .filter(|(_, tw)| tw.mcp_procs > 0 && tw.keys.is_empty() && !tw.scanning)
            .map(|(tab, _)| (tab.clone(), "Não consegui identificar a camada do BgDesk desta sessão.".to_string()))
            .collect();
        for (tab, tw) in per_tab.iter_mut() {
            if !legacy || !tw.session {
                continue;
            }
            for n in w.named.get(tab).map(Vec::as_slice).unwrap_or(&[]) {
                if !tw.keys.contains(&n.key) {
                    tw.keys.push(n.key.clone());
                }
            }
        }

        // O vínculo vem da lista inicial do host já ligado. Não exigir uma chave para recebê-la;
        // a conexão só pede quadros de uma fonte da aba ativa.
        let host = bgdesk::host_up();
        let bg_on = host.is_some();
        if !bg_on {
            w.token = None;
        }
        if w.desktop.as_ref().map(|d| !d.alive.load(Ordering::SeqCst)).unwrap_or(false) {
            w.desktop = None;
            w.desktop_lost.get_or_insert(now);
        }
        let want_desktop = bg_on && per_tab.values().any(|t| t.session);
        if !want_desktop {
            if let Some(d) = w.desktop.take() {
                d.stop.store(true, Ordering::SeqCst);
            }
            w.layers_cache = LayerList::default();
            w.desktop_lost = None;
        } else if w.desktop.is_none() && w.token_retry.map(|t| now >= t).unwrap_or(true) {
            let port = host.unwrap_or_default();
            if w.token.as_ref().map(|(p, _)| *p != port).unwrap_or(true) {
                // Só com o host ligado (host_up): aqui `workplace --print` nunca liga o BgDesk.
                w.token = bgdesk::print_link().ok().and_then(|l| l.token().map(|t| (l.port, t.to_string())));
            }
            match w.token.clone() {
                None => backoff(w, now),
                Some((port, token)) => match desktop_connect(port, &token, shared.clone()) {
                    Ok(conn) => {
                        w.desktop = Some(conn);
                        w.token_retry = None;
                        w.token_backoff = 5;
                        w.desktop_lost = None;
                    }
                    Err(auth) => {
                        // Token recusado (host reiniciado): pede outro. Outro erro: só espera.
                        if auth {
                            w.token = None;
                        }
                        backoff(w, now);
                    }
                },
            }
        }
        if let Some(d) = &w.desktop {
            if let Some(list) = lock(&d.layers).clone() {
                w.layers_cache = list;
            }
        } else if w.desktop_lost.map(|t| now.duration_since(t) > Duration::from_secs(5)).unwrap_or(false) {
            // Sem /ws há mais de 5 s: nada de mostrar um estado velho como se estivesse ao vivo.
            w.layers_cache = LayerList::default();
        }
        // Uma área nomeada sai quando some do BgDesk (com 15 s de folga para ela nascer) ou quando o
        // BgDesk desliga.
        let listed = w.desktop.as_ref().map(|d| lock(&d.layers).is_some()).unwrap_or(false);
        let cache = &w.layers_cache.layers;
        for list in w.named.values_mut() {
            list.retain(|n| {
                bg_on
                    && (!listed
                        || n.seen.elapsed() < Duration::from_secs(15)
                        || cache.iter().any(|l| l["key"].as_str() == Some(n.key.as_str())))
            });
        }

        for (tab, tw) in &mut per_tab {
            let tag = roots.get(tab).filter(|_| tw.session).and_then(|r| r.bgdesk_session.as_deref());
            tw.keys = w.layers_cache.keys_for(tag, &tw.keys);
        }

        // 4. As fontes de cada aba, na ordem: áreas de trabalho, depois navegadores.
        let mut sources_by_tab: HashMap<String, Vec<Source>> = HashMap::new();
        for (tab, tw) in &per_tab {
            let mut sources = Vec::new();
            for key in &tw.keys {
                let Some(l) = w.layers_cache.layers.iter().find(|l| l["key"].as_str() == Some(key)) else { continue };
                let s = |n: &str| l[n].as_str().filter(|v| !v.is_empty()).map(str::to_string);
                sources.push(Source {
                    id: desktop_source(key, l["studioSession"].as_str()),
                    kind: "desktop",
                    state: s("state"),
                    doing: s("doing"),
                    last: s("last"),
                    last_ago_s: l["lastAgoMs"].as_u64().map(|ms| ms / 5000 * 5),
                    help: s("help"),
                    area: (!key.starts_with("agent-")).then(|| key.clone()),
                    url: None,
                    page_title: None,
                });
            }
            for b in w.browsers.iter().filter(|b| &b.tab == tab) {
                let (url, title) = match &b.target {
                    Some(t) => (Some(safe_url(&t.url)), (!t.title.is_empty() && t.title != t.url).then(|| t.title.clone())),
                    None => (None, None),
                };
                sources.push(Source {
                    id: format!("browser:{}", b.pid),
                    kind: "browser",
                    state: None,
                    doing: None,
                    last: None,
                    last_ago_s: None,
                    help: None,
                    area: None,
                    url,
                    page_title: title,
                });
            }
            sources_by_tab.insert(tab.clone(), sources);
        }
        lock(&shared.cache).retain(|id, _| sources_by_tab.values().flatten().any(|s| &s.id == id));

        // 5. Quadros: só da aba ativa, com a janela à vista.
        let active_sources: &[Source] = active.as_ref().and_then(|a| sources_by_tab.get(a)).map(Vec::as_slice).unwrap_or(&[]);
        let watch = lock(&shared.watch)
            .clone()
            .filter(|wt| visible && active_sources.iter().any(|s| s.id == wt.source));
        if let Some(d) = w.desktop.as_mut() {
            let spec = match &watch {
                Some(wt) if wt.source.starts_with("desktop:") => {
                    let key = desktop_key(&wt.source).unwrap_or_default();
                    json!({ "type": "watch", "layers": { key: { "mode": "focus", "width": wt.width.clamp(320, 1440), "quality": 70 } } })
                }
                _ => json!({ "type": "watch", "layers": {} }),
            }
            .to_string();
            if spec != d.sent_watch {
                let _ = d.tx.send(spec.clone());
                d.sent_watch = spec;
            }
        }
        let want_stream = watch.as_ref().filter(|wt| wt.source.starts_with("browser:")).and_then(|wt| {
            let pid: u32 = wt.source["browser:".len()..].parse().ok()?;
            let b = w.browsers.iter().find(|b| b.pid == pid)?;
            Some((wt.clone(), b.target.clone()?))
        });
        let keep = match (&w.stream, &want_stream) {
            (Some(s), Some((wt, t))) => {
                s.alive.load(Ordering::SeqCst) && s.source == wt.source && s.target == t.id && same_size(s.size, (wt.width, wt.height))
            }
            _ => false,
        };
        if !keep {
            if let Some(s) = w.stream.take() {
                s.stop.store(true, Ordering::SeqCst);
            }
            if let Some((wt, t)) = want_stream {
                w.stream = Some(stream_start(&wt, &t, shared.clone()));
            }
        }

        // 6. Visualizador original: fecha ao devolver, ao dispensar o pedido, se a camada deixou de
        //    ser da aba ativa, se a aba mudou ou se o BgDesk desligou.
        let mut close = false;
        let mut saw_user = false;
        let mut layer_present = false;
        if let Some(c) = &control {
            let tw = per_tab.get(&c.tab);
            let session = tw.map(|t| t.session).unwrap_or(false) && active.as_deref() == Some(c.tab.as_str());
            if let ControlMode::Layer { key, .. } = &c.mode {
                let layer = w.layers_cache.layers.iter().find(|l| l["key"].as_str() == Some(key));
                layer_present = layer.is_some();
                let opening = c.opened.elapsed() < Duration::from_secs(3);
                if !session || !bg_on || !tw.map(|t| t.keys.contains(key)).unwrap_or(false) {
                    close = true;
                } else if let Some(l) = layer {
                    let st = l["state"].as_str().unwrap_or("");
                    let help = l["help"].as_str().map(|h| !h.is_empty()).unwrap_or(false);
                    if st == "user" {
                        saw_user = true;
                    } else if c.saw_user || (c.reason == "help" && !help && !opening) {
                        close = true;
                    }
                } else if w.desktop.is_some() && !w.layers_cache.layers.is_empty() && !opening {
                    close = true;
                }
            } else if !bg_on || active.as_deref() != Some(c.tab.as_str()) {
                close = true;
            }
        }
        drop(guard);

        let mut p = lock(&self.public);
        let mut close_viewer = false;
        if let (Some(cur), Some(c)) = (p.control.as_mut(), &control) {
            if cur.id == c.id {
                cur.saw_user |= saw_user;
                if close {
                    p.control = None;
                    close_viewer = true;
                }
            }
        }
        if p.opening {
            // Abrindo: nada expira nem fecha.
        } else if viewer_open && p.control.is_none() {
            // Visualizador sem controle (corrida rara, ou troca de aba): fecha, não fica escondido gastando memória.
            close_viewer = true;
        } else if !viewer_open && p.control.as_ref().map(|c| c.opened.elapsed() > Duration::from_secs(3)).unwrap_or(false) {
            // Fechado por fora (filtro de navegação, por exemplo).
            p.control = None;
        }
        p.layer_present = layer_present;
        let bgdesk = if bg_on { "on" } else { "off" };
        let control_info = p.control.as_ref().map(|c| {
            (
                c.tab.clone(),
                ControlInfo {
                    source: match &c.mode {
                        ControlMode::Layer { source, .. } => Some(source.clone()),
                        ControlMode::Full => None,
                    },
                    reason: c.reason.clone(),
                },
            )
        });
        let mut changed = Vec::new();
        for (tab, tr) in &roots {
            // A aba pode ter sido fechada ou reaberta enquanto a volta rodava.
            let Some(cur) = p.roots.get(tab) else { continue };
            if cur.generation != tr.generation {
                continue;
            }
            let tw = per_tab.get(tab);
            let snap = Snapshot {
                tab: tab.clone(),
                generation: tr.generation,
                session: tw.map(|t| t.session).unwrap_or(false),
                sources: sources_by_tab.remove(tab).unwrap_or_default(),
                bgdesk,
                control: control_info.as_ref().filter(|(t, _)| t == tab).map(|(_, c)| c.clone()),
                problem: problems.get(tab).cloned(),
                browser_note: tr.browser_note.clone(),
                extra: tw.map(|t| t.extra.clone()).unwrap_or_default(),
            };
            if p.last.get(tab) != Some(&snap) {
                p.last.insert(tab.clone(), snap.clone());
                changed.push(snap);
            }
        }
        (changed, close_viewer)
    }
}

fn backoff(w: &mut Work, now: Instant) {
    w.token_retry = Some(now + Duration::from_secs(w.token_backoff));
    w.token_backoff = (w.token_backoff * 2).min(60);
}

fn same_size(a: (u32, u32), b: (u32, u32)) -> bool {
    let close = |x: u32, y: u32| (x as f64 - y as f64).abs() <= (x.max(y) as f64) * 0.15;
    close(a.0, b.0) && close(a.1, b.1)
}

/// Endereço para mostrar: sem query nem âncora. `data:` vira só o esquema.
fn safe_url(raw: &str) -> String {
    match url::Url::parse(raw) {
        Ok(u) if u.scheme() == "data" => "data:".into(),
        Ok(mut u) => {
            u.set_query(None);
            u.set_fragment(None);
            let _ = u.set_username("");
            let _ = u.set_password(None);
            u.to_string()
        }
        Err(_) => String::new(),
    }
}

// ---------------------------------------------------------------- HTTP mínimo (DevTools)

fn http_get(port: u16, path: &str) -> Option<String> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let deadline = Instant::now() + Duration::from_millis(800);
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_millis(300)).ok()?;
    s.set_read_timeout(Some(Duration::from_millis(300))).ok()?;
    s.set_write_timeout(Some(Duration::from_millis(300))).ok()?;
    write!(s, "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n").ok()?;
    // Prazo total e tamanho máximo: um processo lento na porta não segura a thread do painel.
    let mut raw = Vec::new();
    let mut buf = [0u8; 16 * 1024];
    while Instant::now() < deadline && raw.len() < (1 << 20) {
        match s.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => raw.extend_from_slice(&buf[..n]),
            Err(_) => break,
        }
    }
    let text = String::from_utf8_lossy(&raw);
    let (head, body) = text.split_once("\r\n\r\n")?;
    head.starts_with("HTTP/1.1 200").then(|| body.to_string())
}

/// As páginas do navegador, na ordem do DevTools (a mais recente antes).
fn pages(body: &str) -> Vec<Target> {
    let list: Vec<Value> = serde_json::from_str(body).unwrap_or_default();
    list.iter()
        .filter(|t| t["type"].as_str() == Some("page"))
        .filter(|t| {
            let u = t["url"].as_str().unwrap_or("");
            !u.starts_with("devtools://") && !u.starts_with("chrome-extension://")
        })
        .filter_map(|t| {
            let ws = t["webSocketDebuggerUrl"].as_str()?;
            // Só 127.0.0.1 (a lista vem de um processo local, mas não custa conferir).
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
        .collect()
}

/// A página do agente: fica na mesma enquanto ela existir, a menos que outra apareça primeiro
/// por duas voltas seguidas (o agente trocou de aba). Evita trocar a cada segundo.
fn choose_page(pages: &[Target], preferred: Option<&mut (String, u8)>) -> Option<Target> {
    let first = pages.first()?;
    match preferred {
        Some((id, streak)) => match pages.iter().find(|p| &p.id == id) {
            Some(cur) if cur.id == first.id => {
                *streak = 0;
                Some(cur.clone())
            }
            Some(cur) => {
                *streak += 1;
                if *streak >= 2 {
                    Some(first.clone())
                } else {
                    Some(cur.clone())
                }
            }
            None => Some(first.clone()),
        },
        None => Some(first.clone()),
    }
}

// ---------------------------------------------------------------- WebSocket

/// Erro `true` quando o servidor recusou a autorização (401/403).
fn ws_open(url: &str, headers: &[(&'static str, String)]) -> Result<WebSocket<TcpStream>, bool> {
    let mut req = url.into_client_request().map_err(|_| false)?;
    for (k, v) in headers {
        req.headers_mut().insert(*k, HeaderValue::from_str(v).map_err(|_| false)?);
    }
    let authority = req.uri().authority().ok_or(false)?.as_str().to_string();
    let addr: SocketAddr = authority.parse().map_err(|_| false)?;
    if addr.ip() != std::net::IpAddr::from([127, 0, 0, 1]) {
        return Err(false);
    }
    let stream = TcpStream::connect_timeout(&addr, Duration::from_millis(800)).map_err(|_| false)?;
    stream.set_read_timeout(Some(Duration::from_secs(3))).map_err(|_| false)?;
    stream.set_write_timeout(Some(Duration::from_secs(2))).map_err(|_| false)?;
    stream.set_nodelay(true).map_err(|_| false)?;
    let (ws, _) = tungstenite::client(req, stream).map_err(|e| match e {
        tungstenite::HandshakeError::Failure(tungstenite::Error::Http(r)) => matches!(r.status().as_u16(), 401 | 403),
        _ => false,
    })?;
    ws.get_ref().set_read_timeout(Some(Duration::from_millis(200))).map_err(|_| false)?;
    Ok(ws)
}

fn timed_out(e: &tungstenite::Error) -> bool {
    matches!(e, tungstenite::Error::Io(io) if matches!(io.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut))
}

fn desktop_connect(port: u16, token: &str, shared: Arc<Shared>) -> Result<DesktopConn, bool> {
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
                                *lock(&layers2) = Some(LayerList::from_wire(&v));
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
                        let source = desktop_source(layer, h["studioSession"].as_str());
                        shared.frame(&source, h["width"].as_u64().unwrap_or(0), h["height"].as_u64().unwrap_or(0), b[4 + n..].to_vec());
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
        .map_err(|_| false)?;
    Ok(DesktopConn { tx, stop, alive, layers, sent_watch: String::new() })
}

fn stream_start(w: &Watch, t: &Target, shared: Arc<Shared>) -> Stream {
    let stop = Arc::new(AtomicBool::new(false));
    let alive = Arc::new(AtomicBool::new(true));
    let (stop2, alive2) = (stop.clone(), alive.clone());
    let (source, ws_url, size) = (w.source.clone(), t.ws.clone(), (w.width, w.height));
    let source2 = source.clone();
    let _ = std::thread::Builder::new().name("painel-navegador".into()).spawn(move || {
        if let Ok(mut ws) = ws_open(&ws_url, &[]) {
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
                            // Quadros intermediários são descartados em Shared::deliver (um por vez).
                            if let Some(Ok(jpeg)) = p["data"].as_str().map(|d| base64::engine::general_purpose::STANDARD.decode(d)) {
                                let m = &p["metadata"];
                                let dw = m["deviceWidth"].as_f64().unwrap_or(0.0) as u64;
                                let dh = m["deviceHeight"].as_f64().unwrap_or(0.0) as u64;
                                shared.frame(&source2, dw, dh, jpeg);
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
    fn explicit_layers_are_per_live_session_and_never_guessed() {
        let a = bgdesk::new_session_tag().unwrap();
        let b = bgdesk::new_session_tag().unwrap();
        assert_ne!(a, b);
        assert_ne!(desktop_source("coleta", Some(&a)), desktop_source("coleta", Some(&b)));
        assert_eq!(desktop_key(&desktop_source("coleta", Some(&a))), Some("coleta"));
        assert_eq!(desktop_source("coleta", None), "desktop:coleta");
        let old = vec!["legacy".to_string()];
        let mut msg = json!({"type":"layers", "agent":true, "sessionTags":1, "layers":[
            {"key":"coleta", "studioSession":a}, {"key":"agent-11111111", "studioSession":a},
            {"key":"agent-22222222", "studioSession":b}, {"key":"agent-33333333", "studioSession":a},
            {"key":"main", "studioSession":a}, {"key":"legacy"}, {"key":"ambiguous", "studioSession":null}
        ]});
        let list = LayerList::from_wire(&msg);
        assert_eq!(list.keys_for(Some(&a), &old), ["agent-11111111", "agent-33333333", "coleta"]);
        assert_eq!(list.keys_for(Some(&b), &old), ["agent-22222222"]);
        assert!(list.keys_for(None, &old).is_empty());
        assert!(list.keys_for(Some(&bgdesk::new_session_tag().unwrap()), &old).is_empty());
        msg["sessionTags"] = json!(2);
        assert!(LayerList::from_wire(&msg).keys_for(Some(&a), &old).is_empty());
        let legacy = json!({"type":"layers", "agent":true, "layers":[{"key":"legacy"}]});
        assert_eq!(LayerList::from_wire(&legacy).keys_for(Some(&a), &old), old);
    }

    fn t(id: &str) -> Target {
        Target { id: id.into(), ws: String::new(), url: String::new(), title: String::new() }
    }

    #[test]
    fn lists_pages() {
        let body = r#"[
            {"type":"browser_ui","id":"u","url":"chrome://omnibox-popup.top-chrome/","webSocketDebuggerUrl":"ws://127.0.0.1:9/devtools/page/u"},
            {"type":"page","id":"p1","url":"https://example.com/","title":"Example","webSocketDebuggerUrl":"ws://127.0.0.1:9/devtools/page/p1"},
            {"type":"page","id":"p2","url":"about:blank","title":"","webSocketDebuggerUrl":"ws://127.0.0.1:9/devtools/page/p2"},
            {"type":"page","id":"x","url":"a","webSocketDebuggerUrl":"ws://10.0.0.1:9/x"}
        ]"#;
        let p = pages(body);
        assert_eq!(p.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), vec!["p1", "p2"]);
    }

    #[test]
    fn page_choice_is_sticky() {
        let mut pref = ("p2".to_string(), 0u8);
        let list = vec![t("p1"), t("p2")];
        assert_eq!(choose_page(&list, Some(&mut pref)).unwrap().id, "p2");
        assert_eq!(choose_page(&list, Some(&mut pref)).unwrap().id, "p1");
        assert_eq!(choose_page(&[t("p1")], Some(&mut ("gone".into(), 0))).unwrap().id, "p1");
    }

    #[test]
    fn urls_lose_query() {
        assert_eq!(safe_url("https://u:p@site.com/a?code=1#x"), "https://site.com/a");
        assert_eq!(safe_url("data:text/html,<b>oi"), "data:");
    }

    #[test]
    fn size_tolerance() {
        assert!(same_size((800, 600), (820, 610)));
        assert!(!same_size((800, 600), (1200, 600)));
    }

    #[test]
    fn anchor_lock() {
        let f = Fontes::new();
        f.begin_control(ControlMode::Layer { key: "agent-1234abcd".into(), source: "desktop:agent-1234abcd".into() }, "control".into());
        f.end_opening(1, true);
        lock(&f.public).layer_present = true;
        let ok = "http://127.0.0.1:47631/#/layer/agent-1234abcd";
        assert_eq!(f.lock_redirect("http://127.0.0.1:47631/?t=abc#/layer/agent-1234abcd", 47631), None);
        assert_eq!(f.lock_redirect(ok, 47631), None);
        // Depois da primeira carga, nenhuma query passa, e nem outra camada nem a grade.
        let back = f.lock_redirect("http://127.0.0.1:47631/?t=abc#/layer/agent-1234abcd", 47631);
        assert_eq!(back.as_deref(), Some(ok));
        lock(&f.public).control.as_mut().unwrap().last_redirect = None;
        assert_eq!(f.lock_redirect("http://127.0.0.1:47631/#/layer/agent-ffffffff", 47631).as_deref(), Some(ok));
        lock(&f.public).control.as_mut().unwrap().last_redirect = None;
        assert_eq!(f.lock_redirect("http://127.0.0.1:47631/x#/layer/agent-1234abcd", 47631).as_deref(), Some(ok));
    }
}
