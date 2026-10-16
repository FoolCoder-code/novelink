//! Entry type, slot, entry and alias commands. Logic lives in the `*_impl` functions.
#![allow(dead_code)]

use crate::db::effective_types::{EffectiveType, list_effective_slots, list_effective_types};
use crate::db::types::{self, EntryType, Slot, SlotKind};
use crate::db::{DbError, GroupStatus, seed_builtin_types};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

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
            return Err(DbError::Invalid("this project uses its group's types".into()).into());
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

#[tauri::command]
pub fn types_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<EffectiveType>, IpcError> {
    types_list_impl(&state, window.label())
}

#[tauri::command]
pub fn type_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    name: String,
    color: String,
    shape: String,
) -> Result<EntryType, IpcError> {
    type_create_impl(&state, window.label(), &name, &color, &shape)
}

#[tauri::command]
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

#[tauri::command]
pub fn type_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    type_delete_impl(&state, window.label(), &id)
}

#[tauri::command]
pub fn types_reorder(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    ids: Vec<String>,
) -> Result<(), IpcError> {
    types_reorder_impl(&state, window.label(), &ids)
}

#[tauri::command]
pub fn types_seed_builtin(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<(), IpcError> {
    types_seed_builtin_impl(&state, window.label())
}

#[tauri::command]
pub fn slots_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    type_id: String,
) -> Result<Vec<Slot>, IpcError> {
    slots_list_impl(&state, window.label(), &type_id)
}

#[tauri::command]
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

#[tauri::command]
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

#[tauri::command]
pub fn slot_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    slot_delete_impl(&state, window.label(), &id)
}

#[tauri::command]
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
        let type_id = types_list_impl(&sessions, "g").unwrap()[0]
            .entry_type
            .id
            .clone();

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
    fn plain_project_lists_own_types() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let status = put_project(&sessions, "p", &dir.path().join("p.db"), None);
        assert_eq!(status, GroupStatus::None);
        types_seed_builtin_impl(&sessions, "p").unwrap();
        assert_eq!(types_list_impl(&sessions, "p").unwrap().len(), 5);
    }
}
