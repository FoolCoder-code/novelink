//! Timeline lane commands.

use crate::db::effective_events::list_effective_lanes;
use crate::db::events::{Lane, create_lane, delete_lane, list_lanes, reorder_lanes, update_lane};
use crate::ipc_error::IpcError;
use crate::session::Sessions;

use super::reads_group;

pub fn lanes_list_impl(sessions: &Sessions, label: &str) -> Result<Vec<Lane>, IpcError> {
    sessions.with(label, |s| {
        if reads_group(s) {
            Ok(list_effective_lanes(s.conn())?)
        } else {
            Ok(list_lanes(s.conn())?)
        }
    })
}

pub fn lane_create_impl(
    sessions: &Sessions,
    label: &str,
    name: &str,
    shape: &str,
    color: Option<&str>,
    ruleset_id: &str,
) -> Result<Lane, IpcError> {
    sessions.with(label, |s| Ok(create_lane(s.conn(), name, shape, color, ruleset_id)?))
}

pub fn lane_update_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    name: &str,
    shape: &str,
    color: Option<&str>,
    ruleset_id: &str,
) -> Result<Lane, IpcError> {
    sessions.with(label, |s| Ok(update_lane(s.conn(), id, name, shape, color, ruleset_id)?))
}

pub fn lane_delete_impl(sessions: &Sessions, label: &str, id: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(delete_lane(s.conn(), id)?))
}

pub fn lanes_reorder_impl(
    sessions: &Sessions,
    label: &str,
    ids: &[String],
) -> Result<(), IpcError> {
    sessions.with(label, |s| {
        let ids: Vec<&str> = ids.iter().map(String::as_str).collect();
        Ok(reorder_lanes(s.conn(), &ids)?)
    })
}

#[tauri::command(async)]
pub fn lanes_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<Lane>, IpcError> {
    lanes_list_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn lane_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    name: String,
    shape: String,
    color: Option<String>,
    ruleset_id: String,
) -> Result<Lane, IpcError> {
    lane_create_impl(&state, window.label(), &name, &shape, color.as_deref(), &ruleset_id)
}

#[tauri::command(async)]
pub fn lane_update(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    name: String,
    shape: String,
    color: Option<String>,
    ruleset_id: String,
) -> Result<Lane, IpcError> {
    lane_update_impl(&state, window.label(), &id, &name, &shape, color.as_deref(), &ruleset_id)
}

#[tauri::command(async)]
pub fn lane_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    lane_delete_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn lanes_reorder(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    ids: Vec<String>,
) -> Result<(), IpcError> {
    lanes_reorder_impl(&state, window.label(), &ids)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::relations_events::test_support::path_str;
    use crate::commands::session::{session_create_group_impl, session_create_project_impl};
    use crate::db::events::LaneOrigin;
    use tempfile::TempDir;

    #[test]
    fn group_lanes_crud_and_order() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let x = lane_create_impl(&sessions, "g", "第一卷", "circle", None, "gregorian").unwrap();
        let y = lane_create_impl(&sessions, "g", "第二卷", "circle", None, "gregorian").unwrap();
        let ids = |v: Vec<Lane>| v.into_iter().map(|l| l.id).collect::<Vec<_>>();
        assert_eq!(
            ids(lanes_list_impl(&sessions, "g").unwrap()),
            vec![x.id.clone(), y.id.clone()]
        );

        lanes_reorder_impl(&sessions, "g", &[y.id.clone(), x.id.clone()]).unwrap();
        assert_eq!(
            ids(lanes_list_impl(&sessions, "g").unwrap()),
            vec![y.id.clone(), x.id.clone()]
        );

        let renamed = lane_update_impl(&sessions, "g", &x.id, "卷一", "circle", None, "gregorian").unwrap();
        assert_eq!(renamed.name, "卷一");
        lane_delete_impl(&sessions, "g", &y.id).unwrap();
        assert_eq!(
            ids(lanes_list_impl(&sessions, "g").unwrap()),
            vec![x.id.clone()]
        );
    }

    #[test]
    fn project_with_group_lists_group_lanes_and_rejects_writes_to_them() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let group_lane = lane_create_impl(&sessions, "g", "群組線", "diamond", Some("entity-item"), "gregorian").unwrap();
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
        let own_lane = lane_create_impl(&sessions, "p", "自己線", "circle", None, "gregorian").unwrap();

        let names: Vec<String> = lanes_list_impl(&sessions, "p")
            .unwrap()
            .into_iter()
            .map(|l| l.name)
            .collect();
        assert!(names.contains(&"群組線".to_string()));
        assert!(names.contains(&"自己線".to_string()));
        let origin_of = |name: &str| {
            lanes_list_impl(&sessions, "p")
                .unwrap()
                .into_iter()
                .find(|l| l.name == name)
                .unwrap()
                .origin
        };
        assert_eq!(origin_of("群組線"), LaneOrigin::Group);
        assert_eq!(origin_of("自己線"), LaneOrigin::Own);
        let group_seen = lanes_list_impl(&sessions, "p")
            .unwrap()
            .into_iter()
            .find(|l| l.name == "群組線")
            .unwrap();
        assert_eq!((group_seen.shape.as_str(), group_seen.color.as_deref()), ("diamond", Some("entity-item")));

        let err = lane_update_impl(&sessions, "p", &group_lane.id, "改", "circle", None, "gregorian").unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = lane_delete_impl(&sessions, "p", &group_lane.id).unwrap_err();
        assert_eq!(err.code, "notFound");
        assert_eq!(
            lane_update_impl(&sessions, "p", &own_lane.id, "改", "circle", None, "gregorian")
                .unwrap()
                .name,
            "改"
        );
    }

    #[test]
    fn lane_commands_reject_unknown_shape_and_color() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        session_create_project_impl(&sessions, "p", &path_str(&dir.path().join("p.db")), "P", None, "blank", true, None).unwrap();
        assert_eq!(lane_create_impl(&sessions, "p", "線", "square", None, "gregorian").unwrap_err().code, "invalid");
        assert_eq!(lane_create_impl(&sessions, "p", "線", "circle", Some("red"), "gregorian").unwrap_err().code, "invalid");
        let lane = lane_create_impl(&sessions, "p", "線", "circle", Some("#A1B2C3"), "gregorian").unwrap();
        assert_eq!(lane.color.as_deref(), Some("#a1b2c3"));
        assert_eq!(lane_update_impl(&sessions, "p", &lane.id, "線", "hexagon", None, "gregorian").unwrap().shape, "hexagon");
        assert_eq!(lane_update_impl(&sessions, "p", &lane.id, "線", "", None, "gregorian").unwrap_err().code, "invalid");
    }

    #[test]
    fn project_without_group_lists_own_lanes_only() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        session_create_project_impl(
            &sessions,
            "p",
            &path_str(&dir.path().join("p.db")),
            "P",
            None,
            "blank",
            true,
            None,
        )
        .unwrap();
        lane_create_impl(&sessions, "p", "線", "circle", None, "gregorian").unwrap();
        assert_eq!(lanes_list_impl(&sessions, "p").unwrap().len(), 1);
    }
}
