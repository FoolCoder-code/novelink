use std::fs;
use std::path::Path;

use rusqlite::Connection;

use super::walk::DB_FILE;
use crate::commands::session::flush_registry_writes;
use crate::db::registry::{self, GroupRecord, group_only_rows, ungroup_project};
use crate::db::{DbError, GroupStatus, meta_get, open_group, open_project};
use crate::ipc_error::IpcError;
use crate::session::Sessions;

#[tauri::command(async)]
pub fn registry_groups(app: tauri::AppHandle) -> Result<Vec<GroupRecord>, IpcError> {
    registry_groups_impl(&crate::commands::registry_path(&app)?)
}

pub fn registry_groups_impl(registry: &Path) -> Result<Vec<GroupRecord>, IpcError> {
    flush_registry_writes();
    Ok(registry::list_groups(&registry::open_registry(registry)?)?)
}

#[tauri::command(async)]
pub fn registry_forget_group(app: tauri::AppHandle, id: String) -> Result<(), IpcError> {
    registry_forget_group_impl(&crate::commands::registry_path(&app)?, &id)
}

pub fn registry_forget_group_impl(registry: &Path, id: &str) -> Result<(), IpcError> {
    Ok(registry::forget_group(
        &registry::open_registry(registry)?,
        id,
    )?)
}

#[tauri::command(async)]
pub fn registry_delete_group(
    app: tauri::AppHandle,
    sessions: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    registry_delete_group_impl(&sessions, &crate::commands::registry_path(&app)?, &id)
}

/// Deletes the group folder and its registry row. Member projects stay, ungrouped.
/// Refuses before any write when a linked member still holds group-only data.
pub fn registry_delete_group_impl(
    sessions: &Sessions,
    registry: &Path,
    id: &str,
) -> Result<(), IpcError> {
    if sessions.group_in_use(id) {
        return Err(refusal("groupInUse"));
    }
    flush_registry_writes();
    let conn = registry::open_registry(registry)?;
    let group = registry::list_groups(&conn)?
        .into_iter()
        .find(|g| g.id == id)
        .ok_or_else(|| DbError::NotFound(format!("group {id}")))?;
    let folder = Path::new(&group.path);
    let gconn = open_group(&folder.join(DB_FILE)).map_err(|_| refusal("notGroup"))?;
    let symlink = fs::symlink_metadata(folder).map_or(true, |m| m.file_type().is_symlink());
    if symlink || meta_get(&gconn, "id")?.as_deref() != Some(id) {
        return Err(refusal("notGroup"));
    }
    if has_nested_database(folder) {
        return Err(refusal("groupFolderNested"));
    }
    let mut members = group_members(&gconn)?;
    members.extend(
        registry::list_projects(&conn)?
            .into_iter()
            .filter(|p| p.group_id.as_deref() == Some(id))
            .map(|p| (p.id, p.path)),
    );
    members.sort();
    members.dedup_by(|a, b| a.0 == b.0);

    // The group stays open: a read-only ATTACH of a closed WAL file fails.
    let mut linked: Vec<Connection> = Vec::new();
    let mut blocked: Vec<String> = Vec::new();
    for (pid, ppath) in &members {
        let Some((pconn, status, name)) = linked_member(Path::new(ppath), pid, id) else {
            continue;
        };
        if status == GroupStatus::Attached && group_only_rows(&pconn)? == 0 {
            linked.push(pconn);
        } else {
            blocked.push(name);
        }
    }
    if !blocked.is_empty() {
        return Err(refusal_with("groupHasData", blocked.join("、")));
    }
    for pconn in &linked {
        ungroup_project(pconn)?;
    }
    drop(linked);
    drop(gconn);

    fs::remove_dir_all(folder)
        .map_err(|e| DbError::Invalid(format!("delete group folder: {e}")))?;
    registry::forget_group(&conn, id)?;
    Ok(())
}

fn refusal(code: &str) -> IpcError {
    refusal_with(code, String::new())
}

