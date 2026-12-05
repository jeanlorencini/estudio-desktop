//! Projetos recentes com o título da última conversa de cada um, lido como o OhMyGame lê
//! (`conversation-cache.js`): só 64 KB do começo e 64 KB do fim do `.jsonl`, nunca o arquivo
//! inteiro (as conversas reais chegam a dezenas de MB). Só leitura em `.pi-estudio`.

use serde::Serialize;
use serde_json::Value;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const SAMPLE: u64 = 64 * 1024;
const TITLE_MAX: usize = 90;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecentInfo {
    pub folder: String,
    pub name: String,
    pub exists: bool,
    /// Nome dado com /name, ou a primeira mensagem da conversa.
    pub title: Option<String>,
    /// Última gravação da conversa (ms desde 1970).
    pub last_ms: Option<u64>,
}

/// Pasta de sessões do pi para um projeto, calculada como o pi faz
/// (`--<caminho sem a barra inicial, com / \ : trocados por ->--`).
pub fn sessions_dir(folder: &str) -> Option<PathBuf> {
    let home = std::env::var_os("USERPROFILE").map(PathBuf::from).filter(|p| p.is_absolute())?;
    Some(sessions_dir_in(&home, folder))
}

fn sessions_dir_in(home: &Path, folder: &str) -> PathBuf {
    let trimmed = folder.trim_start_matches(['/', '\\']).trim_end_matches(['/', '\\']);
    let safe: String = trimmed.chars().map(|c| if matches!(c, '/' | '\\' | ':') { '-' } else { c }).collect();
    home.join(".pi-estudio").join("agent").join("sessions").join(format!("--{safe}--"))
}

fn newest_session(dir: &Path) -> Option<(PathBuf, u64)> {
    std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter(|e| e.path().extension().map(|x| x == "jsonl").unwrap_or(false))
        .filter_map(|e| {
            let m = e.metadata().ok()?.modified().ok()?;
            Some((e.path(), m.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64))
        })
        .max_by_key(|(_, t)| *t)
}

fn read_range(f: &mut std::fs::File, start: u64, len: u64) -> Vec<u8> {
    let mut buf = Vec::new();
    if f.seek(SeekFrom::Start(start)).is_ok() {
        let _ = f.take(len).read_to_end(&mut buf);
    }
    buf
}

fn clean(text: &str) -> Option<String> {
    // A extensão de contexto do estúdio cola um bloco <editor-context> na mensagem: não é o título.
    let text = text.split("<editor-context>").next().unwrap_or(text);
    let one: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.is_empty() {
        return None;
    }
    let mut out: String = one.chars().take(TITLE_MAX).collect();
    if one.chars().count() > TITLE_MAX {
        out.push('…');
    }
    Some(out)
}

fn message_text(v: &Value) -> Option<String> {
    match &v["message"]["content"] {
        Value::String(s) => Some(s.clone()),
        Value::Array(blocks) => {
            let t: Vec<&str> = blocks.iter().filter(|b| b["type"] == "text").filter_map(|b| b["text"].as_str()).collect();
            (!t.is_empty()).then(|| t.join(" "))
        }
        _ => None,
    }
}

/// Título da conversa: o `/name` mais recente (no fim do arquivo) ou a primeira mensagem do usuário
/// (no começo). Linhas cortadas pelas bordas das amostras são ignoradas.
pub fn conversation_title(file: &Path) -> Option<String> {
    let mut f = std::fs::File::open(file).ok()?;
    let size = f.metadata().ok()?.len();
    let tail_start = size.saturating_sub(SAMPLE);
    let tail = read_range(&mut f, tail_start, SAMPLE);
    let tail_text = String::from_utf8_lossy(&tail);
    let mut lines: Vec<&str> = tail_text.lines().collect();
    if tail_start > 0 && !lines.is_empty() {
        lines.remove(0);
    }
    for line in lines.iter().rev() {
        if !line.contains("\"session_info\"") {
            continue;
        }
        if let Ok(v) = serde_json::from_str::<Value>(line) {
            if v["type"] == "session_info" {
                // Nome vazio é um "limpar nome" explícito: cai para a primeira mensagem.
                if let Some(n) = v["name"].as_str().and_then(clean) {
                    return Some(n);
                }
                break;
            }
        }
    }
    let head = read_range(&mut f, 0, SAMPLE.min(size));
    let head_text = String::from_utf8_lossy(&head);
    let complete = if size > SAMPLE { head_text.rsplit_once('\n').map(|(a, _)| a).unwrap_or("") } else { &head_text };
    for line in complete.lines() {
        if !line.contains("\"user\"") {
            continue;
        }
        if let Ok(v) = serde_json::from_str::<Value>(line) {
            if v["type"] == "message" && v["message"]["role"] == "user" {
                return message_text(&v).as_deref().and_then(clean);
            }
        }
    }
    None
}

pub fn info(folder: &str) -> RecentInfo {
    let name = Path::new(folder).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| folder.to_string());
    let newest = sessions_dir(folder).and_then(|d| newest_session(&d));
    RecentInfo {
        folder: folder.to_string(),
        name,
        exists: Path::new(folder).is_dir(),
        title: newest.as_ref().and_then(|(p, _)| conversation_title(p)),
        last_ms: newest.map(|(_, t)| t),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_dir_like_pi() {
        assert_eq!(
            sessions_dir_in(Path::new(r"C:\Users\x"), r"E:\projetos\tv\app"),
            PathBuf::from(r"C:\Users\x\.pi-estudio\agent\sessions\--E--projetos-meu-app--")
        );
    }

    #[test]
    fn title_from_name_or_first_message() {
        let dir = std::env::temp_dir().join(format!("estudio-titulo-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("a.jsonl");
        let header = r#"{"type":"session","version":3,"id":"x","cwd":"E:\\p"}"#;
        let user = r#"{"type":"message","message":{"role":"user","content":[{"type":"text","text":"Crie   um app\nde tarefas\n\n<editor-context>{}</editor-context>"}]}}"#;
        let big = format!(r#"{{"type":"message","message":{{"role":"assistant","content":"{}"}}}}"#, "x".repeat(200_000));
        std::fs::write(&f, format!("{header}\n{user}\n{big}\n")).unwrap();
        assert_eq!(conversation_title(&f).as_deref(), Some("Crie um app de tarefas"));
        let named = r#"{"type":"session_info","name":"Tarefas v2"}"#;
        std::fs::write(&f, format!("{header}\n{user}\n{big}\n{named}\n")).unwrap();
        assert_eq!(conversation_title(&f).as_deref(), Some("Tarefas v2"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
