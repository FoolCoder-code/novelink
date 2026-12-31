//! Create and open project and group files. A project attaches its group read-only as `grp`.

use std::fmt;
use std::path::Path;

use std::thread;
use std::time::Duration;

use rusqlite::{Connection, ErrorCode, OpenFlags, OptionalExtension};

use super::types::ensure_event_type;
use super::{ids, schema};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Project,
    Group,
}

impl Kind {
    fn as_str(self) -> &'static str {
        match self {
            Kind::Project => "project",
            Kind::Group => "group",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GroupStatus {
    None,
    Attached,
    Unavailable,
    IdMismatch,
}

#[derive(Debug)]
pub enum DbError {
    Sqlite(rusqlite::Error),
    NewerSchema {
        found: i64,
        supported: i64,
    },
    WrongKind {
        expected: &'static str,
        found: Option<String>,
    },
    PathExists,
    NotFound(String),
    Invalid(String),
    /// Own entries whose handles the group's entries have too, so the project cannot join or leave it.
    HandlesInUse(Vec<String>),
    /// Own calendars whose names the group's calendars have too, so the project cannot join it.
    CalendarsInUse(Vec<String>),
    /// A refusal the frontend explains in its own words. The text is its IPC code.
    Refused(&'static str),
}

impl fmt::Display for DbError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            DbError::Sqlite(e) => write!(f, "sqlite: {e}"),
            DbError::NewerSchema { found, supported } => {
                write!(
                    f,
                    "schema version {found} is newer than supported {supported}"
                )
            }
            DbError::WrongKind { expected, found } => {
                write!(f, "expected a {expected} file, found kind {found:?}")
            }
            DbError::PathExists => write!(f, "file already exists"),
            DbError::NotFound(what) => write!(f, "not found: {what}"),
            DbError::Invalid(why) => write!(f, "invalid: {why}"),
            DbError::HandlesInUse(handles) => write!(f, "handles in use: {}", handles.join(", ")),
            DbError::Refused(code) => write!(f, "refused: {code}"),
            DbError::CalendarsInUse(names) => write!(f, "calendars in use: {}", names.join(", ")),
        }
    }
}

impl std::error::Error for DbError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            DbError::Sqlite(e) => Some(e),
            _ => None,
        }
    }
}

impl From<rusqlite::Error> for DbError {
    fn from(e: rusqlite::Error) -> Self {
        match e {
            rusqlite::Error::SqliteFailure(err, _)
                if err.code == rusqlite::ErrorCode::ConstraintViolation =>
            {
                DbError::Invalid("constraint violated".to_string())
            }
            other => DbError::Sqlite(other),
        }
    }
}

pub type Result<T> = std::result::Result<T, DbError>;

/// Creates a group file with its `id`, `kind` and `name` in `meta`.
pub fn create_group(path: &Path, name: &str) -> Result<Connection> {
    let mut conn = create_conn(path)?;
    schema::migrate(&mut conn, Kind::Group)?;
    meta_set(&conn, "id", &ids::new_id())?;
    meta_set(&conn, "kind", Kind::Group.as_str())?;
    meta_set(&conn, "name", name)?;
    Ok(conn)
}

/// Creates a project file. `group` is `(group_id, group_path)` and is stored in `meta`.
pub fn create_project(path: &Path, name: &str, group: Option<(&str, &str)>) -> Result<Connection> {
    let mut conn = create_conn(path)?;
    schema::migrate(&mut conn, Kind::Project)?;
    meta_set(&conn, "id", &ids::new_id())?;
    meta_set(&conn, "kind", Kind::Project.as_str())?;
    meta_set(&conn, "name", name)?;
    if let Some((group_id, group_path)) = group {
        meta_set(&conn, "group_id", group_id)?;
        meta_set(&conn, "group_path", group_path)?;
        ensure_event_type(&conn)?;
    }
    Ok(conn)
}

pub fn open_group(path: &Path) -> Result<Connection> {
    let mut conn = open_conn(path, false)?;
    expect_kind(&conn, Kind::Group)?;
    schema::migrate(&mut conn, Kind::Group)?;
    Ok(conn)
}

/// Opens a project and attaches its group read-only as `grp`.
/// The project always opens. Only the returned status says whether the group is usable.
pub fn open_project(path: &Path) -> Result<(Connection, GroupStatus)> {
    let mut conn = open_conn(path, false)?;
    expect_kind(&conn, Kind::Project)?;
    schema::migrate(&mut conn, Kind::Project)?;
    let status = match (meta_get(&conn, "group_id")?, meta_get(&conn, "group_path")?) {
        (None, _) => GroupStatus::None,
        (Some(_), None) => GroupStatus::Unavailable,
        (Some(group_id), Some(group_path)) => {
            attach_group(&conn, Path::new(&group_path), &group_id)
        }
    };
    Ok((conn, status))
}

