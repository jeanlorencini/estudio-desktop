//! Edição pontual do formato nativo do Pi. Nada aqui conecta, inicia programas ou concede confiança.

use super::{files, Draft, Kind};
use serde::de::{Error, MapAccess, Visitor};
use serde::Deserializer;
use serde_json::{json, value::RawValue, Value};
use std::collections::BTreeMap;
use std::fmt;
use std::path::Path;
use url::Url;

const BAD_CONFIG: &str = "O .pi/mcp.json do projeto é inválido ou ambíguo. Corrija o JSON antes de alterar os MCPs; o arquivo foi preservado.";
const URL_HINT: &str = "Use uma URL http:// ou https:// com servidor e caminho, sem usuário, senha, token, consulta (?) ou fragmento (#). Configure a autenticação fora da biblioteca.";
const ARGS_HINT: &str = "Informe só o executável no comando e cada argumento em um item separado. Não inclua senhas, tokens, chaves ou cabeçalhos de autenticação: o Pi lê esses valores de um arquivo de projeto.";

fn secret_hint(s: &str) -> bool {
    let lower = s.to_ascii_lowercase().replace('_', "-");
    lower.contains("bearer ")
        || lower.contains("-----begin ")
        || lower.contains("ghp-")
        || lower.contains("sk-proj-")
        || lower
            .split(['=', ':', '/', '?', '&', ';', ' '])
            .any(|part| {
                let key = part.trim_start_matches('-');
                matches!(
                    key,
                    "token"
                        | "password"
                        | "passwd"
                        | "secret"
                        | "authorization"
                        | "api-key"
                        | "apikey"
                        | "access-key"
                        | "private-key"
                ) || ["-token", "-password", "-secret", "-api-key", "-access-key"]
                    .iter()
                    .any(|suffix| key.ends_with(suffix))
            })
}

fn valid_url(s: &str) -> bool {
    let Some((scheme, rest)) = s.split_once("://") else {
        return false;
    };
    if !(scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https"))
        || s.chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
        || rest.is_empty()
        || rest.starts_with('/')
        || rest
            .split('/')
            .next()
            .is_some_and(|auth| auth.contains('@'))
    {
        return false;
    }
    Url::parse(s).is_ok_and(|u| {
        matches!(u.scheme(), "http" | "https")
            && u.has_host()
            && u.username().is_empty()
            && u.password().is_none()
            && u.query().is_none()
            && u.fragment().is_none()
            && !secret_hint(u.path())
    })
}

pub(super) fn validate(d: &Draft) -> Result<(), String> {
    if d.name.trim().is_empty() {
        return Err("Dê um nome ao servidor MCP.".into());
    }
    match d.kind {
        Kind::Http if !d.args.is_empty() => {
            Err("MCP por HTTP recebe somente a URL, sem argumentos ou credenciais.".into())
        }
        Kind::Http if !valid_url(&d.source) => Err(URL_HINT.into()),
        Kind::Http => Ok(()),
        Kind::Stdio => {
            let cmd = &d.source;
            let literal = !cmd.is_empty()
                && cmd.trim() == cmd
                && !cmd.starts_with(['-', '\''])
                && !cmd.contains("://")
                && !cmd
                    .chars()
                    .any(|c| c.is_control() || "\"&|<>^%!".contains(c))
                && (!cmd.contains(char::is_whitespace)
                    || (Path::new(cmd).is_absolute()
                        && ["exe", "cmd", "bat", "com"].iter().any(|ext| {
                            Path::new(cmd)
                                .extension()
                                .is_some_and(|e| e.eq_ignore_ascii_case(ext))
                        })));
            if !literal
                || d.args.iter().any(|a| {
                    let value = a
                        .strip_prefix('-')
                        .and_then(|a| a.split_once('='))
                        .map_or(a.as_str(), |(_, v)| v);
                    a.chars().any(char::is_control)
                        || secret_hint(a)
                        || value.split_once("://").is_some_and(|(scheme, _)| {
                            (scheme.eq_ignore_ascii_case("http")
                                || scheme.eq_ignore_ascii_case("https"))
                                && !valid_url(value)
                        })
                })
            {
                Err(ARGS_HINT.into())
            } else {
                Ok(())
            }
        }
        Kind::Skill => Err("Este recurso não é um MCP.".into()),
    }
}

pub(super) fn server_key(id: &str, display: &str) -> String {
    let slug: String = display
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("_")
        .to_ascii_lowercase()
        .chars()
        .take(20)
        .collect();
    format!(
        "estudio_{}_{id}",
        if slug.is_empty() {
            "mcp"
        } else {
            slug.trim_end_matches('_')
        }
    )
}

fn definition(id: &str, d: &Draft) -> Result<Value, String> {
    validate(d)?; // Também ao ativar uma definição relida do disco.
    let mut value = match d.kind {
        Kind::Http => json!({"url": d.source}),
        Kind::Stdio => json!({"command": d.source, "args": d.args}),
        Kind::Skill => unreachable!(),
    };
    value["exposure"] = "direct".into();
    value["x-estudio-addon-id"] = id.into(); // o Pi preserva campos desconhecidos
    Ok(value)
}

pub(super) fn read(project: &Path) -> Result<Option<String>, String> {
    files::text(&project.join(".pi").join("mcp.json"))
}

type Members<'a> = BTreeMap<String, &'a RawValue>;

// Manter valores alheios como fatias do original, sem arredondar números, reordenar padrões
// toolExposure ou escolher silenciosamente a última definição quando uma chave se repete.
fn members(raw: &RawValue) -> Result<Members<'_>, String> {
    struct Object;
    impl<'de> Visitor<'de> for Object {
        type Value = Members<'de>;
        fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
            f.write_str("um objeto JSON sem chaves repetidas")
        }
        fn visit_map<M: MapAccess<'de>>(self, mut access: M) -> Result<Self::Value, M::Error> {
            let mut m = BTreeMap::new();
            while let Some((key, val)) = access.next_entry::<String, &'de RawValue>()? {
                if m.insert(key, val).is_some() {
                    return Err(M::Error::custom("chave repetida"));
                }
            }
            Ok(m)
        }
    }
    serde_json::Deserializer::from_str(raw.get())
        .deserialize_map(Object)
        .map_err(|_| BAD_CONFIG.into())
}

