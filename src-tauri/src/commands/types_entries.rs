//! Entry type, slot, entry and alias commands. Logic lives in the `*_impl` functions.
use rusqlite::{Connection, OptionalExtension};

use crate::db::effective_entries::GROUP_ONLY;
use crate::db::effective_entries::{
    AliasOrigin, EffectiveAlias, EffectiveEntry, EffectiveValue, EntrySource, add_alias_addition,
    add_alias_addition_with_key, effective_aliases, effective_values, get_effective_entry,
    group_available, list_effective_entries, list_overrides, remove_alias_addition,
    revert_override, set_override,
};
use crate::db::effective_types::{
    EffectiveType, get_effective_type, list_effective_slots, list_effective_types,
};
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

fn group_only() -> IpcError {
    invalid(GROUP_ONLY)
}

pub fn types_list_impl(sessions: &Sessions, label: &str) -> Result<Vec<EffectiveType>, IpcError> {
    sessions.with(label, |s| Ok(list_effective_types(s.conn())?))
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
) -> Result<Vec<Slot>, IpcError> {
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

enum AliasLoc {
    Own,
    Group,
    Addition { group_entry_id: String },
}

/// Finds where an alias lives. `main` holds additions only in a project file.
fn alias_location(conn: &Connection, id: &str, is_project: bool) -> Result<AliasLoc, DbError> {
    let own: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM main.entry_aliases WHERE id = ?1",
            [id],
            |r| r.get(0),
        )
        .optional()?;
    if own.is_some() {
        return Ok(AliasLoc::Own);
    }
    if is_project {
        let gid: Option<String> = conn
            .query_row(
                "SELECT group_entry_id FROM main.entry_alias_additions WHERE id = ?1",
                [id],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(group_entry_id) = gid {
            return Ok(AliasLoc::Addition { group_entry_id });
        }
    }
    if group_available(conn)? {
        let grp: Option<i64> = conn
            .query_row("SELECT 1 FROM grp.entry_aliases WHERE id = ?1", [id], |r| {
                r.get(0)
            })
            .optional()?;
        if grp.is_some() {
            return Ok(AliasLoc::Group);
        }
    }
    Err(DbError::NotFound(format!("alias {id}")))
}

/// Renames a project alias addition. It is removed and added again, so its id changes.
fn rename_addition(
    conn: &Connection,
    id: &str,
    group_entry_id: &str,
    text: &str,
) -> Result<(), DbError> {
    let text = text.trim();
    if text.is_empty() {
        return Err(DbError::Invalid("alias text is empty".into()));
    }
    if effective_aliases(conn, group_entry_id)?
        .iter()
        .any(|a| a.id != id && a.text == text)
    {
        return Err(DbError::Invalid(format!("duplicate alias: {text}")));
    }
    let key = effective_aliases(conn, group_entry_id)?
        .into_iter()
        .find(|a| a.id == id)
        .and_then(|a| a.key);
    remove_alias_addition(conn, id)?;
    add_alias_addition_with_key(conn, group_entry_id, text, key.as_deref())?;
    Ok(())
}

pub fn entry_aliases_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<EffectiveAlias>, IpcError> {
    sessions.with(label, |s| Ok(effective_aliases(s.conn(), entry_id)?))
}

/// Group entries get a project alias addition. Own entries get a plain alias.
pub fn entry_alias_add_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
    text: &str,
) -> Result<EffectiveAlias, IpcError> {
    sessions.with(label, |s| {
        let conn = s.conn();
        match get_effective_entry(conn, entry_id)?.source {
            EntrySource::Own => {
                let a = entries::add_alias(conn, entry_id, text)?;
                Ok(EffectiveAlias {
                    id: a.id,
                    text: a.text,
                    is_primary: a.is_primary,
                    origin: AliasOrigin::Own,
                    key: a.key,
                })
            }
            _ => Ok(add_alias_addition(conn, entry_id, text)?),
        }
    })
}

