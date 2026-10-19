//! App-level registry (app.db): a cache of known projects and groups, plus global settings.
//! Rows are keyed by the folder's `meta.id`. The folder's own `novelink.db` is the source of truth.

use std::fs;
use std::path::Path;

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};

use super::ids;
use super::open::{DbError, Result, set_wal};
use super::tx::begin_write;

const REGISTRY_MIGRATIONS: &[&str] = &["
CREATE TABLE projects (
  id TEXT PRIMARY KEY NOT NULL,
  path TEXT NOT NULL,
  name TEXT NOT NULL,
  group_id TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  last_opened INTEGER NOT NULL,
  word_count INTEGER,
  entry_count INTEGER
) STRICT;
CREATE UNIQUE INDEX projects_path ON projects(path);

CREATE TABLE groups (
  id TEXT PRIMARY KEY NOT NULL,
  path TEXT NOT NULL,
  name TEXT NOT NULL,
  last_opened INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX groups_path ON groups(path);

CREATE TABLE settings (
  key TEXT PRIMARY KEY NOT NULL,
  value_json TEXT NOT NULL
) STRICT;
"];

/// Creates the parent directory, opens the file, sets pragmas and migrates.
pub fn open_registry(path: &Path) -> Result<Connection> {
    if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
        fs::create_dir_all(dir).map_err(|e| DbError::Invalid(format!("create directory: {e}")))?;
    }
    let mut conn = Connection::open(path)?;
    set_wal(&conn)?;
    conn.execute_batch("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;")?;
    migrate(&mut conn)?;
    Ok(conn)
}

/// Applies pending steps in one IMMEDIATE transaction each, bumping `user_version`.
/// Errors with `NewerSchema` if the file is newer than this build. Never downgrades.
fn migrate(conn: &mut Connection) -> Result<()> {
    let supported = REGISTRY_MIGRATIONS.len() as i64;
    let current: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if current > supported {
        return Err(DbError::NewerSchema {
            found: current,
            supported,
        });
    }
    for (index, sql) in REGISTRY_MIGRATIONS
        .iter()
        .enumerate()
        .skip(current as usize)
    {
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let applied: i64 = tx.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if applied > supported {
            return Err(DbError::NewerSchema {
                found: applied,
                supported,
            });
        }
        if applied > index as i64 {
            continue;
        }
        tx.execute_batch(sql)?;
        tx.execute_batch(&format!("PRAGMA user_version = {}", index + 1))?;
        tx.commit()?;
    }
    if current < supported {
        log::info!("schema migrated kind=registry from={current} to={supported}");
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRecord {
    pub id: String,
    pub path: String,
    pub name: String,
    pub group_id: Option<String>,
    pub archived: bool,
    pub last_opened: i64,
    pub word_count: Option<i64>,
    pub entry_count: Option<i64>,
    pub missing: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupRecord {
    pub id: String,
    pub path: String,
    pub name: String,
    pub last_opened: i64,
    pub project_count: i64,
    pub missing: bool,
}

fn is_missing(path: &str) -> bool {
    !Path::new(path).join("novelink.db").exists()
}

/// Upserts by `id`. Deletes another row at the same `path` first, in the same transaction.
pub fn upsert_project(
    conn: &Connection,
    id: &str,
    path: &str,
    name: &str,
    group_id: Option<&str>,
) -> Result<()> {
    let tx = begin_write(conn)?;
    tx.execute(
        "DELETE FROM projects WHERE path = ?1 AND id <> ?2",
        params![path, id],
    )?;
    tx.execute(
        "INSERT INTO projects (id, path, name, group_id, last_opened) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET path = excluded.path, name = excluded.name,
           group_id = excluded.group_id, last_opened = excluded.last_opened",
        params![id, path, name, group_id, ids::now_ms()],
    )?;
    tx.commit()?;
    Ok(())
}

/// Upserts by `id`. Deletes another row at the same `path` first, in the same transaction.
pub fn upsert_group(conn: &Connection, id: &str, path: &str, name: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    tx.execute(
        "DELETE FROM groups WHERE path = ?1 AND id <> ?2",
        params![path, id],
    )?;
    tx.execute(
        "INSERT INTO groups (id, path, name, last_opened) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET path = excluded.path, name = excluded.name,
           last_opened = excluded.last_opened",
        params![id, path, name, ids::now_ms()],
    )?;
    tx.commit()?;
    Ok(())
}

/// Registers a scanned project. An existing row keeps `last_opened`, `archived` and counts.
/// A new row takes `last_opened_hint`. Same stale-path rule as `upsert_project`.
pub fn register_scanned_project(
    conn: &Connection,
    id: &str,
    path: &str,
    name: &str,
    group_id: Option<&str>,
    last_opened_hint: i64,
) -> Result<()> {
    let tx = begin_write(conn)?;
    tx.execute(
        "DELETE FROM projects WHERE path = ?1 AND id <> ?2",
        params![path, id],
    )?;
    tx.execute(
        "INSERT INTO projects (id, path, name, group_id, last_opened) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET path = excluded.path, name = excluded.name,
           group_id = excluded.group_id",
        params![id, path, name, group_id, last_opened_hint],
    )?;
    tx.commit()?;
    Ok(())
}

/// Registers a scanned group. Same rules as `register_scanned_project`.
pub fn register_scanned_group(
    conn: &Connection,
    id: &str,
    path: &str,
    name: &str,
    last_opened_hint: i64,
) -> Result<()> {
    let tx = begin_write(conn)?;
    tx.execute(
        "DELETE FROM groups WHERE path = ?1 AND id <> ?2",
        params![path, id],
    )?;
    tx.execute(
        "INSERT INTO groups (id, path, name, last_opened) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET path = excluded.path, name = excluded.name",
        params![id, path, name, last_opened_hint],
    )?;
    tx.commit()?;
    Ok(())
}

/// Lists projects, most recently opened first. `missing` is computed from the folder.
pub fn list_projects(conn: &Connection) -> Result<Vec<ProjectRecord>> {
    let mut stmt = conn.prepare(
        "SELECT id, path, name, group_id, archived, last_opened, word_count, entry_count
         FROM projects ORDER BY last_opened DESC, name",
    )?;
    let rows = stmt
        .query_map([], |r| {
            let path: String = r.get(1)?;
            let missing = is_missing(&path);
            Ok(ProjectRecord {
                id: r.get(0)?,
                path,
                name: r.get(2)?,
                group_id: r.get(3)?,
                archived: r.get(4)?,
                last_opened: r.get(5)?,
                word_count: r.get(6)?,
                entry_count: r.get(7)?,
                missing,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Lists groups, most recently opened first. `project_count` skips archived projects.
pub fn list_groups(conn: &Connection) -> Result<Vec<GroupRecord>> {
    let mut stmt = conn.prepare(
        "SELECT g.id, g.path, g.name, g.last_opened,
           (SELECT count(*) FROM projects p WHERE p.group_id = g.id AND p.archived = 0)
         FROM groups g ORDER BY g.last_opened DESC, g.name",
    )?;
    let rows = stmt
        .query_map([], |r| {
            let path: String = r.get(1)?;
            let missing = is_missing(&path);
            Ok(GroupRecord {
                id: r.get(0)?,
                path,
                name: r.get(2)?,
                last_opened: r.get(3)?,
                project_count: r.get(4)?,
                missing,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// Sets the archived flag. Archived projects do not count toward a group's `project_count`.
pub fn set_archived(conn: &Connection, id: &str, archived: bool) -> Result<()> {
    let n = conn.execute(
        "UPDATE projects SET archived = ?2 WHERE id = ?1",
        params![id, archived],
    )?;
    affected(n, "project", id)
}

pub fn set_stats(conn: &Connection, id: &str, word_count: i64, entry_count: i64) -> Result<()> {
    let n = conn.execute(
        "UPDATE projects SET word_count = ?2, entry_count = ?3 WHERE id = ?1",
        params![id, word_count, entry_count],
    )?;
    affected(n, "project", id)
}

/// Removes the registry row only. No file on disk changes.
pub fn forget_project(conn: &Connection, id: &str) -> Result<()> {
    let n = conn.execute("DELETE FROM projects WHERE id = ?1", [id])?;
    affected(n, "project", id)
}

/// Removes the group row and clears `group_id` on its projects, in one transaction.
/// No file on disk changes.
pub fn forget_group(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    tx.execute(
        "UPDATE projects SET group_id = NULL WHERE group_id = ?1",
        [id],
    )?;
    let n = tx.execute("DELETE FROM groups WHERE id = ?1", [id])?;
    affected(n, "group", id)?;
    tx.commit()?;
    Ok(())
}

/// Tables of a project that hold data of its group, with the group column and the group table it
/// points at. Rows keyed by a group id are lost when the group goes.
const GROUP_ROWS: &[(&str, &str, &str)] = &[
    ("main.inherited_entries", "group_entry_id", "grp.entries"),
    (
        "main.entry_value_overrides",
        "group_entry_id",
        "grp.entries",
    ),
    ("main.entry_name_overrides", "group_entry_id", "grp.entries"),
    ("main.project_slot_values", "group_entry_id", "grp.entries"),
    (
        "main.event_placement_overrides",
        "group_entry_id",
        "grp.entries",
    ),
    (
        "main.relation_overrides",
        "group_relation_id",
        "grp.relations",
    ),
    (
        "main.relation_alias_overrides",
        "group_alias_id",
        "grp.relation_aliases",
    ),
    (
        "main.relation_alias_additions",
        "group_relation_id",
        "grp.relations",
    ),
    ("main.project_slot_overrides", "group_slot_id", "grp.slots"),
    ("main.relations", "source_entry_id", "grp.entries"),
    ("main.relations", "target_entry_id", "grp.entries"),
    ("main.mentions", "entry_id", "grp.entries"),
    ("main.graph_positions", "entry_id", "grp.entries"),
    ("main.event_placements", "entry_id", "grp.entries"),
    ("main.entries", "type_id", "grp.entry_types"),
];

/// Counts a project's rows that point at its attached group. Needs the group attached as `grp`.
pub fn group_only_rows(conn: &Connection) -> Result<i64> {
    let sum = GROUP_ROWS
        .iter()
        .map(|(table, column, source)| {
            format!("(SELECT count(*) FROM {table} WHERE {column} IN (SELECT id FROM {source}))")
        })
        .collect::<Vec<_>>()
        .join(" + ");
    Ok(conn.query_row(&format!("SELECT {sum}"), [], |r| r.get(0))?)
}

/// Clears the group link of a project opened with its group attached. Refuses inside the write
/// transaction while the project still holds group-only rows.
pub fn ungroup_project(conn: &Connection) -> Result<()> {
    let tx = begin_write(conn)?;
    if group_only_rows(&tx)? > 0 {
        return Err(DbError::Invalid(
            "project still holds group-only data".into(),
        ));
    }
    tx.execute(
        "DELETE FROM meta WHERE key IN ('group_id', 'group_path')",
        [],
    )?;
    tx.commit()?;
    Ok(())
}

fn affected(n: usize, kind: &str, id: &str) -> Result<()> {
    if n == 0 {
        Err(DbError::NotFound(format!("{kind} {id}")))
    } else {
        Ok(())
    }
}

pub fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT value_json FROM settings WHERE key = ?1",
            [key],
            |r| r.get(0),
        )
        .optional()?)
}

/// Stores a JSON value. Text that does not parse as JSON is rejected.
pub fn set_setting(conn: &Connection, key: &str, value_json: &str) -> Result<()> {
    if serde_json::from_str::<serde_json::Value>(value_json).is_err() {
        return Err(DbError::Invalid(format!("setting {key} is not JSON")));
    }
    conn.execute(
        "INSERT INTO settings (key, value_json) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![key, value_json],
    )?;
    Ok(())
}

/// Lists `(key, value_json)` pairs ordered by key.
pub fn list_settings(conn: &Connection) -> Result<Vec<(String, String)>> {
    let mut stmt = conn.prepare("SELECT key, value_json FROM settings ORDER BY key")?;
    let rows = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

pub fn delete_setting(conn: &Connection, key: &str) -> Result<()> {
    let n = conn.execute("DELETE FROM settings WHERE key = ?1", [key])?;
    affected(n, "setting", key)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Barrier;
    use std::thread;

    fn version(conn: &Connection) -> i64 {
        conn.query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn fresh_file_reaches_version_one_and_reopen_is_noop() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sub").join("app.db");
        let conn = open_registry(&path).unwrap();
        assert_eq!(version(&conn), 1);
        drop(conn);
        let conn = open_registry(&path).unwrap();
        assert_eq!(version(&conn), 1);
    }

    #[test]
    fn newer_schema_is_rejected_without_downgrade() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("app.db");
        drop(open_registry(&path).unwrap());
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch("PRAGMA user_version = 5").unwrap();
        let err = open_registry(&path).unwrap_err();
        assert!(matches!(
            err,
            DbError::NewerSchema {
                found: 5,
                supported: 1
            }
        ));
        assert_eq!(version(&conn), 5);
    }

    fn open_app(dir: &Path) -> Connection {
        open_registry(&dir.join("app.db")).unwrap()
    }

    fn folder(dir: &Path, name: &str, with_db: bool) -> String {
        let folder = dir.join(name);
        fs::create_dir_all(&folder).unwrap();
        if with_db {
            fs::write(folder.join("novelink.db"), b"").unwrap();
        }
        folder.to_str().unwrap().to_string()
    }

    #[test]
    fn project_upsert_updates_path_in_place_and_keeps_archived() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        upsert_project(&conn, "p1", "/a", "P", None).unwrap();
        conn.execute("UPDATE projects SET archived = 1 WHERE id = 'p1'", [])
            .unwrap();
        upsert_project(&conn, "p1", "/b", "P2", Some("g1")).unwrap();
        let rows = list_projects(&conn).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].path, "/b");
        assert_eq!(rows[0].name, "P2");
        assert_eq!(rows[0].group_id.as_deref(), Some("g1"));
        assert!(rows[0].archived);
    }

    #[test]
    fn project_upsert_at_existing_path_replaces_old_row() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        upsert_project(&conn, "old", "/a", "Old", None).unwrap();
        upsert_project(&conn, "new", "/a", "New", None).unwrap();
        let rows = list_projects(&conn).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, "new");
    }

    #[test]
    fn group_upsert_updates_path_and_replaces_row_at_same_path() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        upsert_group(&conn, "g1", "/a", "G").unwrap();
        upsert_group(&conn, "g1", "/b", "G2").unwrap();
        upsert_group(&conn, "g2", "/b", "Other").unwrap();
        let rows = list_groups(&conn).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, "g2");
        assert_eq!(rows[0].path, "/b");
    }

    #[test]
    fn missing_flips_when_novelink_db_appears_or_disappears() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        let pdir = folder(dir.path(), "p", false);
        let gdir = folder(dir.path(), "g", false);
        upsert_project(&conn, "p1", &pdir, "P", None).unwrap();
        upsert_group(&conn, "g1", &gdir, "G").unwrap();
        assert!(list_projects(&conn).unwrap()[0].missing);
        assert!(list_groups(&conn).unwrap()[0].missing);

        fs::write(Path::new(&pdir).join("novelink.db"), b"").unwrap();
        fs::write(Path::new(&gdir).join("novelink.db"), b"").unwrap();
        assert!(!list_projects(&conn).unwrap()[0].missing);
        assert!(!list_groups(&conn).unwrap()[0].missing);

        fs::remove_file(Path::new(&pdir).join("novelink.db")).unwrap();
        assert!(list_projects(&conn).unwrap()[0].missing);
    }

    #[test]
    fn lists_order_by_last_opened_then_name() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        upsert_project(&conn, "b", "/b", "B", None).unwrap();
        upsert_project(&conn, "c", "/c", "C", None).unwrap();
        upsert_project(&conn, "a", "/a", "A", None).unwrap();
        conn.execute_batch(
            "UPDATE projects SET last_opened = 10 WHERE id IN ('b', 'c');
             UPDATE projects SET last_opened = 20 WHERE id = 'a';",
        )
        .unwrap();
        let ids: Vec<String> = list_projects(&conn)
            .unwrap()
            .into_iter()
            .map(|p| p.id)
            .collect();
        assert_eq!(ids, ["a", "b", "c"]);
    }

    #[test]
    fn archive_toggles_and_unknown_id_is_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        upsert_project(&conn, "p1", "/a", "P", None).unwrap();
        set_archived(&conn, "p1", true).unwrap();
        assert!(list_projects(&conn).unwrap()[0].archived);
        set_archived(&conn, "p1", false).unwrap();
        assert!(!list_projects(&conn).unwrap()[0].archived);
        assert!(matches!(
            set_archived(&conn, "nope", true),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn project_count_ignores_archived_projects() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        upsert_group(&conn, "g1", "/g", "G").unwrap();
        upsert_project(&conn, "p1", "/p1", "P1", Some("g1")).unwrap();
        upsert_project(&conn, "p2", "/p2", "P2", Some("g1")).unwrap();
        set_archived(&conn, "p2", true).unwrap();
        assert_eq!(list_groups(&conn).unwrap()[0].project_count, 1);
    }

    #[test]
    fn stats_are_stored_and_unknown_id_is_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        upsert_project(&conn, "p1", "/a", "P", None).unwrap();
        set_stats(&conn, "p1", 1200, 14).unwrap();
        let p = &list_projects(&conn).unwrap()[0];
        assert_eq!((p.word_count, p.entry_count), (Some(1200), Some(14)));
        assert!(matches!(
            set_stats(&conn, "nope", 1, 1),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn forget_project_removes_row_but_not_folder() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        let pdir = folder(dir.path(), "p", true);
        upsert_project(&conn, "p1", &pdir, "P", None).unwrap();
        forget_project(&conn, "p1").unwrap();
        assert!(list_projects(&conn).unwrap().is_empty());
        assert!(Path::new(&pdir).join("novelink.db").exists());
        assert!(matches!(
            forget_project(&conn, "p1"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn forget_group_clears_project_group_id_and_keeps_projects() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        let gdir = folder(dir.path(), "g", true);
        upsert_group(&conn, "g1", &gdir, "G").unwrap();
        upsert_project(&conn, "p1", "/p1", "P1", Some("g1")).unwrap();
        forget_group(&conn, "g1").unwrap();
        assert!(list_groups(&conn).unwrap().is_empty());
        let projects = list_projects(&conn).unwrap();
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].group_id, None);
        assert!(Path::new(&gdir).join("novelink.db").exists());
        assert!(matches!(
            forget_group(&conn, "g1"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn settings_round_trip_and_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        assert_eq!(get_setting(&conn, "theme").unwrap(), None);
        set_setting(&conn, "theme", "\"dark\"").unwrap();
        set_setting(&conn, "theme", "{\"v\":2}").unwrap();
        assert_eq!(
            get_setting(&conn, "theme").unwrap().as_deref(),
            Some("{\"v\":2}")
        );
    }

    #[test]
    fn setting_rejects_non_json() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        assert!(matches!(
            set_setting(&conn, "k", "{oops"),
            Err(DbError::Invalid(_))
        ));
        assert_eq!(get_setting(&conn, "k").unwrap(), None);
    }

    #[test]
    fn settings_list_is_ordered_by_key_and_delete_works() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        set_setting(&conn, "b", "1").unwrap();
        set_setting(&conn, "a", "2").unwrap();
        let keys: Vec<String> = list_settings(&conn)
            .unwrap()
            .into_iter()
            .map(|(k, _)| k)
            .collect();
        assert_eq!(keys, ["a", "b"]);
        delete_setting(&conn, "a").unwrap();
        assert_eq!(get_setting(&conn, "a").unwrap(), None);
        assert!(matches!(
            delete_setting(&conn, "a"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn scanned_project_keeps_known_row_state_and_takes_hint_when_new() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        upsert_project(&conn, "p1", "/a", "P", None).unwrap();
        set_stats(&conn, "p1", 500, 3).unwrap();
        set_archived(&conn, "p1", true).unwrap();
        conn.execute("UPDATE projects SET last_opened = 42 WHERE id = 'p1'", [])
            .unwrap();
        register_scanned_project(&conn, "p1", "/b", "P2", Some("g1"), 7).unwrap();
        register_scanned_project(&conn, "p2", "/c", "C", None, 7).unwrap();
        let rows = list_projects(&conn).unwrap();
        let p1 = rows.iter().find(|p| p.id == "p1").unwrap();
        assert_eq!((p1.path.as_str(), p1.name.as_str()), ("/b", "P2"));
        assert_eq!(p1.group_id.as_deref(), Some("g1"));
        assert_eq!(p1.last_opened, 42);
        assert!(p1.archived);
        assert_eq!((p1.word_count, p1.entry_count), (Some(500), Some(3)));
        let p2 = rows.iter().find(|p| p.id == "p2").unwrap();
        assert_eq!(p2.last_opened, 7);
    }

    #[test]
    fn scanned_project_replaces_row_at_same_path() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        upsert_project(&conn, "old", "/a", "Old", None).unwrap();
        register_scanned_project(&conn, "new", "/a", "New", None, 1).unwrap();
        let rows = list_projects(&conn).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, "new");
    }

    #[test]
    fn scanned_group_keeps_last_opened_and_replaces_row_at_same_path() {
        let dir = tempfile::tempdir().unwrap();
        let conn = open_app(dir.path());
        register_scanned_group(&conn, "g1", "/a", "G", 9).unwrap();
        register_scanned_group(&conn, "g1", "/a", "G2", 100).unwrap();
        let rows = list_groups(&conn).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!((rows[0].name.as_str(), rows[0].last_opened), ("G2", 9));
        register_scanned_group(&conn, "g2", "/a", "Other", 5).unwrap();
        let rows = list_groups(&conn).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, "g2");
        assert_eq!(rows[0].last_opened, 5);
    }

    #[test]
    fn write_on_one_connection_is_visible_to_another() {
        let dir = tempfile::tempdir().unwrap();
        let writer = open_app(dir.path());
        let reader = open_app(dir.path());
        upsert_project(&writer, "p1", "/a", "P", None).unwrap();
        assert_eq!(list_projects(&reader).unwrap().len(), 1);
    }

    /// The registry has one step, so a hand-built v1 file is already complete.
    /// The race starts from an empty WAL file at version 0 instead.
    #[test]
    fn concurrent_first_opens_apply_the_registry_once() {
        for round in 0..10 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("app{round}.db"));
            let seed = Connection::open(&path).unwrap();
            seed.execute_batch("PRAGMA journal_mode = WAL").unwrap();
            drop(seed);
            let barrier = Barrier::new(2);
            let (a, b) = thread::scope(|s| {
                let a = s.spawn(|| {
                    barrier.wait();
                    open_registry(&path)
                });
                let b = s.spawn(|| {
                    barrier.wait();
                    open_registry(&path)
                });
                (a.join().unwrap(), b.join().unwrap())
            });
            assert_eq!(version(&a.unwrap()), 1);
            assert_eq!(version(&b.unwrap()), 1);
        }
    }

    /// Two threads open a missing `app.db`; both must succeed and reach WAL.
    #[test]
    fn concurrent_opens_of_a_missing_registry_both_succeed() {
        for round in 0..20 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("app{round}.db"));
            let barrier = Barrier::new(2);
            let (a, b) = thread::scope(|s| {
                let a = s.spawn(|| {
                    barrier.wait();
                    open_registry(&path)
                });
                let b = s.spawn(|| {
                    barrier.wait();
                    open_registry(&path)
                });
                (a.join().unwrap(), b.join().unwrap())
            });
            for conn in [a, b] {
                let conn = conn.unwrap();
                let mode: String = conn
                    .query_row("PRAGMA journal_mode", [], |r| r.get(0))
                    .unwrap();
                assert_eq!(mode, "wal");
            }
        }
    }
}
