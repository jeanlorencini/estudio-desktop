//! Installer-only path. Never launch BgDesk, edit another MCP client or replace a shared installation.
use serde::Deserialize;
use serde_json::{value::RawValue, Value};
use sha2::{Digest, Sha256};
use std::ffi::OsString;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use tempfile::{Builder, NamedTempFile};

const BINARIES: [&str; 4] = ["bgdesk.exe", "bgdesk.dll", "bgdeskw.exe", "bgdeskw.dll"];
// Official win-x64 v2.0.0, and that release with Jean's End session build of the host.
const STOCK: [&str; 4] = [
    "c50403136310f31f1bf16a2b793107e84029bd5ef3ccdd69e32092303de785c6",
    "213869f4c4f8454af710f7b0f6e277d80b35052aee557f227ee8de58fc3c6885",
    "a8150b3ad32e6d2fdbff895143dc4c678811d15162107ea3e4310fe986caad5e",
    "00ce352b0ebbf60cefd89901cc03b793e8c413bdd0d32e85755abc87c53c8baa",
];
const END_SESSION: &str = "6277e9be45355479db6f69d8678e4a05fc4fc058ec236efbc3a19f2e86747d61";
const INCOMPATIBLE: &str = "A pasta do BgDesk contém outra versão ou está incompleta. Nada nela foi alterado. Confira a instalação antes de repetir.";
const PROFILE: &str = "Não consegui adicionar a ferramenta ao perfil. A configuração foi preservada. Confira o mcp.json do Estúdio e repita a instalação.";

type Result<T> = std::result::Result<T, &'static str>;

fn absolute(value: Option<OsString>) -> Result<PathBuf> {
    value
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .ok_or("O instalador precisa de caminhos absolutos do usuário atual.")
}

pub fn from_installer(bundle: Option<OsString>) -> Result<String> {
    let local = absolute(std::env::var_os("LOCALAPPDATA"))?;
    let home = absolute(std::env::var_os("USERPROFILE"))?;
    install(&local, &home, &absolute(bundle)?)
}

fn fingerprint(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Build {
    Bundled,
    Legacy,
}

fn identify(dir: &Path, bundled: &[String; 4]) -> Option<Build> {
    let files = [
        "coreclr.dll",
        "hostfxr.dll",
        "System.Windows.Forms.dll",
        "bgdesk.runtimeconfig.json",
        "bgdesk.deps.json",
        "bgdeskw.runtimeconfig.json",
        "bgdeskw.deps.json",
    ];
    if !files.iter().all(|f| dir.join(f).is_file()) {
        return None;
    }
    let mut current = Vec::new();
    for name in BINARIES {
        let data = fs::read(dir.join(name)).ok()?;
        current.push(fingerprint(&data));
    }
    if current.as_slice() == bundled {
        Some(Build::Bundled)
    } else if current[..3] == STOCK[..3] && (current[3] == STOCK[3] || current[3] == END_SESSION) {
        Some(Build::Legacy)
    } else {
        None
    }
}

fn copy_tree(from: &Path, to: &Path) -> io::Result<()> {
    for entry in fs::read_dir(from)? {
        let e = entry?;
        let dest = to.join(e.file_name());
        let ty = e.file_type()?;
        if ty.is_dir() {
            fs::create_dir(&dest)?;
            copy_tree(&e.path(), &dest)?;
        } else if ty.is_file() {
            fs::copy(e.path(), dest)?;
        } else {
            return Err(io::Error::other("Entrada inesperada no componente"));
        }
    }
    Ok(())
}

fn install(local: &Path, home: &Path, bundle: &Path) -> Result<String> {
    let root = local.join("Programs");
    let dest = root.join("BgDesk");
    let manifest = fs::read(bundle.join("fingerprint.json"))
        .map_err(|_| "Instalador incompleto: falta a identificação do BgDesk.")?;
    let hashes: [String; 4] = serde_json::from_slice(&manifest)
        .map_err(|_| "Identificação do BgDesk inválida neste instalador.")?;
    let reused = dest.try_exists().map_err(|_| INCOMPATIBLE)?;
    let action = if reused {
        match identify(&dest, &hashes).ok_or(INCOMPATIBLE)? {
            Build::Bundled => "BgDesk existente reutilizado.",
            Build::Legacy => "BgDesk existente reutilizado, sem interromper sessões. O painel continua usando a compatibilidade com essa versão.",
        }
    } else {
        let failed = "Não consegui instalar o BgDesk. Confira espaço livre e permissão na pasta de programas do usuário e tente novamente.";
        fs::create_dir_all(&root).map_err(|_| failed)?;
        let tmp = Builder::new()
            .prefix(".estudio-bgdesk-")
            .tempdir_in(&root)
            .map_err(|_| failed)?;
        copy_tree(&bundle.join("payload"), tmp.path()).map_err(|_| failed)?;
        if identify(tmp.path(), &hashes) != Some(Build::Bundled) {
            return Err("O componente no instalador está incompleto. A instalação existente foi preservada.");
        }
        // Windows does not replace an existing directory. A racing install cannot be overwritten.
        fs::rename(tmp.path(), &dest).map_err(|_| failed)?;
        "BgDesk instalado."
    };
    let mcp = home.join(".pi-estudio/agent/mcp.json");
    let status = register(&mcp, &dest.join("bgdesk.exe"))?;
    if reused {
        return Ok(format!("{action} {status}"));
    }
    Ok(format!("{action} {status}\n\nSe as sessões de fundo ainda não estiverem habilitadas, execute uma vez no PowerShell como administrador:\n& \"$env:LOCALAPPDATA\\Programs\\BgDesk\\bgdesk.exe\" enable\nNo primeiro uso o Windows pede a senha da conta, não o PIN."))
}

#[derive(Deserialize)]
struct Config<'a> {
    #[serde(borrow, rename = "mcpServers")]
    servers: Option<&'a RawValue>,
}

