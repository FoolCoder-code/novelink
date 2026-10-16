//! Schema DDL and migrations. Ids are TEXT (UUIDv7).
//! No cross-file FK: columns that point into the other file have no FK.

use rusqlite::Connection;

use super::open::{DbError, Kind, Result};

macro_rules! common_ddl {
    () => {
        "
CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) STRICT;

CREATE TABLE entry_types (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  shape TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE slots (
  id TEXT PRIMARY KEY NOT NULL,
  type_id TEXT NOT NULL REFERENCES entry_types(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('TEXT','LONG_TEXT','NUMBER','DATE','SELECT','MULTI_SELECT','TAGS','RELATION','LIST','TABLE','IMAGE')),
  required INTEGER NOT NULL DEFAULT 0,
  show_in_list INTEGER NOT NULL DEFAULT 0,
  options_json TEXT,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX slots_type ON slots(type_id);

CREATE TABLE entries (
  id TEXT PRIMARY KEY NOT NULL,
  type_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE entry_values (
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  slot_id TEXT NOT NULL,
  value_json TEXT NOT NULL,
  PRIMARY KEY (entry_id, slot_id)
) STRICT;

CREATE TABLE entry_aliases (
  id TEXT PRIMARY KEY NOT NULL,
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX entry_aliases_entry ON entry_aliases(entry_id);
CREATE UNIQUE INDEX entry_aliases_one_primary ON entry_aliases(entry_id) WHERE is_primary = 1;

CREATE TABLE relations (
  id TEXT PRIMARY KEY NOT NULL,
  source_entry_id TEXT NOT NULL,
  target_entry_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX relations_source ON relations(source_entry_id);
CREATE INDEX relations_target ON relations(target_entry_id);

CREATE TABLE relation_aliases (
  id TEXT PRIMARY KEY NOT NULL,
  relation_id TEXT NOT NULL REFERENCES relations(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX relation_aliases_relation ON relation_aliases(relation_id);

CREATE TABLE lanes (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE events (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  lane_id TEXT,
  start_year INTEGER,
  start_month INTEGER,
  start_day INTEGER,
  start_hour INTEGER,
  end_year INTEGER,
  end_month INTEGER,
  end_day INTEGER,
  end_hour INTEGER,
  precision TEXT CHECK (precision IN ('year','month','day','hour')),
  location_entry_id TEXT,
  scene_id TEXT,
  description TEXT,
  image TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE event_participants (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL,
  PRIMARY KEY (event_id, entry_id)
) STRICT;
"
    };
}

macro_rules! project_ddl {
    () => {
        "
CREATE TABLE manuscript_nodes (
  id TEXT PRIMARY KEY NOT NULL,
  parent_id TEXT REFERENCES manuscript_nodes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('volume','chapter','scene')),
  title TEXT NOT NULL,
  body_json TEXT,
  word_count INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX manuscript_nodes_parent ON manuscript_nodes(parent_id);

CREATE TABLE mentions (
  id TEXT PRIMARY KEY NOT NULL,
  scene_id TEXT NOT NULL REFERENCES manuscript_nodes(id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL,
  alias_id TEXT,
  position INTEGER NOT NULL
) STRICT;
CREATE INDEX mentions_scene ON mentions(scene_id);
CREATE INDEX mentions_entry ON mentions(entry_id);

CREATE TABLE entry_value_overrides (
  group_entry_id TEXT NOT NULL,
  slot_id TEXT NOT NULL,
  value_json TEXT NOT NULL,
  PRIMARY KEY (group_entry_id, slot_id)
) STRICT;

CREATE TABLE entry_alias_additions (
  id TEXT PRIMARY KEY NOT NULL,
  group_entry_id TEXT NOT NULL,
  text TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE event_overrides (
  group_event_id TEXT NOT NULL,
  field TEXT NOT NULL,
  value_json TEXT NOT NULL,
  PRIMARY KEY (group_event_id, field)
) STRICT;
"
    };
}

macro_rules! group_ddl {
    () => {
        "
CREATE TABLE members (
  project_id TEXT PRIMARY KEY NOT NULL,
  path TEXT NOT NULL
) STRICT;
"
    };
}

/// Version 1 = shared DDL plus the project-only tables.
pub const PROJECT_MIGRATIONS: &[&str] = &[concat!(common_ddl!(), project_ddl!())];

/// Version 1 = shared DDL plus the group-only tables.
pub const GROUP_MIGRATIONS: &[&str] = &[concat!(common_ddl!(), group_ddl!())];

/// Applies pending steps, one transaction each, bumping `user_version`.
/// Errors with `NewerSchema` if the file is newer than this build. Never downgrades.
pub fn migrate(conn: &mut Connection, kind: Kind) -> Result<()> {
    let steps = match kind {
        Kind::Project => PROJECT_MIGRATIONS,
        Kind::Group => GROUP_MIGRATIONS,
    };
    let supported = steps.len() as i64;
    let current: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if current > supported {
        return Err(DbError::NewerSchema {
            found: current,
            supported,
        });
    }
    for (index, sql) in steps.iter().enumerate().skip(current as usize) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.execute_batch(&format!("PRAGMA user_version = {}", index + 1))?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open::{create_group, create_project, open_group};
    use std::collections::BTreeSet;

    fn table_names(conn: &Connection) -> BTreeSet<String> {
        let mut stmt = conn
            .prepare(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
            )
            .unwrap();
        stmt.query_map([], |r| r.get::<_, String>(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    fn set(names: &[&str]) -> BTreeSet<String> {
        names.iter().map(|s| s.to_string()).collect()
    }

    const SHARED: &[&str] = &[
        "meta",
        "entry_types",
        "slots",
        "entries",
        "entry_values",
        "entry_aliases",
        "relations",
        "relation_aliases",
        "lanes",
        "events",
        "event_participants",
    ];
    const PROJECT_ONLY: &[&str] = &[
        "manuscript_nodes",
        "mentions",
        "entry_value_overrides",
        "entry_alias_additions",
        "event_overrides",
    ];
    const GROUP_ONLY: &[&str] = &["members"];

    fn version(conn: &Connection) -> i64 {
        conn.query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn project_tables_are_exact() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let mut expected = set(SHARED);
        expected.extend(set(PROJECT_ONLY));
        assert_eq!(table_names(&conn), expected);
    }

    #[test]
    fn group_tables_are_exact() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let mut expected = set(SHARED);
        expected.extend(set(GROUP_ONLY));
        assert_eq!(table_names(&conn), expected);
    }

    #[test]
    fn fresh_files_reach_version_one_and_migrate_is_noop() {
        let dir = tempfile::tempdir().unwrap();
        let mut g = create_group(&dir.path().join("g.db"), "G").unwrap();
        assert_eq!(version(&g), 1);
        migrate(&mut g, Kind::Group).unwrap();
        assert_eq!(version(&g), 1);
    }

    #[test]
    fn newer_schema_is_rejected_without_downgrade() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        drop(create_group(&path, "G").unwrap());
        let mut conn = open_group(&path).unwrap();
        conn.execute_batch("PRAGMA user_version = 99").unwrap();
        let err = migrate(&mut conn, Kind::Group).unwrap_err();
        assert!(matches!(
            err,
            DbError::NewerSchema {
                found: 99,
                supported: 1
            }
        ));
        assert_eq!(version(&conn), 99);
    }
}
