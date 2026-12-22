// Só o cadastro usa o gravador legado; seus leitores/seletores continuam cobertos pelos testes de compatibilidade.
#[cfg_attr(not(test), allow(dead_code))]
mod addons;
mod bgdesk;
mod catalog;
mod celular;
mod config;
mod copias;
mod fontes;
mod panel_native;
mod procs;
mod project_shell;
mod pty;
mod recentes;
mod trail;

use config::{ConfigStore, TabCfg};
use fontes::{ControlMode, Fontes, Snapshot, Watch};
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::window::WindowBuilder;
use tauri::{
    AppHandle, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, Rect, RunEvent, State,
    Url, Webview, WebviewUrl, WindowEvent,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

const UI: &str = "ui";
/// Visualizador original do BgDesk: só existe enquanto o Jean assume o controle ou responde a um pedido.
const PANEL: &str = "bgdesk";
const BG: tauri::window::Color = tauri::window::Color(0x11, 0x11, 0x1b, 0xff);
/// Perfil de teste: preferências e WebView2 numa pasta à parte (nunca os do app instalado).
const PROFILE_ENV: &str = "ESTUDIO_DESKTOP_PERFIL";

// ---------------------------------------------------------------- estado

#[derive(Default)]
struct Panel {
    want_visible: bool,
    /// Retângulo do espaço do visualizador (abaixo da barra de controle), em pixels lógicos.
    bounds: Option<(f64, f64, f64, f64)>,
}

struct AppState {
    config: Mutex<ConfigStore>,
    addons: Mutex<addons::Library>,
    /// Uma sessão do estúdio por aba (id da aba criado na interface).
    ptys: Mutex<HashMap<String, pty::PtySession>>,
    /// Terminal manual do projeto, fora da árvore do Pi e do painel visual.
    shells: Mutex<HashMap<String, pty::PtySession>>,
    panel: Mutex<Panel>,
    /// Porta do visualizador; usada também pelo filtro de navegação da webview do visualizador.
    port: Arc<AtomicU16>,
    refocus_on_load: Arc<AtomicBool>,
    fontes: Arc<Fontes>,
    playwright_config: Option<PathBuf>,
    /// Pasta do WebView2 quando há perfil de teste (as duas webviews precisam da mesma).
    webview_dir: Option<PathBuf>,
    picking: AtomicBool,
    /// Um pedido de fechar a janela está sendo tratado (pela interface ou pelo diálogo de reserva).
    closing: AtomicBool,
    /// A interface recebeu o pedido de fechar (senão o Rust pergunta sozinho).
    close_ack: AtomicBool,
    opening_viewer: AtomicBool,
    /// Hub do celular (docs/CELULAR.md); None se nenhuma porta local estiver livre.
    celular: Option<Arc<celular::Hub>>,
    /// Cópias das conversas (docs/COPIAS.md).
    copias: Arc<copias::Copias>,
}

/// Segunda barreira (a primeira é o ACL do app): só a interface local chama os comandos.
fn ensure_ui(webview: &Webview) -> Result<(), String> {
    if webview.label() == UI {
        Ok(())
    } else {
        Err("negado".into())
    }
}

/// Põe o teclado no terminal, mas só se a janela já estiver em primeiro plano:
/// nunca puxa o foco de outro programa (por exemplo, quando o painel abre sozinho).
fn focus_ui(app: &AppHandle) {
    let focused = app.get_window("main").and_then(|w| w.is_focused().ok()).unwrap_or(false);
    if focused {
        if let Some(ui) = app.get_webview(UI) {
            let _ = ui.set_focus();
        }
    }
}

/// Traz a janela de volta e põe o teclado no terminal (depois de diálogos externos).
fn focus_window(app: &AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.set_focus();
    }
    if let Some(ui) = app.get_webview(UI) {
        let _ = ui.set_focus();
    }
}

fn any_session_running(app: &AppHandle) -> bool {
    let state = app.state::<AppState>();
    let pi_running = state.ptys.lock().unwrap().values().any(|s| s.alive.load(Ordering::SeqCst));
    pi_running || state.shells.lock().unwrap().values().any(|s| s.alive.load(Ordering::SeqCst))
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Encerra a sessão de uma aba e a árvore dela, como o OhMyGame (`process-lifecycle.js`):
/// primeiro o pedido educado (fechar o pseudoconsole manda CTRL_CLOSE aos clientes e o cmd.exe é
/// encerrado), depois de até 3 s o que sobrou é encerrado à força. Os processos são conferidos
/// pelo PID e pela hora de criação (como `process-recovery.js`), e o host do BgDesk nunca entra
/// na lista (procs::descendants), porque ele leva as camadas de todas as sessões.
fn end_session(session: pty::PtySession) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let tree: Vec<(u32, u64)> = session
            .pid
            .and_then(|pid| procs::creation_time(pid).map(|c| (pid, c)))
            .map(|(pid, c)| {
                let mut v = vec![(pid, c)];
                v.extend(procs::descendants(&procs::snapshot(), pid, c).into_iter().map(|(p, ct)| (p.pid, ct)));
                v
            })
            .unwrap_or_default();
        drop(session);
        let deadline = Instant::now() + Duration::from_secs(3);
        loop {
            let left: Vec<(u32, u64)> = tree.iter().copied().filter(|(p, c)| procs::creation_time(*p) == Some(*c)).collect();
            if left.is_empty() {
                return;
            }
            if Instant::now() >= deadline {
                for (p, c) in left {
                    procs::terminate(p, c);
                }
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    })
}

/// Encerra todas as sessões em paralelo e espera (no máximo ~3 s): o app não sai deixando órfãos.
fn end_all_sessions(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else { return };
    state.closing.store(true, Ordering::SeqCst);
    let mut sessions: Vec<pty::PtySession> = state.ptys.lock().unwrap().drain().map(|(_, s)| s).collect();
    sessions.extend(state.shells.lock().unwrap().drain().map(|(_, s)| s));
    let handles: Vec<_> = sessions.into_iter().map(end_session).collect();
    for h in handles {
        let _ = h.join();
    }
}

fn profile_dir() -> Option<PathBuf> {
    std::env::var_os(PROFILE_ENV).map(PathBuf::from).filter(|p| p.is_absolute())
}

/// Config do Playwright MCP que só acrescenta a porta de depuração (lida por PLAYWRIGHT_MCP_CONFIG).
fn write_playwright_config(dir: &std::path::Path) -> Option<PathBuf> {
    let path = dir.join("playwright-mcp.json");
    let body = serde_json::json!({ "browser": { "launchOptions": { "args": ["--remote-debugging-port=0"] } } }).to_string();
    if std::fs::read_to_string(&path).ok().as_deref() != Some(body.as_str()) {
        std::fs::create_dir_all(dir).ok()?;
        std::fs::write(&path, body).ok()?;
    }
    Some(path)
}

