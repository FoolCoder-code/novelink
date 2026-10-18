//! Test fixtures shared by the command test modules.

use super::*;
use std::path::{Path, PathBuf};
use tempfile::TempDir;
use rusqlite::Connection;

pub(super) fn path_str(p: &Path) -> String {
    p.to_str().unwrap().to_string()
}

pub(super) fn db_of(folder: &str) -> PathBuf {
    Path::new(folder).join(DB_FILE)
}

/// The group file's `members` rows as `(project_id, path)`.
pub(super) fn members(gpath: &str) -> Vec<(String, String)> {
    let conn = Connection::open(db_of(gpath)).unwrap();
    let mut stmt = conn
        .prepare("SELECT project_id, path FROM members ORDER BY project_id")
        .unwrap();
    stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .map(|r| r.unwrap())
        .collect()
}

pub(super) fn reg_db(dir: &TempDir) -> PathBuf {
    dir.path().join("app.db")
}
