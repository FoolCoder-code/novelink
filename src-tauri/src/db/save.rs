//! Transactional batch saves for one entry and for one type's slots.

use std::collections::{HashMap, HashSet};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::db::event_entries::{ensure_event_calendar, event_when, get_effective_event, when_slot_of, INHERITED_TIME};
use crate::db::event_links::{propagate_when, Propagation};
use crate::db::effective_entries::{
    effective_aliases, effective_values, get_effective_entry, group_available, AliasOrigin,
    EffectiveAlias, EffectiveEntry, EffectiveValue, EntrySource, GROUP_ONLY,
};
use crate::db::entries::{list_aliases, touch_entry, write_handle, EntryAlias, HANDLE_SYNCED};
use crate::db::handle::{clean_handle, clean_key, normalize_key, normalize_nfc, KEY_IN_USE};
use crate::db::date_range::normalize_date_range_json;
use crate::db::project_slots::{is_project_slot, write_group_value};
use crate::db::tx::begin_write;
use crate::db::types::{ensure_time_slot_unchanged, list_slots, time_slot_id, Slot, SlotKind, TIME_SLOT_FIXED};
use crate::db::{new_id, DbError, Result};

/// Frees alias texts mid-batch, so renames and primary swaps do not hit the unique indexes.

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
    pub moved: Vec<String>,
    pub blocked: Vec<String>,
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

    let system: HashSet<String> = {
        let mut stmt = tx.prepare("SELECT id FROM main.slots WHERE type_id = ?1 AND system = 1")?;
        let rows = stmt.query_map([type_id], |r| r.get(0))?;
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
        if draft.id.is_none() && draft.kind == SlotKind::DateRange {
            return Err(DbError::Invalid(
                "DATE_RANGE slots are system slots only 日期範圍只能是系統欄位".into(),
            ));
        }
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

    if let Some(time) = time_slot_id(&tx, type_id)? {
        if slots.first().and_then(|d| d.id.as_deref()) != Some(time.as_str()) {
            return Err(DbError::Invalid(TIME_SLOT_FIXED.into()));
        }
    }
    for draft in slots {
        if let Some(id) = &draft.id {
            ensure_time_slot_unchanged(
                &tx,
                id,
                draft.name.trim(),
                draft.required,
                draft.show_in_list,
                draft.options_json.as_deref(),
            )?;
        }
    }
    let kept: HashSet<&str> = slots.iter().filter_map(|d| d.id.as_deref()).collect();
    if existing
        .keys()
        .any(|id| system.contains(id) && !kept.contains(id.as_str()))
    {
        return Err(DbError::Invalid(
            "系統欄位不可刪除 System slots cannot be deleted".into(),
        ));
    }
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

fn check_own_aliases(current: &[EntryAlias], desired: &[AliasDraft]) -> Result<()> {
    check_keys(desired)?;
    let [alias] = desired else {
        return Err(DbError::Invalid("exactly one alias must be saved".into()));
    };
    let Some(id) = &alias.id else {
        return Err(DbError::Invalid("alias id is required".into()));
    };
    if !current.iter().any(|a| &a.id == id) {
        return Err(DbError::NotFound(format!("alias {id}")));
    }
    if !alias.is_primary || !current.iter().any(|a| a.is_primary && &a.id == id) {
        return Err(DbError::Invalid(
            "only the primary alias can be saved".into(),
        ));
    }
    for other in current.iter().filter(|a| &a.id != id) {
        if other.text == alias.text {
            return Err(DbError::Invalid(format!("duplicate alias: {}", alias.text)));
        }
        if let (Some(key), Some(taken)) = (&alias.key, &other.key) {
            if normalize_key(key) == normalize_key(taken) {
                return Err(DbError::Invalid(KEY_IN_USE.into()));
            }
        }
    }
    Ok(())
}

/// A DATE_RANGE value follows the event date rules and is returned with its empty parts filled.
/// An attached project's events use the group's event type, so their slots are found in the group as well as in the project.
fn normalize_date_range_values(conn: &Connection, values: &[ValueChange]) -> Result<Vec<ValueChange>> {
    let mut values = values.to_vec();
    for change in &mut values {
        let Some(json) = &change.value_json else {
            continue;
        };
        if slot_row(conn, &change.slot_id)?.is_some_and(|(kind, _)| kind == SlotKind::DateRange.as_str()) {
            change.value_json = Some(normalize_date_range_json(conn, json)?);
        }
    }
    Ok(values)
}

/// A RELATION value is one id (or null) when single, and an id list when multiple.
/// Ids already stored in the slot pass, so a deleted target does not block other edits.
/// A new id must name an entry, of the slot's target type when one is set. A null target allows all.
fn check_relation_values(conn: &Connection, entry_id: &str, values: &[ValueChange]) -> Result<()> {
    let stored = effective_values(conn, entry_id)?;
    for change in values {
        let Some(json) = &change.value_json else {
            continue;
        };
        let Some((kind, options)) = slot_row(conn, &change.slot_id)? else {
            continue;
        };
        if kind != SlotKind::Relation.as_str() {
            continue;
        }
        let (multiple, target_type) = relation_options(options.as_deref());
        let value: serde_json::Value = serde_json::from_str(json)
            .map_err(|e| DbError::Invalid(format!("value_json: {e}")))?;
        let ids = relation_ids(&value, multiple)
            .ok_or_else(|| DbError::Invalid(format!("{}: not a relation value", change.slot_id)))?;
        let known = stored
            .iter()
            .find(|v| v.slot_id == change.slot_id)
            .and_then(|v| serde_json::from_str::<serde_json::Value>(&v.value_json).ok())
            .and_then(|v| relation_ids(&v, multiple))
            .unwrap_or_default();
        for id in ids.iter().filter(|id| !known.contains(*id)) {
            let target = match get_effective_entry(conn, id) {
                Ok(target) => target,
                Err(DbError::NotFound(_)) => return Err(DbError::Invalid(format!("relation: entry {id} not found"))),
                Err(e) => return Err(e),
            };
            if target_type.as_ref().is_some_and(|t| *t != target.type_id) {
                return Err(DbError::Invalid(format!("relation: entry {id} is not of the target type")));
            }
        }
    }
    Ok(())
}

/// The multiple flag and target type of a RELATION slot's options.
fn relation_options(options: Option<&str>) -> (bool, Option<String>) {
    let parsed: serde_json::Value = options
        .and_then(|o| serde_json::from_str(o).ok())
        .unwrap_or_default();
    (
        parsed["multiple"].as_bool().unwrap_or(false),
        parsed["targetTypeId"].as_str().map(str::to_string),
    )
}

/// The ids of a RELATION value, or None when its shape does not match `multiple`.
fn relation_ids(value: &serde_json::Value, multiple: bool) -> Option<Vec<String>> {
    match (multiple, value) {
        (true, serde_json::Value::Array(items)) => items.iter().map(|i| i.as_str().map(str::to_string)).collect(),
        (false, serde_json::Value::String(id)) => Some(vec![id.clone()]),
        (false, serde_json::Value::Null) => Some(Vec::new()),
        _ => None,
    }
}

/// The kind and options of a slot, from the project or, when attached, the group.
fn slot_row(conn: &Connection, slot_id: &str) -> Result<Option<(String, Option<String>)>> {
    let own = conn
        .query_row("SELECT kind, options_json FROM main.slots WHERE id = ?1", [slot_id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?;
    if own.is_some() || !group_available(conn)? {
        return Ok(own);
    }
    Ok(conn
        .query_row("SELECT kind, options_json FROM grp.slots WHERE id = ?1", [slot_id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?)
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

/// Updates the primary alias in place. Other aliases are legacy rows and are never written.
fn apply_own_alias(
    tx: &Connection,
    entry_id: &str,
    current: &[EntryAlias],
    desired: &AliasDraft,
) -> Result<bool> {
    let id = desired.id.as_deref().unwrap_or_default();
    let unchanged = current
        .iter()
        .find(|a| a.id == id)
        .is_some_and(|old| old.text == desired.text && old.key == desired.key);
    tx.execute(
        "UPDATE main.entry_aliases SET text = ?3, key = ?4 WHERE id = ?1 AND entry_id = ?2",
        params![id, entry_id, desired.text, desired.key],
    )?;
    Ok(!unchanged)
}

/// Group aliases must stay as they are. Project additions can no longer be added or changed.
fn check_group_aliases(current: &[EffectiveAlias], desired: &[AliasDraft]) -> Result<()> {
    check_keys(desired)?;
    for d in desired {
        let Some(id) = &d.id else {
            return Err(DbError::Invalid(GROUP_ONLY.into()));
        };
        if !current.iter().any(|a| &a.id == id) {
            return Err(DbError::NotFound(format!("alias {id}")));
        }
    }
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
    Ok(())
}

/// Group entries: an upsert of each override. A missing override is fine.
/// Project slot values go to the project's own table.
fn apply_overrides(tx: &Connection, group_entry_id: &str, values: &[ValueChange]) -> Result<()> {
    for change in values {
        if is_project_slot(tx, &change.slot_id)? {
            write_group_value(
                tx,
                group_entry_id,
                &change.slot_id,
                change.value_json.as_deref(),
            )?;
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

    let values = normalize_date_range_values(&tx, &changes.values)?;
    check_relation_values(&tx, entry_id, &changes.values)?;
    let when_slot = when_slot_of(&tx, entry_id)?;
    let touches_when = |c: &ValueChange| Some(c.slot_id.as_str()) == when_slot.as_deref();
    let sets_when = changes.values.iter().any(|c| touches_when(c) && c.value_json.is_some());
    if !own && sets_when {
        return Err(DbError::Invalid(INHERITED_TIME.into()));
    }
    let moves_when = own && changes.values.iter().any(touches_when);
    let before = if moves_when { Some(event_when(&tx, entry_id)?) } else { None };
    let mut propagation = Propagation::default();
    if own {
        let mut changed = apply_own_values(&tx, entry_id, &values)?;
        if let [alias] = desired.as_deref().unwrap_or_default() {
            changed |= apply_own_alias(&tx, entry_id, &own_current, alias)?;
        }
        if let Some(handle) = &handle {
            changed |= write_handle(&tx, entry_id, handle)?;
        }
        if changed {
            touch_entry(&tx, entry_id)?;
        }
        if let Some(before) = before {
            let after = event_when(&tx, entry_id)?;
            let lane = get_effective_event(&tx, entry_id)?.event.lane_id;
            ensure_event_calendar(&tx, after.ruleset_id.as_deref(), lane.as_deref())?;
            propagation = propagate_when(&tx, entry_id, &before, &after)?;
        }
    } else {
        apply_overrides(&tx, entry_id, &changes.values)?;
    }
    tx.commit()?;
    Ok(EntrySaved {
        entry: get_effective_entry(conn, entry_id)?,
        values: effective_values(conn, entry_id)?,
        aliases: effective_aliases(conn, entry_id)?,
        moved: propagation.moved,
        blocked: propagation.blocked,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::date_range::DateRange;
    use crate::db::events::EventDate;
    use crate::db::effective_entries::{
        effective_aliases, list_overrides, AliasOrigin, ValueSource,
    };
    use crate::db::entries::{create_entry, delete_entry, get_entry, set_handle_sync, set_value};
    use crate::db::types::{create_slot, create_type};
    use crate::db::{
        create_group, create_project, meta_get, open_group, open_project, GroupStatus,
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

    /// Own entry `ann` with primary alias "Ann", and values s1 = "1", s2 = "2".
    fn own_entry(conn: &Connection) -> String {
        let e = create_entry(conn, "t1", Some("Ann")).unwrap();
        set_value(conn, &e.id, "s1", "1").unwrap();
        set_value(conn, &e.id, "s2", "2").unwrap();
        e.id
    }

    fn primary_id(conn: &Connection, entry_id: &str) -> String {
        list_aliases(conn, entry_id).unwrap()[0].id.clone()
    }

    #[test]
    fn own_save_rejects_invalid_input_and_writes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        let ann = primary_id(&conn, &id);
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
                    alias_draft(Some("gone"), "Annie", true),
                ]),
            ),
            changes(
                vec![ok_value.clone()],
                Some(vec![
                    alias_draft(Some(&ann), "Ann", false),
                    alias_draft(Some("gone"), "Annie", false),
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
        let ann = primary_id(&conn, &id);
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

    #[test]
    fn own_save_writes_only_the_primary() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        let primary = primary_id(&conn, &id);

        let r = save_entry(
            &conn,
            &id,
            &changes(vec![], Some(vec![keyed(Some("gone"), "Bo", false, None)])),
        );
        assert!(r.is_err());
        save_entry(
            &conn,
            &id,
            &changes(
                vec![],
                Some(vec![keyed(Some(&primary), "Anne", true, Some("k"))]),
            ),
        )
        .unwrap();

        let after = list_aliases(&conn, &id).unwrap();
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].text, "Anne");
        assert_eq!(after[0].key.as_deref(), Some("k"));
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
    fn own_alias_keys_reject_bad_input_and_write_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = own_entry(&conn);
        let ann = primary_id(&conn, &id);
        let long = "k".repeat(21);
        for bad in ["a@b", "   ", long.as_str()] {
            let c = changes(
                vec![],
                Some(vec![keyed(Some(&ann), "Ann", true, Some(bad))]),
            );
            assert!(is_invalid(save_entry(&conn, &id, &c)), "accepted {bad:?}");
        }
        assert!(list_aliases(&conn, &id)
            .unwrap()
            .iter()
            .all(|a| a.key.is_none()));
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
        let ann = primary_id(&conn, &id);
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
        let ann = primary_id(&conn, &id);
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
        let ga = primary_id(&g, &ann);
        save_entry(
            &g,
            &ann,
            &changes(
                vec![],
                Some(vec![keyed(Some(&ga), "Ann", true, Some("main"))]),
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
        let t = create_type(conn, "T", "entity-character", "circle").unwrap();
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

    /// Group with entry `ann` (primary alias "Ann") and value s1 = "group".
    /// Returns `(group path, group id, ann id)`.
    fn seeded_group(dir: &Path) -> (PathBuf, String, String) {
        let path = dir.join("group.db");
        let g = create_group(&path, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let ann = create_entry(&g, "t1", Some("Ann")).unwrap().id;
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
    fn group_alias_changes_are_refused_and_write_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let before = group_rows(&gpath);
        let conn = attached(dir.path(), &gid, &gpath);
        let effective = effective_aliases(&conn, &ann).unwrap();
        let id_of = |t: &str| effective.iter().find(|a| a.text == t).unwrap().id.clone();
        let ann_id = id_of("Ann");
        let cases: Vec<Vec<AliasDraft>> = vec![
            vec![alias_draft(Some(&ann_id), "Anny", true)],
            vec![alias_draft(Some(&ann_id), "Ann", false)],
            vec![],
            vec![
                alias_draft(Some(&ann_id), "Ann", true),
                alias_draft(None, "Zed", false),
            ],
            vec![alias_draft(Some("nope"), "X", true)],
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

    fn event_type(conn: &Connection) -> String {
        crate::db::types::list_types(conn)
            .unwrap()
            .into_iter()
            .find(|t| t.name == "事件")
            .unwrap()
            .id
    }

    #[test]
    fn system_slots_cannot_be_deleted_and_date_range_cannot_be_added() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let t = event_type(&conn);
        let slots = crate::db::types::list_slots(&conn, &t).unwrap();
        let keep: Vec<SlotDraft> = slots.iter().map(|s| SlotDraft {
            id: Some(s.id.clone()),
            name: s.name.clone(),
            kind: s.kind,
            required: s.required,
            show_in_list: s.show_in_list,
            options_json: s.options_json.clone(),
        }).collect();
        save_slots(&conn, &t, &keep).unwrap();

        let mut without_when = keep.clone();
        without_when.remove(0);
        assert!(is_invalid(save_slots(&conn, &t, &without_when)));
        let mut range = keep.clone();
        range.push(SlotDraft {
            id: None,
            name: "範圍".into(),
            kind: SlotKind::DateRange,
            required: false,
            show_in_list: false,
            options_json: None,
        });
        assert!(is_invalid(save_slots(&conn, &t, &range)));
        assert_eq!(crate::db::types::list_slots(&conn, &t).unwrap().len(), 4);
    }

    #[test]
    fn time_slot_refuses_rename_flag_option_and_move_changes() {
        let dir = tempfile::tempdir().unwrap();
        let conn = group(dir.path());
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let t = event_type(&conn);
        let slots = crate::db::types::list_slots(&conn, &t).unwrap();
        let drafts: Vec<SlotDraft> = slots
            .iter()
            .map(|s| SlotDraft {
                id: Some(s.id.clone()),
                name: s.name.clone(),
                kind: s.kind,
                required: s.required,
                show_in_list: s.show_in_list,
                options_json: s.options_json.clone(),
            })
            .collect();
        let changed = |edit: fn(&mut SlotDraft)| {
            let mut next = drafts.clone();
            edit(&mut next[0]);
            save_slots(&conn, &t, &next)
        };
        assert!(is_invalid(changed(|d| d.name = "何時".into())));
        assert!(is_invalid(changed(|d| d.required = true)));
        assert!(is_invalid(changed(|d| d.show_in_list = true)));
        assert!(is_invalid(changed(|d| d.options_json = Some("{}".into()))));
        let mut moved = drafts.clone();
        moved.swap(0, 1);
        assert!(is_invalid(save_slots(&conn, &t, &moved)));
        assert_eq!(crate::db::types::list_slots(&conn, &t).unwrap(), slots);
        save_slots(&conn, &t, &drafts).unwrap();
    }

    #[test]
    fn attached_project_events_are_checked_against_the_group_date_range() {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        crate::db::types::seed_builtin_types(&g).unwrap();
        let t = event_type(&g);
        let when = crate::db::types::list_slots(&g, &t).unwrap()[0].id.clone();
        drop(g);
        let p = attached(dir.path(), &gid, &gpath);
        let e = create_entry(&p, &t, Some("Siege")).unwrap().id;
        let save = |json: &str| {
            save_entry(
                &p,
                &e,
                &changes(
                    vec![ValueChange { slot_id: when.clone(), value_json: Some(json.into()) }],
                    None,
                ),
            )
        };
        assert!(is_invalid(save(r#"{"start":{"year":1200,"month":2,"day":30,"hour":null},"end":null,"precision":"day"}"#)));
        save(r#"{"start":{"year":1200,"month":2,"day":28,"hour":null},"end":null,"precision":"day"}"#).unwrap();
    }

    #[test]
    fn a_when_value_cannot_change_calendar_away_from_its_lane() {
        use crate::db::calendar::{create_ruleset, Month, RulesetInput};
        use crate::db::event_entries::{create_event, EventInput};
        use crate::db::events::{create_lane, EventDate, Precision};
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let t = event_type(&conn);
        let when = crate::db::types::list_slots(&conn, &t).unwrap()[0].id.clone();
        let dune = create_ruleset(
            &conn,
            &RulesetInput {
                name: "Dune".into(),
                hours_per_day: 24,
                minutes_per_hour: 60,
                offset_hours: 0,
                months: vec![Month { name: "a".into(), days: 10 }],
            },
        )
        .unwrap()
        .id;
        let lane = create_lane(&conn, "G", "circle", None, "gregorian").unwrap().id;
        let e = create_event(
            &conn,
            &EventInput {
                title: "Battle".into(),
                lane_id: Some(lane),
                start: Some(EventDate { year: 1200, month: Some(1), day: Some(2), hour: None }),
                end: None,
                precision: Some(Precision::Day),
                location_entry_id: None,
                scene_id: None,
                description: None,
                image: None,
                participants: Vec::new(),
                ruleset_id: Some("gregorian".into()),
            },
        )
        .unwrap()
        .id;
        let save = |json: String| {
            save_entry(&conn, &e, &changes(vec![ValueChange { slot_id: when.clone(), value_json: Some(json) }], None))
        };
        assert!(is_invalid(save(format!(r#"{{"start":{{"year":1200,"month":1,"day":2,"hour":null}},"end":null,"precision":"day","rulesetId":"{dune}"}}"#))));
        save(r#"{"start":{"year":1200,"month":1,"day":2,"hour":null},"end":null,"precision":"day","rulesetId":"gregorian"}"#.into()).unwrap();
    }

    #[test]
    fn date_range_values_follow_the_event_date_rules() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let t = event_type(&conn);
        let when = crate::db::types::list_slots(&conn, &t).unwrap()[0].id.clone();
        let e = create_entry(&conn, &t, Some("Battle")).unwrap().id;
        let save = |json: &str| {
            save_entry(
                &conn,
                &e,
                &changes(
                    vec![ValueChange { slot_id: when.clone(), value_json: Some(json.into()) }],
                    None,
                ),
            )
        };
        assert!(is_invalid(save(r#"{"start":{"year":1200,"month":2,"day":30,"hour":null},"end":null,"precision":"day"}"#)));
        assert!(is_invalid(save(r#"{"start":null,"end":{"year":1200,"month":null,"day":null,"hour":null},"precision":null}"#)));
        save(r#"{"start":{"year":1200,"month":null,"day":null,"hour":null},"end":null,"precision":null}"#).unwrap();
        let stored = crate::db::event_entries::event_when(&conn, &e).unwrap();
        assert_eq!(stored.start.as_ref().and_then(|d| d.month), Some(1));
        assert_eq!(stored.end, stored.start);
        save(r#"{"start":{"year":1200,"month":2,"day":28,"hour":null},"end":{"year":1201,"month":null,"day":null,"hour":null},"precision":"day"}"#).unwrap();
    }

    #[test]
    fn legacy_nulls_stay_when_a_write_leaves_the_date_alone() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let t = event_type(&conn);
        let e = create_entry(&conn, &t, Some("Old")).unwrap().id;
        let legacy = DateRange {
            start: Some(EventDate { year: 1200, month: None, day: None, hour: None }),
            end: None,
            precision: None,
            ruleset_id: None,
        };
        crate::db::event_entries::write_when(&conn, &e, &legacy).unwrap();
        save_entry(&conn, &e, &changes(vec![], None)).unwrap();
        assert_eq!(crate::db::event_entries::event_when(&conn, &e).unwrap(), legacy);
    }

    #[test]
    fn relation_values_follow_the_target_type_rules() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let event = event_type(&conn);
        let character = create_type(&conn, "人物", "entity-character", "circle").unwrap().id;
        let who = create_entry(&conn, &character, Some("Ann")).unwrap().id;
        let place = create_entry(&conn, &character, Some("Hall")).unwrap().id;
        let battle = create_entry(&conn, &event, Some("Battle")).unwrap().id;
        let slots = crate::db::types::list_slots(&conn, &event).unwrap();
        let slot = |key: &str| slots.iter().find(|s| s.system_key.as_deref() == Some(key)).unwrap().id.clone();
        let (participants, place_slot) = (slot("participants"), slot("place"));
        let save = |slot_id: &str, json: &str| {
            save_entry(&conn, &battle, &changes(vec![value(slot_id, Some(json))], None))
        };
        save(&participants, &format!(r#"["{who}"]"#)).unwrap();
        save(&place_slot, &format!(r#""{place}""#)).unwrap();
        save(&place_slot, "null").unwrap();
        assert!(is_invalid(save(&participants, r#"["missing"]"#)));
        assert!(is_invalid(save(&participants, &format!(r#""{who}""#))));
        assert!(is_invalid(save(&place_slot, &format!(r#"["{place}"]"#))));
        assert!(is_invalid(save(&place_slot, r#""missing""#)));
        assert!(is_invalid(save(&place_slot, "1")));
    }

    #[test]
    fn relation_values_accept_group_entries_of_any_type() {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        crate::db::types::seed_builtin_types(&g).unwrap();
        let event = event_type(&g);
        let participants = crate::db::types::list_slots(&g, &event).unwrap()
            .iter()
            .find(|s| s.system_key.as_deref() == Some("participants"))
            .unwrap()
            .id
            .clone();
        let character = create_type(&g, "人物", "entity-character", "circle").unwrap().id;
        let who = create_entry(&g, &character, Some("Ann")).unwrap().id;
        drop(g);
        let p = attached(dir.path(), &gid, &gpath);
        let battle = create_entry(&p, &event, Some("Battle")).unwrap().id;
        save_entry(&p, &battle, &changes(vec![value(&participants, Some(&format!(r#"["{who}"]"#)))], None)).unwrap();
        assert!(is_invalid(save_entry(&p, &battle, &changes(vec![value(&participants, Some(r#"["missing"]"#))], None))));
    }

    #[test]
    fn stored_relation_ids_pass_and_new_unknown_ids_are_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let event = event_type(&conn);
        let character = create_type(&conn, "人物", "entity-character", "circle").unwrap().id;
        let gone = create_entry(&conn, &character, Some("Ann")).unwrap().id;
        let added = create_entry(&conn, &character, Some("Bob")).unwrap().id;
        let battle = create_entry(&conn, &event, Some("Battle")).unwrap().id;
        let participants = list_slots(&conn, &event)
            .unwrap()
            .iter()
            .find(|s| s.system_key.as_deref() == Some("participants"))
            .unwrap()
            .id
            .clone();
        let save = |json: String| save_entry(&conn, &battle, &changes(vec![value(&participants, Some(&json))], None));
        save(format!(r#"["{gone}"]"#)).unwrap();
        delete_entry(&conn, &gone).unwrap();
        save(format!(r#"["{added}"]"#)).unwrap();
        assert!(is_invalid(save(format!(r#"["{added}","{gone}"]"#))));
        assert!(is_invalid(save(format!(r#"["{added}","missing"]"#))));
    }

    #[test]
    fn relation_target_type_applies_to_new_ids_only() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let event = event_type(&conn);
        let character = create_type(&conn, "人物", "entity-character", "circle").unwrap().id;
        let who = create_entry(&conn, &character, Some("Ann")).unwrap().id;
        let battle = create_entry(&conn, &event, Some("Battle")).unwrap().id;
        let war = create_entry(&conn, &event, Some("War")).unwrap().id;
        let typed = |multiple: bool| format!(r#"{{"targetTypeId":"{character}","multiple":{multiple}}}"#);
        let lead = create_slot(&conn, &event, "主角", SlotKind::Relation, false, false, Some(&typed(false))).unwrap().id;
        let crew = create_slot(&conn, &event, "隊員", SlotKind::Relation, false, false, Some(&typed(true))).unwrap().id;
        let any = create_slot(
            &conn,
            &event,
            "任意",
            SlotKind::Relation,
            false,
            false,
            Some(r#"{"targetTypeId":null,"multiple":false}"#),
        )
        .unwrap()
        .id;
        let save = |slot: &str, json: String| save_entry(&conn, &battle, &changes(vec![value(slot, Some(&json))], None));
        save(&lead, format!(r#""{who}""#)).unwrap();
        save(&lead, "null".into()).unwrap();
        assert!(is_invalid(save(&lead, format!(r#""{war}""#))));
        save(&crew, format!(r#"["{who}"]"#)).unwrap();
        assert!(is_invalid(save(&crew, format!(r#"["{who}","{war}"]"#))));
        save(&any, format!(r#""{war}""#)).unwrap();
        set_value(&conn, &battle, &crew, &format!(r#"["{war}"]"#)).unwrap();
        save(&crew, format!(r#"["{war}","{who}"]"#)).unwrap();
    }
}