pub fn entry_alias_rename_impl(
    sessions: &Sessions,
    label: &str,
    alias_id: &str,
    text: &str,
) -> Result<(), IpcError> {
    sessions.with(label, |s| {
        let is_project = matches!(s, Session::Project { .. });
        let conn = s.conn();
        match alias_location(conn, alias_id, is_project)? {
            AliasLoc::Own => Ok(entries::rename_alias(conn, alias_id, text)?),
            AliasLoc::Group => Err(group_only()),
            AliasLoc::Addition { group_entry_id } => {
                Ok(rename_addition(conn, alias_id, &group_entry_id, text)?)
            }
        }
    })
}

pub fn entry_alias_set_primary_impl(
    sessions: &Sessions,
    label: &str,
    alias_id: &str,
) -> Result<(), IpcError> {
    sessions.with(label, |s| {
        let is_project = matches!(s, Session::Project { .. });
        let conn = s.conn();
        match alias_location(conn, alias_id, is_project)? {
            AliasLoc::Own => Ok(entries::set_primary_alias(conn, alias_id)?),
            AliasLoc::Group => Err(group_only()),
            AliasLoc::Addition { .. } => Err(invalid("alias additions are never primary")),
        }
    })
}

pub fn entry_alias_remove_impl(
    sessions: &Sessions,
    label: &str,
    alias_id: &str,
) -> Result<(), IpcError> {
    sessions.with(label, |s| {
        let is_project = matches!(s, Session::Project { .. });
        let conn = s.conn();
        match alias_location(conn, alias_id, is_project)? {
            AliasLoc::Own => Ok(entries::delete_alias(conn, alias_id)?),
            AliasLoc::Group => Err(group_only()),
            AliasLoc::Addition { .. } => Ok(remove_alias_addition(conn, alias_id)?),
        }
    })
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
pub fn entry_alias_add(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
    text: String,
) -> Result<EffectiveAlias, IpcError> {
    entry_alias_add_impl(&state, window.label(), &entry_id, &text)
}

#[tauri::command(async)]
pub fn entry_alias_rename(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    alias_id: String,
    text: String,
) -> Result<(), IpcError> {
    entry_alias_rename_impl(&state, window.label(), &alias_id, &text)
}

#[tauri::command(async)]
pub fn entry_alias_set_primary(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    alias_id: String,
) -> Result<(), IpcError> {
    entry_alias_set_primary_impl(&state, window.label(), &alias_id)
}

#[tauri::command(async)]
pub fn entry_alias_remove(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    alias_id: String,
) -> Result<(), IpcError> {
    entry_alias_remove_impl(&state, window.label(), &alias_id)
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
pub fn type_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    name: String,
    color: String,
    shape: String,
) -> Result<EntryType, IpcError> {
    crate::db::types::check_color(&color)?;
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
    crate::db::types::check_color(&color)?;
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
) -> Result<Vec<Slot>, IpcError> {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::effective_entries::ValueSource;
    use crate::db::effective_types::TypeSource;
    use crate::db::{create_group, create_project, meta_get, open_project};
    use std::path::Path;
    use tempfile::TempDir;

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
    fn group_type_crud_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));

        let t = type_create_impl(&sessions, "g", " 道具 ", "c", "s").unwrap();
        assert_eq!(t.name, "道具");
        let listed = types_list_impl(&sessions, "g").unwrap();
        assert_eq!(listed.len(), 6);
        assert!(listed.iter().all(|x| x.source == TypeSource::Own));
        let v = serde_json::to_value(&listed[5]).unwrap();
        assert_eq!(v["source"], "own");
        assert_eq!(v["entryType"]["name"], "道具");

        let u = type_update_impl(&sessions, "g", &t.id, "物件", "red", "square").unwrap();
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
    fn group_slot_crud_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        let type_id = type_create_impl(&sessions, "g", "道具", "c", "s")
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
            vec![s.clone()]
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
            .map(|x| x.name)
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
        let ptid = type_create_impl(&sessions, "p", "我的", "c", "s")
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
    fn group_alias_crud_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        put_group(&sessions, "g", &dir.path().join("g.db"));
        let tid = types_list_impl(&sessions, "g").unwrap()[0]
            .entry_type
            .id
            .clone();
        let e = entry_create_impl(&sessions, "g", &tid, None).unwrap();

        let a = entry_alias_add_impl(&sessions, "g", &e.id, "A").unwrap();
        let b = entry_alias_add_impl(&sessions, "g", &e.id, "B").unwrap();
        assert_eq!((a.is_primary, b.is_primary), (true, false));
        assert_eq!(a.origin, AliasOrigin::Own);
        let v = serde_json::to_value(&b).unwrap();
        assert_eq!(
            (v["isPrimary"].clone(), v["origin"].clone()),
            (false.into(), "own".into())
        );

        entry_alias_set_primary_impl(&sessions, "g", &b.id).unwrap();
        entry_alias_rename_impl(&sessions, "g", &a.id, "AA").unwrap();
        let texts: Vec<(String, bool)> = entry_aliases_impl(&sessions, "g", &e.id)
            .unwrap()
            .into_iter()
            .map(|x| (x.text, x.is_primary))
            .collect();
        assert_eq!(texts, [("B".into(), true), ("AA".into(), false)]);

        entry_alias_remove_impl(&sessions, "g", &a.id).unwrap();
        assert_eq!(entry_aliases_impl(&sessions, "g", &e.id).unwrap().len(), 1);
    }

    #[test]
    fn project_alias_routing_on_group_entry() {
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
        let group_alias = entry_aliases_impl(&sessions, "p", &ge.id).unwrap()[0]
            .id
            .clone();

        let add = entry_alias_add_impl(&sessions, "p", &ge.id, "Protagonist").unwrap();
        assert_eq!((add.origin, add.is_primary), (AliasOrigin::Project, false));
        let origins: Vec<AliasOrigin> = entry_aliases_impl(&sessions, "p", &ge.id)
            .unwrap()
            .into_iter()
            .map(|a| a.origin)
            .collect();
        assert_eq!(origins, [AliasOrigin::Group, AliasOrigin::Project]);

        let err = entry_alias_add_impl(&sessions, "p", &ge.id, "Hero").unwrap_err();
        assert_eq!(err.code, "invalid");

        entry_alias_rename_impl(&sessions, "p", &add.id, "Lead").unwrap();
        let texts: Vec<String> = entry_aliases_impl(&sessions, "p", &ge.id)
            .unwrap()
            .into_iter()
            .map(|a| a.text)
            .collect();
        assert_eq!(texts, ["Hero", "Lead"]);
        let lead = entry_aliases_impl(&sessions, "p", &ge.id).unwrap()[1]
            .id
            .clone();
        entry_alias_remove_impl(&sessions, "p", &lead).unwrap();
        assert_eq!(entry_aliases_impl(&sessions, "p", &ge.id).unwrap().len(), 1);

        let e = entry_alias_rename_impl(&sessions, "p", &group_alias, "Renamed").unwrap_err();
        assert_eq!(
            (e.code.as_str(), e.message.as_str()),
            ("invalid", GROUP_ONLY)
        );
        let e = entry_alias_set_primary_impl(&sessions, "p", &group_alias).unwrap_err();
        assert_eq!(e.message, GROUP_ONLY);
        let e = entry_alias_remove_impl(&sessions, "p", &group_alias).unwrap_err();
        assert_eq!(e.message, GROUP_ONLY);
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
    fn renaming_a_project_addition_keeps_its_key() {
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
        let added = sessions
            .with("p", |s| {
                Ok(crate::db::effective_entries::add_alias_addition_with_key(
                    s.conn(),
                    &ge.id,
                    "Protagonist",
                    Some("side"),
                )?)
            })
            .unwrap();
        entry_alias_rename_impl(&sessions, "p", &added.id, "Lead").unwrap();
        let lead = entry_aliases_impl(&sessions, "p", &ge.id)
            .unwrap()
            .into_iter()
            .find(|a| a.text == "Lead")
            .unwrap();
        assert_eq!(lead.key.as_deref(), Some("side"));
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
            code(type_update_impl(&sessions, "p", &gtid, "x", "c", "s").map(|_| ())),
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
        assert_eq!((listed.len(), &listed[3]), (4, &gslot));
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
        assert_eq!((listed.len(), &listed[3]), (4, &gslot));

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
}
