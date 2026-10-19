use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::Connection;

use crate::db::manuscript::{NodeKind, create_node};
use crate::db::{DbError, create_group, create_project, meta_get, open_group, open_project, seed_builtin_types};
use crate::ipc_error::IpcError;
use crate::session::{Session, SessionInfo, Sessions};

use super::registry::{add_member, record_group, record_project};
use super::{DB_FILE, register};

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
    open: bool,
    registry: Option<&Path>,
) -> Result<SessionInfo, IpcError> {
    let folder = Path::new(folder);
    let file = new_db_file(folder)?;
    make_folder(folder)?;
    let conn = create_group(&file, name)?;
    seed_builtin_types(&conn)?;
    record_group(registry, &conn, folder);
    let session = Session::Group {
        conn,
        path: folder.to_path_buf(),
    };
    if open {
        register(sessions, label, session, registry)
    } else {
        session.info(registry)
    }
}

pub fn session_create_project_impl(
    sessions: &Sessions,
    label: &str,
    folder: &str,
    name: &str,
    group_folder: Option<&str>,
    template: &str,
    open: bool,
    registry: Option<&Path>,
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
    record_project(registry, &conn, folder);
    let session = Session::Project {
        conn,
        group_status,
        path: folder.to_path_buf(),
    };
    if open {
        return register(sessions, label, session, registry);
    }
    let mut info = session.info(registry)?;
    info.group_id = group.as_ref().map(|(id, _)| id.clone());
    info.group_folder = group_folder.map(str::to_string);
    Ok(info)
}

#[cfg(test)]
mod tests {
    use crate::commands::session::*;
    use crate::db::registry::{list_groups, list_projects, open_registry};
    use crate::db::{EntryType, list_types};
    use super::*;
    use tempfile::TempDir;
    use crate::commands::session::test_support::*;

    /// The connection's own types only (no group types).
    fn entry_types_list_impl(sessions: &Sessions, label: &str) -> Result<Vec<EntryType>, IpcError> {
        sessions.with(label, |s| Ok(list_types(s.conn())?))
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
    fn create_lays_out_folder_with_database_and_assets() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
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
        session_create_group_impl(&sessions, "a", &gpath, "G", true, None).unwrap();
        let err =
            session_create_group_impl(&sessions, "b", &gpath, "Other", true, None).unwrap_err();
        assert_eq!(err.code, "pathExists");
        assert!(session_info_impl(&sessions, "b", None).is_err());
    }

    #[test]
    fn blank_template_builds_chapter_and_scene() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "blank", true, None)
            .unwrap();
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
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "novel",
            true,
            None,
        )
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
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "short", true, None)
            .unwrap();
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
        let err =
            session_create_project_impl(&sessions, "p", &ppath, "P", None, "poem", true, None)
                .unwrap_err();
        assert_eq!(err.code, "invalid");
        assert!(!dir.path().join("p").exists());
    }

    #[test]
    fn group_from_command_has_builtin_types() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        session_create_group_impl(
            &sessions,
            "g",
            &path_str(&dir.path().join("g")),
            "G",
            true,
            None,
        )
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
            true,
            None,
        )
        .unwrap();
        assert_eq!(entry_types_list_impl(&sessions, "p").unwrap().len(), 5);
    }

    #[test]
    fn project_with_group_has_only_its_event_type() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &path_str(&dir.path().join("p")),
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        assert_eq!(own_type_count(&sessions, "p"), 1);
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
            true,
            None,
        )
        .unwrap_err();
        assert_eq!(err.code, "sqlite");
    }

    #[test]
    fn member_row_is_written_on_create() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let p = session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        assert_eq!(members(&gpath), [(p.id, ppath)]);
    }

    #[test]
    fn create_project_without_open_keeps_window_session() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let gpath = path_str(&dir.path().join("g"));
        let first = path_str(&dir.path().join("first"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "w", &gpath, "G", true, Some(&reg)).unwrap();
        let first_info = session_create_project_impl(
            &sessions,
            "w",
            &first,
            "First",
            Some(&gpath),
            "blank",
            true,
            Some(&reg),
        )
        .unwrap();

        let info = session_create_project_impl(
            &sessions,
            "w",
            &ppath,
            "P",
            Some(&gpath),
            "novel",
            false,
            Some(&reg),
        )
        .unwrap();
        assert_eq!(
            (info.kind.as_str(), info.path.as_str()),
            ("project", ppath.as_str())
        );
        assert!(db_of(&ppath).is_file());
        assert!(Path::new(&ppath).join("assets").is_dir());
        assert!(members(&gpath).contains(&(info.id.clone(), ppath.clone())));
        assert_eq!(info.group_folder.as_deref(), Some(gpath.as_str()));
        flush_registry_writes();
        let projects = list_projects(&open_registry(&reg).unwrap()).unwrap();
        assert!(projects.iter().any(|p| p.id == info.id));
        assert_eq!(session_info_impl(&sessions, "w", None).unwrap(), first_info);
    }

    #[test]
    fn create_group_without_open_keeps_window_session() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let first = session_create_project_impl(
            &sessions,
            "w",
            &path_str(&dir.path().join("p")),
            "P",
            None,
            "blank",
            true,
            Some(&reg),
        )
        .unwrap();
        let gpath = path_str(&dir.path().join("g"));

        let info =
            session_create_group_impl(&sessions, "w", &gpath, "G", false, Some(&reg)).unwrap();
        assert_eq!(
            (info.kind.as_str(), info.path.as_str()),
            ("group", gpath.as_str())
        );
        assert!(db_of(&gpath).is_file());
        assert!(Path::new(&gpath).join("assets").is_dir());
        flush_registry_writes();
        let groups = list_groups(&open_registry(&reg).unwrap()).unwrap();
        assert!(groups.iter().any(|g| g.id == info.id));
        assert_eq!(session_info_impl(&sessions, "w", None).unwrap(), first);
    }

    #[test]
    fn create_without_open_and_no_session_stays_no_session() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        session_create_group_impl(&sessions, "w", &gpath, "G", false, None).unwrap();
        assert_eq!(
            session_info_impl(&sessions, "w", None).unwrap_err().code,
            "noSession"
        );
        let ppath = path_str(&dir.path().join("p"));
        session_create_project_impl(&sessions, "w", &ppath, "P", None, "blank", false, None)
            .unwrap();
        assert_eq!(
            session_info_impl(&sessions, "w", None).unwrap_err().code,
            "noSession"
        );
    }

    #[test]
    fn create_without_open_into_existing_database_is_path_exists() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        session_create_group_impl(&sessions, "a", &gpath, "G", true, None).unwrap();
        let err =
            session_create_group_impl(&sessions, "b", &gpath, "Other", false, None).unwrap_err();
        assert_eq!(err.code, "pathExists");
        let err =
            session_create_project_impl(&sessions, "b", &gpath, "P", None, "blank", false, None)
                .unwrap_err();
        assert_eq!(err.code, "pathExists");
        assert_eq!(
            session_info_impl(&sessions, "b", None).unwrap_err().code,
            "noSession"
        );
    }

    #[test]
    fn create_without_open_with_unknown_template_leaves_nothing_behind() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p"));
        let err =
            session_create_project_impl(&sessions, "p", &ppath, "P", None, "poem", false, None)
                .unwrap_err();
        assert_eq!(err.code, "invalid");
        assert!(!dir.path().join("p").exists());
        assert_eq!(
            session_info_impl(&sessions, "p", None).unwrap_err().code,
            "noSession"
        );
    }
}
