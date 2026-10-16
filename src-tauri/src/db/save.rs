//! Transactional batch saves for one entry and for one type's slots.

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::db::effective_entries::{
    EffectiveAlias, EffectiveEntry, EffectiveValue, EntrySource, effective_aliases,
    effective_values, get_effective_entry,
};
use crate::db::entries::{EntryAlias, list_aliases, touch_entry};
use crate::db::types::{Slot, SlotKind, list_slots};
use crate::db::{DbError, Result, new_id};

const GROUP_ONLY: &str = "group data can only be changed from the group";
/// Frees alias texts mid-batch, so renames and primary swaps do not hit the unique indexes.
const TEMP_PREFIX: &str = "tmp:";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AliasDraft {
    pub id: Option<String>,
    pub text: String,
    pub is_primary: bool,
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
    let type_exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM main.entry_types WHERE id = ?1)",
        [type_id],
        |r| r.get(0),
    )?;
    if !type_exists {
        return Err(DbError::NotFound(format!("entry type {type_id}")));
    }
    let existing: HashMap<String, String> = {
        let mut stmt = conn.prepare("SELECT id, kind FROM main.slots WHERE type_id = ?1")?;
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
    let has_overrides: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'entry_value_overrides')",
        [],
        |r| r.get(0),
    )?;
    let tx = conn.unchecked_transaction()?;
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
            })
        })
        .collect()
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
        "UPDATE main.entry_aliases SET text = ?2 || id, is_primary = 0 WHERE entry_id = ?1",
        params![entry_id, TEMP_PREFIX],
    )?;
    for (index, d) in desired.iter().enumerate() {
        let sort = index as i64;
        match &d.id {
            Some(id) => {
                let unchanged = current.iter().find(|a| &a.id == id).is_some_and(|old| {
                    old.text == d.text && old.is_primary == d.is_primary && old.sort == sort
                });
                changed |= !unchanged;
                tx.execute(
                    "UPDATE main.entry_aliases SET text = ?2, is_primary = ?3, sort = ?4 WHERE id = ?1",
                    params![id, d.text, d.is_primary, sort],
                )?;
            }
            None => {
                changed = true;
                tx.execute(
                    "INSERT INTO main.entry_aliases (id, entry_id, text, is_primary, sort)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![new_id(), entry_id, d.text, d.is_primary, sort],
                )?;
            }
        }
    }
    Ok(changed)
}

/// Saves one entry's values and, when given, its full alias list, in one transaction.
pub fn save_entry(conn: &Connection, entry_id: &str, changes: &EntryChanges) -> Result<EntrySaved> {
    let entry = get_effective_entry(conn, entry_id)?;
    if entry.source != EntrySource::Own {
        return Err(DbError::Invalid(GROUP_ONLY.into()));
    }
    for change in &changes.values {
        check_json("value_json", change.value_json.as_deref())?;
    }
    let desired = changes.aliases.as_deref().map(trim_drafts).transpose()?;
    let current = list_aliases(conn, entry_id)?;
    if let Some(desired) = &desired {
        check_own_aliases(&current, desired)?;
    }

    let tx = conn.unchecked_transaction()?;
    let mut changed = apply_own_values(&tx, entry_id, &changes.values)?;
    if let Some(desired) = &desired {
        changed |= apply_own_aliases(&tx, entry_id, &current, desired)?;
    }
    if changed {
        touch_entry(&tx, entry_id)?;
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
    use crate::db::entries::{add_alias, create_entry, get_entry, set_value};
    use crate::db::types::{create_slot, create_type};
    use crate::db::{create_group, create_project, open_group};
    use std::path::Path;
    use std::thread::sleep;
    use std::time::Duration;

    fn alias_draft(id: Option<&str>, text: &str, primary: bool) -> AliasDraft {
        AliasDraft {
            id: id.map(str::to_string),
            text: text.into(),
            is_primary: primary,
        }
    }

    fn value(slot: &str, json: Option<&str>) -> ValueChange {
        ValueChange {
            slot_id: slot.into(),
            value_json: json.map(str::to_string),
        }
    }

    fn changes(values: Vec<ValueChange>, aliases: Option<Vec<AliasDraft>>) -> EntryChanges {
        EntryChanges { values, aliases }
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
        let t = create_type(conn, "T", "c", "s").unwrap();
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
}
