pub mod manuscript;
pub mod registry;
pub mod relations_events;
pub mod save;
pub mod session;
pub mod summary;
pub mod types_entries;

use std::path::PathBuf;

use tauri::Manager;

use crate::ipc_error::IpcError;

/// Where `app.db` lives: the app config directory.
pub fn registry_path(app: &tauri::AppHandle) -> Result<PathBuf, IpcError> {
    let dir = app.path().app_config_dir().map_err(|e| IpcError {
        code: "invalid".into(),
        message: format!("app config dir: {e}"),
    })?;
    Ok(dir.join("app.db"))
}
