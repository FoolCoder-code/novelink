//! App-level registry (app.db): a cache of known projects and groups, plus global settings.
//! Rows are keyed by the folder's `meta.id`. The folder's own `novelink.db` is the source of truth.

use std::fs;
use std::path::Path;

use rusqlite::Connection;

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
}
