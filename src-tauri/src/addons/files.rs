//! Escrita de um documento por operação, sempre na mesma pasta, sem seguir links/junctions.

use std::fs::{self, File, Metadata, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Component, Path};
use tempfile::NamedTempFile;

const MAX_JSON: u64 = 8 * 1024 * 1024;

pub(super) fn normal_name(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    let device = matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$" | "CLOCK$"
    ) || ["COM", "LPT"].iter().any(|prefix| {
        stem.strip_prefix(prefix).is_some_and(|n| {
            n.len() == 1 && n.as_bytes()[0].is_ascii_digit() || matches!(n, "¹" | "²" | "³")
        })
    });
    !name.is_empty()
        && !name.ends_with([' ', '.'])
        && !device
        && !name
            .chars()
            .any(|c| c.is_control() || "<>:\"|?*".contains(c))
}

fn link(meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0
    }
    #[cfg(not(windows))]
    {
        meta.file_type().is_symlink()
    }
}

fn unsupported(path: &Path) -> String {
    format!(
        "Use uma pasta e um arquivo comuns, sem links ou pontos de reanálise: {}",
        path.display()
    )
}

// No Windows, mantenha os diretórios abertos sem compartilhar exclusão: impede trocar um
// ancestral por outra pasta/junction. Compartilhar escrita é necessário para renomear o filho.
fn inspect_dir(p: &Path, _handles: &mut Vec<File>) -> io::Result<Metadata> {
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows::Win32::Storage::FileSystem::{
            FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_LIST_DIRECTORY,
            FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE,
        };
        let f = OpenOptions::new()
            // READ_ATTRIBUTES sozinho não participa da verificação de compartilhamento do NTFS.
            .access_mode((FILE_LIST_DIRECTORY | FILE_READ_ATTRIBUTES).0)
            .share_mode((FILE_SHARE_READ | FILE_SHARE_WRITE).0)
            .custom_flags((FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT).0)
            .open(p)?;
        let meta = f.metadata()?;
        _handles.push(f);
        Ok(meta)
    }
    #[cfg(not(windows))]
    {
        fs::symlink_metadata(p)
    }
}

pub(super) fn ancestry(dir: &Path, create: bool) -> Result<Option<Vec<File>>, String> {
    if !dir.is_absolute() || dir.components().any(|c| c == Component::ParentDir) {
        return Err(unsupported(dir));
    }
    let mut handles = Vec::new();
    for p in dir.ancestors().collect::<Vec<_>>().into_iter().rev() {
        let meta = match inspect_dir(p, &mut handles) {
            Ok(m) => m,
            Err(e) if e.kind() == io::ErrorKind::NotFound && !create => return Ok(None),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                if let Err(e) = fs::create_dir(p) {
                    if e.kind() != io::ErrorKind::AlreadyExists {
                        return Err(format!("Não consegui criar a pasta {}: {e}", p.display()));
                    }
                }
                inspect_dir(p, &mut handles).map_err(|_| unsupported(p))?
            }
            Err(e) => return Err(format!("Não consegui acessar a pasta {}: {e}", p.display())),
        };
        if !meta.is_dir() || link(&meta) {
            return Err(unsupported(p));
        }
    }
    Ok(Some(handles))
}

pub(super) fn directories(dir: &Path, create: bool) -> Result<bool, String> {
    Ok(ancestry(dir, create)?.is_some())
}

fn open_file(path: &Path) -> Result<Option<File>, String> {
    let meta = match fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Não consegui verificar {}: {e}", path.display())),
    };
    if !meta.is_file() || link(&meta) {
        return Err(unsupported(path));
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows::Win32::Storage::FileSystem::{
            FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_DELETE, FILE_SHARE_READ,
        };
        options
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0)
            .share_mode((FILE_SHARE_READ | FILE_SHARE_DELETE).0);
    }
    let f = options
        .open(path)
        .map_err(|e| format!("Não consegui ler {}: {e}", path.display()))?;
    let meta = f.metadata().map_err(|_| unsupported(path))?;
    if !meta.is_file() || link(&meta) {
        return Err(unsupported(path));
    }
    Ok(Some(f))
}

pub(super) fn file(path: &Path) -> Result<Option<File>, String> {
    let Some(_dirs) = ancestry(path.parent().ok_or_else(|| unsupported(path))?, false)? else {
        return Ok(None);
    };
    open_file(path)
}

pub(super) fn text(path: &Path) -> Result<Option<String>, String> {
    file(path)?.as_ref().map(|f| contents(f, path)).transpose()
}

fn contents(f: &File, path: &Path) -> Result<String, String> {
    let mut s = String::new();
    f.take(MAX_JSON + 1)
        .read_to_string(&mut s)
        .map_err(|_| format!("Não consegui ler {} como texto UTF-8.", path.display()))?;
    if s.len() as u64 > MAX_JSON {
        return Err(format!(
            "O arquivo {} excede 8 MiB; ele não foi alterado.",
            path.display()
        ));
    }
    Ok(s)
}

pub(super) fn replace(path: &Path, original: Option<&str>, next: &str) -> Result<(), String> {
    if next.len() as u64 > MAX_JSON {
        return Err("O documento excederia 8 MiB; nada foi gravado.".into());
    }
    let parent = path.parent().ok_or_else(|| unsupported(path))?;
    let _dirs = ancestry(parent, false)?.ok_or("A pasta foi movida antes da gravação.")?;
    let failed = |e: io::Error| format!("Não consegui salvar {}: {e}", path.display());
    let mut tmp = NamedTempFile::new_in(parent).map_err(failed)?;
    tmp.write_all(next.as_bytes()).map_err(failed)?;
    tmp.as_file().sync_all().map_err(failed)?;
    let current = open_file(path)?; // impede escrita in-place entre a conferência e a troca
    if current
        .as_ref()
        .map(|f| contents(f, path))
        .transpose()?
        .as_deref()
        != original
    {
        return Err(format!(
            "{} mudou durante a operação. Atualize a lista e tente de novo.",
            path.display()
        ));
    }
    if original.is_none() {
        tmp.persist_noclobber(path).map_err(|e| failed(e.error))?;
    } else {
        // ReplaceFileW preserva as permissões de um mcp.json que já pode conter segredos alheios.
        #[cfg(windows)]
        {
            use windows::core::{HSTRING, PCWSTR};
            use windows::Win32::Storage::FileSystem::{ReplaceFileW, REPLACE_FILE_FLAGS};
            let tmp = tmp.into_temp_path();
            let to = HSTRING::from(path.as_os_str());
            let from = HSTRING::from(tmp.as_os_str());
            // SAFETY: as duas strings UTF-16 vivem até o retorno; sem backup ou ponteiros reservados.
            unsafe {
                ReplaceFileW(
                    &to,
                    &from,
                    PCWSTR::null(),
                    REPLACE_FILE_FLAGS(0),
                    None,
                    None,
                )
            }
            .map_err(|e| {
                format!(
                    "Não consegui substituir {} com segurança: {e}",
                    path.display()
                )
            })?;
        }
        #[cfg(not(windows))]
        {
            tmp.persist(path).map_err(|e| failed(e.error))?;
        }
    }
    Ok(())
}