/// O Playwright do estúdio usa `--isolated` (perfil temporário, em memória)? Só então a porta de
/// depuração é aberta: num perfil persistente ela exporia os logins guardados nele.
fn playwright_isolated() -> bool {
    let Some(home) = std::env::var_os("USERPROFILE").map(PathBuf::from).filter(|p| p.is_absolute()) else { return false };
    let path = home.join(".pi-estudio").join("agent").join("mcp.json");
    let Some(v) = std::fs::read_to_string(path).ok().and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok()) else {
        return false;
    };
    v["mcpServers"]["playwright"]["args"]
        .as_array()
        .map(|a| a.iter().any(|x| x.as_str() == Some("--isolated")))
        .unwrap_or(false)
}

/// A config do Playwright para a sessão, ou o motivo (dito no painel) de o navegador não aparecer.
fn playwright_for_session(config: Option<&std::path::Path>) -> (Option<PathBuf>, Option<String>) {
    if std::env::var_os("PLAYWRIGHT_MCP_CONFIG").is_some() {
        return (None, Some("O navegador do Playwright não aparece aqui: PLAYWRIGHT_MCP_CONFIG já está definida no seu ambiente.".into()));
    }
    if !playwright_isolated() {
        return (
            None,
            Some("O navegador do Playwright não aparece aqui: ele não roda com --isolated no mcp.json do estúdio.".into()),
        );
    }
    match config {
        Some(c) => (Some(c.to_path_buf()), None),
        None => (None, Some("O navegador do Playwright não aparece aqui: não consegui gravar a configuração dele.".into())),
    }
}

// ---------------------------------------------------------------- visualizador original (controle)

fn viewer_url_allowed(u: &Url, port: u16) -> bool {
    u.scheme() == "http" && u.host_str() == Some("127.0.0.1") && u.port() == Some(port)
}

fn apply_panel(app: &AppHandle, panel: &Panel) {
    let Some(wv) = app.get_webview(PANEL) else { return };
    match panel.bounds {
        Some((x, y, w, h)) if panel.want_visible && w >= 1.0 && h >= 1.0 => {
            let _ = wv.set_bounds(Rect {
                position: LogicalPosition::new(x, y).into(),
                size: LogicalSize::new(w, h).into(),
            });
            let _ = wv.show();
        }
        _ => {
            let _ = wv.hide();
        }
    }
}

/// Fecha o visualizador: libera o processo de renderização. Ao sair, a página devolve o controle.
fn close_viewer(app: &AppHandle) {
    if let Some(wv) = app.get_webview(PANEL) {
        let _ = wv.close();
    }
    focus_ui(app);
}

/// Abre o visualizador original, travado na camada (`fragment`) ou com todas as camadas.
/// O link com token só passa por aqui e vai direto para a webview.
fn open_viewer(app: &AppHandle, link: bgdesk::ViewerLink, fragment: Option<String>) -> Result<(), String> {
    let state = app.state::<AppState>();
    state.port.store(link.port, Ordering::SeqCst);
    let mut url: Url = link.url.parse().map_err(|_| "Link do BgDesk inválido.".to_string())?;
    drop(link);
    // O redirecionamento de /?t= para / mantém a âncora: a página já abre na camada.
    url.set_fragment(fragment.as_deref());
    state.refocus_on_load.store(true, Ordering::SeqCst);

    if let Some(wv) = app.get_webview(PANEL) {
        wv.navigate(url).map_err(|_| "Não consegui abrir o visualizador.".to_string())?;
        apply_panel(app, &state.panel.lock().unwrap());
        return Ok(());
    }

    let window = app.get_window("main").ok_or("Janela principal ausente.")?;
    let nav_port = state.port.clone();
    let load_port = state.port.clone();
    let refocus = state.refocus_on_load.clone();
    let app_for_load = app.clone();
    let mut builder = WebviewBuilder::new(PANEL, WebviewUrl::External(url))
        // InPrivate: cookie da sessão e histórico (com o link) não vão para o disco.
        .incognito(true)
        .focused(false)
        .devtools(false)
        .browser_accelerator_keys(false)
        .background_color(BG)
        .on_navigation(move |u| viewer_url_allowed(u, nav_port.load(Ordering::SeqCst)))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, _: DownloadEvent<'_>| false)
        .on_page_load(move |wv, payload| {
            // Defesa extra: se a página saiu do visualizador, ele é fechado.
            if !viewer_url_allowed(payload.url(), load_port.load(Ordering::SeqCst)) {
                let _ = wv.close();
                return;
            }
            if payload.event() == PageLoadEvent::Finished && refocus.swap(false, Ordering::SeqCst) {
                // Abrir o visualizador (até sozinho, num pedido de ajuda) não tira o teclado do terminal.
                focus_ui(&app_for_load);
            }
        });
    if let Some(dir) = &state.webview_dir {
        builder = builder.data_directory(dir.clone());
    }
    // Nasce escondido e fora de vista; apply_panel posiciona e mostra.
    let wv = window
        .add_child(builder, LogicalPosition::new(0.0, 0.0), LogicalSize::new(1.0, 1.0))
        .map_err(|_| "Não consegui abrir o visualizador do BgDesk.".to_string())?;
    let _ = wv.hide();
    let app_toggle = app.clone();
    panel_native::install_toggle_shortcut(&wv, move || {
        // Ctrl+Shift+B com o foco no visualizador: a interface alterna e devolve o teclado ao terminal.
        let _ = app_toggle.emit_to(EventTarget::webview(UI), "toggle-panel", ());
    });
    // Trava na camada desta sessão: "voltar" ou Esc levariam à grade com as camadas de todos.
    let fontes = state.fontes.clone();
    let lock_port = state.port.clone();
    panel_native::on_source_changed(&wv, move |current| fontes.lock_redirect(&current, lock_port.load(Ordering::SeqCst)));
    apply_panel(app, &state.panel.lock().unwrap());
    Ok(())
}

/// A janela está à vista (nem minimizada nem escondida)? Pergunta ao Windows: o `is_visible()` do
/// Tauri lê uma marca interna, que não muda se a janela for escondida por fora (medido).
fn window_shown(app: &AppHandle) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{IsIconic, IsWindowVisible};
    let Some(h) = app.get_window("main").and_then(|w| w.hwnd().ok()) else { return true };
    let h = HWND(h.0 as _);
    unsafe { IsWindowVisible(h).as_bool() && !IsIconic(h).as_bool() }
}