pub fn meta_get(conn: &Connection, key: &str) -> Result<Option<String>> {
    Ok(conn
        .query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0))
        .optional()?)
}

pub fn meta_set(conn: &Connection, key: &str, value: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [key, value],
    )?;
    Ok(())
}

/// Attaches the group read-only. Keeps it only when its `meta.id` matches `group_id`.
/// The `file:` URI escapes `%` first, then `?` and `#`.
pub(crate) fn attach_group(conn: &Connection, path: &Path, group_id: &str) -> GroupStatus {
    attach_group_as(conn, path, group_id, "grp")
}

/// Attaches the group file as `schema`, a fixed name of this crate's, not user input.
pub(crate) fn attach_group_as(conn: &Connection, path: &Path, group_id: &str, schema: &str) -> GroupStatus {
    let Some(uri) = group_uri(path) else {
        return GroupStatus::Unavailable;
    };
    if conn.execute(&format!("ATTACH DATABASE ?1 AS {schema}"), [uri]).is_err() {
        return GroupStatus::Unavailable;
    }
    match read_attached_meta(conn, schema) {
        Ok((Some(id), Some(kind))) if id == group_id && kind == "group" => GroupStatus::Attached,
        Ok(_) => {
            detach(conn, schema);
            GroupStatus::IdMismatch
        }
        Err(_) => {
            detach(conn, schema);
            GroupStatus::Unavailable
        }
    }
}

fn group_uri(path: &Path) -> Option<String> {
    let escaped = path
        .to_str()?
        .replace('%', "%25")
        .replace('?', "%3F")
        .replace('#', "%23");
    Some(format!("file:{escaped}?mode=ro"))
}

