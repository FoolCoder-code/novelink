//! Commands of 群組與位置 that change which group the window's project belongs to.

use std::path::{Path, PathBuf};

use rusqlite::Connection;

use crate::commands::session::{move_member, record_project};
use crate::db::join_group::{SameNames, SameNamesFound, change_group, join_group, refuse_before_change, refuse_shared_rows, same_names};
use crate::db::leave_group::leave_group;
use crate::db::{DbError, GroupStatus, Kind, backup, meta_get, open_group, open_project, undo};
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

/// Backs the file up, runs `change`, then opens the file again so the session's group link, status and undo history
/// are fresh. The history stays on while `change` runs, so a refusal rolls back with it. A failure that already
/// changed the group link puts the backup back; a backup of a change that did not happen is dropped.
fn change_membership(
    conn: &mut Connection,
    status: &mut GroupStatus,
    folder: &Path,
    change: impl FnOnce(&Connection) -> Result<(), DbError>,
) -> Result<(), IpcError> {
    let link = meta_get(conn, "group_id")?;
    let saved = backup::make_kept(conn)?;
    if let Err(e) = change(conn) {
        let written = meta_get(conn, "group_id").map_or(true, |now| now != link);
        if let Some(saved) = saved {
            let restored = if written { restore_backup(conn, status, folder, &saved.name) } else { Ok(()) };
            if let Err(put_back) = restored.and_then(|()| backup::discard(conn, &saved.name)) {
                log::error!("project not put back after a failed group change: {put_back}");
            }
        }
        return Err(e.into());
    }
    match open_project(&folder.join(DB_FILE)) {
        Ok((fresh, fresh_status)) => {
            *conn = fresh;
            *status = fresh_status;
            restart_history(conn);
            Ok(())
        }
        Err(e) => {
            // The old connection's history names content that is gone.
            let _ = undo::stop(conn);
            restart_history(conn);
            Err(e.into())
        }
    }
}

/// Restores the backup and opens the file again, with a fresh undo history.
fn restore_backup(conn: &mut Connection, status: &mut GroupStatus, folder: &Path, name: &str) -> Result<(), DbError> {
    backup::restore(conn, Kind::Project, name)?;
    let (fresh, fresh_status) = open_project(&folder.join(DB_FILE))?;
    *conn = fresh;
    *status = fresh_status;
    restart_history(conn);
    Ok(())
}

/// The group file in a folder, with its `meta.id`. Anything else there is refused as `notGroup`.
fn target_group(group_folder: &str) -> Result<(PathBuf, String), IpcError> {
    let file = Path::new(group_folder).join(DB_FILE);
    let id = open_group(&file).ok().and_then(|group| meta_get(&group, "id").ok().flatten());
    id.map(|id| (file, id)).ok_or_else(|| refusal("notGroup"))
}

