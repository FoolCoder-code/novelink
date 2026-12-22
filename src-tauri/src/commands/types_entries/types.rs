use crate::db::effective_types::{EffectiveSlot, EffectiveType, list_effective_slots, list_effective_types};
use crate::db::project_slots;
use crate::db::slot_overrides;
use crate::db::type_health::{TypeHealth, orphan_type_entries};
use crate::db::types::{self, EntryType, Slot, SlotKind};
use crate::db::{GroupStatus, seed_builtin_types};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

use super::{PROJECT_SLOTS_ONLY, invalid};

pub fn types_list_impl(sessions: &Sessions, label: &str) -> Result<Vec<EffectiveType>, IpcError> {
    sessions.with(label, |s| Ok(list_effective_types(s.conn())?))
}

pub fn type_health_impl(sessions: &Sessions, label: &str) -> Result<TypeHealth, IpcError> {
    sessions.with(label, |s| Ok(orphan_type_entries(s.conn())?))
}

pub fn type_create_impl(
    sessions: &Sessions,
    label: &str,
    name: &str,
    color: &str,
    shape: &str,
) -> Result<EntryType, IpcError> {
    sessions.with(label, |s| {
        Ok(types::create_type(s.conn(), name, color, shape)?)
    })
}

pub fn type_update_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    name: &str,
    color: &str,
    shape: &str,
) -> Result<EntryType, IpcError> {
    sessions.with(label, |s| {
        Ok(types::update_type(s.conn(), id, name, color, shape)?)
    })
}

pub fn type_delete_impl(sessions: &Sessions, label: &str, id: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(types::delete_type(s.conn(), id)?))
}

pub fn types_reorder_impl(
    sessions: &Sessions,
    label: &str,
    ids: &[String],
) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(types::reorder_types(s.conn(), ids)?))
}

pub fn types_seed_builtin_impl(sessions: &Sessions, label: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| {
        if matches!(
            s,
            Session::Project {
                group_status: GroupStatus::Attached,
                ..
            }
        ) {
            return Err(invalid("this project uses its group's types"));
        }
        Ok(seed_builtin_types(s.conn())?)
    })
}

pub fn slots_list_impl(
    sessions: &Sessions,
    label: &str,
    type_id: &str,
) -> Result<Vec<EffectiveSlot>, IpcError> {
    sessions.with(label, |s| Ok(list_effective_slots(s.conn(), type_id)?))
}

pub fn slot_create_impl(
    sessions: &Sessions,
    label: &str,
    type_id: &str,
    name: &str,
    kind: SlotKind,
    required: bool,
    show_in_list: bool,
    options_json: Option<&str>,
) -> Result<Slot, IpcError> {
    sessions.with(label, |s| {
        Ok(types::create_slot(
            s.conn(),
            type_id,
            name,
            kind,
            required,
            show_in_list,
            options_json,
        )?)
    })
}

pub fn slot_update_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    name: &str,
    required: bool,
    show_in_list: bool,
    options_json: Option<&str>,
) -> Result<Slot, IpcError> {
    sessions.with(label, |s| {
        Ok(types::update_slot(
            s.conn(),
            id,
            name,
            required,
            show_in_list,
            options_json,
        )?)
    })
}

pub fn slot_delete_impl(sessions: &Sessions, label: &str, id: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(types::delete_slot(s.conn(), id)?))
}

pub fn slots_reorder_impl(
    sessions: &Sessions,
    label: &str,
    type_id: &str,
    ids: &[String],
) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(types::reorder_slots(s.conn(), type_id, ids)?))
}

/// Project slots exist only in a project, so a group window refuses them.
fn project_only(s: &Session) -> Result<(), IpcError> {
    if matches!(s, Session::Group { .. }) {
        return Err(invalid(PROJECT_SLOTS_ONLY));
    }
    Ok(())
}

pub fn project_slot_create_impl(
    sessions: &Sessions,
    label: &str,
    group_type_id: &str,
    name: &str,
    kind: SlotKind,
    required: bool,
    show_in_list: bool,
    options_json: Option<&str>,
) -> Result<Slot, IpcError> {
    sessions.with(label, |s| {
        project_only(s)?;
        Ok(project_slots::create_project_slot(
            s.conn(),
            group_type_id,
            name,
            kind,
            required,
            show_in_list,
            options_json,
        )?)
    })
}

