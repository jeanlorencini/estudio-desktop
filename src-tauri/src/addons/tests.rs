use super::*;
use serde_json::{json, Value};
use std::fs;
use tempfile::{tempdir, TempDir};

struct Workspace {
    _tmp: TempDir,
    config: PathBuf,
    a: PathBuf,
    b: PathBuf,
}
impl Workspace {
    fn new() -> Self {
        let tmp = tempdir().unwrap();
        let config = tmp.path().join("config");
        let a = tmp.path().join("Projeto A");
        let b = tmp.path().join("Projeto B");
        fs::create_dir(&a).unwrap();
        fs::create_dir(&b).unwrap();
        Self {
            _tmp: tmp,
            config,
            a,
            b,
        }
    }
    fn library(&self) -> Library {
        Library::new(Some(self.config.clone()))
    }
}
fn text(p: &Path) -> &str {
    p.to_str().unwrap()
}
fn native(p: &Path) -> PathBuf {
    p.join(".pi/mcp.json")
}
fn json_file(path: &Path) -> Value {
    serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
}
fn draft(kind: &str, name: &str, source: &str) -> Draft {
    serde_json::from_value(json!({"kind":kind,"name":name,"source":source})).unwrap()
}
fn http() -> Draft {
    draft("http", "Minha documentação", "https://example.test/mcp")
}

