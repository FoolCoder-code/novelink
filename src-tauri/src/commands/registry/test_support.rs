use std::fs;
use std::path::{Path, PathBuf};

use crate::commands::registry::walk::DB_FILE;
use crate::db::{create_group, create_project, meta_get};

pub(super) fn registry_at(dir: &Path) -> PathBuf {
    dir.join("app.db")
}

/// Creates `<dir>/<name>`, with an empty `novelink.db` when `with_db`.
pub(super) fn folder(dir: &Path, name: &str, with_db: bool) -> String {
    let folder = dir.join(name);
    fs::create_dir_all(&folder).unwrap();
    if with_db {
        fs::write(folder.join("novelink.db"), b"").unwrap();
    }
    folder.to_str().unwrap().to_string()
}

/// Creates `root/rel` with a project `novelink.db`. Returns the project id.
pub(super) fn project_at(root: &Path, rel: &str, group: Option<(&str, &str)>) -> String {
    let dir = root.join(rel);
    fs::create_dir_all(&dir).unwrap();
    let conn = create_project(&dir.join(DB_FILE), rel, group).unwrap();
    meta_get(&conn, "id").unwrap().unwrap()
}

/// Creates `root/rel` with a group `novelink.db`. Returns the group id.
pub(super) fn group_at(root: &Path, rel: &str) -> String {
    let dir = root.join(rel);
    fs::create_dir_all(&dir).unwrap();
    let conn = create_group(&dir.join(DB_FILE), rel).unwrap();
    meta_get(&conn, "id").unwrap().unwrap()
}
