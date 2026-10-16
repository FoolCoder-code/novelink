//! Open, create, inspect and close the folder of this window.

use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, params};

use crate::db::manuscript::{NodeKind, create_node};
use crate::db::{
    DbError, GroupStatus, create_group, create_project, meta_get, open_group, open_project,
    seed_builtin_types,
};
use crate::ipc_error::IpcError;
use crate::session::{Session, SessionInfo, Sessions};

const DB_FILE: &str = "novelink.db";

fn register(sessions: &Sessions, label: &str, session: Session) -> Result<SessionInfo, IpcError> {
    let info = session.info()?;
    sessions.insert(label, session);
    Ok(info)
}

/// The database of an existing folder. Missing means `notFound`.
fn db_file(folder: &Path) -> Result<PathBuf, DbError> {
    let file = folder.join(DB_FILE);
    if file.exists() {
        Ok(file)
    } else {
        Err(DbError::NotFound(format!(
            "{DB_FILE} in {}",
            folder.display()
        )))
    }
}

/// The database path of a new folder. Refuses a folder that already holds one.
fn new_db_file(folder: &Path) -> Result<PathBuf, DbError> {
    let file = folder.join(DB_FILE);
    if file.exists() {
        Err(DbError::PathExists)
    } else {
        Ok(file)
    }
}

fn make_folder(folder: &Path) -> Result<(), DbError> {
    fs::create_dir_all(folder.join("assets"))
        .map_err(|e| DbError::Invalid(format!("create folder: {e}")))
}

/// Records the project in the group's `members` table, keyed by its id.
fn add_member(group_file: &Path, project_id: &str, folder: &Path) -> Result<(), DbError> {
    let conn = open_group(group_file)?;
    conn.execute(
        "INSERT INTO members (project_id, path) VALUES (?1, ?2)
         ON CONFLICT(project_id) DO UPDATE SET path = excluded.path",
        params![project_id, folder.to_string_lossy()],
    )?;
    Ok(())
}

#[derive(Clone, Copy)]
enum Template {
    Blank,
    Novel,
    Short,
}

impl Template {
    fn parse(name: &str) -> Result<Self, DbError> {
        match name {
            "blank" => Ok(Self::Blank),
            "novel" => Ok(Self::Novel),
            "short" => Ok(Self::Short),
            other => Err(DbError::Invalid(format!("unknown template {other}"))),
        }
    }
}

/// Builds the starter tree of a new project.
fn build_template(conn: &Connection, template: Template) -> Result<(), DbError> {
    let (volume, chapter, scene) = match template {
        Template::Blank => (None, "第 1 章", "場景 1"),
        Template::Novel => (Some("第 1 卷"), "第 1 章", "場景 1"),
        Template::Short => (None, "正文", "正文"),
    };
    let mut parent = None;
    if let Some(title) = volume {
        parent = Some(create_node(conn, None, NodeKind::Volume, title)?.id);
    }
    let chapter_id = create_node(conn, parent.as_deref(), NodeKind::Chapter, chapter)?.id;
    create_node(conn, Some(&chapter_id), NodeKind::Scene, scene)?;
    Ok(())
}

pub fn session_create_group_impl(
    sessions: &Sessions,
    label: &str,
    folder: &str,
    name: &str,
    _registry: Option<&Path>,
) -> Result<SessionInfo, IpcError> {
    let folder = Path::new(folder);
    let file = new_db_file(folder)?;
    make_folder(folder)?;
    let conn = create_group(&file, name)?;
    seed_builtin_types(&conn)?;
    register(
        sessions,
        label,
        Session::Group {
            conn,
            path: folder.to_path_buf(),
        },
    )
}

