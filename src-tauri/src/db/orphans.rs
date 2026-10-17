//! Removes project rows that point at a group entry the group no longer has.
//! A project cannot write to its group, so deleting a group entry leaves these behind.

use rusqlite::Connection;

use super::open::Result;
use super::tx::begin_write;

/// True when `col` names no entry in the project or in the attached group `grp`.
fn gone(col: &str) -> String {
    format!(
        "NOT EXISTS (SELECT 1 FROM main.entries WHERE id = {col})
         AND NOT EXISTS (SELECT 1 FROM grp.entries WHERE id = {col})"
    )
}

/// Clears project rows that reference an entry id absent from both the project and its group.
/// Does nothing without an attached group. Returns the number of rows changed.
pub fn prune_orphan_rows(conn: &Connection) -> Result<usize> {
    let tx = begin_write(conn)?;
    let attached: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_database_list WHERE name = 'grp')",
        [],
        |r| r.get(0),
    )?;
    if !attached {
        return Ok(0);
    }
    let statements = [
        format!(
            "DELETE FROM relations WHERE {} OR {}",
            gone("source_entry_id"),
            gone("target_entry_id")
        ),
        format!("DELETE FROM event_participants WHERE {}", gone("entry_id")),
        format!("DELETE FROM mentions WHERE {}", gone("entry_id")),
        format!(
            "DELETE FROM entry_value_overrides WHERE {}",
            gone("group_entry_id")
        ),
        format!(
            "DELETE FROM entry_alias_additions WHERE {}",
            gone("group_entry_id")
        ),
        format!(
            "UPDATE events SET location_entry_id = NULL
             WHERE location_entry_id IS NOT NULL AND {}",
            gone("location_entry_id")
        ),
    ];
    let mut changed = 0;
    for sql in &statements {
        changed += tx.execute(sql, [])?;
    }
    tx.commit()?;
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{GroupStatus, create_group, create_project, meta_get, open_project};
    use std::path::{Path, PathBuf};

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    fn insert_entry(conn: &Connection, id: &str) {
        conn.execute(
            "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES (?1, 't', 0, 0)",
            [id],
        )
        .unwrap();
    }

    /// Project `p1` and group `g1` are live. `gone` exists in neither.
    /// Returns the open project and the group path.
    fn project_with_group(dir: &Path) -> (Connection, PathBuf) {
        let gpath = dir.join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        insert_entry(&g, "g1");
        drop(g);
        let ppath = dir.join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        insert_entry(&conn, "p1");
        seed_rows(&conn);
        (conn, gpath)
    }

    /// One orphan and one live row in each table, with `gone` as the orphan entry id.
    fn seed_rows(conn: &Connection) {
        conn.execute_batch(
            "INSERT INTO entry_value_overrides VALUES ('gone', 's1', '\"x\"');
             INSERT INTO entry_value_overrides VALUES ('g1', 's1', '\"x\"');
             INSERT INTO entry_alias_additions (id, group_entry_id, text, sort) VALUES ('a1', 'gone', 'N', 0);
             INSERT INTO entry_alias_additions (id, group_entry_id, text, sort) VALUES ('a2', 'g1', 'N', 0);
             INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r1', 'p1', 'gone', 'k', 0);
             INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r2', 'p1', 'g1', 'k', 0);
             INSERT INTO relation_aliases (id, relation_id, text, sort) VALUES ('ra1', 'r1', 'N', 0);
             INSERT INTO manuscript_nodes (id, kind, title) VALUES ('sc1', 'scene', 'S');
             INSERT INTO events (id, title, location_entry_id, created_at, updated_at) VALUES ('ev1', 'T', 'gone', 0, 0);
             INSERT INTO events (id, title, location_entry_id, created_at, updated_at) VALUES ('ev2', 'T', 'g1', 0, 0);
             INSERT INTO event_participants (event_id, entry_id) VALUES ('ev1', 'gone');
             INSERT INTO event_participants (event_id, entry_id) VALUES ('ev1', 'p1');
             INSERT INTO event_participants (event_id, entry_id) VALUES ('ev2', 'g1');
             INSERT INTO mentions (id, scene_id, entry_id, alias_id, position) VALUES ('m1', 'sc1', 'gone', NULL, 0);
             INSERT INTO mentions (id, scene_id, entry_id, alias_id, position) VALUES ('m2', 'sc1', 'p1', NULL, 1);
             INSERT INTO mentions (id, scene_id, entry_id, alias_id, position) VALUES ('m3', 'sc1', 'g1', NULL, 2);",
        )
        .unwrap();
    }

    #[test]
    fn orphan_rows_are_removed_and_live_rows_kept() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());

        let changed = prune_orphan_rows(&conn).unwrap();

        assert_eq!(changed, 6);
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM entry_value_overrides WHERE group_entry_id = 'gone'"
            ),
            0
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM entry_value_overrides WHERE group_entry_id = 'g1'"
            ),
            1
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM entry_alias_additions WHERE group_entry_id = 'gone'"
            ),
            0
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM entry_alias_additions WHERE group_entry_id = 'g1'"
            ),
            1
        );
        assert_eq!(
            count(&conn, "SELECT count(*) FROM relations WHERE id = 'r1'"),
            0
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM relation_aliases WHERE relation_id = 'r1'"
            ),
            0
        );
        assert_eq!(
            count(&conn, "SELECT count(*) FROM relations WHERE id = 'r2'"),
            1
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM event_participants WHERE entry_id = 'gone'"
            ),
            0
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM event_participants WHERE entry_id IN ('p1', 'g1')"
            ),
            2
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM mentions WHERE entry_id = 'gone'"
            ),
            0
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM mentions WHERE entry_id IN ('p1', 'g1')"
            ),
            2
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM events WHERE id = 'ev1' AND location_entry_id IS NULL"
            ),
            1
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM events WHERE id = 'ev2' AND location_entry_id = 'g1'"
            ),
            1
        );
    }

    #[test]
    fn running_twice_removes_nothing_more() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        assert!(prune_orphan_rows(&conn).unwrap() > 0);

        assert_eq!(prune_orphan_rows(&conn).unwrap(), 0);
        assert_eq!(count(&conn, "SELECT count(*) FROM relations"), 1);
    }

    #[test]
    fn no_group_attached_removes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", None).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::None);
        seed_rows(&conn);

        assert_eq!(prune_orphan_rows(&conn).unwrap(), 0);
        assert_eq!(count(&conn, "SELECT count(*) FROM relations"), 2);
        assert_eq!(count(&conn, "SELECT count(*) FROM mentions"), 3);
    }

    #[test]
    fn unavailable_group_removes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("missing.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        drop(g);
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        std::fs::remove_file(&gpath).unwrap();
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Unavailable);
        seed_rows(&conn);

        assert_eq!(prune_orphan_rows(&conn).unwrap(), 0);
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM mentions WHERE entry_id = 'gone'"
            ),
            1
        );
    }
}
