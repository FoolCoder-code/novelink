//! Removes project rows that point at a group entry or group type the group no longer has.
//! A project cannot write to its group, so deleting a group entry or type leaves these behind.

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

/// True when `col` names no lane of the project or of the attached group.
fn lane_gone(col: &str) -> String {
    format!("{col} NOT IN (SELECT id FROM main.lanes) AND {col} NOT IN (SELECT id FROM grp.lanes)")
}

/// One orphan rule: the rows of `table` that match `cond`. `set` is an UPDATE assignment, or `None` to delete.
struct Rule {
    table: &'static str,
    cond: String,
    set: Option<&'static str>,
}

impl Rule {
    fn exists_sql(&self) -> String {
        format!("EXISTS (SELECT 1 FROM {} WHERE {})", self.table, self.cond)
    }

    fn cleanup_sql(&self) -> String {
        match self.set {
            Some(set) => format!("UPDATE {} SET {set} WHERE {}", self.table, self.cond),
            None => format!("DELETE FROM {} WHERE {}", self.table, self.cond),
        }
    }
}

fn rules() -> Vec<Rule> {
    let stale_slot = "SELECT id FROM main.project_slots p
        WHERE NOT EXISTS (SELECT 1 FROM grp.entry_types t WHERE t.id = p.group_type_id)";
    let delete = |table, cond: String| Rule {
        table,
        cond,
        set: None,
    };
    vec![
        delete("main.entry_values", format!("slot_id IN ({stale_slot})")),
        delete("main.project_slot_values", format!("slot_id IN ({stale_slot})")),
        delete("main.project_slots", format!("id IN ({stale_slot})")),
        delete(
            "main.project_slot_overrides",
            "group_slot_id NOT IN (SELECT id FROM grp.slots)
             OR group_type_id NOT IN (SELECT id FROM grp.entry_types)"
                .to_string(),
        ),
        delete("main.project_slot_values", gone("group_entry_id")),
        delete(
            "relations",
            format!("{} OR {}", gone("source_entry_id"), gone("target_entry_id")),
        ),
        delete("event_participants", gone("entry_id")),
        delete("main.graph_positions", gone("entry_id")),
        delete("mentions", gone("entry_id")),
        delete("entry_value_overrides", gone("group_entry_id")),
        delete("main.entry_name_overrides", gone("group_entry_id")),
        delete("main.inherited_entries", gone("group_entry_id")),
        delete(
            "main.relation_overrides",
            "group_relation_id NOT IN (SELECT id FROM grp.relations)".to_string(),
        ),
        delete(
            "main.relation_alias_overrides",
            "group_alias_id NOT IN (SELECT id FROM grp.relation_aliases)".to_string(),
        ),
        delete(
            "main.relation_alias_additions",
            "group_relation_id NOT IN (SELECT id FROM grp.relations)".to_string(),
        ),
        delete(
            "main.event_placements",
            format!("{} OR {}", gone("entry_id"), lane_gone("lane_id")),
        ),
        delete(
            "main.event_placement_overrides",
            "group_entry_id NOT IN (SELECT id FROM grp.entries)".to_string(),
        ),
        Rule {
            table: "main.event_placement_overrides",
            cond: format!("lane_id IS NOT NULL AND {}", lane_gone("lane_id")),
            set: Some("lane_id = NULL"),
        },
        Rule {
            table: "events",
            cond: format!(
                "location_entry_id IS NOT NULL AND {}",
                gone("location_entry_id")
            ),
            set: Some("location_entry_id = NULL"),
        },
    ]
}

