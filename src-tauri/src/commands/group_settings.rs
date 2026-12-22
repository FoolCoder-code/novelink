//! Group settings commands. Logic lives in `db::group_settings`; `*_impl` resolves the session and refuses projects.

use std::path::Path;

use crate::commands::session::record_group;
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

pub fn group_settings_get_impl(
    sessions: &Sessions,
    label: &str,
    registry: &Path,
) -> Result<GroupSettings, IpcError> {
    sessions.with(label, |s| {
        group_only(s)?;
        Ok(settings_read(s.conn(), registry)?)
    })
}

pub fn group_settings_set_impl(
    sessions: &Sessions,
    label: &str,
    patch: &GroupSettingsPatch,
    registry: &Path,
) -> Result<GroupSettings, IpcError> {
    sessions.with(label, |s| {
        group_only(s)?;
        let saved = settings_patch(s.conn(), patch, registry)?;
        // The registry caches the name; keep it in step when the name changed.
        if let (Session::Group { conn, path }, Some(_)) = (s, &patch.name) {
            record_group(Some(registry), conn, path);
        }
        Ok(saved)
    })
}

#[tauri::command(async)]
pub fn group_settings_get(
    window: tauri::Window,
    app: tauri::AppHandle,
    state: tauri::State<'_, Sessions>,
) -> Result<GroupSettings, IpcError> {
    group_settings_get_impl(&state, window.label(), &super::registry_path(&app)?)
}

#[tauri::command(async)]
pub fn group_settings_set(
    window: tauri::Window,
    app: tauri::AppHandle,
    state: tauri::State<'_, Sessions>,
    patch: GroupSettingsPatch,
) -> Result<GroupSettings, IpcError> {
    group_settings_set_impl(&state, window.label(), &patch, &super::registry_path(&app)?)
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

    fn registry(dir: &tempfile::TempDir) -> std::path::PathBuf {
        dir.path().join("app.db")
    }

    #[test]
    fn group_window_round_trips_settings() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        let after = group_settings_set_impl(&sessions, "g", &patch(r#"{"name":"Saga"}"#), &registry(&dir)).unwrap();
        assert_eq!(after.name, "Saga");
        assert_eq!(group_settings_get_impl(&sessions, "g", &registry(&dir)).unwrap(), after);
    }

    #[test]
    fn renaming_the_group_updates_its_registry_row() {
        use crate::commands::session::flush_registry_writes;
        use crate::db::registry::{list_groups, open_registry};
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        group_settings_set_impl(&sessions, "g", &patch(r#"{"name":"Saga"}"#), &registry(&dir)).unwrap();
        flush_registry_writes();
        let rows = list_groups(&open_registry(&registry(&dir)).unwrap()).unwrap();
        assert_eq!(rows.iter().map(|r| r.name.as_str()).collect::<Vec<_>>(), ["Saga"]);
    }

    #[test]
    fn group_window_refuses_invalid_patch_and_keeps_the_stored_value() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        let result = group_settings_set_impl(&sessions, "g", &patch(r#"{"name":""}"#), &registry(&dir));
        assert_eq!(result.unwrap_err().code, "invalid");
        assert_eq!(group_settings_get_impl(&sessions, "g", &registry(&dir)).unwrap().name, "G");
    }

    #[test]
    fn project_window_is_refused_for_reads_and_writes() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        put_project(&sessions, "p", &dir.path().join("p.db"));
        let read = group_settings_get_impl(&sessions, "p", &registry(&dir)).unwrap_err();
        assert_eq!(read.code, "invalid");
        assert_eq!(read.message, format!("invalid: {GROUP_ONLY}"));
        let write = group_settings_set_impl(&sessions, "p", &patch(r#"{"name":"X"}"#), &registry(&dir));
        assert_eq!(write.unwrap_err().code, "invalid");
    }

    #[test]
    fn missing_window_reports_no_session() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        let reg = registry(&dir);
        assert_eq!(group_settings_get_impl(&sessions, "w", &reg).unwrap_err().code, "noSession");
        assert!(group_settings_set_impl(&sessions, "w", &GroupSettingsPatch::default(), &reg).is_err());
    }
}
