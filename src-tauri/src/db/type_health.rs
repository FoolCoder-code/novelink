//! Project entries whose type exists in neither the project nor its attached group.
//! A group type deleted from a group window cannot reach the project files, so these are only reported.

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use super::effective_entries::group_available;
use super::open::Result;
use super::visible::name_sql;

/// Rows returned by `orphan_type_entries`. `total` still counts every orphan.
pub const LIST_CAP: usize = 50;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MissingTypeEntry {
    pub entry_id: String,
    pub name: String,
    pub type_id: String,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TypeHealth {
    pub missing_type_entries: Vec<MissingTypeEntry>,
    pub total: i64,
}

/// Own entries whose type is in neither file. Empty without an available group, because a
/// missing group must not look like missing types. One statement, read-only.
pub fn orphan_type_entries(conn: &Connection) -> Result<TypeHealth> {
    if !group_available(conn).unwrap_or(false) {
        return Ok(TypeHealth::default());
    }
    let sql = format!(
        "SELECT e.id, {name}, e.type_id, COUNT(*) OVER ()
         FROM main.entries AS e
         WHERE NOT EXISTS (SELECT 1 FROM main.entry_types t WHERE t.id = e.type_id)
           AND NOT EXISTS (SELECT 1 FROM grp.entry_types g WHERE g.id = e.type_id)
         ORDER BY e.created_at, e.id
         LIMIT {LIST_CAP}",
        name = name_sql("main")
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut health = TypeHealth::default();
    let rows = stmt.query_map([], |r| {
        Ok((
            MissingTypeEntry {
                entry_id: r.get(0)?,
                name: r.get(1)?,
                type_id: r.get(2)?,
            },
            r.get::<_, i64>(3)?,
        ))
    })?;
    for row in rows {
        let (entry, total) = row?;
        health.total = total;
        health.missing_type_entries.push(entry);
    }
    Ok(health)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::create_entry;
    use crate::db::types::{create_type, delete_type};
    use crate::db::{
        GroupStatus, create_group, create_project, meta_get, open_group, open_project,
    };
    use std::path::{Path, PathBuf};
    use tempfile::TempDir;

    /// Returns `(group path, group id, group type id)`.
    fn group_with_type(dir: &Path) -> (PathBuf, String, String) {
        let path = dir.join("group.db");
        let g = create_group(&path, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let tid = create_type(&g, "場景", "entity-location", "circle")
            .unwrap()
            .id;
        (path, gid, tid)
    }

    fn attached(dir: &Path, gid: &str, gpath: &Path) -> Connection {
        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", Some((gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        conn
    }

    fn plain(dir: &Path) -> Connection {
        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", None).unwrap());
        open_project(&ppath).unwrap().0
    }

    /// Writes an entry row whose type id is not checked, as a deleted group type leaves it.
    fn raw_entry(conn: &Connection, id: &str, type_id: &str, created_at: i64) {
        conn.execute(
            "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES (?1, ?2, ?3, 0)",
            rusqlite::params![id, type_id, created_at],
        )
        .unwrap();
    }

    #[test]
    fn reports_own_entry_whose_group_type_was_deleted() {
        let dir = TempDir::new().unwrap();
        let (gpath, gid, tid) = group_with_type(dir.path());
        let p = attached(dir.path(), &gid, &gpath);
        let own = create_entry(&p, &tid, Some("Harbor")).unwrap().id;
        assert_eq!(orphan_type_entries(&p).unwrap().total, 0);

        let g = open_group(&gpath).unwrap();
        delete_type(&g, &tid).unwrap();
        drop(g);
        let health = orphan_type_entries(&p).unwrap();
        assert_eq!(health.total, 1);
        assert_eq!(health.missing_type_entries[0].entry_id, own);
        assert_eq!(health.missing_type_entries[0].name, "Harbor");
        assert_eq!(health.missing_type_entries[0].type_id, tid);
    }

    #[test]
    fn group_type_is_not_orphan_while_group_is_attached() {
        let dir = TempDir::new().unwrap();
        let (gpath, gid, tid) = group_with_type(dir.path());
        let p = attached(dir.path(), &gid, &gpath);
        create_entry(&p, &tid, Some("Harbor")).unwrap();
        assert_eq!(orphan_type_entries(&p).unwrap(), TypeHealth::default());
    }

    #[test]
    fn project_only_types_are_never_reported() {
        let dir = TempDir::new().unwrap();
        let p = plain(dir.path());
        let own_type = create_type(&p, "物件", "entity-item", "circle").unwrap().id;
        create_entry(&p, &own_type, Some("Key")).unwrap();
        assert_eq!(orphan_type_entries(&p).unwrap(), TypeHealth::default());
    }

    #[test]
    fn no_group_reports_nothing_even_for_unknown_type_ids() {
        let dir = TempDir::new().unwrap();
        let p = plain(dir.path());
        raw_entry(&p, "e1", "gone", 1);
        assert_eq!(orphan_type_entries(&p).unwrap(), TypeHealth::default());
    }

    #[test]
    fn caps_the_list_and_keeps_the_total() {
        let dir = TempDir::new().unwrap();
        let (gpath, gid, _) = group_with_type(dir.path());
        let p = attached(dir.path(), &gid, &gpath);
        for i in 0..(LIST_CAP as i64 + 7) {
            raw_entry(&p, &format!("e{i:03}"), "gone", i);
        }
        let health = orphan_type_entries(&p).unwrap();
        assert_eq!(health.total, LIST_CAP as i64 + 7);
        assert_eq!(health.missing_type_entries.len(), LIST_CAP);
        assert_eq!(health.missing_type_entries[0].entry_id, "e000");
    }

    #[test]
    fn group_window_reports_nothing() {
        let dir = TempDir::new().unwrap();
        let (gpath, _, _) = group_with_type(dir.path());
        let g = open_group(&gpath).unwrap();
        raw_entry(&g, "g1", "gone", 1);
        assert_eq!(orphan_type_entries(&g).unwrap(), TypeHealth::default());
    }

    #[test]
    fn configured_but_unavailable_group_reports_nothing() {
        let dir = TempDir::new().unwrap();
        let (gpath, gid, tid) = group_with_type(dir.path());
        let ppath = dir.path().join("project.db");
        {
            let p = attached(dir.path(), &gid, &gpath);
            create_entry(&p, &tid, Some("Harbor")).unwrap();
        }
        std::fs::remove_file(&gpath).unwrap();
        let (p, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Unavailable);
        raw_entry(&p, "e2", "gone", 1);
        assert_eq!(orphan_type_entries(&p).unwrap(), TypeHealth::default());
    }
}
