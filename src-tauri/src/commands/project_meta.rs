//! Project metadata commands. Logic lives in `db::project_meta`; `*_impl` resolves the session and refuses groups.

use crate::db::DbError;
use crate::db::project_meta::{ProjectMeta, ProjectMetaPatch, meta_patch, meta_read};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

const PROJECT_ONLY: &str = "project metadata can only be used from a project";

/// Metadata belongs to a project. A group window is refused for reads and writes alike.
fn project_only(s: &Session) -> Result<(), IpcError> {
    if matches!(s, Session::Group { .. }) {
        return Err(DbError::Invalid(PROJECT_ONLY.into()).into());
    }
    Ok(())
}

pub fn project_meta_get_impl(sessions: &Sessions, label: &str) -> Result<ProjectMeta, IpcError> {
    sessions.with(label, |s| {
        project_only(s)?;
        Ok(meta_read(s.conn())?)
    })
}

pub fn project_meta_set_impl(
    sessions: &Sessions,
    label: &str,
    patch: &ProjectMetaPatch,
) -> Result<ProjectMeta, IpcError> {
    sessions.with(label, |s| {
        project_only(s)?;
        Ok(meta_patch(s.conn(), patch)?)
    })
}

#[tauri::command(async)]
pub fn project_meta_get(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<ProjectMeta, IpcError> {
    project_meta_get_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn project_meta_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    patch: ProjectMetaPatch,
) -> Result<ProjectMeta, IpcError> {
    project_meta_set_impl(&state, window.label(), &patch)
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

    fn patch(json: &str) -> ProjectMetaPatch {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn project_round_trips_through_get_and_set() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        put_project(&sessions, "p", &dir.path().join("p.db"));
        assert_eq!(project_meta_get_impl(&sessions, "p").unwrap(), ProjectMeta::default());
        let saved = project_meta_set_impl(&sessions, "p", &patch(r#"{"title":"灰港","language":"zh-Hant"}"#)).unwrap();
        assert_eq!(saved.title, "灰港");
        assert_eq!(project_meta_get_impl(&sessions, "p").unwrap(), saved);
    }

    #[test]
    fn invalid_patch_returns_invalid_code_and_leaves_stored_values() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        put_project(&sessions, "p", &dir.path().join("p.db"));
        project_meta_set_impl(&sessions, "p", &patch(r#"{"author":"Pac"}"#)).unwrap();
        let err = project_meta_set_impl(&sessions, "p", &patch(r#"{"language":"x!"}"#)).unwrap_err();
        assert_eq!(err.code, "invalid");
        assert_eq!(project_meta_get_impl(&sessions, "p").unwrap().author, "Pac");
    }

    #[test]
    fn group_window_refuses_read_and_write() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        let sessions = Sessions::default();
        put_group(&sessions, "g", &path);
        let read = project_meta_get_impl(&sessions, "g").unwrap_err();
        assert_eq!(read.code, "invalid");
        assert!(read.message.contains("project metadata can only be used from a project"));
        let write = project_meta_set_impl(&sessions, "g", &patch(r#"{"title":"x"}"#)).unwrap_err();
        assert_eq!(write.code, "invalid");
        let conn = open_group(&path).unwrap();
        assert_eq!(meta_read(&conn).unwrap(), ProjectMeta::default());
    }
}
