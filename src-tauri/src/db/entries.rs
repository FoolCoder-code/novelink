//! Entries, values and aliases.
//! SQLite storage: one file per project and one per group.

use std::collections::HashSet;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use super::effective_entries::{
    EffectiveEntry, EntrySource, GROUP_ONLY, MAX_NAME_CHARS, get_effective_entry, group_available,
};
use super::handle::{
    HANDLE_IN_USE, KEY_IN_USE, MAX_HANDLE_GRAPHEMES, clean_handle, clean_key, fallback_handle,
    normalize_key, normalize_nfc, sanitize, unique_handle,
};
use super::ids::{new_id, now_ms};
use super::open::{DbError, Result};
use super::tx::begin_write;
use super::types::SlotKind;
use super::visible::in_group;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    pub type_id: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub handle: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryAlias {
    pub id: String,
    pub entry_id: String,
    pub text: String,
    pub is_primary: bool,
    pub sort: i64,
    pub key: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryValue {
    pub slot_id: String,
    pub value_json: String,
}

pub const HANDLE_SYNCED: &str =
    "代號跟隨名稱，請先關閉同步 Handle follows the name; turn sync off first";
const KEPT_TAKEN: &str = "代號已被使用，已保留原代號 Handle in use, kept the previous one";
const KEPT_EMPTY: &str =
    "名稱無法作為代號，已保留原代號 Name gives no handle, kept the previous one";

/// The effective entry after a name or sync write, with a warning when the handle stayed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NameResult {
    pub entry: EffectiveEntry,
    pub warning: Option<String>,
}

fn entry_from_row(r: &rusqlite::Row) -> rusqlite::Result<Entry> {
    Ok(Entry {
        id: r.get(0)?,
        type_id: r.get(1)?,
        created_at: r.get(2)?,
        updated_at: r.get(3)?,
        handle: r.get(4)?,
    })
}

fn alias_from_row(r: &rusqlite::Row) -> rusqlite::Result<EntryAlias> {
    Ok(EntryAlias {
        id: r.get(0)?,
        entry_id: r.get(1)?,
        text: r.get(2)?,
        is_primary: r.get(3)?,
        sort: r.get(4)?,
        key: r.get(5)?,
    })
}

fn clean_alias(text: &str) -> Result<&str> {
    let text = text.trim();
    if text.is_empty() {
        return Err(DbError::Invalid("alias text is empty".into()));
    }
    Ok(text)
}

/// Names share one limit: own entries, events and project overrides of a group name.
pub(crate) fn check_name_length(name: &str) -> Result<()> {
    if name.chars().count() > MAX_NAME_CHARS {
        return Err(DbError::Invalid(format!(
            "名稱超過 {MAX_NAME_CHARS} 字 Name is longer than {MAX_NAME_CHARS} characters"
        )));
    }
    Ok(())
}

fn missing_entry(id: &str) -> DbError {
    DbError::NotFound(format!("entry {id}"))
}

fn ensure_entry(conn: &Connection, id: &str) -> Result<()> {
    let found: Option<i64> = conn
        .query_row("SELECT 1 FROM entries WHERE id = ?1", [id], |r| r.get(0))
        .optional()?;
    found.map(|_| ()).ok_or_else(|| missing_entry(id))
}

/// Every handle key in use: own entries (except `except_id`) plus the group's when available.
fn handle_keys_in_use(conn: &Connection, except_id: Option<&str>) -> Result<HashSet<String>> {
    let mut keys: HashSet<String> = {
        let mut stmt = conn.prepare(
            "SELECT handle_key FROM main.entries
             WHERE handle_key IS NOT NULL AND id IS NOT ?1",
        )?;
        let rows = stmt.query_map([except_id], |r| r.get(0))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    if group_available(conn)? {
        let mut stmt =
            conn.prepare("SELECT handle_key FROM grp.entries WHERE handle_key IS NOT NULL")?;
        for key in stmt.query_map([], |r| r.get::<_, String>(0))? {
            keys.insert(key?);
        }
    }
    Ok(keys)
}

/// Checks a validated handle against the keys in use, then writes it. Returns whether it changed.
pub(crate) fn write_handle(conn: &Connection, entry_id: &str, handle: &str) -> Result<bool> {
    let current = get_entry(conn, entry_id)?.handle;
    if current == handle {
        return Ok(false);
    }
    if handle_keys_in_use(conn, Some(entry_id))?.contains(&normalize_key(handle)) {
        return Err(DbError::Invalid(HANDLE_IN_USE.into()));
    }
    conn.execute(
        "UPDATE entries SET handle = ?2, handle_key = ?3 WHERE id = ?1",
        params![entry_id, handle, normalize_key(handle)],
    )?;
    Ok(true)
}

/// The handle comes from the primary alias text, suffixed when taken. Own and group handles are checked.
pub fn create_entry(
    conn: &Connection,
    type_id: &str,
    primary_alias: Option<&str>,
) -> Result<Entry> {
    let tx = begin_write(conn)?;
    let entry = create_entry_in(&tx, type_id, primary_alias)?;
    tx.commit()?;
    Ok(entry)
}

/// `create_entry` inside the caller's transaction.
pub(crate) fn create_entry_in(
    tx: &Connection,
    type_id: &str,
    primary_alias: Option<&str>,
) -> Result<Entry> {
    let primary = primary_alias.map(clean_alias).transpose()?;
    check_name_length(primary.unwrap_or(""))?;
    let now = now_ms();
    let mut entry = Entry {
        id: new_id(),
        type_id: type_id.to_string(),
        created_at: now,
        updated_at: now,
        handle: String::new(),
    };
    let taken = handle_keys_in_use(tx, None)?;
    let base = match primary {
        Some(text) => sanitize(text, MAX_HANDLE_GRAPHEMES),
        None => String::new(),
    };
    let base = if base.is_empty() {
        fallback_handle(&entry.id)
    } else {
        base
    };
    entry.handle = unique_handle(&|k| taken.contains(k), &base);
    tx.execute(
        "INSERT INTO entries (id, type_id, created_at, updated_at, handle, handle_key, name)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            entry.id,
            entry.type_id,
            entry.created_at,
            entry.updated_at,
            entry.handle,
            normalize_key(&entry.handle),
            primary.unwrap_or("")
        ],
    )?;
    if let Some(text) = primary {
        tx.execute(
            "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES (?1, ?2, ?3, 1, 0)",
            params![new_id(), entry.id, text],
        )?;
    }
    Ok(entry)
}

