//! Undo and redo of project data. The history lives in `db::undo`; `Sessions::with` closes the steps.
use crate::db::DbError;
use crate::db::undo::{self, Undone};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

/// Undoes (or redoes) one step. `None` when there is nothing left.
pub fn undo_run_impl(sessions: &Sessions, label: &str, redo: bool) -> Result<Option<Undone>, IpcError> {
    sessions.with(label, |s| match s {
        Session::Project { conn, .. } => Ok(undo::run(conn, redo)?),
        Session::Group { .. } => Err(DbError::Invalid("群組資料不能復原 Group data has no undo".into()).into()),
    })
}

/// Tells the history which page the user is on. A group window has no history.
pub fn undo_page_set_impl(sessions: &Sessions, label: &str, page: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| match s {
        Session::Project { conn, .. } => Ok(undo::set_page(conn, page)?),
        Session::Group { .. } => Ok(()),
    })
}

#[tauri::command(async)]
pub fn undo_run(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    redo: bool,
) -> Result<Option<Undone>, IpcError> {
    undo_run_impl(&state, window.label(), redo)
}

#[tauri::command(async)]
pub fn undo_page_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    page: String,
) -> Result<(), IpcError> {
    undo_page_set_impl(&state, window.label(), &page)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::relations_events::{lane_create_impl, lanes_list_impl};
    use crate::commands::session::{session_create_group_impl, session_create_project_impl};
    use tempfile::TempDir;

    #[test]
    fn a_command_is_a_step_with_its_page_and_a_group_window_has_none() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let path = |name: &str| dir.path().join(name).to_string_lossy().into_owned();
        session_create_project_impl(&sessions, "p", &path("p"), "P", None, "blank", true, None).unwrap();
        // Opening a project is not something to undo.
        assert_eq!(undo_run_impl(&sessions, "p", false).unwrap(), None);
        undo_page_set_impl(&sessions, "p", "/timeline").unwrap();
        lane_create_impl(&sessions, "p", "主線", "circle", None, "gregorian").unwrap();
        let done = undo_run_impl(&sessions, "p", false).unwrap().unwrap();
        assert_eq!((done.page.as_str(), done.op.as_str(), done.name.as_deref()), ("/timeline", "insert", Some("主線")));
        assert!(lanes_list_impl(&sessions, "p").unwrap().is_empty());
        assert!(undo_run_impl(&sessions, "p", true).unwrap().is_some());
        assert_eq!(lanes_list_impl(&sessions, "p").unwrap().len(), 1);

        session_create_group_impl(&sessions, "g", &path("g"), "G", true, None).unwrap();
        undo_page_set_impl(&sessions, "g", "/group/timeline").unwrap();
        assert_eq!(undo_run_impl(&sessions, "g", false).unwrap_err().code, "invalid");
    }
}