pub(super) struct Document<'a> {
    text: &'a str,
    root: &'a RawValue,
    servers: Option<&'a RawValue>,
    entries: Members<'a>,
}

impl<'a> Document<'a> {
    pub(super) fn parse(text: &'a str) -> Result<Self, String> {
        let root = serde_json::from_str::<&RawValue>(text.trim_start_matches('\u{feff}'))
            .map_err(|_| BAD_CONFIG)?;
        let servers = members(root)?.get("mcpServers").copied();
        let entries = servers.map(members).transpose()?.unwrap_or_default();
        if entries.values().any(|v| !v.get().starts_with('{')) {
            return Err(BAD_CONFIG.into());
        }
        Ok(Self {
            text,
            root,
            servers,
            entries,
        })
    }

    fn entry(&self, key: &str) -> Result<Option<&'a RawValue>, String> {
        // No namespace de ferramentas do Pi, '-' e '_' podem representar o mesmo servidor.
        if self
            .entries
            .keys()
            .any(|k| k != key && k.replace('-', "_").eq_ignore_ascii_case(key))
        {
            return Err(conflict(key));
        }
        Ok(self.entries.get(key).copied())
    }

    pub(super) fn enabled(&self, key: &str, id: &str, d: &Draft) -> Result<bool, String> {
        let expected = definition(id, d)?;
        let Some(raw) = self.entry(key)? else {
            return Ok(false);
        };
        let mut actual = members(raw).map_err(|_| conflict(key))?;
        let on = match actual.remove("enabled").map(RawValue::get) {
            None | Some("true") => true,
            Some("false") => false,
            _ => return Err(conflict(key)),
        };
        let fields = expected.as_object().expect("MCP definition is an object");
        if actual.len() != fields.len()
            || fields.iter().any(|(k, v)| {
                actual
                    .get(k)
                    .and_then(|r| serde_json::from_str::<Value>(r.get()).ok())
                    .as_ref()
                    != Some(v)
            })
        {
            return Err(conflict(key));
        }
        Ok(on)
    }

    fn changed(&self, key: &str, spec: &Value) -> Result<String, String> {
        let text = self.text;
        let mut result = text.to_owned();
        if let Some(old) = self.entry(key)? {
            let at = old.get().as_ptr() as usize - text.as_ptr() as usize;
            result.replace_range(at..at + old.get().len(), &spec.to_string());
        } else {
            let parent = self.servers.unwrap_or(self.root);
            let mut entry = format!("{}: {spec}", json!(key));
            if self.servers.is_none() {
                entry = format!("\"mcpServers\": {{{entry}}}");
            }
            if !members(parent)?.is_empty() {
                entry.push(',');
            }
            let at = parent.get().as_ptr() as usize - text.as_ptr() as usize + 1;
            result.insert_str(at, &entry);
        }
        Ok(result)
    }
}

fn conflict(key: &str) -> String {
    format!("Conflito em .pi/mcp.json: '{key}' já tem outra definição ou foi editado fora do Estúdio. Nada foi substituído.")
}

pub(super) fn set(project: &Path, id: &str, d: &Draft, on: bool) -> Result<(), String> {
    let _project = files::ancestry(project, false)?.ok_or("A pasta do projeto não existe mais.")?;
    let before = read(project)?;
    let text = before.as_deref().unwrap_or("{}\n");
    let doc = Document::parse(text)?;
    let key = server_key(id, &d.name);
    if doc.enabled(&key, id, d)? == on {
        return Ok(());
    }
    let mut spec = definition(id, d)?;
    if !on {
        spec["enabled"] = false.into();
    }
    let next = doc.changed(&key, &spec)?;
    let dir = project.join(".pi");
    files::directories(&dir, true)?;
    files::replace(&dir.join("mcp.json"), before.as_deref(), &next)
}
