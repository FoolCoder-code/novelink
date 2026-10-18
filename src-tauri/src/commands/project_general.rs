//! Project general settings commands. Logic lives in `db::project_general`; `*_impl` resolves the session and refuses groups.

use crate::db::DbError;
use crate::db::project_general::{ProjectGeneral, ProjectGeneralPatch, general_patch, general_read};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

const PROJECT_ONLY: &str = "project general settings can only be used from a project";

/// General settings belong to a project. A group window is refused for reads and writes alike.
fn project_only(s: &Session) -> Result<(), IpcError> {
    if matches!(s, Session::Group { .. }) {
        return Err(DbError::Invalid(PROJECT_ONLY.into()).into());
    }
    Ok(())
}

pub fn project_general_get_impl(sessions: &Sessions, label: &str) -> Result<ProjectGeneral, IpcError> {
    sessions.with(label, |s| {
        project_only(s)?;
        Ok(general_read(s.conn())?)
    })
}

pub fn project_general_set_impl(
    sessions: &Sessions,
    label: &str,
    patch: &ProjectGeneralPatch,
) -> Result<ProjectGeneral, IpcError> {
    sessions.with(label, |s| {
        project_only(s)?;
        Ok(general_patch(s.conn(), patch)?)
    })
}

#[tauri::command(async)]
pub fn project_general_get(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<ProjectGeneral, IpcError> {
    project_general_get_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn project_general_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    patch: ProjectGeneralPatch,
) -> Result<ProjectGeneral, IpcError> {
    project_general_set_impl(&state, window.label(), &patch)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{create_group, create_project, open_group, open_project};
    use std::path::Path;

    fn put_project(sessions: &Sessions, label: &str, path: &Path) {
        drop(create_project(path, "P", None).unwrap());
        let (conn, group_status) = open_project(path).unwrap();
        sessions.insert(
            label,
            Session::Project {
                conn,
                group_status,
                path: path.to_path_buf(),
            },
        );
    }

    fn put_group(sessions: &Sessions, label: &str, path: &Path) {
        let conn = create_group(path, "G").unwrap();
        sessions.insert(
            label,
            Session::Group {
                conn,
                path: path.to_path_buf(),
            },
        );
    }

    fn patch(json: &str) -> ProjectGeneralPatch {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn project_round_trips_through_get_and_set() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        put_project(&sessions, "p", &dir.path().join("p.db"));
        assert_eq!(project_general_get_impl(&sessions, "p").unwrap().name, "P");
        let saved = project_general_set_impl(&sessions, "p", &patch(r#"{"name":"灰港之夜","notes":"備註"}"#)).unwrap();
        assert_eq!(saved.name, "灰港之夜");
        assert_eq!(project_general_get_impl(&sessions, "p").unwrap(), saved);
    }

    #[test]
    fn invalid_patch_returns_invalid_code_and_leaves_stored_values() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        put_project(&sessions, "p", &dir.path().join("p.db"));
        project_general_set_impl(&sessions, "p", &patch(r#"{"notes":"kept"}"#)).unwrap();
        let err = project_general_set_impl(&sessions, "p", &patch(r#"{"name":""}"#)).unwrap_err();
        assert_eq!(err.code, "invalid");
        let general = project_general_get_impl(&sessions, "p").unwrap();
        assert_eq!(general.name, "P");
        assert_eq!(general.notes, "kept");
    }

    #[test]
    fn group_window_refuses_read_and_write() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        let sessions = Sessions::default();
        put_group(&sessions, "g", &path);
        let read = project_general_get_impl(&sessions, "g").unwrap_err();
        assert_eq!(read.code, "invalid");
        assert!(read.message.contains("project general settings can only be used from a project"));
        let write = project_general_set_impl(&sessions, "g", &patch(r#"{"name":"x"}"#)).unwrap_err();
        assert_eq!(write.code, "invalid");
        let conn = open_group(&path).unwrap();
        let stored = general_read(&conn).unwrap();
        assert_eq!((stored.name.as_str(), stored.notes.as_str()), ("G", ""));
    }
}
