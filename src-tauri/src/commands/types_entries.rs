//! Entry type, slot, entry and alias commands. Logic lives in the `*_impl` functions.
use crate::db::effective_entries::GROUP_ONLY;
use crate::db::effective_entries::{
    EffectiveAlias, EffectiveEntry, EffectiveValue, EntrySource, effective_aliases,
    clear_name_override, effective_values, get_effective_entry, list_effective_entries,
    list_overrides, revert_override, set_name_override, set_override,
};
use crate::db::effective_types::{
    EffectiveSlot, EffectiveType, get_effective_type, list_effective_slots, list_effective_types,
};
use crate::db::project_slots;
use crate::db::type_health::{TypeHealth, orphan_type_entries};
use crate::db::slot_overrides;
use crate::db::types::{self, EntryType, Slot, SlotKind};
use crate::db::{DbError, GroupStatus, entries, seed_builtin_types};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

fn invalid(message: &str) -> IpcError {
    IpcError {
        code: "invalid".into(),
        message: message.into(),
    }
}

const PROJECT_SLOTS_ONLY: &str = "project slots can only be changed from a project";
const NAME_OVERRIDE_PROJECT_ONLY: &str = "name overrides are set in a project 名稱覆寫只能在專案中設定";

fn group_only() -> IpcError {
    invalid(GROUP_ONLY)
}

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

fn name_override_project_only(s: &Session) -> Result<(), IpcError> {
    if matches!(s, Session::Group { .. }) {
        return Err(invalid(NAME_OVERRIDE_PROJECT_ONLY));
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

pub fn entries_list_impl(
    sessions: &Sessions,
    label: &str,
    type_id: Option<&str>,
) -> Result<Vec<EffectiveEntry>, IpcError> {
    sessions.with(label, |s| Ok(list_effective_entries(s.conn(), type_id)?))
}

pub fn entry_get_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
) -> Result<EffectiveEntry, IpcError> {
    sessions.with(label, |s| Ok(get_effective_entry(s.conn(), id)?))
}

/// The type may be an own or a group type. The entry is always stored in the project.
pub fn entry_create_impl(
    sessions: &Sessions,
    label: &str,
    type_id: &str,
    primary_alias: Option<&str>,
) -> Result<EffectiveEntry, IpcError> {
    sessions.with(label, |s| {
        let conn = s.conn();
        get_effective_type(conn, type_id)?;
        let entry = entries::create_entry(conn, type_id, primary_alias)?;
        Ok(get_effective_entry(conn, &entry.id)?)
    })
}

/// Sets the handle of an own entry. Group entries are read-only from a project.
pub fn entry_handle_set_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
    handle: &str,
) -> Result<EffectiveEntry, IpcError> {
    sessions.with(label, |s| {
        let conn = s.conn();
        if get_effective_entry(conn, entry_id)?.source != EntrySource::Own {
            return Err(group_only());
        }
        entries::set_handle(conn, entry_id, handle)?;
        Ok(get_effective_entry(conn, entry_id)?)
    })
}

/// Sets the entry name. Group entries are read-only from a project (checked in the db layer).
pub fn entry_name_set_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
    name: &str,
) -> Result<entries::NameResult, IpcError> {
    sessions.with(label, |s| {
        Ok(entries::set_entry_name(s.conn(), entry_id, name)?)
    })
}

/// Sets this project's name for a group entry. The handle stays the group's.
pub fn entry_name_override_set_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
    name: &str,
) -> Result<EffectiveEntry, IpcError> {
    sessions.with(label, |s| {
        name_override_project_only(s)?;
        Ok(set_name_override(s.conn(), entry_id, name)?)
    })
}

/// Drops this project's name for a group entry, so the group's name applies again.
pub fn entry_name_override_clear_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<EffectiveEntry, IpcError> {
    sessions.with(label, |s| {
        name_override_project_only(s)?;
        Ok(clear_name_override(s.conn(), entry_id)?)
    })
}