fn read_attached_meta(conn: &Connection, schema: &str) -> rusqlite::Result<(Option<String>, Option<String>)> {
    conn.query_row(
        &format!(
            "SELECT (SELECT value FROM {schema}.meta WHERE key = 'id'),
                    (SELECT value FROM {schema}.meta WHERE key = 'kind')"
        ),
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
}

pub(crate) fn detach(conn: &Connection, schema: &str) {
    let _ = conn.execute_batch(&format!("DETACH DATABASE {schema}"));
}

fn expect_kind(conn: &Connection, kind: Kind) -> Result<()> {
    let found = meta_get(conn, "kind")?;
    if found.as_deref() == Some(kind.as_str()) {
        Ok(())
    } else {
        Err(DbError::WrongKind {
            expected: kind.as_str(),
            found,
        })
    }
}

/// Foreign keys are on and WAL is set on the main file. `journal_mode` is main-only.
fn open_conn(path: &Path, create: bool) -> Result<Connection> {
    let mut flags = OpenFlags::SQLITE_OPEN_READ_WRITE
        | OpenFlags::SQLITE_OPEN_URI
        | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    if create {
        flags |= OpenFlags::SQLITE_OPEN_CREATE;
    }
    let conn = Connection::open_with_flags(path, flags)?;
    set_wal(&conn)?;
    conn.execute_batch("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;")?;
    Ok(conn)
}

/// Sets WAL mode. Retries on BUSY/LOCKED, which `busy_timeout` does not cover on a new file.
pub(super) fn set_wal(conn: &Connection) -> rusqlite::Result<()> {
    const ATTEMPTS: u32 = 20;
    for attempt in 1..=ATTEMPTS {
        match conn.execute_batch("PRAGMA main.journal_mode=WAL;") {
            Err(rusqlite::Error::SqliteFailure(e, _))
                if matches!(e.code, ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked)
                    && attempt < ATTEMPTS =>
            {
                thread::sleep(Duration::from_millis(25));
            }
            other => return other,
        }
    }
    unreachable!("the last attempt always returns")
}

fn create_conn(path: &Path) -> Result<Connection> {
    if path.exists() {
        return Err(DbError::PathExists);
    }
    open_conn(path, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn version(conn: &Connection) -> i64 {
        conn.query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap()
    }

    fn attached_names(conn: &Connection) -> Vec<String> {
        let mut stmt = conn.prepare("PRAGMA database_list").unwrap();
        stmt.query_map([], |r| r.get::<_, String>(1))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    fn insert_entry(conn: &Connection, id: &str) {
        conn.execute(
            "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES (?1, 't', 0, 0)",
            [id],
        )
        .unwrap();
    }

    /// Creates a group with one entry `e1` / slot `s1` = `"group"`, and returns its path and id.
    fn seeded_group(dir: &Path) -> (std::path::PathBuf, String) {
        let path = dir.join("group.db");
        let g = create_group(&path, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        insert_entry(&g, "e1");
        g.execute(
            "INSERT INTO entry_values (entry_id, slot_id, value_json) VALUES ('e1', 's1', '\"group\"')",
            [],
        )
        .unwrap();
        (path, gid)
    }

    #[test]
    fn fresh_project_and_group_reach_current_versions() {
        let dir = tempfile::tempdir().unwrap();
        let g = create_group(&dir.path().join("g.db"), "G").unwrap();
        let p = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        assert_eq!(version(&g), 16);
        assert_eq!(version(&p), 24);
    }

    #[test]
    fn meta_records_identity_and_group() {
        let dir = tempfile::tempdir().unwrap();
        let p = create_project(&dir.path().join("p.db"), "P", Some(("gid", "/x/g.db"))).unwrap();
        assert_eq!(meta_get(&p, "kind").unwrap().as_deref(), Some("project"));
        assert_eq!(meta_get(&p, "group_id").unwrap().as_deref(), Some("gid"));
        assert_eq!(
            meta_get(&p, "group_path").unwrap().as_deref(),
            Some("/x/g.db")
        );
        assert!(meta_get(&p, "missing").unwrap().is_none());
    }

    #[test]
    fn open_rejects_wrong_kind() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        assert!(matches!(open_group(&path), Err(DbError::WrongKind { .. })));
    }

    #[test]
    fn create_refuses_existing_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        drop(create_group(&path, "G").unwrap());
        assert!(matches!(create_group(&path, "G"), Err(DbError::PathExists)));
    }

    #[test]
    fn foreign_keys_on_and_entry_delete_cascades() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = open_project_with_conn(dir.path());
        let fk: i64 = conn
            .query_row("PRAGMA foreign_keys", [], |r| r.get(0))
            .unwrap();
        assert_eq!(fk, 1);
        insert_entry(&conn, "e1");
        conn.execute("INSERT INTO entry_values VALUES ('e1', 's1', '\"v\"')", [])
            .unwrap();
        conn.execute(
            "INSERT INTO entry_aliases (id, entry_id, text, is_primary) VALUES ('a1', 'e1', 'Name', 1)",
            [],
        )
        .unwrap();
        conn.execute("DELETE FROM entries WHERE id = 'e1'", [])
            .unwrap();
        let values: i64 = conn
            .query_row("SELECT count(*) FROM entry_values", [], |r| r.get(0))
            .unwrap();
        let aliases: i64 = conn
            .query_row("SELECT count(*) FROM entry_aliases", [], |r| r.get(0))
            .unwrap();
        assert_eq!((values, aliases), (0, 0));
    }

    #[test]
    fn only_one_primary_alias_per_entry() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = open_project_with_conn(dir.path());
        insert_entry(&conn, "e1");
        conn.execute(
            "INSERT INTO entry_aliases (id, entry_id, text, is_primary) VALUES ('a1', 'e1', 'A', 1)",
            [],
        )
        .unwrap();
        let dup = conn.execute(
            "INSERT INTO entry_aliases (id, entry_id, text, is_primary) VALUES ('a2', 'e1', 'B', 1)",
            [],
        );
        assert!(matches!(
            dup,
            Err(rusqlite::Error::SqliteFailure(e, _)) if e.code == rusqlite::ErrorCode::ConstraintViolation
        ));
        conn.execute(
            "INSERT INTO entry_aliases (id, entry_id, text, is_primary) VALUES ('a3', 'e1', 'C', 0)",
            [],
        )
        .unwrap();
    }

    /// Creates a project with no group and returns it open, with its path.
    fn open_project_with_conn(dir: &Path) -> (Connection, std::path::PathBuf) {
        let path = dir.join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let (conn, status) = open_project(&path).unwrap();
        assert_eq!(status, GroupStatus::None);
        (conn, path)
    }

    #[test]
    fn attached_group_is_readable_and_read_only() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid) = seeded_group(dir.path());
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());

        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        let n: i64 = conn
            .query_row("SELECT count(*) FROM grp.entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1);
        let err = conn
            .execute("INSERT INTO grp.entries (id, type_id, created_at, updated_at) VALUES ('x', 't', 0, 0)", [])
            .unwrap_err();
        assert!(matches!(
            err,
            rusqlite::Error::SqliteFailure(e, _) if e.code == rusqlite::ErrorCode::ReadOnly
        ));
    }

    #[test]
    fn missing_group_still_opens_project_as_unavailable() {
        let dir = tempfile::tempdir().unwrap();
        let ppath = dir.path().join("p.db");
        let gone = dir.path().join("gone.db");
        drop(create_project(&ppath, "P", Some(("gid", gone.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Unavailable);
        assert!(!attached_names(&conn).contains(&"grp".to_string()));
        let n: i64 = conn
            .query_row("SELECT count(*) FROM entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn id_mismatch_detaches_group() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, _gid) = seeded_group(dir.path());
        let ppath = dir.path().join("p.db");
        drop(
            create_project(
                &ppath,
                "P",
                Some(("not-the-group", gpath.to_str().unwrap())),
            )
            .unwrap(),
        );
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::IdMismatch);
        assert!(!attached_names(&conn).contains(&"grp".to_string()));
    }

    #[test]
    fn override_row_wins_and_deleting_it_restores_group_value() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid) = seeded_group(dir.path());
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();
        conn.execute_batch(
            "CREATE TEMP VIEW v_values AS
             SELECT g.entry_id AS entry_id, g.slot_id AS slot_id,
                    CASE WHEN o.slot_id IS NOT NULL THEN o.value_json ELSE g.value_json END AS value_json
             FROM grp.entry_values g
             LEFT JOIN main.entry_value_overrides o
               ON o.group_entry_id = g.entry_id AND o.slot_id = g.slot_id;",
        )
        .unwrap();
        let read = |c: &Connection| -> String {
            c.query_row(
                "SELECT value_json FROM v_values WHERE entry_id = 'e1' AND slot_id = 's1'",
                [],
                |r| r.get(0),
            )
            .unwrap()
        };

        assert_eq!(read(&conn), "\"group\"");
        for null_like in ["null", "\"\""] {
            conn.execute(
                "INSERT INTO entry_value_overrides VALUES ('e1', 's1', ?1)",
                [null_like],
            )
            .unwrap();
            assert_eq!(read(&conn), null_like);
            conn.execute(
                "DELETE FROM entry_value_overrides WHERE group_entry_id = 'e1'",
                [],
            )
            .unwrap();
            assert_eq!(read(&conn), "\"group\"");
        }
    }

    #[test]
    fn awkward_paths_attach() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("a%20 ?#世界");
        fs::create_dir_all(&sub).unwrap();
        let gpath = sub.join("group 世界%20?#.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        insert_entry(&g, "e1");
        drop(g);
        let ppath = sub.join("project #1 ?.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());

        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        let n: i64 = conn
            .query_row("SELECT count(*) FROM grp.entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1);
    }

    #[test]
    fn reader_is_not_blocked_by_open_writer() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        drop(create_group(&path, "G").unwrap());
        let writer = open_group(&path).unwrap();
        let reader = open_group(&path).unwrap();
        writer.execute_batch("BEGIN").unwrap();
        insert_entry(&writer, "e1");
        let seen: i64 = reader
            .query_row("SELECT count(*) FROM entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(seen, 0);
        writer.execute_batch("COMMIT").unwrap();
        let seen: i64 = reader
            .query_row("SELECT count(*) FROM entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(seen, 1);
    }

    /// Two threads open the same rollback-mode file; both must reach WAL.
    #[test]
    fn concurrent_opens_of_a_rollback_file_both_reach_wal() {
        for round in 0..20 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("project{round}.db"));
            let seed = Connection::open(&path).unwrap();
            seed.execute_batch("CREATE TABLE t (x INTEGER)").unwrap();
            drop(seed);
            let barrier = std::sync::Barrier::new(2);
            let (a, b) = thread::scope(|s| {
                let a = s.spawn(|| {
                    barrier.wait();
                    open_conn(&path, false)
                });
                let b = s.spawn(|| {
                    barrier.wait();
                    open_conn(&path, false)
                });
                (a.join().unwrap(), b.join().unwrap())
            });
            for conn in [a, b] {
                let mode: String = conn
                    .unwrap()
                    .query_row("PRAGMA journal_mode", [], |r| r.get(0))
                    .unwrap();
                assert_eq!(mode, "wal");
            }
        }
    }
}
