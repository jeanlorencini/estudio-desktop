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

/// Uma conversa do projeto, para o seletor de conversas (docs/CHATS.md).
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ChatInfo {
    pub id: String,
    pub title: Option<String>,
    pub last_ms: u64,
    /// Conversa de uma cópia (docs/COPIAS.md): a pasta onde ela trabalha e o ramo.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
}

/// Id da conversa pelo nome do arquivo do pi (`<data>_<id>.jsonl`).
fn id_from_name(path: &Path) -> Option<String> {
    let stem = path.file_stem()?.to_str()?;
    let id = stem.rsplit_once('_').map(|(_, id)| id)?;
    crate::pty::valid_session_id(id).then(|| id.to_string())
}

/// Arquivo da conversa `id` na pasta de sessões do projeto, se já existir (o pi só grava depois
/// da primeira mensagem).
pub fn session_file(folder: &str, id: &str) -> Option<PathBuf> {
    let dir = sessions_dir(folder)?;
    std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .find(|p| p.extension().map(|x| x == "jsonl").unwrap_or(false) && id_from_name(p).as_deref() == Some(id))
}

/// As conversas do projeto, da mais recente para a mais antiga, até `limit`. Como o OhMyGame, a
/// lista não carrega conversa: só 64 KB do começo e do fim de cada arquivo listado.
pub fn chats(folder: &str, limit: usize) -> Vec<ChatInfo> {
    let Some(dir) = sessions_dir(folder) else { return Vec::new() };
    chats_in(&dir, limit)
}

fn chats_in(dir: &Path, limit: usize) -> Vec<ChatInfo> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut files: Vec<(PathBuf, String, u64)> = entries
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            if p.extension().map(|x| x != "jsonl").unwrap_or(true) {
                return None;
            }
            let id = id_from_name(&p)?;
            let m = e.metadata().ok()?.modified().ok()?;
            Some((p, id, m.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64))
        })
        .collect();
    files.sort_by_key(|f| std::cmp::Reverse(f.2));
    files.truncate(limit);
    files.into_iter().map(|(p, id, last_ms)| ChatInfo { title: conversation_title(&p), id, last_ms, folder: None, branch: None }).collect()
}

/// Uma conversa da pasta, fora as de `conhecidas`, gravada há menos de `janela_ms` e no meio de um turno.
pub fn em_andamento(folder: &str, janela_ms: u64, conhecidas: &[String]) -> bool {
    sessions_dir(folder).is_some_and(|d| em_andamento_em(&d, janela_ms, conhecidas))
}

fn em_andamento_em(dir: &Path, janela_ms: u64, conhecidas: &[String]) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else { return false };
    entries.flatten().any(|e| {
        let p = e.path();
        let recente = || e.metadata().ok()?.modified().ok()?.elapsed().map_or(Some(0), |d| Some(d.as_millis() as u64));
        p.extension().is_some_and(|x| x == "jsonl")
            && id_from_name(&p).is_some_and(|id| !conhecidas.contains(&id))
            && recente().is_some_and(|ms| ms <= janela_ms)
            && !turno_encerrado(&p)
    })
}

/// A última mensagem é uma resposta do agente que não chamou ferramenta, ou não há mensagem nenhuma.
fn turno_encerrado(file: &Path) -> bool {
    let Ok(mut f) = std::fs::File::open(file) else { return true };
    let size = f.metadata().map(|m| m.len()).unwrap_or(0);
    let start = size.saturating_sub(SAMPLE);
    let tail = read_range(&mut f, start, SAMPLE);
    let text = String::from_utf8_lossy(&tail);
    let last = text.lines().rev().filter_map(|l| serde_json::from_str::<Value>(l).ok()).find(|v| v["type"] == "message");
    match last {
        Some(v) => v["message"]["role"] == "assistant" && v["message"]["stopReason"] != "toolUse",
        None => start == 0, // a última linha não coube na amostra: na dúvida, em andamento
    }
}

/// Nenhuma conversa gravada nesta pasta.
pub fn sem_conversa(folder: &str) -> bool {
    sessions_dir(folder).is_some_and(|d| newest_session(&d).is_none())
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
            sessions_dir_in(Path::new(r"C:\Users\x"), r"E:\projetos\meu\app"),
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

    #[test]
    fn so_turno_aberto_de_fora_conta_como_em_andamento() {
        let dir = std::env::temp_dir().join(format!("estudio-andamento-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let id = "01a24566-a4dd-74dc-8f59-2a6d529db5ec";
        let f = dir.join(format!("2026-12-05T08-51-24-510Z_{id}.jsonl"));
        let user = r#"{"type":"message","message":{"role":"user","content":"oi"}}"#;
        let msg = |stop: &str| format!(r#"{{"type":"message","message":{{"role":"assistant","content":[],"stopReason":"{stop}"}}}}"#);
        let anda = |body: String| {
            std::fs::write(&f, body).unwrap();
            em_andamento_em(&dir, 600_000, &[])
        };
        assert!(!anda("{\"type\":\"session\"}\n".into()), "sem mensagem");
        assert!(anda(format!("{user}\n")));
        assert!(anda(format!("{user}\n{}\n", msg("toolUse"))));
        assert!(!anda(format!("{user}\n{}\n{{\"type\":\"session_info\",\"name\":\"x\"}}\n", msg("stop"))), "encerrada");
        assert!(!anda(format!("{user}\n{}\n", msg("aborted"))), "interrompida");
        assert!(anda(format!("{user}\n")));
        assert!(!em_andamento_em(&dir, 600_000, &[id.to_string()]), "a do Desktop é julgada pelo estado");
        std::thread::sleep(std::time::Duration::from_millis(30));
        assert!(!em_andamento_em(&dir, 5, &[]), "parada há mais tempo que a janela");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn chats_newest_first_by_file_name_id() {
        let dir = std::env::temp_dir().join(format!("estudio-chats-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let a = "01a24566-a4dd-74dc-8f59-2a6d529db5ec";
        let b = "01a24639-b062-7000-8000-000000000001";
        let user = |t: &str| format!("{{\"type\":\"session\"}}\n{{\"type\":\"message\",\"message\":{{\"role\":\"user\",\"content\":\"{t}\"}}}}\n");
        std::fs::write(dir.join(format!("2026-12-05T08-51-24-510Z_{a}.jsonl")), user("primeiro")).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        std::fs::write(dir.join(format!("2026-12-05T09-00-00-000Z_{b}.jsonl")), user("segundo")).unwrap();
        std::fs::write(dir.join("lixo.jsonl"), "x").unwrap();
        std::fs::write(dir.join("x_../../a.jsonl".replace('/', "")), "x").unwrap();
        let list = chats_in(&dir, 10);
        assert_eq!(list.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), vec![b, a]);
        assert_eq!(list[0].title.as_deref(), Some("segundo"));
        assert_eq!(chats_in(&dir, 1).len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