pub fn session_create_project_impl(
    sessions: &Sessions,
    label: &str,
    folder: &str,
    name: &str,
    group_folder: Option<&str>,
    template: &str,
    _registry: Option<&Path>,
) -> Result<SessionInfo, IpcError> {
    let template = Template::parse(template)?;
    let folder = Path::new(folder);
    let file = new_db_file(folder)?;
    let group = match group_folder {
        Some(gf) => {
            let group_file = Path::new(gf).join(DB_FILE);
            let group_conn = open_group(&group_file)?;
            let id = meta_get(&group_conn, "id")?
                .ok_or_else(|| DbError::Invalid("group has no id".into()))?;
            Some((id, group_file.to_string_lossy().into_owned()))
        }
        None => None,
    };
    make_folder(folder)?;
    let attach = group.as_ref().map(|(id, gf)| (id.as_str(), gf.as_str()));
    let conn = create_project(&file, name, attach)?;
    if attach.is_none() {
        seed_builtin_types(&conn)?;
    }
    build_template(&conn, template)?;
    drop(conn);
    let (conn, group_status) = open_project(&file)?;
    if let Some((_, gf)) = &group {
        let id = meta_get(&conn, "id")?.unwrap_or_default();
        add_member(Path::new(gf), &id, folder)?;
    }
    register(
        sessions,
        label,
        Session::Project {
            conn,
            group_status,
            path: folder.to_path_buf(),
        },
    )
}

pub fn session_open_group_impl(
    sessions: &Sessions,
    label: &str,
    folder: &str,
    _registry: Option<&Path>,
) -> Result<SessionInfo, IpcError> {
    let folder = Path::new(folder);
    let conn = open_group(&db_file(folder)?)?;
    register(
        sessions,
        label,
        Session::Group {
            conn,
            path: folder.to_path_buf(),
        },
    )
}

pub fn session_open_project_impl(
    sessions: &Sessions,
    label: &str,
    folder: &str,
    _registry: Option<&Path>,
) -> Result<SessionInfo, IpcError> {
    let folder = Path::new(folder);
    let file = db_file(folder)?;
    let group_path = {
        let (conn, _) = open_project(&file)?;
        meta_get(&conn, "group_path")?
    };
    if let Some(gp) = group_path {
        // A missing or broken group is reported as `unavailable` by open_project.
        let _ = open_group(Path::new(&gp));
    }
    let (conn, group_status) = open_project(&file)?;
    if group_status == GroupStatus::Attached {
        if let Some(gp) = meta_get(&conn, "group_path")? {
            let id = meta_get(&conn, "id")?.unwrap_or_default();
            let _ = add_member(Path::new(&gp), &id, folder);
        }
    }
    register(
        sessions,
        label,
        Session::Project {
            conn,
            group_status,
            path: folder.to_path_buf(),
        },
    )
}

pub fn session_info_impl(sessions: &Sessions, label: &str) -> Result<SessionInfo, IpcError> {
    sessions.with(label, |s| s.info())
}

pub fn session_close_impl(sessions: &Sessions, label: &str) {
    sessions.remove(label);
}

#[tauri::command]
pub fn session_create_group(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
    folder: String,
    name: String,
) -> Result<SessionInfo, IpcError> {
    let registry = super::registry_path(&app).ok();
    session_create_group_impl(&state, window.label(), &folder, &name, registry.as_deref())
}

#[tauri::command]
pub fn session_create_project(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
    folder: String,
    name: String,
    group_folder: Option<String>,
    template: String,
) -> Result<SessionInfo, IpcError> {
    let registry = super::registry_path(&app).ok();
    session_create_project_impl(
        &state,
        window.label(),
        &folder,
        &name,
        group_folder.as_deref(),
        &template,
        registry.as_deref(),
    )
}

#[tauri::command]
pub fn session_open_group(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
    folder: String,
) -> Result<SessionInfo, IpcError> {
    let registry = super::registry_path(&app).ok();
    session_open_group_impl(&state, window.label(), &folder, registry.as_deref())
}

