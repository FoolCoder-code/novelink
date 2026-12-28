//! Commands of the project settings pages that act on the project's folder and its files.

use std::path::{Path, PathBuf};
use std::process::Command;

use crate::db::DbError;
use crate::db::export::{CsvLabels, entries_csv};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

const PROJECT_ONLY: &str = "only a project window can do this";

/// The open project's folder. A group window is refused.
fn project_folder(sessions: &Sessions, label: &str) -> Result<PathBuf, IpcError> {
    sessions.with(label, |s| match s {
        Session::Project { path, .. } => Ok(path.clone()),
        Session::Group { .. } => Err(DbError::Invalid(PROJECT_ONLY.into()).into()),
    })
}

/// The system's file manager for a folder: `explorer` on Windows, `xdg-open` elsewhere.
fn opener(folder: &Path) -> Command {
    let program = if cfg!(windows) { "explorer" } else { "xdg-open" };
    let mut command = Command::new(program);
    command.arg(folder);
    command
}

pub fn project_open_folder_impl(sessions: &Sessions, label: &str) -> Result<(), IpcError> {
    let folder = project_folder(sessions, label)?;
    opener(&folder)
        .spawn()
        .map(drop)
        .map_err(|e| DbError::Invalid(format!("open folder: {e}")).into())
}

pub fn project_export_entries_impl(
    sessions: &Sessions,
    label: &str,
    file: &Path,
    labels: &CsvLabels,
) -> Result<(), IpcError> {
    let csv = sessions.with(label, |s| match s {
        Session::Project { conn, .. } => Ok(entries_csv(conn, labels)?),
        Session::Group { .. } => Err(DbError::Invalid(PROJECT_ONLY.into()).into()),
    })?;
    std::fs::write(file, csv).map_err(|e| DbError::Invalid(format!("write {}: {e}", file.display())).into())
}

/// Opens the project folder in the system's file manager.
#[tauri::command(async)]
pub fn project_open_folder(window: tauri::Window, state: tauri::State<'_, Sessions>) -> Result<(), IpcError> {
    project_open_folder_impl(&state, window.label())
}

/// Writes the project's entries and their aliases as CSV to `file`, a path the user chose in a save dialog.
#[tauri::command(async)]
pub fn project_export_entries(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    file: String,
    labels: CsvLabels,
) -> Result<(), IpcError> {
    project_export_entries_impl(&state, window.label(), Path::new(&file), &labels)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{create_group, create_project, open_group, open_project};

    fn labels() -> CsvLabels {
        serde_json::from_str(
            r#"{"handle":"h","name":"n","entryType":"t","source":"s","aliasKey":"k","alias":"a","own":"o","group":"g"}"#,
        )
        .unwrap()
    }

    #[test]
    fn export_writes_the_file_and_a_group_window_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", None).unwrap());
        let (conn, group_status) = open_project(&ppath).unwrap();
        sessions.insert("main", Session::Project { conn, group_status, path: dir.path().to_path_buf() });
        let gpath = dir.path().join("g.db");
        drop(create_group(&gpath, "G").unwrap());
        sessions.insert("other", Session::Group { conn: open_group(&gpath).unwrap(), path: dir.path().to_path_buf() });

        let out = dir.path().join("out.csv");
        project_export_entries_impl(&sessions, "main", &out, &labels()).unwrap();
        assert!(std::fs::read_to_string(&out).unwrap().starts_with("\u{feff}h,n,t,s,k,a\r\n"));
        assert!(project_export_entries_impl(&sessions, "other", &out, &labels()).is_err());
        assert!(project_open_folder_impl(&sessions, "other").is_err());
    }

    #[test]
    fn the_opener_is_the_system_file_manager() {
        let command = opener(Path::new("/x"));
        let expected = if cfg!(windows) { "explorer" } else { "xdg-open" };
        assert_eq!(command.get_program(), expected);
        assert_eq!(command.get_args().collect::<Vec<_>>(), ["/x"]);
    }
}
