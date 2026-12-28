//! Commands of 群組與位置 that change which group the window's project belongs to.

use std::path::Path;

use rusqlite::Connection;

use crate::commands::session::record_project;
use crate::db::leave_group::leave_group;
use crate::db::{DbError, GroupStatus, backup, meta_get, open_project, undo};
use crate::ipc_error::IpcError;
use crate::session::{Session, SessionInfo, Sessions};

const DB_FILE: &str = "novelink.db";
const PROJECT_ONLY: &str = "only a project window can do this";

fn refusal(code: &str) -> IpcError {
    IpcError { code: code.into(), message: String::new() }
}

/// The window's project id and group status. A group window is refused.
fn project_state(sessions: &Sessions, label: &str) -> Result<(String, GroupStatus), IpcError> {
    sessions.with(label, |s| match s {
        Session::Project { conn, group_status, .. } => Ok((meta_get(conn, "id")?.unwrap_or_default(), *group_status)),
        Session::Group { .. } => Err(DbError::Invalid(PROJECT_ONLY.into()).into()),
    })
}

/// Backs the file up, runs `change` with the undo history off, then opens the file again so the session's group
/// link and status are the file's. The history starts fresh either way, as after a restore.
fn change_membership(
    conn: &mut Connection,
    status: &mut GroupStatus,
    folder: &Path,
    change: impl FnOnce(&Connection) -> Result<(), DbError>,
) -> Result<(), IpcError> {
    backup::make(conn)?;
    undo::stop(conn)?;
    let changed = change(conn).and_then(|()| open_project(&folder.join(DB_FILE)));
    match changed {
        Ok((fresh, fresh_status)) => {
            *conn = fresh;
            *status = fresh_status;
        }
        Err(e) => {
            restart_history(conn);
            return Err(e.into());
        }
    }
    restart_history(conn);
    Ok(())
}

fn restart_history(conn: &Connection) {
    if let Err(e) = undo::start(conn) {
        log::error!("undo history not started after a group change: {e}");
    }
}

/// Leaves the group: its data becomes the project's own. Refuses before any change while another window has the
/// project open, or while the group is not attached.
pub fn project_leave_group_impl(sessions: &Sessions, label: &str, registry: Option<&Path>) -> Result<SessionInfo, IpcError> {
    let (id, status) = project_state(sessions, label)?;
    if sessions.project_open_elsewhere(&id, label) {
        return Err(refusal("projectInUse"));
    }
    if status != GroupStatus::Attached {
        return Err(refusal("groupUnavailable"));
    }
    sessions.with(label, |s| {
        if let Session::Project { conn, group_status, path } = s {
            change_membership(conn, group_status, path, leave_group)?;
            record_project(registry, conn, path);
        }
        s.info(registry)
    })
}

/// True when another window has this window's project open, so its group cannot change now.
pub fn project_open_elsewhere_impl(sessions: &Sessions, label: &str) -> Result<bool, IpcError> {
    let (id, _) = project_state(sessions, label)?;
    Ok(sessions.project_open_elsewhere(&id, label))
}

#[tauri::command(async)]
pub fn project_open_elsewhere(window: tauri::Window, state: tauri::State<'_, Sessions>) -> Result<bool, IpcError> {
    project_open_elsewhere_impl(&state, window.label())
}

pub fn project_join_group_impl(_sessions: &Sessions, _label: &str, _registry: Option<&Path>, _group_folder: &str) -> Result<SessionInfo, IpcError> {
    Err(DbError::Invalid("not built".into()).into())
}

pub fn project_change_group_impl(_sessions: &Sessions, _label: &str, _registry: Option<&Path>, _group_folder: &str) -> Result<SessionInfo, IpcError> {
    Err(DbError::Invalid("not built".into()).into())
}