/// Turns the handle-follows-name flag on or off. Group entries are read-only from a project.
pub fn entry_handle_sync_set_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
    sync: bool,
) -> Result<entries::NameResult, IpcError> {
    sessions.with(label, |s| {
        Ok(entries::set_handle_sync(s.conn(), entry_id, sync)?)
    })
}

pub fn entry_delete_impl(sessions: &Sessions, label: &str, id: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| match entries::delete_entry(s.conn(), id) {
        Err(DbError::Invalid(msg)) if msg == GROUP_ONLY => Err(group_only()),
        other => Ok(other?),
    })
}

pub fn entry_values_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<EffectiveValue>, IpcError> {
    sessions.with(label, |s| Ok(effective_values(s.conn(), entry_id)?))
}

/// Group entries write an override. Own entries write their own value.
pub fn entry_value_set_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
    slot_id: &str,
    value_json: &str,
) -> Result<(), IpcError> {
    sessions.with(label, |s| {
        let conn = s.conn();
        match get_effective_entry(conn, entry_id)?.source {
            EntrySource::Own => Ok(entries::set_value(conn, entry_id, slot_id, value_json)?),
            _ => Ok(set_override(conn, entry_id, slot_id, value_json)?),
        }
    })
}

/// Group entries drop their override, so the group value applies again.
pub fn entry_value_clear_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
    slot_id: &str,
) -> Result<(), IpcError> {
    sessions.with(label, |s| {
        let conn = s.conn();
        match get_effective_entry(conn, entry_id)?.source {
            EntrySource::Own => Ok(entries::clear_value(conn, entry_id, slot_id)?),
            _ => Ok(revert_override(conn, entry_id, slot_id)?),
        }
    })
}

/// Slot ids overridden on a group entry. Own entries have none.
pub fn entry_overrides_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<String>, IpcError> {
    sessions.with(label, |s| {
        let conn = s.conn();
        if get_effective_entry(conn, entry_id)?.source == EntrySource::Own {
            return Ok(Vec::new());
        }
        Ok(list_overrides(conn, entry_id)?)
    })
}

pub fn entry_aliases_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<EffectiveAlias>, IpcError> {
    sessions.with(label, |s| Ok(effective_aliases(s.conn(), entry_id)?))
}