fn refusal_with(code: &str, message: String) -> IpcError {
    IpcError {
        code: code.into(),
        message,
    }
}

/// Members recorded in the group file, as `(project_id, folder)`.
fn group_members(gconn: &Connection) -> Result<Vec<(String, String)>, DbError> {
    let mut stmt = gconn.prepare("SELECT project_id, path FROM members")?;
    let rows = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(rows)
}

/// Opens a member folder whose file is that project and still links to the group. Unreachable
/// or unrelated folders return None.
fn linked_member(folder: &Path, pid: &str, gid: &str) -> Option<(Connection, GroupStatus, String)> {
    let (conn, status) = open_project(&folder.join(DB_FILE)).ok()?;
    let meta = |key: &str| meta_get(&conn, key).ok().flatten();
    if meta("id").as_deref() != Some(pid) || meta("group_id").as_deref() != Some(gid) {
        return None;
    }
    let name = meta("name").unwrap_or_default();
    Some((conn, status, name))
}

/// True when a folder below `dir` holds a database. Such a project would be deleted with the folder.
pub fn has_nested_database(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return true;
    };
    entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .any(|e| {
            let sub = e.path();
            sub.join(DB_FILE).exists() || has_nested_database(&sub)
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::registry::registry_groups_impl;
    use crate::commands::registry::registry_projects_impl;
    use crate::commands::registry::test_support::*;
    use rusqlite::params;
    use std::path::PathBuf;

    /// Registers group `g` at `dir/g`. Returns the registry path, group id and group folder.
    fn setup(dir: &Path) -> (PathBuf, String, PathBuf) {
        let reg = registry_at(dir);
        let gid = group_at(dir, "g");
        let gdir = dir.join("g");
        let conn = registry::open_registry(&reg).unwrap();
        registry::upsert_group(&conn, &gid, gdir.to_str().unwrap(), "g").unwrap();
        (reg, gid, gdir)
    }

    /// Creates `dir/rel` as a project of the group and records it in the group and the registry.
    fn add_member(dir: &Path, reg: &Path, gid: &str, gdir: &Path, rel: &str) -> String {
        let folder = dir.join(rel);
        let gfile = gdir.join(DB_FILE);
        let pid = project_at(dir, rel, Some((gid, gfile.to_str().unwrap())));
        let group = open_group(&gdir.join(DB_FILE)).unwrap();
        group
            .execute(
                "INSERT INTO members (project_id, path) VALUES (?1, ?2)",
                params![pid, folder.to_str().unwrap()],
            )
            .unwrap();
        let conn = registry::open_registry(reg).unwrap();
        registry::upsert_project(&conn, &pid, folder.to_str().unwrap(), rel, Some(gid)).unwrap();
        pid
    }

    #[test]
    fn delete_refuses_a_folder_that_is_not_a_group() {
        let dir = tempfile::tempdir().unwrap();
        let reg = registry_at(dir.path());
        project_at(dir.path(), "p", None);
        let conn = registry::open_registry(&reg).unwrap();
        registry::upsert_group(&conn, "g1", dir.path().join("p").to_str().unwrap(), "G").unwrap();
        drop(conn);

        let err = registry_delete_group_impl(&Sessions::default(), &reg, "g1").unwrap_err();
        assert_eq!(err.code, "notGroup");
        assert!(dir.path().join("p").join(DB_FILE).exists());
        assert_eq!(registry_groups_impl(&reg).unwrap().len(), 1);
    }

    #[test]
    fn delete_refuses_a_member_that_still_has_inherited_entries() {
        let dir = tempfile::tempdir().unwrap();
        let (reg, gid, gdir) = setup(dir.path());
        add_member(dir.path(), &reg, &gid, &gdir, "p1");
        open_group(&gdir.join(DB_FILE))
            .unwrap()
            .execute("INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('e1', 't', 0, 0)", [])
            .unwrap();
        let (conn, _) = open_project(&dir.path().join("p1").join(DB_FILE)).unwrap();
        conn.execute(
            "INSERT INTO inherited_entries (group_entry_id) VALUES ('e1')",
            [],
        )
        .unwrap();
        drop(conn);

        let err = registry_delete_group_impl(&Sessions::default(), &reg, &gid).unwrap_err();
        assert_eq!(err.code, "groupHasData");
        assert_eq!(err.message, "p1");
        assert!(gdir.join(DB_FILE).exists());
        let (conn, _) = open_project(&dir.path().join("p1").join(DB_FILE)).unwrap();
        assert_eq!(meta_get(&conn, "group_id").unwrap(), Some(gid));
    }

    #[test]
    fn delete_refuses_a_group_that_a_window_holds_open() {
        let dir = tempfile::tempdir().unwrap();
        let (reg, gid, gdir) = setup(dir.path());
        let sessions = Sessions::default();
        sessions.insert(
            "w",
            crate::session::Session::Group {
                conn: open_group(&gdir.join(DB_FILE)).unwrap(),
                path: gdir.clone(),
            },
        );

        let err = registry_delete_group_impl(&sessions, &reg, &gid).unwrap_err();
        assert_eq!(err.code, "groupInUse");
        assert!(gdir.join(DB_FILE).exists());

        sessions.remove("w");
        registry_delete_group_impl(&sessions, &reg, &gid).unwrap();
        assert!(!gdir.exists());
    }

    #[test]
    fn delete_refuses_a_project_nested_in_the_group_folder() {
        let dir = tempfile::tempdir().unwrap();
        let (reg, gid, gdir) = setup(dir.path());
        project_at(dir.path(), "g/sub", None);

        let err = registry_delete_group_impl(&Sessions::default(), &reg, &gid).unwrap_err();
        assert_eq!(err.code, "groupFolderNested");
        assert!(gdir.join("sub").join(DB_FILE).exists());
    }

    #[cfg(unix)]
    #[test]
    fn delete_refuses_a_group_path_that_is_a_symlink() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("real");
        let gid = group_at(dir.path(), "real");
        let link = dir.path().join("g");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let reg = registry_at(dir.path());
        let conn = registry::open_registry(&reg).unwrap();
        registry::upsert_group(&conn, &gid, link.to_str().unwrap(), "g").unwrap();
        drop(conn);

        let err = registry_delete_group_impl(&Sessions::default(), &reg, &gid).unwrap_err();
        assert_eq!(err.code, "notGroup");
        assert!(real.join(DB_FILE).exists());
    }

    #[test]
    fn delete_removes_only_the_group_folder_and_keeps_clean_members() {
        let dir = tempfile::tempdir().unwrap();
        let (reg, gid, gdir) = setup(dir.path());
        let p1 = add_member(dir.path(), &reg, &gid, &gdir, "p1");
        add_member(dir.path(), &reg, &gid, &gdir, "p2");
        add_member(dir.path(), &reg, &gid, &gdir, "p3");
        fs::remove_dir_all(dir.path().join("p3")).unwrap();
        fs::write(dir.path().join("keep.txt"), b"x").unwrap();

        registry_delete_group_impl(&Sessions::default(), &reg, &gid).unwrap();

        assert!(!gdir.exists());
        assert!(dir.path().join("p1").join(DB_FILE).exists());
        assert!(dir.path().join("p2").join(DB_FILE).exists());
        assert!(dir.path().join("keep.txt").exists());
        assert!(registry_groups_impl(&reg).unwrap().is_empty());
        let projects = registry_projects_impl(&reg).unwrap();
        assert!(projects.iter().all(|p| p.group_id.is_none()));
        let (conn, status) = open_project(&dir.path().join("p1").join(DB_FILE)).unwrap();
        assert_eq!(status, GroupStatus::None);
        assert_eq!(meta_get(&conn, "group_id").unwrap(), None);
        assert_eq!(meta_get(&conn, "group_path").unwrap(), None);
        assert_eq!(meta_get(&conn, "id").unwrap(), Some(p1));
    }
}
