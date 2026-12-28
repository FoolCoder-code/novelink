//! Commands of the project settings pages that act on the project's folder and its files.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::commands::registry::has_nested_database;
use crate::commands::session::flush_registry_writes;
use crate::db::{DbError, meta_get, registry};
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

fn refusal(code: &str) -> IpcError {
    IpcError { code: code.into(), message: String::new() }
}

/// Closes the window's project, moves its folder away with `move_to_trash` and forgets it in the registry.
/// Refuses before closing while another window has it open, or when the folder is a symlink or holds
/// another project or group below it, which would go to the trash too.
pub fn project_trash_impl(
    sessions: &Sessions,
    label: &str,
    registry_file: Option<&Path>,
    move_to_trash: impl FnOnce(&Path) -> std::io::Result<()>,
) -> Result<(), IpcError> {
    let (id, folder) = sessions.with(label, |s| match s {
        Session::Project { conn, path, .. } => Ok((meta_get(conn, "id")?.unwrap_or_default(), path.clone())),
        Session::Group { .. } => Err(DbError::Invalid(PROJECT_ONLY.into()).into()),
    })?;
    if sessions.project_open_elsewhere(&id, label) {
        return Err(refusal("projectInUse"));
    }
    if fs::symlink_metadata(&folder).map_or(true, |m| m.file_type().is_symlink()) {
        return Err(refusal("notProject"));
    }
    if has_nested_database(&folder) {
        return Err(refusal("projectFolderNested"));
    }
    sessions.remove(label);
    move_to_trash(&folder).map_err(|e| DbError::Invalid(format!("move to trash: {e}")))?;
    if let Some(file) = registry_file {
        flush_registry_writes();
        registry::forget_project(&registry::open_registry(file)?, &id)?;
    }
    Ok(())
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

    /// Opens a new project at `dir/<name>` in window `label`. Returns its id and folder.
    fn open_in(sessions: &Sessions, dir: &Path, name: &str, label: &str) -> (String, PathBuf) {
        let folder = dir.join(name);
        fs::create_dir_all(&folder).unwrap();
        let file = folder.join("novelink.db");
        if !file.exists() {
            drop(create_project(&file, name, None).unwrap());
        }
        let (conn, group_status) = open_project(&file).unwrap();
        let id = meta_get(&conn, "id").unwrap().unwrap();
        sessions.insert(label, Session::Project { conn, group_status, path: folder.clone() });
        (id, folder)
    }

    #[test]
    fn trash_closes_the_project_moves_its_folder_and_forgets_it() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        let (id, folder) = open_in(&sessions, dir.path(), "p", "main");
        let reg = dir.path().join("app.db");
        let conn = registry::open_registry(&reg).unwrap();
        registry::upsert_project(&conn, &id, folder.to_str().unwrap(), "p", None).unwrap();
        drop(conn);

        let mut moved = None;
        project_trash_impl(&sessions, "main", Some(&reg), |f| {
            moved = Some(f.to_path_buf());
            Ok(())
        })
        .unwrap();
        assert_eq!(moved.as_deref(), Some(folder.as_path()));
        assert!(sessions.with("main", |_| Ok(())).is_err(), "the window's session is closed");
        assert!(registry::list_projects(&registry::open_registry(&reg).unwrap()).unwrap().is_empty());
    }

    #[test]
    fn trash_refuses_a_project_open_in_another_window_or_a_folder_with_a_project_inside() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        open_in(&sessions, dir.path(), "p", "main");
        open_in(&sessions, dir.path(), "p", "second");
        let never = |_: &Path| -> std::io::Result<()> { panic!("must not move") };
        assert_eq!(project_trash_impl(&sessions, "main", None, never).unwrap_err().code, "projectInUse");
        sessions.remove("second");

        let inner = dir.path().join("p").join("inner");
        fs::create_dir_all(&inner).unwrap();
        drop(create_project(&inner.join("novelink.db"), "inner", None).unwrap());
        assert_eq!(project_trash_impl(&sessions, "main", None, never).unwrap_err().code, "projectFolderNested");
        assert!(sessions.with("main", |_| Ok(())).is_ok(), "a refusal leaves the project open");
    }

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