#[test]
fn registration_is_not_activation_and_native_mcp_state_is_per_project() {
    let ws = Workspace::new();
    let lib = ws.library();
    let (a, b) = (text(&ws.a), text(&ws.b));
    assert!(lib.list(a).unwrap().is_empty());
    assert!(Library::new(None).skill_args(a).unwrap().is_empty());
    let one = lib.add(a, http()).unwrap().remove(0);
    assert!(!one.enabled);
    assert_eq!(serde_json::to_value(&one).unwrap()["kind"], "http");
    let key = one.server.as_deref().unwrap();
    assert!(key.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_'));
    assert!(lib.add(a, http()).is_err());
    lib.toggle(a, &one.id, false).unwrap();
    assert!(!ws.a.join(".pi").exists());
    assert!(!ws.b.join(".pi").exists());
    let db = fs::read(ws.config.join("addons.json")).unwrap();
    assert!(lib.toggle(a, &one.id, true).unwrap()[0].enabled);
    assert!(!lib.list(b).unwrap()[0].enabled);
    assert!(!ws.b.join(".pi").exists());
    let raw = json_file(&native(&ws.a));
    assert_eq!(raw["mcpServers"][key]["exposure"], "direct");
    assert_eq!(raw["mcpServers"][key]["url"], one.source);
    assert_eq!(db, fs::read(ws.config.join("addons.json")).unwrap());
    let restart = ws.library();
    assert!(restart.list(a).unwrap()[0].enabled);
    restart.toggle(b, &one.id, true).unwrap();
    assert!(!restart.toggle(a, &one.id, false).unwrap()[0].enabled);
    assert_eq!(
        json_file(&native(&ws.a))["mcpServers"][key]["enabled"],
        false
    );
    assert!(restart.list(b).unwrap()[0].enabled);
}

#[test]
fn stdio_changes_only_our_exact_definition_and_preserves_unrelated_bytes() {
    let ws = Workspace::new();
    let lib = ws.library();
    let a = text(&ws.a);
    let path = native(&ws.a);
    fs::create_dir(path.parent().unwrap()).unwrap();
    let unrelated = "\"other\": {\"command\":\"node\", \"custom\":123456789012345678901234567890}";
    let original = format!(
        "\u{feff}{{\r\n \"outside\": [ 1, 2 ], \"mcpServers\": {{ {unrelated} }}\r\n}}\r\n"
    );
    fs::write(&path, &original).unwrap();
    let mut spec = draft("stdio", "Ler arquivos", "npx");
    spec.args = vec![
        "-y".into(),
        "@example/server".into(),
        "pasta com espaços".into(),
    ];
    let one = lib.add(a, spec).unwrap().remove(0);
    let key = one.server.as_deref().unwrap();
    assert_eq!(lib.list(a).unwrap().len(), 1);
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
    lib.toggle(a, &one.id, true).unwrap();
    let after = fs::read_to_string(&path).unwrap();
    assert!(after.starts_with("\u{feff}{\r\n \"outside\": [ 1, 2 ]"));
    assert!(after.contains(unrelated));
    let installed: Value = serde_json::from_str(after.trim_start_matches('\u{feff}')).unwrap();
    let own = &installed["mcpServers"][key];
    assert_eq!(
        own["args"],
        json!(["-y", "@example/server", "pasta com espaços"])
    );
    let prefix_only = json!({"command":"different"});
    let mut different = own.clone();
    different["command"] = "different".into();
    let mut extra = own.clone();
    extra["headers"] = json!({"X-Custom":"example"});
    let mut no_id = own.clone();
    no_id.as_object_mut().unwrap().remove("x-estudio-addon-id");
    let mut other_id = own.clone();
    other_id["x-estudio-addon-id"] = "different".into();
    let alias = key.replace('_', "-");
    for (k, value) in [
        (key, prefix_only),
        (key, different),
        (key, extra),
        (key, no_id),
        (key, other_id),
        (alias.as_str(), own.clone()),
    ] {
        let external = json!({"mcpServers":{(k):value}}).to_string();
        fs::write(&path, &external).unwrap();
        let item = lib.list(a).unwrap().remove(0);
        assert!(item.problem && item.detail.contains("Conflito"));
        for on in [true, false] {
            assert!(lib.toggle(a, &one.id, on).is_err());
        }
        assert_eq!(fs::read_to_string(&path).unwrap(), external);
    }
}

#[test]
fn invalid_or_racing_documents_are_never_reinitialized() {
    let ws = Workspace::new();
    let lib = ws.library();
    let a = text(&ws.a);
    let path = native(&ws.a);
    fs::create_dir(path.parent().unwrap()).unwrap();
    fs::write(&path, "invalid already").unwrap();
    let id = lib.add(a, http()).unwrap().remove(0).id;
    for raw in [
        "invalid already",
        "[]",
        "null",
        r#"{"mcpServers":null}"#,
        r#"{"mcpServers":[],"other":1}"#,
        r#"{"mcpServers":{},"mcpServers":{}}"#,
        r#"{"mcpServers":{"a":{},"a":{}}}"#,
        r#"{"mcpServers":{"a":null}}"#,
    ] {
        fs::write(&path, raw).unwrap();
        assert!(lib.toggle(a, &id, true).is_err());
        assert!(lib.list(a).unwrap()[0].detail.contains("inválido"));
        assert!(lib.skill_args(a).unwrap().is_empty());
        assert_eq!(fs::read_to_string(&path).unwrap(), raw);
    }
    fs::write(&path, "newer").unwrap();
    for stale in [None, Some("older")] {
        assert!(files::replace(&path, stale, "replaced").is_err());
    }
    assert_eq!(fs::read_to_string(&path).unwrap(), "newer");
    let db = ws.config.join("addons.json");
    fs::write(&db, "broken library").unwrap();
    assert!(lib.add(a, http()).is_err());
    assert_eq!(fs::read_to_string(&db).unwrap(), "broken library");
}

#[test]
fn import_rejects_invalid_urls_credentials_and_inline_commands_before_persisting() {
    let ws = Workspace::new();
    let lib = ws.library();
    let a = text(&ws.a);
    for url in [
        "",
        "not a URL",
        "file:///local",
        "ftp://host/mcp",
        "https://@host/x",
        "https://user@host/x",
        "https://user:sample@host/x",
        "https://host/x?access_token=sample",
        "https://host/x#sample",
        "https://host/x?",
        "https://host/token/sample",
        "https://host/\npath",
        "https:///path",
        r"https:\\host\mcp",
    ] {
        assert!(lib.add(a, draft("http", "API", url)).is_err());
    }
    assert!(lib
        .add(a, draft("http", " ", "https://example.test"))
        .is_err());
    assert!(lib.add(a, draft("stdio", "API", "npx -y server")).is_err());
    for arg in [
        "--api-key=sample",
        "--token",
        "Authorization: Bearer sample",
        "BAD_PASSWORD=sample",
        "https://user:sample@host/mcp",
    ] {
        let mut d = draft("stdio", "API", "node");
        d.args.push(arg.into());
        assert!(lib.add(a, d).is_err());
    }
    assert!(serde_json::from_value::<Draft>(
        json!({"kind":"http","name":"API","source":"https://example.test/","headers":{}})
    )
    .is_err());
    assert!(!ws.config.exists());
    let d = draft("http", "Local", "http://127.0.0.1:3000/mcp");
    lib.add(a, d).unwrap();
    assert!(!native(&ws.a).exists());
}

#[cfg(windows)]
fn create_skill(path: &Path, name: &str) {
    fs::create_dir_all(path).unwrap();
    fs::write(path.join("SKILL.md"), format!("---\r\ndescription: >-\r\n  Uma descrição\r\n  útil.\r\nname: '{name}'\r\n---\r\n# Uso\r\n")).unwrap();
}

#[cfg(windows)]
#[test]
fn skills_are_explicit_files_revalidated_on_launch_and_can_be_disabled_after_a_move() {
    let ws = Workspace::new();
    let lib = ws.library();
    let (a, b) = (text(&ws.a), text(&ws.b));
    let folder = ws._tmp.path().join("Minhas skills").join("Ação 日本");
    let nested = folder.join("nested");
    create_skill(&nested, "same-name");
    assert!(lib.add(a, draft("skill", "", text(&folder))).is_err()); // não procura nos filhos
    fs::write(
        folder.join("SKILL.md"),
        "# Só um markdown\nname: not-frontmatter\n",
    )
    .unwrap();
    assert!(lib.add(a, draft("skill", "", text(&folder))).is_err());
    fs::write(
        folder.join("SKILL.md"),
        "---\nmetadata:\n  name: nested\ndescription: test\n---\n",
    )
    .unwrap();
    assert!(lib.add(a, draft("skill", "", text(&folder))).is_err());
    create_skill(&folder, "same-name");
    let one = lib
        .add(a, draft("skill", "", text(&folder)))
        .unwrap()
        .remove(0);
    assert_eq!(one.name, "same-name");
    assert_eq!(one.detail, "Uma descrição útil.");
    assert!(one.server.is_none() && !one.enabled);
    assert!(lib.skill_args(a).unwrap().is_empty());
    assert!(lib
        .add(a, draft("skill", "Outro rótulo", text(&folder)))
        .is_err());
    lib.toggle(a, &one.id, true).unwrap();
    let spelling = format!("{}/", a.replace('\\', "/").to_lowercase());
    let restart = ws.library();
    let expected = vec![
        "--skill".to_owned(),
        text(&folder.join("SKILL.md")).to_owned(),
    ];
    assert_eq!(restart.skill_args(&spelling).unwrap(), expected);
    assert!(restart.skill_args(b).unwrap().is_empty());
    let two = restart
        .add(a, draft("skill", "Outra", text(&nested)))
        .unwrap()
        .into_iter()
        .find(|i| i.name == "Outra")
        .unwrap();
    assert!(restart.toggle(a, &two.id, true).is_err());
    fs::create_dir(ws.a.join(".pi")).unwrap();
    fs::write(native(&ws.a), "invalid external MCP").unwrap();
    assert_eq!(restart.skill_args(a).unwrap(), expected);
    fs::rename(&folder, ws._tmp.path().join("movida")).unwrap();
    assert!(restart.skill_args(a).unwrap().is_empty());
    let row = restart
        .list(a)
        .unwrap()
        .into_iter()
        .find(|i| i.id == one.id)
        .unwrap();
    assert!(row.enabled && row.detail.contains("SKILL.md"));
    assert!(restart.toggle(a, &one.id, true).is_err());
    restart.toggle(a, &one.id, false).unwrap();
    assert!(
        !restart
            .list(a)
            .unwrap()
            .into_iter()
            .find(|i| i.id == one.id)
            .unwrap()
            .enabled
    );
}

#[cfg(windows)]
#[test]
fn a_tampered_persisted_skill_path_never_reaches_the_cmd_line() {
    let ws = Workspace::new();
    let lib = ws.library();
    let a = text(&ws.a);
    let safe = ws._tmp.path().join("safe");
    let unsafe_path = ws._tmp.path().join("%literal%");
    create_skill(&safe, "safe");
    create_skill(&unsafe_path, "unsafe");
    assert!(lib.add(a, draft("skill", "", text(&unsafe_path))).is_err());
    let id = lib
        .add(a, draft("skill", "", text(&safe)))
        .unwrap()
        .remove(0)
        .id;
    lib.toggle(a, &id, true).unwrap();
    let db = ws.config.join("addons.json");
    let mut data = json_file(&db);
    for path in [
        text(&unsafe_path),
        r"\\?\C:\safe",
        r"\\host\share\skill",
        r"..\relative",
    ] {
        data["items"][&id]["source"] = path.into();
        fs::write(&db, data.to_string()).unwrap();
        let restart = ws.library();
        assert!(restart.skill_args(a).unwrap().is_empty());
        assert!(restart.toggle(a, &id, true).is_err());
        assert!(restart.list(a).unwrap()[0].enabled);
    }
    assert!(!lib.toggle(a, &id, false).unwrap()[0].enabled);
}

#[cfg(windows)]
#[test]
fn project_directory_is_pinned_without_preventing_atomic_changes_inside_it() {
    let ws = Workspace::new();
    let pinned = files::ancestry(&ws.a, false).unwrap().unwrap();
    let moved = ws._tmp.path().join("renamed");
    assert!(fs::rename(&ws.a, &moved).is_err());
    let path = ws.a.join("example.json");
    files::replace(&path, None, "{}").unwrap();
    files::replace(&path, Some("{}"), "{\"value\":1}").unwrap();
    drop(pinned);
    fs::rename(&ws.a, moved).unwrap();
}

#[test]
fn refuses_linked_project_directory_and_files_including_dangling_links() {
    #[cfg(unix)]
    use std::os::unix::fs::{symlink as symlink_dir, symlink as symlink_file};
    #[cfg(windows)]
    use std::os::windows::fs::{symlink_dir, symlink_file};
    let ws = Workspace::new();
    let lib = ws.library();
    let a = text(&ws.a);
    let id = lib.add(a, http()).unwrap().remove(0).id;
    let pi = ws.a.join(".pi");
    let target = ws.b.join("mcp.json");
    fs::write(&target, "{}").unwrap();
    if let Err(e) = symlink_dir(&ws.b, &pi) {
        // Windows sem o privilégio de criar symlinks (Developer Mode desabilitado).
        if cfg!(windows) && e.raw_os_error() == Some(1314) {
            return;
        }
        panic!("{e}");
    }
    assert!(lib.toggle(a, &id, true).is_err());
    assert_eq!(fs::read_to_string(&target).unwrap(), "{}");
    #[cfg(windows)]
    fs::remove_dir(&pi).unwrap();
    #[cfg(unix)]
    fs::remove_file(&pi).unwrap();
    fs::create_dir(&pi).unwrap();
    let link = native(&ws.a);
    symlink_file(&target, &link).unwrap();
    assert!(lib.toggle(a, &id, true).is_err());
    assert_eq!(fs::read_to_string(&target).unwrap(), "{}");
    fs::remove_file(&target).unwrap();
    assert!(lib.toggle(a, &id, true).is_err());
    assert!(fs::symlink_metadata(&link)
        .unwrap()
        .file_type()
        .is_symlink());
    assert!(!target.exists());
}
