pub mod background;
pub mod backup;
pub mod calendar;
pub mod editor;
pub mod entry_move;
pub mod graph;
pub mod group_settings;
pub mod manuscript;
pub mod mention;
pub mod project_general;
pub mod project_folder;
pub mod project_group;
pub mod project_meta;
pub mod registry;
pub mod relations_events;
pub mod save;
pub mod session;
pub mod snapshots;
pub mod summary;
pub mod types_entries;
pub mod undo;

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

#[cfg(test)]
mod tests {
    const BARE: &str = "#[tauri::command]";

    /// A bare attribute runs on the main thread. Every command needs `(async)`.
    #[test]
    fn all_commands_run_off_the_main_thread() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/commands");
        let (mut scanned, mut async_found) = (0, 0);
        let mut dirs = vec![dir];
        while let Some(dir) = dirs.pop() {
            for entry in std::fs::read_dir(&dir).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    dirs.push(path);
                    continue;
                }
                if path.extension().and_then(|e| e.to_str()) != Some("rs") {
                    continue;
                }
                scanned += 1;
                let src = std::fs::read_to_string(&path).unwrap();
                for line in src.lines().map(str::trim) {
                    assert_ne!(line, BARE, "bare command in {}", path.display());
                    async_found += usize::from(line == "#[tauri::command(async)]");
                }
            }
        }
        assert!(scanned >= 7, "scanned only {scanned} files");
        assert!(async_found > 0);
    }
}
