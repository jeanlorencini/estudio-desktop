mod bgdesk;
mod config;
mod fontes;
mod panel_native;
mod procs;
mod pty;

use config::ConfigStore;
use fontes::{ControlMode, Fontes, Snapshot, Watch};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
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
    pty: Mutex<Option<pty::PtySession>>,
    panel: Mutex<Panel>,
    /// Porta do visualizador; usada também pelo filtro de navegação da webview do visualizador.
    port: Arc<AtomicU16>,
    refocus_on_load: Arc<AtomicBool>,
    fontes: Arc<Fontes>,
    playwright_config: Option<PathBuf>,
    /// Pasta do WebView2 quando há perfil de teste (as duas webviews precisam da mesma).
    webview_dir: Option<PathBuf>,
    picking: AtomicBool,
    closing: AtomicBool,
    opening_viewer: AtomicBool,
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

fn session_running(app: &AppHandle) -> bool {
    app.state::<AppState>()
        .pty
        .lock()
        .unwrap()
        .as_ref()
        .map(|s| s.alive.load(Ordering::SeqCst))
        .unwrap_or(false)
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

/// Ciclo do painel: a cada segundo (ou quando algo muda) olha a sessão e avisa a interface.
fn tracker(app: AppHandle) {
    let state = app.state::<AppState>();
    let fontes = state.fontes.clone();
    let Some(wake) = fontes.take_wake_rx() else { return };
    fontes.start_pacer();
    loop {
        let _ = wake.recv_timeout(Duration::from_millis(1000));
        while wake.try_recv().is_ok() {}
        let viewer_open = app.get_webview(PANEL).is_some();
        let (snap, close) = fontes.tick(viewer_open);
        if close {
            close_viewer(&app);
        }
        if let Some(snap) = snap {
            let _ = app.emit_to(EventTarget::webview(UI), "panel-sources", snap);
        }
    }
}

// ---------------------------------------------------------------- comandos da interface

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InitInfo {
    config: config::Config,
    folder_ok: bool,
}

#[tauri::command]
fn init(webview: Webview, state: State<AppState>) -> Result<InitInfo, String> {
    ensure_ui(&webview)?;
    let cfg = state.config.lock().unwrap().data.clone();
    let folder_ok = cfg.last_folder.as_deref().map(|f| std::path::Path::new(f).is_dir()).unwrap_or(false);
    Ok(InitInfo { config: cfg, folder_ok })
}

/// Libera a trava do seletor de pasta mesmo se o diálogo falhar.
struct PickGuard<'a>(&'a AtomicBool);
impl Drop for PickGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[tauri::command]
async fn pick_folder(webview: Webview, app: AppHandle) -> Result<Option<String>, String> {
    ensure_ui(&webview)?;
    let state = app.state::<AppState>();
    if state.picking.swap(true, Ordering::SeqCst) {
        return Err("O seletor de pasta já está aberto.".into());
    }
    let _guard = PickGuard(&state.picking);
    let mut dialog = app.dialog().file().set_title("Escolha a pasta do projeto");
    if let Some(last) = state.config.lock().unwrap().data.last_folder.clone() {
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

#[tauri::command]
async fn confirm_restart(webview: Webview, app: AppHandle, folder: String) -> Result<bool, String> {
    ensure_ui(&webview)?;
    let mut dialog = app
        .dialog()
        .message(format!(
            "A sessão atual do estúdio será encerrada e uma nova começará em:\n\n{folder}"
        ))
        .title("Trocar de pasta")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Encerrar e trocar".into(), "Cancelar".into()));
    if let Some(w) = app.get_window("main") {
        dialog = dialog.parent(&w);
    }
    let ok = dialog.blocking_show();
    focus_window(&app);
    Ok(ok)
}

/// Abre o estúdio na pasta. A geração vem da interface, que assim descarta saída e
/// avisos de saída de sessões anteriores sem corrida.
#[tauri::command(async)]
fn pty_start(
    webview: Webview,
    app: AppHandle,
    folder: String,
    generation: u64,
    cols: u16,
    rows: u16,
    on_data: Channel<InvokeResponseBody>,
) -> Result<(), String> {
    ensure_ui(&webview)?;
    if !std::path::Path::new(&folder).is_dir() {
        return Err(format!("A pasta não existe mais: {folder}"));
    }
    let state = app.state::<AppState>();
    // Encerra a sessão anterior fora desta thread (fechar o ConPTY pode demorar).
    if let Some(old) = state.pty.lock().unwrap().take() {
        std::thread::spawn(move || drop(old));
    }
    state.fontes.set_root(None, generation, None);
    close_viewer(&app);
    let (playwright, browser_note) = playwright_for_session(state.playwright_config.as_deref());
    let app_exit = app.clone();
    let session = pty::spawn(
        generation,
        &folder,
        cols,
        rows,
        playwright.as_deref(),
        move |bytes| {
            let _ = on_data.send(InvokeResponseBody::Raw(bytes));
        },
        move |code| {
            #[derive(Clone, Serialize)]
            struct Exit {
                generation: u64,
                code: Option<u32>,
            }
            let _ = app_exit.emit_to(EventTarget::webview(UI), "pty-exit", Exit { generation, code });
        },
    )?;
    state.fontes.set_root(session.pid, generation, browser_note);
    *state.pty.lock().unwrap() = Some(session);
    let mut cfg = state.config.lock().unwrap();
    cfg.data.last_folder = Some(folder.clone());
    cfg.save();
    drop(cfg);
    if let Some(w) = app.get_window("main") {
        let name = std::path::Path::new(&folder)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or(folder);
        let _ = w.set_title(&format!("{name} — Estúdio"));
    }
    Ok(())
}

/// Assíncrono: uma colagem grande com o pi ocupado não congela a janela. A interface envia
/// uma escrita por vez, então a ordem se mantém.
#[tauri::command(async)]
fn pty_write(webview: Webview, state: State<'_, AppState>, generation: u64, data: String) -> Result<(), String> {
    ensure_ui(&webview)?;
    if let Some(s) = state.pty.lock().unwrap().as_mut() {
        if s.generation == generation {
            s.write(data.as_bytes()).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
fn pty_resize(webview: Webview, state: State<AppState>, generation: u64, cols: u16, rows: u16) -> Result<(), String> {
    ensure_ui(&webview)?;
    if let Some(s) = state.pty.lock().unwrap().as_ref() {
        if s.generation == generation {
            s.resize(cols.max(10), rows.max(2));
        }
    }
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
fn panel_state(webview: Webview, state: State<'_, AppState>) -> Result<Snapshot, String> {
    ensure_ui(&webview)?;
    Ok(state.fontes.snapshot())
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

/// Fechar a janela com o estúdio rodando pede confirmação (o mesmo cuidado da troca de pasta).
fn confirm_close(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.closing.swap(true, Ordering::SeqCst) {
        return;
    }
    let app2 = app.clone();
    let mut dialog = app
        .dialog()
        .message("O estúdio ainda está rodando. Fechar a janela encerra a sessão e o que o agente estiver fazendo.")
        .title("Fechar o Estúdio")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Encerrar e fechar".into(), "Cancelar".into()));
    if let Some(w) = app.get_window("main") {
        dialog = dialog.parent(&w);
    }
    dialog.show(move |ok| {
        let state = app2.state::<AppState>();
        if ok {
            state.pty.lock().unwrap().take();
            app2.exit(0);
        } else {
            state.closing.store(false, Ordering::SeqCst);
            focus_window(&app2);
        }
    });
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            init,
            pick_folder,
            confirm_restart,
            pty_start,
            pty_write,
            pty_resize,
            panel_layout,
            panel_subscribe,
            panel_watch,
            panel_state,
            panel_frame_done,
            panel_control,
            panel_control_close,
            open_url
        ])
        .setup(|app| {
            let profile = profile_dir();
            let config_dir = profile.clone().or_else(|| app.path().app_config_dir().ok());
            let store = ConfigStore::load(config_dir);
            let playwright_config = store.dir().and_then(|d| write_playwright_config(&d));
            let webview_dir = profile.map(|p| p.join("WebView2"));
            app.manage(AppState {
                config: Mutex::new(store),
                pty: Mutex::new(None),
                panel: Mutex::new(Panel::default()),
                port: Arc::new(AtomicU16::new(bgdesk::read_port())),
                refocus_on_load: Arc::new(AtomicBool::new(false)),
                fontes: Arc::new(Fontes::new()),
                playwright_config,
                webview_dir: webview_dir.clone(),
                picking: AtomicBool::new(false),
                closing: AtomicBool::new(false),
                opening_viewer: AtomicBool::new(false),
            });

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
                    if session_running(&handle) {
                        api.prevent_close();
                        confirm_close(&handle);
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
            // Encerra o estúdio junto com a janela.
            if let Some(state) = app.try_state::<AppState>() {
                state.pty.lock().unwrap().take();
            }
        }
    });
}
