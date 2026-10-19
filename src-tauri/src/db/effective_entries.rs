//! Effective reads and overrides for entries, aliases and relations (project files with a group).
//! Reads prefer the project's override. Without one, they fall back to the group's value.

use std::cmp::Ordering;
use std::collections::HashSet;

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use super::entries::Entry;
use super::handle::{KEY_IN_USE, clean_key, normalize_key, normalize_nfc};
use super::ids::new_id;
use super::open::{DbError, Result};
use super::project_slots::{is_project_slot, write_group_value};
use super::relation_overlay::{group_alias_rows, group_alias_values, group_relation, group_relations_touching};
use super::relations::{RELATION_COLUMNS, Relation, RelationOrigin, relation_from_row};
use super::schema::GROUP_MIGRATIONS;
use super::tx::begin_write;

pub const GROUP_ONLY: &str = "group data can only be changed from the group";
pub(crate) const MAX_NAME_CHARS: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EntrySource {
    Own,
    Group,
    Overridden,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveEntry {
    pub id: String,
    pub type_id: String,
    pub source: EntrySource,
    pub created_at: i64,
    pub updated_at: i64,
    pub handle: String,
    pub name: String,
    pub handle_sync: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ValueSource {
    Own,
    Group,
    Override,
    Project,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveValue {
    pub slot_id: String,
    pub value_json: String,
    pub source: ValueSource,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AliasOrigin {
    Own,
    Group,
    Project,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveAlias {
    pub id: String,
    pub text: String,
    pub is_primary: bool,
    pub origin: AliasOrigin,
    pub key: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AliasKind {
    Entry,
    Relation,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AliasOption {
    pub id: String,
    pub text: String,
    pub kind: AliasKind,
}

/// False when no group is attached. Errors when the attached group's schema is not the one this build expects.
pub fn group_available(conn: &Connection) -> Result<bool> {
    let mut stmt = conn.prepare("PRAGMA database_list")?;
    let names: Vec<String> = stmt
        .query_map([], |r| r.get(1))?
        .collect::<rusqlite::Result<_>>()?;
    if !names.iter().any(|n| n == "grp") {
        return Ok(false);
    }
    let found: i64 = conn.query_row("PRAGMA grp.user_version", [], |r| r.get(0))?;
    let supported = GROUP_MIGRATIONS.len() as i64;
    match found.cmp(&supported) {
        Ordering::Less => Err(DbError::Invalid("group file needs an upgrade".into())),
        Ordering::Greater => Err(DbError::NewerSchema { found, supported }),
        Ordering::Equal => Ok(true),
    }
}

/// The name as read: a group entry's project override first, then the `name` column, else the
/// primary alias, else the handle. Expects the entries table as `e`. `schema` is `main` or `grp`.
pub(crate) fn name_sql(schema: &str) -> String {
    let stored = format!(
        "CASE WHEN e.name <> '' THEN e.name ELSE COALESCE(
           (SELECT a.text FROM {schema}.entry_aliases a WHERE a.entry_id = e.id AND a.is_primary = 1),
           COALESCE(e.handle, '')) END"
    );
    if schema != "grp" {
        return stored;
    }
    format!(
        "COALESCE((SELECT o.name FROM main.entry_name_overrides o WHERE o.group_entry_id = e.id), {stored})"
    )
}

/// An entry row and its resolved name. The name is not part of `Entry`.
fn entry_row(r: &Row) -> rusqlite::Result<(Entry, String, bool)> {
    let entry = Entry {
        id: r.get(0)?,
        type_id: r.get(1)?,
        created_at: r.get(2)?,
        updated_at: r.get(3)?,
        handle: r.get(4)?,
    };
    Ok((entry, r.get(5)?, r.get(6)?))
}

fn raw_entry(conn: &Connection, schema: &str, id: &str) -> Result<Option<(Entry, String, bool)>> {
    Ok(conn
        .query_row(
            &format!(
                "SELECT e.id, e.type_id, e.created_at, e.updated_at, COALESCE(e.handle, ''), {name}, e.handle_sync
                 FROM {schema}.entries e WHERE e.id = ?1",
                name = name_sql(schema)
            ),
            [id],
            entry_row,
        )
        .optional()?)
}

fn list_raw(
    conn: &Connection,
    schema: &str,
    type_id: Option<&str>,
) -> Result<Vec<(Entry, String, bool)>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT e.id, e.type_id, e.created_at, e.updated_at, COALESCE(e.handle, ''), {name}, e.handle_sync
         FROM {schema}.entries e WHERE ?1 IS NULL OR e.type_id = ?1",
        name = name_sql(schema)
    ))?;
    let rows = stmt.query_map([type_id], entry_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// A group entry is `Overridden` when it has a value or name override.
fn group_entry_source(conn: &Connection, group_entry_id: &str) -> Result<EntrySource> {
    let touched: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM main.entry_value_overrides WHERE group_entry_id = ?1)
            OR EXISTS (SELECT 1 FROM main.entry_name_overrides WHERE group_entry_id = ?1)",
        [group_entry_id],
        |r| r.get(0),
    )?;
    Ok(if touched {
        EntrySource::Overridden
    } else {
        EntrySource::Group
    })
}

/// Group entries with a value or name override. One query for every group entry.
fn touched_group_entries(conn: &Connection) -> Result<HashSet<String>> {
    let mut stmt = conn.prepare(
        "SELECT group_entry_id FROM main.entry_value_overrides
         UNION SELECT group_entry_id FROM main.entry_name_overrides",
    )?;
    let ids = stmt.query_map([], |r| r.get(0))?;
    Ok(ids.collect::<rusqlite::Result<_>>()?)
}

fn to_effective(row: (Entry, String, bool), source: EntrySource) -> EffectiveEntry {
    let (entry, name, handle_sync) = row;
    EffectiveEntry {
        id: entry.id,
        type_id: entry.type_id,
        source,
        created_at: entry.created_at,
        updated_at: entry.updated_at,
        handle: entry.handle,
        name,
        handle_sync,
    }
}

/// The project's entries, then the group's when available, ordered by `created_at, id`.
pub fn list_effective_entries(
    conn: &Connection,
    type_id: Option<&str>,
) -> Result<Vec<EffectiveEntry>> {
    let mut out: Vec<EffectiveEntry> = list_raw(conn, "main", type_id)?
        .into_iter()
        .map(|e| to_effective(e, EntrySource::Own))
        .collect();
    if group_available(conn)? {
        let touched = touched_group_entries(conn)?;
        for row in list_raw(conn, "grp", type_id)? {
            let source = if touched.contains(&row.0.id) {
                EntrySource::Overridden
            } else {
                EntrySource::Group
            };
            out.push(to_effective(row, source));
        }
    }
    out.sort_by(|a, b| (a.created_at, &a.id).cmp(&(b.created_at, &b.id)));
    Ok(out)
}

/// Looks in the project first, then in the group.
pub fn get_effective_entry(conn: &Connection, id: &str) -> Result<EffectiveEntry> {
    if let Some(entry) = raw_entry(conn, "main", id)? {
        return Ok(to_effective(entry, EntrySource::Own));
    }
    if group_available(conn)? {
        if let Some(entry) = raw_entry(conn, "grp", id)? {
            let source = group_entry_source(conn, id)?;
            return Ok(to_effective(entry, source));
        }
    }
    Err(DbError::NotFound(format!("entry {id}")))
}

pub(crate) fn ensure_group_entry(conn: &Connection, group_entry_id: &str) -> Result<()> {
    let in_group = group_available(conn)? && raw_entry(conn, "grp", group_entry_id)?.is_some();
    if in_group {
        Ok(())
    } else {
        Err(DbError::NotFound(format!("group entry {group_entry_id}")))
    }
}

fn value_source(source: &str) -> ValueSource {
    match source {
        "override" => ValueSource::Override,
        "project" => ValueSource::Project,
        _ => ValueSource::Group,
    }
}

/// Own entries read their own values. Group entries apply the project's overrides and add
/// the project slot values (`project`) that live in the project file.
pub fn effective_values(conn: &Connection, entry_id: &str) -> Result<Vec<EffectiveValue>> {
    if get_effective_entry(conn, entry_id)?.source == EntrySource::Own {
        let mut stmt = conn.prepare(
            "SELECT slot_id, value_json FROM main.entry_values
             WHERE entry_id = ?1 ORDER BY slot_id",
        )?;
        let rows = stmt.query_map([entry_id], |r| {
            Ok(EffectiveValue {
                slot_id: r.get(0)?,
                value_json: r.get(1)?,
                source: ValueSource::Own,
            })
        })?;
        return Ok(rows.collect::<rusqlite::Result<_>>()?);
    }
    let mut stmt = conn.prepare(
        "SELECT g.slot_id,
                CASE WHEN o.slot_id IS NOT NULL THEN o.value_json ELSE g.value_json END,
                CASE WHEN o.slot_id IS NOT NULL THEN 'override' ELSE 'group' END
         FROM grp.entry_values g
         LEFT JOIN main.entry_value_overrides o
           ON o.group_entry_id = g.entry_id AND o.slot_id = g.slot_id
         WHERE g.entry_id = ?1
         UNION ALL
         SELECT o.slot_id, o.value_json, 'override'
         FROM main.entry_value_overrides o
         WHERE o.group_entry_id = ?1
           AND NOT EXISTS (
             SELECT 1 FROM grp.entry_values g
             WHERE g.entry_id = o.group_entry_id AND g.slot_id = o.slot_id
           )
         UNION ALL
         SELECT p.slot_id, p.value_json, 'project'
         FROM main.project_slot_values p
         WHERE p.group_entry_id = ?1
         ORDER BY 1",
    )?;
    let rows = stmt.query_map([entry_id], |r| {
        let source: String = r.get(2)?;
        Ok(EffectiveValue {
            slot_id: r.get(0)?,
            value_json: r.get(1)?,
            source: value_source(&source),
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// Upserts an override. `value_json` must be valid JSON. The group entry must exist.
/// A project slot id writes the project's value instead.
pub fn set_override(
    conn: &Connection,
    group_entry_id: &str,
    slot_id: &str,
    value_json: &str,
) -> Result<()> {
    serde_json::from_str::<serde_json::Value>(value_json)
        .map_err(|e| DbError::Invalid(format!("value_json: {e}")))?;
    let tx = begin_write(conn)?;
    ensure_group_entry(&tx, group_entry_id)?;
    if is_project_slot(&tx, slot_id)? {
        write_group_value(&tx, group_entry_id, slot_id, Some(value_json))?;
        return Ok(tx.commit()?);
    }
    tx.execute(
        "INSERT INTO main.entry_value_overrides (group_entry_id, slot_id, value_json)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(group_entry_id, slot_id) DO UPDATE SET value_json = excluded.value_json",
        params![group_entry_id, slot_id, value_json],
    )?;
    tx.commit()?;
    Ok(())
}

/// Deletes the override row, so the group value applies again. A missing row is fine.
pub fn revert_override(conn: &Connection, group_entry_id: &str, slot_id: &str) -> Result<()> {
    if is_project_slot(conn, slot_id)? {
        return write_group_value(conn, group_entry_id, slot_id, None);
    }
    conn.execute(
        "DELETE FROM main.entry_value_overrides WHERE group_entry_id = ?1 AND slot_id = ?2",
        params![group_entry_id, slot_id],
    )?;
    Ok(())
}

/// Sets the project's name for a group entry. The name is trimmed and NFC. The handle is not changed.
pub fn set_name_override(
    conn: &Connection,
    group_entry_id: &str,
    name: &str,
) -> Result<EffectiveEntry> {
    let name = normalize_nfc(name.trim());
    if name.is_empty() {
        return Err(DbError::Invalid("名稱不可為空 Name is empty".into()));
    }
    if name.chars().count() > MAX_NAME_CHARS {
        return Err(DbError::Invalid(format!(
            "name is longer than {MAX_NAME_CHARS} characters"
        )));
    }
    let tx = begin_write(conn)?;
    ensure_group_entry(&tx, group_entry_id)?;
    tx.execute(
        "INSERT INTO main.entry_name_overrides (group_entry_id, name) VALUES (?1, ?2)
         ON CONFLICT(group_entry_id) DO UPDATE SET name = excluded.name",
        params![group_entry_id, name],
    )?;
    let entry = get_effective_entry(&tx, group_entry_id)?;
    tx.commit()?;
    Ok(entry)
}

/// Deletes the project's name, so the group's name applies again. A missing row is fine.
pub fn clear_name_override(conn: &Connection, group_entry_id: &str) -> Result<EffectiveEntry> {
    let tx = begin_write(conn)?;
    ensure_group_entry(&tx, group_entry_id)?;
    tx.execute(
        "DELETE FROM main.entry_name_overrides WHERE group_entry_id = ?1",
        [group_entry_id],
    )?;
    let entry = get_effective_entry(&tx, group_entry_id)?;
    tx.commit()?;
    Ok(entry)
}

pub fn list_overrides(conn: &Connection, group_entry_id: &str) -> Result<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT slot_id FROM main.entry_value_overrides
         WHERE group_entry_id = ?1 ORDER BY slot_id",
    )?;
    let rows = stmt.query_map([group_entry_id], |r| r.get(0))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn alias_list(
    conn: &Connection,
    sql: &str,
    entry_id: &str,
    origin: AliasOrigin,
) -> Result<Vec<EffectiveAlias>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map([entry_id], |r| {
        Ok(EffectiveAlias {
            id: r.get(0)?,
            text: r.get(1)?,
            is_primary: r.get(2)?,
            origin,
            key: r.get(3)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// The primary alias only: the group's for group entries, the project's for own entries.
pub fn effective_aliases(conn: &Connection, entry_id: &str) -> Result<Vec<EffectiveAlias>> {
    if get_effective_entry(conn, entry_id)?.source == EntrySource::Own {
        return alias_list(
            conn,
            "SELECT id, text, is_primary, key FROM main.entry_aliases
             WHERE entry_id = ?1 AND is_primary = 1",
            entry_id,
            AliasOrigin::Own,
        );
    }
    alias_list(
        conn,
        "SELECT id, text, is_primary, key FROM grp.entry_aliases
         WHERE entry_id = ?1 AND is_primary = 1",
        entry_id,
        AliasOrigin::Group,
    )
}

fn touching_relations(
    conn: &Connection,
    schema: &str,
    entry_id: &str,
    origin: RelationOrigin,
) -> Result<Vec<Relation>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {RELATION_COLUMNS} FROM {schema}.relations
         WHERE source_entry_id = ?1 OR target_entry_id = ?1"
    ))?;
    let rows = stmt.query_map([entry_id], relation_from_row)?;
    let relations = rows.map(|row| row.map(|r| Relation { origin, ..r }));
    Ok(relations.collect::<rusqlite::Result<_>>()?)
}

/// The project's relations plus the group's, touching the entry. Group relations carry the
/// project overlay and are read-only unless the entry is inherited.
pub fn list_effective_relations(conn: &Connection, entry_id: &str) -> Result<Vec<Relation>> {
    let mut out = touching_relations(conn, "main", entry_id, RelationOrigin::Own)?;
    out.extend(group_relations_touching(conn, entry_id)?);
    out.sort_by(|a, b| (a.created_at, &a.id).cmp(&(b.created_at, &b.id)));
    Ok(out)
}

/// Same visibility rule as `relations::list_alias_options_for_entry`: source-side rows only on two-way
/// relations, target-side rows on any relation. Legacy source rows of one-way relations stay hidden.
fn relation_alias_options(
    conn: &Connection,
    schema: &str,
    entry_id: &str,
) -> Result<Vec<AliasOption>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT a.id, a.text FROM {schema}.relation_aliases a
         JOIN {schema}.relations r ON r.id = a.relation_id
         WHERE ((r.source_entry_id = ?1 AND r.bidirectional = 1 AND a.side = 'source')
            OR (r.target_entry_id = ?1 AND a.side = 'target'))
           AND r.alias_disabled = 0
         ORDER BY r.created_at, r.id, a.sort, a.id"
    ))?;
    let rows = stmt.query_map([entry_id], |r| {
        Ok(AliasOption {
            id: r.get(0)?,
            text: r.get(1)?,
            kind: AliasKind::Relation,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// Effective entry aliases, then relation aliases of relations sourced at the entry (project, then group).
pub fn alias_options(conn: &Connection, entry_id: &str) -> Result<Vec<AliasOption>> {
    let mut out: Vec<AliasOption> = effective_aliases(conn, entry_id)?
        .into_iter()
        .map(|a| AliasOption {
            id: a.id,
            text: a.text,
            kind: AliasKind::Entry,
        })
        .collect();
    out.extend(relation_alias_options(conn, "main", entry_id)?);
    out.extend(group_relation_alias_options(conn, entry_id)?);
    Ok(out)
}

/// Group relation values the entry can pick, with the overlay applied. Same visibility as the project's.
fn group_relation_alias_options(conn: &Connection, entry_id: &str) -> Result<Vec<AliasOption>> {
    let mut out = Vec::new();
    for relation in group_relations_touching(conn, entry_id)? {
        if !relation.aliases_enabled {
            continue;
        }
        let side = if relation.target_entry_id == entry_id {
            "target"
        } else if relation.bidirectional {
            "source"
        } else {
            continue;
        };
        for value in group_alias_values(conn, &relation.id, side)? {
            out.push(AliasOption {
                id: value.id,
                text: value.text,
                kind: AliasKind::Relation,
            });
        }
    }
    Ok(out)
}

/// Aliases of a relation from the project when it is a project relation, else from the group with
/// the overlay applied. Group relations that are tombstoned or absent give none.
pub fn list_effective_relation_aliases(
    conn: &Connection,
    relation_id: &str,
) -> Result<Vec<super::relations::RelationAlias>> {
    let own: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM main.relations WHERE id = ?1)",
        [relation_id],
        |r| r.get(0),
    )?;
    if !own {
        if group_relation(conn, relation_id)?.is_none() {
            return Ok(Vec::new());
        }
        return group_alias_rows(conn, relation_id);
    }
    let mut stmt = conn.prepare(
        "SELECT a.id, a.relation_id, a.text, a.sort, a.side FROM main.relation_aliases a
         WHERE a.relation_id = ?1
         ORDER BY a.side, a.sort, a.id",
    )?;
    let rows = stmt.query_map([relation_id], |r| {
        Ok(super::relations::RelationAlias {
            id: r.get(0)?,
            relation_id: r.get(1)?,
            text: r.get(2)?,
            sort: r.get(3)?,
            side: r.get(4)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::{create_entry, list_aliases, set_value};
    use crate::db::relations::{
        add_relation_alias, add_relation_alias_side, create_relation, create_relation_with,
        list_alias_options_for_entry, list_derived_aliases,
    };
    use crate::db::{
        GroupStatus, create_group, create_project, meta_get, open_group, open_project,
    };
    use rusqlite::types::Value;
    use std::path::{Path, PathBuf};

    /// Group with entry `ann` (primary alias "Ann"), slots s1 = "group" and s2 = 2,
    /// and relation ann -> bob with alias "師父". Returns `(path, group_id, ann_id)`.
    fn seeded_group(dir: &Path) -> (PathBuf, String, String) {
        let path = dir.join("group.db");
        let g = create_group(&path, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let ann = create_entry(&g, "t1", Some("Ann")).unwrap().id;
        let bob = create_entry(&g, "t1", Some("Bob")).unwrap().id;
        set_value(&g, &ann, "s1", "\"group\"").unwrap();
        set_value(&g, &ann, "s2", "2").unwrap();
        let rel = create_relation(&g, &ann, &bob, "師徒").unwrap();
        add_relation_alias(&g, &rel.id, "師父").unwrap();
        (path, gid, ann)
    }

    fn attached_project(dir: &Path, gid: &str, gpath: &Path) -> Connection {
        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", Some((gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        conn
    }

    fn plain_project(dir: &Path) -> Connection {
        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", None).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::None);
        conn
    }

    /// Every row of the group's data tables, as text.
    fn snapshot(path: &Path) -> Vec<String> {
        let conn = open_group(path).unwrap();
        let mut out = Vec::new();
        for sql in [
            "SELECT * FROM entries ORDER BY id",
            "SELECT * FROM entry_values ORDER BY entry_id, slot_id",
            "SELECT * FROM entry_aliases ORDER BY id",
            "SELECT * FROM relations ORDER BY id",
            "SELECT * FROM relation_aliases ORDER BY id",
        ] {
            let mut stmt = conn.prepare(sql).unwrap();
            let cols = stmt.column_count();
            let rows = stmt
                .query_map([], |r| {
                    (0..cols)
                        .map(|i| r.get::<_, Value>(i))
                        .collect::<rusqlite::Result<Vec<_>>>()
                })
                .unwrap();
            for row in rows {
                out.push(format!("{:?}", row.unwrap()));
            }
        }
        out
    }

    #[test]
    fn without_group_only_own_data_is_read() {
        let dir = tempfile::tempdir().unwrap();
        let conn = plain_project(dir.path());
        assert!(!group_available(&conn).unwrap());
        let own = create_entry(&conn, "t1", Some("Hero")).unwrap();
        set_value(&conn, &own.id, "s1", "1").unwrap();
        let listed = list_effective_entries(&conn, None).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].source, EntrySource::Own);
        assert_eq!(
            effective_values(&conn, &own.id).unwrap()[0].source,
            ValueSource::Own
        );
        assert_eq!(
            effective_aliases(&conn, &own.id).unwrap()[0].origin,
            AliasOrigin::Own
        );
        assert!(matches!(
            get_effective_entry(&conn, "missing"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn effective_name_reads_the_group_column_and_falls_back() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let conn = attached_project(dir.path(), &gid, &gpath);
        assert_eq!(get_effective_entry(&conn, &ann).unwrap().name, "Ann");
        let g = open_group(&gpath).unwrap();
        g.execute("UPDATE entries SET name = 'Renamed' WHERE id = ?1", [&ann])
            .unwrap();
        assert_eq!(get_effective_entry(&conn, &ann).unwrap().name, "Renamed");
        let listed = list_effective_entries(&conn, None).unwrap();
        assert!(listed.iter().any(|e| e.id == ann && e.name == "Renamed"));
        g.execute("UPDATE entries SET name = '' WHERE id = ?1", [&ann])
            .unwrap();
        assert_eq!(get_effective_entry(&conn, &ann).unwrap().name, "Ann");
    }

    fn raw_group_name(gpath: &Path, id: &str) -> String {
        let g = open_group(gpath).unwrap();
        g.query_row("SELECT name FROM entries WHERE id = ?1", [id], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn name_override_wins_on_every_read_and_clear_restores() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let conn = attached_project(dir.path(), &gid, &gpath);
        conn.execute_batch(&format!(
            "INSERT INTO manuscript_nodes (id, kind, title) VALUES ('sc1', 'scene', 'S');
             INSERT INTO mentions (id, scene_id, entry_id, alias_id, position) VALUES ('m1', 'sc1', '{ann}', NULL, 0);"
        ))
        .unwrap();
        let before = get_effective_entry(&conn, &ann).unwrap();
        let graph_before = crate::db::graph::graph_data(&conn).unwrap().version;

        let name = "Caf\u{e9}";
        let set = set_name_override(&conn, &ann, "  Cafe\u{301}  ").unwrap();
        assert_eq!(set.name, name);
        assert_eq!(set.handle, before.handle);
        assert_eq!(set.source, EntrySource::Overridden);
        assert!(list_effective_entries(&conn, None).unwrap().iter().any(|e| e.id == ann && e.name == name));
        assert_eq!(get_effective_entry(&conn, &ann).unwrap().name, name);
        assert_eq!(crate::db::summary::entry_names(&conn, std::slice::from_ref(&ann)).unwrap()[0].name, name);
        assert_eq!(crate::db::summary::entries_summary(&conn, None).unwrap().iter().find(|e| e.id == ann).unwrap().name, name);
        let graph = crate::db::graph::graph_data(&conn).unwrap();
        assert_eq!(graph.nodes.iter().find(|n| n.id == ann).unwrap().name, name);
        assert_ne!(graph.version, graph_before);
        let appearances = crate::db::manuscript::scene_appearances(&conn, "sc1").unwrap();
        assert_eq!(appearances[0].name.as_deref(), Some(name));

        set_name_override(&conn, &ann, "Second").unwrap();
        assert_ne!(crate::db::graph::graph_data(&conn).unwrap().version, graph.version);

        let cleared = clear_name_override(&conn, &ann).unwrap();
        assert_eq!((cleared.name.as_str(), cleared.source), ("Ann", EntrySource::Group));
        assert_eq!(cleared.handle, before.handle);
        assert!(clear_name_override(&conn, &ann).is_ok());
        assert_eq!(raw_group_name(&gpath, &ann), "Ann");
    }

    #[test]
    fn name_override_validates_and_only_targets_group_entries() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let conn = attached_project(dir.path(), &gid, &gpath);
        assert!(matches!(set_name_override(&conn, &ann, " \t "), Err(DbError::Invalid(_))));
        let too_long = "字".repeat(MAX_NAME_CHARS + 1);
        assert!(matches!(set_name_override(&conn, &ann, &too_long), Err(DbError::Invalid(_))));
        let at_limit = "字".repeat(MAX_NAME_CHARS);
        assert_eq!(set_name_override(&conn, &ann, &at_limit).unwrap().name, at_limit);
        assert!(matches!(set_name_override(&conn, "missing", "X"), Err(DbError::NotFound(_))));
        assert!(matches!(clear_name_override(&conn, "missing"), Err(DbError::NotFound(_))));
        let own = create_entry(&conn, "t1", Some("Mine")).unwrap();
        assert!(matches!(set_name_override(&conn, &own.id, "X"), Err(DbError::NotFound(_))));
        assert_eq!(raw_group_name(&gpath, &ann), "Ann");

        let plain_dir = tempfile::tempdir().unwrap();
        let plain = plain_project(plain_dir.path());
        assert!(matches!(set_name_override(&plain, &ann, "X"), Err(DbError::NotFound(_))));
    }

    #[test]
    fn group_values_fall_back_and_overrides_win() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let conn = attached_project(dir.path(), &gid, &gpath);
        assert!(group_available(&conn).unwrap());
        let value = |slot: &str| -> EffectiveValue {
            effective_values(&conn, &ann)
                .unwrap()
                .into_iter()
                .find(|v| v.slot_id == slot)
                .unwrap()
        };
        assert_eq!(value("s1").value_json, "\"group\"");
        assert_eq!(value("s1").source, ValueSource::Group);

        for overridden in ["null", "\"\""] {
            set_override(&conn, &ann, "s1", overridden).unwrap();
            assert_eq!(value("s1").value_json, overridden);
            assert_eq!(value("s1").source, ValueSource::Override);
            revert_override(&conn, &ann, "s1").unwrap();
            assert_eq!(value("s1").value_json, "\"group\"");
            assert_eq!(value("s1").source, ValueSource::Group);
        }

        set_override(&conn, &ann, "s9", "7").unwrap();
        assert_eq!(value("s9").source, ValueSource::Override);
        assert_eq!(list_overrides(&conn, &ann).unwrap(), vec!["s9".to_string()]);
        revert_override(&conn, &ann, "s9").unwrap();
        assert!(list_overrides(&conn, &ann).unwrap().is_empty());
        revert_override(&conn, &ann, "s9").unwrap();
    }

    #[test]
    fn entry_source_flips_between_group_and_overridden() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let conn = attached_project(dir.path(), &gid, &gpath);
        let source = |id: &str| get_effective_entry(&conn, id).unwrap().source;
        assert_eq!(source(&ann), EntrySource::Group);
        set_override(&conn, &ann, "s1", "1").unwrap();
        assert_eq!(source(&ann), EntrySource::Overridden);
        revert_override(&conn, &ann, "s1").unwrap();
        assert_eq!(source(&ann), EntrySource::Group);

        let own = create_entry(&conn, "t1", None).unwrap();
        let listed = list_effective_entries(&conn, None).unwrap();
        assert_eq!(listed.len(), 3);
        assert!(
            listed
                .iter()
                .any(|e| e.id == own.id && e.source == EntrySource::Own)
        );
        assert_eq!(list_effective_entries(&conn, Some("t1")).unwrap().len(), 3);
        assert!(
            list_effective_entries(&conn, Some("none"))
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn project_writes_never_touch_group_file() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let before = snapshot(&gpath);
        let conn = attached_project(dir.path(), &gid, &gpath);
        set_override(&conn, &ann, "s1", "1").unwrap();
        let own = create_entry(&conn, "t1", None).unwrap();
        create_relation(&conn, &ann, &own.id, "x").unwrap();
        revert_override(&conn, &ann, "s1").unwrap();
        assert_eq!(snapshot(&gpath), before);
    }

    #[test]
    fn override_on_unknown_entry_is_not_found_and_bad_json_is_invalid() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let conn = attached_project(dir.path(), &gid, &gpath);
        assert!(matches!(
            set_override(&conn, "missing", "s1", "1"),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            set_override(&conn, &ann, "s1", "{oops"),
            Err(DbError::Invalid(_))
        ));
        assert!(matches!(
            set_override(&conn, &ann, "s1", ""),
            Err(DbError::Invalid(_))
        ));
        assert!(list_overrides(&conn, &ann).unwrap().is_empty());
    }

    #[test]
    fn group_two_way_target_aliases_reach_the_target_end() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let g = open_group(&gpath).unwrap();
        let bob = list_entries_ids(&g)
            .into_iter()
            .find(|id| *id != ann)
            .unwrap();
        let two_way = create_relation_with(&g, &ann, &bob, "友人", true).unwrap();
        add_relation_alias(&g, &two_way.id, "老友").unwrap();
        add_relation_alias_side(&g, &two_way.id, "target", "舊友").unwrap();
        drop(g);
        let conn = attached_project(dir.path(), &gid, &gpath);

        let texts = |entry: &str| -> Vec<String> {
            alias_options(&conn, entry)
                .unwrap()
                .into_iter()
                .filter(|o| o.kind == AliasKind::Relation)
                .map(|o| o.text)
                .collect()
        };
        assert!(texts(&ann).contains(&"老友".to_string()));
        assert!(!texts(&ann).contains(&"舊友".to_string()));
        assert!(texts(&bob).contains(&"舊友".to_string()));
        assert!(!texts(&bob).contains(&"老友".to_string()));
        let target_alias = list_effective_relation_aliases(&conn, &two_way.id)
            .unwrap()
            .into_iter()
            .find(|a| a.side == "target")
            .unwrap();
        assert_eq!(target_alias.text, "舊友");
    }

    fn list_entries_ids(conn: &Connection) -> Vec<String> {
        let mut stmt = conn.prepare("SELECT id FROM entries ORDER BY id").unwrap();
        stmt.query_map([], |r| r.get(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    #[test]
    fn effective_relations_tag_their_origin() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let group_rel = group_relation_id(&gpath);
        let conn = attached_project(dir.path(), &gid, &gpath);
        let own = create_relation(&conn, &ann, "p-entry", "弟子").unwrap();

        let rels = list_effective_relations(&conn, &ann).unwrap();
        assert_eq!(rels.len(), 2);
        let origin_of = |id: &str| rels.iter().find(|r| r.id == id).unwrap().origin;
        assert_eq!(origin_of(&group_rel), RelationOrigin::Group);
        assert_eq!(origin_of(&own.id), RelationOrigin::Own);
    }

    #[test]
    fn project_relation_to_group_entry_derives_alias_on_group_entry() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let bob: String = open_group(&gpath)
            .unwrap()
            .query_row("SELECT target_entry_id FROM relations", [], |r| r.get(0))
            .unwrap();
        let conn = attached_project(dir.path(), &gid, &gpath);
        let hero = create_entry(&conn, "t1", Some("Hero")).unwrap().id;
        let own = create_relation(&conn, &hero, &ann, "弟子").unwrap();

        let derived = list_derived_aliases(&conn, &ann).unwrap();
        let hero_handle = get_effective_entry(&conn, &hero).unwrap().handle;
        assert_eq!(derived.len(), 1);
        assert_eq!(derived[0].key, format!("弟子:{hero_handle}"));
        assert_eq!(derived[0].relation_id, own.id);
        assert_eq!(derived[0].other_entry_id, hero);

        let group_rel = group_relation_id(&gpath);
        let g = open_group(&gpath).unwrap();
        add_relation_alias_side(&g, &group_rel, "target", "徒弟甲").unwrap();
        drop(g);
        let on_bob = list_derived_aliases(&conn, &bob).unwrap();
        assert_eq!(on_bob.len(), 1);
        assert_eq!(on_bob[0].values[0].text, "徒弟甲");
        assert_eq!(on_bob[0].relation_id, group_rel);
    }

    #[test]
    fn plain_project_and_group_session_only_list_own_origins() {
        let dir = tempfile::tempdir().unwrap();
        let conn = plain_project(dir.path());
        create_relation(&conn, "a", "b", "x").unwrap();
        let rels = list_effective_relations(&conn, "a").unwrap();
        assert_eq!(rels.len(), 1);
        assert_eq!(rels[0].origin, RelationOrigin::Own);

        let gdir = tempfile::tempdir().unwrap();
        let (gpath, _gid, ann) = seeded_group(gdir.path());
        let group = open_group(&gpath).unwrap();
        let rels = list_effective_relations(&group, &ann).unwrap();
        assert_eq!(rels.len(), 1);
        assert!(rels.iter().all(|r| r.origin == RelationOrigin::Own));
    }

    #[test]
    fn alias_options_merge_entry_and_relation_aliases_from_both_files() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let conn = attached_project(dir.path(), &gid, &gpath);
        let own_rel = create_relation_with(&conn, &ann, "p-entry", "弟子", true).unwrap();
        add_relation_alias(&conn, &own_rel.id, "徒弟").unwrap();
        let inbound = create_relation(&conn, "p-entry", &ann, "y").unwrap();
        add_relation_alias_side(&conn, &inbound.id, "target", "門人").unwrap();

        let pairs: Vec<(String, AliasKind)> = alias_options(&conn, &ann)
            .unwrap()
            .into_iter()
            .map(|o| (o.text, o.kind))
            .collect();
        assert_eq!(pairs.len(), 3);
        for (text, kind) in [
            ("Ann", AliasKind::Entry),
            ("徒弟", AliasKind::Relation),
            ("門人", AliasKind::Relation),
        ] {
            assert!(pairs.contains(&(text.to_string(), kind)));
        }
        assert!(!pairs.iter().any(|(text, _)| text == "師父"));
        assert_eq!(list_effective_relations(&conn, &ann).unwrap().len(), 3);
    }

    /// Relation alias texts at `entry`, as options from the attached-group path and the plain path.
    fn relation_option_texts(conn: &Connection, entry: &str) -> Vec<String> {
        alias_options(conn, entry)
            .unwrap()
            .into_iter()
            .filter(|o| o.kind == AliasKind::Relation)
            .map(|o| o.text)
            .collect()
    }

    /// Seeds `a -> b` (one-way, legacy source "舊稱", target "師父") and `a <-> c` (two-way, "老友" / "舊友").
    fn seed_relation_scenario(conn: &Connection) -> [String; 3] {
        let a = create_entry(conn, "t1", Some("甲")).unwrap().id;
        let b = create_entry(conn, "t1", Some("乙")).unwrap().id;
        let c = create_entry(conn, "t1", Some("丙")).unwrap().id;
        let one_way = create_relation(conn, &a, &b, "師徒").unwrap();
        add_relation_alias(conn, &one_way.id, "舊稱").unwrap();
        add_relation_alias_side(conn, &one_way.id, "target", "師父").unwrap();
        let two_way = create_relation_with(conn, &a, &c, "友人", true).unwrap();
        add_relation_alias(conn, &two_way.id, "老友").unwrap();
        add_relation_alias_side(conn, &two_way.id, "target", "舊友").unwrap();
        [a, b, c]
    }

    #[test]
    fn attached_and_plain_projects_give_identical_relation_options() {
        let plain_dir = tempfile::tempdir().unwrap();
        let plain = plain_project(plain_dir.path());
        let [a, b, c] = seed_relation_scenario(&plain);
        let gdir = tempfile::tempdir().unwrap();
        let (gpath, gid, _) = seeded_group(gdir.path());
        let attached = attached_project(gdir.path(), &gid, &gpath);
        let [a2, b2, c2] = seed_relation_scenario(&attached);

        for (entry, entry2, text) in [(&a, &a2, "老友"), (&b, &b2, "師父"), (&c, &c2, "舊友")]
        {
            assert_eq!(relation_option_texts(&plain, entry), [text], "plain");
            assert_eq!(relation_option_texts(&attached, entry2), [text], "attached");
            let picker: Vec<String> = list_alias_options_for_entry(&plain, entry)
                .unwrap()
                .into_iter()
                .map(|a| a.text)
                .collect();
            assert_eq!(picker, [text], "picker");
        }
    }

    #[test]
    fn group_relations_follow_the_same_rule_through_project() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let g = open_group(&gpath).unwrap();
        let bob: String = g
            .query_row("SELECT target_entry_id FROM relations", [], |r| r.get(0))
            .unwrap();
        let carol = create_entry(&g, "t1", Some("Carol")).unwrap().id;
        let two_way = create_relation_with(&g, &ann, &carol, "友", true).unwrap();
        add_relation_alias(&g, &two_way.id, "老友").unwrap();
        add_relation_alias_side(&g, &two_way.id, "target", "舊友").unwrap();
        add_relation_alias_side(&g, &group_relation_id(&gpath), "target", "徒弟甲").unwrap();
        drop(g);
        let conn = attached_project(dir.path(), &gid, &gpath);

        assert_eq!(relation_option_texts(&conn, &ann), ["老友"]);
        assert_eq!(relation_option_texts(&conn, &carol), ["舊友"]);
        assert_eq!(relation_option_texts(&conn, &bob), ["徒弟甲"]);
    }

    #[test]
    fn missing_group_file_keeps_own_data_and_group_ids_are_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let gone = dir.path().join("gone.db");
        let ppath = dir.path().join("project.db");
        drop(create_project(&ppath, "P", Some(("gid", gone.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Unavailable);
        assert!(!group_available(&conn).unwrap());

        let own = create_entry(&conn, "t1", Some("Hero")).unwrap();
        assert_eq!(list_effective_entries(&conn, None).unwrap().len(), 1);
        assert_eq!(effective_aliases(&conn, &own.id).unwrap().len(), 1);
        assert!(matches!(
            get_effective_entry(&conn, "g-id"),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            effective_values(&conn, "g-id"),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            set_override(&conn, "g-id", "s1", "1"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn newer_group_schema_is_reported() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, _) = seeded_group(dir.path());
        let g = open_group(&gpath).unwrap();
        g.execute_batch("PRAGMA user_version = 99").unwrap();
        drop(g);
        let conn = attached_project(dir.path(), &gid, &gpath);
        assert!(matches!(
            group_available(&conn),
            Err(DbError::NewerSchema { found: 99, supported })
                if supported == crate::db::schema::GROUP_MIGRATIONS.len() as i64
        ));
    }

    #[test]
    fn outdated_group_file_asks_for_an_upgrade() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, _) = seeded_group(dir.path());
        Connection::open(&gpath)
            .unwrap()
            .execute_batch("PRAGMA user_version = 1")
            .unwrap();
        let conn = attached_project(dir.path(), &gid, &gpath);
        assert!(matches!(group_available(&conn), Err(DbError::Invalid(_))));
    }

    fn group_relation_id(gpath: &Path) -> String {
        open_group(gpath)
            .unwrap()
            .query_row("SELECT id FROM relations", [], |r| r.get(0))
            .unwrap()
    }

    fn alias_texts(conn: &Connection, relation_id: &str) -> Vec<String> {
        list_effective_relation_aliases(conn, relation_id)
            .unwrap()
            .into_iter()
            .map(|a| a.text)
            .collect()
    }

    #[test]
    fn own_relation_aliases_are_listed_in_order() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, ann) = seeded_group(dir.path());
        let conn = attached_project(dir.path(), &gid, &gpath);
        let hero = create_entry(&conn, "t1", Some("Hero")).unwrap().id;
        let rel = create_relation(&conn, &ann, &hero, "弟子").unwrap();
        add_relation_alias(&conn, &rel.id, "徒弟").unwrap();
        add_relation_alias(&conn, &rel.id, "門人").unwrap();
        assert_eq!(alias_texts(&conn, &rel.id), vec!["徒弟", "門人"]);
    }

    #[test]
    fn group_relation_aliases_are_seen_through_project() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid, _) = seeded_group(dir.path());
        let group_rel = group_relation_id(&gpath);
        add_relation_alias(&open_group(&gpath).unwrap(), &group_rel, "老師").unwrap();
        let conn = attached_project(dir.path(), &gid, &gpath);
        assert_eq!(alias_texts(&conn, &group_rel), vec!["師父", "老師"]);
        assert!(alias_texts(&conn, "missing").is_empty());
    }

    #[test]
    fn without_group_only_own_relation_aliases_are_listed() {
        let dir = tempfile::tempdir().unwrap();
        let conn = plain_project(dir.path());
        let a = create_entry(&conn, "t1", Some("甲")).unwrap().id;
        let b = create_entry(&conn, "t1", Some("乙")).unwrap().id;
        let rel = create_relation(&conn, &a, &b, "友人").unwrap();
        add_relation_alias(&conn, &rel.id, "老友").unwrap();
        assert_eq!(alias_texts(&conn, &rel.id), vec!["老友"]);
        assert!(alias_texts(&conn, "g-rel").is_empty());
    }

    #[test]
    fn missing_group_file_lists_own_relation_aliases_only() {
        let dir = tempfile::tempdir().unwrap();
        let gone = dir.path().join("gone.db");
        let ppath = dir.path().join("project.db");
        drop(create_project(&ppath, "P", Some(("gid", gone.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Unavailable);
        let a = create_entry(&conn, "t1", Some("甲")).unwrap().id;
        let b = create_entry(&conn, "t1", Some("乙")).unwrap().id;
        let rel = create_relation(&conn, &a, &b, "友人").unwrap();
        add_relation_alias(&conn, &rel.id, "老友").unwrap();
        assert_eq!(alias_texts(&conn, &rel.id), vec!["老友"]);
        assert!(alias_texts(&conn, "g-rel").is_empty());
    }
}
