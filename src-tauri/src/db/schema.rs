//! Schema DDL and migrations. Ids are TEXT (UUIDv7).
//! No cross-file FK: columns that point into the other file have no FK.

use rusqlite::{Connection, TransactionBehavior};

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

macro_rules! shared_v2_ddl {
    () => {
        "
CREATE UNIQUE INDEX relations_unique_kind ON relations(source_entry_id, target_entry_id, kind);
CREATE UNIQUE INDEX relation_aliases_unique_text ON relation_aliases(relation_id, text);
CREATE UNIQUE INDEX entry_aliases_unique_text ON entry_aliases(entry_id, text);
"
    };
}

macro_rules! project_v2_ddl {
    () => {
        "
CREATE UNIQUE INDEX entry_alias_additions_unique_text ON entry_alias_additions(group_entry_id, text);
"
    };
}

/// Version 1 = shared DDL plus the project-only tables. Version 2 = unique indexes.
pub const PROJECT_MIGRATIONS: &[&str] = &[
    concat!(common_ddl!(), project_ddl!()),
    concat!(shared_v2_ddl!(), project_v2_ddl!()),
];

/// Version 1 = shared DDL plus the group-only tables. Version 2 = unique indexes.
pub const GROUP_MIGRATIONS: &[&str] = &[concat!(common_ddl!(), group_ddl!()), shared_v2_ddl!()];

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
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open::{create_group, create_project, meta_set, open_group, open_project};
    use std::collections::BTreeSet;
    use std::sync::Barrier;
    use std::thread;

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
    fn fresh_files_reach_version_two_and_migrate_is_noop() {
        let dir = tempfile::tempdir().unwrap();
        let mut g = create_group(&dir.path().join("g.db"), "G").unwrap();
        assert_eq!(version(&g), 2);
        migrate(&mut g, Kind::Group).unwrap();
        assert_eq!(version(&g), 2);
        let mut p = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        assert_eq!(version(&p), 2);
        migrate(&mut p, Kind::Project).unwrap();
        assert_eq!(version(&p), 2);
    }

    #[test]
    fn version_one_file_upgrades_and_keeps_data() {
        let cases = [
            (Kind::Project, PROJECT_MIGRATIONS),
            (Kind::Group, GROUP_MIGRATIONS),
        ];
        for (kind, steps) in cases {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("v1.db");
            let mut conn = Connection::open(&path).unwrap();
            conn.execute_batch(steps[0]).unwrap();
            conn.execute_batch("PRAGMA user_version = 1").unwrap();
            insert_entry(&conn, "e1");
            conn.execute(
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('a1', 'e1', 'Name', 0, 0)",
                [],
            )
            .unwrap();

            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), 2);
            let kept: i64 = conn
                .query_row("SELECT count(*) FROM entry_aliases", [], |r| r.get(0))
                .unwrap();
            assert_eq!(kept, 1);
            let dup = conn.execute(
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('a2', 'e1', 'Name', 0, 1)",
                [],
            );
            assert!(dup.is_err());
        }
    }

    fn insert_entry(conn: &Connection, id: &str) {
        conn.execute(
            "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES (?1, 't', 0, 0)",
            [id],
        )
        .unwrap();
    }

    /// Opens two connections to one file, seeded with entries `e1`, `e2` and relation `r1`.
    fn two_connections(dir: &std::path::Path, project: bool) -> (Connection, Connection) {
        let path = dir.join("f.db");
        let writer = if project {
            create_project(&path, "P", None).unwrap()
        } else {
            create_group(&path, "G").unwrap()
        };
        let other = if project {
            open_project(&path).unwrap().0
        } else {
            open_group(&path).unwrap()
        };
        insert_entry(&writer, "e1");
        insert_entry(&writer, "e2");
        writer
            .execute(
                "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r1', 'e1', 'e2', 'k', 0)",
                [],
            )
            .unwrap();
        (writer, other)
    }

    /// Writes `first` on one connection, then expects `dup` on the other to fail as `Invalid`.
    fn assert_duplicate_rejected(writer: &Connection, other: &Connection, first: &str, dup: &str) {
        writer.execute(first, []).unwrap();
        let err = DbError::from(other.execute(dup, []).unwrap_err());
        assert!(matches!(err, DbError::Invalid(_)), "got {err:?}");
    }

    #[test]
    fn shared_unique_indexes_reject_duplicates_across_connections() {
        for project in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let (writer, other) = two_connections(dir.path(), project);
            assert_duplicate_rejected(
                &writer,
                &other,
                "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r2', 'e1', 'e2', 'k2', 0)",
                "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r3', 'e1', 'e2', 'k2', 0)",
            );
            assert_duplicate_rejected(
                &writer,
                &other,
                "INSERT INTO relation_aliases (id, relation_id, text, sort) VALUES ('ra1', 'r1', 'x', 0)",
                "INSERT INTO relation_aliases (id, relation_id, text, sort) VALUES ('ra2', 'r1', 'x', 1)",
            );
            assert_duplicate_rejected(
                &writer,
                &other,
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('ea1', 'e1', 'Name', 0, 0)",
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('ea2', 'e1', 'Name', 0, 1)",
            );
        }
    }

    #[test]
    fn project_alias_additions_reject_duplicates_across_connections() {
        let dir = tempfile::tempdir().unwrap();
        let (writer, other) = two_connections(dir.path(), true);
        assert_duplicate_rejected(
            &writer,
            &other,
            "INSERT INTO entry_alias_additions (id, group_entry_id, text, sort) VALUES ('ad1', 'e1', 'Nick', 0)",
            "INSERT INTO entry_alias_additions (id, group_entry_id, text, sort) VALUES ('ad2', 'e1', 'Nick', 1)",
        );
    }

    #[test]
    fn same_alias_text_on_different_owners_is_allowed() {
        let dir = tempfile::tempdir().unwrap();
        let (writer, other) = two_connections(dir.path(), true);
        writer
            .execute(
                "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r2', 'e1', 'e2', 'other', 0)",
                [],
            )
            .unwrap();
        other
            .execute(
                "INSERT INTO relation_aliases (id, relation_id, text, sort) VALUES ('ra1', 'r1', 'x', 0)",
                [],
            )
            .unwrap();
        other
            .execute(
                "INSERT INTO relation_aliases (id, relation_id, text, sort) VALUES ('ra2', 'r2', 'x', 0)",
                [],
            )
            .unwrap();
        other
            .execute(
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('ea1', 'e1', 'Name', 0, 0)",
                [],
            )
            .unwrap();
        other
            .execute(
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('ea2', 'e2', 'Name', 0, 0)",
                [],
            )
            .unwrap();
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
                supported: 2
            }
        ));
        assert_eq!(version(&conn), 99);
    }

    #[test]
    fn version_three_file_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let mut conn = open_project(&path).unwrap().0;
        conn.execute_batch("PRAGMA user_version = 3").unwrap();
        let err = migrate(&mut conn, Kind::Project).unwrap_err();
        assert!(matches!(
            err,
            DbError::NewerSchema {
                found: 3,
                supported: 2
            }
        ));
        assert_eq!(version(&conn), 3);
    }

    #[test]
    fn concurrent_opens_of_version_one_file_apply_each_step_once() {
        let cases = [
            (Kind::Project, "project", PROJECT_MIGRATIONS, PROJECT_ONLY),
            (Kind::Group, "group", GROUP_MIGRATIONS, GROUP_ONLY),
        ];
        for (kind, kind_name, steps, only) in cases {
            let mut expected = set(SHARED);
            expected.extend(set(only));
            let open = |p: &std::path::Path| match kind {
                Kind::Project => open_project(p).map(|(c, _)| c),
                Kind::Group => open_group(p),
            };
            for round in 0..10 {
                let dir = tempfile::tempdir().unwrap();
                let path = dir.path().join(format!("race{round}.db"));
                let seed = Connection::open(&path).unwrap();
                seed.execute_batch(steps[0]).unwrap();
                seed.execute_batch("PRAGMA user_version = 1; PRAGMA journal_mode = WAL")
                    .unwrap();
                meta_set(&seed, "id", "race").unwrap();
                meta_set(&seed, "kind", kind_name).unwrap();
                drop(seed);

                let barrier = Barrier::new(2);
                let (a, b) = thread::scope(|s| {
                    let a = s.spawn(|| {
                        barrier.wait();
                        open(&path)
                    });
                    let b = s.spawn(|| {
                        barrier.wait();
                        open(&path)
                    });
                    (a.join().unwrap(), b.join().unwrap())
                });
                let (a, b) = (a.unwrap(), b.unwrap());
                assert_eq!(version(&a), steps.len() as i64);
                assert_eq!(version(&b), steps.len() as i64);
                assert_eq!(table_names(&a), expected);
                assert_eq!(table_names(&b), expected);
            }
        }
    }
}
