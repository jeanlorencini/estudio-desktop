use super::files;
use std::io::{BufRead, BufReader, Read};
use std::path::Path;

pub(super) struct Skill {
    pub folder: String,
    pub file: String,
    pub name: String,
    pub description: String,
}

const PATH_HINT: &str = "Escolha uma pasta local como C:\\Minhas skills\\exemplo, sem '..', links ou símbolos do cmd. Use letras, números, espaços, pontos, hífens ou sublinhados.";
const METADATA_HINT: &str = "O SKILL.md precisa começar com um bloco --- contendo name e description de texto. Use um nome Pi de até 64 letras minúsculas, números e hífens.";

// Validação lexical ANTES de qualquer normalização ou acesso ao disco, inclusive no lançamento.
// O .cmd repassa %*: não basta que o caminho exista, nem que o chamador o passe entre aspas.
fn drive_folder(source: &str) -> Result<String, String> {
    let s = source.replace('/', "\\");
    let b = s.as_bytes();
    if b.len() < 3 || !b[0].is_ascii_alphabetic() || b[1..3] != *b":\\" {
        return Err(PATH_HINT.into());
    }
    let rest = s[3..].trim_end_matches('\\');
    if !rest.is_empty()
        && rest.split('\\').any(|component| {
            !files::normal_name(component)
                || !component.chars().all(|c| {
                    !c.is_ascii() && !c.is_control()
                        || c.is_ascii_alphanumeric()
                        || matches!(c, ' ' | '.' | '-' | '_')
                })
        })
    {
        return Err(PATH_HINT.into());
    }
    Ok(format!("{}:\\{rest}", b[0] as char))
}

pub(super) fn inspect(source: &str) -> Result<Skill, String> {
    let folder = drive_folder(source)?;
    // Passe o arquivo, nunca a pasta: um subdiretório não vira outra skill por descoberta recursiva.
    let file = format!("{}\\SKILL.md", folder.trim_end_matches('\\'));
    let input = files::file(Path::new(&file))?.ok_or("Não encontrei SKILL.md nessa pasta. Se a skill foi movida, desative a seleção antiga e adicione a nova pasta.")?;
    let mut lines = BufReader::new(input.take(64 * 1024)).lines();
    let first = lines
        .next()
        .transpose()
        .map_err(|_| METADATA_HINT)?
        .ok_or(METADATA_HINT)?;
    if first.trim_start_matches('\u{feff}').trim_end() != "---" {
        return Err(METADATA_HINT.into());
    }
    let mut fields: [Option<String>; 2] = [None, None];
    let mut current: Option<usize> = None;
    let mut closed = false;
    for line in lines {
        let line = line.map_err(|_| METADATA_HINT)?;
        if line.trim_end() == "---" {
            closed = true;
            break;
        }
        if line.trim().is_empty() || line.trim_start().starts_with('#') {
            continue;
        }
        if line.starts_with([' ', '\t']) {
            if let Some(i) = current {
                let value: &mut String = fields[i].as_mut().ok_or(METADATA_HINT)?;
                value.push(' ');
                value.push_str(line.trim());
            }
            continue;
        }
        current = None;
        let Some((key, value)) = line.split_once(':') else {
            return Err(METADATA_HINT.into());
        };
        let Some(i) = ["name", "description"].iter().position(|k| *k == key) else {
            continue;
        };
        if fields[i].is_some() || !value.is_empty() && !value.starts_with(char::is_whitespace) {
            return Err(METADATA_HINT.into());
        }
        let value = value.trim();
        let value = if value.starts_with(['\'', '"']) {
            value
        } else {
            value.split(" #").next().unwrap_or("")
        };
        // Escalares YAML usuais, inclusive description: >-, | e continuação indentada.
        let block = value.starts_with(['>', '|'])
            && value[1..]
                .chars()
                .all(|c| c.is_ascii_digit() || matches!(c, '-' | '+'));
        fields[i] = Some(if block || value.starts_with('#') {
            String::new()
        } else {
            value.to_owned()
        });
        current = Some(i);
    }
    if !closed {
        return Err(METADATA_HINT.into());
    }
    let [name, description] = fields;
    let name = scalar(name)?;
    let description = scalar(description)?;
    if name.len() > 64
        || name.starts_with('-')
        || name.ends_with('-')
        || name.contains("--")
        || !name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
    {
        return Err(METADATA_HINT.into());
    }
    Ok(Skill {
        folder,
        file,
        name,
        description,
    })
}

fn scalar(field: Option<String>) -> Result<String, String> {
    let field = field.ok_or(METADATA_HINT)?;
    let s = field.trim();
    let value = if s.starts_with('"') {
        serde_json::from_str::<String>(s).map_err(|_| METADATA_HINT)?
    } else if s.starts_with('\'') {
        s.strip_prefix('\'')
            .and_then(|s| s.strip_suffix('\''))
            .ok_or(METADATA_HINT)?
            .replace("''", "'")
    } else {
        if s.starts_with(['[', '{', '*', '&', '!', '|', '>'])
            || matches!(s, "null" | "~" | "true" | "false")
        {
            return Err(METADATA_HINT.into());
        }
        s.to_owned()
    };
    if value.trim().is_empty() || value.chars().any(|c| c.is_control() && !c.is_whitespace()) {
        return Err(METADATA_HINT.into());
    }
    Ok(value.trim().to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launcher_accepts_only_literal_drive_components() {
        assert_eq!(
            drive_folder("d:/Ação 日本/my_skill-2.0/").unwrap(),
            r"d:\Ação 日本\my_skill-2.0"
        );
        for p in [
            r"C:rel",
            r"foo",
            r"\foo",
            r"\\host\share\s",
            r"\\?\C:\s",
            r"\\.\C:\s",
            r"C:\a\..\s",
            r"C:\a.\s",
            r"C:\x \s",
            r"C:\nul.md\s",
            r"C:\COM¹\s",
            r"C:\x:stream\s",
        ] {
            assert!(drive_folder(p).is_err(), "{p:?}");
        }
        for c in "%!\"&|<>^()\r\n\t;=,?*".chars() {
            assert!(drive_folder(&format!(r"C:\a{c}b\s")).is_err());
        }
    }
}
