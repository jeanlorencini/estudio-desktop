mod bgdesk;
mod config;
mod pty;

use config::ConfigStore;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::webview::{PageLoadEvent, WebviewBuilder};
use tauri::window::WindowBuilder;
use tauri::{
    AppHandle, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, Rect, RunEvent, State,
    Url, Webview, WebviewUrl,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

const UI: &str = "ui";
const PANEL: &str = "bgdesk";

// ---------------------------------------------------------------- estado

#[derive(Default)]
struct Panel {
    live: bool,
    connecting: bool,
    want_visible: bool,
    bounds: Option<(f64, f64, f64, f64)>,
}

struct AppState {
    config: Mutex<ConfigStore>,
    pty: Mutex<Option<pty::PtySession>>,
    generation: AtomicU64,
    panel: Mutex<Panel>,
    /// Porta do visualizador; usada também pelo filtro de navegação da webview do painel.
    port: Arc<AtomicU16>,
    refocus_on_load: Arc<AtomicBool>,
    /// Último estado do painel, para a interface ler ao abrir (eventos anteriores se perdem).
    status: Mutex<Status>,
    picking: AtomicBool,
}

fn ensure_ui(webview: &Webview) -> Result<(), String> {
    if webview.label() == UI {
        Ok(())
    } else {
        Err("negado".into())
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    /// checking | starting | live | offline | error
    state: &'static str,
    detail: Option<String>,
}

fn emit_status(app: &AppHandle, state: &'static str, detail: Option<String>) {
    let status = Status { state, detail };
    if let Some(s) = app.try_state::<AppState>() {
        *s.status.lock().unwrap() = status.clone();
    }
    let _ = app.emit_to(EventTarget::webview(UI), "bgdesk-status", status);
}

fn focus_ui(app: &AppHandle) {
    if let Some(ui) = app.get_webview(UI) {
        let _ = ui.set_focus();
    }
}

/// Traz a janela de volta e põe o teclado no terminal (depois de diálogos externos).
fn focus_window(app: &AppHandle) {
    if let Some(w) = app.get_window("main") {
        let _ = w.set_focus();
    }
    focus_ui(app);
}

// ---------------------------------------------------------------- painel BgDesk

fn apply_panel(app: &AppHandle, panel: &Panel) {
    let Some(wv) = app.get_webview(PANEL) else { return };
    match panel.bounds {
        Some((x, y, w, h)) if panel.live && panel.want_visible && w >= 1.0 && h >= 1.0 => {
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

/// Abre (ou reabre) o visualizador na webview do painel. O link com token só passa por aqui.
fn open_viewer(app: &AppHandle, link: bgdesk::ViewerLink) -> Result<(), String> {
    let state = app.state::<AppState>();
    state.port.store(link.port, Ordering::SeqCst);
    let url: Url = link.url.parse().map_err(|_| "Link do BgDesk inválido.".to_string())?;
    drop(link);
    state.refocus_on_load.store(true, Ordering::SeqCst);

    if let Some(wv) = app.get_webview(PANEL) {
        wv.navigate(url).map_err(|_| "Não consegui abrir o visualizador.".to_string())?;
        return Ok(());
    }

    let window = app.get_window("main").ok_or("Janela principal ausente.")?;
    let port = state.port.clone();
    let refocus = state.refocus_on_load.clone();
    let app_for_load = app.clone();
    let builder = WebviewBuilder::new(PANEL, WebviewUrl::External(url))
        // InPrivate: cookie da sessão e histórico (com o link) não vão para o disco.
        .incognito(true)
        .focused(false)
        .on_navigation(move |u| {
            // Só o próprio visualizador: http://127.0.0.1:<porta>/...
            u.scheme() == "http"
                && u.host_str() == Some("127.0.0.1")
                && u.port() == Some(port.load(Ordering::SeqCst))
        })
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .on_page_load(move |_wv, payload| {
            if payload.event() == PageLoadEvent::Finished && refocus.swap(false, Ordering::SeqCst) {
                // Carregar o painel não pode tirar o teclado do terminal.
                focus_ui(&app_for_load);
            }
        });
    // Nasce escondido e fora de vista; apply_panel posiciona e mostra.
    let wv = window
        .add_child(builder, LogicalPosition::new(0.0, 0.0), LogicalSize::new(1.0, 1.0))
        .map_err(|_| "Não consegui criar o painel do visualizador.".to_string())?;
    let _ = wv.hide();
    Ok(())
}

/// Obtém o link (ligando o host se preciso) e carrega o painel. Roda fora da thread principal.
fn connect(app: AppHandle) {
    let state = app.state::<AppState>();
    {
        let mut p = state.panel.lock().unwrap();
        if p.connecting {
            return;
        }
        p.connecting = true;
    }
    let alive = bgdesk::port_alive(bgdesk::read_port());
    emit_status(&app, if alive { "checking" } else { "starting" }, None);

    let result = bgdesk::print_link().and_then(|link| {
        // Garante que o servidor já responde antes de navegar.
        for _ in 0..40 {
            if bgdesk::port_alive(link.port) {
                break;
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        open_viewer(&app, link)
    });

    let mut p = state.panel.lock().unwrap();
    p.connecting = false;
    match result {
        Ok(()) => {
            p.live = true;
            apply_panel(&app, &p);
            drop(p);
            emit_status(&app, "live", None);
            focus_ui(&app);
        }
        Err(msg) => {
            p.live = false;
            apply_panel(&app, &p);
            drop(p);
            emit_status(&app, "error", Some(msg));
        }
    }
}

/// Vigia o host do BgDesk: some → mostra desligado; volta → reconecta sozinho.
fn monitor(app: AppHandle) {
    let mut first = true;
    loop {
        let state = app.state::<AppState>();
        let alive = bgdesk::port_alive(bgdesk::read_port());
        let mut p = state.panel.lock().unwrap();
        if p.live && !alive {
            p.live = false;
            apply_panel(&app, &p);
            drop(p);
            emit_status(&app, "offline", None);
        } else if !p.live && !p.connecting && alive {
            drop(p);
            let a = app.clone();
            std::thread::spawn(move || connect(a));
        } else if first && !alive {
            drop(p);
            emit_status(&app, "offline", None);
        }
        first = false;
        std::thread::sleep(Duration::from_secs(2));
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

#[tauri::command]
fn bgdesk_status(webview: Webview, state: State<AppState>) -> Result<Status, String> {
    ensure_ui(&webview)?;
    Ok(state.status.lock().unwrap().clone())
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
    if let Some(last) = app.state::<AppState>().config.lock().unwrap().data.last_folder.clone() {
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

#[tauri::command]
fn pty_start(
    webview: Webview,
    app: AppHandle,
    state: State<AppState>,
    folder: String,
    cols: u16,
    rows: u16,
    on_data: Channel<InvokeResponseBody>,
) -> Result<u64, String> {
    ensure_ui(&webview)?;
    if !std::path::Path::new(&folder).is_dir() {
        return Err(format!("A pasta não existe mais: {folder}"));
    }
    // Encerra a sessão anterior antes de abrir a nova.
    state.pty.lock().unwrap().take();
    let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    let app_exit = app.clone();
    let session = pty::spawn(
        generation,
        &folder,
        cols,
        rows,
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
    Ok(generation)
}

#[tauri::command]
fn pty_write(webview: Webview, state: State<AppState>, generation: u64, data: String) -> Result<(), String> {
    ensure_ui(&webview)?;
    if let Some(s) = state.pty.lock().unwrap().as_mut() {
        if s.generation == generation {
            s.write(data.as_bytes()).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
fn pty_resize(webview: Webview, state: State<AppState>, cols: u16, rows: u16) -> Result<(), String> {
    ensure_ui(&webview)?;
    if let Some(s) = state.pty.lock().unwrap().as_ref() {
        s.resize(cols.max(10), rows.max(2));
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
    persist_width: Option<f64>,
) -> Result<(), String> {
    ensure_ui(&webview)?;
    let mut p = state.panel.lock().unwrap();
    let changed_visibility = p.want_visible != visible;
    p.want_visible = visible;
    p.bounds = Some((x, y, width, height));
    apply_panel(&app, &p);
    drop(p);
    let mut cfg = state.config.lock().unwrap();
    let mut dirty = false;
    if cfg.data.panel_visible != visible {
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
    drop(cfg);
    if changed_visibility {
        // Mostrar ou esconder o painel não muda o foco do teclado.
        focus_ui(&app);
    }
    Ok(())
}

#[tauri::command]
fn bgdesk_connect(webview: Webview, app: AppHandle) -> Result<(), String> {
    ensure_ui(&webview)?;
    std::thread::spawn(move || connect(app));
    Ok(())
}

#[tauri::command]
fn open_url(webview: Webview, app: AppHandle, url: String) -> Result<(), String> {
    ensure_ui(&webview)?;
    let parsed: Url = url.parse().map_err(|_| "link inválido".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("link inválido".into());
    }
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_url(parsed.as_str(), None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn focus_terminal(webview: Webview, app: AppHandle) -> Result<(), String> {
    ensure_ui(&webview)?;
    focus_ui(&app);
    Ok(())
}

// ---------------------------------------------------------------- app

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
            bgdesk_connect,
            bgdesk_status,
            open_url,
            focus_terminal
        ])
        .setup(|app| {
            let store = ConfigStore::load(app.path().app_config_dir().ok());
            app.manage(AppState {
                config: Mutex::new(store),
                pty: Mutex::new(None),
                generation: AtomicU64::new(0),
                panel: Mutex::new(Panel::default()),
                port: Arc::new(AtomicU16::new(bgdesk::read_port())),
                refocus_on_load: Arc::new(AtomicBool::new(false)),
                status: Mutex::new(Status { state: "checking", detail: None }),
                picking: AtomicBool::new(false),
            });

            let window = WindowBuilder::new(app, "main")
                .title("Estúdio")
                .inner_size(1440.0, 900.0)
                .min_inner_size(760.0, 420.0)
                .background_color(tauri::window::Color(0x11, 0x11, 0x1b, 0xff))
                .build()?;
            let size = window.inner_size()?.to_logical::<f64>(window.scale_factor()?);
            window.add_child(
                WebviewBuilder::new(UI, WebviewUrl::App("index.html".into()))
                    .background_color(tauri::window::Color(0x11, 0x11, 0x1b, 0xff))
                    .auto_resize(),
                LogicalPosition::new(0.0, 0.0),
                size,
            )?;

            let handle = app.handle().clone();
            std::thread::Builder::new().name("bgdesk-monitor".into()).spawn(move || monitor(handle))?;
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
