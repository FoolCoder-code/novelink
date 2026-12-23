//! Scene snapshot commands. Snapshots exist only in project files.

use crate::db::now_ms;
use crate::db::snapshots::{self, Policy, Stored, Summary};
use crate::ipc_error::IpcError;
use crate::session::Sessions;

use super::manuscript::with_project;

pub fn snapshot_list_impl(
    sessions: &Sessions,
    label: &str,
    scene_id: &str,
) -> Result<Vec<Summary>, IpcError> {
    with_project(sessions, label, |c| snapshots::list(c, scene_id))
}

pub fn snapshot_get_impl(sessions: &Sessions, label: &str, id: &str) -> Result<Stored, IpcError> {
    with_project(sessions, label, |c| snapshots::get(c, id))
}

pub fn snapshot_create_impl(
    sessions: &Sessions,
    label: &str,
    scene_id: &str,
    policy: Policy,
) -> Result<String, IpcError> {
    with_project(sessions, label, |c| {
        snapshots::create_manual(c, scene_id, policy, now_ms())
    })
}

pub fn snapshot_delete_impl(sessions: &Sessions, label: &str, id: &str) -> Result<(), IpcError> {
    with_project(sessions, label, |c| snapshots::delete(c, id))
}

pub fn snapshot_restore_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    policy: Policy,
) -> Result<String, IpcError> {
    with_project(sessions, label, |c| {
        snapshots::restore(c, id, policy, now_ms())
    })
}

#[tauri::command(async)]
pub fn snapshot_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    scene_id: String,
) -> Result<Vec<Summary>, IpcError> {
    snapshot_list_impl(&state, window.label(), &scene_id)
}

#[tauri::command(async)]
pub fn snapshot_get(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<Stored, IpcError> {
    snapshot_get_impl(&state, window.label(), &id)
}

/// Returns the new snapshot's id.
#[tauri::command(async)]
pub fn snapshot_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    scene_id: String,
    merge_window_minutes: Option<i64>,
    retention: Option<i64>,
) -> Result<String, IpcError> {
    let policy = Policy::new(merge_window_minutes, retention)?;
    snapshot_create_impl(&state, window.label(), &scene_id, policy)
}

#[tauri::command(async)]
pub fn snapshot_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    snapshot_delete_impl(&state, window.label(), &id)
}

/// Returns the scene's body after the restore.
#[tauri::command(async)]
pub fn snapshot_restore(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    merge_window_minutes: Option<i64>,
    retention: Option<i64>,
) -> Result<String, IpcError> {
    let policy = Policy::new(merge_window_minutes, retention)?;
    snapshot_restore_impl(&state, window.label(), &id, policy)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::manuscript::{manuscript_node_create_impl, manuscript_set_body_impl};
    use crate::commands::session::{session_create_group_impl, session_create_project_impl};
    use crate::db::manuscript::NodeKind;
    use tempfile::TempDir;

    fn project(dir: &TempDir) -> Sessions {
        let sessions = Sessions::default();
        let path = dir.path().join("p.db");
        session_create_project_impl(
            &sessions,
            "w",
            path.to_str().unwrap(),
            "P",
            None,
            "blank",
            true,
            None,
        )
        .unwrap();
        sessions
    }

    fn body(text: &str) -> String {
        format!(r#"{{"v":1,"text":"{text}"}}"#)
    }

    #[test]
    fn create_list_get_and_restore_round_trip() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        let chapter = manuscript_node_create_impl(&s, "w", None, NodeKind::Chapter, "c").unwrap();
        let scene =
            manuscript_node_create_impl(&s, "w", Some(&chapter.id), NodeKind::Scene, "s").unwrap();
        assert!(snapshot_create_impl(&s, "w", &scene.id, Policy::default()).is_err());
        manuscript_set_body_impl(
            &s,
            "w",
            &scene.id,
            Some(&body("one")),
            1,
            2,
            Policy::default(),
        )
        .unwrap();
        let first = snapshot_create_impl(&s, "w", &scene.id, Policy::default()).unwrap();
        manuscript_set_body_impl(
            &s,
            "w",
            &scene.id,
            Some(&body("two")),
            3,
            4,
            Policy::default(),
        )
        .unwrap();

        let rows = snapshot_list_impl(&s, "w", &scene.id).unwrap();
        assert_eq!(rows.len(), 3);
        let manual = rows.iter().find(|r| r.manual).unwrap();
        assert_eq!(manual.id, first);
        assert!(!rows[0].manual && !rows[0].merged);
        let stored = snapshot_get_impl(&s, "w", &first).unwrap();
        assert_eq!(
            (stored.body.as_str(), stored.word_count),
            (body("one").as_str(), 1)
        );

        let restored = snapshot_restore_impl(&s, "w", &first, Policy::default()).unwrap();
        assert_eq!(restored, body("one"));
        assert!(snapshot_list_impl(&s, "w", &scene.id).unwrap().len() >= 3);
    }

    #[test]
    fn invalid_settings_and_missing_ids_are_rejected() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        assert_eq!(
            Policy::new(Some(-1), None).unwrap_err().to_string(),
            "invalid: merge window is negative"
        );
        let err = snapshot_get_impl(&s, "w", "missing").unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = snapshot_restore_impl(&s, "w", "missing", Policy::default()).unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn group_session_rejects_snapshot_commands() {
        let dir = TempDir::new().unwrap();
        let s = Sessions::default();
        let path = dir.path().join("g.db");
        session_create_group_impl(&s, "g", path.to_str().unwrap(), "G", true, None).unwrap();
        assert_eq!(
            snapshot_list_impl(&s, "g", "x").unwrap_err().code,
            "invalid"
        );
        assert_eq!(snapshot_get_impl(&s, "g", "x").unwrap_err().code, "invalid");
    }
}