pub fn project_slot_update_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    name: &str,
    required: bool,
    show_in_list: bool,
    options_json: Option<&str>,
) -> Result<Slot, IpcError> {
    sessions.with(label, |s| {
        project_only(s)?;
        Ok(project_slots::update_project_slot(
            s.conn(),
            id,
            name,
            required,
            show_in_list,
            options_json,
        )?)
    })
}

pub fn project_slot_delete_impl(sessions: &Sessions, label: &str, id: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| {
        project_only(s)?;
        Ok(project_slots::delete_project_slot(s.conn(), id)?)
    })
}

pub fn project_slots_reorder_impl(
    sessions: &Sessions,
    label: &str,
    group_type_id: &str,
    ids: &[String],
) -> Result<(), IpcError> {
    sessions.with(label, |s| {
        project_only(s)?;
        Ok(project_slots::reorder_project_slots(
            s.conn(),
            group_type_id,
            ids,
        )?)
    })
}

pub fn project_slot_override_set_impl(
    sessions: &Sessions,
    label: &str,
    group_slot_id: &str,
    name: &str,
    required: bool,
    show_in_list: bool,
    options_json: Option<&str>,
) -> Result<EffectiveSlot, IpcError> {
    sessions.with(label, |s| {
        project_only(s)?;
        Ok(slot_overrides::set_slot_override(
            s.conn(),
            group_slot_id,
            name,
            required,
            show_in_list,
            options_json,
        )?)
    })
}

pub fn project_slot_override_clear_impl(
    sessions: &Sessions,
    label: &str,
    group_slot_id: &str,
) -> Result<EffectiveSlot, IpcError> {
    sessions.with(label, |s| {
        project_only(s)?;
        Ok(slot_overrides::clear_slot_override(s.conn(), group_slot_id)?)
    })
}

#[tauri::command(async)]
pub fn types_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<EffectiveType>, IpcError> {
    types_list_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn type_health(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<TypeHealth, IpcError> {
    type_health_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn type_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    name: String,
    color: String,
    shape: String,
) -> Result<EntryType, IpcError> {
    type_create_impl(&state, window.label(), &name, &color, &shape)
}

#[tauri::command(async)]
pub fn type_update(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    name: String,
    color: String,
    shape: String,
) -> Result<EntryType, IpcError> {
    type_update_impl(&state, window.label(), &id, &name, &color, &shape)
}

#[tauri::command(async)]
pub fn type_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    type_delete_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn types_reorder(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    ids: Vec<String>,
) -> Result<(), IpcError> {
    types_reorder_impl(&state, window.label(), &ids)
}

#[tauri::command(async)]
pub fn types_seed_builtin(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<(), IpcError> {
    types_seed_builtin_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn slots_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    type_id: String,
) -> Result<Vec<EffectiveSlot>, IpcError> {
    slots_list_impl(&state, window.label(), &type_id)
}

#[tauri::command(async)]
pub fn slot_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    type_id: String,
    name: String,
    kind: SlotKind,
    required: bool,
    show_in_list: bool,
    options_json: Option<String>,
) -> Result<Slot, IpcError> {
    slot_create_impl(
        &state,
        window.label(),
        &type_id,
        &name,
        kind,
        required,
        show_in_list,
        options_json.as_deref(),
    )
}

#[tauri::command(async)]
pub fn slot_update(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    name: String,
    required: bool,
    show_in_list: bool,
    options_json: Option<String>,
) -> Result<Slot, IpcError> {
    slot_update_impl(
        &state,
        window.label(),
        &id,
        &name,
        required,
        show_in_list,
        options_json.as_deref(),
    )
}

#[tauri::command(async)]
pub fn slot_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    slot_delete_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn slots_reorder(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    type_id: String,
    ids: Vec<String>,
) -> Result<(), IpcError> {
    slots_reorder_impl(&state, window.label(), &type_id, &ids)
}

#[tauri::command(async)]
pub fn project_slot_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    group_type_id: String,
    name: String,
    kind: SlotKind,
    required: bool,
    show_in_list: bool,
    options_json: Option<String>,
) -> Result<Slot, IpcError> {
    project_slot_create_impl(
        &state,
        window.label(),
        &group_type_id,
        &name,
        kind,
        required,
        show_in_list,
        options_json.as_deref(),
    )
}

#[tauri::command(async)]
pub fn project_slot_update(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    name: String,
    required: bool,
    show_in_list: bool,
    options_json: Option<String>,
) -> Result<Slot, IpcError> {
    project_slot_update_impl(
        &state,
        window.label(),
        &id,
        &name,
        required,
        show_in_list,
        options_json.as_deref(),
    )
}

#[tauri::command(async)]
pub fn project_slot_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    project_slot_delete_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn project_slots_reorder(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    group_type_id: String,
    ids: Vec<String>,
) -> Result<(), IpcError> {
    project_slots_reorder_impl(&state, window.label(), &group_type_id, &ids)
}

#[tauri::command(async)]
pub fn project_slot_override_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    group_slot_id: String,
    name: String,
    required: bool,
    show_in_list: bool,
    options_json: Option<String>,
) -> Result<EffectiveSlot, IpcError> {
    project_slot_override_set_impl(
        &state,
        window.label(),
        &group_slot_id,
        &name,
        required,
        show_in_list,
        options_json.as_deref(),
    )
}