/// Ciclo do painel: a cada segundo (ou quando algo muda) olha a sessão e avisa a interface.
fn tracker(app: AppHandle) {
    let state = app.state::<AppState>();
    let fontes = state.fontes.clone();
    let Some(wake) = fontes.take_wake_rx() else { return };
    fontes.start_pacer();
    fontes.start_areas();
    let mut visible = true;
    let mut last_tick: Option<Instant> = None;
    loop {
        let woke = wake.recv_timeout(Duration::from_millis(1000)).is_ok();
        while wake.try_recv().is_ok() {}
        // Janela minimizada ou escondida: nenhum quadro sai e a volta completa é a cada 60 s, como o
        // renderer do OhMyGame. A visibilidade é conferida a cada segundo (uma chamada ao Windows):
        // esconder a janela não muda o visibilityState da página, então ninguém mais acordaria o ciclo.
        let shown = window_shown(&app);
        let came_back = shown && !visible;
        visible = shown;
        fontes.set_visible(visible);
        if !visible && !woke && !came_back && last_tick.map(|t| t.elapsed() < Duration::from_secs(60)).unwrap_or(false) {
            continue;
        }
        last_tick = Some(Instant::now());
        let viewer_open = app.get_webview(PANEL).is_some();
        let (snaps, close) = fontes.tick(viewer_open);
        if close {
            close_viewer(&app);
        }
        for snap in snaps {
            let _ = app.emit_to(EventTarget::webview(UI), "panel-sources", snap);
        }
    }
}

// ---------------------------------------------------------------- comandos da interface

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TabInit {
    folder: String,
    session_id: Option<String>,
    folder_ok: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InitInfo {
    panel_width: f64,
    panel_visible: bool,
    tabs: Vec<TabInit>,
    active_tab: usize,
    /// Versão do Pi do perfil, mostrada no cabeçalho do chat (docs/CHAT.md).
    pi_version: Option<String>,
    /// Versão deste aplicativo, a mesma do instalador.
    app_version: String,
}

/// `version` do package.json do Pi no runtime do perfil (o mesmo que o estudio.cmd executa).
fn pi_version() -> Option<String> {
    let home = std::env::var_os("USERPROFILE").map(PathBuf::from)?;
    let file = home.join(".pi-estudio").join("runtime").join("node_modules").join("@earendil-works").join("pi-coding-agent").join("package.json");
    let text = std::fs::read_to_string(file).ok()?;
    let v = serde_json::from_str::<serde_json::Value>(&text).ok()?.get("version")?.as_str()?.to_string();
    (v.len() <= 32 && v.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')).then_some(v)
}

#[tauri::command]
fn init(webview: Webview, app: AppHandle, state: State<AppState>) -> Result<InitInfo, String> {
    ensure_ui(&webview)?;
    let cfg = state.config.lock().unwrap().data.clone();
    Ok(InitInfo {
        panel_width: cfg.panel_width,
        panel_visible: cfg.panel_visible,
        tabs: cfg
            .tabs
            .iter()
            .map(|t| TabInit {
                folder: t.folder.clone(),
                session_id: t.session_id.clone().filter(|s| pty::valid_session_id(s)),
                folder_ok: std::path::Path::new(&t.folder).is_dir(),
            })
            .collect(),
        active_tab: cfg.active_tab,
        pi_version: pi_version(),
        app_version: app.package_info().version.to_string(),
    })
}

/// As abas abertas (ordem, conversa de cada uma e a ativa): voltam ao reabrir o app.
#[tauri::command]
fn tabs_save(webview: Webview, state: State<AppState>, tabs: Vec<TabCfg>, active: usize) -> Result<(), String> {
    ensure_ui(&webview)?;
    let tabs: Vec<TabCfg> = tabs
        .into_iter()
        .filter(|t| !t.folder.is_empty())
        .map(|t| TabCfg { session_id: t.session_id.filter(|s| pty::valid_session_id(s)), ..t })
        .collect();
    let mut cfg = state.config.lock().unwrap();
    if cfg.data.tabs != tabs || cfg.data.active_tab != active {
        cfg.data.active_tab = if active < tabs.len() { active } else { 0 };
        cfg.data.tabs = tabs;
        cfg.save();
    }
    Ok(())
}

/// Projetos recentes com o título da última conversa (64 KB do começo e do fim de cada arquivo).
#[tauri::command(async)]
fn recent_list(webview: Webview, state: State<'_, AppState>) -> Result<Vec<recentes::RecentInfo>, String> {
    ensure_ui(&webview)?;
    let folders: Vec<String> = state.config.lock().unwrap().data.recent.iter().map(|r| r.folder.clone()).collect();
    Ok(folders.iter().map(|f| recentes::info(f)).collect())
}

/// Conversas do projeto para o seletor de conversas (64 KB do começo e do fim de cada arquivo).
#[tauri::command(async)]
fn chat_list(webview: Webview, state: State<'_, AppState>, folder: String) -> Result<Vec<recentes::ChatInfo>, String> {
    ensure_ui(&webview)?;
    // As conversas das cópias ficam gravadas junto de cada cópia; o seletor mostra todas do projeto.
    let mut list = recentes::chats(&folder, 40);
    for c in state.copias.do_projeto(&folder) {
        list.extend(recentes::chats(&c.pasta, 40).into_iter().map(|i| recentes::ChatInfo {
            folder: Some(c.pasta.clone()),
            branch: Some(c.ramo.clone()),
            ..i
        }));
    }
    list.sort_by_key(|c| std::cmp::Reverse(c.last_ms));
    list.truncate(40);
    Ok(list)
}

// ---- cópias das conversas (docs/COPIAS.md)

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|_| "Não consegui concluir a operação da cópia.".to_string())?
}

#[tauri::command]
async fn copia_precisa(webview: Webview, app: AppHandle, folder: String, live: bool, own: Vec<String>) -> Result<bool, String> {
    ensure_ui(&webview)?;
    let c = app.state::<AppState>().copias.clone();
    blocking(move || Ok(c.precisa(&folder, live, &own))).await
}

#[tauri::command]
async fn copia_criar(webview: Webview, app: AppHandle, folder: String) -> Result<copias::Pronta, String> {
    ensure_ui(&webview)?;
    let c = app.state::<AppState>().copias.clone();
    blocking(move || c.criar(&folder)).await
}

/// Antes de abrir uma conversa numa cópia: `cwd` conhecido (do seletor) ou procurado pelo id da conversa.
#[tauri::command]
async fn copia_preparar(webview: Webview, app: AppHandle, folder: String, cwd: Option<String>, session: Option<String>) -> Result<Option<copias::Pronta>, String> {
    ensure_ui(&webview)?;
    let c = app.state::<AppState>().copias.clone();
    blocking(move || {
        let pasta = match cwd {
            Some(p) => Some(p),
            None => session.filter(|s| pty::valid_session_id(s)).and_then(|s| c.da_conversa(&folder, &s)).map(|x| x.pasta),
        };
        pasta.map(|p| c.preparar(&p)).transpose()
    })
    .await
}

#[tauri::command]
async fn copia_script(webview: Webview, app: AppHandle, cwd: String) -> Result<Option<String>, String> {
    ensure_ui(&webview)?;
    let c = app.state::<AppState>().copias.clone();
    blocking(move || c.repetir_script(&cwd)).await
}

#[tauri::command]
async fn copia_estado(webview: Webview, app: AppHandle, cwd: String) -> Result<copias::Estado, String> {
    ensure_ui(&webview)?;
    let c = app.state::<AppState>().copias.clone();
    blocking(move || c.estado(&cwd)).await
}

