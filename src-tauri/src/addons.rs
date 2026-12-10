//! Biblioteca local do usuário. Cadastrar não instala nem ativa nada. O Pi decide a confiança
//! no projeto e lê os MCPs; o único dado desta biblioteca passado ao launcher é um SKILL.md.

mod files;
mod mcp;
mod skill;

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Skill,
    Http,
    Stdio,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Draft {
    pub kind: Kind,
    pub name: String,
    pub source: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub args: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct Item {
    pub id: String,
    pub name: String,
    pub kind: Kind,
    pub source: String,
    pub enabled: bool,
    pub problem: bool,
    pub detail: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub server: Option<String>,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Data {
    items: BTreeMap<String, Draft>,
    // Só skills. Para MCP a fonte de verdade é o mcp.json do próprio projeto.
    skills: BTreeMap<String, BTreeSet<String>>,
}

pub struct Library {
    path: Option<PathBuf>,
}

impl Library {
    pub fn new(dir: Option<PathBuf>) -> Self {
        Self {
            path: dir.map(|d| d.join("addons.json")),
        }
    }

    fn load(&self) -> Result<(Option<String>, Data), String> {
        let Some(path) = &self.path else {
            return Ok((None, Data::default()));
        };
        let Some(text) = files::text(path)? else {
            return Ok((None, Data::default()));
        };
        let invalid = "O addons.json é inválido ou incompatível. A biblioteca não foi alterada.";
        let data: Data =
            serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|_| invalid)?;
        if data
            .items
            .keys()
            .any(|id| id.len() != 16 || !id.bytes().all(|c| c.is_ascii_hexdigit()))
        {
            return Err(invalid.into());
        }
        Ok((Some(text), data))
    }

    fn save(&self, before: Option<&str>, data: &Data) -> Result<(), String> {
        let path = self
            .path
            .as_deref()
            .ok_or("A pasta da biblioteca local não está disponível.")?;
        let dir = path
            .parent()
            .ok_or("A pasta da biblioteca local é inválida.")?;
        files::directories(dir, true)?;
        let text = serde_json::to_string_pretty(data)
            .map_err(|_| "Não consegui preparar a biblioteca para salvar.")?;
        files::replace(path, before, &text)
    }

    pub fn list(&self, folder: &str) -> Result<Vec<Item>, String> {
        Ok(self.load()?.1.view(folder))
    }

    pub fn add(&self, folder: &str, mut draft: Draft) -> Result<Vec<Item>, String> {
        if draft.name.chars().any(char::is_control) {
            return Err("Use um nome de uma linha para identificar o recurso.".into());
        }
        draft.name = draft.name.trim().to_owned();
        match draft.kind {
            Kind::Skill => {
                if !draft.args.is_empty() {
                    return Err("Uma skill recebe somente a pasta do SKILL.md.".into());
                }
                let skill = skill::inspect(&draft.source)?;
                if draft.name.is_empty() {
                    draft.name = skill.name;
                }
                draft.source = skill.folder;
            }
            Kind::Http | Kind::Stdio => mcp::validate(&draft)?,
        }
        if draft.name.is_empty() {
            return Err("Dê um nome ao recurso antes de adicioná-lo.".into());
        }
        let (before, mut data) = self.load()?;
        if data.items.values().any(|d| {
            d.kind == draft.kind
                && match d.kind {
                    Kind::Skill => folder_key(&d.source) == folder_key(&draft.source),
                    Kind::Http => {
                        url::Url::parse(&d.source).ok() == url::Url::parse(&draft.source).ok()
                    }
                    Kind::Stdio => {
                        d.source.eq_ignore_ascii_case(&draft.source) && d.args == draft.args
                    }
                }
        }) {
            return Err("Este recurso já está na sua biblioteca.".into());
        }
        let mut random = [0; 8];
        getrandom::fill(&mut random)
            .map_err(|_| "Não consegui gerar o identificador local do recurso.")?;
        let id = format!("{:016x}", u64::from_le_bytes(random));
        if data.items.contains_key(&id) {
            return Err("Conflito de identificador. Tente adicionar de novo.".into());
        }
        data.items.insert(id, draft);
        self.save(before.as_deref(), &data)?;
        Ok(data.view(folder))
    }

    pub fn toggle(&self, folder: &str, id: &str, enabled: bool) -> Result<Vec<Item>, String> {
        let project = project_path(folder)?;
        let (before, mut data) = self.load()?;
        let draft = data
            .items
            .get(id)
            .ok_or("Este recurso não está mais na sua biblioteca.")?;
        if draft.kind == Kind::Skill {
            let key = folder_key(folder);
            if enabled {
                if !files::directories(&project, false)? {
                    return Err("A pasta do projeto não existe mais.".into());
                }
                let candidate = skill::inspect(&draft.source)?;
                if data
                    .selected(&key)
                    .filter(|(other, _)| other.as_str() != id)
                    .any(|(_, d)| skill::inspect(&d.source).is_ok_and(|s| s.name == candidate.name))
                {
                    return Err(format!(
                        "Já existe uma skill ativa com o nome Pi '{}'. Desative-a primeiro.",
                        candidate.name
                    ));
                }
                if data.skills.entry(key).or_default().insert(id.to_owned()) {
                    self.save(before.as_deref(), &data)?;
                }
            } else if let Some(selection) = data.skills.get_mut(&key) {
                // Desligar precisa funcionar mesmo se a pasta foi movida ou o manifesto estragou.
                if selection.remove(id) {
                    if selection.is_empty() {
                        data.skills.remove(&key);
                    }
                    self.save(before.as_deref(), &data)?;
                }
            }
        } else {
            mcp::set(&project, id, draft, enabled)?;
        }
        Ok(data.view(folder))
    }

    /// Tokens separados: `["--skill", r"D:\…\SKILL.md", …]`. Nunca lê a configuração MCP.
    /// Ignora skills sumidas, inválidas ou em conflito. Se a própria biblioteca for ilegível,
    /// o chamador pode informar o erro e iniciar o chat sem estes argumentos opcionais.
    pub fn skill_args(&self, folder: &str) -> Result<Vec<String>, String> {
        let (_, data) = self.load()?;
        let mut seen = BTreeSet::new();
        let mut args = Vec::new();
        if project_path(folder).is_ok() {
            for (_, draft) in data.selected(&folder_key(folder)) {
                if let Ok(skill) = skill::inspect(&draft.source) {
                    if seen.insert(skill.name) {
                        args.extend(["--skill".into(), skill.file]);
                    }
                }
            }
        }
        // cmd.exe também conta o texto fixo do lançador no limite de 8191 unidades UTF-16.
        if args
            .iter()
            .map(|s| s.encode_utf16().count() + 3)
            .sum::<usize>()
            > 4096
        {
            return Err("Os caminhos das skills excedem o espaço reservado no lançador do Windows. Selecione menos skills ou use caminhos mais curtos.".into());
        }
        Ok(args)
    }
}

impl Data {
    fn selected<'a>(&'a self, key: &str) -> impl Iterator<Item = (&'a String, &'a Draft)> {
        self.skills.get(key).into_iter().flatten().filter_map(|id| {
            self.items
                .get(id)
                .filter(|d| d.kind == Kind::Skill)
                .map(|d| (id, d))
        })
    }

    fn view(&self, folder: &str) -> Vec<Item> {
        let key = folder_key(folder);
        let text = if !folder.is_empty() && self.items.values().any(|d| d.kind != Kind::Skill) {
            project_path(folder).and_then(|p| mcp::read(&p))
        } else {
            Ok(None)
        };
        let config = text
            .as_ref()
            .map_err(Clone::clone)
            .and_then(|t| mcp::Document::parse(t.as_deref().unwrap_or("{}")));
        let mut seen = BTreeSet::new();
        let mut items: Vec<_> = self
            .items
            .iter()
            .map(|(id, d)| {
                let (enabled, problem, detail, server) = match d.kind {
                    Kind::Skill => {
                        let on = self.skills.get(&key).is_some_and(|s| s.contains(id));
                        let (problem, detail) = match skill::inspect(&d.source) {
                            Ok(s) if on && !seen.insert(s.name.clone()) => (
                                true,
                                format!(
                                    "Outra skill ativa usa o nome '{}'. Esta não será carregada.",
                                    s.name
                                ),
                            ),
                            Ok(s) => (false, s.description),
                            Err(e) => (true, e),
                        };
                        (on, problem, detail, None)
                    }
                    _ => {
                        let server = mcp::server_key(id, &d.name);
                        let state = config
                            .as_ref()
                            .map_err(Clone::clone)
                            .and_then(|cfg| cfg.enabled(&server, id, d));
                        let problem = state.is_err();
                        let (on, detail) = match state {
                            Ok(on) => (
                                on,
                                match d.kind {
                                    Kind::Stdio if !d.args.is_empty() => {
                                        format!("Argumentos: {}", d.args.join(" · "))
                                    }
                                    Kind::Stdio => "Comando sem argumentos".into(),
                                    _ => "MCP por HTTP".into(),
                                },
                            ),
                            Err(e) => (false, e),
                        };
                        (on, problem, detail, Some(server))
                    }
                };
                Item {
                    id: id.clone(),
                    name: d.name.clone(),
                    kind: d.kind,
                    source: d.source.clone(),
                    enabled,
                    problem,
                    detail,
                    server,
                }
            })
            .collect();
        items.sort_by_cached_key(|i| i.name.to_lowercase());
        items
    }
}

fn project_path(folder: &str) -> Result<PathBuf, String> {
    let path = Path::new(folder);
    let invalid = "Escolha a pasta absoluta do projeto, sem atalhos de dispositivo ou '..'.";
    if !path.is_absolute() || path.components().any(|c| c == Component::ParentDir) {
        return Err(invalid.into());
    }
    #[cfg(windows)]
    {
        use std::path::Prefix;
        if !matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_) | Prefix::UNC(_, _)))
            || path.components().any(
                |c| matches!(c, Component::Normal(n) if !files::normal_name(&n.to_string_lossy())),
            )
        {
            return Err(invalid.into());
        }
    }
    Ok(path.components().collect())
}

fn folder_key(folder: &str) -> String {
    let path: PathBuf = Path::new(folder).components().collect();
    path.to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

#[cfg(test)]
mod tests;
