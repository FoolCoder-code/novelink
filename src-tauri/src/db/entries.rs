//! Entries, values and aliases.
//! SQLite storage: one file per project and one per group.

use std::collections::HashSet;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use super::effective_entries::{
    EffectiveEntry, EntrySource, GROUP_ONLY, get_effective_entry, group_available,
};
use super::handle::{
    HANDLE_IN_USE, KEY_IN_USE, MAX_HANDLE_GRAPHEMES, clean_handle, clean_key, fallback_handle,
    normalize_key, normalize_nfc, sanitize, unique_handle,
};
use super::ids::{new_id, now_ms};
use super::open::{DbError, Result};
use super::tx::begin_write;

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

fn missing_entry(id: &str) -> DbError {
    DbError::NotFound(format!("entry {id}"))
}

fn ensure_entry(conn: &Connection, id: &str) -> Result<()> {
    let found: Option<i64> = conn
        .query_row("SELECT 1 FROM entries WHERE id = ?1", [id], |r| r.get(0))
        .optional()?;
    found.map(|_| ()).ok_or_else(|| missing_entry(id))
}

/// Returns `(entry_id, is_primary)` of an alias.
fn alias_owner(conn: &Connection, alias_id: &str) -> Result<(String, bool)> {
    conn.query_row(
        "SELECT entry_id, is_primary FROM entry_aliases WHERE id = ?1",
        [alias_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()?
    .ok_or_else(|| DbError::NotFound(format!("alias {alias_id}")))
}

fn ensure_unique_text(
    conn: &Connection,
    entry_id: &str,
    text: &str,
    except_id: Option<&str>,
) -> Result<()> {
    let dup: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM entry_aliases WHERE entry_id = ?1 AND text = ?2 AND id IS NOT ?3)",
        params![entry_id, text, except_id],
        |r| r.get(0),
    )?;
    if dup {
        return Err(DbError::Invalid(format!("duplicate alias: {text}")));
    }
    Ok(())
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
    let primary = primary_alias.map(clean_alias).transpose()?;
    let now = now_ms();
    let mut entry = Entry {
        id: new_id(),
        type_id: type_id.to_string(),
        created_at: now,
        updated_at: now,
        handle: String::new(),
    };
    let tx = begin_write(conn)?;
    let taken = handle_keys_in_use(&tx, None)?;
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
    tx.commit()?;
    Ok(entry)
}