#[tauri::command]
async fn copia_info(webview: Webview, app: AppHandle, folder: String) -> Result<copias::Info, String> {
    ensure_ui(&webview)?;
    let c = app.state::<AppState>().copias.clone();
    blocking(move || Ok(c.info(&folder))).await
}

#[tauri::command]
async fn copia_ajustes(webview: Webview, app: AppHandle, folder: String, ajustes: copias::Ajustes) -> Result<(), String> {
    ensure_ui(&webview)?;
    let c = app.state::<AppState>().copias.clone();
    blocking(move || c.salvar_ajustes(&folder, ajustes)).await
}

#[tauri::command]
async fn copia_remover(webview: Webview, app: AppHandle, cwd: String, apagar: bool, forcar: bool) -> Result<(), String> {
    ensure_ui(&webview)?;
    let c = app.state::<AppState>().copias.clone();
    blocking(move || if apagar { c.apagar(&cwd, forcar) } else { c.recolher(&cwd, forcar) }).await
}

#[tauri::command]
async fn copia_git_init(webview: Webview, folder: String) -> Result<(), String> {
    ensure_ui(&webview)?;
    blocking(move || copias::iniciar_git(&folder)).await
}

#[tauri::command]
fn open_folder(webview: Webview, folder: String) -> Result<(), String> {
    ensure_ui(&webview)?;
    let p = std::path::Path::new(&folder);
    if !p.is_absolute() || !p.is_dir() {
        return Err("A pasta não existe mais.".into());
    }
    std::process::Command::new("explorer.exe").arg(p).spawn().map(drop).map_err(|_| "Não consegui abrir a pasta.".to_string())
}

/// Libera a trava do seletor de pasta mesmo se o diálogo falhar.
struct PickGuard<'a>(&'a AtomicBool);
impl Drop for PickGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl AppState {
    fn addons(&self) -> Result<std::sync::MutexGuard<'_, addons::Library>, String> {
        self.addons.lock().map_err(|_| "Não foi possível acessar a biblioteca de complementos.".to_string())
    }
}

#[tauri::command]
async fn addons_add(webview: Webview, app: AppHandle, folder: String, draft: addons::Draft) -> Result<(), String> {
    ensure_ui(&webview)?;
    tauri::async_runtime::spawn_blocking(move || {
        // A lista legada pode conter URLs e argumentos privados. Só o catálogo prepara itens para exibição.
        app.state::<AppState>().addons()?.add(&folder, draft).map(drop)
    }).await.map_err(|_| "Não consegui concluir o cadastro do complemento.")?
}

#[tauri::command]
async fn pick_folder(webview: Webview, app: AppHandle, purpose: Option<String>) -> Result<Option<String>, String> {
    ensure_ui(&webview)?;
    let state = app.state::<AppState>();
    if state.picking.swap(true, Ordering::SeqCst) {
        return Err("O seletor de pasta já está aberto.".into());
    }
    let _guard = PickGuard(&state.picking);
    let title = match purpose.as_deref() {
        Some("skill") => "Escolha a pasta que contém SKILL.md",
        Some("addons") => "Escolha a pasta de complementos para incluir no catálogo",
        Some("scope") => "Escolha a pasta que entra neste projeto",
        _ => "Escolha a pasta do projeto",
    };
    let mut dialog = app.dialog().file().set_title(title);
    if let Some(last) = state.config.lock().unwrap().data.recent.first().map(|r| r.folder.clone()) {
        dialog = dialog.set_directory(last);
    }
    if let Some(w) = app.get_window("main") {
        dialog = dialog.set_parent(&w);
    }
    let picked = dialog.blocking_pick_folder();
    // O seletor externo (no Windows do usuário, o rustyfiles) devolve o foco a outra janela.
    focus_window(&app);
    Ok(picked.and_then(|p| p.into_path().ok()).map(|p| p.to_string_lossy().into_owned()))
}

/// Pergunta do sistema (fechar uma aba ocupada, fechar a janela): o texto vem da interface.
#[tauri::command]
async fn confirm(
    webview: Webview,
    app: AppHandle,
    title: String,
    message: String,
    ok: String,
    cancel: String,
) -> Result<bool, String> {
    ensure_ui(&webview)?;
    let mut dialog = app
        .dialog()
        .message(message)
        .title(title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(ok, cancel));
    if let Some(w) = app.get_window("main") {
        dialog = dialog.parent(&w);
    }
    let answer = dialog.blocking_show();
    focus_window(&app);
    Ok(answer)
}

#[tauri::command]
fn set_title(webview: Webview, app: AppHandle, title: String) -> Result<(), String> {
    ensure_ui(&webview)?;
    if let Some(w) = app.get_window("main") {
        let _ = w.set_title(&title);
    }
    Ok(())
}

/// Ícone sobreposto ao do app na barra de tarefas: um círculo amarelo com "!" (as cores da aba
/// "esperando você"), desenhado aqui para não depender de arquivo.
fn attention_icon() -> tauri::image::Image<'static> {
    const N: usize = 32;
    let mut rgba = vec![0u8; N * N * 4];
    let c = (N as f32 - 1.0) / 2.0;
    for y in 0..N {
        for x in 0..N {
            let d = ((x as f32 - c).powi(2) + (y as f32 - c).powi(2)).sqrt();
            let bang = (14..=17).contains(&x) && ((6..=18).contains(&y) || (22..=25).contains(&y));
            let px = if d > 15.5 {
                [0, 0, 0, 0]
            } else if d > 13.5 || bang {
                [0x11, 0x11, 0x1b, 0xff] // borda escura (aparece sobre qualquer ícone) e o "!"
            } else {
                [0xf9, 0xe2, 0xaf, 0xff] // --yellow
            };
            rgba[(y * N + x) * 4..(y * N + x) * 4 + 4].copy_from_slice(&px);
        }
    }
    tauri::image::Image::new_owned(rgba, N as u32, N as u32)
}

/// Algum chat espera uma decisão: ícone sobreposto na barra de tarefas enquanto esperar e, com
/// `flash` e a janela fora de foco, o botão pisca até a janela voltar à frente (docs/AVISOS.md).
#[tauri::command]
fn attention(webview: Webview, app: AppHandle, waiting: u32, flash: bool) -> Result<(), String> {
    ensure_ui(&webview)?;
    if let Some(w) = app.get_window("main") {
        let _ = w.set_overlay_icon(if waiting > 0 { Some(attention_icon()) } else { None });
        if waiting > 0 && flash && !w.is_focused().unwrap_or(false) {
            let _ = w.request_user_attention(Some(tauri::UserAttentionType::Informational));
        } else if waiting == 0 {
            let _ = w.request_user_attention(None);
        }
    }
    Ok(())
}

