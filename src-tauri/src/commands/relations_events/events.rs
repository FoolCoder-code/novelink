//! Timeline event commands. Events are entries of the event type.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::db::DbError;
use crate::db::event_entries::{
    EffectiveEvent, Event, EventInput, apply_event_overrides, create_event, delete_event,
    get_effective_event, list_events, list_unscheduled, update_event,
};
use crate::ipc_error::IpcError;
use crate::session::Sessions;

use super::reads_group;

pub fn events_list_impl(
    sessions: &Sessions,
    label: &str,
    lane_id: Option<&str>,
) -> Result<Vec<EffectiveEvent>, IpcError> {
    sessions.with(label, |s| Ok(list_events(s.conn(), lane_id)?))
}

pub fn events_unscheduled_impl(
    sessions: &Sessions,
    label: &str,
) -> Result<Vec<EffectiveEvent>, IpcError> {
    sessions.with(label, |s| Ok(list_unscheduled(s.conn())?))
}

pub fn event_get_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
) -> Result<EffectiveEvent, IpcError> {
    sessions.with(label, |s| Ok(get_effective_event(s.conn(), id)?))
}

pub fn event_create_impl(
    sessions: &Sessions,
    label: &str,
    input: &EventInput,
) -> Result<Event, IpcError> {
    sessions.with(label, |s| Ok(create_event(s.conn(), input)?))
}

pub fn event_update_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    input: &EventInput,
) -> Result<Event, IpcError> {
    sessions.with(label, |s| Ok(update_event(s.conn(), id, input)?))
}

pub fn event_delete_impl(sessions: &Sessions, label: &str, id: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(delete_event(s.conn(), id)?))
}

/// Sets and clears group-event overrides in one write. Refused in a window without an attached group.
pub fn event_overrides_apply_impl(
    sessions: &Sessions,
    label: &str,
    event_id: &str,
    set: &BTreeMap<String, Value>,
    clear: &[String],
) -> Result<(), IpcError> {
    sessions.with(label, |s| {
        if !reads_group(s) {
            return Err(DbError::NotFound(format!("group event {event_id}")).into());
        }
        let set: BTreeMap<String, String> = set
            .iter()
            .map(|(field, value)| (field.clone(), value.to_string()))
            .collect();
        Ok(apply_event_overrides(s.conn(), event_id, &set, clear)?)
    })
}

#[tauri::command(async)]
pub fn event_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    input: EventInput,
) -> Result<Event, IpcError> {
    event_create_impl(&state, window.label(), &input)
}

#[tauri::command(async)]
pub fn event_update(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    input: EventInput,
) -> Result<Event, IpcError> {
    event_update_impl(&state, window.label(), &id, &input)
}

#[tauri::command(async)]
pub fn event_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    event_delete_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn event_overrides_apply(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    event_id: String,
    set: BTreeMap<String, Value>,
    clear: Vec<String>,
) -> Result<(), IpcError> {
    event_overrides_apply_impl(&state, window.label(), &event_id, &set, &clear)
}

#[tauri::command(async)]
pub fn events_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    lane_id: Option<String>,
) -> Result<Vec<EffectiveEvent>, IpcError> {
    events_list_impl(&state, window.label(), lane_id.as_deref())
}

#[tauri::command(async)]
pub fn events_unscheduled(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<EffectiveEvent>, IpcError> {
    events_unscheduled_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn event_get(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<EffectiveEvent, IpcError> {
    event_get_impl(&state, window.label(), &id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::relations_events::test_support::path_str;
    use crate::commands::session::session_create_group_impl;
    use crate::db::event_entries::EventInput;
    use crate::db::events::{EventDate, Precision};
    use tempfile::TempDir;

    fn scheduled(title: &str, lane_id: Option<String>, year: i64) -> EventInput {
        EventInput {
            title: title.into(),
            lane_id,
            start: Some(EventDate {
                year,
                month: None,
                day: None,
                hour: None,
            }),
            end: None,
            precision: Some(Precision::Year),
            location_entry_id: None,
            scene_id: None,
            description: None,
            image: None,
            participants: Vec::new(),
        }
    }

    fn add_event(sessions: &Sessions, label: &str, input: EventInput) -> String {
        sessions
            .with(label, |s| Ok(create_event(s.conn(), &input)?.id))
            .unwrap()
    }

    fn set_of(pairs: &[(&str, Value)]) -> BTreeMap<String, Value> {
        pairs.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()
    }

    #[test]
    fn overrides_apply_is_not_found_outside_an_attached_project() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let id = add_event(&sessions, "g", scheduled("群組", None, 1990));
        let set = set_of(&[("title", serde_json::json!("改"))]);
        let err = event_overrides_apply_impl(&sessions, "g", &id, &set, &[]).unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn event_create_update_delete_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        session_create_group_impl(
            &sessions,
            "g",
            &path_str(&dir.path().join("g.db")),
            "G",
            true,
            None,
        )
        .unwrap();
        let created = event_create_impl(&sessions, "g", &scheduled("一", None, 1990)).unwrap();
        let updated =
            event_update_impl(&sessions, "g", &created.id, &scheduled("二", None, 1991)).unwrap();
        assert_eq!(updated.title, "二");
        event_delete_impl(&sessions, "g", &created.id).unwrap();
        assert_eq!(
            event_get_impl(&sessions, "g", &created.id)
                .unwrap_err()
                .code,
            "notFound"
        );
    }
}
