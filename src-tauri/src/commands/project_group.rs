//! Commands of 群組與位置 that change which group the window's project belongs to.

use std::path::Path;

use crate::db::DbError;
use crate::ipc_error::IpcError;
use crate::session::{SessionInfo, Sessions};

pub fn project_leave_group_impl(_sessions: &Sessions, _label: &str, _registry: Option<&Path>) -> Result<SessionInfo, IpcError> {
    Err(DbError::Invalid("not built".into()).into())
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
    fn leaving_refuses_while_another_window_has_the_project_or_the_group_is_away() {
        let fx = fixture();
        open_in(&fx.sessions, &fx.pfolder, "second");
        let err = project_leave_group_impl(&fx.sessions, "main", None).unwrap_err();
        assert_eq!(err.code, "projectInUse");
        fx.sessions.remove("second");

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
