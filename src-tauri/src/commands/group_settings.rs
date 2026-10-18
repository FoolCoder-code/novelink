//! Group settings commands. Logic lives in `db::group_settings`; `*_impl` resolves the session and refuses projects.

use crate::db::DbError;
use crate::db::group_settings::{GroupSettings, GroupSettingsPatch, settings_patch, settings_read};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

const GROUP_ONLY: &str = "group settings can only be used from a group";

/// Group settings belong to a group file. A project window is refused for reads and writes alike.
fn group_only(s: &Session) -> Result<(), IpcError> {
    if matches!(s, Session::Project { .. }) {
        return Err(DbError::Invalid(GROUP_ONLY.into()).into());
    }
    Ok(())
}

pub fn group_settings_get_impl(sessions: &Sessions, label: &str) -> Result<GroupSettings, IpcError> {
    sessions.with(label, |s| {
        group_only(s)?;
        Ok(settings_read(s.conn())?)
    })
}

pub fn group_settings_set_impl(
    sessions: &Sessions,
    label: &str,
    patch: &GroupSettingsPatch,
) -> Result<GroupSettings, IpcError> {
    sessions.with(label, |s| {
        group_only(s)?;
        Ok(settings_patch(s.conn(), patch)?)
    })
}

#[tauri::command(async)]
pub fn group_settings_get(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<GroupSettings, IpcError> {
    group_settings_get_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn group_settings_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    patch: GroupSettingsPatch,
) -> Result<GroupSettings, IpcError> {
    group_settings_set_impl(&state, window.label(), &patch)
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
        drop(create_group(path, "G").unwrap());
        let conn = open_group(path).unwrap();
        sessions.insert(
            label,
            Session::Group {
                conn,
                path: path.to_path_buf(),
            },
        );
    }

    fn patch(json: &str) -> GroupSettingsPatch {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn group_window_round_trips_settings() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        let after = group_settings_set_impl(&sessions, "g", &patch(r#"{"name":"Saga"}"#)).unwrap();
        assert_eq!(after.name, "Saga");
        assert_eq!(group_settings_get_impl(&sessions, "g").unwrap(), after);
    }

    #[test]
    fn group_window_refuses_invalid_patch_and_keeps_the_stored_value() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        let result = group_settings_set_impl(&sessions, "g", &patch(r#"{"name":""}"#));
        assert_eq!(result.unwrap_err().code, "invalid");
        assert_eq!(group_settings_get_impl(&sessions, "g").unwrap().name, "G");
    }

    #[test]
    fn project_window_is_refused_for_reads_and_writes() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        put_project(&sessions, "p", &dir.path().join("p.db"));
        let read = group_settings_get_impl(&sessions, "p").unwrap_err();
        assert_eq!(read.code, "invalid");
        assert_eq!(read.message, format!("invalid: {GROUP_ONLY}"));
        let write = group_settings_set_impl(&sessions, "p", &patch(r#"{"name":"X"}"#));
        assert_eq!(write.unwrap_err().code, "invalid");
    }

    #[test]
    fn missing_window_reports_no_session() {
        let sessions = Sessions::default();
        assert_eq!(group_settings_get_impl(&sessions, "w").unwrap_err().code, "noSession");
        assert!(group_settings_set_impl(&sessions, "w", &GroupSettingsPatch::default()).is_err());
    }
}