fn register(path: &Path, exe: &Path) -> Result<&'static str> {
    let text =
        match fs::read_to_string(path) {
            Ok(text) => text,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(
                "Ao preparar o perfil com npm.cmd run setup, ele será configurado automaticamente.",
            ),
            Err(_) => return Err(PROFILE),
        };
    let json = text.trim_start_matches('\u{feff}').trim_start();
    let cfg: Config = serde_json::from_str(json).map_err(|_| PROFILE)?;
    if !json.starts_with('{') {
        return Err(PROFILE);
    }
    let obj = cfg.servers.map_or(json, RawValue::get);
    // Preserve the original bytes of every other setting, including large JSON numbers.
    let members: std::collections::HashMap<&str, &RawValue> =
        serde_json::from_str(obj).map_err(|_| PROFILE)?;
    if cfg.servers.is_none() && members.contains_key("mcpServers") {
        return Err(PROFILE);
    }
    if cfg.servers.is_some() && members.contains_key("bgdesk") {
        return Ok("A entrada BgDesk existente no perfil não foi alterada.");
    }
    let mut spec: Value = serde_json::from_str(include_str!("../../components/bgdesk/server.json"))
        .expect("valid versioned MCP defaults");
    spec["command"] = Value::String(exe.to_str().ok_or(PROFILE)?.to_owned());
    let entry = format!("\"bgdesk\":{spec}");
    let mut insert = if cfg.servers.is_none() {
        format!("\"mcpServers\":{{{entry}}}")
    } else {
        entry
    };
    if !members.is_empty() {
        insert.push(',');
    }
    let at = (obj.as_ptr() as usize - text.as_ptr() as usize) + 1;
    let mut tmp = NamedTempFile::new_in(path.parent().ok_or(PROFILE)?).map_err(|_| PROFILE)?;
    write!(tmp, "{}{}{}", &text[..at], insert, &text[at..]).map_err(|_| PROFILE)?;
    tmp.as_file().sync_all().map_err(|_| PROFILE)?;
    if fs::read_to_string(path).map_err(|_| PROFILE)? != text {
        return Err(PROFILE);
    }
    // ReplaceFileW keeps the original file's ACL (personal MCP configs can contain secrets).
    let tmp_path = tmp.into_temp_path();
    let from = windows::core::HSTRING::from(tmp_path.as_os_str());
    let to = windows::core::HSTRING::from(path.as_os_str());
    use windows::Win32::Storage::FileSystem::{ReplaceFileW, REPLACE_FILE_FLAGS};
    // SAFETY: both UTF-16 paths live for the call; no backup or reserved pointers are supplied.
    unsafe {
        ReplaceFileW(
            &to,
            &from,
            windows::core::PCWSTR::null(),
            REPLACE_FILE_FLAGS(0),
            None,
            None,
        )
    }
    .map_err(|_| PROFILE)?;
    Ok("Ferramenta adicionada ao perfil. Abra uma nova aba do Estúdio para usá-la.")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_profile_bytes_and_existing_override() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("mcp.json");
        let exe = Path::new(r"C:\Pasta com espaços\bgdesk.exe");
        let rest = "\n \"custom\":{\"amount\":12345678901234567890001}}}";
        fs::write(&p, format!("\u{feff}{{\"mcpServers\":{{{rest}")).unwrap();
        register(&p, exe).unwrap();
        let after = fs::read_to_string(&p).unwrap();
        assert!(after.ends_with(rest));
        assert!(after.contains("\"timeout\":330"));
        register(&p, exe).unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), after);
        for unsupported in [
            "not json",
            "[]",
            r#"{"mcpServers":null}"#,
            r#"{"mcpServers":[]}"#,
        ] {
            fs::write(&p, unsupported).unwrap();
            assert!(register(&p, exe).is_err());
            assert_eq!(fs::read_to_string(&p).unwrap(), unsupported);
        }
    }

    #[test]
    fn clean_reuse_skip_partial_and_defer_profile() {
        let tmp = tempfile::tempdir().unwrap();
        let bundle = tmp.path().join("bundle");
        let payload = bundle.join("payload");
        fs::create_dir_all(&payload).unwrap();
        for f in BINARIES.into_iter().chain([
            "coreclr.dll",
            "hostfxr.dll",
            "System.Windows.Forms.dll",
            "bgdesk.runtimeconfig.json",
            "bgdesk.deps.json",
            "bgdeskw.runtimeconfig.json",
            "bgdeskw.deps.json",
        ]) {
            fs::write(payload.join(f), f).unwrap();
        }
        let hashes = BINARIES.map(|s| fingerprint(s.as_bytes()));
        fs::write(
            bundle.join("fingerprint.json"),
            serde_json::to_vec(&hashes).unwrap(),
        )
        .unwrap();
        let local = tmp.path().join("Local");
        let home = tmp.path().join("User");
        assert!(install(&local, &home, &bundle)
            .unwrap()
            .contains("instalado"));
        assert!(!home.exists());
        fs::remove_dir_all(payload).unwrap();
        assert!(install(&local, &home, &bundle)
            .unwrap()
            .contains("reutilizado"));
        let file = local.join("Programs/BgDesk/bgdeskw.dll");
        fs::write(&file, "custom").unwrap();
        assert_eq!(install(&local, &home, &bundle), Err(INCOMPATIBLE));
        assert_eq!(fs::read(file).unwrap(), b"custom");
    }
}