/// Sets the handle of an own entry. A group entry is read-only from a project.
/// Refused while the handle follows the name.
pub fn set_handle(conn: &Connection, entry_id: &str, handle: &str) -> Result<Entry> {
    let handle = clean_handle(handle)?;
    let tx = begin_write(conn)?;
    if let Err(DbError::NotFound(what)) = get_entry(&tx, entry_id) {
        return Err(if in_group(&tx, entry_id)? {
            DbError::Invalid(GROUP_ONLY.into())
        } else {
            DbError::NotFound(what)
        });
    }
    let synced: bool = tx.query_row(
        "SELECT handle_sync FROM entries WHERE id = ?1",
        [entry_id],
        |r| r.get(0),
    )?;
    if synced {
        return Err(DbError::Invalid(HANDLE_SYNCED.into()));
    }
    if write_handle(&tx, entry_id, &handle)? {
        touch_entry(&tx, entry_id)?;
    }
    tx.commit()?;
    get_entry(conn, entry_id)
}

/// Fails for entries this file does not own (group entries seen from a project).
pub(crate) fn ensure_own(conn: &Connection, entry_id: &str) -> Result<()> {
    if get_effective_entry(conn, entry_id)?.source != EntrySource::Own {
        return Err(DbError::Invalid(GROUP_ONLY.into()));
    }
    Ok(())
}

/// Writes the sanitized name as the handle when it is free. Returns a warning when the handle stays.
fn follow_name(conn: &Connection, entry_id: &str, name: &str) -> Result<Option<String>> {
    let candidate = sanitize(name, MAX_HANDLE_GRAPHEMES);
    if candidate.is_empty() {
        return Ok(Some(KEPT_EMPTY.into()));
    }
    if handle_keys_in_use(conn, Some(entry_id))?.contains(&normalize_key(&candidate)) {
        return Ok(Some(KEPT_TAKEN.into()));
    }
    write_handle(conn, entry_id, &candidate)?;
    Ok(None)
}

/// Sets the entry name. While the handle follows the name, the handle is re-derived when free.
pub fn set_entry_name(conn: &Connection, entry_id: &str, name: &str) -> Result<NameResult> {
    let tx = begin_write(conn)?;
    let warning = set_entry_name_in(&tx, entry_id, name)?;
    tx.commit()?;
    Ok(NameResult {
        entry: get_effective_entry(conn, entry_id)?,
        warning,
    })
}

