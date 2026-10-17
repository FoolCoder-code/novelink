//! Transactional batch saves for one entry and for one type's slots.

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::db::effective_entries::{
    AliasOrigin, EffectiveAlias, EffectiveEntry, EffectiveValue, EntrySource, GROUP_ONLY,
    effective_aliases, effective_values, get_effective_entry,
};
use crate::db::entries::{EntryAlias, HANDLE_SYNCED, list_aliases, touch_entry, write_handle};
use crate::db::handle::{KEY_IN_USE, clean_handle, clean_key, normalize_key, normalize_nfc};
use crate::db::project_slots::{is_project_slot, write_group_value};
use crate::db::tx::begin_write;
use crate::db::types::{Slot, SlotKind, list_slots};
use crate::db::{DbError, Result, new_id};

/// Frees alias texts mid-batch, so renames and primary swaps do not hit the unique indexes.
const TEMP_PREFIX: &str = "tmp:";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AliasDraft {
    pub id: Option<String>,
    pub text: String,
    pub is_primary: bool,
    pub key: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ValueChange {
    pub slot_id: String,
    pub value_json: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryChanges {
    pub values: Vec<ValueChange>,
    pub aliases: Option<Vec<AliasDraft>>,
    pub handle: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntrySaved {
    pub entry: EffectiveEntry,
    pub values: Vec<EffectiveValue>,
    pub aliases: Vec<EffectiveAlias>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotDraft {
    pub id: Option<String>,
    pub name: String,
    pub kind: SlotKind,
    pub required: bool,
    pub show_in_list: bool,
    pub options_json: Option<String>,
}

fn check_json(field: &str, json: Option<&str>) -> Result<()> {
    if let Some(json) = json {
        serde_json::from_str::<serde_json::Value>(json)
            .map_err(|e| DbError::Invalid(format!("{field}: {e}")))?;
    }
    Ok(())
}

/// Replaces the slots of a type with `slots`, in order. Deleted slots drop their values and overrides.
pub fn save_slots(conn: &Connection, type_id: &str, slots: &[SlotDraft]) -> Result<Vec<Slot>> {
    let tx = begin_write(conn)?;
    let type_exists: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM main.entry_types WHERE id = ?1)",
        [type_id],
        |r| r.get(0),
    )?;
    if !type_exists {
        return Err(DbError::NotFound(format!("entry type {type_id}")));
    }
    let existing: HashMap<String, String> = {
        let mut stmt = tx.prepare("SELECT id, kind FROM main.slots WHERE type_id = ?1")?;
        let rows = stmt.query_map([type_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<rusqlite::Result<_>>()?
    };

    let mut seen_ids = HashSet::new();
    let mut seen_names = HashSet::new();
    for draft in slots {
        let name = draft.name.trim();
        if name.is_empty() {
            return Err(DbError::Invalid("name is empty".into()));
        }
        if !seen_names.insert(name) {
            return Err(DbError::Invalid(format!("duplicate slot name: {name}")));
        }
        check_json("options_json", draft.options_json.as_deref())?;
        if let Some(id) = &draft.id {
            if !seen_ids.insert(id.as_str()) {
                return Err(DbError::Invalid(format!("duplicate slot id: {id}")));
            }
            let kind = existing
                .get(id)
                .ok_or_else(|| DbError::NotFound(format!("slot {id}")))?;
            if kind != draft.kind.as_str() {
                return Err(DbError::Invalid("a slot's kind cannot change".into()));
            }
        }
    }

    let kept: HashSet<&str> = slots.iter().filter_map(|d| d.id.as_deref()).collect();
    let has_overrides: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'entry_value_overrides')",
        [],
        |r| r.get(0),
    )?;
    for id in existing.keys().filter(|id| !kept.contains(id.as_str())) {
        tx.execute("DELETE FROM main.entry_values WHERE slot_id = ?1", [id])?;
        if has_overrides {
            tx.execute(
                "DELETE FROM main.entry_value_overrides WHERE slot_id = ?1",
                [id],
            )?;
        }
        tx.execute("DELETE FROM main.slots WHERE id = ?1", [id])?;
    }
    for (index, draft) in slots.iter().enumerate() {
        let name = draft.name.trim();
        let sort = index as i64;
        match &draft.id {
            Some(id) => {
                tx.execute(
                    "UPDATE main.slots SET name = ?2, required = ?3, show_in_list = ?4,
                     options_json = ?5, sort = ?6 WHERE id = ?1",
                    params![
                        id,
                        name,
                        draft.required,
                        draft.show_in_list,
                        draft.options_json,
                        sort
                    ],
                )?;
            }
            None => {
                tx.execute(
                    "INSERT INTO main.slots
                     (id, type_id, name, kind, required, show_in_list, options_json, sort)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![
                        new_id(),
                        type_id,
                        name,
                        draft.kind.as_str(),
                        draft.required,
                        draft.show_in_list,
                        draft.options_json,
                        sort
                    ],
                )?;
            }
        }
    }
    tx.commit()?;
    list_slots(conn, type_id)
}

fn trim_drafts(drafts: &[AliasDraft]) -> Result<Vec<AliasDraft>> {
    drafts
        .iter()
        .map(|d| {
            let text = d.text.trim();
            if text.is_empty() {
                return Err(DbError::Invalid("alias text is empty".into()));
            }
            Ok(AliasDraft {
                id: d.id.clone(),
                text: text.to_string(),
                is_primary: d.is_primary,
                key: d.key.as_deref().map(clean_key).transpose()?,
            })
        })
        .collect()
}

/// Keys are unique within the list, ignoring case.
fn check_keys(desired: &[AliasDraft]) -> Result<()> {
    let mut seen = HashSet::new();
    for key in desired.iter().filter_map(|d| d.key.as_deref()) {
        if !seen.insert(normalize_key(key)) {
            return Err(DbError::Invalid(KEY_IN_USE.into()));
        }
    }
    Ok(())
}

/// Rejects duplicate ids and duplicate texts within the list.
fn check_unique(desired: &[AliasDraft]) -> Result<()> {
    let mut ids = HashSet::new();
    let mut texts = HashSet::new();
    for d in desired {
        if let Some(id) = &d.id {
            if !ids.insert(id.as_str()) {
                return Err(DbError::Invalid(format!("duplicate alias id: {id}")));
            }
        }
        if !texts.insert(d.text.as_str()) {
            return Err(DbError::Invalid(format!("duplicate alias: {}", d.text)));
        }
    }
    Ok(())
}

fn check_own_aliases(current: &[EntryAlias], desired: &[AliasDraft]) -> Result<()> {
    check_unique(desired)?;
    check_keys(desired)?;
    for d in desired {
        if let Some(id) = &d.id {
            if !current.iter().any(|a| &a.id == id) {
                return Err(DbError::NotFound(format!("alias {id}")));
            }
        }
    }
    let primaries = desired.iter().filter(|d| d.is_primary).count();
    if !desired.is_empty() && primaries != 1 {
        return Err(DbError::Invalid("exactly one alias must be primary".into()));
    }
    Ok(())
}

/// Writes the own values. Returns whether any row changed.
fn apply_own_values(tx: &Connection, entry_id: &str, values: &[ValueChange]) -> Result<bool> {
    let mut changed = false;
    for change in values {
        match &change.value_json {
            Some(json) => {
                let existing: Option<String> = tx
                    .query_row(
                        "SELECT value_json FROM main.entry_values WHERE entry_id = ?1 AND slot_id = ?2",
                        params![entry_id, change.slot_id],
                        |r| r.get(0),
                    )
                    .optional()?;
                if existing.as_deref() != Some(json.as_str()) {
                    changed = true;
                    tx.execute(
                        "INSERT INTO main.entry_values (entry_id, slot_id, value_json) VALUES (?1, ?2, ?3)
                         ON CONFLICT(entry_id, slot_id) DO UPDATE SET value_json = excluded.value_json",
                        params![entry_id, change.slot_id, json],
                    )?;
                }
            }
            None => {
                let removed = tx.execute(
                    "DELETE FROM main.entry_values WHERE entry_id = ?1 AND slot_id = ?2",
                    params![entry_id, change.slot_id],
                )?;
                changed |= removed > 0;
            }
        }
    }
    Ok(changed)
}

/// Applies the full alias list of an own entry. Returns whether anything changed.
fn apply_own_aliases(
    tx: &Connection,
    entry_id: &str,
    current: &[EntryAlias],
    desired: &[AliasDraft],
) -> Result<bool> {
    let kept: HashSet<&str> = desired.iter().filter_map(|d| d.id.as_deref()).collect();
    let mut changed = false;
    for old in current.iter().filter(|a| !kept.contains(a.id.as_str())) {
        tx.execute("DELETE FROM main.entry_aliases WHERE id = ?1", [&old.id])?;
        changed = true;
    }
    tx.execute(
        "UPDATE main.entry_aliases SET text = ?2 || id, is_primary = 0, key = NULL WHERE entry_id = ?1",
        params![entry_id, TEMP_PREFIX],
    )?;
    for (index, d) in desired.iter().enumerate() {
        let sort = index as i64;
        match &d.id {
            Some(id) => {
                let unchanged = current.iter().find(|a| &a.id == id).is_some_and(|old| {
                    old.text == d.text
                        && old.is_primary == d.is_primary
                        && old.sort == sort
                        && old.key == d.key
                });
                changed |= !unchanged;
                tx.execute(
                    "UPDATE main.entry_aliases SET text = ?2, is_primary = ?3, sort = ?4, key = ?5
                     WHERE id = ?1",
                    params![id, d.text, d.is_primary, sort, d.key],
                )?;
            }
            None => {
                changed = true;
                tx.execute(
                    "INSERT INTO main.entry_aliases (id, entry_id, text, is_primary, sort, key)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![new_id(), entry_id, d.text, d.is_primary, sort, d.key],
                )?;
            }
        }
    }
    Ok(changed)
}

/// Group aliases must stay as they are. Only the project's additions may change.
fn check_group_aliases(current: &[EffectiveAlias], desired: &[AliasDraft]) -> Result<()> {
    check_unique(desired)?;
    check_keys(desired)?;
    for d in desired {
        if let Some(id) = &d.id {
            if !current.iter().any(|a| &a.id == id) {
                return Err(DbError::NotFound(format!("alias {id}")));
            }
        }
    }
    let is_group = |id: &str| {
        current
            .iter()
            .any(|a| a.id == id && a.origin == AliasOrigin::Group)
    };
    for group in current.iter().filter(|a| a.origin == AliasOrigin::Group) {
        let kept = desired
            .iter()
            .find(|d| d.id.as_deref() == Some(group.id.as_str()));
        let same = kept.is_some_and(|d| {
            d.text == group.text && d.is_primary == group.is_primary && d.key == group.key
        });
        if !same {
            return Err(DbError::Invalid(GROUP_ONLY.into()));
        }
    }
    let primary_addition = desired
        .iter()
        .any(|d| d.is_primary && !d.id.as_deref().is_some_and(|id| is_group(id)));
    if primary_addition {
        return Err(DbError::Invalid("project aliases cannot be primary".into()));
    }
    Ok(())
}

/// Group entries: an upsert of each override. A missing override is fine.
/// Project slot values go to the project's own table.
fn apply_overrides(tx: &Connection, group_entry_id: &str, values: &[ValueChange]) -> Result<()> {
    for change in values {
        if is_project_slot(tx, &change.slot_id)? {
            write_group_value(tx, group_entry_id, &change.slot_id, change.value_json.as_deref())?;
            continue;
        }
        match &change.value_json {
            Some(json) => {
                tx.execute(
                    "INSERT INTO main.entry_value_overrides (group_entry_id, slot_id, value_json)
                     VALUES (?1, ?2, ?3)
                     ON CONFLICT(group_entry_id, slot_id) DO UPDATE SET value_json = excluded.value_json",
                    params![group_entry_id, change.slot_id, json],
                )?;
            }
            None => {
                tx.execute(
                    "DELETE FROM main.entry_value_overrides WHERE group_entry_id = ?1 AND slot_id = ?2",
                    params![group_entry_id, change.slot_id],
                )?;
            }
        }
    }
    Ok(())
}

/// Syncs the project's additions of a group entry with the desired list. Group aliases are skipped.
fn apply_additions(
    tx: &Connection,
    group_entry_id: &str,
    current: &[EffectiveAlias],
    desired: &[AliasDraft],
) -> Result<()> {
    let kept: HashSet<&str> = desired.iter().filter_map(|d| d.id.as_deref()).collect();
    let group_ids: HashSet<&str> = current
        .iter()
        .filter(|a| a.origin == AliasOrigin::Group)
        .map(|a| a.id.as_str())
        .collect();
    for old in current
        .iter()
        .filter(|a| a.origin == AliasOrigin::Project && !kept.contains(a.id.as_str()))
    {
        tx.execute(
            "DELETE FROM main.entry_alias_additions WHERE id = ?1",
            [&old.id],
        )?;
    }
    tx.execute(
        "UPDATE main.entry_alias_additions SET text = ?2 || id, key = NULL WHERE group_entry_id = ?1",
        params![group_entry_id, TEMP_PREFIX],
    )?;
    for (index, d) in desired.iter().enumerate() {
        let sort = index as i64;
        match &d.id {
            Some(id) if group_ids.contains(id.as_str()) => {}
            Some(id) => {
                tx.execute(
                    "UPDATE main.entry_alias_additions SET text = ?2, sort = ?3, key = ?4 WHERE id = ?1",
                    params![id, d.text, sort, d.key],
                )?;
            }
            None => {
                tx.execute(
                    "INSERT INTO main.entry_alias_additions (id, group_entry_id, text, sort, key)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![new_id(), group_entry_id, d.text, sort, d.key],
                )?;
            }
        }
    }
    Ok(())
}

/// Own entries: the cleaned handle to write, if given. Group entries may only restate their handle.
fn check_handle(
    conn: &Connection,
    entry_id: &str,
    own: bool,
    handle: Option<&str>,
) -> Result<Option<String>> {
    let Some(raw) = handle else {
        return Ok(None);
    };
    if own {
        let cleaned = clean_handle(raw)?;
        let (synced, current): (bool, String) = conn.query_row(
            "SELECT handle_sync, COALESCE(handle, '') FROM entries WHERE id = ?1",
            [entry_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        if synced && cleaned != current {
            return Err(DbError::Invalid(HANDLE_SYNCED.into()));
        }
        return Ok(Some(cleaned));
    }
    let current: String = conn.query_row(
        "SELECT COALESCE(handle, '') FROM grp.entries WHERE id = ?1",
        [entry_id],
        |r| r.get(0),
    )?;
    if normalize_nfc(raw.trim()) == current {
        Ok(None)
    } else {
        Err(DbError::Invalid(GROUP_ONLY.into()))
    }
}

/// Saves one entry's values and, when given, its full alias list, in one transaction.
/// Group entries write only overrides and project additions.
pub fn save_entry(conn: &Connection, entry_id: &str, changes: &EntryChanges) -> Result<EntrySaved> {
    let tx = begin_write(conn)?;
    let own = get_effective_entry(&tx, entry_id)?.source == EntrySource::Own;
    for change in &changes.values {
        check_json("value_json", change.value_json.as_deref())?;
    }
    let desired = changes.aliases.as_deref().map(trim_drafts).transpose()?;
    let handle = check_handle(&tx, entry_id, own, changes.handle.as_deref())?;
    let own_current = if own {
        list_aliases(&tx, entry_id)?
    } else {
        Vec::new()
    };
    let group_current = if own {
        Vec::new()
    } else {
        effective_aliases(&tx, entry_id)?
    };
    if let Some(desired) = &desired {
        if own {
            check_own_aliases(&own_current, desired)?;
        } else {
            check_group_aliases(&group_current, desired)?;
        }
    }

    if own {
        let mut changed = apply_own_values(&tx, entry_id, &changes.values)?;
        if let Some(desired) = &desired {
            changed |= apply_own_aliases(&tx, entry_id, &own_current, desired)?;
        }
        if let Some(handle) = &handle {
            changed |= write_handle(&tx, entry_id, handle)?;
        }
        if changed {
            touch_entry(&tx, entry_id)?;
        }
    } else {
        apply_overrides(&tx, entry_id, &changes.values)?;
        if let Some(desired) = &desired {
            apply_additions(&tx, entry_id, &group_current, desired)?;
        }
    }
    tx.commit()?;
    Ok(EntrySaved {
        entry: get_effective_entry(conn, entry_id)?,
        values: effective_values(conn, entry_id)?,
        aliases: effective_aliases(conn, entry_id)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::effective_entries::{
        AliasOrigin, ValueSource, effective_aliases, list_overrides,
    };
    use crate::db::entries::{add_alias, create_entry, get_entry, set_handle_sync, set_value};
    use crate::db::types::{create_slot, create_type};
    use crate::db::{
        GroupStatus, create_group, create_project, meta_get, open_group, open_project,
    };
    use rusqlite::types::Value;
    use std::path::{Path, PathBuf};
    use std::sync::Barrier;
    use std::thread;
    use std::thread::sleep;
    use std::time::Duration;

    fn alias_draft(id: Option<&str>, text: &str, primary: bool) -> AliasDraft {
        AliasDraft {
            id: id.map(str::to_string),
            text: text.into(),
            is_primary: primary,
            key: None,
        }
    }

    fn value(slot: &str, json: Option<&str>) -> ValueChange {
        ValueChange {
            slot_id: slot.into(),
            value_json: json.map(str::to_string),
        }
    }

    fn changes(values: Vec<ValueChange>, aliases: Option<Vec<AliasDraft>>) -> EntryChanges {
        EntryChanges {
            values,
            aliases,
            handle: None,
        }
    }

    fn pairs(list: &[EffectiveAlias]) -> Vec<(String, bool)> {
        list.iter()
            .map(|a| (a.text.clone(), a.is_primary))
            .collect()
    }

    /// Own entry `ann` with alias "Ann" (primary) and "Annie", and values s1 = "1", s2 = "2".
    fn own_entry(conn: &Connection) -> String {
        let e = create_entry(conn, "t1", Some("Ann")).unwrap();
        add_alias(conn, &e.id, "Annie").unwrap();
        set_value(conn, &e.id, "s1", "1").unwrap();
        set_value(conn, &e.id, "s2", "2").unwrap();
        e.id
    }

    fn ids_of(conn: &Connection, entry_id: &str) -> (String, String) {
        let list = list_aliases(conn, entry_id).unwrap();
        let find = |t: &str| list.iter().find(|a| a.text == t).unwrap().id.clone();
        (find("Ann"), find("Annie"))
    }

    #[test]
    fn own_save_sets_clears_and_swaps_primary_in_one_batch() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        let (ann, annie) = ids_of(&conn, &id);
        let before = get_entry(&conn, &id).unwrap();
        sleep(Duration::from_millis(5));

        let saved = save_entry(
            &conn,
            &id,
            &changes(
                vec![
                    value("s1", Some("[2]")),
                    value("s2", None),
                    value("s3", Some("true")),
                ],
                Some(vec![
                    alias_draft(Some(&annie), "Annie", true),
                    alias_draft(Some(&ann), "Ann Lee", false),
                    alias_draft(None, "Nick", false),
                ]),
            ),
        )
        .unwrap();

        let values: Vec<(&str, &str)> = saved
            .values
            .iter()
            .map(|v| (v.slot_id.as_str(), v.value_json.as_str()))
            .collect();
        assert_eq!(values, [("s1", "[2]"), ("s3", "true")]);
        assert_eq!(
            pairs(&saved.aliases),
            [
                ("Annie".to_string(), true),
                ("Ann Lee".to_string(), false),
                ("Nick".to_string(), false)
            ]
        );
        let after = get_entry(&conn, &id).unwrap();
        assert!(after.updated_at > before.updated_at);
        assert_eq!(saved.entry.updated_at, after.updated_at);
    }

    #[test]
    fn own_save_moves_updated_at_only_when_something_changed() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        let (ann, annie) = ids_of(&conn, &id);
        let before = get_entry(&conn, &id).unwrap();
        sleep(Duration::from_millis(5));
        let same = changes(
            vec![value("s1", Some("1"))],
            Some(vec![
                alias_draft(Some(&ann), "Ann", true),
                alias_draft(Some(&annie), "Annie", false),
            ]),
        );
        save_entry(&conn, &id, &same).unwrap();
        assert_eq!(get_entry(&conn, &id).unwrap().updated_at, before.updated_at);
        save_entry(&conn, &id, &changes(vec![value("s1", None)], None)).unwrap();
        assert!(get_entry(&conn, &id).unwrap().updated_at > before.updated_at);
    }

    #[test]
    fn own_save_with_empty_alias_list_removes_all_aliases() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        let saved = save_entry(&conn, &id, &changes(vec![], Some(vec![]))).unwrap();
        assert!(saved.aliases.is_empty());
        assert!(list_aliases(&conn, &id).unwrap().is_empty());
    }

    #[test]
    fn own_save_rejects_invalid_input_and_writes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        let (ann, annie) = ids_of(&conn, &id);
        let before_values = effective_values(&conn, &id).unwrap();
        let before_aliases = list_aliases(&conn, &id).unwrap();
        let ok_value = value("s1", Some("\"new\""));
        let cases = [
            changes(vec![value("s1", Some("{oops"))], None),
            changes(
                vec![ok_value.clone()],
                Some(vec![alias_draft(Some(&ann), "  ", true)]),
            ),
            changes(
                vec![ok_value.clone()],
                Some(vec![
                    alias_draft(Some(&ann), "Ann", true),
                    alias_draft(None, " Ann ", false),
                ]),
            ),
            changes(
                vec![ok_value.clone()],
                Some(vec![
                    alias_draft(Some(&ann), "Ann", true),
                    alias_draft(Some(&annie), "Annie", true),
                ]),
            ),
            changes(
                vec![ok_value.clone()],
                Some(vec![
                    alias_draft(Some(&ann), "Ann", false),
                    alias_draft(Some(&annie), "Annie", false),
                ]),
            ),
            changes(
                vec![ok_value.clone()],
                Some(vec![alias_draft(Some("nope"), "X", true)]),
            ),
        ];
        for case in &cases {
            assert!(save_entry(&conn, &id, case).is_err(), "{case:?}");
            assert_eq!(effective_values(&conn, &id).unwrap(), before_values);
            assert_eq!(list_aliases(&conn, &id).unwrap(), before_aliases);
        }
        assert!(matches!(
            save_entry(&conn, "missing", &changes(vec![], None)),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn own_save_failure_rolls_back_the_value_written_before_it() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        let (ann, _) = ids_of(&conn, &id);
        let before_values = effective_values(&conn, &id).unwrap();
        let before_aliases = list_aliases(&conn, &id).unwrap();
        let before = get_entry(&conn, &id).unwrap();
        conn.execute_batch(
            "CREATE TRIGGER boom BEFORE INSERT ON entry_aliases WHEN NEW.text = 'boom'
             BEGIN SELECT RAISE(ABORT, 'boom'); END;",
        )
        .unwrap();

        let r = save_entry(
            &conn,
            &id,
            &changes(
                vec![value("s1", Some("\"new\"")), value("s2", None)],
                Some(vec![
                    alias_draft(Some(&ann), "Renamed", true),
                    alias_draft(None, "boom", false),
                ]),
            ),
        );
        assert!(r.is_err());
        assert_eq!(effective_values(&conn, &id).unwrap(), before_values);
        assert_eq!(list_aliases(&conn, &id).unwrap(), before_aliases);
        assert_eq!(get_entry(&conn, &id).unwrap().updated_at, before.updated_at);
    }

    fn keyed(id: Option<&str>, text: &str, primary: bool, key: Option<&str>) -> AliasDraft {
        AliasDraft {
            id: id.map(str::to_string),
            text: text.into(),
            is_primary: primary,
            key: key.map(str::to_string),
        }
    }

    fn with_handle(handle: &str) -> EntryChanges {
        EntryChanges {
            values: vec![],
            aliases: None,
            handle: Some(handle.into()),
        }
    }

    fn is_invalid<T>(r: Result<T>) -> bool {
        matches!(r, Err(DbError::Invalid(_)))
    }

    /// The drafts that keep a group entry's aliases as they are.
    fn group_drafts(conn: &Connection, entry_id: &str) -> Vec<AliasDraft> {
        effective_aliases(conn, entry_id)
            .unwrap()
            .into_iter()
            .filter(|a| a.origin == AliasOrigin::Group)
            .map(|a| keyed(Some(a.id.as_str()), &a.text, a.is_primary, a.key.as_deref()))
            .collect()
    }

    #[test]
    fn own_alias_keys_are_unique_per_entry_ignoring_case() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        let (ann, annie) = ids_of(&conn, &id);
        let ok = changes(
            vec![],
            Some(vec![
                keyed(Some(&ann), "Ann", true, Some("young")),
                keyed(Some(&annie), "Annie", false, Some("Old")),
            ]),
        );
        save_entry(&conn, &id, &ok).unwrap();
        let keys: Vec<Option<String>> = list_aliases(&conn, &id)
            .unwrap()
            .into_iter()
            .map(|a| a.key)
            .collect();
        assert_eq!(keys, vec![Some("young".into()), Some("Old".into())]);

        let dup = changes(
            vec![],
            Some(vec![
                keyed(Some(&ann), "Ann", true, Some("young")),
                keyed(Some(&annie), "Annie", false, Some("YOUNG")),
            ]),
        );
        assert!(is_invalid(save_entry(&conn, &id, &dup)));

        let other = own_entry(&conn);
        let (oa, oannie) = ids_of(&conn, &other);
        let reuse = changes(
            vec![],
            Some(vec![
                keyed(Some(&oa), "Ann", true, Some("young")),
                keyed(Some(&oannie), "Annie", false, None),
            ]),
        );
        save_entry(&conn, &other, &reuse).unwrap();
    }

    #[test]
    fn own_alias_keys_swap_within_one_save() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        let (ann, annie) = ids_of(&conn, &id);
        let first = changes(
            vec![],
            Some(vec![
                keyed(Some(&ann), "Ann", true, Some("x")),
                keyed(Some(&annie), "Annie", false, Some("y")),
            ]),
        );
        save_entry(&conn, &id, &first).unwrap();
        let swapped = changes(
            vec![],
            Some(vec![
                keyed(Some(&ann), "Ann", true, Some("y")),
                keyed(Some(&annie), "Annie", false, Some("x")),
            ]),
        );
        save_entry(&conn, &id, &swapped).unwrap();
        let keys: Vec<Option<String>> = list_aliases(&conn, &id)
            .unwrap()
            .into_iter()
            .map(|a| a.key)
            .collect();
        assert_eq!(keys, vec![Some("y".into()), Some("x".into())]);
    }

    #[test]
    fn own_alias_keys_reject_bad_input_and_write_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        let (ann, annie) = ids_of(&conn, &id);
        let long = "k".repeat(21);
        for bad in ["a@b", "   ", long.as_str()] {
            let c = changes(
                vec![],
                Some(vec![
                    keyed(Some(&ann), "Ann", true, Some(bad)),
                    keyed(Some(&annie), "Annie", false, None),
                ]),
            );
            assert!(is_invalid(save_entry(&conn, &id, &c)), "accepted {bad:?}");
        }
        assert!(
            list_aliases(&conn, &id)
                .unwrap()
                .iter()
                .all(|a| a.key.is_none())
        );
    }

    #[test]
    fn save_entry_alias_list_leaves_the_name_alone() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = create_entry(&conn, "t1", Some("Ann")).unwrap().id;
        add_alias(&conn, &id, "Annie").unwrap();
        let name = |conn: &Connection| -> String {
            conn.query_row("SELECT name FROM entries WHERE id = ?1", [&id], |r| {
                r.get(0)
            })
            .unwrap()
        };
        let ids: Vec<String> = list_aliases(&conn, &id)
            .unwrap()
            .into_iter()
            .map(|a| a.id)
            .collect();
        let (ann, annie) = (ids[0].as_str(), ids[1].as_str());
        let aliases = |drafts: Vec<AliasDraft>| changes(vec![], Some(drafts));
        save_entry(
            &conn,
            &id,
            &aliases(vec![
                alias_draft(Some(annie), "Annie", true),
                alias_draft(Some(ann), "Ann", false),
            ]),
        )
        .unwrap();
        assert_eq!(name(&conn), "Ann");
        save_entry(
            &conn,
            &id,
            &aliases(vec![
                alias_draft(Some(annie), "Anne", true),
                alias_draft(Some(ann), "Ann", false),
            ]),
        )
        .unwrap();
        assert_eq!(name(&conn), "Ann");
        save_entry(
            &conn,
            &id,
            &aliases(vec![
                alias_draft(None, "Bo", true),
                alias_draft(Some(annie), "Anne", false),
            ]),
        )
        .unwrap();
        assert_eq!(name(&conn), "Ann");
    }

    #[test]
    fn save_changes_handle_under_set_handle_rules() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        create_entry(&conn, "t1", Some("Other")).unwrap();
        assert_eq!(get_entry(&conn, &id).unwrap().handle, "Ann");
        assert!(is_invalid(save_entry(&conn, &id, &with_handle("OTHER"))));
        assert_eq!(get_entry(&conn, &id).unwrap().handle, "Ann");
        save_entry(&conn, &id, &with_handle(" Fresh ")).unwrap();
        assert_eq!(get_entry(&conn, &id).unwrap().handle, "Fresh");
        save_entry(&conn, &id, &with_handle("Fresh")).unwrap();
        assert_eq!(get_entry(&conn, &id).unwrap().handle, "Fresh");
    }

    #[test]
    fn synced_save_rejects_changed_handle_and_writes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        create_entry(&conn, "t1", Some("Other")).unwrap();
        set_handle_sync(&conn, &id, true).unwrap();
        let (ann, _) = ids_of(&conn, &id);
        let before_values = effective_values(&conn, &id).unwrap();
        let before_aliases = list_aliases(&conn, &id).unwrap();
        let before = get_entry(&conn, &id).unwrap();

        let r = save_entry(
            &conn,
            &id,
            &EntryChanges {
                values: vec![value("s1", Some("\"new\""))],
                aliases: Some(vec![keyed(Some(&ann), "Renamed", true, None)]),
                handle: Some("Fresh".into()),
            },
        );
        assert!(matches!(
            r,
            Err(DbError::Invalid(ref m)) if m == HANDLE_SYNCED
        ));
        assert_eq!(effective_values(&conn, &id).unwrap(), before_values);
        assert_eq!(list_aliases(&conn, &id).unwrap(), before_aliases);
        let after = get_entry(&conn, &id).unwrap();
        assert_eq!(after.handle, "Ann");
        assert_eq!(after.updated_at, before.updated_at);
        assert!(is_invalid(save_entry(&conn, &id, &with_handle("ann"))));
    }

    #[test]
    fn synced_save_accepts_the_stored_handle_as_a_no_op() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        set_handle_sync(&conn, &id, true).unwrap();
        let saved = save_entry(
            &conn,
            &id,
            &EntryChanges {
                values: vec![value("s1", Some("\"new\""))],
                aliases: None,
                handle: Some(" Ann ".into()),
            },
        )
        .unwrap();
        assert_eq!(saved.entry.handle, "Ann");
        assert_eq!(get_entry(&conn, &id).unwrap().handle, "Ann");
        assert!(saved.entry.handle_sync);
    }

    #[test]
    fn unsynced_save_changes_handle_and_sync_off_again_allows_it() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        set_handle_sync(&conn, &id, true).unwrap();
        set_handle_sync(&conn, &id, false).unwrap();
        save_entry(&conn, &id, &with_handle("Fresh")).unwrap();
        assert_eq!(get_entry(&conn, &id).unwrap().handle, "Fresh");
    }

    #[test]
    fn failed_handle_change_rolls_back_the_whole_save() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        let (ann, _) = ids_of(&conn, &id);
        let before_values = effective_values(&conn, &id).unwrap();
        let before_aliases = list_aliases(&conn, &id).unwrap();
        let before = get_entry(&conn, &id).unwrap();
        conn.execute_batch(
            "CREATE TRIGGER boom_handle BEFORE UPDATE OF handle ON entries WHEN NEW.handle = 'boom'
             BEGIN SELECT RAISE(ABORT, 'boom'); END;",
        )
        .unwrap();

        let r = save_entry(
            &conn,
            &id,
            &EntryChanges {
                values: vec![value("s1", Some("\"new\"")), value("s2", None)],
                aliases: Some(vec![keyed(Some(&ann), "Renamed", true, Some("k"))]),
                handle: Some("boom".into()),
            },
        );
        assert!(r.is_err());
        assert_eq!(effective_values(&conn, &id).unwrap(), before_values);
        assert_eq!(list_aliases(&conn, &id).unwrap(), before_aliases);
        let after = get_entry(&conn, &id).unwrap();
        assert_eq!(after.handle, before.handle);
        assert_eq!(after.updated_at, before.updated_at);
    }

    #[test]
    fn project_cannot_change_group_handle_or_group_alias_keys() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let g = open_group(&gpath).unwrap();
        let (ga, gb) = ids_of(&g, &ann);
        save_entry(
            &g,
            &ann,
            &changes(
                vec![],
                Some(vec![
                    keyed(Some(&ga), "Ann", true, Some("main")),
                    keyed(Some(&gb), "Annie", false, None),
                ]),
            ),
        )
        .unwrap();
        let p = attached(dir.path(), &gid, &gpath);

        assert!(matches!(
            save_entry(&p, &ann, &with_handle("Other")),
            Err(DbError::Invalid(ref m)) if m == GROUP_ONLY
        ));
        save_entry(&p, &ann, &with_handle("Ann")).unwrap();

        let mut drafts = group_drafts(&p, &ann);
        drafts[0].key = None;
        assert!(matches!(
            save_entry(&p, &ann, &changes(vec![], Some(drafts))),
            Err(DbError::Invalid(ref m)) if m == GROUP_ONLY
        ));

        let mine = create_entry(&p, "t1", Some("Mine")).unwrap().id;
        assert!(is_invalid(save_entry(&p, &mine, &with_handle("Ann"))));
    }

    #[test]
    fn project_addition_keys_are_unique_against_group_keys_and_each_other() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let g = open_group(&gpath).unwrap();
        let (ga, gb) = ids_of(&g, &ann);
        save_entry(
            &g,
            &ann,
            &changes(
                vec![],
                Some(vec![
                    keyed(Some(&ga), "Ann", true, Some("main")),
                    keyed(Some(&gb), "Annie", false, None),
                ]),
            ),
        )
        .unwrap();
        let p = attached(dir.path(), &gid, &gpath);

        let mut clash = group_drafts(&p, &ann);
        clash.push(keyed(None, "Side", false, Some("MAIN")));
        assert!(is_invalid(save_entry(
            &p,
            &ann,
            &changes(vec![], Some(clash))
        )));

        let mut twice = group_drafts(&p, &ann);
        twice.push(keyed(None, "A", false, Some("x")));
        twice.push(keyed(None, "B", false, Some("X")));
        assert!(is_invalid(save_entry(
            &p,
            &ann,
            &changes(vec![], Some(twice))
        )));

        let mut ok = group_drafts(&p, &ann);
        ok.push(keyed(None, "A", false, Some("x")));
        ok.push(keyed(None, "B", false, Some("y")));
        save_entry(&p, &ann, &changes(vec![], Some(ok))).unwrap();

        let eff = effective_aliases(&p, &ann).unwrap();
        let id_of = |t: &str| eff.iter().find(|a| a.text == t).unwrap().id.clone();
        let (a_id, b_id) = (id_of("A"), id_of("B"));
        let mut swapped = group_drafts(&p, &ann);
        swapped.push(keyed(Some(&a_id), "A", false, Some("y")));
        swapped.push(keyed(Some(&b_id), "B", false, Some("x")));
        save_entry(&p, &ann, &changes(vec![], Some(swapped))).unwrap();
        let keys: Vec<Option<String>> = effective_aliases(&p, &ann)
            .unwrap()
            .into_iter()
            .filter(|a| a.origin == AliasOrigin::Project)
            .map(|a| a.key)
            .collect();
        assert_eq!(keys, vec![Some("y".into()), Some("x".into())]);
    }

    fn draft(id: Option<&str>, name: &str, kind: SlotKind) -> SlotDraft {
        SlotDraft {
            id: id.map(str::to_string),
            name: name.into(),
            kind,
            required: false,
            show_in_list: false,
            options_json: None,
        }
    }

    fn names(slots: &[Slot]) -> Vec<String> {
        slots.iter().map(|s| s.name.clone()).collect()
    }

    /// A group with type `T` and slots `a` (TEXT) and `b` (SELECT). Returns `(type_id, a, b)`.
    fn fixture(conn: &Connection) -> (String, String, String) {
        let t = create_type(conn, "T", "entity-character", "s").unwrap();
        let a = create_slot(conn, &t.id, "a", SlotKind::Text, false, false, None).unwrap();
        let b = create_slot(conn, &t.id, "b", SlotKind::Select, false, false, Some("[]")).unwrap();
        (t.id, a.id, b.id)
    }

    fn group(dir: &Path) -> Connection {
        create_group(&dir.join("g.db"), "G").unwrap()
    }

    #[test]
    fn add_rename_reorder_and_update_options() {
        let dir = tempfile::tempdir().unwrap();
        let conn = group(dir.path());
        let (t, a, b) = fixture(&conn);
        let saved = save_slots(
            &conn,
            &t,
            &[
                SlotDraft {
                    id: Some(b.clone()),
                    name: "  B2 ".into(),
                    kind: SlotKind::Select,
                    required: true,
                    show_in_list: true,
                    options_json: Some("[\"x\"]".into()),
                },
                draft(Some(&a), "A", SlotKind::Text),
                draft(None, "C", SlotKind::Number),
            ],
        )
        .unwrap();
        assert_eq!(names(&saved), ["B2", "A", "C"]);
        assert_eq!(saved.iter().map(|s| s.sort).collect::<Vec<_>>(), [0, 1, 2]);
        assert_eq!(saved[0].id, b);
        assert!(saved[0].required && saved[0].show_in_list);
        assert_eq!(saved[0].options_json.as_deref(), Some("[\"x\"]"));
        assert_eq!(saved[2].kind, SlotKind::Number);
    }

    #[test]
    fn delete_drops_values_and_overrides_of_that_slot_only() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let conn = crate::db::open_project(&path).unwrap().0;
        let (t, a, b) = fixture(&conn);
        let e = create_entry(&conn, &t, None).unwrap();
        set_value(&conn, &e.id, &a, "\"gone\"").unwrap();
        set_value(&conn, &e.id, &b, "\"kept\"").unwrap();
        conn.execute(
            "INSERT INTO entry_value_overrides (group_entry_id, slot_id, value_json) VALUES (?1, ?2, '1')",
            [&e.id, &a],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO entry_value_overrides (group_entry_id, slot_id, value_json) VALUES (?1, ?2, '2')",
            [&e.id, &b],
        )
        .unwrap();

        let saved = save_slots(&conn, &t, &[draft(Some(&b), "b", SlotKind::Select)]).unwrap();
        assert_eq!(names(&saved), ["b"]);
        let count =
            |sql: &str, slot: &str| -> i64 { conn.query_row(sql, [slot], |r| r.get(0)).unwrap() };
        assert_eq!(
            count("SELECT count(*) FROM entry_values WHERE slot_id = ?1", &a),
            0
        );
        assert_eq!(
            count("SELECT count(*) FROM entry_values WHERE slot_id = ?1", &b),
            1
        );
        assert_eq!(
            count(
                "SELECT count(*) FROM entry_value_overrides WHERE slot_id = ?1",
                &a
            ),
            0
        );
        assert_eq!(
            count(
                "SELECT count(*) FROM entry_value_overrides WHERE slot_id = ?1",
                &b
            ),
            1
        );
    }

    #[test]
    fn group_file_deletes_slot_without_overrides_table() {
        let dir = tempfile::tempdir().unwrap();
        let conn = group(dir.path());
        let (t, a, _) = fixture(&conn);
        let e = create_entry(&conn, &t, None).unwrap();
        set_value(&conn, &e.id, &a, "1").unwrap();
        let saved = save_slots(&conn, &t, &[draft(None, "only", SlotKind::Text)]).unwrap();
        assert_eq!(names(&saved), ["only"]);
        let n: i64 = conn
            .query_row("SELECT count(*) FROM entry_values", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn group_type_from_project_is_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let (gt, _, _) = fixture(&g);
        let gid = crate::db::meta_get(&g, "id").unwrap().unwrap();
        drop(g);
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, _) = crate::db::open_project(&ppath).unwrap();
        assert!(matches!(
            save_slots(&conn, &gt, &[]),
            Err(DbError::NotFound(_))
        ));
        let slots_in_group: i64 = open_group(&gpath)
            .unwrap()
            .query_row("SELECT count(*) FROM slots", [], |r| r.get(0))
            .unwrap();
        assert_eq!(slots_in_group, 2);
    }

    #[test]
    fn invalid_input_writes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let conn = group(dir.path());
        let (t, a, b) = fixture(&conn);
        let before = list_slots(&conn, &t).unwrap();
        let ok = draft(Some(&a), "a", SlotKind::Text);
        let bad_cases: Vec<Vec<SlotDraft>> = vec![
            vec![SlotDraft {
                options_json: Some("{oops".into()),
                ..ok.clone()
            }],
            vec![draft(Some(&a), "   ", SlotKind::Text)],
            vec![
                draft(Some(&a), "x", SlotKind::Text),
                draft(None, " x ", SlotKind::Text),
            ],
            vec![draft(Some("nope"), "x", SlotKind::Text)],
            vec![draft(Some(&a), "a", SlotKind::Number)],
            vec![
                draft(Some(&b), "a", SlotKind::Select),
                draft(None, "a", SlotKind::Text),
            ],
            vec![
                draft(Some(&a), "a", SlotKind::Text),
                draft(Some(&a), "a2", SlotKind::Text),
            ],
        ];
        for case in &bad_cases {
            assert!(save_slots(&conn, &t, case).is_err(), "{case:?}");
            assert_eq!(list_slots(&conn, &t).unwrap(), before);
        }
        assert!(matches!(
            save_slots(&conn, "missing-type", &[]),
            Err(DbError::NotFound(_))
        ));
        let cased = save_slots(
            &conn,
            &t,
            &[
                draft(Some(&a), "a", SlotKind::Text),
                draft(None, "A", SlotKind::Text),
            ],
        )
        .unwrap();
        assert_eq!(names(&cased), ["a", "A"]);
    }

    #[test]
    fn failed_batch_rolls_back_every_write() {
        let dir = tempfile::tempdir().unwrap();
        let conn = group(dir.path());
        let (t, a, _) = fixture(&conn);
        let before = list_slots(&conn, &t).unwrap();
        conn.execute_batch(
            "CREATE TRIGGER boom BEFORE INSERT ON slots WHEN NEW.name = 'boom'
             BEGIN SELECT RAISE(ABORT, 'boom'); END;",
        )
        .unwrap();
        let r = save_slots(
            &conn,
            &t,
            &[
                draft(Some(&a), "renamed", SlotKind::Text),
                draft(None, "boom", SlotKind::Text),
            ],
        );
        assert!(r.is_err());
        assert_eq!(list_slots(&conn, &t).unwrap(), before);
    }

    /// Group with entry `ann` (aliases "Ann" primary, "Annie") and value s1 = "group".
    /// Returns `(group path, group id, ann id)`.
    fn seeded_group(dir: &Path) -> (PathBuf, String, String) {
        let path = dir.join("group.db");
        let g = create_group(&path, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let ann = create_entry(&g, "t1", Some("Ann")).unwrap().id;
        add_alias(&g, &ann, "Annie").unwrap();
        set_value(&g, &ann, "s1", "\"group\"").unwrap();
        (path, gid, ann)
    }

    fn attached(dir: &Path, gid: &str, gpath: &Path) -> Connection {
        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", Some((gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        conn
    }

    /// Every row of the group's data tables, as text.
    fn group_rows(path: &Path) -> Vec<String> {
        let conn = open_group(path).unwrap();
        let mut out = Vec::new();
        for table in ["entries", "entry_values", "entry_aliases"] {
            let mut stmt = conn.prepare(&format!("SELECT * FROM {table}")).unwrap();
            let cols = stmt.column_count();
            let rows = stmt
                .query_map([], |r| {
                    (0..cols)
                        .map(|i| r.get::<_, Value>(i))
                        .collect::<rusqlite::Result<Vec<_>>>()
                })
                .unwrap();
            for row in rows {
                out.push(format!("{table} {:?}", row.unwrap()));
            }
        }
        out
    }

    #[test]
    fn group_value_set_makes_override_and_clear_reverts() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let before = group_rows(&gpath);
        let conn = attached(dir.path(), &gid, &gpath);

        let saved = save_entry(
            &conn,
            &ann,
            &changes(vec![value("s1", Some("\"mine\""))], None),
        )
        .unwrap();
        let s1 = saved.values.iter().find(|v| v.slot_id == "s1").unwrap();
        assert_eq!(
            (s1.value_json.as_str(), s1.source),
            ("\"mine\"", ValueSource::Override)
        );
        assert_eq!(saved.entry.source, EntrySource::Overridden);

        let saved = save_entry(&conn, &ann, &changes(vec![value("s1", None)], None)).unwrap();
        let s1 = saved.values.iter().find(|v| v.slot_id == "s1").unwrap();
        assert_eq!(
            (s1.value_json.as_str(), s1.source),
            ("\"group\"", ValueSource::Group)
        );
        assert_eq!(saved.entry.source, EntrySource::Group);
        assert_eq!(group_rows(&gpath), before);
    }

    #[test]
    fn group_aliases_add_rename_and_remove_project_additions() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let before = group_rows(&gpath);
        let conn = attached(dir.path(), &gid, &gpath);
        let group_drafts: Vec<AliasDraft> = effective_aliases(&conn, &ann)
            .unwrap()
            .iter()
            .filter(|a| a.origin == AliasOrigin::Group)
            .map(|a| alias_draft(Some(a.id.as_str()), &a.text, a.is_primary))
            .collect();

        let mut with_add = group_drafts.clone();
        with_add.push(alias_draft(None, " Ann Lee ", false));
        let saved = save_entry(&conn, &ann, &changes(vec![], Some(with_add))).unwrap();
        let added = saved
            .aliases
            .iter()
            .find(|a| a.text == "Ann Lee")
            .unwrap()
            .clone();
        assert_eq!(added.origin, AliasOrigin::Project);
        assert!(!added.is_primary);
        assert_eq!(saved.entry.source, EntrySource::Overridden);

        let mut renamed = group_drafts.clone();
        renamed.push(alias_draft(Some(added.id.as_str()), "Lee", false));
        let saved = save_entry(&conn, &ann, &changes(vec![], Some(renamed))).unwrap();
        assert!(
            saved
                .aliases
                .iter()
                .any(|a| a.id == added.id && a.text == "Lee")
        );

        let saved = save_entry(&conn, &ann, &changes(vec![], Some(group_drafts))).unwrap();
        assert_eq!(
            pairs(&saved.aliases),
            [("Ann".to_string(), true), ("Annie".to_string(), false)]
        );
        assert_eq!(saved.entry.source, EntrySource::Group);
        assert_eq!(group_rows(&gpath), before);
    }

    #[test]
    fn group_alias_changes_are_refused_and_write_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let before = group_rows(&gpath);
        let conn = attached(dir.path(), &gid, &gpath);
        let effective = effective_aliases(&conn, &ann).unwrap();
        let id_of = |t: &str| effective.iter().find(|a| a.text == t).unwrap().id.clone();
        let (ann_g, annie_g) = (id_of("Ann"), id_of("Annie"));
        let (ann_id, annie_id) = (ann_g.as_str(), annie_g.as_str());
        let cases: Vec<Vec<AliasDraft>> = vec![
            vec![
                alias_draft(Some(ann_id), "Ann", true),
                alias_draft(Some(annie_id), "Anny", false),
            ],
            vec![alias_draft(Some(ann_id), "Ann", true)],
            vec![
                alias_draft(Some(ann_id), "Ann", false),
                alias_draft(Some(annie_id), "Annie", true),
            ],
            vec![
                alias_draft(Some(ann_id), "Ann", true),
                alias_draft(Some(annie_id), "Annie", false),
                alias_draft(None, "Zed", true),
            ],
            vec![
                alias_draft(Some(ann_id), "Ann", true),
                alias_draft(Some(annie_id), "Annie", false),
                alias_draft(None, "Annie", false),
            ],
            vec![
                alias_draft(Some(ann_id), "Ann", true),
                alias_draft(Some(annie_id), "Annie", false),
                alias_draft(None, " ", false),
            ],
            vec![
                alias_draft(Some(ann_id), "Ann", true),
                alias_draft(Some(annie_id), "Annie", false),
                alias_draft(Some("nope"), "X", false),
            ],
        ];
        for case in cases {
            let r = save_entry(
                &conn,
                &ann,
                &changes(vec![value("s1", Some("\"x\""))], Some(case.clone())),
            );
            assert!(r.is_err(), "{case:?}");
            assert!(list_overrides(&conn, &ann).unwrap().is_empty());
            assert_eq!(effective_aliases(&conn, &ann).unwrap(), effective);
        }
        assert_eq!(group_rows(&gpath), before);
    }

    #[test]
    fn group_batch_failure_rolls_back_override_and_addition() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let before = group_rows(&gpath);
        let conn = attached(dir.path(), &gid, &gpath);
        conn.execute_batch(
            "CREATE TRIGGER boom BEFORE INSERT ON entry_alias_additions WHEN NEW.text = 'boom'
             BEGIN SELECT RAISE(ABORT, 'boom'); END;",
        )
        .unwrap();
        let group_drafts: Vec<AliasDraft> = effective_aliases(&conn, &ann)
            .unwrap()
            .iter()
            .filter(|a| a.origin == AliasOrigin::Group)
            .map(|a| alias_draft(Some(a.id.as_str()), &a.text, a.is_primary))
            .collect();
        let mut drafts = group_drafts;
        drafts.push(alias_draft(None, "boom", false));

        let r = save_entry(
            &conn,
            &ann,
            &changes(vec![value("s1", Some("\"x\""))], Some(drafts)),
        );
        assert!(r.is_err());
        assert!(list_overrides(&conn, &ann).unwrap().is_empty());
        assert_eq!(effective_aliases(&conn, &ann).unwrap().len(), 2);
        assert_eq!(group_rows(&gpath), before);
    }

    #[test]
    fn concurrent_value_saves_leave_one_input_per_slot() {
        for round in 0..10 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("g{round}.db"));
            let id = own_entry(&create_group(&path, "G").unwrap());
            let barrier = Barrier::new(2);
            let run = |tag: &str| {
                let conn = open_group(&path).unwrap();
                let json = format!("\"{tag}\"");
                barrier.wait();
                save_entry(
                    &conn,
                    &id,
                    &changes(
                        vec![value("s1", Some(&json)), value("s2", Some(&json))],
                        None,
                    ),
                )
            };
            let (a, b) = thread::scope(|s| {
                let a = s.spawn(|| run("a"));
                let b = s.spawn(|| run("b"));
                (a.join().unwrap(), b.join().unwrap())
            });
            a.unwrap();
            b.unwrap();
            let conn = open_group(&path).unwrap();
            for v in effective_values(&conn, &id).unwrap() {
                assert!(["\"a\"", "\"b\""].contains(&v.value_json.as_str()));
            }
        }
    }

    #[test]
    fn concurrent_saves_with_different_primaries_leave_one_primary() {
        for round in 0..10 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("g{round}.db"));
            let id = own_entry(&create_group(&path, "G").unwrap());
            let (ann, annie) = ids_of(&open_group(&path).unwrap(), &id);
            let lists = [
                vec![
                    alias_draft(Some(&ann), "Ann", true),
                    alias_draft(Some(&annie), "Annie", false),
                ],
                vec![
                    alias_draft(Some(&ann), "Ann", false),
                    alias_draft(Some(&annie), "Annie", true),
                ],
            ];
            let barrier = Barrier::new(2);
            let run = |i: usize| {
                let conn = open_group(&path).unwrap();
                barrier.wait();
                save_entry(&conn, &id, &changes(vec![], Some(lists[i].clone())))
            };
            let (a, b) = thread::scope(|s| {
                let a = s.spawn(|| run(0));
                let b = s.spawn(|| run(1));
                (a.join().unwrap(), b.join().unwrap())
            });
            a.unwrap();
            b.unwrap();
            let aliases = list_aliases(&open_group(&path).unwrap(), &id).unwrap();
            assert_eq!(aliases.len(), 2);
            assert_eq!(aliases.iter().filter(|a| a.is_primary).count(), 1);
        }
    }

    #[test]
    fn concurrent_slot_saves_keep_one_draft_and_no_orphans() {
        for round in 0..10 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("g{round}.db"));
            let (type_id, entry_id) = {
                let conn = create_group(&path, "G").unwrap();
                let t = create_type(&conn, "Char", "#000000", "circle").unwrap();
                let s1 =
                    create_slot(&conn, &t.id, "Old1", SlotKind::Text, false, false, None).unwrap();
                let s2 =
                    create_slot(&conn, &t.id, "Old2", SlotKind::Text, false, false, None).unwrap();
                let e = create_entry(&conn, &t.id, Some("Ann")).unwrap();
                set_value(&conn, &e.id, &s1.id, "1").unwrap();
                set_value(&conn, &e.id, &s2.id, "2").unwrap();
                (t.id, e.id)
            };
            let drafts = [
                vec![
                    draft(None, "A1", SlotKind::Text),
                    draft(None, "A2", SlotKind::Number),
                ],
                vec![draft(None, "B1", SlotKind::Text)],
            ];
            let barrier = Barrier::new(2);
            let run = |i: usize| {
                let conn = open_group(&path).unwrap();
                barrier.wait();
                save_slots(&conn, &type_id, &drafts[i])
            };
            let (a, b) = thread::scope(|s| {
                let a = s.spawn(|| run(0));
                let b = s.spawn(|| run(1));
                (a.join().unwrap(), b.join().unwrap())
            });
            a.unwrap();
            b.unwrap();
            let conn = open_group(&path).unwrap();
            let names: Vec<String> = list_slots(&conn, &type_id)
                .unwrap()
                .into_iter()
                .map(|s| s.name)
                .collect();
            assert!(names == ["A1", "A2"] || names == ["B1"], "{names:?}");
            let orphans: i64 = conn
                .query_row(
                    "SELECT count(*) FROM entry_values WHERE slot_id NOT IN (SELECT id FROM slots)",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(orphans, 0);
            assert!(get_effective_entry(&conn, &entry_id).is_ok());
        }
    }
}
