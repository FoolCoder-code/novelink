//! Backup commands for the open project or group. Logic lives in `db::backup`.

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::commands::session::{move_member, record_project};
use crate::db::backup::{self, BackupFile, BackupPatch, BackupSettings};
use crate::db::{DbError, Kind, meta_get, open_project, undo};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupState {
    #[serde(flatten)]
    pub settings: BackupSettings,
    /// Newest first.
    pub backups: Vec<BackupFile>,
}

fn state_of(s: &Session) -> Result<BackupState, IpcError> {
    Ok(BackupState { settings: backup::settings_read(s.conn())?, backups: backup::list(s.conn())? })
}

pub fn backup_state_impl(sessions: &Sessions, label: &str) -> Result<BackupState, IpcError> {
    sessions.with(label, |s| state_of(s))
}

pub fn backup_set_impl(sessions: &Sessions, label: &str, patch: &BackupPatch) -> Result<BackupState, IpcError> {
    sessions.with(label, |s| {
        backup::settings_patch(s.conn(), patch)?;
        state_of(s)
    })
}

/// Restores a backup in place. A project starts a fresh undo history, since the old one names content that is gone,
/// and attaches the group that the backup links to.
pub fn backup_restore_impl(sessions: &Sessions, label: &str, name: &str, registry: Option<&Path>) -> Result<BackupState, IpcError> {
    // Another window's connection would keep the old group attached, so a restore that changes the link waits for it.
    let relinks = sessions.with(label, |s| match s {
        Session::Project { conn, .. } => {
            let id = meta_get(conn, "id")?.unwrap_or_default();
            Ok((backup::group_of(conn, name)? != meta_get(conn, "group_id")?).then_some(id))
        }
        Session::Group { .. } => Ok(None),
    })?;
    if relinks.is_some_and(|id| sessions.project_open_elsewhere(&id, label)) {
        return Err(IpcError { code: "projectInUse".into(), message: String::new() });
    }
    sessions.with(label, |s| {
        let kind = s.kind();
        let project = kind == Kind::Project;
        if project {
            undo::stop(s.conn())?;
        }
        // The group's id and file. Only a new id moves the member row: the same group may have moved since the backup.
        let linked = |conn: &rusqlite::Connection| {
            (meta_get(conn, "group_id").ok().flatten(), meta_get(conn, "group_path").ok().flatten().map(PathBuf::from))
        };
        let before = if project { linked(s.conn()) } else { (None, None) };
        let restored = backup::restore(s.conn_mut(), kind, name);
        // The backup may hold another group link, such as one made before leaving the group: open the file again.
        if restored.is_ok() {
            if let Session::Project { conn, group_status, path } = s {
                match conn.path().map(PathBuf::from).ok_or_else(|| DbError::Invalid("the file is not on disk".into())).and_then(|file| open_project(&file)) {
                    Ok((fresh, status)) => {
                        *conn = fresh;
                        *group_status = status;
                        let id = meta_get(conn, "id").ok().flatten().unwrap_or_default();
                        let after = linked(conn);
                        if after.0 != before.0 {
                            move_member(before.1.as_deref(), after.1.as_deref(), &id, path);
                        }
                        record_project(registry, conn, path);
                    }
                    Err(e) => log::error!("project not opened again after a restore: {e}"),
                }
            }
        }
        // The content is already replaced or kept; a history that fails to start is logged, not reported as a failed restore.
        if project {
            if let Err(e) = undo::start(s.conn()) {
                log::error!("undo history not started after a restore: {e}");
            }
        }
        restored?;
        state_of(s)
    })
}

/// Backs up every open file whose backup is due. Runs on a timer; one failure does not stop the others.
/// Returns the window label and the reason of each failure, so its window can say so.
pub fn backup_due_impl(sessions: &Sessions, now: i64) -> Vec<(String, String)> {
    let mut failed = Vec::new();
    sessions.for_each(|label, session| {
        let conn = session.conn();
        if let Err(e) = backup::due(conn, now).and_then(|due| if due { backup::make(conn).map(|_| ()) } else { Ok(()) }) {
            log::error!("scheduled backup failed {}: {e}", session.describe());
            failed.push((label.to_string(), e.to_string()));
        }
    });
    failed
}