/// Copies the group's data into the window's project and clears its group link.
#[tauri::command(async)]
pub fn project_leave_group(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
) -> Result<SessionInfo, IpcError> {
    let registry = crate::commands::registry_path(&app).ok();
    project_leave_group_impl(&state, window.label(), registry.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    use crate::commands::session::flush_registry_writes;
    use crate::db::entries::create_entry;
    use crate::db::{backup, create_group, create_project, list_types, meta_get, open_group, open_project, registry, seed_builtin_types, undo};
    use crate::session::Session;

    struct Fx {
        _dir: tempfile::TempDir,
        sessions: Sessions,
        reg: PathBuf,
        gfile: PathBuf,
        pfolder: PathBuf,
        _group: rusqlite::Connection,
    }

    /// A group with one entry, and its project open in window `main` with the group attached.
    fn fixture() -> Fx {
        let dir = tempfile::tempdir().unwrap();
        let gfolder = dir.path().join("g");
        fs::create_dir_all(&gfolder).unwrap();
        let gfile = gfolder.join("novelink.db");
        let group = create_group(&gfile, "G").unwrap();
        seed_builtin_types(&group).unwrap();
        let character = list_types(&group).unwrap()[0].id.clone();
        create_entry(&group, &character, Some("Hero")).unwrap();
        group.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)").unwrap();
        let gid = meta_get(&group, "id").unwrap().unwrap();
        let pfolder = dir.path().join("p");
        fs::create_dir_all(&pfolder).unwrap();
        drop(create_project(&pfolder.join("novelink.db"), "P", Some((&gid, gfile.to_str().unwrap()))).unwrap());
        let sessions = Sessions::default();
        open_in(&sessions, &pfolder, "main");
        let reg = dir.path().join("app.db");
        let conn = registry::open_registry(&reg).unwrap();
        registry::upsert_group(&conn, &gid, gfolder.to_str().unwrap(), "G").unwrap();
        Fx { _dir: dir, sessions, reg, gfile, pfolder, _group: group }
    }

    fn open_in(sessions: &Sessions, folder: &Path, label: &str) {
        let (conn, group_status) = open_project(&folder.join("novelink.db")).unwrap();
        sessions.insert(label, Session::Project { conn, group_status, path: folder.to_path_buf() });
    }

    fn entry_count(sessions: &Sessions) -> i64 {
        sessions
            .with("main", |s| Ok(s.conn().query_row("SELECT count(*) FROM main.entries", [], |r| r.get(0)).map_err(DbError::from)?))
            .unwrap()
    }

    /// A second group `h` with one entry of its own, registered too. Returns its folder.
    fn second_group(fx: &Fx, entry: &str) -> PathBuf {
        let folder = fx._dir.path().join("h");
        fs::create_dir_all(&folder).unwrap();
        let group = create_group(&folder.join("novelink.db"), "H").unwrap();
        seed_builtin_types(&group).unwrap();
        let character = list_types(&group).unwrap()[0].id.clone();
        create_entry(&group, &character, Some(entry)).unwrap();
        let gid = meta_get(&group, "id").unwrap().unwrap();
        let conn = registry::open_registry(&fx.reg).unwrap();
        registry::upsert_group(&conn, &gid, folder.to_str().unwrap(), "H").unwrap();
        folder
    }

    fn group_names(sessions: &Sessions) -> Vec<String> {
        sessions
            .with("main", |s| {
                let names = crate::db::effective_entries::list_effective_entries(s.conn(), None)?;
                Ok(names.into_iter().map(|e| e.name).collect())
            })
            .unwrap()
    }

    #[test]
    fn joining_links_the_project_records_the_member_and_starts_a_fresh_history() {
        let fx = fixture();
        project_leave_group_impl(&fx.sessions, "main", None).unwrap();
        let h = second_group(&fx, "Wanderer");

        let info = project_join_group_impl(&fx.sessions, "main", Some(&fx.reg), h.to_str().unwrap()).unwrap();

        assert_eq!(info.group_status.as_deref(), Some("attached"));
        let mut names = group_names(&fx.sessions);
        names.sort();
        assert_eq!(names, ["Hero", "Wanderer"]);
        let undone = fx.sessions.with("main", |s| Ok(undo::run(s.conn(), false)?)).unwrap();
        assert!(undone.is_none());
        let members: Vec<String> = open_group(&h.join("novelink.db"))
            .unwrap()
            .prepare("SELECT path FROM members")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(members, [fx.pfolder.to_string_lossy().into_owned()]);
        flush_registry_writes();
        let projects = registry::list_projects(&registry::open_registry(&fx.reg).unwrap()).unwrap();
        assert_eq!(projects[0].group_id, info.group_id);
    }

    #[test]
    fn joining_refuses_a_shared_handle_a_grouped_project_or_a_folder_that_is_no_group() {
        let fx = fixture();
        let h = second_group(&fx, "Hero");
        let err = project_join_group_impl(&fx.sessions, "main", None, h.to_str().unwrap()).unwrap_err();
        assert_eq!(err.code, "alreadyGrouped");
        project_leave_group_impl(&fx.sessions, "main", None).unwrap();
        let err = project_join_group_impl(&fx.sessions, "main", None, fx.pfolder.to_str().unwrap()).unwrap_err();
        assert_eq!(err.code, "notGroup");
        // Leaving copied the first group's Hero, and the second group has a Hero too.
        let err = project_join_group_impl(&fx.sessions, "main", None, h.to_str().unwrap()).unwrap_err();
        assert_eq!((err.code.as_str(), err.message.as_str()), ("handleClash", "@Hero"));
        let info = fx.sessions.with("main", |s| s.info(None)).unwrap();
        assert_eq!(info.group_id, None);
    }

    #[test]
    fn changing_group_leaves_then_joins_as_one_action() {
        let fx = fixture();
        let h = second_group(&fx, "Wanderer");

        let info = project_change_group_impl(&fx.sessions, "main", Some(&fx.reg), h.to_str().unwrap()).unwrap();

        assert_eq!(info.group_folder.as_deref(), h.to_str());
        let mut names = group_names(&fx.sessions);
        names.sort();
        assert_eq!(names, ["Hero", "Wanderer"], "the old group's entry was copied, the new group's is read");
        let backups = fx.sessions.with("main", |s| Ok(backup::list(s.conn())?)).unwrap();
        assert_eq!(backups.len(), 1, "one backup for the one action");
    }

    #[test]
    fn a_change_that_cannot_join_leaves_the_project_in_its_old_group() {
        let fx = fixture();
        // The old group's entry is copied by leaving, and its handle is the new group's too.
        let h = second_group(&fx, "Hero");
        let before = fx.sessions.with("main", |s| s.info(None)).unwrap();

        let err = project_change_group_impl(&fx.sessions, "main", None, h.to_str().unwrap()).unwrap_err();

        assert_eq!((err.code.as_str(), err.message.as_str()), ("handleClash", "@Hero"));
        let after = fx.sessions.with("main", |s| s.info(None)).unwrap();
        assert_eq!((after.group_id, after.group_status), (before.group_id, before.group_status));
        assert_eq!(entry_count(&fx.sessions), 0, "nothing was copied");
    }

    #[test]
    fn leaving_backs_up_copies_the_group_and_starts_a_fresh_history() {
        let fx = fixture();
        let group_before = fs::read(&fx.gfile).unwrap();
        // A step before leaving, which must not be undoable afterwards.
        fx.sessions.with("main", |s| Ok(crate::db::types::create_type(s.conn(), "魔法", "entity-item", "circle")?)).unwrap();

        let info = project_leave_group_impl(&fx.sessions, "main", Some(&fx.reg)).unwrap();

        assert_eq!(info.group_status.as_deref(), Some("none"));
        assert_eq!(info.group_id, None);
        assert_eq!(entry_count(&fx.sessions), 1, "the group's entry is the project's now");
        let backups = fx.sessions.with("main", |s| Ok(backup::list(s.conn())?)).unwrap();
        assert_eq!(backups.len(), 1);
        let undone = fx.sessions.with("main", |s| Ok(undo::run(s.conn(), false)?)).unwrap();
        assert!(undone.is_none(), "nothing from before leaving can be undone");
        flush_registry_writes();
        let projects = registry::list_projects(&registry::open_registry(&fx.reg).unwrap()).unwrap();
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].group_id, None);
        assert_eq!(fs::read(&fx.gfile).unwrap(), group_before, "the group file is unchanged");
    }

    #[test]
    fn restoring_the_backup_made_before_leaving_joins_the_group_again() {
        let fx = fixture();
        project_leave_group_impl(&fx.sessions, "main", None).unwrap();
        let name = fx.sessions.with("main", |s| Ok(backup::list(s.conn())?)).unwrap().pop().unwrap().name;

        crate::commands::backup::backup_restore_impl(&fx.sessions, "main", &name).unwrap();

        let info = fx.sessions.with("main", |s| s.info(None)).unwrap();
        assert_eq!(info.group_status.as_deref(), Some("attached"));
        assert_eq!(entry_count(&fx.sessions), 0, "the group's entry is the group's again");
    }

    #[test]
    fn leaving_refuses_while_another_window_has_the_project_or_the_group_is_away() {
        let fx = fixture();
        open_in(&fx.sessions, &fx.pfolder, "second");
        assert!(project_open_elsewhere_impl(&fx.sessions, "main").unwrap());
        let err = project_leave_group_impl(&fx.sessions, "main", None).unwrap_err();
        assert_eq!(err.code, "projectInUse");
        fx.sessions.remove("second");
        assert!(!project_open_elsewhere_impl(&fx.sessions, "main").unwrap());

        fs::rename(&fx.gfile, fx.gfile.with_extension("moved")).unwrap();
        fx.sessions.remove("main");
        open_in(&fx.sessions, &fx.pfolder, "main");
        let err = project_leave_group_impl(&fx.sessions, "main", None).unwrap_err();
        assert_eq!(err.code, "groupUnavailable");
        let (conn, _) = open_project(&fx.pfolder.join("novelink.db")).unwrap();
        assert!(meta_get(&conn, "group_id").unwrap().is_some(), "a refusal changes nothing");
        assert!(backup::list(&conn).unwrap().is_empty(), "a refusal makes no backup");
        let _ = open_group;
    }
}