#[tauri::command]
pub fn session_open_project(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
    folder: String,
) -> Result<SessionInfo, IpcError> {
    let registry = super::registry_path(&app).ok();
    session_open_project_impl(&state, window.label(), &folder, registry.as_deref())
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

#[cfg(test)]
mod tests {
    use crate::db::{EntryType, list_types};

    /// The connection's own types only (no group types).
    fn entry_types_list_impl(sessions: &Sessions, label: &str) -> Result<Vec<EntryType>, IpcError> {
        sessions.with(label, |s| Ok(list_types(s.conn())?))
    }

    use super::*;
    use tempfile::TempDir;

    fn path_str(p: &Path) -> String {
        p.to_str().unwrap().to_string()
    }

    fn db_of(folder: &str) -> PathBuf {
        Path::new(folder).join(DB_FILE)
    }

    fn user_version(folder: &str) -> i64 {
        Connection::open(db_of(folder))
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

    /// Node kinds and titles, volumes first, then chapters, then scenes.
    fn tree(sessions: &Sessions, label: &str) -> Vec<(String, String)> {
        sessions
            .with(label, |s| {
                let mut stmt = s
                    .conn()
                    .prepare(
                        "SELECT kind, title FROM manuscript_nodes
                         ORDER BY CASE kind WHEN 'volume' THEN 0 WHEN 'chapter' THEN 1 ELSE 2 END",
                    )
                    .unwrap();
                let rows = stmt
                    .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
                    .unwrap()
                    .map(|r| r.unwrap())
                    .collect();
                Ok(rows)
            })
            .unwrap()
    }

    fn pair(kind: &str, title: &str) -> (String, String) {
        (kind.to_string(), title.to_string())
    }

    #[test]
    fn group_then_project_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));

        let g = session_create_group_impl(&sessions, "w1", &gpath, "G", None).unwrap();
        assert_eq!((g.kind.as_str(), g.name.as_str()), ("group", "G"));
        assert_eq!(g.path, gpath);
        assert_eq!(g.group_status, None);
        assert!(!g.id.is_empty());

        let p =
            session_create_project_impl(&sessions, "w2", &ppath, "P", Some(&gpath), "blank", None)
                .unwrap();
        assert_eq!((p.kind.as_str(), p.name.as_str()), ("project", "P"));
        assert_eq!(p.path, ppath);
        assert_eq!(p.group_status.as_deref(), Some("attached"));

        let g2 = session_open_group_impl(&sessions, "w1", &gpath, None).unwrap();
        assert_eq!(g2.id, g.id);
        let p2 = session_open_project_impl(&sessions, "w2", &ppath, None).unwrap();
        assert_eq!(p2.id, p.id);
        assert_eq!(p2.group_status.as_deref(), Some("attached"));
        assert_eq!(session_info_impl(&sessions, "w2").unwrap(), p2);
    }

    #[test]
    fn create_lays_out_folder_with_database_and_assets() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", None).unwrap();
        session_create_project_impl(&sessions, "p", &ppath, "P", Some(&gpath), "blank", None)
            .unwrap();
        for folder in [&gpath, &ppath] {
            assert!(db_of(folder).is_file());
            assert!(Path::new(folder).join("assets").is_dir());
        }
    }

    #[test]
    fn create_into_folder_with_database_is_path_exists() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        session_create_group_impl(&sessions, "a", &gpath, "G", None).unwrap();
        let err = session_create_group_impl(&sessions, "b", &gpath, "Other", None).unwrap_err();
        assert_eq!(err.code, "pathExists");
        assert!(session_info_impl(&sessions, "b").is_err());
    }

    #[test]
    fn open_folder_without_database_is_not_found() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let empty = path_str(&dir.path().join("empty"));
        fs::create_dir_all(&empty).unwrap();
        let err = session_open_group_impl(&sessions, "g", &empty, None).unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = session_open_project_impl(&sessions, "p", &empty, None).unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn blank_template_builds_chapter_and_scene() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "blank", None).unwrap();
        assert_eq!(
            tree(&sessions, "p"),
            [pair("chapter", "第 1 章"), pair("scene", "場景 1")]
        );
    }

    #[test]
    fn novel_template_builds_volume_chapter_and_scene() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", None).unwrap();
        session_create_project_impl(&sessions, "p", &ppath, "P", Some(&gpath), "novel", None)
            .unwrap();
        assert_eq!(
            tree(&sessions, "p"),
            [
                pair("volume", "第 1 卷"),
                pair("chapter", "第 1 章"),
                pair("scene", "場景 1"),
            ]
        );
    }

    #[test]
    fn short_template_builds_chapter_and_scene_named_text() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "short", None).unwrap();
        assert_eq!(
            tree(&sessions, "p"),
            [pair("chapter", "正文"), pair("scene", "正文")]
        );
    }

    #[test]
    fn unknown_template_is_invalid_and_touches_nothing() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p"));
        let err = session_create_project_impl(&sessions, "p", &ppath, "P", None, "poem", None)
            .unwrap_err();
        assert_eq!(err.code, "invalid");
        assert!(!dir.path().join("p").exists());
    }

    #[test]
    fn two_windows_hold_two_files_and_close_is_per_window() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let a =
            session_create_group_impl(&sessions, "a", &path_str(&dir.path().join("a")), "A", None)
                .unwrap();
        let b =
            session_create_group_impl(&sessions, "b", &path_str(&dir.path().join("b")), "B", None)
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
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", None).unwrap();
        session_create_project_impl(&sessions, "p", &ppath, "P", Some(&gpath), "blank", None)
            .unwrap();
        sessions.remove("g");
        sessions.remove("p");

        // Version 1 has no unique indexes, so drop the v2 ones first.
        let raw = Connection::open(db_of(&gpath)).unwrap();
        raw.execute_batch(
            "DROP INDEX relations_unique_kind;
             DROP INDEX relation_aliases_unique_text;
             DROP INDEX entry_aliases_unique_text;
             PRAGMA user_version = 1;",
        )
        .unwrap();
        drop(raw);

        let info = session_open_project_impl(&sessions, "p", &ppath, None).unwrap();
        assert_eq!(info.group_status.as_deref(), Some("attached"));
        assert_eq!(user_version(&gpath), 2);
    }

    #[test]
    fn missing_group_file_opens_project_as_unavailable() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", None).unwrap();
        session_create_project_impl(&sessions, "p", &ppath, "P", Some(&gpath), "blank", None)
            .unwrap();
        sessions.remove("g");
        sessions.remove("p");
        fs::remove_file(db_of(&gpath)).unwrap();

        let info = session_open_project_impl(&sessions, "p", &ppath, None).unwrap();
        assert_eq!(info.kind, "project");
        assert_eq!(info.group_status.as_deref(), Some("unavailable"));
    }

    #[test]
    fn group_from_command_has_builtin_types() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        session_create_group_impl(&sessions, "g", &path_str(&dir.path().join("g")), "G", None)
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
            &path_str(&dir.path().join("p")),
            "P",
            None,
            "blank",
            None,
        )
        .unwrap();
        assert_eq!(entry_types_list_impl(&sessions, "p").unwrap().len(), 5);
    }

    #[test]
    fn project_with_group_has_no_own_types() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        session_create_group_impl(&sessions, "g", &gpath, "G", None).unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &path_str(&dir.path().join("p")),
            "P",
            Some(&gpath),
            "blank",
            None,
        )
        .unwrap();
        assert_eq!(own_type_count(&sessions, "p"), 0);
    }

    #[test]
    fn create_project_with_missing_group_fails() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gone = path_str(&dir.path().join("gone"));
        let err = session_create_project_impl(
            &sessions,
            "p",
            &path_str(&dir.path().join("p")),
            "P",
            Some(&gone),
            "blank",
            None,
        )
        .unwrap_err();
        assert_eq!(err.code, "sqlite");
    }

    /// The group file's `members` rows as `(project_id, path)`.
    fn members(gpath: &str) -> Vec<(String, String)> {
        let conn = Connection::open(db_of(gpath)).unwrap();
        let mut stmt = conn
            .prepare("SELECT project_id, path FROM members ORDER BY project_id")
            .unwrap();
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    #[test]
    fn member_row_is_written_on_create() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", None).unwrap();
        let p =
            session_create_project_impl(&sessions, "p", &ppath, "P", Some(&gpath), "blank", None)
                .unwrap();
        assert_eq!(members(&gpath), [(p.id, ppath)]);
    }

    #[test]
    fn member_row_is_written_on_open() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", None).unwrap();
        let p =
            session_create_project_impl(&sessions, "p", &ppath, "P", Some(&gpath), "blank", None)
                .unwrap();
        sessions.remove("p");
        Connection::open(db_of(&gpath))
            .unwrap()
            .execute("DELETE FROM members", [])
            .unwrap();

        session_open_project_impl(&sessions, "p", &ppath, None).unwrap();
        assert_eq!(members(&gpath), [(p.id, ppath)]);
    }

    #[test]
    fn member_path_follows_moved_project_folder() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        let qpath = path_str(&dir.path().join("q"));
        session_create_group_impl(&sessions, "g", &gpath, "G", None).unwrap();
        let p =
            session_create_project_impl(&sessions, "p", &ppath, "P", Some(&gpath), "blank", None)
                .unwrap();
        sessions.remove("p");
        fs::rename(&ppath, &qpath).unwrap();

        session_open_project_impl(&sessions, "p", &qpath, None).unwrap();
        assert_eq!(members(&gpath), [(p.id, qpath)]);
    }
}
