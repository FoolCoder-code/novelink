//! App-level registry (app.db): a cache of known projects and groups, plus global settings.
//! Rows are keyed by the folder's `meta.id`. The folder's own `novelink.db` is the source of truth.

use std::fs;
use std::path::Path;

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use super::ids;
use super::open::{DbError, Result};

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
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;",
    )?;
    migrate(&conn)?;
    Ok(conn)
}

/// Applies pending steps in one transaction each, bumping `user_version`.
/// Errors with `NewerSchema` if the file is newer than this build. Never downgrades.
fn migrate(conn: &Connection) -> Result<()> {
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
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(sql)?;
        tx.execute_batch(&format!("PRAGMA user_version = {}", index + 1))?;
        tx.commit()?;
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
    let tx = conn.unchecked_transaction()?;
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
    let tx = conn.unchecked_transaction()?;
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

#[cfg(test)]
mod tests {
    use super::*;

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
}
