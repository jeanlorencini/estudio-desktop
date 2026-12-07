//! Terminal manual. O id pertence ao projeto; trocar o chat não altera este mapa.
use super::{end_session, ensure_ui, procs, pty, AppState, UI};
use serde::Serialize;
use std::path::Path;
use std::sync::atomic::Ordering;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, EventTarget, Manager, State, Webview};

#[derive(Clone, Serialize)]
struct ShellExit {
    project: String,
    generation: u64,
    code: Option<u32>,
}

fn valid_project(id: &str) -> bool {
    id.strip_prefix('p')
        .is_some_and(|n| !n.is_empty() && n.len() <= 16 && n.bytes().all(|b| b.is_ascii_digit()))
}

#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
pub fn shell_start(
    webview: Webview,
    app: AppHandle,
    project: String,
    folder: String,
    generation: u64,
    cols: u16,
    rows: u16,
    on_data: Channel<InvokeResponseBody>,
) -> Result<(), String> {
    ensure_ui(&webview)?;
    if !valid_project(&project) {
        return Err("Não encontrei o projeto do terminal.".into());
    }
    let folder = Path::new(&folder);
    if !folder.is_absolute() || !folder.is_dir() {
        return Err("A pasta do projeto não está disponível. Abra uma pasta válida.".into());
    }
    let state = app.state::<AppState>();
    let mut shells = state.shells.lock().map_err(|_| "Terminal indisponível.")?;
    if state.closing.load(Ordering::SeqCst) {
        return Err("O Estúdio está fechando.".into());
    }
    if shells
        .get(&project)
        .is_some_and(|s| s.alive.load(Ordering::SeqCst))
    {
        return Err("O terminal deste projeto já está aberto.".into());
    }
    let (app_exit, project_exit) = (app.clone(), project.clone());
    let session = pty::spawn_shell(
        generation,
        folder,
        cols,
        rows,
        move |bytes| {
            let _ = on_data.send(InvokeResponseBody::Raw(bytes));
        },
        move |code| {
            let event = ShellExit {
                project: project_exit,
                generation,
                code,
            };
            let _ = app_exit.emit_to(EventTarget::webview(UI), "shell-exit", event);
        },
    )?;
    if let Some(old) = shells.insert(project, session) {
        end_session(old);
    }
    Ok(())
}

#[tauri::command(async)]
pub fn shell_write(
    webview: Webview,
    state: State<'_, AppState>,
    project: String,
    generation: u64,
    data: String,
) -> Result<(), String> {
    ensure_ui(&webview)?;
    let mut shells = state.shells.lock().map_err(|_| "Terminal indisponível.")?;
    if let Some(s) = shells
        .get_mut(&project)
        .filter(|s| s.generation == generation && s.alive.load(Ordering::SeqCst))
    {
        s.write(data.as_bytes()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command(async)]
pub fn shell_resize(
    webview: Webview,
    state: State<'_, AppState>,
    project: String,
    generation: u64,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    ensure_ui(&webview)?;
    let shells = state.shells.lock().map_err(|_| "Terminal indisponível.")?;
    if let Some(s) = shells
        .get(&project)
        .filter(|s| s.generation == generation && s.alive.load(Ordering::SeqCst))
    {
        s.resize(cols.max(10), rows.max(2));
    }
    Ok(())
}

#[tauri::command(async)]
pub fn shell_close(
    webview: Webview,
    state: State<'_, AppState>,
    project: String,
) -> Result<(), String> {
    ensure_ui(&webview)?;
    let old = state
        .shells
        .lock()
        .map_err(|_| "Terminal indisponível.")?
        .remove(&project);
    if let Some(old) = old {
        end_session(old);
    }
    Ok(())
}

/// Nome que o usuário reconhece: `node (vite)` em vez de só `node`.
fn process_label(p: &procs::Proc) -> Option<String> {
    if matches!(p.name.as_str(), "conhost.exe" | "openconsole.exe") {
        return None;
    }
    let name = p.name.trim_end_matches(".exe").to_string();
    if name != "node" {
        return Some(name);
    }
    let args = procs::command_line(p.pid).map(|c| procs::argv(&c)).unwrap_or_default();
    let script = args
        .iter()
        .skip(1)
        .find(|a| !a.starts_with('-'))
        .and_then(|a| Path::new(a).file_stem().map(|s| s.to_string_lossy().into_owned()));
    Some(match script {
        Some(s) => format!("node ({s})"),
        None => name,
    })
}

/// Comandos rodando dentro do terminal do projeto (filhos do shell). Vazio: só o prompt esperando.
#[tauri::command(async)]
pub fn shell_activity(webview: Webview, state: State<'_, AppState>, project: String) -> Result<Vec<String>, String> {
    ensure_ui(&webview)?;
    let pid = {
        let shells = state.shells.lock().map_err(|_| "Terminal indisponível.")?;
        shells.get(&project).filter(|s| s.alive.load(Ordering::SeqCst)).and_then(|s| s.pid)
    };
    let Some((pid, ctime)) = pid.and_then(|p| procs::creation_time(p).map(|c| (p, c))) else {
        return Ok(Vec::new());
    };
    let mut names = Vec::new();
    for (p, _) in procs::descendants(&procs::snapshot(), pid, ctime) {
        if let Some(label) = process_label(&p) {
            if !names.contains(&label) && names.len() < 4 {
                names.push(label);
            }
        }
    }
    Ok(names)
}

/// Texto da área de transferência, para colar com o botão direito como no Windows Terminal.
#[tauri::command(async)]
pub fn clipboard_text(webview: Webview) -> Result<String, String> {
    ensure_ui(&webview)?;
    read_clipboard_text().ok_or_else(|| "A área de transferência não tem texto.".into())
}

fn read_clipboard_text() -> Option<String> {
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::DataExchange::{CloseClipboard, GetClipboardData, OpenClipboard};
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
    const CF_UNICODETEXT: u32 = 13;
    struct Open;
    impl Drop for Open {
        fn drop(&mut self) {
            unsafe {
                let _ = CloseClipboard();
            }
        }
    }
    // Outro programa pode estar com a área de transferência aberta por um instante.
    let mut opened = None;
    for _ in 0..10 {
        if unsafe { OpenClipboard(None) }.is_ok() {
            opened = Some(Open);
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    let _open = opened?;
    unsafe {
        let handle = GetClipboardData(CF_UNICODETEXT).ok()?;
        let global = HGLOBAL(handle.0);
        let ptr = GlobalLock(global) as *const u16;
        if ptr.is_null() {
            return None;
        }
        let max = GlobalSize(global) / 2;
        let units = std::slice::from_raw_parts(ptr, max);
        let len = units.iter().position(|&c| c == 0).unwrap_or(max);
        let text = String::from_utf16_lossy(&units[..len]);
        let _ = GlobalUnlock(global);
        Some(text).filter(|t| !t.is_empty())
    }
}

#[cfg(test)]
mod tests {
    use super::valid_project;

    #[test]
    fn accepts_only_project_keys() {
        assert!(valid_project("p1"));
        for id in ["p", "p0/1", "t1", "p-1", "p12345678901234567", "p１"] {
            assert!(!valid_project(id), "{id}");
        }
    }
}
