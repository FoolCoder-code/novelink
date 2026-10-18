//! Test fixtures shared by the command test modules.

use std::path::Path;

use crate::db::{GroupStatus, create_group, create_project, meta_get, open_project, seed_builtin_types};
use crate::session::{Session, Sessions};

/// Creates a group with the built-in types, as the session command does.
pub(super) fn put_group(sessions: &Sessions, label: &str, path: &Path) -> String {
    let conn = create_group(path, "G").unwrap();
    seed_builtin_types(&conn).unwrap();
    let id = meta_get(&conn, "id").unwrap().unwrap();
    sessions.insert(
        label,
        Session::Group {
            conn,
            path: path.to_path_buf(),
        },
    );
    id
}

pub(super) fn put_project(
    sessions: &Sessions,
    label: &str,
    path: &Path,
    group: Option<(&str, &Path)>,
) -> GroupStatus {
    let attach = group.map(|(id, gp)| (id, gp.to_str().unwrap()));
    drop(create_project(path, "P", attach).unwrap());
    let (conn, group_status) = open_project(path).unwrap();
    sessions.insert(
        label,
        Session::Project {
            conn,
            group_status,
            path: path.to_path_buf(),
        },
    );
    group_status
}
