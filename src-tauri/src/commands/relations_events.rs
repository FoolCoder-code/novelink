//! Relation and timeline event commands.
use std::collections::BTreeMap;

use serde_json::Value;

use crate::db::DbError;
use crate::db::GroupStatus;
use crate::db::effective_entries::{
    AliasKind, AliasOption, alias_options as effective_alias_options, list_effective_relations,
};
use crate::db::effective_events::{
    EffectiveEvent, EventSource, apply_event_overrides, get_effective_event, list_effective_events,
    list_effective_lanes, list_event_overrides, revert_event_override, set_event_override,
};
use crate::db::entries::list_aliases;
use crate::db::events::{
    Event, EventInput, Lane, create_event, create_lane, delete_event, delete_lane, get_event,
    list_events, list_lanes, list_unscheduled, rename_lane, reorder_lanes, update_event,
};
use crate::db::relation_overlay;
use crate::db::relations::{
    DerivedAlias, Relation, RelationAlias, RelationEnds, create_relation_with,
    list_alias_options_for_entry, list_derived_aliases, list_relation_aliases, list_relation_kinds,
    list_relations_for_entry, relation_ends,
};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

/// True when the window's project reads through its attached group.
fn reads_group(s: &Session) -> bool {
    matches!(
        s,
        Session::Project {
            group_status: GroupStatus::Attached,
            ..
        }
    )
}

fn own_alias_options(
    conn: &rusqlite::Connection,
    entry_id: &str,
) -> Result<Vec<AliasOption>, IpcError> {
    let mut out: Vec<AliasOption> = list_aliases(conn, entry_id)?
        .into_iter()
        .map(|a| AliasOption {
            id: a.id,
            text: a.text,
            kind: AliasKind::Entry,
        })
        .collect();
    out.extend(
        list_alias_options_for_entry(conn, entry_id)?
            .into_iter()
            .map(|a| AliasOption {
                id: a.id,
                text: a.text,
                kind: AliasKind::Relation,
            }),
    );
    Ok(out)
}

pub fn relations_for_entry_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<Relation>, IpcError> {
    sessions.with(label, |s| {
        let rels = if reads_group(s) {
            list_effective_relations(s.conn(), entry_id)?
        } else {
            list_relations_for_entry(s.conn(), entry_id)?
        };
        Ok(rels)
    })
}

pub fn relation_create_impl(
    sessions: &Sessions,
    label: &str,
    source_entry_id: &str,
    target_entry_id: &str,
    kind: &str,
    bidirectional: bool,
) -> Result<Relation, IpcError> {
    sessions.with(label, |s| {
        Ok(create_relation_with(
            s.conn(),
            source_entry_id,
            target_entry_id,
            kind,
            bidirectional,
        )?)
    })
}

pub fn relation_set_bidirectional_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    bidirectional: bool,
) -> Result<Relation, IpcError> {
    sessions.with(label, |s| {
        Ok(relation_overlay::set_bidirectional(
            s.conn(),
            id,
            bidirectional,
        )?)
    })
}

pub fn relation_update_kind_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    kind: &str,
) -> Result<Relation, IpcError> {
    sessions.with(label, |s| {
        Ok(relation_overlay::update_kind(s.conn(), id, kind)?)
    })
}

pub fn relation_delete_impl(sessions: &Sessions, label: &str, id: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(relation_overlay::delete(s.conn(), id)?))
}

pub fn relation_alias_add_impl(
    sessions: &Sessions,
    label: &str,
    relation_id: &str,
    text: &str,
    side: &str,
) -> Result<RelationAlias, IpcError> {
    sessions.with(label, |s| {
        Ok(relation_overlay::add_alias(
            s.conn(),
            relation_id,
            side,
            text,
        )?)
    })
}

pub fn relation_alias_rename_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    text: &str,
) -> Result<RelationAlias, IpcError> {
    sessions.with(label, |s| {
        Ok(relation_overlay::rename_alias(s.conn(), id, text)?)
    })
}

pub fn relation_alias_delete_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(relation_overlay::delete_alias(s.conn(), id)?))
}

