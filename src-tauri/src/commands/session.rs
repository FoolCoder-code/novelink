//! Open, create, inspect and close the file of this window. Also the first data command.

use std::path::{Path, PathBuf};

use crate::db::{
    DbError, EntryType, create_group, create_project, list_types, meta_get, open_group,
    open_project, seed_builtin_types,
};
use crate::ipc_error::IpcError;
use crate::session::{Session, SessionInfo, Sessions};

fn register(sessions: &Sessions, label: &str, session: Session) -> Result<SessionInfo, IpcError> {
    let info = session.info()?;
    sessions.insert(label, session);
    Ok(info)
}

pub fn session_create_group_impl(
    sessions: &Sessions,
    label: &str,
    path: &str,
    name: &str,
) -> Result<SessionInfo, IpcError> {
    let conn = create_group(Path::new(path), name)?;
    seed_builtin_types(&conn)?;
    register(
        sessions,
        label,
        Session::Group {
            conn,
            path: PathBuf::from(path),
        },
    )
}

pub fn session_create_project_impl(
    sessions: &Sessions,
    label: &str,
    path: &str,
    name: &str,
    group_path: Option<&str>,
) -> Result<SessionInfo, IpcError> {
    let group = match group_path {
        Some(gp) => {
            let group_conn = open_group(Path::new(gp))?;
            let id = meta_get(&group_conn, "id")?
                .ok_or_else(|| DbError::Invalid("group has no id".into()))?;
            Some((id, gp))
        }
        None => None,
    };
    let attach = group.as_ref().map(|(id, gp)| (id.as_str(), *gp));
    let conn = create_project(Path::new(path), name, attach)?;
    if attach.is_none() {
        seed_builtin_types(&conn)?;
    }
    drop(conn);
    let (conn, group_status) = open_project(Path::new(path))?;
    register(
        sessions,
        label,
        Session::Project {
            conn,
            group_status,
            path: PathBuf::from(path),
        },
    )
}

pub fn session_open_group_impl(
    sessions: &Sessions,
    label: &str,
    path: &str,
) -> Result<SessionInfo, IpcError> {
    let conn = open_group(Path::new(path))?;
    register(
        sessions,
        label,
        Session::Group {
            conn,
            path: PathBuf::from(path),
        },
    )
}

pub fn session_open_project_impl(
    sessions: &Sessions,
    label: &str,
    path: &str,
) -> Result<SessionInfo, IpcError> {
    let group_path = {
        let (conn, _) = open_project(Path::new(path))?;
        meta_get(&conn, "group_path")?
    };
    if let Some(gp) = group_path {
        // A missing or broken group is reported as `unavailable` by open_project.
        let _ = open_group(Path::new(&gp));
    }
    let (conn, group_status) = open_project(Path::new(path))?;
    register(
        sessions,
        label,
        Session::Project {
            conn,
            group_status,
            path: PathBuf::from(path),
        },
    )
}

pub fn session_info_impl(sessions: &Sessions, label: &str) -> Result<SessionInfo, IpcError> {
    sessions.with(label, |s| s.info())
}

pub fn session_close_impl(sessions: &Sessions, label: &str) {
    sessions.remove(label);
}

pub fn entry_types_list_impl(sessions: &Sessions, label: &str) -> Result<Vec<EntryType>, IpcError> {
    sessions.with(label, |s| Ok(list_types(s.conn())?))
}

#[tauri::command]
pub fn session_create_group(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    path: String,
    name: String,
) -> Result<SessionInfo, IpcError> {
    session_create_group_impl(&state, window.label(), &path, &name)
}

#[tauri::command]
pub fn session_create_project(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    path: String,
    name: String,
    group_path: Option<String>,
) -> Result<SessionInfo, IpcError> {
    session_create_project_impl(&state, window.label(), &path, &name, group_path.as_deref())
}

#[tauri::command]
pub fn session_open_group(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    path: String,
) -> Result<SessionInfo, IpcError> {
    session_open_group_impl(&state, window.label(), &path)
}

#[tauri::command]
pub fn session_open_project(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    path: String,
) -> Result<SessionInfo, IpcError> {
    session_open_project_impl(&state, window.label(), &path)
}

