//! Fronteira do catálogo: só a CLI distribuída pode preparar dados de exibição e aplicar a política.
use super::{ensure_ui, pty, AppState};
use serde_json::{json, Value};
use std::env;
use std::fs::File;
use std::io::{Read, Write};
use std::os::windows::process::CommandExt;
use std::path::{Component, Path, PathBuf, Prefix};
use std::process::{Command, Stdio};
use tauri::{AppHandle, Manager, Webview};

const RESOURCES: &str = "Não encontrei os arquivos de complementos desta versão do Desktop.";
const STORE: &str = "A pasta de preferências do Desktop não está disponível.";
const IO_ERROR: &str = "Não consegui comunicar com o catálogo de complementos.";
const BAD_REPLY: &str = "O catálogo de complementos não devolveu uma resposta válida.";
const MAX_REPLY: usize = 16 * 1024 * 1024;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn dirs(app: &AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let resources = app.path().resource_dir().ok().filter(|p| p.is_absolute()).ok_or(RESOURCES)?;
    let store = app.state::<AppState>().config.lock().map_err(|_| STORE)?
        .dir().filter(|p| p.is_absolute()).ok_or(STORE)?;
    Ok((resources, store))
}

pub(super) fn packaged(resources: &Path, name: &str) -> Result<PathBuf, String> {
    if !resources.is_absolute() { return Err(RESOURCES.into()); }
    let expected = resources.canonicalize().map_err(|_| RESOURCES)?.join("complementos").join(name);
    // O Tauri usa \\?\; algumas versões do Node (inclusive 24.14) não abrem o script principal com esse prefixo.
    let raw = expected.to_str().ok_or(RESOURCES)?;
    let path = match raw.strip_prefix(r"\\?\UNC\") {
        Some(unc) => PathBuf::from(format!(r"\\{unc}")),
        None => PathBuf::from(raw.strip_prefix(r"\\?\").unwrap_or(raw)),
    };
    if !path.is_absolute() || !path.is_file() || path.canonicalize().map_err(|_| RESOURCES)? != expected {
        return Err(RESOURCES.into());
    }
    Ok(path)
}

pub(super) fn pi_paths(app: &AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let (resources, store) = dirs(app)?;
    Ok((packaged(&resources, "preload.cjs")?, store))
}

// O setup grava o process.execPath como literal e duplica '%'. Não execute o .cmd para consultá-lo.
fn launcher_node(script: &Path) -> Option<PathBuf> {
    let mut text = String::new();
    File::open(script).ok()?.take(65537).read_to_string(&mut text).ok()?;
    if text.len() > 65536 { return None; }
    text.lines().find_map(|line| {
        let value = line.trim().strip_prefix("set \"NODE=")?.strip_suffix('"')?;
        (!value.contains('"') && !value.replace("%%", "").contains('%'))
            .then(|| PathBuf::from(value.replace("%%", "%")))
    })
}

fn disk_path(path: &Path) -> bool {
    path.is_absolute() && matches!(path.components().next(), Some(Component::Prefix(p))
        if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
}

fn path_key(path: &Path) -> PathBuf {
    let s = path.to_string_lossy().replace('/', "\\");
    PathBuf::from(s.strip_prefix(r"\\?\").unwrap_or(&s).to_lowercase())
}

fn exclude(blocked: &mut Vec<PathBuf>, project: &Path) {
    if disk_path(project) {
        blocked.push(path_key(project));
        if let Ok(real) = project.canonicalize() { blocked.push(path_key(&real)); }
    }
}

fn safe_node(path: PathBuf, blocked: &[PathBuf]) -> Option<PathBuf> {
    let allowed = |p: &Path| {
        let key = path_key(p);
        disk_path(p) && !p.components().any(|c| c == Component::ParentDir)
            && key.file_name().is_some_and(|s| s == "node.exe")
            && !blocked.iter().any(|dir| key.starts_with(dir))
    };
    if !allowed(&path) { return None; }
    let real = path.canonicalize().ok()?;
    (allowed(&real) && real.is_file()).then_some(real)
}

pub(super) fn node_exe(projects: &[PathBuf]) -> Result<PathBuf, String> {
    let mut blocked = Vec::new();
    for project in projects { exclude(&mut blocked, project); }
    let mut known: Vec<_> = pty::estudio_cmd().and_then(|p| launcher_node(&p)).into_iter().collect();
    for (var, subdir) in [("ProgramFiles", "nodejs"), ("ProgramFiles(x86)", "nodejs"), ("LOCALAPPDATA", r"Programs\nodejs")] {
        if let Some(root) = env::var_os(var) { known.push(PathBuf::from(root).join(subdir).join("node.exe")); }
    }
    if let Some(exe) = known.into_iter().find_map(|p| safe_node(p, &blocked)) { return Ok(exe); }
    // Nem a busca implícita do CreateProcess nem o PATH relativo/temporário do npm apontam para código do projeto.
    if let Ok(cwd) = env::current_dir() {
        if cwd.parent().is_some() { exclude(&mut blocked, &cwd); }
    }
    env::split_paths(&env::var_os("PATH").unwrap_or_default())
        .filter(|d| disk_path(d) && !d.components().any(|c| c.as_os_str().eq_ignore_ascii_case("node_modules")))
        .find_map(|dir| safe_node(dir.join("node.exe"), &blocked))
        .ok_or_else(|| "Não encontrei um node.exe confiável. Confira a instalação do Node.js e o setup do Estúdio.".into())
}

fn reply(bytes: &[u8], success: bool) -> Result<Value, String> {
    let mut envelope: Value = serde_json::from_slice(bytes).map_err(|_| BAD_REPLY)?;
    match envelope["ok"].as_bool() {
        Some(true) if success => envelope.get_mut("value").map(Value::take).ok_or_else(|| BAD_REPLY.into()),
        // Só a mensagem pública da CLI, nunca stderr, stdout bruto, um stack trace ou os dados da solicitação.
        Some(false) => Err(envelope["error"].as_str().filter(|s| !s.trim().is_empty() && s.len() <= 1024
            && !s.chars().any(char::is_control)).unwrap_or(BAD_REPLY).into()),
        _ => Err(BAD_REPLY.into()),
    }
}

fn run(resources: &Path, store: &Path, projects: &[PathBuf], action: &'static str, mut request: Value) -> Result<Value, String> {
    let script = packaged(resources, "cli.cjs")?;
    request["storeDir"] = Value::from(store.to_str().filter(|_| store.is_absolute()).ok_or(STORE)?);
    let input = serde_json::to_vec(&request).map_err(|_| IO_ERROR)?;
    if input.len() > 1024 * 1024 { return Err("A solicitação ao catálogo é grande demais.".into()); }
    let mut child = Command::new(node_exe(projects)?)
        .arg(script).arg(action).current_dir(resources)
        .env_remove("NODE_OPTIONS").env_remove("NODE_PATH")
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW).spawn().map_err(|_| IO_ERROR)?;
    let output = (|| -> Result<Vec<u8>, &str> {
        child.stdin.take().ok_or(IO_ERROR)?.write_all(&input).map_err(|_| IO_ERROR)?;
        let mut bytes = Vec::new();
        child.stdout.take().ok_or(IO_ERROR)?.take(MAX_REPLY as u64 + 1).read_to_end(&mut bytes).map_err(|_| IO_ERROR)?;
        if bytes.len() > MAX_REPLY { return Err("A resposta do catálogo excedeu o limite de tamanho."); }
        Ok(bytes)
    })();
    if output.is_err() { let _ = child.kill(); }
    let status = child.wait().map_err(|_| IO_ERROR)?;
    reply(&output?, status.success())
}

async fn dispatch(webview: Webview, app: AppHandle, action: &'static str, request: Value) -> Result<Value, String> {
    ensure_ui(&webview)?;
    let (resources, store) = dirs(&app)?;
    // Preview não recebe pasta; o PATH não ganha acesso a uma aba por esse caminho também.
    let mut projects: Vec<_> = app.state::<AppState>().config.lock().map_err(|_| STORE)?
        .data.tabs.iter().map(|t| PathBuf::from(&t.folder)).collect();
    for field in ["folder", "path"] {
        if let Some(dir) = request[field].as_str() { projects.push(PathBuf::from(dir)); }
    }
    tauri::async_runtime::spawn_blocking(move || run(&resources, &store, &projects, action, request))
        .await.map_err(|_| IO_ERROR)?
}

#[tauri::command]
pub(super) async fn addons_catalog(webview: Webview, app: AppHandle, folder: String) -> Result<Value, String> {
    dispatch(webview, app, "catalog", json!({"folder": folder})).await
}

#[tauri::command]
pub(super) async fn addons_choose(webview: Webview, app: AppHandle, folder: String, id: String, enabled: bool) -> Result<Value, String> {
    dispatch(webview, app, "choose", json!({"folder": folder, "id": id, "enabled": enabled})).await
}

#[tauri::command]
pub(super) async fn addons_root(webview: Webview, app: AppHandle, folder: String, path: String) -> Result<Value, String> {
    dispatch(webview, app, "root", json!({"folder": folder, "path": path})).await
}

/// Pastas deste projeto. Sem `op`, só lê; `op`: add | remove | everywhere.
#[tauri::command]
pub(super) async fn addons_folders(webview: Webview, app: AppHandle, folder: String, op: Option<String>, path: Option<String>, everywhere: Option<bool>) -> Result<Value, String> {
    let mut request = json!({"folder": folder});
    if let Some(op) = op { request["op"] = Value::from(op); }
    if let Some(path) = path { request["path"] = Value::from(path); }
    if let Some(everywhere) = everywhere { request["everywhere"] = Value::from(everywhere); }
    dispatch(webview, app, "folders", request).await
}

#[tauri::command]
pub(super) async fn addons_github_preview(webview: Webview, app: AppHandle, url: String) -> Result<Value, String> {
    dispatch(webview, app, "githubPreview", json!({"url": url})).await
}

#[tauri::command]
pub(super) async fn addons_github_install(webview: Webview, app: AppHandle, folder: String, url: String, revision: String, ids: Vec<String>) -> Result<Value, String> {
    dispatch(webview, app, "githubInstall", json!({"folder": folder, "url": url, "revision": revision, "ids": ids})).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn compiled_acl_allows_only_the_local_ui_and_no_legacy_selectors() {
        use tauri::ipc::Origin;
        let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
        let acl = context.runtime_authority_mut();
        let remote = Origin::Remote { url: "http://127.0.0.1:9999/".parse().unwrap() };
        for command in ["addons_catalog", "addons_choose", "addons_root", "addons_folders", "addons_github_preview", "addons_github_install", "addons_add"] {
            assert!(acl.resolve_access(command, "main", crate::UI, &Origin::Local).is_some(), "{command}");
            for (view, origin) in [(crate::PANEL, &Origin::Local), (crate::PANEL, &remote), (crate::UI, &remote)] {
                assert!(acl.resolve_access(command, "main", view, origin).is_none(), "{command}: {view}");
            }
        }
        for command in ["addons_list", "addons_toggle"] {
            assert!(acl.resolve_access(command, "main", crate::UI, &Origin::Local).is_none(), "{command}");
        }
    }

    #[test]
    fn resolves_a_literal_setup_path_but_never_a_relative_or_project_executable() {
        let tmp = tempfile::tempdir().unwrap();
        let good = tmp.path().join("Node % LTS").join("node.exe");
        let script = tmp.path().join("estudio.cmd");
        fs::create_dir(good.parent().unwrap()).unwrap();
        fs::write(&good, b"").unwrap();
        fs::write(&script, format!("@echo off\r\nset \"NODE={}\"\r\n", good.display().to_string().replace('%', "%%"))).unwrap();
        let configured = launcher_node(&script).unwrap();
        assert_eq!(safe_node(configured, &[]).unwrap(), good.canonicalize().unwrap());
        let mut blocked = Vec::new();
        exclude(&mut blocked, Path::new(&tmp.path().to_string_lossy().to_uppercase()));
        assert!(safe_node(good.clone(), &blocked).is_none());
        // Uma pasta de projeto pode chegar com outra grafia. Nem o caminho real, nem um candidato com '..' entram.
        blocked.clear();
        let alias = good.parent().unwrap().join("..");
        exclude(&mut blocked, &alias);
        assert!(safe_node(good, &blocked).is_none());
        assert!(safe_node(alias.join(r"Node % LTS\node.exe"), &[]).is_none());
        for path in [r".\node.exe", r"C:node.exe", r"\\host\share\node.exe"] {
            assert!(!disk_path(Path::new(path)));
        }
    }

    #[test]
    fn helper_uses_fixed_argv_private_stdin_trusted_cwd_and_bounded_output() {
        let tmp = tempfile::tempdir().unwrap();
        let resources = tmp.path().join("recursos do Estúdio");
        let store = tmp.path().join("preferências");
        fs::create_dir_all(resources.join("complementos")).unwrap();
        let cli = resources.join("complementos").join("cli.cjs");
        fs::write(&cli, r#"
const q = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
process.stderr.write('PRIVATE_STDERR');
if (q.invalid) process.stdout.write('PRIVATE_STDOUT');
else if (q.oversize) process.stdout.write(Buffer.alloc(17 * 1024 * 1024));
else if (q.fail) { process.exitCode = 1; console.log(JSON.stringify({ok:false,error:'Revisão inválida.'})); }
else console.log(JSON.stringify({ok:true,value:{argv:process.argv.slice(1),cwd:process.cwd(),q}}));
"#).unwrap();
        let folder = tmp.path().join("projeto & %X%");
        fs::create_dir(&folder).unwrap();
        let call = |data| run(&resources, &store, std::slice::from_ref(&folder), "choose", data);
        let result = call(json!({"folder": folder, "id":"privado & valor", "enabled":false})).unwrap();
        assert_eq!(result["argv"], json!([cli, "choose"]));
        assert_eq!(result["cwd"], json!(resources));
        assert_eq!(result["q"], json!({"folder": folder, "storeDir": store, "id":"privado & valor", "enabled":false}));
        // No Tauri a pasta dos recursos vem do current_exe canônico do Windows (prefixo verbatim).
        let native = run(&resources.canonicalize().unwrap(), &store, &[], "catalog", json!({})).unwrap();
        assert_eq!(path_key(Path::new(native["cwd"].as_str().unwrap())), path_key(&resources));
        assert_eq!(call(json!({"fail":true})).unwrap_err(), "Revisão inválida.");
        assert_eq!(call(json!({"invalid":true})).unwrap_err(), BAD_REPLY);
        assert!(call(json!({"oversize":true})).unwrap_err().contains("limite de tamanho"));
        assert!(packaged(&resources, "preload.cjs").is_err());
    }
}
