//! Commands for the batch saves. Logic lives in the `*_impl` functions.
use crate::db::Slot;
use crate::db::save::{EntryChanges, EntrySaved, SlotDraft, save_entry, save_slots};
use crate::ipc_error::IpcError;
use crate::session::Sessions;

pub fn entry_save_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
    changes: &EntryChanges,
) -> Result<EntrySaved, IpcError> {
    sessions.with(label, |s| Ok(save_entry(s.conn(), entry_id, changes)?))
}

pub fn slots_save_impl(
    sessions: &Sessions,
    label: &str,
    type_id: &str,
    slots: &[SlotDraft],
) -> Result<Vec<Slot>, IpcError> {
    sessions.with(label, |s| Ok(save_slots(s.conn(), type_id, slots)?))
}

#[tauri::command(async)]
pub fn entry_save(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
    changes: EntryChanges,
) -> Result<EntrySaved, IpcError> {
    entry_save_impl(&state, window.label(), &entry_id, &changes)
}

#[tauri::command(async)]
pub fn slots_save(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    type_id: String,
    slots: Vec<SlotDraft>,
) -> Result<Vec<Slot>, IpcError> {
    slots_save_impl(&state, window.label(), &type_id, &slots)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::create_group;
    use crate::db::effective_entries::EntrySource;
    use crate::db::entries::{create_entry, set_value};
    use crate::db::save::{AliasDraft, ValueChange};
    use crate::db::types::{SlotKind, create_slot, create_type};
    use crate::session::Session;
    use tempfile::TempDir;

    /// Puts a group session under `label` with one type, one slot and one entry with a value.
    /// Returns `(type_id, slot_id, entry_id)`.
    fn put_group(sessions: &Sessions, label: &str, dir: &TempDir) -> (String, String, String) {
        let path = dir.path().join("g.db");
        let conn = create_group(&path, "G").unwrap();
        let t = create_type(&conn, "T", "entity-character", "circle").unwrap();
        let slot = create_slot(&conn, &t.id, "a", SlotKind::Text, false, false, None).unwrap();
        let entry = create_entry(&conn, &t.id, Some("Ann")).unwrap();
        set_value(&conn, &entry.id, &slot.id, "\"v\"").unwrap();
        sessions.insert(label, Session::Group { conn, path });
        (t.id, slot.id, entry.id)
    }

    fn value(slot: &str, json: Option<&str>) -> ValueChange {
        ValueChange {
            slot_id: slot.into(),
            value_json: json.map(str::to_string),
        }
    }

    fn draft(id: Option<&str>, name: &str) -> SlotDraft {
        SlotDraft {
            id: id.map(str::to_string),
            name: name.into(),
            kind: SlotKind::Text,
            required: false,
            show_in_list: false,
            options_json: None,
        }
    }

    #[test]
    fn entry_save_writes_and_maps_errors() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let (_t, slot, entry) = put_group(&sessions, "g", &dir);
        let no_primary = EntryChanges {
            values: vec![],
            aliases: Some(vec![AliasDraft {
                id: None,
                text: "Nick".into(),
                is_primary: false,
                key: None,
            }]),
            handle: None,
        };
        assert_eq!(
            entry_save_impl(&sessions, "g", &entry, &no_primary)
                .unwrap_err()
                .code,
            "invalid"
        );
        let ok = EntryChanges {
            values: vec![value(&slot, Some("\"new\""))],
            aliases: None,
            handle: None,
        };
        let saved = entry_save_impl(&sessions, "g", &entry, &ok).unwrap();
        assert_eq!(saved.values[0].value_json, "\"new\"");
        assert_eq!(saved.entry.source, EntrySource::Own);
        let bad_json = EntryChanges {
            values: vec![value(&slot, Some("{"))],
            aliases: None,
            handle: None,
        };
        assert_eq!(
            entry_save_impl(&sessions, "g", &entry, &bad_json)
                .unwrap_err()
                .code,
            "invalid"
        );
    }

    #[test]
    fn slots_save_writes_and_rejects_bad_input() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let (t, slot, _) = put_group(&sessions, "g", &dir);
        let saved = slots_save_impl(
            &sessions,
            "g",
            &t,
            &[draft(Some(&slot), "renamed"), draft(None, "extra")],
        )
        .unwrap();
        assert_eq!(saved.len(), 2);
        assert_eq!(saved[0].name, "renamed");
        assert_eq!(saved[1].name, "extra");

        let dup = slots_save_impl(
            &sessions,
            "g",
            &t,
            &[draft(None, "same"), draft(None, "same")],
        );
        assert_eq!(dup.unwrap_err().code, "invalid");
        let unknown = slots_save_impl(&sessions, "g", &t, &[draft(Some("nope"), "x")]);
        assert_eq!(unknown.unwrap_err().code, "notFound");
    }

    #[test]
    fn payloads_without_handle_or_key_still_deserialize() {
        let changes: EntryChanges = serde_json::from_str(
            r#"{"values":[],"aliases":[{"id":null,"text":"Ann","isPrimary":true}]}"#,
        )
        .unwrap();
        assert_eq!(changes.handle, None);
        assert_eq!(changes.aliases.unwrap()[0].key, None);
    }

    #[test]
    fn missing_session_is_no_session() {
        let sessions = Sessions::default();
        let changes = EntryChanges {
            values: vec![],
            aliases: None,
            handle: None,
        };
        assert_eq!(
            entry_save_impl(&sessions, "nobody", "e", &changes)
                .unwrap_err()
                .code,
            "noSession"
        );
        assert_eq!(
            slots_save_impl(&sessions, "nobody", "t", &[])
                .unwrap_err()
                .code,
            "noSession"
        );
    }
}
