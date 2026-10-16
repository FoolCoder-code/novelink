//! Entries, values and aliases.
//! SQLite storage: one file per project and one per group.

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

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
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryAlias {
    pub id: String,
    pub entry_id: String,
    pub text: String,
    pub is_primary: bool,
    pub sort: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryValue {
    pub slot_id: String,
    pub value_json: String,
}

fn entry_from_row(r: &rusqlite::Row) -> rusqlite::Result<Entry> {
    Ok(Entry {
        id: r.get(0)?,
        type_id: r.get(1)?,
        created_at: r.get(2)?,
        updated_at: r.get(3)?,
    })
}

fn alias_from_row(r: &rusqlite::Row) -> rusqlite::Result<EntryAlias> {
    Ok(EntryAlias {
        id: r.get(0)?,
        entry_id: r.get(1)?,
        text: r.get(2)?,
        is_primary: r.get(3)?,
        sort: r.get(4)?,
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

pub fn create_entry(
    conn: &Connection,
    type_id: &str,
    primary_alias: Option<&str>,
) -> Result<Entry> {
    let primary = primary_alias.map(clean_alias).transpose()?;
    let now = now_ms();
    let entry = Entry {
        id: new_id(),
        type_id: type_id.to_string(),
        created_at: now,
        updated_at: now,
    };
    let tx = begin_write(conn)?;
    tx.execute(
        "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4)",
        params![entry.id, entry.type_id, entry.created_at, entry.updated_at],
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

pub fn get_entry(conn: &Connection, id: &str) -> Result<Entry> {
    conn.query_row(
        "SELECT id, type_id, created_at, updated_at FROM entries WHERE id = ?1",
        [id],
        entry_from_row,
    )
    .optional()?
    .ok_or_else(|| missing_entry(id))
}

/// Lists entries oldest first, optionally only those of `type_id`.
pub fn list_entries(conn: &Connection, type_id: Option<&str>) -> Result<Vec<Entry>> {
    let mut stmt = conn.prepare(
        "SELECT id, type_id, created_at, updated_at FROM entries
         WHERE ?1 IS NULL OR type_id = ?1
         ORDER BY created_at, id",
    )?;
    let rows = stmt.query_map([type_id], entry_from_row)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

/// Values and aliases are removed by cascade.
pub fn delete_entry(conn: &Connection, id: &str) -> Result<()> {
    if conn.execute("DELETE FROM entries WHERE id = ?1", [id])? == 0 {
        return Err(missing_entry(id));
    }
    Ok(())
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
    let text = clean_alias(text)?;
    let tx = begin_write(conn)?;
    ensure_entry(&tx, entry_id)?;
    ensure_unique_text(&tx, entry_id, text, None)?;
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
    };
    tx.execute(
        "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![alias.id, alias.entry_id, alias.text, alias.is_primary, alias.sort],
    )?;
    tx.commit()?;
    Ok(alias)
}

/// Primary alias first, then by `sort`.
pub fn list_aliases(conn: &Connection, entry_id: &str) -> Result<Vec<EntryAlias>> {
    let mut stmt = conn.prepare(
        "SELECT id, entry_id, text, is_primary, sort FROM entry_aliases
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
            [entry_id],
        )?;
    }
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{create_group, create_project, open_group};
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