/// Sets the handle of an own entry. A group entry is read-only from a project.
/// Refused while the handle follows the name.
pub fn set_handle(conn: &Connection, entry_id: &str, handle: &str) -> Result<Entry> {
    let handle = clean_handle(handle)?;
    let tx = begin_write(conn)?;
    if let Err(DbError::NotFound(what)) = get_entry(&tx, entry_id) {
        let in_group = group_available(&tx)?
            && tx
                .query_row("SELECT 1 FROM grp.entries WHERE id = ?1", [entry_id], |r| {
                    r.get::<_, i64>(0)
                })
                .optional()?
                .is_some();
        return Err(if in_group {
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
fn ensure_own(conn: &Connection, entry_id: &str) -> Result<()> {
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
    let name = normalize_nfc(name.trim());
    if name.is_empty() {
        return Err(DbError::Invalid("名稱不可為空 Name is empty".into()));
    }
    let tx = begin_write(conn)?;
    ensure_own(&tx, entry_id)?;
    let synced: bool = tx.query_row(
        "SELECT handle_sync FROM entries WHERE id = ?1",
        [entry_id],
        |r| r.get(0),
    )?;
    tx.execute(
        "UPDATE entries SET name = ?2 WHERE id = ?1",
        params![entry_id, name],
    )?;
    let warning = if synced {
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
    tx.execute("DELETE FROM event_participants WHERE entry_id = ?1", [id])?;
    if table_exists(&tx, "mentions")? {
        // Another entry's mention may use one of this entry's aliases; keep that mention, drop the alias.
        tx.execute(
            "UPDATE mentions SET alias_id = NULL
             WHERE alias_id IN (SELECT id FROM entry_aliases WHERE entry_id = ?1)",
            [id],
        )?;
        tx.execute("DELETE FROM mentions WHERE entry_id = ?1", [id])?;
    }
    tx.execute("DELETE FROM graph_positions WHERE entry_id = ?1", [id])?;
    tx.execute("DELETE FROM entries WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

/// Project files have a `mentions` table; group files do not.
fn table_exists(conn: &Connection, name: &str) -> Result<bool> {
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

/// The first alias of an entry becomes primary. New aliases are appended by `sort`.
pub fn add_alias(conn: &Connection, entry_id: &str, text: &str) -> Result<EntryAlias> {
    add_alias_with_key(conn, entry_id, text, None)
}

/// Like `add_alias`, with an optional key. A key is unique within the entry, ignoring case.
pub fn add_alias_with_key(
    conn: &Connection,
    entry_id: &str,
    text: &str,
    key: Option<&str>,
) -> Result<EntryAlias> {
    let text = clean_alias(text)?;
    let key = key.map(clean_key).transpose()?;
    let tx = begin_write(conn)?;
    ensure_entry(&tx, entry_id)?;
    ensure_unique_text(&tx, entry_id, text, None)?;
    if let Some(key) = &key {
        let taken = entry_keys(&tx, entry_id)?;
        if taken.iter().any(|k| normalize_key(k) == normalize_key(key)) {
            return Err(DbError::Invalid(KEY_IN_USE.into()));
        }
    }
    let has_primary: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM entry_aliases WHERE entry_id = ?1 AND is_primary = 1)",
        [entry_id],
        |r| r.get(0),
    )?;
    let sort: i64 = tx.query_row(
        "SELECT COALESCE(MAX(sort), -1) + 1 FROM entry_aliases WHERE entry_id = ?1",
        [entry_id],
        |r| r.get(0),
    )?;
    let alias = EntryAlias {
        id: new_id(),
        entry_id: entry_id.to_string(),
        text: text.to_string(),
        is_primary: !has_primary,
        sort,
        key,
    };
    tx.execute(
        "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort, key) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            alias.id,
            alias.entry_id,
            alias.text,
            alias.is_primary,
            alias.sort,
            alias.key
        ],
    )?;
    tx.commit()?;
    Ok(alias)
}

/// The non-null keys of an entry's own aliases.
fn entry_keys(conn: &Connection, entry_id: &str) -> Result<Vec<String>> {
    let mut stmt =
        conn.prepare("SELECT key FROM entry_aliases WHERE entry_id = ?1 AND key IS NOT NULL")?;
    let rows = stmt.query_map([entry_id], |r| r.get(0))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// Primary alias first, then by `sort`.
pub fn list_aliases(conn: &Connection, entry_id: &str) -> Result<Vec<EntryAlias>> {
    let mut stmt = conn.prepare(
        "SELECT id, entry_id, text, is_primary, sort, key FROM entry_aliases
         WHERE entry_id = ?1
         ORDER BY is_primary DESC, sort, id",
    )?;
    let rows = stmt.query_map([entry_id], alias_from_row)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn rename_alias(conn: &Connection, id: &str, text: &str) -> Result<()> {
    let text = clean_alias(text)?;
    let tx = begin_write(conn)?;
    let (entry_id, _) = alias_owner(&tx, id)?;
    ensure_unique_text(&tx, &entry_id, text, Some(id))?;
    tx.execute(
        "UPDATE entry_aliases SET text = ?2 WHERE id = ?1",
        params![id, text],
    )?;
    tx.commit()?;
    Ok(())
}

/// Moves the primary flag to `alias_id` within one transaction.
pub fn set_primary_alias(conn: &Connection, alias_id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    let (entry_id, _) = alias_owner(&tx, alias_id)?;
    tx.execute(
        "UPDATE entry_aliases SET is_primary = 0
         WHERE entry_id = ?1 AND is_primary = 1 AND id <> ?2",
        params![entry_id, alias_id],
    )?;
    tx.execute(
        "UPDATE entry_aliases SET is_primary = 1 WHERE id = ?1",
        [alias_id],
    )?;
    tx.commit()?;
    Ok(())
}

/// Deleting the primary promotes the first remaining alias by `sort`, if any.
pub fn delete_alias(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    let (entry_id, was_primary) = alias_owner(&tx, id)?;
    tx.execute("DELETE FROM entry_aliases WHERE id = ?1", [id])?;
    if was_primary {
        tx.execute(
            "UPDATE entry_aliases SET is_primary = 1
             WHERE id = (SELECT id FROM entry_aliases WHERE entry_id = ?1 ORDER BY sort, id LIMIT 1)",
            [&entry_id],
        )?;
    }
    tx.commit()?;
    Ok(())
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

    fn is_invalid<T>(r: Result<T>) -> bool {
        matches!(r, Err(DbError::Invalid(_)))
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
        let f = create_entry(&conn, "t1", None).unwrap();
        add_alias(&conn, &f.id, "Bob").unwrap();
        add_alias(&conn, &f.id, "Bobby").unwrap();
        assert_eq!(
            texts(&conn, &f.id),
            vec![("Bob".to_string(), true), ("Bobby".to_string(), false)]
        );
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

    #[test]
    fn alias_writes_leave_the_name_column_alone() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", None).unwrap();
        let name = |conn: &Connection| -> String {
            conn.query_row("SELECT name FROM entries WHERE id = ?1", [&e.id], |r| {
                r.get(0)
            })
            .unwrap()
        };
        let first = add_alias(&conn, &e.id, "Ann").unwrap();
        let second = add_alias(&conn, &e.id, "Bea").unwrap();
        rename_alias(&conn, &second.id, "Bo").unwrap();
        rename_alias(&conn, &first.id, "Anne").unwrap();
        set_primary_alias(&conn, &second.id).unwrap();
        delete_alias(&conn, &second.id).unwrap();
        delete_alias(&conn, &first.id).unwrap();
        assert_eq!(name(&conn), "");
        set_entry_name(&conn, &e.id, "Cy").unwrap();
        let third = add_alias(&conn, &e.id, "Dee").unwrap();
        set_primary_alias(&conn, &third.id).unwrap();
        delete_alias(&conn, &third.id).unwrap();
        assert_eq!(name(&conn), "Cy");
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
    fn set_primary_alias_swaps_to_exactly_one() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", None).unwrap();
        let a = add_alias(&conn, &e.id, "A").unwrap();
        let b = add_alias(&conn, &e.id, "B").unwrap();
        set_primary_alias(&conn, &b.id).unwrap();
        assert_eq!(
            texts(&conn, &e.id),
            vec![("B".to_string(), true), ("A".to_string(), false)]
        );
        set_primary_alias(&conn, &a.id).unwrap();
        assert_eq!(
            texts(&conn, &e.id),
            vec![("A".to_string(), true), ("B".to_string(), false)]
        );
        assert!(is_not_found(set_primary_alias(&conn, "missing")));
    }

    #[test]
    fn delete_primary_promotes_next() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", None).unwrap();
        let a = add_alias(&conn, &e.id, "A").unwrap();
        add_alias(&conn, &e.id, "B").unwrap();
        add_alias(&conn, &e.id, "C").unwrap();
        delete_alias(&conn, &a.id).unwrap();
        assert_eq!(
            texts(&conn, &e.id),
            vec![("B".to_string(), true), ("C".to_string(), false)]
        );
    }

    #[test]
    fn delete_last_alias_leaves_no_primary() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", None).unwrap();
        let a = add_alias(&conn, &e.id, "A").unwrap();
        delete_alias(&conn, &a.id).unwrap();
        assert!(list_aliases(&conn, &e.id).unwrap().is_empty());
        assert!(is_not_found(delete_alias(&conn, &a.id)));
    }

    #[test]
    fn duplicate_and_empty_alias_text_is_invalid() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", None).unwrap();
        let a = add_alias(&conn, &e.id, "Name").unwrap();
        let b = add_alias(&conn, &e.id, "Other").unwrap();
        assert!(is_invalid(add_alias(&conn, &e.id, "  Name ")));
        assert!(is_invalid(add_alias(&conn, &e.id, "   ")));
        assert!(is_invalid(rename_alias(&conn, &b.id, "Name")));
        assert!(is_invalid(rename_alias(&conn, &b.id, "")));
        rename_alias(&conn, &a.id, "Name").unwrap();
        rename_alias(&conn, &b.id, "Renamed").unwrap();
        assert_eq!(
            texts(&conn, &e.id),
            vec![("Name".to_string(), true), ("Renamed".to_string(), false)]
        );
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
        conn.execute(
            "INSERT INTO events (id, title, created_at, updated_at) VALUES ('ev', 'E', 0, 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO event_participants (event_id, entry_id) VALUES ('ev', ?1)",
            [&a],
        )
        .unwrap();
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
        assert_eq!(count(&conn, "SELECT count(*) FROM event_participants"), 0);
        assert_eq!(count(&conn, "SELECT count(*) FROM mentions"), 0);
        assert_eq!(count(&conn, "SELECT count(*) FROM entries"), 1);
        assert!(is_not_found(delete_entry(&conn, &a)));
    }

    #[test]
    fn delete_keeps_other_mention_and_clears_its_dead_alias() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let a = create_entry(&conn, "t1", Some("A")).unwrap().id;
        let b = create_entry(&conn, "t1", Some("B")).unwrap().id;
        let a_alias = add_alias(&conn, &a, "Ay").unwrap().id;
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
        conn.execute(
            "INSERT INTO events (id, title, created_at, updated_at) VALUES ('ev', 'E', 0, 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO event_participants (event_id, entry_id) VALUES ('ev', ?1)",
            [&a],
        )
        .unwrap();

        delete_entry(&conn, &a).unwrap();
        assert_eq!(count(&conn, "SELECT count(*) FROM relations"), 0);
        assert_eq!(count(&conn, "SELECT count(*) FROM event_participants"), 0);
        assert_eq!(count(&conn, "SELECT count(*) FROM entries"), 1);
    }

    #[test]
    fn works_on_project_file() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let e = create_entry(&conn, "t1", Some("Hero")).unwrap();
        add_alias(&conn, &e.id, "Protagonist").unwrap();
        set_value(&conn, &e.id, "s1", "\"x\"").unwrap();
        assert_eq!(get_values(&conn, &e.id).unwrap().len(), 1);
        assert_eq!(list_aliases(&conn, &e.id).unwrap().len(), 2);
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
    fn renaming_the_primary_and_adding_aliases_keep_the_handle() {
        let (_dir, conn) = group();
        let e = create_entry(&conn, "t1", Some("Test")).unwrap();
        let primary = list_aliases(&conn, &e.id).unwrap()[0].id.clone();
        rename_alias(&conn, &primary, "Other").unwrap();
        add_alias(&conn, &e.id, "Extra").unwrap();
        assert_eq!(get_entry(&conn, &e.id).unwrap().handle, "Test");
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
    fn concurrent_adds_of_one_alias_text_keep_exactly_one() {
        for round in 0..10 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("g{round}.db"));
            let entry = {
                let conn = create_group(&path, "G").unwrap();
                create_entry(&conn, "t1", Some("Ann")).unwrap().id
            };
            let barrier = Barrier::new(2);
            let run = || {
                let conn = open_group(&path).unwrap();
                barrier.wait();
                add_alias(&conn, &entry, "Dup")
            };
            let (a, b) = thread::scope(|s| {
                let a = s.spawn(run);
                let b = s.spawn(run);
                (a.join().unwrap(), b.join().unwrap())
            });
            let (ok, err): (Vec<_>, Vec<_>) = [a, b].into_iter().partition(|r| r.is_ok());
            assert_eq!(ok.len(), 1);
            assert!(matches!(err[0], Err(DbError::Invalid(_))));
            let conn = open_group(&path).unwrap();
            let dups = list_aliases(&conn, &entry)
                .unwrap()
                .iter()
                .filter(|a| a.text == "Dup")
                .count();
            assert_eq!(dups, 1);
        }
    }
}