/// O PID do relatório de retomada é um processo da árvore desta sessão?
fn in_tree(root: &OnceLock<(u32, u64)>, pid: u32) -> bool {
    // O pi manda o primeiro relatório ~0,7 s depois de abrir; a raiz já está guardada bem antes.
    let deadline = Instant::now() + Duration::from_secs(2);
    let (rpid, rctime) = loop {
        if let Some(r) = root.get() {
            break *r;
        }
        if Instant::now() >= deadline {
            return false;
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    procs::descendants(&procs::snapshot(), rpid, rctime).iter().any(|(p, _)| p.pid == pid)
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TabEvent {
    tab: String,
    generation: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    state: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    session_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<u32>,
    /// Com `state = blocked`: question | permission | auth, e a pergunta (primeira linha do diálogo).
    #[serde(skip_serializing_if = "Option::is_none")]
    kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
}

/// Abre o estúdio de uma aba: `--session <id>` volta à conversa exata (aba solta ou restaurada,
/// decisão de produto 4 das abas); sem id, `-c` (a última conversa da pasta). A geração vem da
/// interface, que assim descarta saída e avisos de sessões anteriores sem corrida.
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
fn pty_start(
    webview: Webview,
    app: AppHandle,
    tab: String,
    folder: String,
    project: Option<String>,
    generation: u64,
    session: Option<String>,
    cols: u16,
    rows: u16,
    mode: Option<String>,
    on_data: Channel<InvokeResponseBody>,
) -> Result<(), String> {
    ensure_ui(&webview)?;
    // "rpc": o chat da conversa (docs/CHAT.md); sem modo, o terminal clássico.
    let rpc = mode.as_deref() == Some("rpc");
    let cwd = std::path::Path::new(&folder);
    if !cwd.is_absolute() || !cwd.is_dir() {
        return Err("A pasta do projeto não está disponível. Abra uma pasta válida.".into());
    }
    // Numa cópia, só vale a cópia registrada deste projeto: os complementos continuam do projeto.
    let copia = app.state::<AppState>().copias.da_pasta(&folder);
    let project = match (&copia, project) {
        (Some(c), _) => c.projeto.clone(),
        (None, Some(p)) if config::same_folder(&p, &folder) => p,
        (None, Some(_)) => return Err("Esta cópia da conversa não está mais registrada.".into()),
        (None, None) => folder.clone(),
    };
    let copia_env = copia.as_ref().map(|c| {
        serde_json::json!({ "pasta": c.pasta, "projeto": c.projeto, "ramo": c.ramo, "base": c.base, "baseSha": c.base_sha }).to_string()
    });
    let (preload, store) = catalog::pi_paths(&app)?;
    let state = app.state::<AppState>();
    // Encerra a sessão anterior desta aba fora desta thread (fechar o ConPTY pode demorar).
    if let Some(old) = state.ptys.lock().unwrap().remove(&tab) {
        end_session(old);
    }
    state.fontes.set_root(&tab, None, generation, None, None);
    if app.get_webview(PANEL).is_some() {
        state.fontes.clear_control();
        close_viewer(&app);
    }
    let (playwright, browser_note) = playwright_for_session(state.playwright_config.as_deref());
    let root: Arc<OnceLock<(u32, u64)>> = Arc::new(OnceLock::new());
    let (app_report, tab_report, root_report) = (app.clone(), tab.clone(), root.clone());
    let (app_exit, tab_exit) = (app.clone(), tab.clone());
    // Conversa sem arquivo (chat novo, ainda sem mensagem): `--session-id` cria com o mesmo id,
    // onde `--session` sairia com "No session found" (docs/CHATS.md).
    let session = session.filter(|s| pty::valid_session_id(s));
    let new_id = session.as_deref().is_some_and(|id| recentes::session_file(&folder, id).is_none());
    let bgdesk_session = bgdesk::new_session_tag()?;
    let celular = state.celular.as_ref().map(|h| (h.url_agente(), h.registrar_aba(&tab, generation)));
    let on_bytes = move |bytes: Vec<u8>| {
        let _ = on_data.send(InvokeResponseBody::Raw(bytes));
    };
    let on_report = move |report| {
            let ev = match report {
                pty::Report::Status(s) => TabEvent { tab: tab_report.clone(), generation, state: Some(s), session_id: None, code: None, kind: None, message: None },
                pty::Report::Blocked { kind, message } => {
                    TabEvent { tab: tab_report.clone(), generation, state: Some("blocked".into()), session_id: None, code: None, kind, message }
                }
                pty::Report::Addons { pid, revision, trusted } => {
                    if in_tree(&root_report, pid) {
                        let ev = serde_json::json!({ "tab": tab_report, "generation": generation, "revision": revision, "trusted": trusted });
                        let _ = app_report.emit_to(EventTarget::webview(UI), "pty-addons", ev);
                    }
                    return;
                }
                pty::Report::Plan { pid, plan } => {
                    if in_tree(&root_report, pid) {
                        let ev = serde_json::json!({ "tab": tab_report, "generation": generation, "plan": plan });
                        let _ = app_report.emit_to(EventTarget::webview(UI), "pty-plan", ev);
                    }
                    return;
                }
                pty::Report::Session { pid, id } => {
                    // Só vale o relatório do pi desta aba (assinado com o token dela e vindo da árvore dela).
                    if !in_tree(&root_report, pid) {
                        return;
                    }
                    TabEvent { tab: tab_report.clone(), generation, state: None, session_id: Some(id), code: None, kind: None, message: None }
                }
            };
            let name = if ev.state.is_some() { "pty-status" } else { "pty-session" };
            let _ = app_report.emit_to(EventTarget::webview(UI), name, ev);
    };
    let on_exit = move |code| {
        let ev = TabEvent { tab: tab_exit, generation, state: None, session_id: None, code, kind: None, message: None };
        let _ = app_exit.emit_to(EventTarget::webview(UI), "pty-exit", ev);
    };
    let session = if rpc {
        pty::spawn_rpc(
            generation,
            &folder,
            &project,
            copia_env.as_deref(),
            session.as_deref().map(std::ffi::OsStr::new),
            new_id,
            playwright.as_deref(),
            &bgdesk_session,
            &preload,
            &store,
            celular,
            on_bytes,
            on_report,
            on_exit,
        )?
    } else {
        pty::spawn(
            generation,
            &folder,
            &project,
            copia_env.as_deref(),
            session.as_deref(),
            new_id,
            cols,
            rows,
            playwright.as_deref(),
            &bgdesk_session,
            &preload,
            &store,
            celular,
            on_bytes,
            on_report,
            on_exit,
        )?
    };
    if let Some(pid) = session.pid {
        if let Some(ct) = procs::creation_time(pid) {
            let _ = root.set((pid, ct));
        }
    }
    state.fontes.set_root(&tab, session.pid, generation, browser_note, Some(bgdesk_session));
    if copia.is_some() {
        state.copias.abrir(&tab, &folder);
    } else {
        state.copias.fechar(&tab);
    }
    if let Some(old) = state.ptys.lock().unwrap().insert(tab, session) {
        end_session(old);
    }
    let mut cfg = state.config.lock().unwrap();
    cfg.data.touch_recent(&project, now_ms()); // a pasta do projeto, nunca a cópia da conversa
    cfg.save();
    Ok(())
}

/// Assíncrono: uma colagem grande com o pi ocupado não congela a janela. A interface envia
/// uma escrita por vez, então a ordem se mantém.
#[tauri::command(async)]
fn pty_write(webview: Webview, state: State<'_, AppState>, tab: String, generation: u64, data: String) -> Result<(), String> {
    ensure_ui(&webview)?;
    if let Some(s) = state.ptys.lock().unwrap().get_mut(&tab) {
        if s.generation == generation {
            // No chat, cada escrita é um comando JSON inteiro numa linha (docs/chat/mapa-rpc.md §2.2).
            if s.is_rpc() {
                let one: serde_json::Value = serde_json::from_str(&data).map_err(|_| "comando inválido".to_string())?;
                if !one.is_object() {
                    return Err("comando inválido".into());
                }
                let mut line = one.to_string();
                line.push('\n');
                return s.write(line.as_bytes()).map_err(|e| e.to_string());
            }
            s.write(data.as_bytes()).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
fn pty_resize(webview: Webview, state: State<AppState>, tab: String, generation: u64, cols: u16, rows: u16) -> Result<(), String> {
    ensure_ui(&webview)?;
    if let Some(s) = state.ptys.lock().unwrap().get(&tab) {
        if s.generation == generation {
            s.resize(cols.max(10), rows.max(2));
        }
    }
    Ok(())
}

/// Fecha ou solta a aba: encerra só a árvore do estúdio dela.
#[tauri::command(async)]
fn pty_close(webview: Webview, app: AppHandle, tab: String) -> Result<(), String> {
    ensure_ui(&webview)?;
    let state = app.state::<AppState>();
    state.fontes.remove_root(&tab);
    state.copias.fechar(&tab);
    if let Some(h) = &state.celular {
        h.fechar_aba(&tab);
    }
    if let Some(old) = state.ptys.lock().unwrap().remove(&tab) {
        end_session(old);
    }
    Ok(())
}

// ---- celular (docs/CELULAR.md)

fn hub(state: &AppState) -> Result<&Arc<celular::Hub>, String> {
    state.celular.as_ref().ok_or_else(|| "Não consegui abrir uma porta local para o celular.".to_string())
}

/// Retrato dos projetos e conversas para o celular (a interface manda a cada mudança).
#[tauri::command]
fn celular_abas(webview: Webview, state: State<AppState>, abas: serde_json::Value) -> Result<(), String> {
    ensure_ui(&webview)?;
    hub(&state)?.atualizar_abas(abas);
    Ok(())
}

/// A interface abriu o que o celular pediu: devolve a conversa para o celular ir direto a ela.
#[tauri::command]
fn celular_aberta(webview: Webview, state: State<AppState>, pedido: String, tab: Option<String>, erro: Option<String>) -> Result<(), String> {
    ensure_ui(&webview)?;
    hub(&state)?.conversa_aberta(&pedido, tab.as_deref(), erro.as_deref());
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CelularStatus {
    ligado: bool,
    porta: u16,
    tailscale_instalado: bool,
    tailscale_conectado: bool,
    endereco: Option<String>,
    aparelhos: Vec<serde_json::Value>,
}

fn celular_status_de(state: &AppState) -> Result<CelularStatus, String> {
    let h = hub(state)?;
    let ts = celular::tailscale_estado();
    let cfg = state.config.lock().unwrap().data.celular.clone();
    Ok(CelularStatus {
        ligado: cfg.ligado,
        porta: h.porta,
        tailscale_instalado: ts.instalado,
        tailscale_conectado: ts.conectado,
        endereco: ts.nome.map(|n| format!("https://{n}")),
        aparelhos: cfg
            .aparelhos
            .iter()
            .map(|a| serde_json::json!({ "id": a.id, "nome": a.nome, "criadoMs": a.criado_ms, "vistoMs": a.visto_ms }))
            .collect(),
    })
}

#[tauri::command(async)]
fn celular_status(webview: Webview, state: State<'_, AppState>) -> Result<CelularStatus, String> {
    ensure_ui(&webview)?;
    celular_status_de(&state)
}

/// Liga ou desliga o acesso. Ligar aponta o Tailscale Serve para o hub; o erro dele (com o link para
/// ativar o HTTPS na tailnet, quando falta) volta para a interface, mas o acesso local continua ligado.
#[tauri::command(async)]
fn celular_ligar(webview: Webview, state: State<'_, AppState>, ligar: bool) -> Result<serde_json::Value, String> {
    ensure_ui(&webview)?;
    let h = hub(&state)?.clone();
    {
        let mut cfg = state.config.lock().unwrap();
        cfg.data.celular.ligado = ligar;
        cfg.save();
    }
    if !ligar {
        h.cancelar_pareamento();
        h.desconectar(None, "desligado");
    }
    let ts = celular::tailscale_estado();
    let aviso = if ts.conectado { celular::tailscale_servir(h.porta, ligar).err() } else { None };
    Ok(serde_json::json!({ "status": celular_status_de(&state)?, "aviso": aviso }))
}

/// QR de pareamento: endereço do Tailscale (ou o local, para testar no próprio PC) com um código de uso único.
#[tauri::command(async)]
fn celular_parear(webview: Webview, state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    ensure_ui(&webview)?;
    let h = hub(&state)?;
    if !state.config.lock().unwrap().data.celular.ligado {
        return Err("Ligue o acesso pelo celular primeiro.".into());
    }
    let base = celular::tailscale_estado().nome.map(|n| format!("https://{n}")).unwrap_or_else(|| format!("http://127.0.0.1:{}", h.porta));
    let url = format!("{base}/#parear={}", h.novo_pareamento());
    let svg = qrcode::QrCode::with_error_correction_level(url.as_bytes(), qrcode::EcLevel::M)
        .map_err(|e| e.to_string())?
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(220, 220)
        .quiet_zone(true)
        .dark_color(qrcode::render::svg::Color("#11111b"))
        .light_color(qrcode::render::svg::Color("#ffffff"))
        .build();
    Ok(serde_json::json!({ "url": url, "svg": svg, "local": !base.starts_with("https://") }))
}

#[tauri::command]
fn celular_revogar(webview: Webview, state: State<AppState>, id: String) -> Result<(), String> {
    ensure_ui(&webview)?;
    {
        let mut cfg = state.config.lock().unwrap();
        cfg.data.celular.aparelhos.retain(|a| a.id != id);
        cfg.save();
    }
    hub(&state)?.desconectar(Some(&id), "revogado");
    Ok(())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn panel_layout(
    webview: Webview,
    app: AppHandle,
    state: State<AppState>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
    persist_visible: Option<bool>,
    persist_width: Option<f64>,
) -> Result<(), String> {
    ensure_ui(&webview)?;
    let mut p = state.panel.lock().unwrap();
    let changed_visibility = p.want_visible != visible;
    p.want_visible = visible;
    p.bounds = Some((x, y, width, height));
    apply_panel(&app, &p);
    drop(p);
    if changed_visibility {
        if let Some(wv) = app.get_webview(PANEL) {
            panel_native::set_low_memory(&wv, !visible);
        }
        // Mostrar ou esconder o painel não muda o foco do teclado.
        focus_ui(&app);
    }
    let mut cfg = state.config.lock().unwrap();
    let mut dirty = false;
    if persist_visible == Some(true) && cfg.data.panel_visible != visible {
        cfg.data.panel_visible = visible;
        dirty = true;
    }
    if let Some(w) = persist_width {
        if (cfg.data.panel_width - w).abs() > 0.5 {
            cfg.data.panel_width = w;
            dirty = true;
        }
    }
    if dirty {
        cfg.save();
    }
    Ok(())
}

/// Quadros ao vivo: por memória compartilhada do WebView2 quando a interface e o runtime aceitam
/// (devolve `true`), senão pelo `Channel`.
#[tauri::command(async)]
fn panel_subscribe(
    webview: Webview,
    state: State<'_, AppState>,
    on_frame: Channel<InvokeResponseBody>,
    shared_buffer: bool,
) -> Result<bool, String> {
    ensure_ui(&webview)?;
    if shared_buffer && panel_native::shared_buffer_supported(&webview) {
        let ui = webview.clone();
        state.fontes.subscribe_native(Box::new(move |header, data| panel_native::post_shared(&ui, header, data)));
        return Ok(true);
    }
    state.fontes.subscribe(on_frame);
    Ok(false)
}

/// A interface desenhou o quadro: o próximo pode vir (um por vez, sem acumular).
#[tauri::command(async)]
fn panel_frame_done(webview: Webview, state: State<'_, AppState>) -> Result<(), String> {
    ensure_ui(&webview)?;
    state.fontes.frame_done();
    Ok(())
}

/// O que a interface está assistindo (nada com o painel escondido ou com o visualizador aberto).
#[tauri::command]
fn panel_watch(webview: Webview, state: State<AppState>, source: Option<String>, width: u32, height: u32) -> Result<(), String> {
    ensure_ui(&webview)?;
    state.fontes.set_watch(source.map(|source| Watch { source, width, height }));
    Ok(())
}

#[tauri::command(async)]
fn panel_state(webview: Webview, state: State<'_, AppState>) -> Result<Vec<Snapshot>, String> {
    ensure_ui(&webview)?;
    Ok(state.fontes.snapshots())
}

/// A aba à vista mudou: o painel, os quadros e o controle passam a ser dela.
#[tauri::command]
fn panel_set_active(webview: Webview, state: State<AppState>, tab: Option<String>) -> Result<(), String> {
    ensure_ui(&webview)?;
    state.fontes.set_active(tab);
    Ok(())
}

/// A janela voltou a ficar à vista: o ciclo do painel roda já, sem esperar os 60 s.
#[tauri::command]
fn panel_wake(webview: Webview, state: State<AppState>) -> Result<(), String> {
    ensure_ui(&webview)?;
    state.fontes.wake();
    Ok(())
}

/// Abre o visualizador original: numa camada desta sessão (assumir o controle ou responder a um
/// pedido de ajuda) ou, sem fonte, com todas as camadas.
#[tauri::command(async)]
fn panel_control(webview: Webview, app: AppHandle, source: Option<String>, reason: String) -> Result<(), String> {
    ensure_ui(&webview)?;
    let state = app.state::<AppState>();
    let mode = match &source {
        Some(s) => {
            let key = state.fontes.layer_key(s).ok_or("Essa tela não é mais desta sessão.")?;
            ControlMode::Layer { key, source: s.clone() }
        }
        None => ControlMode::Full,
    };
    // Só com o host ligado: `workplace --print` ligaria o BgDesk.
    if bgdesk::host_up().is_none() {
        return Err("O BgDesk está desligado.".into());
    }
    if state.opening_viewer.swap(true, Ordering::SeqCst) {
        return Err("O visualizador já está abrindo.".into());
    }
    let fragment = match &mode {
        ControlMode::Layer { key, .. } => Some(format!("/layer/{key}")),
        ControlMode::Full => None,
    };
    let reason = match reason.as_str() {
        "help" | "control" => reason,
        _ => "full".into(),
    };
    // A trava vale antes de a página carregar.
    let id = state.fontes.begin_control(mode, reason);
    let result = bgdesk::print_link().and_then(|link| {
        let (tx, rx) = std::sync::mpsc::channel();
        let app2 = app.clone();
        app.run_on_main_thread(move || {
            let _ = tx.send(open_viewer(&app2, link, fragment));
        })
        .map_err(|_| "Não consegui abrir o visualizador.".to_string())?;
        rx.recv().unwrap_or_else(|_| Err("Não consegui abrir o visualizador.".into()))
    });
    state.opening_viewer.store(false, Ordering::SeqCst);
    // Se o controle mudou enquanto abria (sessão trocada, pedido dispensado), não fica órfão.
    if !state.fontes.end_opening(id, result.is_ok()) && result.is_ok() {
        close_viewer(&app);
    }
    result
}

#[tauri::command(async)]
fn panel_control_close(webview: Webview, app: AppHandle) -> Result<(), String> {
    ensure_ui(&webview)?;
    app.state::<AppState>().fontes.clear_control();
    close_viewer(&app);
    Ok(())
}

#[tauri::command]
fn open_url(webview: Webview, app: AppHandle, url: String) -> Result<(), String> {
    ensure_ui(&webview)?;
    let parsed: Url = url.parse().map_err(|_| "link inválido".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("link inválido".into());
    }
    // Links locais (como o do visualizador, que leva o token) não vão para o navegador padrão,
    // cujo histórico fica em disco.
    let local = match parsed.host() {
        Some(url::Host::Domain(d)) => d.eq_ignore_ascii_case("localhost"),
        Some(url::Host::Ipv4(ip)) => ip.is_loopback() || ip.is_unspecified(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback() || ip.is_unspecified(),
        None => true,
    };
    if local {
        return Err("links locais não são abertos no navegador".into());
    }
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_url(parsed.as_str(), None::<&str>).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------- app

fn ui_url_allowed(u: &Url) -> bool {
    let local_app = matches!(u.scheme(), "http" | "https" | "tauri") && u.host_str() == Some("tauri.localhost");
    let dev = cfg!(debug_assertions) && u.host_str() == Some("127.0.0.1") && u.port() == Some(1420);
    local_app || dev || u.scheme() == "about"
}

/// Fechar a janela: quem decide é a interface, que sabe quais abas estão ocupadas (decisão de
/// produto 1 das abas: só confirma se alguma estiver, dizendo o motivo). Se ela não responder em
/// 3 s (travada?), o Rust pergunta sozinho, com o aviso genérico.
fn request_close(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.closing.swap(true, Ordering::SeqCst) {
        return;
    }
    state.close_ack.store(false, Ordering::SeqCst);
    let _ = app.emit_to(EventTarget::webview(UI), "close-requested", ());
    let app2 = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(3));
        let state = app2.state::<AppState>();
        if state.close_ack.load(Ordering::SeqCst) || !state.closing.load(Ordering::SeqCst) {
            return;
        }
        let app3 = app2.clone();
        let mut dialog = app2
            .dialog()
            .message("O estúdio ainda está rodando. Fechar a janela encerra as sessões e o que os agentes estiverem fazendo.")
            .title("Fechar o Estúdio")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Encerrar e fechar".into(), "Cancelar".into()));
        if let Some(w) = app2.get_window("main") {
            dialog = dialog.parent(&w);
        }
        dialog.show(move |ok| {
            if ok {
                app3.exit(0);
            } else {
                app3.state::<AppState>().closing.store(false, Ordering::SeqCst);
                focus_window(&app3);
            }
        });
    });
}

/// A interface recebeu o pedido de fechar e vai decidir.
#[tauri::command]
fn close_ack(webview: Webview, state: State<AppState>) -> Result<(), String> {
    ensure_ui(&webview)?;
    state.close_ack.store(true, Ordering::SeqCst);
    Ok(())
}

/// O usuário desistiu de fechar.
#[tauri::command]
fn close_cancel(webview: Webview, app: AppHandle, state: State<AppState>) -> Result<(), String> {
    ensure_ui(&webview)?;
    state.closing.store(false, Ordering::SeqCst);
    focus_window(&app);
    Ok(())
}

/// Fecha o app (as sessões são encerradas no RunEvent::Exit).
#[tauri::command]
fn app_exit(webview: Webview, app: AppHandle) -> Result<(), String> {
    ensure_ui(&webview)?;
    app.exit(0);
    Ok(())
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            init,
            tabs_save,
            recent_list,
            chat_list,
            catalog::addons_catalog,
            catalog::addons_choose,
            catalog::addons_root,
            catalog::addons_folders,
            catalog::addons_github_preview,
            catalog::addons_github_install,
            addons_add,
            attention,
            pick_folder,
            confirm,
            set_title,
            pty_start,
            pty_write,
            pty_resize,
            pty_close,
            celular_abas,
            celular_aberta,
            celular_status,
            celular_ligar,
            celular_parear,
            celular_revogar,
            project_shell::shell_start,
            project_shell::shell_write,
            project_shell::shell_resize,
            project_shell::shell_close,
            project_shell::shell_activity,
            project_shell::clipboard_text,
            panel_layout,
            panel_subscribe,
            panel_watch,
            panel_state,
            panel_set_active,
            panel_wake,
            panel_frame_done,
            panel_control,
            panel_control_close,
            close_ack,
            close_cancel,
            app_exit,
            open_url,
            open_folder,
            copia_precisa,
            copia_criar,
            copia_preparar,
            copia_script,
            copia_estado,
            copia_info,
            copia_ajustes,
            copia_remover,
            copia_git_init
        ])
        .setup(|app| {
            let profile = profile_dir();
            let config_dir = profile.clone().or_else(|| app.path().app_config_dir().ok());
            let addons = Mutex::new(addons::Library::new(config_dir.clone()));
            let copias = Arc::new(copias::Copias::new(config_dir.clone()));
            // Limpeza das cópias paradas, ao abrir e a cada 15 min (docs/COPIAS.md).
            let sweep = copias.clone();
            std::thread::Builder::new().name("copias".into()).spawn(move || loop {
                std::thread::sleep(Duration::from_secs(60));
                sweep.varrer();
                std::thread::sleep(Duration::from_secs(14 * 60));
            })?;
            let store = ConfigStore::load(config_dir);
            let playwright_config = store.dir().and_then(|d| write_playwright_config(&d));
            let webview_dir = profile.map(|p| p.join("WebView2"));
            let hub = celular::Hub::iniciar(app.handle().clone());
            app.manage(AppState {
                config: Mutex::new(store),
                addons,
                ptys: Mutex::new(HashMap::new()),
                shells: Mutex::new(HashMap::new()),
                panel: Mutex::new(Panel::default()),
                port: Arc::new(AtomicU16::new(bgdesk::read_port())),
                refocus_on_load: Arc::new(AtomicBool::new(false)),
                fontes: Arc::new(Fontes::new()),
                playwright_config,
                webview_dir: webview_dir.clone(),
                picking: AtomicBool::new(false),
                closing: AtomicBool::new(false),
                close_ack: AtomicBool::new(false),
                opening_viewer: AtomicBool::new(false),
                celular: hub.clone(),
                copias,
            });
            // O Tailscale Serve aponta para a porta do hub; se ela mudou (outra estava ocupada), aponta de novo.
            if let Some(h) = hub.filter(|h| h.porta != celular::PORTA_PREFERIDA) {
                if app.state::<AppState>().config.lock().unwrap().data.celular.ligado {
                    std::thread::spawn(move || {
                        if celular::tailscale_estado().conectado {
                            let _ = celular::tailscale_servir(h.porta, true);
                        }
                    });
                }
            }

            // Cabe no monitor (telas pequenas): no máximo 92% da área útil, centralizada.
            let (mut w, mut h) = (1440.0_f64, 900.0_f64);
            if let Ok(Some(m)) = app.primary_monitor() {
                let area = m.work_area().size.to_logical::<f64>(m.scale_factor());
                w = (area.width * 0.92).min(w).max(760.0);
                h = (area.height * 0.92).min(h).max(420.0);
            }
            let window = WindowBuilder::new(app, "main")
                .title("Estúdio")
                .inner_size(w, h)
                .min_inner_size(760.0, 420.0)
                .center()
                .background_color(BG)
                .build()?;
            let size = window.inner_size()?.to_logical::<f64>(window.scale_factor()?);
            let mut ui = WebviewBuilder::new(UI, WebviewUrl::App("index.html".into()))
                .background_color(BG)
                .browser_accelerator_keys(false)
                .on_navigation(ui_url_allowed)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .auto_resize();
            if let Some(dir) = webview_dir {
                ui = ui.data_directory(dir);
            }
            window.add_child(ui, LogicalPosition::new(0.0, 0.0), size)?;

            let handle = app.handle().clone();
            window.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    if any_session_running(&handle) {
                        api.prevent_close();
                        request_close(&handle);
                    }
                }
            });

            let handle = app.handle().clone();
            std::thread::Builder::new().name("painel".into()).spawn(move || tracker(handle))?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("erro ao iniciar o Estúdio Desktop");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            // Encerra o estúdio de todas as abas junto com a janela, sem deixar órfãos.
            end_all_sessions(app);
        }
    });
}
