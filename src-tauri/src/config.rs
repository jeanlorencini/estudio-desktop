//! Preferências do app (abas abertas, projetos recentes e painel), fora de qualquer projeto:
//! %APPDATA%\<identificador>\config.json. Nunca contém o token do BgDesk.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

pub const DEFAULT_PANEL_WIDTH: f64 = 560.0;
/// Projetos recentes guardados (a lista mostra até este número).
pub const MAX_RECENT: usize = 10;

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct TabCfg {
    pub folder: String,
    /// Id da sessão do pi informado pelo próprio pi (OSC 7577): a aba volta a esta conversa.
    pub session_id: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Recent {
    pub folder: String,
    /// Última abertura, em ms desde 1970.
    pub opened_at: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    /// Versão 0.2 (uma pasta por vez): migrada para `tabs` e `recent` ao ler.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_folder: Option<String>,
    pub panel_width: f64,
    pub panel_visible: bool,
    pub tabs: Vec<TabCfg>,
    pub active_tab: usize,
    pub recent: Vec<Recent>,
    pub celular: CelularCfg,
}

/// Acesso pelo celular (docs/CELULAR.md). Do token de cada aparelho só fica o sha256.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct CelularCfg {
    pub ligado: bool,
    pub aparelhos: Vec<Aparelho>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Aparelho {
    pub id: String,
    pub nome: String,
    pub resumo: String,
    pub criado_ms: u64,
    pub visto_ms: u64,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            last_folder: None,
            panel_width: DEFAULT_PANEL_WIDTH,
            panel_visible: true,
            tabs: Vec::new(),
            active_tab: 0,
            recent: Vec::new(),
            celular: CelularCfg::default(),
        }
    }
}

impl Config {
    fn migrate(&mut self) {
        if let Some(f) = self.last_folder.take() {
            if self.tabs.is_empty() && self.recent.is_empty() {
                self.tabs.push(TabCfg { folder: f.clone(), session_id: None });
                self.recent.push(Recent { folder: f, opened_at: 0 });
            }
        }
        self.tabs.retain(|t| !t.folder.is_empty());
        self.recent.retain(|r| !r.folder.is_empty());
        self.recent.truncate(MAX_RECENT);
        if self.active_tab >= self.tabs.len() {
            self.active_tab = 0;
        }
    }

    /// Põe a pasta no topo dos recentes (sem repetir a mesma pasta escrita de outro jeito).
    pub fn touch_recent(&mut self, folder: &str, now_ms: u64) {
        self.recent.retain(|r| !same_folder(&r.folder, folder));
        self.recent.insert(0, Recent { folder: folder.to_string(), opened_at: now_ms });
        self.recent.truncate(MAX_RECENT);
    }
}

/// Mesma pasta no Windows: sem diferença de maiúsculas nem de barra no fim.
pub fn same_folder(a: &str, b: &str) -> bool {
    let norm = |s: &str| s.trim_end_matches(['\\', '/']).replace('/', "\\").to_lowercase();
    norm(a) == norm(b)
}

pub struct ConfigStore {
    path: Option<PathBuf>,
    pub data: Config,
}

impl ConfigStore {
    pub fn load(dir: Option<PathBuf>) -> Self {
        let path = dir.map(|d| d.join("config.json"));
        let mut data: Config = path
            .as_ref()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        data.migrate();
        Self { path, data }
    }

    /// Pasta das preferências (onde também fica a config do Playwright).
    pub fn dir(&self) -> Option<PathBuf> {
        self.path.as_ref().and_then(|p| p.parent()).map(PathBuf::from)
    }

    pub fn save(&self) {
        let Some(path) = &self.path else { return };
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Ok(json) = serde_json::to_string_pretty(&self.data) {
            // Grava num temporário e troca, para não deixar o arquivo pela metade.
            let tmp = path.with_extension("json.tmp");
            if std::fs::write(&tmp, json).is_ok() {
                let _ = std::fs::rename(&tmp, path);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_last_folder() {
        let mut c: Config = serde_json::from_str(r#"{"lastFolder":"E:\\p\\a","panelWidth":600,"panelVisible":false}"#).unwrap();
        c.migrate();
        assert_eq!(c.tabs, vec![TabCfg { folder: r"E:\p\a".into(), session_id: None }]);
        assert_eq!(c.recent.len(), 1);
        assert!(c.last_folder.is_none());
        assert!(!serde_json::to_string(&c).unwrap().contains("lastFolder"));
    }

    #[test]
    fn recent_moves_to_top() {
        let mut c = Config::default();
        c.touch_recent(r"E:\a", 1);
        c.touch_recent(r"E:\b", 2);
        c.touch_recent(r"e:\A\", 3);
        assert_eq!(c.recent.iter().map(|r| r.folder.as_str()).collect::<Vec<_>>(), vec![r"e:\A\", r"E:\b"]);
        for i in 0..20 {
            c.touch_recent(&format!(r"E:\x{i}"), 10 + i);
        }
        assert_eq!(c.recent.len(), MAX_RECENT);
    }
}
