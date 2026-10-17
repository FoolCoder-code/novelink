//! Log setup: a size-capped rotating file under the app log dir.

use tauri::Runtime;
use tauri::plugin::TauriPlugin;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};

use crate::db::{GROUP_MIGRATIONS, PROJECT_MIGRATIONS};

/// Bytes per file before the plugin rotates it.
const MAX_FILE_BYTES: u128 = 1_000_000;
/// Archived files kept beside the active one (`KeepSome(n)` keeps `n` in total).
const KEEP_FILES: usize = 5;
const FILE_NAME: &str = "novelink";

const _: () = assert!(KEEP_FILES >= 2 && MAX_FILE_BYTES > 0);

/// Logs at info and above to `novelink.log` in the app log dir. Stdout is added in debug builds only.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    let mut targets = vec![Target::new(TargetKind::LogDir {
        file_name: Some(FILE_NAME.into()),
    })];
    if cfg!(debug_assertions) {
        targets.push(Target::new(TargetKind::Stdout));
    }
    tauri_plugin_log::Builder::new()
        .level(log::LevelFilter::Info)
        .max_file_size(MAX_FILE_BYTES)
        .rotation_strategy(RotationStrategy::KeepSome(KEEP_FILES))
        .targets(targets)
        .build()
}

/// Logs the start line: app version, schema versions and platform.
pub fn log_start(version: &str) {
    log::info!(
        "app start version={version} schema_project={} schema_group={} platform={} arch={}",
        PROJECT_MIGRATIONS.len(),
        GROUP_MIGRATIONS.len(),
        std::env::consts::OS,
        std::env::consts::ARCH,
    );
}

/// One line for a failed IPC command. `invalid` messages can echo names or entry text, so only their code is logged.
pub fn ipc_error_line(code: &str, message: &str) -> String {
    if code == "invalid" {
        return format!("ipc error code={code}");
    }
    format!("ipc error code={code} message={message}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ipc_line_keeps_code_and_message() {
        let line = ipc_error_line("sqlite", "sqlite: database is locked");
        assert_eq!(
            line,
            "ipc error code=sqlite message=sqlite: database is locked"
        );
    }

    #[test]
    fn invalid_line_drops_message() {
        let line = ipc_error_line("invalid", "alias \"Lin\" is taken");
        assert_eq!(line, "ipc error code=invalid");
    }
}