#[tauri::command]
pub fn session_info(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<SessionInfo, IpcError> {
    session_info_impl(&state, window.label())
}

#[tauri::command]
pub fn session_close(window: tauri::Window, state: tauri::State<'_, Sessions>) {
    session_close_impl(&state, window.label());
}

#[tauri::command]
pub fn entry_types_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<EntryType>, IpcError> {
    entry_types_list_impl(&state, window.label())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use tempfile::TempDir;

    fn path_str(p: &Path) -> String {
        p.to_str().unwrap().to_string()
    }

    fn user_version(path: &Path) -> i64 {
        Connection::open(path)
            .unwrap()
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap()
    }

    fn own_type_count(sessions: &Sessions, label: &str) -> i64 {
        sessions
            .with(label, |s| {
                Ok(s.conn()
                    .query_row("SELECT count(*) FROM main.entry_types", [], |r| r.get(0))
                    .unwrap())
            })
            .unwrap()
    }

    #[test]
    fn group_then_project_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));

        let g = session_create_group_impl(&sessions, "w1", &gpath, "G").unwrap();
        assert_eq!((g.kind.as_str(), g.name.as_str()), ("group", "G"));
        assert_eq!(g.path, gpath);
        assert_eq!(g.group_status, None);
        assert!(!g.id.is_empty());

        let p = session_create_project_impl(&sessions, "w2", &ppath, "P", Some(&gpath)).unwrap();
        assert_eq!((p.kind.as_str(), p.name.as_str()), ("project", "P"));
        assert_eq!(p.path, ppath);
        assert_eq!(p.group_status.as_deref(), Some("attached"));

        let g2 = session_open_group_impl(&sessions, "w1", &gpath).unwrap();
        assert_eq!(g2.id, g.id);
        let p2 = session_open_project_impl(&sessions, "w2", &ppath).unwrap();
        assert_eq!(p2.id, p.id);
        assert_eq!(p2.group_status.as_deref(), Some("attached"));
        assert_eq!(session_info_impl(&sessions, "w2").unwrap(), p2);
    }

    #[test]
    fn two_windows_hold_two_files_and_close_is_per_window() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let a = session_create_group_impl(&sessions, "a", &path_str(&dir.path().join("a.db")), "A")
            .unwrap();
        let b = session_create_group_impl(&sessions, "b", &path_str(&dir.path().join("b.db")), "B")
            .unwrap();
        assert_ne!(a.id, b.id);

        assert_eq!(session_info_impl(&sessions, "a").unwrap(), a);
        session_close_impl(&sessions, "a");
        assert_eq!(session_info_impl(&sessions, "b").unwrap(), b);
        let err = session_info_impl(&sessions, "a").unwrap_err();
        assert_eq!(err.code, "noSession");
    }

    #[test]
    fn with_on_unknown_label_is_no_session() {
        let sessions = Sessions::default();
        let err = sessions.with("nobody", |_| Ok(())).unwrap_err();
        assert_eq!(err.code, "noSession");
    }

    #[test]
    fn opening_project_migrates_its_group_before_attaching() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = dir.path().join("g.db");
        let ppath = dir.path().join("p.db");
        session_create_group_impl(&sessions, "g", &path_str(&gpath), "G").unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &path_str(&ppath),
            "P",
            Some(&path_str(&gpath)),
        )
        .unwrap();
        sessions.remove("g");
        sessions.remove("p");

        // Version 1 has no unique indexes, so drop the v2 ones first.
        let raw = Connection::open(&gpath).unwrap();
        raw.execute_batch(
            "DROP INDEX relations_unique_kind;
             DROP INDEX relation_aliases_unique_text;
             DROP INDEX entry_aliases_unique_text;
             PRAGMA user_version = 1;",
        )
        .unwrap();
        drop(raw);

        let info = session_open_project_impl(&sessions, "p", &path_str(&ppath)).unwrap();
        assert_eq!(info.group_status.as_deref(), Some("attached"));
        assert_eq!(user_version(&gpath), 2);
    }

    #[test]
    fn missing_group_file_opens_project_as_unavailable() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = dir.path().join("g.db");
        let ppath = dir.path().join("p.db");
        session_create_group_impl(&sessions, "g", &path_str(&gpath), "G").unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &path_str(&ppath),
            "P",
            Some(&path_str(&gpath)),
        )
        .unwrap();
        sessions.remove("g");
        sessions.remove("p");
        std::fs::remove_file(&gpath).unwrap();

        let info = session_open_project_impl(&sessions, "p", &path_str(&ppath)).unwrap();
        assert_eq!(info.kind, "project");
        assert_eq!(info.group_status.as_deref(), Some("unavailable"));
    }

    #[test]
    fn group_from_command_has_builtin_types() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        session_create_group_impl(&sessions, "g", &path_str(&dir.path().join("g.db")), "G")
            .unwrap();
        let types = entry_types_list_impl(&sessions, "g").unwrap();
        assert_eq!(types.len(), 5);
        assert_eq!(types[0].name, "角色");
    }

    #[test]
    fn project_without_group_has_builtin_types() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        session_create_project_impl(
            &sessions,
            "p",
            &path_str(&dir.path().join("p.db")),
            "P",
            None,
        )
        .unwrap();
        assert_eq!(entry_types_list_impl(&sessions, "p").unwrap().len(), 5);
    }

    #[test]
    fn project_with_group_has_no_own_types() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G").unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &path_str(&dir.path().join("p.db")),
            "P",
            Some(&gpath),
        )
        .unwrap();
        assert_eq!(own_type_count(&sessions, "p"), 0);
    }

    #[test]
    fn create_project_with_missing_group_fails() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gone = path_str(&dir.path().join("gone.db"));
        let err = session_create_project_impl(
            &sessions,
            "p",
            &path_str(&dir.path().join("p.db")),
            "P",
            Some(&gone),
        )
        .unwrap_err();
        assert_eq!(err.code, "sqlite");
    }
}