#[tauri::command(async)]
pub fn backup_state(window: tauri::Window, state: tauri::State<'_, Sessions>) -> Result<BackupState, IpcError> {
    backup_state_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn backup_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    patch: BackupPatch,
) -> Result<BackupState, IpcError> {
    backup_set_impl(&state, window.label(), &patch)
}

#[tauri::command(async)]
pub fn backup_restore(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
    name: String,
) -> Result<BackupState, IpcError> {
    backup_restore_impl(&state, window.label(), &name, crate::commands::registry_path(&app).ok().as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::create_entry;
    use crate::db::types::create_type;
    use crate::db::{create_group, create_project, now_ms, open_group, open_project};
    use std::path::Path;

    fn put_project(sessions: &Sessions, label: &str, path: &Path) {
        drop(create_project(path, "P", None).unwrap());
        let (conn, group_status) = open_project(path).unwrap();
        sessions.insert(label, Session::Project { conn, group_status, path: path.to_path_buf() });
    }

    fn put_group(sessions: &Sessions, label: &str, path: &Path) {
        drop(create_group(path, "G").unwrap());
        sessions.insert(label, Session::Group { conn: open_group(path).unwrap(), path: path.to_path_buf() });
    }

    fn add_entry(sessions: &Sessions, label: &str) {
        sessions
            .with(label, |s| {
                let t = create_type(s.conn(), &format!("T{}", now_ms()), "entity-item", "circle")?;
                create_entry(s.conn(), &t.id, Some("Ann"))?;
                Ok(())
            })
            .unwrap();
    }

    fn entries(sessions: &Sessions, label: &str) -> i64 {
        sessions
            .with(label, |s| Ok(s.conn().query_row("SELECT count(*) FROM main.entries", [], |r| r.get(0)).map_err(crate::db::DbError::from)?))
            .unwrap()
    }

    fn on() -> BackupPatch {
        BackupPatch { enabled: Some(true), interval_minutes: Some(5) }
    }

    #[test]
    fn the_timer_backs_up_open_projects_and_groups_that_have_backups_on() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        std::fs::create_dir_all(dir.path().join("p")).unwrap();
        std::fs::create_dir_all(dir.path().join("g")).unwrap();
        std::fs::create_dir_all(dir.path().join("off")).unwrap();
        put_project(&sessions, "p", &dir.path().join("p/novelink.db"));
        put_group(&sessions, "g", &dir.path().join("g/novelink.db"));
        put_project(&sessions, "off", &dir.path().join("off/novelink.db"));
        backup_set_impl(&sessions, "p", &on()).unwrap();
        backup_set_impl(&sessions, "g", &on()).unwrap();
        backup_due_impl(&sessions, now_ms());
        assert_eq!(backup_state_impl(&sessions, "p").unwrap().backups.len(), 1);
        assert_eq!(backup_state_impl(&sessions, "g").unwrap().backups.len(), 1);
        assert!(backup_state_impl(&sessions, "off").unwrap().backups.is_empty());
    }

    #[test]
    fn restoring_replaces_the_content_and_starts_a_fresh_undo_history() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::default();
        put_project(&sessions, "p", &dir.path().join("novelink.db"));
        backup_set_impl(&sessions, "p", &on()).unwrap();
        backup_due_impl(&sessions, now_ms());
        let name = backup_state_impl(&sessions, "p").unwrap().backups[0].name.clone();
        add_entry(&sessions, "p");
        assert_eq!(entries(&sessions, "p"), 1);
        let state = backup_restore_impl(&sessions, "p", &name, None).unwrap();
        assert_eq!(entries(&sessions, "p"), 0);
        assert_eq!(state.backups.len(), 2, "the content before the restore was backed up");
        let undone = sessions.with("p", |s| Ok(undo::run(s.conn(), false)?)).unwrap();
        assert!(undone.is_none(), "nothing from before the restore can be undone");
        // The history works again after the restore.
        add_entry(&sessions, "p");
        assert!(sessions.with("p", |s| Ok(undo::run(s.conn(), false)?)).unwrap().is_some());
        assert_eq!(entries(&sessions, "p"), 0);
    }

    #[test]
    fn closing_a_changed_project_backs_it_up() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("novelink.db");
        let sessions = Sessions::default();
        put_project(&sessions, "p", &path);
        backup_set_impl(&sessions, "p", &on()).unwrap();
        sessions.remove("p");
        let (conn, _) = open_project(&path).unwrap();
        assert_eq!(backup::list(&conn).unwrap().len(), 1);
    }
}
