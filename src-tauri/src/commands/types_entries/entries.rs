use crate::db::effective_entries::{
    EffectiveAlias, EffectiveEntry, EffectiveValue, EntrySource, effective_aliases,
    clear_name_override, effective_values, get_effective_entry, list_effective_entries,
    list_overrides, revert_override, set_name_override, set_override,
};
use crate::db::effective_entries::GROUP_ONLY;
use crate::db::effective_types::get_effective_type;
use crate::db::{DbError, entries};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

use super::{NAME_OVERRIDE_PROJECT_ONLY, group_only, invalid};

fn name_override_project_only(s: &Session) -> Result<(), IpcError> {
    if matches!(s, Session::Group { .. }) {
        return Err(invalid(NAME_OVERRIDE_PROJECT_ONLY));
    }
    Ok(())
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

#[cfg(test)]
mod tests {
    use crate::commands::types_entries::*;
    use super::*;
    use crate::db::effective_entries::{AliasOrigin, ValueSource};
    use crate::db::types::SlotKind;
    use crate::db::{GroupStatus, open_project};
    use tempfile::TempDir;
    use crate::db::effective_types::SlotOrigin;
    use crate::commands::types_entries::test_support::*;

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
        let ptid = type_create_impl(&sessions, "p", "我的", "entity-character", "circle")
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

        let listed: Vec<String> = types_list_impl(&sessions, "p")
            .unwrap()
            .into_iter()
            .map(|t| t.entry_type.name)
            .collect();
        assert_eq!(listed, ["事件"]);
        types_seed_builtin_impl(&sessions, "p").unwrap();
        assert_eq!(types_list_impl(&sessions, "p").unwrap().len(), 5);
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
}
