//! OSC privado da trilha: só a lista de etapas aceita, sem prompts, caminhos nem saída de ferramentas.
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

// 12 × 500 escalares Unicode de até 4 bytes, mais JSON, base64, identidade e assinatura.
pub const OSC_MAX: usize = 36 * 1024;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Step {
    step: String,
    status: Status,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Status {
    Pending,
    InProgress,
    Completed,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    session_id: String,
    branch: u64,
    pub seq: u64,
    kind: &'static str,
    steps: Vec<Step>,
}

pub fn parse(body: &str, token: &str, last: u64) -> Option<(u32, Plan)> {
    if body.len() > OSC_MAX || token.is_empty() {
        return None;
    }
    let (signed, mac) = body.rsplit_once(';')?;
    let mut f = signed.strip_prefix("7582;")?.split(';');
    let pid = f.next()?.parse::<u32>().ok()?;
    let seq = f.next()?.parse::<u64>().ok()?;
    let session_id = f.next()?;
    let branch = f.next()?.parse::<u64>().ok()?;
    let kind = match f.next()? {
        "restore" if branch == seq => "restore",
        "update" if branch < seq => "update",
        "leave" if branch < seq => "leave",
        _ => return None,
    };
    let data = f.next()?;
    if f.next().is_some()
        || pid == 0
        || seq <= last
        || seq >= 1 << 53
        || branch == 0
        || !crate::pty::valid_session_id(session_id)
    {
        return None;
    }
    if mac != crate::pty::hex(&Sha256::digest(format!("{signed}:{token}"))) {
        return None;
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .ok()?;
    let steps: Vec<Step> = serde_json::from_slice(&bytes).ok()?;
    if steps.len() > 12
        || (kind == "leave" && !steps.is_empty())
        || (kind == "update" && steps.is_empty())
        || steps
            .iter()
            .filter(|s| s.status == Status::InProgress)
            .count()
            > 1
        || steps.iter().any(|s| {
            s.step.trim().is_empty()
                || s.step.chars().count() > 500
                || s.step.chars().any(char::is_control)
        })
    {
        return None;
    }
    Some((
        pid,
        Plan {
            session_id: session_id.into(),
            branch,
            seq,
            kind,
            steps,
        },
    ))
}
