//! Manuscript commands. The manuscript exists only in project files.
#![allow(dead_code)]

use rusqlite::Connection;

use crate::db::DbError;
use crate::db::manuscript::{self, Node, NodeKind};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

const PROJECT_ONLY: &str = "the manuscript exists only in project files";

fn with_project<T>(
    sessions: &Sessions,
    label: &str,
    f: impl FnOnce(&Connection) -> Result<T, DbError>,
) -> Result<T, IpcError> {
    sessions.with(label, |s| match &*s {
        Session::Project { .. } => Ok(f(s.conn())?),
        Session::Group { .. } => Err(IpcError {
            code: "invalid".into(),
            message: PROJECT_ONLY.into(),
        }),
    })
}

pub fn manuscript_tree_impl(sessions: &Sessions, label: &str) -> Result<Vec<Node>, IpcError> {
    with_project(sessions, label, manuscript::list_tree)
}

pub fn manuscript_children_impl(
    sessions: &Sessions,
    label: &str,
    parent_id: Option<&str>,
) -> Result<Vec<Node>, IpcError> {
    with_project(sessions, label, |c| manuscript::list_children(c, parent_id))
}

pub fn manuscript_node_create_impl(
    sessions: &Sessions,
    label: &str,
    parent_id: Option<&str>,
    kind: NodeKind,
    title: &str,
) -> Result<Node, IpcError> {
    with_project(sessions, label, |c| {
        manuscript::create_node(c, parent_id, kind, title)
    })
}

pub fn manuscript_node_rename_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    title: &str,
) -> Result<(), IpcError> {
    with_project(sessions, label, |c| manuscript::rename_node(c, id, title))
}

pub fn manuscript_node_delete_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
) -> Result<(), IpcError> {
    with_project(sessions, label, |c| manuscript::delete_node(c, id))
}

pub fn manuscript_node_move_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    new_parent: Option<&str>,
    index: usize,
) -> Result<(), IpcError> {
    with_project(sessions, label, |c| {
        manuscript::move_node(c, id, new_parent, index)
    })
}

#[tauri::command]
pub fn manuscript_tree(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<Node>, IpcError> {
    manuscript_tree_impl(&state, window.label())
}

#[tauri::command]
pub fn manuscript_children(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    parent_id: Option<String>,
) -> Result<Vec<Node>, IpcError> {
    manuscript_children_impl(&state, window.label(), parent_id.as_deref())
}

#[tauri::command]
pub fn manuscript_node_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    parent_id: Option<String>,
    kind: NodeKind,
    title: String,
) -> Result<Node, IpcError> {
    manuscript_node_create_impl(&state, window.label(), parent_id.as_deref(), kind, &title)
}

#[tauri::command]
pub fn manuscript_node_rename(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    title: String,
) -> Result<(), IpcError> {
    manuscript_node_rename_impl(&state, window.label(), &id, &title)
}

#[tauri::command]
pub fn manuscript_node_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    manuscript_node_delete_impl(&state, window.label(), &id)
}

#[tauri::command]
pub fn manuscript_node_move(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    new_parent: Option<String>,
    index: usize,
) -> Result<(), IpcError> {
    manuscript_node_move_impl(&state, window.label(), &id, new_parent.as_deref(), index)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::session::{session_create_group_impl, session_create_project_impl};
    use tempfile::TempDir;

    fn project(dir: &TempDir) -> Sessions {
        let sessions = Sessions::default();
        let path = dir.path().join("p.db");
        session_create_project_impl(&sessions, "w", path.to_str().unwrap(), "P", None).unwrap();
        sessions
    }

    fn titles(nodes: &[Node]) -> Vec<&str> {
        nodes.iter().map(|n| n.title.as_str()).collect()
    }

    #[test]
    fn tree_is_depth_first_in_order() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        let v1 = manuscript_node_create_impl(&s, "w", None, NodeKind::Volume, "v1").unwrap();
        manuscript_node_create_impl(&s, "w", None, NodeKind::Volume, "v2").unwrap();
        let c1 =
            manuscript_node_create_impl(&s, "w", Some(&v1.id), NodeKind::Chapter, "c1").unwrap();
        manuscript_node_create_impl(&s, "w", Some(&c1.id), NodeKind::Scene, "s1").unwrap();
        manuscript_node_create_impl(&s, "w", Some(&c1.id), NodeKind::Scene, "s2").unwrap();

        let tree = manuscript_tree_impl(&s, "w").unwrap();
        assert_eq!(titles(&tree), ["v1", "c1", "s1", "s2", "v2"]);
        let roots = manuscript_children_impl(&s, "w", None).unwrap();
        assert_eq!(titles(&roots), ["v1", "v2"]);
    }

    #[test]
    fn rename_move_and_delete_cascade() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        let v1 = manuscript_node_create_impl(&s, "w", None, NodeKind::Volume, "v1").unwrap();
        let v2 = manuscript_node_create_impl(&s, "w", None, NodeKind::Volume, "v2").unwrap();
        let c1 =
            manuscript_node_create_impl(&s, "w", Some(&v1.id), NodeKind::Chapter, "c1").unwrap();
        let c2 =
            manuscript_node_create_impl(&s, "w", Some(&v2.id), NodeKind::Chapter, "c2").unwrap();
        let s1 = manuscript_node_create_impl(&s, "w", Some(&c1.id), NodeKind::Scene, "s1").unwrap();

        manuscript_node_rename_impl(&s, "w", &c1.id, "Ch").unwrap();
        manuscript_node_move_impl(&s, "w", &s1.id, Some(&c2.id), 0).unwrap();
        let tree = manuscript_tree_impl(&s, "w").unwrap();
        assert_eq!(titles(&tree), ["v1", "Ch", "v2", "c2", "s1"]);

        manuscript_node_delete_impl(&s, "w", &v2.id).unwrap();
        let tree = manuscript_tree_impl(&s, "w").unwrap();
        assert_eq!(titles(&tree), ["v1", "Ch"]);
    }

    #[test]
    fn hierarchy_violations_are_invalid_and_unknown_ids_not_found() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        let v = manuscript_node_create_impl(&s, "w", None, NodeKind::Volume, "v").unwrap();
        let c = manuscript_node_create_impl(&s, "w", None, NodeKind::Chapter, "c").unwrap();

        let err =
            manuscript_node_create_impl(&s, "w", Some(&v.id), NodeKind::Scene, "s").unwrap_err();
        assert_eq!(err.code, "invalid");
        let err = manuscript_node_move_impl(&s, "w", &v.id, Some(&c.id), 0).unwrap_err();
        assert_eq!(err.code, "invalid");
        let err = manuscript_node_create_impl(&s, "w", Some("missing"), NodeKind::Scene, "s")
            .unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = manuscript_node_rename_impl(&s, "w", "missing", "x").unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = manuscript_node_delete_impl(&s, "w", "missing").unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = manuscript_node_move_impl(&s, "w", "missing", None, 0).unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn absent_session_is_no_session() {
        let s = Sessions::default();
        let err = manuscript_tree_impl(&s, "nobody").unwrap_err();
        assert_eq!(err.code, "noSession");
    }

    #[test]
    fn group_session_rejects_tree_commands() {
        let dir = TempDir::new().unwrap();
        let s = Sessions::default();
        let path = dir.path().join("g.db");
        session_create_group_impl(&s, "g", path.to_str().unwrap(), "G").unwrap();
        let err = manuscript_tree_impl(&s, "g").unwrap_err();
        assert_eq!(err.code, "invalid");
        assert_eq!(err.message, PROJECT_ONLY);
    }
}
