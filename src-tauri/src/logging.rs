//! Log setup: a size-capped rotating file under the app log dir.

use tauri::Runtime;
use tauri::plugin::TauriPlugin;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};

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