/// The group file that the project's link names, if any.
fn linked_group(conn: &Connection) -> Result<Option<PathBuf>, DbError> {
    Ok(meta_get(conn, "group_path")?.map(PathBuf::from))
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
            let old = linked_group(conn)?;
            change_membership(conn, group_status, path, leave_group)?;
            move_member(old.as_deref(), None, &id, path);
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

/// The type and calendar names that the project shares with the group in `group_folder`, for the join dialog. A
/// project in a group counts its group's names too, since changing group copies them first.
pub fn project_group_preview_impl(sessions: &Sessions, label: &str, group_folder: &str) -> Result<SameNamesFound, IpcError> {
    let (group_file, _) = target_group(group_folder)?;
    let target = open_group(&group_file)?;
    sessions.with(label, |s| {
        refuse_shared_rows(s.conn(), &target)?;
        Ok(same_names(s.conn(), &target)?)
    })
}

/// Joins the group in `group_folder`, keeping or merging same-name types as `mode` says. Refuses before any change
/// while another window has the project open, while the project is in a group, or when the folder holds no group.
pub fn project_join_group_impl(sessions: &Sessions, label: &str, registry: Option<&Path>, group_folder: &str, mode: SameNames) -> Result<SessionInfo, IpcError> {
    let (id, status) = project_state(sessions, label)?;
    if sessions.project_open_elsewhere(&id, label) {
        return Err(refusal("projectInUse"));
    }
    if status != GroupStatus::None {
        return Err(refusal("alreadyGrouped"));
    }
    let (group_file, group_id) = target_group(group_folder)?;
    sessions.with(label, |s| {
        if let Session::Project { conn, group_status, path } = s {
            change_membership(conn, group_status, path, |c| join_group(c, &group_file, &group_id, mode))?;
            move_member(None, Some(&group_file), &id, path);
            record_project(registry, conn, path);
        }
        s.info(registry)
    })
}

/// Leaves the group, then joins the one in `group_folder`, as one action with one backup. The new group's refusals
/// are checked before leaving; a join that still fails puts the backup back, so the project stays in its old group.
pub fn project_change_group_impl(sessions: &Sessions, label: &str, registry: Option<&Path>, group_folder: &str, mode: SameNames) -> Result<SessionInfo, IpcError> {
    let (id, status) = project_state(sessions, label)?;
    if sessions.project_open_elsewhere(&id, label) {
        return Err(refusal("projectInUse"));
    }
    if status != GroupStatus::Attached {
        return Err(refusal("groupUnavailable"));
    }
    let (group_file, group_id) = target_group(group_folder)?;
    sessions.with(label, |s| {
        if let Session::Project { conn, group_status, path } = s {
            if meta_get(conn, "group_id")?.as_deref() == Some(group_id.as_str()) {
                return Err(refusal("sameGroup"));
            }
            refuse_before_change(conn, &open_group(&group_file)?, mode)?;
            let old = linked_group(conn)?;
            change_membership(conn, group_status, path, |c| change_group(c, &group_file, &group_id, mode))?;
            move_member(old.as_deref(), Some(&group_file), &id, path);
            record_project(registry, conn, path);
        }
        s.info(registry)
    })
}

#[tauri::command(async)]
pub fn project_join_group(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
    group_folder: String,
    mode: SameNames,
) -> Result<SessionInfo, IpcError> {
    let registry = crate::commands::registry_path(&app).ok();
    project_join_group_impl(&state, window.label(), registry.as_deref(), &group_folder, mode)
}

/// The names that a join or change to the group in `group_folder` would find twice.
#[tauri::command(async)]
pub fn project_group_preview(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    group_folder: String,
) -> Result<SameNamesFound, IpcError> {
    project_group_preview_impl(&state, window.label(), &group_folder)
}

#[tauri::command(async)]
pub fn project_change_group(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
    group_folder: String,
    mode: SameNames,
) -> Result<SessionInfo, IpcError> {
    let registry = crate::commands::registry_path(&app).ok();
    project_change_group_impl(&state, window.label(), registry.as_deref(), &group_folder, mode)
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

    use crate::commands::session::{add_member, flush_registry_writes};
    use crate::db::entries::create_entry;
    use crate::db::{backup, create_group, create_project, list_types, meta_get, open_group, open_project, registry, seed_builtin_types, undo};
    use crate::session::Session;

    struct Fx {
        dir: tempfile::TempDir,
        sessions: Sessions,
        reg: PathBuf,
        gfile: PathBuf,
        pfolder: PathBuf,
        /// Held open, as a window of the group would.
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
        // The projects page already lists it in its group, so a change shows as a change of that row.
        let pid = sessions.with("main", |s| Ok(meta_get(s.conn(), "id")?.unwrap())).unwrap();
        registry::upsert_project(&conn, &pid, pfolder.to_str().unwrap(), "P", Some(&gid)).unwrap();
        Fx { dir, sessions, reg, gfile, pfolder, _group: group }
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
        let folder = fx.dir.path().join("h");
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

        let info = project_join_group_impl(&fx.sessions, "main", Some(&fx.reg), h.to_str().unwrap(), SameNames::Keep).unwrap();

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
        let err = project_join_group_impl(&fx.sessions, "main", None, h.to_str().unwrap(), SameNames::Keep).unwrap_err();
        assert_eq!(err.code, "alreadyGrouped");
        project_leave_group_impl(&fx.sessions, "main", None).unwrap();
        let err = project_join_group_impl(&fx.sessions, "main", None, fx.pfolder.to_str().unwrap(), SameNames::Keep).unwrap_err();
        assert_eq!(err.code, "notGroup");
        // Leaving copied the first group's Hero, and the second group has a Hero too.
        let err = project_join_group_impl(&fx.sessions, "main", None, h.to_str().unwrap(), SameNames::Keep).unwrap_err();
        assert_eq!((err.code.as_str(), err.message.as_str()), ("handleClash", "@Hero"));
        let info = fx.sessions.with("main", |s| s.info(None)).unwrap();
        assert_eq!(info.group_id, None);
    }

    #[test]
    fn changing_group_leaves_then_joins_as_one_action() {
        let fx = fixture();
        let h = second_group(&fx, "Wanderer");

        let info = project_change_group_impl(&fx.sessions, "main", Some(&fx.reg), h.to_str().unwrap(), SameNames::Keep).unwrap();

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

        let err = project_change_group_impl(&fx.sessions, "main", None, h.to_str().unwrap(), SameNames::Keep).unwrap_err();

        assert_eq!((err.code.as_str(), err.message.as_str()), ("handleClash", "@Hero"));
        let after = fx.sessions.with("main", |s| s.info(None)).unwrap();
        assert_eq!((after.group_id, after.group_status), (before.group_id, before.group_status));
        assert_eq!(entry_count(&fx.sessions), 0, "nothing was copied");
        let backups = fx.sessions.with("main", |s| Ok(backup::list(s.conn())?)).unwrap();
        assert!(backups.is_empty(), "the new group's refusal is found before leaving, so nothing is backed up or put back");
    }

    #[test]
    fn the_preview_refuses_a_group_the_project_left_before_asking_anything() {
        let fx = fixture();
        project_leave_group_impl(&fx.sessions, "main", None).unwrap();
        let err = project_group_preview_impl(&fx.sessions, "main", fx.gfile.parent().unwrap().to_str().unwrap()).unwrap_err();
        assert_eq!(err.code, "holdsGroupData");
    }

    #[test]
    fn the_preview_names_what_a_change_would_find_twice_and_a_merge_change_keeps_one_of_each() {
        let fx = fixture();
        let h = second_group(&fx, "Wanderer");
        let found = project_group_preview_impl(&fx.sessions, "main", h.to_str().unwrap()).unwrap();
        assert!(found.types.contains(&"角色".to_string()), "{found:?}");

        project_change_group_impl(&fx.sessions, "main", None, h.to_str().unwrap(), SameNames::Merge).unwrap();

        let own_characters: i64 = fx
            .sessions
            .with("main", |s| Ok(s.conn().query_row("SELECT count(*) FROM main.entry_types WHERE name = '角色'", [], |r| r.get(0)).map_err(DbError::from)?))
            .unwrap();
        assert_eq!(own_characters, 0, "the copied 角色 merged into the new group's");
        let mut names = group_names(&fx.sessions);
        names.sort();
        assert_eq!(names, ["Hero", "Wanderer"]);
    }

    #[test]
    fn a_refused_join_keeps_no_backup_and_the_undo_history() {
        let fx = fixture();
        project_leave_group_impl(&fx.sessions, "main", None).unwrap();
        let h = second_group(&fx, "Hero");
        fx.sessions.with("main", |s| Ok(crate::db::types::create_type(s.conn(), "魔法", "entity-item", "circle")?)).unwrap();
        assert_eq!(project_join_group_impl(&fx.sessions, "main", None, h.to_str().unwrap(), SameNames::Keep).unwrap_err().code, "handleClash");
        let kept = fx.sessions.with("main", |s| Ok(backup::list(s.conn())?)).unwrap();
        assert_eq!(kept.len(), 1, "only the backup made before leaving");
        let undone = fx.sessions.with("main", |s| Ok(undo::run(s.conn(), false)?)).unwrap();
        assert!(undone.is_some(), "a refused join keeps the undo history");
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
        project_leave_group_impl(&fx.sessions, "main", Some(&fx.reg)).unwrap();
        flush_registry_writes();
        assert_eq!(registry::list_projects(&registry::open_registry(&fx.reg).unwrap()).unwrap()[0].group_id, None);
        let name = fx.sessions.with("main", |s| Ok(backup::list(s.conn())?)).unwrap().pop().unwrap().name;

        assert!(name.starts_with("novelink-group-change-"), "{name}");

        crate::commands::backup::backup_restore_impl(&fx.sessions, "main", &name, Some(&fx.reg)).unwrap();

        let info = fx.sessions.with("main", |s| s.info(None)).unwrap();
        assert_eq!(info.group_status.as_deref(), Some("attached"));
        assert_eq!(entry_count(&fx.sessions), 0, "the group's entry is the group's again");
        flush_registry_writes();
        let projects = registry::list_projects(&registry::open_registry(&fx.reg).unwrap()).unwrap();
        assert_eq!(projects[0].group_id, info.group_id, "the projects page shows it in its group again");
    }

    #[test]
    fn a_restore_that_changes_the_group_waits_for_the_other_window() {
        let fx = fixture();
        project_leave_group_impl(&fx.sessions, "main", None).unwrap();
        let name = fx.sessions.with("main", |s| Ok(backup::list(s.conn())?)).unwrap().pop().unwrap().name;
        open_in(&fx.sessions, &fx.pfolder, "second");

        let err = crate::commands::backup::backup_restore_impl(&fx.sessions, "main", &name, None).unwrap_err();

        assert_eq!(err.code, "projectInUse");
        let info = fx.sessions.with("main", |s| s.info(None)).unwrap();
        assert_eq!(info.group_id, None, "nothing was restored");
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
    }

    fn members(gfile: &Path) -> Vec<String> {
        open_group(gfile)
            .unwrap()
            .prepare("SELECT path FROM members")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap()
    }

    /// Records the fixture's project in its group's member list, as opening it does.
    fn listed(fx: &Fx) {
        let pid = fx.sessions.with("main", |s| Ok(meta_get(s.conn(), "id")?.unwrap())).unwrap();
        add_member(&fx.gfile, &pid, &fx.pfolder).unwrap();
        assert_eq!(members(&fx.gfile).len(), 1);
    }

    #[test]
    fn leaving_takes_the_project_off_the_old_groups_member_list() {
        let fx = fixture();
        listed(&fx);
        project_leave_group_impl(&fx.sessions, "main", None).unwrap();
        assert!(members(&fx.gfile).is_empty());
    }

    #[test]
    fn changing_moves_the_project_from_the_old_groups_member_list_to_the_new_ones() {
        let fx = fixture();
        listed(&fx);
        let h = second_group(&fx, "Wanderer");
        project_change_group_impl(&fx.sessions, "main", None, h.to_str().unwrap(), SameNames::Keep).unwrap();
        assert!(members(&fx.gfile).is_empty());
        assert_eq!(members(&h.join("novelink.db")), [fx.pfolder.to_string_lossy().into_owned()]);
    }

    #[test]
    fn a_refused_change_keeps_the_member_lists_as_they_were() {
        let fx = fixture();
        listed(&fx);
        let h = second_group(&fx, "Hero");
        project_change_group_impl(&fx.sessions, "main", None, h.to_str().unwrap(), SameNames::Keep).unwrap_err();
        assert_eq!(members(&fx.gfile).len(), 1);
        assert!(members(&h.join("novelink.db")).is_empty());
    }

    #[test]
    fn restoring_a_backup_of_the_same_group_keeps_the_member_row_though_the_stored_path_differs() {
        let fx = fixture();
        listed(&fx);
        // The backup names the group's old folder; the group has moved since, and the open file names where it is now.
        let set_path = |path: String| {
            fx.sessions.with("main", |s| Ok(s.conn().execute("UPDATE main.meta SET value = ?1 WHERE key = 'group_path'", [path]).map_err(DbError::from)?)).unwrap();
        };
        set_path("elsewhere/novelink.db".into());
        let made = fx.sessions.with("main", |s| Ok(backup::make_kept(s.conn())?)).unwrap().unwrap();
        set_path(fx.gfile.to_string_lossy().into_owned());

        crate::commands::backup::backup_restore_impl(&fx.sessions, "main", &made.name, None).unwrap();

        assert_eq!(members(&fx.gfile).len(), 1, "the group did not change, so its member row stays");
    }

    #[test]
    fn restoring_the_backup_made_before_leaving_lists_the_project_in_its_group_again() {
        let fx = fixture();
        listed(&fx);
        project_leave_group_impl(&fx.sessions, "main", None).unwrap();
        let kept = fx.sessions.with("main", |s| Ok(backup::list(s.conn())?)).unwrap().into_iter().find(|b| b.kept).unwrap();

        crate::commands::backup::backup_restore_impl(&fx.sessions, "main", &kept.name, None).unwrap();

        assert_eq!(members(&fx.gfile), [fx.pfolder.to_string_lossy().into_owned()]);
    }
}