pub fn relation_aliases_list_impl(
    sessions: &Sessions,
    label: &str,
    relation_id: &str,
) -> Result<Vec<RelationAlias>, IpcError> {
    sessions.with(label, |s| {
        if reads_group(s) {
            Ok(
                crate::db::effective_entries::list_effective_relation_aliases(
                    s.conn(),
                    relation_id,
                )?,
            )
        } else {
            Ok(list_relation_aliases(s.conn(), relation_id)?)
        }
    })
}

pub fn alias_options_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<AliasOption>, IpcError> {
    sessions.with(label, |s| {
        if reads_group(s) {
            Ok(effective_alias_options(s.conn(), entry_id)?)
        } else {
            own_alias_options(s.conn(), entry_id)
        }
    })
}

/// Derived aliases read the group through the attached file, so one read serves both modes.
pub fn entry_derived_aliases_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<DerivedAlias>, IpcError> {
    sessions.with(label, |s| Ok(list_derived_aliases(s.conn(), entry_id)?))
}

#[tauri::command(async)]
pub fn entry_derived_aliases(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<DerivedAlias>, IpcError> {
    entry_derived_aliases_impl(&state, window.label(), &entry_id)
}

pub fn relation_ends_for_entry_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<RelationEnds>, IpcError> {
    let relations = relations_for_entry_impl(sessions, label, entry_id)?;
    sessions.with(label, |s| {
        let entry_inherited = relation_overlay::is_inherited(s.conn(), entry_id)?;
        let mut ends = Vec::with_capacity(relations.len());
        for relation in &relations {
            let editable = relation_overlay::is_inherited(s.conn(), &relation.source_entry_id)?
                || relation_overlay::is_inherited(s.conn(), &relation.target_entry_id)?;
            ends.push(relation_ends(relation, entry_id, entry_inherited, editable));
        }
        Ok(ends)
    })
}

/// Marks the entry inherited and returns `true`. Refused outside a project with an attached group.
pub fn entry_relations_inherit_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<bool, IpcError> {
    sessions.with(label, |s| {
        relation_overlay::inherit(s.conn(), entry_id)?;
        Ok(true)
    })
}

/// Drops the entry's overlay and returns `false`. Refused outside a project with an attached group.
pub fn entry_relations_restore_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<bool, IpcError> {
    sessions.with(label, |s| {
        relation_overlay::restore(s.conn(), entry_id)?;
        Ok(false)
    })
}

pub fn entry_relations_inherited_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<bool, IpcError> {
    sessions.with(label, |s| {
        Ok(relation_overlay::is_inherited(s.conn(), entry_id)?)
    })
}

#[tauri::command(async)]
pub fn entry_relations_inherit(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<bool, IpcError> {
    entry_relations_inherit_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn entry_relations_restore(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<bool, IpcError> {
    entry_relations_restore_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn entry_relations_inherited(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<bool, IpcError> {
    entry_relations_inherited_impl(&state, window.label(), &entry_id)
}

pub fn relation_kinds_list_impl(sessions: &Sessions, label: &str) -> Result<Vec<String>, IpcError> {
    sessions.with(label, |s| {
        Ok(list_relation_kinds(s.conn(), reads_group(s))?)
    })
}

#[tauri::command(async)]
pub fn relation_kinds_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<String>, IpcError> {
    relation_kinds_list_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn relation_ends_for_entry(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<RelationEnds>, IpcError> {
    relation_ends_for_entry_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn relations_for_entry(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<Relation>, IpcError> {
    relations_for_entry_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn relation_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    source_entry_id: String,
    target_entry_id: String,
    kind: String,
    bidirectional: Option<bool>,
) -> Result<Relation, IpcError> {
    relation_create_impl(
        &state,
        window.label(),
        &source_entry_id,
        &target_entry_id,
        &kind,
        bidirectional.unwrap_or(false),
    )
}

#[tauri::command(async)]
pub fn relation_set_bidirectional(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    bidirectional: bool,
) -> Result<Relation, IpcError> {
    relation_set_bidirectional_impl(&state, window.label(), &id, bidirectional)
}

#[tauri::command(async)]
pub fn relation_update_kind(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    kind: String,
) -> Result<Relation, IpcError> {
    relation_update_kind_impl(&state, window.label(), &id, &kind)
}

#[tauri::command(async)]
pub fn relation_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    relation_delete_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn relation_alias_add(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    relation_id: String,
    text: String,
    side: Option<String>,
) -> Result<RelationAlias, IpcError> {
    relation_alias_add_impl(
        &state,
        window.label(),
        &relation_id,
        &text,
        side.as_deref().unwrap_or("source"),
    )
}

#[tauri::command(async)]
pub fn relation_alias_rename(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    text: String,
) -> Result<RelationAlias, IpcError> {
    relation_alias_rename_impl(&state, window.label(), &id, &text)
}

#[tauri::command(async)]
pub fn relation_alias_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    relation_alias_delete_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn relation_aliases_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    relation_id: String,
) -> Result<Vec<RelationAlias>, IpcError> {
    relation_aliases_list_impl(&state, window.label(), &relation_id)
}

#[tauri::command(async)]
pub fn alias_options(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<AliasOption>, IpcError> {
    alias_options_impl(&state, window.label(), &entry_id)
}

fn own_event(event: Event) -> EffectiveEvent {
    EffectiveEvent {
        event,
        source: EventSource::Own,
        overridden_fields: Vec::new(),
    }
}

pub fn events_list_impl(
    sessions: &Sessions,
    label: &str,
    lane_id: Option<&str>,
) -> Result<Vec<EffectiveEvent>, IpcError> {
    sessions.with(label, |s| {
        if reads_group(s) {
            Ok(list_effective_events(s.conn(), lane_id)?)
        } else {
            Ok(list_events(s.conn(), lane_id)?
                .into_iter()
                .map(own_event)
                .collect())
        }
    })
}

pub fn events_unscheduled_impl(
    sessions: &Sessions,
    label: &str,
) -> Result<Vec<EffectiveEvent>, IpcError> {
    sessions.with(label, |s| {
        if reads_group(s) {
            let mut out: Vec<EffectiveEvent> = list_effective_events(s.conn(), None)?
                .into_iter()
                .filter(|e| e.event.start.is_none())
                .collect();
            out.sort_by(|a, b| {
                (a.event.created_at, &a.event.id).cmp(&(b.event.created_at, &b.event.id))
            });
            Ok(out)
        } else {
            Ok(list_unscheduled(s.conn())?
                .into_iter()
                .map(own_event)
                .collect())
        }
    })
}

pub fn event_get_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
) -> Result<EffectiveEvent, IpcError> {
    sessions.with(label, |s| {
        if reads_group(s) {
            Ok(get_effective_event(s.conn(), id)?)
        } else {
            Ok(own_event(get_event(s.conn(), id)?))
        }
    })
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

/// Overrides exist only in a project attached to a group. Elsewhere the group id is not found.
pub fn event_override_set_impl(
    sessions: &Sessions,
    label: &str,
    group_event_id: &str,
    field: &str,
    value_json: &str,
) -> Result<(), IpcError> {
    sessions.with(label, |s| {
        if !reads_group(s) {
            return Err(DbError::NotFound(format!("group event {group_event_id}")).into());
        }
        Ok(set_event_override(
            s.conn(),
            group_event_id,
            field,
            value_json,
        )?)
    })
}

pub fn event_override_revert_impl(
    sessions: &Sessions,
    label: &str,
    group_event_id: &str,
    field: &str,
) -> Result<(), IpcError> {
    sessions.with(label, |s| {
        if !reads_group(s) {
            return Err(DbError::NotFound(format!("group event {group_event_id}")).into());
        }
        Ok(revert_event_override(s.conn(), group_event_id, field)?)
    })
}

pub fn event_overrides_list_impl(
    sessions: &Sessions,
    label: &str,
    group_event_id: &str,
) -> Result<Vec<String>, IpcError> {
    sessions.with(label, |s| {
        if !reads_group(s) {
            return Ok(Vec::new());
        }
        Ok(list_event_overrides(s.conn(), group_event_id)?)
    })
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

pub fn lanes_list_impl(sessions: &Sessions, label: &str) -> Result<Vec<Lane>, IpcError> {
    sessions.with(label, |s| {
        if reads_group(s) {
            Ok(list_effective_lanes(s.conn())?)
        } else {
            Ok(list_lanes(s.conn())?)
        }
    })
}

pub fn lane_create_impl(sessions: &Sessions, label: &str, name: &str) -> Result<Lane, IpcError> {
    sessions.with(label, |s| Ok(create_lane(s.conn(), name)?))
}

pub fn lane_rename_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    name: &str,
) -> Result<Lane, IpcError> {
    sessions.with(label, |s| Ok(rename_lane(s.conn(), id, name)?))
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
pub fn event_override_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    group_event_id: String,
    field: String,
    value_json: String,
) -> Result<(), IpcError> {
    event_override_set_impl(&state, window.label(), &group_event_id, &field, &value_json)
}

#[tauri::command(async)]
pub fn event_override_revert(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    group_event_id: String,
    field: String,
) -> Result<(), IpcError> {
    event_override_revert_impl(&state, window.label(), &group_event_id, &field)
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
pub fn event_overrides_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    group_event_id: String,
) -> Result<Vec<String>, IpcError> {
    event_overrides_list_impl(&state, window.label(), &group_event_id)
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
) -> Result<Lane, IpcError> {
    lane_create_impl(&state, window.label(), &name)
}

#[tauri::command(async)]
pub fn lane_rename(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    name: String,
) -> Result<Lane, IpcError> {
    lane_rename_impl(&state, window.label(), &id, &name)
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
    use crate::commands::session::{session_create_group_impl, session_create_project_impl};
    use crate::db::entries::create_entry;
    use crate::db::events::{EventDate, EventInput, LaneOrigin, Precision, create_event};
    use crate::db::list_types;
    use crate::db::relations::RelationOrigin;
    use serde_json::json;
    use tempfile::TempDir;

    fn path_str(p: &std::path::Path) -> String {
        p.to_str().unwrap().to_string()
    }

    fn new_entry(sessions: &Sessions, label: &str, name: &str) -> String {
        sessions
            .with(label, |s| {
                let type_id = list_types(s.conn())?[0].id.clone();
                Ok(create_entry(s.conn(), &type_id, Some(name))?.id)
            })
            .unwrap()
    }

    #[test]
    fn group_relation_and_alias_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");

        let rel = relation_create_impl(&sessions, "g", &a, &b, "友人", true).unwrap();
        assert_eq!(
            relations_for_entry_impl(&sessions, "g", &b).unwrap(),
            vec![rel.clone()]
        );
        let rel = relation_update_kind_impl(&sessions, "g", &rel.id, "敵人").unwrap();
        assert_eq!(rel.kind, "敵人");

        let alias = relation_alias_add_impl(&sessions, "g", &rel.id, "老友", "source").unwrap();
        assert_eq!(
            relation_aliases_list_impl(&sessions, "g", &rel.id).unwrap(),
            vec![alias.clone()]
        );
        let alias = relation_alias_rename_impl(&sessions, "g", &alias.id, "舊友").unwrap();
        let opts = alias_options_impl(&sessions, "g", &a).unwrap();
        assert_eq!(opts.len(), 2);
        assert_eq!(opts[1].text, "舊友");
        assert_eq!(opts[1].kind, AliasKind::Relation);

        relation_alias_delete_impl(&sessions, "g", &alias.id).unwrap();
        assert!(
            relation_aliases_list_impl(&sessions, "g", &rel.id)
                .unwrap()
                .is_empty()
        );
        relation_delete_impl(&sessions, "g", &rel.id).unwrap();
        assert!(
            relations_for_entry_impl(&sessions, "g", &a)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn alias_options_lists_entry_aliases_before_relation_aliases() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let rel = relation_create_impl(&sessions, "g", &a, &b, "友人", true).unwrap();
        relation_alias_add_impl(&sessions, "g", &rel.id, "老友", "source").unwrap();

        let opts = alias_options_impl(&sessions, "g", &a).unwrap();
        let kinds: Vec<AliasKind> = opts.iter().map(|o| o.kind).collect();
        assert_eq!(kinds, vec![AliasKind::Entry, AliasKind::Relation]);
        assert_eq!(opts[1].text, "老友");
    }

    #[test]
    fn project_with_group_reads_own_and_group_relations() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人", false).unwrap();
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

        let own = relation_create_impl(
            &sessions,
            "p",
            &a,
            &new_entry(&sessions, "g", "丙"),
            "師徒",
            false,
        )
        .unwrap();
        let rels = relations_for_entry_impl(&sessions, "p", &a).unwrap();
        assert_eq!(rels.len(), 2);
        assert!(rels.contains(&own));
        assert!(rels.contains(&Relation {
            origin: RelationOrigin::Group,
            ..group_rel
        }));
    }

    #[test]
    fn relation_origins_through_sessions() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let c = new_entry(&sessions, "g", "丙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人", false).unwrap();
        assert_eq!(group_rel.origin, RelationOrigin::Own);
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

        let own = relation_create_impl(&sessions, "p", &a, &c, "師徒", false).unwrap();
        assert_eq!(own.origin, RelationOrigin::Own);
        let own = relation_update_kind_impl(&sessions, "p", &own.id, "師父").unwrap();
        assert_eq!(own.origin, RelationOrigin::Own);
        let own = relation_set_bidirectional_impl(&sessions, "p", &own.id, true).unwrap();
        assert_eq!(own.origin, RelationOrigin::Own);

        let rels = relations_for_entry_impl(&sessions, "p", &a).unwrap();
        assert_eq!(rels.len(), 2);
        let origin_of = |id: &str| rels.iter().find(|r| r.id == id).unwrap().origin;
        assert_eq!(origin_of(&group_rel.id), RelationOrigin::Group);
        assert_eq!(origin_of(&own.id), RelationOrigin::Own);

        let group_rels = relations_for_entry_impl(&sessions, "g", &a).unwrap();
        assert_eq!(group_rels.len(), 1);
        assert_eq!(group_rels[0].origin, RelationOrigin::Own);
    }

    #[test]
    fn project_with_group_alias_options_merge_entry_and_relation_aliases() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人", true).unwrap();
        relation_alias_add_impl(&sessions, "g", &group_rel.id, "老友", "source").unwrap();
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
        let own_rel = relation_create_impl(&sessions, "p", &a, &b, "師徒", true).unwrap();
        relation_alias_add_impl(&sessions, "p", &own_rel.id, "恩師", "source").unwrap();

        let texts: Vec<String> = alias_options_impl(&sessions, "p", &a)
            .unwrap()
            .into_iter()
            .map(|o| o.text)
            .collect();
        assert!(texts.contains(&"老友".to_string()));
        assert!(texts.contains(&"恩師".to_string()));
    }

    #[test]
    fn project_with_group_lists_group_relation_aliases() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人", true).unwrap();
        relation_alias_add_impl(&sessions, "g", &group_rel.id, "老友", "source").unwrap();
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

        let texts: Vec<String> = relation_aliases_list_impl(&sessions, "p", &group_rel.id)
            .unwrap()
            .into_iter()
            .map(|a| a.text)
            .collect();
        assert_eq!(texts, vec!["老友"]);
    }

    #[test]
    fn two_way_relation_and_target_alias_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let rel = relation_create_impl(&sessions, "g", &a, &b, "友人", true).unwrap();
        assert!(rel.bidirectional);
        let dup = relation_create_impl(&sessions, "g", &b, &a, "友人", false).unwrap_err();
        assert_eq!(dup.code, "invalid");
        let alias = relation_alias_add_impl(&sessions, "g", &rel.id, "舊友", "target").unwrap();
        assert_eq!(alias.side, "target");
        let opts: Vec<AliasOption> = alias_options_impl(&sessions, "g", &b)
            .unwrap()
            .into_iter()
            .filter(|o| o.kind == AliasKind::Relation)
            .collect();
        assert_eq!(opts.len(), 1);
        assert_eq!(opts[0].text, "舊友");
        let rel = relation_set_bidirectional_impl(&sessions, "g", &rel.id, false).unwrap();
        assert!(!rel.bidirectional);
        let kept: Vec<AliasOption> = alias_options_impl(&sessions, "g", &b)
            .unwrap()
            .into_iter()
            .filter(|o| o.kind == AliasKind::Relation)
            .collect();
        assert_eq!(kept.len(), 1);
        let one_way = relation_alias_add_impl(&sessions, "g", &rel.id, "x", "target").unwrap();
        assert_eq!(one_way.side, "target");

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
        let err = relation_set_bidirectional_impl(&sessions, "p", &rel.id, true).unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn project_with_group_rejects_writes_to_group_relation() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人", false).unwrap();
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

        let err = relation_update_kind_impl(&sessions, "p", &group_rel.id, "敵人").unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = relation_delete_impl(&sessions, "p", &group_rel.id).unwrap_err();
        assert_eq!(err.code, "notFound");
        let err =
            relation_alias_add_impl(&sessions, "p", &group_rel.id, "老友", "source").unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn relation_kinds_union_project_and_attached_group() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        relation_create_impl(&sessions, "g", &a, &b, "友人", false).unwrap();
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
        relation_create_impl(&sessions, "p", &a, &b, "師徒", false).unwrap();

        assert_eq!(
            relation_kinds_list_impl(&sessions, "p").unwrap(),
            vec!["友人", "師徒"]
        );
        assert_eq!(
            relation_kinds_list_impl(&sessions, "g").unwrap(),
            vec!["友人"]
        );
    }

    #[test]
    fn relation_kinds_are_project_only_without_group() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "blank", true, None)
            .unwrap();
        assert!(relation_kinds_list_impl(&sessions, "p").unwrap().is_empty());
        relation_create_impl(&sessions, "p", "a", "b", "師徒", false).unwrap();
        assert_eq!(
            relation_kinds_list_impl(&sessions, "p").unwrap(),
            vec!["師徒"]
        );
    }

    #[test]
    fn relation_ends_show_each_entry_its_side() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "blank", true, None)
            .unwrap();
        let rel = relation_create_impl(&sessions, "p", "a", "b", "師徒", false).unwrap();

        let from_a = relation_ends_for_entry_impl(&sessions, "p", "a").unwrap();
        assert_eq!(from_a[0].own_side, None);
        assert_eq!(from_a[0].other_side.as_deref(), Some("target"));
        let from_b = relation_ends_for_entry_impl(&sessions, "p", "b").unwrap();
        assert_eq!(from_b[0].own_side.as_deref(), Some("target"));
        assert_eq!(from_b[0].relation, rel);

        relation_set_bidirectional_impl(&sessions, "p", &rel.id, true).unwrap();
        let from_a = relation_ends_for_entry_impl(&sessions, "p", "a").unwrap();
        assert_eq!(from_a[0].own_side.as_deref(), Some("source"));
    }

    #[test]
    fn one_way_source_alias_is_refused_through_commands() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "blank", true, None)
            .unwrap();
        let rel = relation_create_impl(&sessions, "p", "a", "b", "師徒", false).unwrap();
        let err = relation_alias_add_impl(&sessions, "p", &rel.id, "老師", "source").unwrap_err();
        assert_eq!(err.code, "invalid");
        let target = relation_alias_add_impl(&sessions, "p", &rel.id, "師父", "target").unwrap();
        assert!(relation_alias_rename_impl(&sessions, "p", &target.id, "恩師").is_ok());
        relation_alias_delete_impl(&sessions, "p", &target.id).unwrap();
    }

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

    fn unscheduled(title: &str) -> EventInput {
        EventInput {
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

    #[test]
    fn group_events_list_by_lane_and_unscheduled() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let lane = lane_create_impl(&sessions, "g", "主線").unwrap();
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
        assert_eq!(all, vec![e2.clone(), e1.clone(), e3.clone()]);
        let in_lane = events_list_impl(&sessions, "g", Some(&lane.id)).unwrap();
        assert_eq!(in_lane.len(), 1);
        assert_eq!(in_lane[0].event.id, e1);
        assert_eq!(in_lane[0].source, EventSource::Own);
        assert!(in_lane[0].overridden_fields.is_empty());

        let unsched = events_unscheduled_impl(&sessions, "g").unwrap();
        assert_eq!(unsched.len(), 1);
        assert_eq!(unsched[0].event.id, e3);
        assert_eq!(
            event_get_impl(&sessions, "g", &e1).unwrap().event.title,
            "開戰"
        );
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
        let own_event = add_event(&sessions, "p", scheduled("自己事件", None, 2000));
        add_event(&sessions, "p", unscheduled("自己未定"));

        let listed = events_list_impl(&sessions, "p", None).unwrap();
        assert_eq!(listed.len(), 4);
        let grp = listed.iter().find(|e| e.event.id == group_event).unwrap();
        assert_eq!(grp.source, EventSource::Group);
        let own = listed.iter().find(|e| e.event.id == own_event).unwrap();
        assert_eq!(own.source, EventSource::Own);

        let unsched = events_unscheduled_impl(&sessions, "p").unwrap();
        assert_eq!(unsched.len(), 2);
        assert_eq!(
            event_get_impl(&sessions, "p", &group_event).unwrap().source,
            EventSource::Group
        );
    }

    #[test]
    fn project_without_group_wraps_own_events() {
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
        let id = add_event(&sessions, "p", scheduled("一", None, 1990));
        let got = event_get_impl(&sessions, "p", &id).unwrap();
        assert_eq!(got.source, EventSource::Own);
        assert!(got.overridden_fields.is_empty());
        assert_eq!(events_list_impl(&sessions, "p", None).unwrap().len(), 1);
    }

    #[test]
    fn project_overrides_set_list_and_revert_group_event() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let group_event = add_event(&sessions, "g", scheduled("群組", None, 1990));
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

        event_override_set_impl(&sessions, "p", &group_event, "title", "\"專案\"").unwrap();
        assert_eq!(
            event_overrides_list_impl(&sessions, "p", &group_event).unwrap(),
            vec!["title"]
        );
        let got = event_get_impl(&sessions, "p", &group_event).unwrap();
        assert_eq!(got.event.title, "專案");
        assert_eq!(got.source, EventSource::Overridden);
        assert_eq!(got.overridden_fields, vec!["title"]);

        event_override_revert_impl(&sessions, "p", &group_event, "title").unwrap();
        assert!(
            event_overrides_list_impl(&sessions, "p", &group_event)
                .unwrap()
                .is_empty()
        );
        let got = event_get_impl(&sessions, "p", &group_event).unwrap();
        assert_eq!(got.event.title, "群組");
        assert_eq!(got.source, EventSource::Group);
    }

    #[test]
    fn project_rejects_event_writes_to_group_event() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let group_event = add_event(&sessions, "g", scheduled("群組", None, 1990));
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

        let err = event_update_impl(&sessions, "p", &group_event, &scheduled("改", None, 1991))
            .unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = event_delete_impl(&sessions, "p", &group_event).unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn overrides_are_not_found_outside_an_attached_project() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let id = add_event(&sessions, "g", scheduled("群組", None, 1990));
        let err = event_override_set_impl(&sessions, "g", &id, "title", "\"改\"").unwrap_err();
        assert_eq!(err.code, "notFound");
        assert!(
            event_overrides_list_impl(&sessions, "g", &id)
                .unwrap()
                .is_empty()
        );
    }

    fn set_of(pairs: &[(&str, Value)]) -> BTreeMap<String, Value> {
        pairs
            .iter()
            .map(|(f, v)| (f.to_string(), v.clone()))
            .collect()
    }

    #[test]
    fn project_applies_group_event_overrides_in_one_call() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let group_event = add_event(&sessions, "g", scheduled("群組", None, 1990));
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

        let set = set_of(&[
            ("start", json!({"year": 1991})),
            ("end", Value::Null),
            ("precision", json!("year")),
            ("title", json!("專案")),
        ]);
        event_overrides_apply_impl(&sessions, "p", &group_event, &set, &[]).unwrap();
        let got = event_get_impl(&sessions, "p", &group_event).unwrap();
        assert_eq!(got.event.title, "專案");
        assert_eq!(got.event.start.map(|d| d.year), Some(1991));
        assert_eq!(
            got.overridden_fields,
            ["end", "precision", "start", "title"]
        );

        let clear = ["start", "end", "precision", "title"].map(String::from);
        event_overrides_apply_impl(&sessions, "p", &group_event, &BTreeMap::new(), &clear).unwrap();
        let got = event_get_impl(&sessions, "p", &group_event).unwrap();
        assert_eq!(got.event.title, "群組");
        assert_eq!(got.source, EventSource::Group);
    }

    #[test]
    fn overrides_apply_refuses_a_bad_change_and_writes_nothing() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let group_event = add_event(&sessions, "g", scheduled("群組", None, 1990));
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

        let set = set_of(&[
            ("title", json!("改")),
            ("start", json!({"year": 2000})),
            ("end", json!({"year": 1980})),
            ("precision", json!("year")),
        ]);
        let err = event_overrides_apply_impl(&sessions, "p", &group_event, &set, &[]).unwrap_err();
        assert_eq!(err.code, "invalid");
        assert!(
            event_overrides_list_impl(&sessions, "p", &group_event)
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            event_get_impl(&sessions, "p", &group_event)
                .unwrap()
                .event
                .title,
            "群組"
        );
    }

    #[test]
    fn overrides_apply_is_not_found_outside_an_attached_project() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let id = add_event(&sessions, "g", scheduled("群組", None, 1990));
        let set = set_of(&[("title", json!("改"))]);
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

    #[test]
    fn group_lanes_crud_and_order() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let x = lane_create_impl(&sessions, "g", "第一卷").unwrap();
        let y = lane_create_impl(&sessions, "g", "第二卷").unwrap();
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

        let renamed = lane_rename_impl(&sessions, "g", &x.id, "卷一").unwrap();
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
        let group_lane = lane_create_impl(&sessions, "g", "群組線").unwrap();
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
        let own_lane = lane_create_impl(&sessions, "p", "自己線").unwrap();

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

        let err = lane_rename_impl(&sessions, "p", &group_lane.id, "改").unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = lane_delete_impl(&sessions, "p", &group_lane.id).unwrap_err();
        assert_eq!(err.code, "notFound");
        assert_eq!(
            lane_rename_impl(&sessions, "p", &own_lane.id, "改")
                .unwrap()
                .name,
            "改"
        );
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
        lane_create_impl(&sessions, "p", "線").unwrap();
        assert_eq!(lanes_list_impl(&sessions, "p").unwrap().len(), 1);
    }

    #[test]
    fn missing_session_is_no_session() {
        let sessions = Sessions::default();
        let err = relations_for_entry_impl(&sessions, "nobody", "x").unwrap_err();
        assert_eq!(err.code, "noSession");
    }

    #[test]
    fn inherit_commands_refuse_group_windows_and_unknown_entries() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let rel = relation_create_impl(&sessions, "g", &a, &b, "友人", false).unwrap();
        let err = entry_relations_inherit_impl(&sessions, "g", &a).unwrap_err();
        assert_eq!(err.code, "invalid");
        assert!(!entry_relations_inherited_impl(&sessions, "g", &a).unwrap());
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
        assert!(!entry_relations_inherited_impl(&sessions, "p", &a).unwrap());
        assert_eq!(
            entry_relations_inherit_impl(&sessions, "p", "nobody")
                .unwrap_err()
                .code,
            "notFound"
        );
        assert!(entry_relations_inherit_impl(&sessions, "p", &a).unwrap());
        assert!(entry_relations_inherit_impl(&sessions, "p", &a).unwrap());
        assert!(entry_relations_inherit_impl(&sessions, "p", &b).unwrap());
        let ends = relation_ends_for_entry_impl(&sessions, "p", &a).unwrap();
        assert!(ends[0].editable);
        assert_eq!(ends[0].own_side, None);
        relation_update_kind_impl(&sessions, "p", &rel.id, "敵人").unwrap();
        relation_alias_add_impl(&sessions, "p", &rel.id, "老友", "target").unwrap();
        assert!(!entry_relations_restore_impl(&sessions, "p", &a).unwrap());
        assert!(!entry_relations_inherited_impl(&sessions, "p", &a).unwrap());
        assert!(entry_relations_inherited_impl(&sessions, "p", &b).unwrap());
        assert!(relation_update_kind_impl(&sessions, "p", &rel.id, "仇人").is_ok());
    }
}