/// Clears project rows that reference an entry id absent from both the project and its group,
/// project slots whose group type is gone (with their values), and slot overrides whose group slot
/// or type is gone. Does nothing without an attached group.
/// A read-only check runs first, so a file with nothing to clean takes no write lock.
/// Returns the number of rows changed.
pub fn prune_orphan_rows(conn: &Connection) -> Result<usize> {
    let attached: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_database_list WHERE name = 'grp')",
        [],
        |r| r.get(0),
    )?;
    if !attached {
        return Ok(0);
    }
    let rules = rules();
    let probe = rules.iter().map(Rule::exists_sql).collect::<Vec<_>>().join(" OR ");
    let any: bool = conn.query_row(&format!("SELECT {probe}"), [], |r| r.get(0))?;
    if !any {
        return Ok(0);
    }
    let tx = begin_write(conn)?;
    let mut changed = 0;
    for rule in &rules {
        changed += tx.execute(&rule.cleanup_sql(), [])?;
    }
    tx.commit()?;
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::effective_entries::set_override;
    use crate::db::entries::{create_entry, delete_entry, set_value};
    use crate::db::project_slots::create_project_slot;
    use crate::db::types::{SlotKind, create_type, delete_type};
    use crate::db::{
        GroupStatus, create_group, create_project, meta_get, open_group, open_project,
    };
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
            "INSERT INTO entry_name_overrides VALUES ('gone', 'Old');
             INSERT INTO entry_name_overrides VALUES ('g1', 'Kept');
             INSERT INTO entry_value_overrides VALUES ('gone', 's1', '\"x\"');
             INSERT INTO entry_value_overrides VALUES ('g1', 's1', '\"x\"');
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
                "SELECT count(*) FROM entry_name_overrides WHERE group_entry_id = 'gone'"
            ),
            0
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM entry_name_overrides WHERE group_entry_id = 'g1'"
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

    /// Group `g` with type `人物` (entry `Ann`) and a project with project slot `身高` on it,
    /// `Ann` valued and an own entry `Bo` valued. Returns the project, the group path, type, slot and `Ann`.
    fn project_with_slot(dir: &Path) -> (Connection, PathBuf, String, String, String) {
        let gpath = dir.join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let t = create_type(&g, "人物", "entity-character", "circle").unwrap();
        let ann = create_entry(&g, &t.id, Some("Ann")).unwrap();
        drop(g);
        let ppath = dir.join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        let slot =
            create_project_slot(&conn, &t.id, "身高", SlotKind::Text, false, false, None).unwrap();
        set_override(&conn, &ann.id, &slot.id, "\"170\"").unwrap();
        let bo = create_entry(&conn, &t.id, Some("Bo")).unwrap();
        set_value(&conn, &bo.id, &slot.id, "\"180\"").unwrap();
        (conn, gpath, t.id, slot.id, ann.id)
    }

    #[test]
    fn project_slots_of_a_removed_group_type_go_with_their_values() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, gpath, type_id, slot_id, ann_id) = project_with_slot(dir.path());
        let g = open_group(&gpath).unwrap();
        delete_entry(&g, &ann_id).unwrap();
        delete_type(&g, &type_id).unwrap();
        drop(g);

        assert_eq!(prune_orphan_rows(&conn).unwrap(), 3);
        assert_eq!(count(&conn, "SELECT count(*) FROM project_slots"), 0);
        assert_eq!(count(&conn, "SELECT count(*) FROM project_slot_values"), 0);
        assert_eq!(
            count(
                &conn,
                &format!("SELECT count(*) FROM entry_values WHERE slot_id = '{slot_id}'")
            ),
            0
        );
        assert_eq!(prune_orphan_rows(&conn).unwrap(), 0);
    }

    #[test]
    fn project_slot_values_of_a_removed_group_entry_are_pruned() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _, slot_id, _) = project_with_slot(dir.path());
        conn.execute(
            "INSERT INTO project_slot_values (group_entry_id, slot_id, value_json) VALUES ('gone', ?1, '1')",
            [&slot_id],
        )
        .unwrap();

        assert_eq!(prune_orphan_rows(&conn).unwrap(), 1);
        assert_eq!(count(&conn, "SELECT count(*) FROM project_slots"), 1);
        assert_eq!(count(&conn, "SELECT count(*) FROM project_slot_values"), 1);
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

    #[test]
    fn event_placements_of_gone_entries_or_lanes_go_and_gone_lanes_unplace_overrides() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        conn.execute_batch(
            "INSERT INTO lanes (id, name, sort) VALUES ('l1', 'L', 0);
             INSERT INTO event_placements (entry_id, lane_id) VALUES ('p1', 'l1'), ('gone', 'l1'), ('p2', 'missing');
             INSERT INTO event_placement_overrides (group_entry_id, lane_id) VALUES ('g1', 'missing'), ('g2', NULL), ('gone', 'l1');",
        )
        .unwrap();
        prune_orphan_rows(&conn).unwrap();
        let placements: Vec<(String, String)> = conn
            .prepare("SELECT entry_id, lane_id FROM event_placements ORDER BY entry_id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(placements, [("p1".to_string(), "l1".to_string())]);
        let overrides: Vec<(String, Option<String>)> = conn
            .prepare("SELECT group_entry_id, lane_id FROM event_placement_overrides")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(overrides, [("g1".to_string(), None)]);
    }

    #[test]
    fn positions_of_entries_gone_from_both_files_are_removed() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        conn.execute_batch(
            "INSERT INTO graph_positions (entry_id, x, y, pinned) VALUES ('gone', 0, 0, 0), ('g1', 1, 1, 0), ('p1', 2, 2, 1);",
        )
        .unwrap();
        prune_orphan_rows(&conn).unwrap();
        let kept: Vec<String> = conn
            .prepare("SELECT entry_id FROM graph_positions ORDER BY entry_id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(kept, ["g1", "p1"]);
    }

    /// Holds the project file's write lock from a second connection. Returns that connection.
    fn hold_write_lock(dir: &Path) -> Connection {
        let (writer, _) = open_project(&dir.join("p.db")).unwrap();
        writer.execute_batch("BEGIN IMMEDIATE").unwrap();
        writer
    }

    #[test]
    fn clean_file_is_checked_without_a_write_lock() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        assert!(prune_orphan_rows(&conn).unwrap() > 0);

        let writer = hold_write_lock(dir.path());
        conn.busy_timeout(std::time::Duration::ZERO).unwrap();
        let before = conn.total_changes();
        assert_eq!(prune_orphan_rows(&conn).unwrap(), 0);
        assert_eq!(conn.total_changes(), before);
        writer.execute_batch("ROLLBACK").unwrap();
    }

    #[test]
    fn orphans_need_the_write_lock_and_are_cleaned_once_it_is_free() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        let writer = hold_write_lock(dir.path());
        conn.busy_timeout(std::time::Duration::ZERO).unwrap();
        assert!(prune_orphan_rows(&conn).is_err());

        writer.execute_batch("ROLLBACK").unwrap();
        assert!(prune_orphan_rows(&conn).unwrap() > 0);
        assert_eq!(prune_orphan_rows(&conn).unwrap(), 0);
    }

    #[test]
    fn overlay_rows_for_missing_group_ids_are_pruned() {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("g.db");
        drop(create_group(&gpath, "G").unwrap());
        let gid = meta_get(&open_group(&gpath).unwrap(), "id").unwrap().unwrap();
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((gid.as_str(), gpath.to_str().unwrap()))).unwrap());
        let conn = open_project(&ppath).unwrap().0;
        conn.execute_batch(
            "INSERT INTO main.inherited_entries (group_entry_id) VALUES ('gone');
             INSERT INTO main.relation_overrides (group_relation_id, deleted) VALUES ('gone', 1);
             INSERT INTO main.relation_alias_overrides (group_alias_id, deleted) VALUES ('gone', 1);
             INSERT INTO main.relation_alias_additions (id, group_relation_id, side, text, sort)
               VALUES ('ad1', 'gone', 'target', 'T', 0);",
        )
        .unwrap();
        assert_eq!(prune_orphan_rows(&conn).unwrap(), 4);
        for table in ["inherited_entries", "relation_overrides", "relation_alias_overrides", "relation_alias_additions"] {
            assert_eq!(count(&conn, &format!("SELECT count(*) FROM main.{table}")), 0, "{table}");
        }
    }

}