#[tauri::command(async)]
pub fn entry_aliases(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<EffectiveAlias>, IpcError> {
    entry_aliases_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn entry_values(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<EffectiveValue>, IpcError> {
    entry_values_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn entry_value_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
    slot_id: String,
    value_json: String,
) -> Result<(), IpcError> {
    entry_value_set_impl(&state, window.label(), &entry_id, &slot_id, &value_json)
}

#[tauri::command(async)]
pub fn entry_value_clear(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
    slot_id: String,
) -> Result<(), IpcError> {
    entry_value_clear_impl(&state, window.label(), &entry_id, &slot_id)
}

#[tauri::command(async)]
pub fn entry_overrides(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<String>, IpcError> {
    entry_overrides_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn entries_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    type_id: Option<String>,
) -> Result<Vec<EffectiveEntry>, IpcError> {
    entries_list_impl(&state, window.label(), type_id.as_deref())
}

#[tauri::command(async)]
pub fn entry_get(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<EffectiveEntry, IpcError> {
    entry_get_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn entry_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    type_id: String,
    primary_alias: Option<String>,
) -> Result<EffectiveEntry, IpcError> {
    entry_create_impl(&state, window.label(), &type_id, primary_alias.as_deref())
}

#[tauri::command(async)]
pub fn entry_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    entry_delete_impl(&state, window.label(), &id)
}
#[tauri::command(async)]
pub fn entry_handle_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
    handle: String,
) -> Result<EffectiveEntry, IpcError> {
    entry_handle_set_impl(&state, window.label(), &entry_id, &handle)
}

#[tauri::command(async)]
pub fn entry_name_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
    name: String,
) -> Result<entries::NameResult, IpcError> {
    entry_name_set_impl(&state, window.label(), &entry_id, &name)
}

#[tauri::command(async)]
pub fn entry_name_override_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
    name: String,
) -> Result<EffectiveEntry, IpcError> {
    entry_name_override_set_impl(&state, window.label(), &entry_id, &name)
}

#[tauri::command(async)]
pub fn entry_name_override_clear(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<EffectiveEntry, IpcError> {
    entry_name_override_clear_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn entry_handle_sync_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
    sync: bool,
) -> Result<entries::NameResult, IpcError> {
    entry_handle_sync_set_impl(&state, window.label(), &entry_id, sync)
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
    use super::*;
    use crate::db::effective_entries::{AliasOrigin, ValueSource};
    use crate::db::effective_types::TypeSource;
    use crate::db::{create_group, create_project, meta_get, open_project};
    use std::path::Path;
    use tempfile::TempDir;

    use crate::db::effective_types::SlotOrigin;

    /// Creates a group with the built-in types, as the session command does.
    fn put_group(sessions: &Sessions, label: &str, path: &Path) -> String {
        let conn = create_group(path, "G").unwrap();
        seed_builtin_types(&conn).unwrap();
        let id = meta_get(&conn, "id").unwrap().unwrap();
        sessions.insert(
            label,
            Session::Group {
                conn,
                path: path.to_path_buf(),
            },
        );
        id
    }

    fn put_project(
        sessions: &Sessions,
        label: &str,
        path: &Path,
        group: Option<(&str, &Path)>,
    ) -> GroupStatus {
        let attach = group.map(|(id, gp)| (id, gp.to_str().unwrap()));
        drop(create_project(path, "P", attach).unwrap());
        let (conn, group_status) = open_project(path).unwrap();
        sessions.insert(
            label,
            Session::Project {
                conn,
                group_status,
                path: path.to_path_buf(),
            },
        );
        group_status
    }

    fn names(types: &[EffectiveType]) -> Vec<String> {
        types.iter().map(|t| t.entry_type.name.clone()).collect()
    }

    #[test]
    fn type_commands_reject_invalid_color_with_invalid_code() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        let t = type_create_impl(&sessions, "g", "道具", "entity-item", "s").unwrap();

        let created = type_create_impl(&sessions, "g", "道具", "red", "s").unwrap_err();
        assert_eq!(created.code, "invalid");
        assert_eq!(created.message, "invalid: color red is not a palette token or #rrggbb");
        let updated =
            type_update_impl(&sessions, "g", &t.id, "道具", "#12345", "s").unwrap_err();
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

        let t = type_create_impl(&sessions, "g", " 道具 ", "entity-character", "s").unwrap();
        assert_eq!(t.name, "道具");
        let listed = types_list_impl(&sessions, "g").unwrap();
        assert_eq!(listed.len(), 6);
        assert!(listed.iter().all(|x| x.source == TypeSource::Own));
        let v = serde_json::to_value(&listed[5]).unwrap();
        assert_eq!(v["source"], "own");
        assert_eq!(v["entryType"]["name"], "道具");

        let u = type_update_impl(&sessions, "g", &t.id, "物件", "entity-location", "square").unwrap();
        assert_eq!((u.name.as_str(), u.shape.as_str()), ("物件", "square"));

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
        let type_id = type_create_impl(&sessions, "g", "道具", "entity-character", "s")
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
    fn group_entry_crud_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        let tid = types_list_impl(&sessions, "g").unwrap()[0]
            .entry_type
            .id
            .clone();
        let other = types_list_impl(&sessions, "g").unwrap()[1]
            .entry_type
            .id
            .clone();

        let e = entry_create_impl(&sessions, "g", &tid, Some(" Ann ")).unwrap();
        assert_eq!(
            (e.type_id.as_str(), e.source),
            (tid.as_str(), EntrySource::Own)
        );
        assert_eq!(entry_get_impl(&sessions, "g", &e.id).unwrap(), e);
        let v = serde_json::to_value(&e).unwrap();
        assert_eq!(v["source"], "own");
        assert!(v["createdAt"].is_i64());

        assert_eq!(
            entries_list_impl(&sessions, "g", None).unwrap(),
            vec![e.clone()]
        );
        assert_eq!(
            entries_list_impl(&sessions, "g", Some(&tid)).unwrap().len(),
            1
        );
        assert!(
            entries_list_impl(&sessions, "g", Some(&other))
                .unwrap()
                .is_empty()
        );

        entry_delete_impl(&sessions, "g", &e.id).unwrap();
        assert!(entries_list_impl(&sessions, "g", None).unwrap().is_empty());
        assert_eq!(
            entry_get_impl(&sessions, "g", &e.id).unwrap_err().code,
            "notFound"
        );
    }

    #[test]
    fn project_lists_own_then_group_entries() {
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
        let ge = entry_create_impl(&sessions, "g", &gtid, Some("Group Hero")).unwrap();
        let ptid = type_create_impl(&sessions, "p", "我的", "entity-character", "s")
            .unwrap()
            .id;
        let pe = entry_create_impl(&sessions, "p", &ptid, Some("Own Hero")).unwrap();

        let listed = entries_list_impl(&sessions, "p", None).unwrap();
        assert_eq!(listed.len(), 2);
        let source_of = |id: &str| listed.iter().find(|e| e.id == id).unwrap().source;
        assert_eq!(source_of(&pe.id), EntrySource::Own);
        assert_eq!(source_of(&ge.id), EntrySource::Group);
        assert_eq!(
            entries_list_impl(&sessions, "p", Some(&gtid))
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            entry_get_impl(&sessions, "p", &ge.id).unwrap().source,
            EntrySource::Group
        );
    }

    #[test]
    fn own_entry_values_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        let tid = types_list_impl(&sessions, "g").unwrap()[0]
            .entry_type
            .id
            .clone();
        let e = entry_create_impl(&sessions, "g", &tid, None).unwrap();
        let slot = slot_create_impl(
            &sessions,
            "g",
            &tid,
            "a",
            SlotKind::Text,
            false,
            false,
            None,
        )
        .unwrap();

        entry_value_set_impl(&sessions, "g", &e.id, &slot.id, "\"x\"").unwrap();
        let values = entry_values_impl(&sessions, "g", &e.id).unwrap();
        assert_eq!(values.len(), 1);
        assert_eq!(
            (values[0].value_json.as_str(), values[0].source),
            ("\"x\"", ValueSource::Own)
        );
        assert_eq!(serde_json::to_value(&values[0]).unwrap()["source"], "own");
        assert!(
            entry_overrides_impl(&sessions, "g", &e.id)
                .unwrap()
                .is_empty()
        );

        entry_value_clear_impl(&sessions, "g", &e.id, &slot.id).unwrap();
        assert!(entry_values_impl(&sessions, "g", &e.id).unwrap().is_empty());
        let err = entry_value_set_impl(&sessions, "g", "missing", &slot.id, "1").unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn project_writes_group_values_as_overrides() {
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

        let tid = types_list_impl(&sessions, "g").unwrap()[0]
            .entry_type
            .id
            .clone();
        let ge = entry_create_impl(&sessions, "g", &tid, Some("Hero")).unwrap();
        let slot = slot_create_impl(
            &sessions,
            "g",
            &tid,
            "a",
            SlotKind::Text,
            false,
            false,
            None,
        )
        .unwrap();
        entry_value_set_impl(&sessions, "g", &ge.id, &slot.id, "\"group\"").unwrap();

        entry_value_set_impl(&sessions, "p", &ge.id, &slot.id, "\"mine\"").unwrap();
        let values = entry_values_impl(&sessions, "p", &ge.id).unwrap();
        assert_eq!(values.len(), 1);
        assert_eq!(values[0].value_json, "\"mine\"");
        assert_eq!(values[0].source, ValueSource::Override);
        assert_eq!(
            entry_overrides_impl(&sessions, "p", &ge.id).unwrap(),
            [slot.id.clone()]
        );
        assert_eq!(
            entry_get_impl(&sessions, "p", &ge.id).unwrap().source,
            EntrySource::Overridden
        );
        assert_eq!(
            entry_values_impl(&sessions, "g", &ge.id).unwrap()[0].value_json,
            "\"group\""
        );

        entry_value_clear_impl(&sessions, "p", &ge.id, &slot.id).unwrap();
        let values = entry_values_impl(&sessions, "p", &ge.id).unwrap();
        assert_eq!(values[0].value_json, "\"group\"");
        assert_eq!(values[0].source, ValueSource::Group);
        assert!(
            entry_overrides_impl(&sessions, "p", &ge.id)
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            entry_get_impl(&sessions, "p", &ge.id).unwrap().source,
            EntrySource::Group
        );
    }

    #[test]
    fn name_override_commands_round_trip_and_refuse_group_windows() {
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
        let tid = types_list_impl(&sessions, "g").unwrap()[0]
            .entry_type
            .id
            .clone();
        let ge = entry_create_impl(&sessions, "g", &tid, Some("Hero")).unwrap();
        let pe = entry_create_impl(&sessions, "p", &tid, Some("Mine")).unwrap();

        let set = entry_name_override_set_impl(&sessions, "p", &ge.id, "  Alias ").unwrap();
        assert_eq!(
            (set.name.as_str(), set.handle.as_str(), set.source),
            ("Alias", ge.handle.as_str(), EntrySource::Overridden)
        );
        assert_eq!(
            entry_name_override_set_impl(&sessions, "g", &ge.id, "X")
                .unwrap_err()
                .code,
            "invalid"
        );
        assert_eq!(
            entry_name_override_clear_impl(&sessions, "g", &ge.id)
                .unwrap_err()
                .code,
            "invalid"
        );
        assert_eq!(
            entry_name_override_set_impl(&sessions, "p", &pe.id, "X")
                .unwrap_err()
                .code,
            "notFound"
        );
        assert_eq!(
            entry_name_override_set_impl(&sessions, "p", &ge.id, "  ")
                .unwrap_err()
                .code,
            "invalid"
        );
        assert_eq!(
            entry_name_override_set_impl(&sessions, "nobody", &ge.id, "X")
                .unwrap_err()
                .code,
            "noSession"
        );
        assert_eq!(
            entry_name_set_impl(&sessions, "p", &ge.id, "Y")
                .unwrap_err()
                .code,
            "invalid"
        );
        let cleared = entry_name_override_clear_impl(&sessions, "p", &ge.id).unwrap();
        assert_eq!(
            (cleared.name.as_str(), cleared.source),
            ("Hero", EntrySource::Group)
        );
    }

    #[test]
    fn entry_name_and_sync_route_by_entry_owner() {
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
        let tid = types_list_impl(&sessions, "g").unwrap()[0]
            .entry_type
            .id
            .clone();
        let ge = entry_create_impl(&sessions, "g", &tid, Some("Hero")).unwrap();
        let pe = entry_create_impl(&sessions, "p", &tid, Some("Mine")).unwrap();
        assert_eq!(
            entry_name_set_impl(&sessions, "p", &ge.id, "X")
                .unwrap_err()
                .code,
            "invalid"
        );
        assert_eq!(
            entry_handle_sync_set_impl(&sessions, "p", &ge.id, true)
                .unwrap_err()
                .code,
            "invalid"
        );
        let r = entry_handle_sync_set_impl(&sessions, "p", &pe.id, true).unwrap();
        assert!(r.entry.handle_sync);
        let r = entry_name_set_impl(&sessions, "p", &pe.id, "Bob").unwrap();
        assert_eq!(
            (r.entry.name.as_str(), r.entry.handle.as_str()),
            ("Bob", "Bob")
        );
        assert_eq!(
            entry_name_set_impl(&sessions, "nobody", &pe.id, "X")
                .unwrap_err()
                .code,
            "noSession"
        );
    }

    #[test]
    fn entry_handle_set_routes_by_entry_owner() {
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
        let tid = types_list_impl(&sessions, "g").unwrap()[0]
            .entry_type
            .id
            .clone();
        let ge = entry_create_impl(&sessions, "g", &tid, Some("Hero")).unwrap();
        let pe = entry_create_impl(&sessions, "p", &tid, Some("Mine")).unwrap();

        let err = entry_handle_set_impl(&sessions, "p", &ge.id, "Other").unwrap_err();
        assert_eq!(err.code, "invalid");
        assert_eq!(err.message, GROUP_ONLY);
        assert_eq!(
            entry_handle_set_impl(&sessions, "p", &pe.id, "Hero")
                .unwrap_err()
                .code,
            "invalid"
        );
        let set = entry_handle_set_impl(&sessions, "p", &pe.id, "Mine2").unwrap();
        assert_eq!(set.handle, "Mine2");
        let renamed = entry_handle_set_impl(&sessions, "g", &ge.id, "Renamed").unwrap();
        assert_eq!(renamed.handle, "Renamed");
        assert_eq!(
            entry_handle_set_impl(&sessions, "nobody", &ge.id, "X")
                .unwrap_err()
                .code,
            "noSession"
        );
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
            code(type_update_impl(&sessions, "p", &gtid, "x", "entity-character", "s").map(|_| ())),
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
    fn unavailable_group_gives_own_data_only() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = dir.path().join("g.db");
        let ppath = dir.path().join("p.db");
        let gid = put_group(&sessions, "g", &gpath);
        put_project(
            &sessions,
            "p",
            &ppath,
            Some((gid.as_str(), gpath.as_path())),
        );
        sessions.remove("g");
        sessions.remove("p");
        std::fs::remove_file(&gpath).unwrap();

        let (conn, group_status) = open_project(&ppath).unwrap();
        assert_eq!(group_status, GroupStatus::Unavailable);
        sessions.insert(
            "p",
            Session::Project {
                conn,
                group_status,
                path: ppath.clone(),
            },
        );

        assert!(types_list_impl(&sessions, "p").unwrap().is_empty());
        types_seed_builtin_impl(&sessions, "p").unwrap();
        let tid = types_list_impl(&sessions, "p").unwrap()[0]
            .entry_type
            .id
            .clone();
        let e = entry_create_impl(&sessions, "p", &tid, Some("Own")).unwrap();
        let listed = entries_list_impl(&sessions, "p", None).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].source, EntrySource::Own);
        assert_eq!(
            entry_aliases_impl(&sessions, "p", &e.id).unwrap()[0].origin,
            AliasOrigin::Own
        );
        assert_eq!(entry_get_impl(&sessions, "p", &e.id).unwrap(), e);
    }

    #[test]
    fn missing_session_is_no_session() {
        let sessions = Sessions::default();
        assert_eq!(
            entries_list_impl(&sessions, "nobody", None)
                .unwrap_err()
                .code,
            "noSession"
        );
        assert_eq!(
            types_list_impl(&sessions, "nobody").unwrap_err().code,
            "noSession"
        );
    }

    #[test]
    fn project_creates_entries_of_group_types() {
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
        let group_entries_before = entries_list_impl(&sessions, "g", None).unwrap();

        let e = entry_create_impl(&sessions, "p", &gtid, Some("Mine")).unwrap();
        assert_eq!(e.source, EntrySource::Own);
        assert_eq!(e.type_id, gtid);
        assert_eq!(
            entries_list_impl(&sessions, "g", None).unwrap(),
            group_entries_before
        );

        entry_value_set_impl(&sessions, "p", &e.id, &gslot.id, "\"v\"").unwrap();
        let values = entry_values_impl(&sessions, "p", &e.id).unwrap();
        assert_eq!(values.len(), 1);
        assert_eq!(values[0].slot_id, gslot.id);
        assert_eq!(values[0].source, ValueSource::Own);
        assert!(
            entry_overrides_impl(&sessions, "p", &e.id)
                .unwrap()
                .is_empty()
        );
        let listed = slots_list_impl(&sessions, "p", &gtid).unwrap();
        assert_eq!(
            (listed.len(), &listed[3].slot, listed[3].origin),
            (4, &gslot, SlotOrigin::Group)
        );

        let err = entry_create_impl(&sessions, "p", "no-such-type", None).unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn project_without_group_rejects_group_type_id() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        put_project(&sessions, "p", &dir.path().join("p.db"), None);
        types_seed_builtin_impl(&sessions, "p").unwrap();
        let err = entry_create_impl(&sessions, "p", "group-type-id", None).unwrap_err();
        assert_eq!(err.code, "notFound");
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
