//! Timeline event commands. Events are entries of the event type.

use std::collections::BTreeMap;

use serde_json::Value;

use crate::db::DbError;
use crate::db::event_entries::{
    EffectiveEvent, Event, EventInput, EventWrite, apply_event_overrides, create_event, delete_event,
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
) -> Result<EventWrite, IpcError> {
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
) -> Result<EventWrite, IpcError> {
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
    use crate::commands::relations_events::lanes::lane_create_impl;
    use crate::commands::relations_events::test_support::path_str;
    use crate::commands::session::session_create_group_impl;
    use crate::db::event_entries::EventInput;
    use crate::db::events::{EventDate, Precision};
    use tempfile::TempDir;

    fn scheduled(title: &str, lane_id: Option<String>, year: i64) -> EventInput {
        EventInput {
            ruleset_id: Some("gregorian".into()),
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

    fn unscheduled(title: &str) -> EventInput {
        EventInput {
            ruleset_id: Some("gregorian".into()),
            start: None,
            precision: None,
            ..scheduled(title, None, 0)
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
        assert_eq!(updated.event.title, "二");
        event_delete_impl(&sessions, "g", &created.id).unwrap();
        assert_eq!(
            event_get_impl(&sessions, "g", &created.id)
                .unwrap_err()
                .code,
            "notFound"
        );
    }

    fn create_project_on(sessions: &Sessions, label: &str, folder: &str, group: Option<&str>) {
        crate::commands::session::session_create_project_impl(
            sessions, label, folder, "P", group, "blank", true, None,
        )
        .unwrap();
    }

    #[test]
    fn group_events_list_by_lane_and_unscheduled() {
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
        let lane = lane_create_impl(&sessions, "g", "主線", "circle", None, "gregorian").unwrap();
        let e1 = add_event(
            &sessions,
            "g",
            scheduled("開戰", Some(lane.id.clone()), 1990),
        );
        let e2 = add_event(&sessions, "g", scheduled("和談", None, 1980));
        let e3 = add_event(&sessions, "g", unscheduled("未定"));

        let all: Vec<String> = events_list_impl(&sessions, "g", None)
            .unwrap()
            .into_iter()
            .map(|e| e.event.id)
            .collect();
        assert_eq!(all, vec![e2, e1.clone(), e3.clone()]);
        let in_lane = events_list_impl(&sessions, "g", Some(&lane.id)).unwrap();
        assert_eq!(in_lane.len(), 1);
        assert_eq!(in_lane[0].event.id, e1);
        assert_eq!(
            in_lane[0].source,
            crate::db::event_entries::EventSource::Own
        );
        assert!(in_lane[0].overridden_fields.is_empty());
        let unsched = events_unscheduled_impl(&sessions, "g").unwrap();
        assert_eq!(unsched.len(), 1);
        assert_eq!(unsched[0].event.id, e3);
    }

    #[test]
    fn project_with_group_lists_group_events_as_group_source() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let group_event = add_event(&sessions, "g", scheduled("群組事件", None, 1990));
        add_event(&sessions, "g", unscheduled("群組未定"));
        create_project_on(&sessions, "p", &ppath, Some(&gpath));
        let own_event = add_event(&sessions, "p", scheduled("自己事件", None, 2000));
        add_event(&sessions, "p", unscheduled("自己未定"));

        let listed = events_list_impl(&sessions, "p", None).unwrap();
        assert_eq!(listed.len(), 4);
        let grp = listed.iter().find(|e| e.event.id == group_event).unwrap();
        assert_eq!(grp.source, crate::db::event_entries::EventSource::Group);
        let own = listed.iter().find(|e| e.event.id == own_event).unwrap();
        assert_eq!(own.source, crate::db::event_entries::EventSource::Own);
        assert_eq!(events_unscheduled_impl(&sessions, "p").unwrap().len(), 2);
        assert_eq!(
            event_get_impl(&sessions, "p", &group_event).unwrap().source,
            crate::db::event_entries::EventSource::Group
        );
    }

    #[test]
    fn project_without_group_wraps_own_events() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        create_project_on(&sessions, "p", &path_str(&dir.path().join("p.db")), None);
        let id = add_event(&sessions, "p", scheduled("一", None, 1990));
        let got = event_get_impl(&sessions, "p", &id).unwrap();
        assert_eq!(got.source, crate::db::event_entries::EventSource::Own);
        assert!(got.overridden_fields.is_empty());
        assert_eq!(events_list_impl(&sessions, "p", None).unwrap().len(), 1);
    }

    #[test]
    fn project_rejects_event_writes_to_group_event() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let group_event = add_event(&sessions, "g", scheduled("群組", None, 1990));
        create_project_on(
            &sessions,
            "p",
            &path_str(&dir.path().join("p.db")),
            Some(&gpath),
        );

        let err = event_update_impl(&sessions, "p", &group_event, &scheduled("改", None, 1991))
            .unwrap_err();
        assert_eq!(err.code, "invalid");
        let err = event_delete_impl(&sessions, "p", &group_event).unwrap_err();
        assert_eq!(err.code, "invalid");
        assert_eq!(
            event_get_impl(&sessions, "p", &group_event)
                .unwrap()
                .event
                .title,
            "群組"
        );
    }

    #[test]
    fn project_applies_group_event_overrides_in_one_call() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let group_event = add_event(&sessions, "g", scheduled("群組", None, 1990));
        create_project_on(
            &sessions,
            "p",
            &path_str(&dir.path().join("p.db")),
            Some(&gpath),
        );

        let set = set_of(&[
            ("title", serde_json::json!("專案")),
            ("description", serde_json::json!("說明")),
        ]);
        event_overrides_apply_impl(&sessions, "p", &group_event, &set, &[]).unwrap();
        let got = event_get_impl(&sessions, "p", &group_event).unwrap();
        assert_eq!(got.event.title, "專案");
        assert_eq!(
            got.overridden_fields,
            ["description", "title"]
        );

        let clear = ["description", "title"].map(String::from);
        event_overrides_apply_impl(&sessions, "p", &group_event, &BTreeMap::new(), &clear).unwrap();
        let got = event_get_impl(&sessions, "p", &group_event).unwrap();
        assert_eq!(got.event.title, "群組");
        assert_eq!(got.source, crate::db::event_entries::EventSource::Group);
    }

    #[test]
    fn project_refuses_time_overrides_of_group_events_but_allows_clearing() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let group_event = add_event(&sessions, "g", scheduled("群組", None, 1990));
        create_project_on(&sessions, "p", &path_str(&dir.path().join("p.db")), Some(&gpath));
        let set = set_of(&[
            ("start", serde_json::json!({"year": 1991, "month": null, "day": null, "hour": null})),
            ("end", Value::Null),
            ("precision", serde_json::json!("year")),
        ]);
        let err = event_overrides_apply_impl(&sessions, "p", &group_event, &set, &[]).unwrap_err();
        assert_eq!(err.code, "invalid");
        let clear = ["start", "end", "precision"].map(String::from);
        event_overrides_apply_impl(&sessions, "p", &group_event, &BTreeMap::new(), &clear).unwrap();
    }

    #[test]
    fn project_entry_save_refuses_a_time_override_of_a_group_event() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let group_event = add_event(&sessions, "g", scheduled("群組", None, 1990));
        create_project_on(&sessions, "p", &path_str(&dir.path().join("p.db")), Some(&gpath));
        let when = sessions
            .with("p", |s| Ok(crate::db::event_entries::when_slot_of(s.conn(), &group_event)?))
            .unwrap()
            .unwrap();
        let changes = crate::db::save::EntryChanges {
            values: vec![crate::db::save::ValueChange {
                slot_id: when,
                value_json: Some(r#"{"start":null,"end":null,"precision":null,"rulesetId":null}"#.into()),
            }],
            aliases: None,
            handle: None,
        };
        let err = crate::commands::save::entry_save_impl(&sessions, "p", &group_event, &changes).unwrap_err();
        assert_eq!(err.code, "invalid");
    }

    #[test]
    fn overrides_apply_refuses_a_bad_change_and_writes_nothing() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let group_event = add_event(&sessions, "g", scheduled("群組", None, 1990));
        create_project_on(
            &sessions,
            "p",
            &path_str(&dir.path().join("p.db")),
            Some(&gpath),
        );

        let set = set_of(&[
            ("title", serde_json::json!("改")),
            ("start", serde_json::json!({"year": 2000})),
            ("end", serde_json::json!({"year": 1980})),
            ("precision", serde_json::json!("year")),
        ]);
        let err = event_overrides_apply_impl(&sessions, "p", &group_event, &set, &[]).unwrap_err();
        assert_eq!(err.code, "invalid");
        let got = event_get_impl(&sessions, "p", &group_event).unwrap();
        assert_eq!(got.event.title, "群組");
        assert!(got.overridden_fields.is_empty());
    }
}
