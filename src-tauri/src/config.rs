//! Preferências do app (pasta do último projeto e painel), fora de qualquer projeto:
//! %APPDATA%\<identificador>\config.json. Nunca contém o token do BgDesk.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

pub const DEFAULT_PANEL_WIDTH: f64 = 560.0;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    pub last_folder: Option<String>,
    pub panel_width: f64,
    pub panel_visible: bool,
}

impl Default for Config {
    fn default() -> Self {
        Self { last_folder: None, panel_width: DEFAULT_PANEL_WIDTH, panel_visible: true }
    }
}

pub struct ConfigStore {
    path: Option<PathBuf>,
    pub data: Config,
}

impl ConfigStore {
    pub fn load(dir: Option<PathBuf>) -> Self {
        let path = dir.map(|d| d.join("config.json"));
        let data = path
            .as_ref()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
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