#[tauri::command(async)]
pub fn project_slot_override_clear(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    group_slot_id: String,
) -> Result<EffectiveSlot, IpcError> {
    project_slot_override_clear_impl(&state, window.label(), &group_slot_id)
}

#[cfg(test)]
mod tests {
    use crate::commands::types_entries::*;
    use super::*;
    use crate::db::effective_types::TypeSource;
    use tempfile::TempDir;
    use crate::db::effective_types::SlotOrigin;
    use crate::commands::types_entries::test_support::*;

    fn names(types: &[EffectiveType]) -> Vec<String> {
        types.iter().map(|t| t.entry_type.name.clone()).collect()
    }

    #[test]
    fn type_commands_reject_invalid_color_with_invalid_code() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        let t = type_create_impl(&sessions, "g", "道具", "entity-item", "circle").unwrap();

        let created = type_create_impl(&sessions, "g", "道具", "red", "circle").unwrap_err();
        assert_eq!(created.code, "invalid");
        assert_eq!(created.message, "invalid: color red is not a palette token or #rrggbb");
        let updated =
            type_update_impl(&sessions, "g", &t.id, "道具", "#12345", "circle").unwrap_err();
        assert_eq!(updated.code, "invalid");
        assert_eq!(updated.message, "invalid: color #12345 is not a palette token or #rrggbb");
    }

    #[test]
    fn type_health_reports_project_only_in_project_window() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = dir.path().join("g.db");
        let gid = put_group(&sessions, "g", &gpath);
        let ppath = dir.path().join("p.db");
        put_project(&sessions, "p", &ppath, Some((&gid, &gpath)));
        assert_eq!(type_health_impl(&sessions, "p").unwrap(), TypeHealth::default());
        assert_eq!(type_health_impl(&sessions, "g").unwrap(), TypeHealth::default());
        let error = type_health_impl(&Sessions::default(), "p").unwrap_err();
        assert_eq!(error.code, "noSession");
    }

    #[test]
    fn group_type_crud_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));

        let t = type_create_impl(&sessions, "g", " 道具 ", "entity-character", "circle").unwrap();
        assert_eq!(t.name, "道具");
        let listed = types_list_impl(&sessions, "g").unwrap();
        assert_eq!(listed.len(), 6);
        assert!(listed.iter().all(|x| x.source == TypeSource::Own));
        let v = serde_json::to_value(&listed[5]).unwrap();
        assert_eq!(v["source"], "own");
        assert_eq!(v["entryType"]["name"], "道具");

        let u = type_update_impl(&sessions, "g", &t.id, "物件", "entity-location", "diamond").unwrap();
        assert_eq!((u.name.as_str(), u.shape.as_str()), ("物件", "diamond"));

        let mut ids: Vec<String> = types_list_impl(&sessions, "g")
            .unwrap()
            .into_iter()
            .map(|x| x.entry_type.id)
            .collect();
        ids.reverse();
        types_reorder_impl(&sessions, "g", &ids).unwrap();
        assert_eq!(
            types_list_impl(&sessions, "g").unwrap()[0].entry_type.id,
            t.id
        );

        type_delete_impl(&sessions, "g", &t.id).unwrap();
        assert_eq!(types_list_impl(&sessions, "g").unwrap().len(), 5);
    }

    #[test]
    fn type_color_hex_is_stored_lowercase() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));

        let t = type_create_impl(&sessions, "g", "道具", "#FFFFFF", "circle").unwrap();
        assert_eq!(t.color, "#ffffff");
        let u = type_update_impl(&sessions, "g", &t.id, "道具", "#A1b2C3", "circle").unwrap();
        assert_eq!(u.color, "#a1b2c3");
        let listed = types_list_impl(&sessions, "g").unwrap();
        assert_eq!(listed.last().unwrap().entry_type.color, "#a1b2c3");
    }

    #[test]
    fn group_slot_crud_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        let type_id = type_create_impl(&sessions, "g", "道具", "entity-character", "circle")
            .unwrap()
            .id;

        let s = slot_create_impl(
            &sessions,
            "g",
            &type_id,
            "年齡",
            SlotKind::Number,
            true,
            false,
            Some("{\"min\":0}"),
        )
        .unwrap();
        assert_eq!(
            slots_list_impl(&sessions, "g", &type_id).unwrap(),
            vec![EffectiveSlot {
                slot: s.clone(),
                origin: SlotOrigin::Own,
            }]
        );
        let v = serde_json::to_value(&s).unwrap();
        assert_eq!(v["kind"], "NUMBER");
        assert_eq!(v["typeId"], type_id);

        let u = slot_update_impl(&sessions, "g", &s.id, "歲數", false, true, None).unwrap();
        assert_eq!((u.name.as_str(), u.kind), ("歲數", SlotKind::Number));
        assert!(!u.required && u.show_in_list);

        let b = slot_create_impl(
            &sessions,
            "g",
            &type_id,
            "b",
            SlotKind::Text,
            false,
            false,
            None,
        )
        .unwrap();
        slots_reorder_impl(&sessions, "g", &type_id, &[b.id.clone(), s.id.clone()]).unwrap();
        let order: Vec<String> = slots_list_impl(&sessions, "g", &type_id)
            .unwrap()
            .into_iter()
            .map(|x| x.slot.name)
            .collect();
        assert_eq!(order, ["b", "歲數"]);

        slot_delete_impl(&sessions, "g", &s.id).unwrap();
        assert_eq!(slots_list_impl(&sessions, "g", &type_id).unwrap().len(), 1);
    }

    #[test]
    fn seed_builtin_is_idempotent_in_group() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        types_seed_builtin_impl(&sessions, "g").unwrap();
        assert_eq!(names(&types_list_impl(&sessions, "g").unwrap()).len(), 5);
    }

    #[test]
    fn project_cannot_change_group_types_slots_or_entries() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = dir.path().join("g.db");
        let gid = put_group(&sessions, "g", &gpath);
        put_project(
            &sessions,
            "p",
            &dir.path().join("p.db"),
            Some((gid.as_str(), gpath.as_path())),
        );

        let gtid = types_list_impl(&sessions, "g").unwrap()[0]
            .entry_type
            .id
            .clone();
        let gslot = slot_create_impl(
            &sessions,
            "g",
            &gtid,
            "a",
            SlotKind::Text,
            false,
            false,
            None,
        )
        .unwrap();
        let ge = entry_create_impl(&sessions, "g", &gtid, Some("Hero")).unwrap();

        let code = |r: Result<(), IpcError>| r.unwrap_err().code;
        assert_eq!(code(type_delete_impl(&sessions, "p", &gtid)), "notFound");
        assert_eq!(
            code(type_update_impl(&sessions, "p", &gtid, "x", "entity-character", "circle").map(|_| ())),
            "notFound"
        );
        assert_eq!(
            code(types_reorder_impl(
                &sessions,
                "p",
                std::slice::from_ref(&gtid)
            )),
            "notFound"
        );
        assert_eq!(
            code(
                slot_create_impl(
                    &sessions,
                    "p",
                    &gtid,
                    "b",
                    SlotKind::Text,
                    false,
                    false,
                    None
                )
                .map(|_| ())
            ),
            "notFound"
        );
        assert_eq!(
            code(slot_update_impl(&sessions, "p", &gslot.id, "b", false, false, None).map(|_| ())),
            "notFound"
        );
        assert_eq!(
            code(slot_delete_impl(&sessions, "p", &gslot.id)),
            "notFound"
        );
        assert_eq!(
            code(slots_reorder_impl(
                &sessions,
                "p",
                &gtid,
                std::slice::from_ref(&gslot.id)
            )),
            "notFound"
        );
        let delete = entry_delete_impl(&sessions, "p", &ge.id).unwrap_err();
        assert_eq!(
            (delete.code.as_str(), delete.message.as_str()),
            ("invalid", GROUP_ONLY)
        );

        let listed = slots_list_impl(&sessions, "p", &gtid).unwrap();
        assert_eq!(
            (listed.len(), &listed[3].slot, listed[3].origin),
            (4, &gslot, SlotOrigin::Group)
        );
        let seed = types_seed_builtin_impl(&sessions, "p").unwrap_err();
        assert_eq!(
            (seed.code.as_str(), seed.message.as_str()),
            ("invalid", "this project uses its group's types")
        );
    }

    #[test]
    fn plain_project_lists_own_types() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let status = put_project(&sessions, "p", &dir.path().join("p.db"), None);
        assert_eq!(status, GroupStatus::None);
        types_seed_builtin_impl(&sessions, "p").unwrap();
        assert_eq!(types_list_impl(&sessions, "p").unwrap().len(), 5);
    }

    #[test]
    fn project_slot_commands_round_trip_and_refuse_group_windows() {
        let sessions = Sessions::default();
        let dir = TempDir::new().unwrap();
        let gpath = dir.path().join("g.db");
        let gid = put_group(&sessions, "g", &gpath);
        put_project(&sessions, "p", &dir.path().join("p.db"), Some((&gid, &gpath)));
        let type_id = types_list_impl(&sessions, "p").unwrap()[0].entry_type.id.clone();
        let group_slots = slots_list_impl(&sessions, "p", &type_id).unwrap().len();

        let slot = project_slot_create_impl(
            &sessions, "p", &type_id, "身高", SlotKind::Text, false, true, None,
        )
        .unwrap();
        let listed = slots_list_impl(&sessions, "p", &type_id).unwrap();
        assert_eq!(listed.len(), group_slots + 1);
        assert_eq!(listed.last().unwrap().origin, SlotOrigin::Project);
        let updated =
            project_slot_update_impl(&sessions, "p", &slot.id, "身長", true, false, None).unwrap();
        assert_eq!(updated.name, "身長");
        project_slots_reorder_impl(&sessions, "p", &type_id, std::slice::from_ref(&slot.id))
            .unwrap();
        project_slot_delete_impl(&sessions, "p", &slot.id).unwrap();
        assert_eq!(slots_list_impl(&sessions, "p", &type_id).unwrap().len(), group_slots);

        let group_slot = slots_list_impl(&sessions, "p", &type_id).unwrap()[0].slot.clone();
        let refused = project_slot_update_impl(
            &sessions, "p", &group_slot.id, "x", false, false, None,
        )
        .unwrap_err();
        assert_eq!(refused.code, "invalid");
        assert!(refused.message.ends_with(crate::db::project_slots::GROUP_SLOT_READ_ONLY));

        let in_group = project_slot_create_impl(
            &sessions, "g", &type_id, "身高", SlotKind::Text, false, false, None,
        )
        .unwrap_err();
        assert_eq!(in_group.code, "invalid");
        assert_eq!(in_group.message, PROJECT_SLOTS_ONLY);
    }

    #[test]
    fn project_slot_override_commands_keep_kind_and_refuse_group_windows() {
        let sessions = Sessions::default();
        let dir = TempDir::new().unwrap();
        let gpath = dir.path().join("g.db");
        let gid = put_group(&sessions, "g", &gpath);
        put_project(&sessions, "p", &dir.path().join("p.db"), Some((&gid, &gpath)));
        let type_id = types_list_impl(&sessions, "p").unwrap()[0].entry_type.id.clone();
        let group_slot = slots_list_impl(&sessions, "p", &type_id).unwrap()[0].slot.clone();

        let set = project_slot_override_set_impl(
            &sessions, "p", &group_slot.id, "歲數", true, true, None,
        )
        .unwrap();
        assert_eq!(set.origin, SlotOrigin::Overridden);
        assert_eq!((set.id.as_str(), set.kind), (group_slot.id.as_str(), group_slot.kind));
        let listed = slots_list_impl(&sessions, "p", &type_id).unwrap();
        assert_eq!(listed[0].origin, SlotOrigin::Overridden);
        assert_eq!(listed[0].name, "歲數");

        let cleared = project_slot_override_clear_impl(&sessions, "p", &group_slot.id).unwrap();
        assert_eq!(cleared.origin, SlotOrigin::Group);
        assert_eq!(cleared.name, group_slot.name);

        let refused = project_slot_override_set_impl(
            &sessions, "g", &group_slot.id, "歲數", true, true, None,
        )
        .unwrap_err();
        assert_eq!(refused.code, "invalid");
        assert_eq!(refused.message, PROJECT_SLOTS_ONLY);
        assert!(project_slot_override_clear_impl(&sessions, "p", "nope").is_err());
    }
}