/// `set_entry_name` inside the caller's transaction. Returns the handle warning, if any.
pub(crate) fn set_entry_name_in(tx: &Connection, entry_id: &str, name: &str) -> Result<Option<String>> {
    let name = normalize_nfc(name.trim());
    if name.is_empty() {
        return Err(DbError::Invalid("名稱不可為空 Name is empty".into()));
    }
    ensure_own(tx, entry_id)?;
    let (synced, stored): (bool, String) = tx.query_row(
        "SELECT handle_sync, name FROM entries WHERE id = ?1",
        [entry_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    // An older name over the limit may stay as it is, so its other fields can still be saved.
    if name != stored {
        check_name_length(&name)?;
    }
    tx.execute(
        "UPDATE entries SET name = ?2 WHERE id = ?1",
        params![entry_id, name],
    )?;
    let warning = if synced {
        follow_name(tx, entry_id, &name)?
    } else {
        None
    };
    touch_entry(tx, entry_id)?;
    Ok(warning)
}

/// Turning sync on derives the handle from the name now. Turning it off keeps the handle as is.
pub fn set_handle_sync(conn: &Connection, entry_id: &str, sync: bool) -> Result<NameResult> {
    let tx = begin_write(conn)?;
    ensure_own(&tx, entry_id)?;
    tx.execute(
        "UPDATE entries SET handle_sync = ?2 WHERE id = ?1",
        params![entry_id, sync],
    )?;
    let warning = if sync {
        let name = get_effective_entry(&tx, entry_id)?.name;
        follow_name(&tx, entry_id, &name)?
    } else {
        None
    };
    touch_entry(&tx, entry_id)?;
    tx.commit()?;
    Ok(NameResult {
        entry: get_effective_entry(conn, entry_id)?,
        warning,
    })
}

pub fn get_entry(conn: &Connection, id: &str) -> Result<Entry> {
    conn.query_row(
        "SELECT id, type_id, created_at, updated_at, COALESCE(handle, '') FROM entries WHERE id = ?1",
        [id],
        entry_from_row,
    )
    .optional()?
    .ok_or_else(|| missing_entry(id))
}

/// Lists entries oldest first, optionally only those of `type_id`.
/// Own entries (`main`) in the file. One statement, no rows read.
pub fn count_entries(conn: &Connection) -> Result<i64> {
    Ok(conn.query_row("SELECT COUNT(*) FROM main.entries", [], |r| r.get(0))?)
}

pub fn list_entries(conn: &Connection, type_id: Option<&str>) -> Result<Vec<Entry>> {
    let mut stmt = conn.prepare(
        "SELECT id, type_id, created_at, updated_at, COALESCE(handle, '') FROM entries
         WHERE ?1 IS NULL OR type_id = ?1
         ORDER BY created_at, id",
    )?;
    let rows = stmt.query_map([type_id], entry_from_row)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

/// Deletes an entry this file owns. Values, aliases and relation aliases go by cascade;
/// relations, event participants and mentions are cleared here, in one write transaction.
pub fn delete_entry(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    if get_effective_entry(&tx, id)?.source != EntrySource::Own {
        return Err(DbError::Invalid(GROUP_ONLY.into()));
    }
    tx.execute(
        "DELETE FROM relations WHERE source_entry_id = ?1 OR target_entry_id = ?1",
        [id],
    )?;
    remove_id_from_relation_values(&tx, id)?;
    tx.execute("DELETE FROM shared_aliases WHERE entry_id = ?1 OR other_entry_id = ?1", [id])?;
    tx.execute("DELETE FROM event_placements WHERE entry_id = ?1", [id])?;
    if table_exists(&tx, "mentions")? {
        // Another entry's mention may use one of this entry's aliases; keep that mention, drop the alias.
        tx.execute(
            "UPDATE mentions SET alias_id = NULL
             WHERE alias_id IN (SELECT id FROM entry_aliases WHERE entry_id = ?1)",
            [id],
        )?;
        tx.execute("DELETE FROM mentions WHERE entry_id = ?1", [id])?;
    }
    tx.execute("DELETE FROM entries WHERE id = ?1", [id])?;
    // After the entry: undo keeps a position only as part of a deleted entry.
    tx.execute("DELETE FROM graph_positions WHERE entry_id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

/// Drops the id from RELATION values that hold it. A single value becomes null, a multiple one a list.
fn remove_id_from_relation_values(tx: &Connection, id: &str) -> Result<()> {
    let holding: Vec<(String, String, String)> = {
        let mut stmt = tx.prepare(
            "SELECT entry_id, slot_id, value_json FROM entry_values WHERE instr(value_json, ?1) > 0",
        )?;
        let rows = stmt.query_map([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    for (entry_id, slot_id, value_json) in holding {
        let kind: Option<String> = tx
            .query_row("SELECT kind FROM slots WHERE id = ?1", [&slot_id], |r| r.get(0))
            .optional()?;
        if kind.as_deref() != Some(SlotKind::Relation.as_str()) {
            continue;
        }
        let cleaned = match serde_json::from_str::<serde_json::Value>(&value_json) {
            Ok(serde_json::Value::String(held)) if held == id => serde_json::Value::Null,
            Ok(serde_json::Value::Array(items)) => serde_json::Value::Array(
                items.into_iter().filter(|v| v.as_str() != Some(id)).collect(),
            ),
            _ => continue,
        };
        tx.execute(
            "UPDATE entry_values SET value_json = ?3 WHERE entry_id = ?1 AND slot_id = ?2",
            params![entry_id, slot_id, cleaned.to_string()],
        )?;
    }
    Ok(())
}

/// Project files have a `mentions` table; group files do not.
pub(super) fn table_exists(conn: &Connection, name: &str) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)",
        [name],
        |r| r.get(0),
    )?)
}

pub fn touch_entry(conn: &Connection, id: &str) -> Result<()> {
    if conn.execute(
        "UPDATE entries SET updated_at = ?2 WHERE id = ?1",
        params![id, now_ms()],
    )? == 0
    {
        return Err(missing_entry(id));
    }
    Ok(())
}

/// Upserts a value and touches the entry. `value_json` must be valid JSON.
pub fn set_value(conn: &Connection, entry_id: &str, slot_id: &str, value_json: &str) -> Result<()> {
    serde_json::from_str::<serde_json::Value>(value_json)
        .map_err(|e| DbError::Invalid(format!("value_json: {e}")))?;
    let tx = begin_write(conn)?;
    touch_entry(&tx, entry_id)?;
    tx.execute(
        "INSERT INTO entry_values (entry_id, slot_id, value_json) VALUES (?1, ?2, ?3)
         ON CONFLICT(entry_id, slot_id) DO UPDATE SET value_json = excluded.value_json",
        params![entry_id, slot_id, value_json],
    )?;
    tx.commit()?;
    Ok(())
}

/// Ordered by `slot_id`.
pub fn get_values(conn: &Connection, entry_id: &str) -> Result<Vec<EntryValue>> {
    let mut stmt = conn.prepare(
        "SELECT slot_id, value_json FROM entry_values WHERE entry_id = ?1 ORDER BY slot_id",
    )?;
    let rows = stmt.query_map([entry_id], |r| {
        Ok(EntryValue {
            slot_id: r.get(0)?,
            value_json: r.get(1)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn clear_value(conn: &Connection, entry_id: &str, slot_id: &str) -> Result<()> {
    conn.execute(
        "DELETE FROM entry_values WHERE entry_id = ?1 AND slot_id = ?2",
        params![entry_id, slot_id],
    )?;
    Ok(())
}

/// The primary alias, if the entry has one. Non-primary aliases are no longer kept.
pub fn list_aliases(conn: &Connection, entry_id: &str) -> Result<Vec<EntryAlias>> {
    let mut stmt = conn.prepare(
        "SELECT id, entry_id, text, is_primary, sort, key FROM entry_aliases
         WHERE entry_id = ?1 AND is_primary = 1",
    )?;
    let rows = stmt.query_map([entry_id], alias_from_row)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{
        GroupStatus, create_group, create_project, meta_get, open_group, open_project,
    };
    use std::path::Path;
    use std::sync::Barrier;
    use std::thread;
    use std::thread::sleep;
    use std::time::Duration;

    fn group() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        (dir, conn)
    }

    fn texts(conn: &Connection, entry_id: &str) -> Vec<(String, bool)> {
        list_aliases(conn, entry_id)
            .unwrap()
            .into_iter()
            .map(|a| (a.text, a.is_primary))
            .collect()
    }

    #[test]
    fn names_share_the_limit_on_create_and_rename_but_a_stored_long_name_may_stay() {
        let (_dir, conn) = group();
        let at_limit = "字".repeat(MAX_NAME_CHARS);
        let too_long = "字".repeat(MAX_NAME_CHARS + 1);
        let e = create_entry(&conn, "t", Some(&at_limit)).unwrap();
        assert!(is_invalid(create_entry(&conn, "t", Some(&too_long))));
        assert!(is_invalid(set_entry_name(&conn, &e.id, &too_long)));
        conn.execute("UPDATE entries SET name = ?1 WHERE id = ?2", params![too_long, e.id]).unwrap();
        set_entry_name(&conn, &e.id, &too_long).unwrap();
        set_entry_name(&conn, &e.id, "短").unwrap();
        assert!(is_invalid(set_entry_name(&conn, &e.id, &too_long)));
    }

    fn is_invalid<T>(r: Result<T>) -> bool {
        matches!(r, Err(DbError::Invalid(_)))
    }

    fn event_with_participant(entry_id: &str) -> crate::db::event_entries::EventInput {
        crate::db::event_entries::EventInput {
            ruleset_id: Some("gregorian".into()),
            title: "E".into(),
            lane_id: None,
            start: None,
            end: None,
            precision: None,
            location_entry_id: None,
            scene_id: None,
            description: None,
            image: None,
            participants: vec![entry_id.into()],
        }
    }

    fn is_not_found<T>(r: Result<T>) -> bool {
        matches!(r, Err(DbError::NotFound(_)))
    }

    #[test]
    fn entry_crud() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", None).unwrap();
        assert_eq!(get_entry(&conn, &e.id).unwrap(), e);
        assert_eq!(e.type_id, "t1");
        delete_entry(&conn, &e.id).unwrap();
        assert!(is_not_found(get_entry(&conn, &e.id)));
        assert!(is_not_found(delete_entry(&conn, &e.id)));
        assert!(is_not_found(touch_entry(&conn, &e.id)));
    }

    #[test]
    fn list_filters_by_type_in_creation_order() {
        let (_dir, conn) = group();
        let a = create_entry(&conn, "t1", None).unwrap();
        sleep(Duration::from_millis(2));
        let b = create_entry(&conn, "t2", None).unwrap();
        sleep(Duration::from_millis(2));
        let c = create_entry(&conn, "t1", None).unwrap();
        let ids = |v: Vec<Entry>| v.into_iter().map(|e| e.id).collect::<Vec<_>>();
        assert_eq!(
            ids(list_entries(&conn, None).unwrap()),
            vec![a.id.clone(), b.id.clone(), c.id.clone()]
        );
        assert_eq!(
            ids(list_entries(&conn, Some("t1")).unwrap()),
            vec![a.id, c.id]
        );
        assert_eq!(ids(list_entries(&conn, Some("t2")).unwrap()), vec![b.id]);
        assert!(list_entries(&conn, Some("none")).unwrap().is_empty());
    }

    #[test]
    fn values_upsert_clear_and_get() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", None).unwrap();
        set_value(&conn, &e.id, "s2", "2").unwrap();
        set_value(&conn, &e.id, "s1", "\"a\"").unwrap();
        set_value(&conn, &e.id, "s1", "[1,2]").unwrap();
        let values = get_values(&conn, &e.id).unwrap();
        assert_eq!(
            values,
            vec![
                EntryValue {
                    slot_id: "s1".into(),
                    value_json: "[1,2]".into()
                },
                EntryValue {
                    slot_id: "s2".into(),
                    value_json: "2".into()
                },
            ]
        );
        clear_value(&conn, &e.id, "s1").unwrap();
        clear_value(&conn, &e.id, "s1").unwrap();
        assert_eq!(get_values(&conn, &e.id).unwrap().len(), 1);
    }

    #[test]
    fn set_value_validates_json_and_entry() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", None).unwrap();
        assert!(is_invalid(set_value(&conn, &e.id, "s1", "{oops")));
        assert!(is_invalid(set_value(&conn, &e.id, "s1", "")));
        assert!(get_values(&conn, &e.id).unwrap().is_empty());
        assert!(is_not_found(set_value(&conn, "missing", "s1", "1")));
    }

    #[test]
    fn set_value_moves_updated_at() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", None).unwrap();
        sleep(Duration::from_millis(5));
        set_value(&conn, &e.id, "s1", "1").unwrap();
        let after = get_entry(&conn, &e.id).unwrap();
        assert!(after.updated_at > e.updated_at);
        assert_eq!(after.created_at, e.created_at);
    }

    #[test]
    fn primary_alias_on_create_and_first_alias_is_primary() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", Some("  Ann  ")).unwrap();
        assert_eq!(texts(&conn, &e.id), vec![("Ann".to_string(), true)]);
        let f = create_entry(&conn, "t1", Some("Bob")).unwrap();
        assert_eq!(texts(&conn, &f.id), vec![("Bob".to_string(), true)]);
    }

    #[test]
    fn create_writes_name_column_from_primary_alias() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", Some("  Ann  ")).unwrap();
        let f = create_entry(&conn, "t1", None).unwrap();
        let name = |id: &str| -> String {
            conn.query_row("SELECT name FROM entries WHERE id = ?1", [id], |r| r.get(0))
                .unwrap()
        };
        assert_eq!(name(&e.id), "Ann");
        assert_eq!(name(&f.id), "");
    }

    fn handle_of(conn: &Connection, id: &str) -> String {
        get_entry(conn, id).unwrap().handle
    }

    #[test]
    fn name_write_re_derives_the_handle_only_when_synced() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", Some("Ann")).unwrap();
        let r = set_entry_name(&conn, &e.id, "  Bea  ").unwrap();
        assert_eq!(r.entry.name, "Bea");
        assert!(r.warning.is_none());
        assert_eq!(handle_of(&conn, &e.id), "Ann");
        assert!(
            set_handle_sync(&conn, &e.id, true)
                .unwrap()
                .entry
                .handle_sync
        );
        assert_eq!(handle_of(&conn, &e.id), "Bea");
        assert!(
            set_entry_name(&conn, &e.id, "Cy")
                .unwrap()
                .warning
                .is_none()
        );
        assert_eq!(handle_of(&conn, &e.id), "Cy");
        assert!(is_invalid(set_entry_name(&conn, &e.id, "   ")));
    }

    #[test]
    fn synced_name_keeps_the_handle_when_the_candidate_is_taken() {
        let (_dir, conn) = group();
        let a = create_entry(&conn, "t1", Some("Ann")).unwrap();
        let b = create_entry(&conn, "t1", Some("Bea")).unwrap();
        set_handle_sync(&conn, &a.id, true).unwrap();
        let r = set_entry_name(&conn, &a.id, "Bea").unwrap();
        assert!(r.warning.is_some());
        assert_eq!(r.entry.name, "Bea");
        assert_eq!(handle_of(&conn, &a.id), "Ann");
        assert_eq!(handle_of(&conn, &b.id), "Bea");
        let r = set_entry_name(&conn, &a.id, " - ").unwrap();
        assert!(r.warning.is_some());
        assert_eq!(handle_of(&conn, &a.id), "Ann");
    }

    #[test]
    fn duplicate_names_are_allowed() {
        let (_dir, conn) = group();
        let a = create_entry(&conn, "t1", Some("Ann")).unwrap();
        let b = create_entry(&conn, "t1", None).unwrap();
        assert!(
            set_entry_name(&conn, &b.id, "Ann")
                .unwrap()
                .warning
                .is_none()
        );
        assert_eq!(get_effective_entry(&conn, &a.id).unwrap().name, "Ann");
        assert_eq!(get_effective_entry(&conn, &b.id).unwrap().name, "Ann");
        assert!(
            set_handle_sync(&conn, &b.id, true)
                .unwrap()
                .warning
                .is_some()
        );
    }

    #[test]
    fn turning_sync_on_with_a_clash_keeps_the_handle_and_warns() {
        let (_dir, conn) = group();
        let a = create_entry(&conn, "t1", Some("Ann")).unwrap();
        create_entry(&conn, "t1", Some("Bea")).unwrap();
        set_entry_name(&conn, &a.id, "Bea").unwrap();
        let r = set_handle_sync(&conn, &a.id, true).unwrap();
        assert!(r.entry.handle_sync);
        assert!(r.warning.is_some());
        assert_eq!(handle_of(&conn, &a.id), "Ann");
        let r = set_handle_sync(&conn, &a.id, false).unwrap();
        assert!(!r.entry.handle_sync);
        assert!(r.warning.is_none());
        assert_eq!(handle_of(&conn, &a.id), "Ann");
    }

    #[test]
    fn set_handle_is_refused_while_synced() {
        let (_dir, conn) = group();
        let a = create_entry(&conn, "t1", Some("Ann")).unwrap();
        set_handle_sync(&conn, &a.id, true).unwrap();
        assert!(is_invalid(set_handle(&conn, &a.id, "Zed")));
        assert_eq!(handle_of(&conn, &a.id), "Ann");
        set_handle_sync(&conn, &a.id, false).unwrap();
        assert_eq!(set_handle(&conn, &a.id, "Zed").unwrap().handle, "Zed");
    }

    #[test]
    fn synced_name_checks_group_handles_too() {
        let dir = tempfile::tempdir().unwrap();
        let (g, p, gray) = attached_pair(dir.path());
        let own = create_entry(&p, "t1", Some("Ann")).unwrap();
        set_handle_sync(&p, &own.id, true).unwrap();
        let r = set_entry_name(&p, &own.id, "Gray").unwrap();
        assert!(r.warning.is_some());
        assert_eq!(handle_of(&p, &own.id), "Ann");
        assert_eq!(handle_of(&g, &gray), "Gray");
    }

    #[test]
    fn group_entries_are_read_only_from_a_project() {
        let dir = tempfile::tempdir().unwrap();
        let (_g, p, gray) = attached_pair(dir.path());
        assert!(is_invalid(set_entry_name(&p, &gray, "Other")));
        assert!(is_invalid(set_handle_sync(&p, &gray, true)));
        assert_eq!(get_effective_entry(&p, &gray).unwrap().name, "Gray");
    }

    #[test]
    fn delete_entry_cascades_values_and_aliases() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", Some("A")).unwrap();
        set_value(&conn, &e.id, "s1", "1").unwrap();
        delete_entry(&conn, &e.id).unwrap();
        let count = |sql: &str| -> i64 { conn.query_row(sql, [], |r| r.get(0)).unwrap() };
        assert_eq!(count("SELECT count(*) FROM entry_values"), 0);
        assert_eq!(count("SELECT count(*) FROM entry_aliases"), 0);
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn delete_project_entry_clears_references_in_one_write() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let a = create_entry(&conn, "t1", Some("A")).unwrap().id;
        let b = create_entry(&conn, "t1", Some("B")).unwrap().id;
        let rel = crate::db::relations::create_relation(&conn, &a, &b, "knows").unwrap();
        crate::db::relations::add_relation_alias_side(&conn, &rel.id, "source", "Friend").unwrap();
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let ev = crate::db::event_entries::create_event(&conn, &event_with_participant(&a)).unwrap().id;
        conn.execute(
            "INSERT INTO manuscript_nodes (id, parent_id, kind, title, word_count, sort)
             VALUES ('sc', NULL, 'scene', 'S', 0, 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO mentions (id, scene_id, entry_id, alias_id, position)
             VALUES ('m', 'sc', ?1, NULL, 0)",
            [&a],
        )
        .unwrap();

        delete_entry(&conn, &a).unwrap();
        assert_eq!(count(&conn, "SELECT count(*) FROM relations"), 0);
        assert_eq!(count(&conn, "SELECT count(*) FROM relation_aliases"), 0);
        assert!(crate::db::event_entries::get_event(&conn, &ev).unwrap().participants.is_empty());
        assert_eq!(count(&conn, "SELECT count(*) FROM mentions"), 0);
        assert_eq!(count(&conn, "SELECT count(*) FROM entries"), 2);
        assert!(is_not_found(delete_entry(&conn, &a)));
    }

    #[test]
    fn delete_keeps_other_mention_and_clears_its_dead_alias() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let a = create_entry(&conn, "t1", Some("A")).unwrap().id;
        let b = create_entry(&conn, "t1", Some("B")).unwrap().id;
        let a_alias = list_aliases(&conn, &a).unwrap()[0].id.clone();
        conn.execute(
            "INSERT INTO manuscript_nodes (id, parent_id, kind, title, word_count, sort)
             VALUES ('sc', NULL, 'scene', 'S', 0, 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO mentions (id, scene_id, entry_id, alias_id, position)
             VALUES ('m', 'sc', ?1, ?2, 0)",
            params![b, a_alias],
        )
        .unwrap();

        delete_entry(&conn, &a).unwrap();
        assert_eq!(count(&conn, "SELECT count(*) FROM mentions"), 1);
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM mentions WHERE alias_id IS NULL"
            ),
            1
        );
    }

    #[test]
    fn delete_group_entry_clears_relations_and_participants() {
        let (_dir, conn) = group();
        let a = create_entry(&conn, "t1", Some("A")).unwrap().id;
        let b = create_entry(&conn, "t1", Some("B")).unwrap().id;
        crate::db::relations::create_relation(&conn, &b, &a, "knows").unwrap();
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let ev = crate::db::event_entries::create_event(&conn, &event_with_participant(&a)).unwrap().id;

        delete_entry(&conn, &a).unwrap();
        assert_eq!(count(&conn, "SELECT count(*) FROM relations"), 0);
        assert!(crate::db::event_entries::get_event(&conn, &ev).unwrap().participants.is_empty());
        assert_eq!(count(&conn, "SELECT count(*) FROM entries"), 2);
    }

    fn value_of(conn: &Connection, entry_id: &str, slot_id: &str) -> String {
        conn.query_row(
            "SELECT value_json FROM entry_values WHERE entry_id = ?1 AND slot_id = ?2",
            params![entry_id, slot_id],
            |r| r.get(0),
        )
        .unwrap()
    }

    /// Relation slots, one single and one multiple, on `type_id`; `b` holds `a` in both.
    fn relation_values_holding(conn: &Connection, type_id: &str, a: &str, b: &str, c: &str) -> (String, String) {
        let single = crate::db::types::create_slot(conn, type_id, "師", SlotKind::Relation, false, false, Some(r#"{"targetTypeId":null,"multiple":false}"#)).unwrap().id;
        let multi = crate::db::types::create_slot(conn, type_id, "隊", SlotKind::Relation, false, false, Some(r#"{"targetTypeId":null,"multiple":true}"#)).unwrap().id;
        set_value(conn, b, &single, &format!(r#""{a}""#)).unwrap();
        set_value(conn, b, &multi, &format!(r#"["{a}","{c}"]"#)).unwrap();
        (single, multi)
    }

    #[test]
    fn delete_project_entry_clears_its_id_from_relation_values() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let t = crate::db::types::create_type(&conn, "人物", "entity-character", "circle").unwrap().id;
        let a = create_entry(&conn, &t, Some("A")).unwrap().id;
        let b = create_entry(&conn, &t, Some("B")).unwrap().id;
        let c = create_entry(&conn, &t, Some("C")).unwrap().id;
        let (single, multi) = relation_values_holding(&conn, &t, &a, &b, &c);
        let ev = crate::db::event_entries::create_event(&conn, &event_with_participant(&a)).unwrap().id;

        delete_entry(&conn, &a).unwrap();
        assert_eq!(value_of(&conn, &b, &single), "null");
        assert_eq!(value_of(&conn, &b, &multi), format!(r#"["{c}"]"#));
        assert_eq!(count(&conn, &format!("SELECT count(*) FROM entry_values WHERE instr(value_json, '{a}') > 0")), 0);
        assert!(crate::db::event_entries::get_event(&conn, &ev).unwrap().participants.is_empty());
    }

    #[test]
    fn delete_group_entry_clears_its_id_from_relation_values() {
        let (_dir, conn) = group();
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let t = crate::db::types::create_type(&conn, "人物", "entity-character", "circle").unwrap().id;
        let a = create_entry(&conn, &t, Some("A")).unwrap().id;
        let b = create_entry(&conn, &t, Some("B")).unwrap().id;
        let c = create_entry(&conn, &t, Some("C")).unwrap().id;
        let (single, multi) = relation_values_holding(&conn, &t, &a, &b, &c);
        let ev = crate::db::event_entries::create_event(&conn, &event_with_participant(&a)).unwrap().id;

        delete_entry(&conn, &a).unwrap();
        assert_eq!(value_of(&conn, &b, &single), "null");
        assert_eq!(value_of(&conn, &b, &multi), format!(r#"["{c}"]"#));
        assert_eq!(count(&conn, &format!("SELECT count(*) FROM entry_values WHERE instr(value_json, '{a}') > 0")), 0);
        assert!(crate::db::event_entries::get_event(&conn, &ev).unwrap().participants.is_empty());
    }

    #[test]
    fn works_on_project_file() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let e = create_entry(&conn, "t1", Some("Hero")).unwrap();
        set_value(&conn, &e.id, "s1", "\"x\"").unwrap();
        assert_eq!(get_values(&conn, &e.id).unwrap().len(), 1);
        assert_eq!(list_aliases(&conn, &e.id).unwrap().len(), 1);
        delete_entry(&conn, &e.id).unwrap();
        assert!(list_entries(&conn, None).unwrap().is_empty());
    }

    /// Group with entry "Gray" and a project attached to it. Returns (group conn, project conn, gray id).
    fn attached_pair(dir: &Path) -> (Connection, Connection, String) {
        let gpath = dir.join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let gray = create_entry(&g, "t1", Some("Gray")).unwrap().id;
        let ppath = dir.join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (p, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        (g, p, gray)
    }

    #[test]
    fn create_derives_handle_and_suffixes_duplicates() {
        let (_dir, conn) = group();
        let a = create_entry(&conn, "t1", Some("Test")).unwrap();
        let b = create_entry(&conn, "t1", Some("Test")).unwrap();
        let c = create_entry(&conn, "t1", Some("新條目")).unwrap();
        let d = create_entry(&conn, "t1", Some("新條目")).unwrap();
        assert_eq!(a.handle, "Test");
        assert_eq!(b.handle, "Test-2");
        assert_eq!(c.handle, "新條目");
        assert_eq!(d.handle, "新條目-2");
        assert_eq!(get_entry(&conn, &b.id).unwrap().handle, "Test-2");
    }

    #[test]
    fn create_without_a_usable_name_uses_fallback() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", None).unwrap();
        let f = create_entry(&conn, "t1", Some("@@@")).unwrap();
        assert!(e.handle.starts_with("entry-"));
        assert!(f.handle.starts_with("entry-"));
        assert_ne!(e.handle, f.handle);
    }

    #[test]
    fn set_handle_rejects_taken_keys_and_accepts_own_case_change() {
        let (_dir, conn) = group();
        let a = create_entry(&conn, "t1", Some("Test")).unwrap();
        let b = create_entry(&conn, "t1", Some("Bee")).unwrap();
        assert!(is_invalid(set_handle(&conn, &b.id, "Test")));
        assert!(is_invalid(set_handle(&conn, &b.id, "TEST")));
        assert!(is_invalid(set_handle(&conn, &b.id, "a b")));
        assert_eq!(get_entry(&conn, &b.id).unwrap().handle, "Bee");
        assert_eq!(set_handle(&conn, &a.id, "TEST").unwrap().handle, "TEST");
        assert_eq!(set_handle(&conn, &a.id, "TEST").unwrap().handle, "TEST");
        assert_eq!(
            set_handle(&conn, &b.id, "  Other  ").unwrap().handle,
            "Other"
        );
        assert_eq!(
            set_handle(&conn, &b.id, "e\u{301}").unwrap().handle,
            "\u{e9}"
        );
        assert!(is_not_found(set_handle(&conn, "missing", "X")));
    }

    #[test]
    fn project_handles_avoid_group_handles() {
        let dir = tempfile::tempdir().unwrap();
        let (_g, p, _gray) = attached_pair(dir.path());
        let own = create_entry(&p, "t1", Some("Gray")).unwrap();
        assert_eq!(own.handle, "Gray-2");
        assert!(is_invalid(set_handle(&p, &own.id, "gray")));
        let mine = create_entry(&p, "t1", Some("Mine")).unwrap();
        assert!(is_invalid(set_handle(&p, &mine.id, "GRAY")));
        assert_eq!(set_handle(&p, &mine.id, "Mine2").unwrap().handle, "Mine2");
    }

    #[test]
    fn project_cannot_change_a_group_handle() {
        let dir = tempfile::tempdir().unwrap();
        let (g, p, gray) = attached_pair(dir.path());
        let err = set_handle(&p, &gray, "Other").unwrap_err();
        assert!(matches!(err, DbError::Invalid(ref m) if m == GROUP_ONLY));
        assert_eq!(get_entry(&g, &gray).unwrap().handle, "Gray");
    }

    #[test]
    fn group_handle_matching_a_project_handle_is_not_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let (g, p, _gray) = attached_pair(dir.path());
        let own = create_entry(&p, "t1", Some("Ann")).unwrap();
        let theirs = create_entry(&g, "t1", Some("Ann")).unwrap();
        assert_eq!(get_entry(&p, &own.id).unwrap().handle, "Ann");
        assert_eq!(theirs.handle, "Ann");
    }

    #[test]
    fn concurrent_creates_of_one_name_get_distinct_handles() {
        for round in 0..10 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("h{round}.db"));
            drop(create_group(&path, "G").unwrap());
            let barrier = Barrier::new(2);
            let run = || {
                let conn = open_group(&path).unwrap();
                barrier.wait();
                create_entry(&conn, "t1", Some("Test")).unwrap().handle
            };
            let (a, b) = thread::scope(|s| {
                let a = s.spawn(run);
                let b = s.spawn(run);
                (a.join().unwrap(), b.join().unwrap())
            });
            let mut got = vec![a, b];
            got.sort();
            assert_eq!(got, vec!["Test".to_string(), "Test-2".to_string()]);
        }
    }

    #[test]
    fn concurrent_set_handle_to_one_value_keeps_one() {
        for round in 0..10 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("s{round}.db"));
            let (a_id, b_id) = {
                let conn = create_group(&path, "G").unwrap();
                let a = create_entry(&conn, "t1", Some("A")).unwrap().id;
                let b = create_entry(&conn, "t1", Some("B")).unwrap().id;
                (a, b)
            };
            let barrier = Barrier::new(2);
            let (a, b) = thread::scope(|s| {
                let a = s.spawn(|| {
                    let conn = open_group(&path).unwrap();
                    barrier.wait();
                    set_handle(&conn, &a_id, "Same").is_ok()
                });
                let b = s.spawn(|| {
                    let conn = open_group(&path).unwrap();
                    barrier.wait();
                    set_handle(&conn, &b_id, "Same").is_ok()
                });
                (a.join().unwrap(), b.join().unwrap())
            });
            assert!(a ^ b, "exactly one set_handle must succeed");
            let conn = open_group(&path).unwrap();
            let handles = [
                get_entry(&conn, &a_id).unwrap().handle,
                get_entry(&conn, &b_id).unwrap().handle,
            ];
            assert_eq!(handles.iter().filter(|h| *h == "Same").count(), 1);
        }
    }

    #[test]
    fn count_entries_matches_list_entries() {
        let (_dir, conn) = group();
        assert_eq!(count_entries(&conn).unwrap(), 0);
        let t = crate::db::types::create_type(&conn, "人物", "entity-character", "circle").unwrap();
        create_entry(&conn, &t.id, Some("Ann")).unwrap();
        create_entry(&conn, &t.id, Some("Bo")).unwrap();
        assert_eq!(count_entries(&conn).unwrap(), 2);
        assert_eq!(
            count_entries(&conn).unwrap(),
            list_entries(&conn, None).unwrap().len() as i64
        );
    }
}
