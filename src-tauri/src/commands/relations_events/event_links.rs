//! Event link commands. Rules and storage live in `db::event_links`.

use crate::db::event_links::{EventLink, Side, create_link, delete_link, list_links};
use crate::ipc_error::IpcError;
use crate::session::Sessions;

pub fn event_link_list_impl(sessions: &Sessions, label: &str) -> Result<Vec<EventLink>, IpcError> {
    sessions.with(label, |s| Ok(list_links(s.conn())?))
}

pub fn event_link_create_impl(
    sessions: &Sessions,
    label: &str,
    a_entry_id: &str,
    a_side: Side,
    b_entry_id: &str,
    b_side: Side,
) -> Result<EventLink, IpcError> {
    sessions.with(label, |s| {
        Ok(create_link(s.conn(), a_entry_id, a_side, b_entry_id, b_side)?)
    })
}

pub fn event_link_delete_impl(sessions: &Sessions, label: &str, id: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(delete_link(s.conn(), id)?))
}

#[tauri::command(async)]
pub fn event_link_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<EventLink>, IpcError> {
    event_link_list_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn event_link_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    a_entry_id: String,
    a_side: Side,
    b_entry_id: String,
    b_side: Side,
) -> Result<EventLink, IpcError> {
    event_link_create_impl(&state, window.label(), &a_entry_id, a_side, &b_entry_id, b_side)
}

#[tauri::command(async)]
pub fn event_link_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    event_link_delete_impl(&state, window.label(), &id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::relations_events::events::event_create_impl;
    use crate::commands::relations_events::test_support::path_str;
    use crate::commands::session::session_create_group_impl;
    use crate::db::event_entries::EventInput;
    use crate::db::events::{EventDate, Precision};
    use tempfile::TempDir;

    fn dated(title: &str, hour: i64) -> EventInput {
        let at = |h| EventDate { year: 417, month: Some(3), day: Some(1), hour: Some(h) };
        EventInput {
            ruleset_id: Some("gregorian".into()),
            title: title.into(),
            lane_id: None,
            start: Some(at(hour)),
            end: Some(at(hour + 5)),
            precision: Some(Precision::Hour),
            location_entry_id: None,
            scene_id: None,
            description: None,
            image: None,
            participants: Vec::new(),
        }
    }

    #[test]
    fn link_create_list_delete_round_trip_and_refusals() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        session_create_group_impl(&sessions, "g", &path_str(&dir.path().join("g.db")), "G", true, None)
            .unwrap();
        let a = event_create_impl(&sessions, "g", &dated("A", 1)).unwrap().id;
        let b = event_create_impl(&sessions, "g", &dated("B", 2)).unwrap().id;
        let link = event_link_create_impl(&sessions, "g", &a, Side::Start, &b, Side::End).unwrap();
        assert_eq!(event_link_list_impl(&sessions, "g").unwrap(), vec![link.clone()]);
        let again = event_link_create_impl(&sessions, "g", &b, Side::End, &a, Side::Start).unwrap_err();
        assert_eq!(again.code, "invalid");
        event_link_delete_impl(&sessions, "g", &link.id).unwrap();
        assert!(event_link_list_impl(&sessions, "g").unwrap().is_empty());
    }
}
