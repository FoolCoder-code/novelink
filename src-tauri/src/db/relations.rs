//! Relations and relation aliases.

use std::collections::BTreeMap;

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use super::effective_entries::{get_effective_entry, group_available, list_effective_relations};
use super::entries::table_exists;
use super::handle::has_forbidden_char;
use super::ids;
use super::open::{DbError, Result};
use super::relation_overlay::{GROUP_RELATION_VIEW, group_alias_values};
use super::tx::begin_write;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RelationOrigin {
    #[default]
    Own,
    Group,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Relation {
    pub id: String,
    pub source_entry_id: String,
    pub target_entry_id: String,
    pub kind: String,
    pub created_at: i64,
    /// A two-way relation joins its entries in both directions. The pair counts as unordered.
    pub bidirectional: bool,
    /// False hides the relation's alias values from new links. Mentions that use them still resolve.
    pub aliases_enabled: bool,
    #[serde(default)]
    pub origin: RelationOrigin,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationAlias {
    pub id: String,
    pub relation_id: String,
    pub text: String,
    pub sort: i64,
    /// `source` holds the values of a two-way relation's source end. `target` holds the target end's.
    /// A one-way relation's source rows are legacy and not derived.
    pub side: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AliasValue {
    pub id: String,
    pub text: String,
    pub sort: i64,
}

/// An alias an entry gets from a relation. Its key is `<head>:<other handle>`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DerivedAlias {
    pub key: String,
    pub relation_id: String,
    /// The end the entry holds: `source` for a two-way relation's source, else `target`.
    pub side: String,
    pub other_entry_id: String,
    pub other_handle: String,
    pub head: String,
    pub values: Vec<AliasValue>,
    /// Ids of `values`, in the same order.
    pub value_ids: Vec<String>,
    /// False when a relation it comes from has its aliases off. Candidates leave these out.
    pub aliases_enabled: bool,
}

pub(super) const RELATION_COLUMNS: &str =
    "id, source_entry_id, target_entry_id, kind, created_at, bidirectional, alias_disabled";
const ALIAS_COLUMNS: &str = "id, relation_id, text, sort, side";
const SOURCE: &str = "source";
const TARGET: &str = "target";
const DUPLICATE: &str = "此關係已存在 (this relation already exists)";

pub(super) fn relation_from_row(row: &Row) -> rusqlite::Result<Relation> {
    Ok(Relation {
        id: row.get(0)?,
        source_entry_id: row.get(1)?,
        target_entry_id: row.get(2)?,
        kind: row.get(3)?,
        created_at: row.get(4)?,
        bidirectional: row.get(5)?,
        aliases_enabled: !row.get::<_, bool>(6)?,
        origin: RelationOrigin::Own,
    })
}

fn alias_from_row(row: &Row) -> rusqlite::Result<RelationAlias> {
    Ok(RelationAlias {
        id: row.get(0)?,
        relation_id: row.get(1)?,
        text: row.get(2)?,
        sort: row.get(3)?,
        side: row.get(4)?,
    })
}

pub(super) fn clean(value: &str, what: &str) -> Result<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(DbError::Invalid(format!("{what} must not be empty")));
    }
    Ok(trimmed.to_string())
}

/// A kind is the head of derived keys, so it may not hold reserved characters.
pub(super) fn clean_kind(value: &str) -> Result<String> {
    let kind = clean(value, "kind")?;
    if has_forbidden_char(&kind) {
        return Err(DbError::Invalid(
            "關係種類含有不允許的字元 (kind has a forbidden character)".into(),
        ));
    }
    Ok(kind)
}

/// True when a relation of `kind` already joins the two entries in the same direction, or in the
/// reverse direction while either side is two-way. `except_id` skips the relation being changed.
fn pair_taken(
    conn: &Connection,
    source: &str,
    target: &str,
    kind: &str,
    bidirectional: bool,
    except_id: Option<&str>,
) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS (
           SELECT 1 FROM relations
           WHERE id IS NOT ?5 AND kind = ?3 AND (
             (source_entry_id = ?1 AND target_entry_id = ?2)
             OR (source_entry_id = ?2 AND target_entry_id = ?1 AND (bidirectional = 1 OR ?4 = 1))
           )
         )",
        params![source, target, kind, bidirectional, except_id],
        |r| r.get(0),
    )?)
}

pub fn create_relation(
    conn: &Connection,
    source_entry_id: &str,
    target_entry_id: &str,
    kind: &str,
) -> Result<Relation> {
    create_relation_with(conn, source_entry_id, target_entry_id, kind, false)
}

pub fn create_relation_with(
    conn: &Connection,
    source_entry_id: &str,
    target_entry_id: &str,
    kind: &str,
    bidirectional: bool,
) -> Result<Relation> {
    let kind = clean_kind(kind)?;
    if source_entry_id == target_entry_id {
        return Err(DbError::Invalid(
            "a relation must connect two different entries".into(),
        ));
    }
    let tx = begin_write(conn)?;
    if pair_taken(
        &tx,
        source_entry_id,
        target_entry_id,
        &kind,
        bidirectional,
        None,
    )? {
        return Err(DbError::Invalid(DUPLICATE.into()));
    }
    let relation = Relation {
        id: ids::new_id(),
        source_entry_id: source_entry_id.to_string(),
        target_entry_id: target_entry_id.to_string(),
        kind,
        created_at: ids::now_ms(),
        bidirectional,
        aliases_enabled: true,
        origin: RelationOrigin::Own,
    };
    tx.execute(
        "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at, bidirectional)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            relation.id,
            relation.source_entry_id,
            relation.target_entry_id,
            relation.kind,
            relation.created_at,
            relation.bidirectional
        ],
    )?;
    tx.commit()?;
    Ok(relation)
}

/// Switches a relation between directed and two-way. Its aliases are kept either way.
pub fn set_relation_bidirectional(
    conn: &Connection,
    id: &str,
    bidirectional: bool,
) -> Result<Relation> {
    let tx = begin_write(conn)?;
    let current = get_relation(&tx, id)?;
    if bidirectional
        && pair_taken(
            &tx,
            &current.source_entry_id,
            &current.target_entry_id,
            &current.kind,
            true,
            Some(id),
        )?
    {
        return Err(DbError::Invalid(DUPLICATE.into()));
    }
    tx.execute(
        "UPDATE relations SET bidirectional = ?2 WHERE id = ?1",
        params![id, bidirectional],
    )?;
    let updated = get_relation(&tx, id)?;
    tx.commit()?;
    Ok(updated)
}

/// Shows or hides a relation's alias values. The values stay in the file.
/// Only the end that holds aliases may switch them off. The other end is refused.
pub fn set_relation_aliases_enabled(
    conn: &Connection,
    entry_id: &str,
    id: &str,
    enabled: bool,
) -> Result<Relation> {
    let tx = begin_write(conn)?;
    ensure_holds_aliases(&get_relation(&tx, id)?, entry_id)?;
    tx.execute(
        "UPDATE relations SET alias_disabled = ?2 WHERE id = ?1",
        params![id, !enabled],
    )?;
    let updated = get_relation(&tx, id)?;
    tx.commit()?;
    Ok(updated)
}

pub fn get_relation(conn: &Connection, id: &str) -> Result<Relation> {
    conn.query_row(
        &format!("SELECT {RELATION_COLUMNS} FROM relations WHERE id = ?1"),
        [id],
        relation_from_row,
    )
    .optional()?
    .ok_or_else(|| DbError::NotFound(format!("relation {id}")))
}

/// Relations where the entry is either the source or the target, oldest first.
pub fn list_relations_for_entry(conn: &Connection, entry_id: &str) -> Result<Vec<Relation>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {RELATION_COLUMNS} FROM relations
         WHERE source_entry_id = ?1 OR target_entry_id = ?1
         ORDER BY created_at, id"
    ))?;
    let rows = stmt.query_map([entry_id], relation_from_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub fn update_relation_kind(conn: &Connection, id: &str, kind: &str) -> Result<Relation> {
    let kind = clean_kind(kind)?;
    let tx = begin_write(conn)?;
    let current = get_relation(&tx, id)?;
    if pair_taken(
        &tx,
        &current.source_entry_id,
        &current.target_entry_id,
        &kind,
        current.bidirectional,
        Some(id),
    )? {
        return Err(DbError::Invalid(DUPLICATE.into()));
    }
    tx.execute(
        "UPDATE relations SET kind = ?2 WHERE id = ?1",
        params![id, kind],
    )?;
    let updated = get_relation(&tx, id)?;
    tx.commit()?;
    Ok(updated)
}

/// Deletes the relation; its aliases go with it, and mentions on those aliases are unlinked.
pub fn delete_relation(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    get_relation(&tx, id)?;
    remove_relation_in(&tx, id)?;
    tx.commit()?;
    Ok(())
}

/// Unlinks mentions on the relation's aliases, then deletes the aliases and the relation.
/// Call inside a write transaction. Project files only hold mentions; group files skip them.
pub(crate) fn remove_relation_in(tx: &Connection, id: &str) -> Result<()> {
    if table_exists(tx, "mentions")? {
        tx.execute(
            "UPDATE mentions SET alias_id = NULL WHERE alias_id IN (
               SELECT id FROM main.relation_aliases WHERE relation_id = ?1)",
            [id],
        )?;
    }
    tx.execute("DELETE FROM main.relation_aliases WHERE relation_id = ?1", [id])?;
    tx.execute("DELETE FROM main.relations WHERE id = ?1", [id])?;
    Ok(())
}

/// Appends a source-side alias. See `add_relation_alias_side`.
pub fn add_relation_alias(
    conn: &Connection,
    relation_id: &str,
    text: &str,
) -> Result<RelationAlias> {
    add_relation_alias_side(conn, relation_id, SOURCE, text)
}

/// Appends a value to one end of a relation. The text must be unique per relation and side.
pub fn add_relation_alias_side(
    conn: &Connection,
    relation_id: &str,
    side: &str,
    text: &str,
) -> Result<RelationAlias> {
    check_side(side)?;
    let text = clean(text, "alias")?;
    let tx = begin_write(conn)?;
    get_relation(&tx, relation_id)?;
    let alias = insert_alias(&tx, relation_id, side, text)?;
    tx.commit()?;
    Ok(alias)
}

/// Like `add_relation_alias_side`, but refuses a side the relation does not edit.
/// A one-way relation takes target values only. Its source rows are legacy and read-only.
pub fn add_editable_relation_alias(
    conn: &Connection,
    relation_id: &str,
    side: &str,
    text: &str,
) -> Result<RelationAlias> {
    check_side(side)?;
    let text = clean(text, "alias")?;
    let tx = begin_write(conn)?;
    ensure_side_writable(&get_relation(&tx, relation_id)?, side)?;
    let alias = insert_alias(&tx, relation_id, side, text)?;
    tx.commit()?;
    Ok(alias)
}

fn insert_alias(
    conn: &Connection,
    relation_id: &str,
    side: &str,
    text: String,
) -> Result<RelationAlias> {
    ensure_alias_text_free(conn, relation_id, side, &text, None)?;
    let alias = RelationAlias {
        id: ids::new_id(),
        relation_id: relation_id.to_string(),
        text,
        sort: conn.query_row(
            "SELECT COALESCE(MAX(sort) + 1, 0) FROM relation_aliases
             WHERE relation_id = ?1 AND side = ?2",
            params![relation_id, side],
            |r| r.get(0),
        )?,
        side: side.to_string(),
    };
    conn.execute(
        "INSERT INTO relation_aliases (id, relation_id, text, sort, side) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![alias.id, alias.relation_id, alias.text, alias.sort, alias.side],
    )?;
    Ok(alias)
}

pub fn list_relation_aliases(conn: &Connection, relation_id: &str) -> Result<Vec<RelationAlias>> {
    let mut stmt = conn.prepare(
        "SELECT id, relation_id, text, sort, side FROM relation_aliases
         WHERE relation_id = ?1
         ORDER BY side, sort, id",
    )?;
    let rows = stmt.query_map([relation_id], alias_from_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn alias_values(
    conn: &Connection,
    schema: &str,
    relation_id: &str,
    side: &str,
) -> Result<Vec<AliasValue>> {
    if schema == "grp" {
        return Ok(group_alias_values(conn, relation_id, side)?
            .into_iter()
            .map(|a| AliasValue {
                id: a.id,
                text: a.text,
                sort: a.sort,
            })
            .collect());
    }
    let mut stmt = conn.prepare(&format!(
        "SELECT id, text, sort FROM {schema}.relation_aliases
         WHERE relation_id = ?1 AND side = ?2 ORDER BY sort, id"
    ))?;
    let rows = stmt.query_map(params![relation_id, side], |r| {
        Ok(AliasValue {
            id: r.get(0)?,
            text: r.get(1)?,
            sort: r.get(2)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// The side whose values an entry holds on a relation, or `None` when it holds none.
/// A one-way relation's target holds values. Both ends of a two-way relation do.
pub(super) const ONE_WAY_SOURCE: &str =
    "這一側不可編輯 (this side is read-only for a one-way relation)";

pub(super) fn ensure_holds_aliases(relation: &Relation, entry_id: &str) -> Result<()> {
    if holding_side(relation, entry_id).is_none() {
        return Err(DbError::Invalid(ONE_WAY_SOURCE.into()));
    }
    Ok(())
}

pub fn holding_side(relation: &Relation, entry_id: &str) -> Option<&'static str> {
    if relation.target_entry_id == entry_id {
        Some(TARGET)
    } else if relation.source_entry_id == entry_id && relation.bidirectional {
        Some(SOURCE)
    } else {
        None
    }
}

/// Aliases an entry derives from its relations, sorted by key. Each relation pointing at the entry
/// gives one; both ends of a two-way relation give one. Keys stay unique per entry.
pub fn list_derived_aliases(conn: &Connection, entry_id: &str) -> Result<Vec<DerivedAlias>> {
    let mut by_key: BTreeMap<String, DerivedAlias> = BTreeMap::new();
    for source in list_alias_sources(conn, entry_id)? {
        let value_ids: Vec<String> = source.values.iter().map(|v| v.id.clone()).collect();
        match by_key.get_mut(&source.key) {
            Some(alias) => {
                alias.values.extend(source.values);
                alias.value_ids.extend(value_ids);
                alias.aliases_enabled &= source.aliases_enabled;
            }
            None => {
                by_key.insert(
                    source.key.clone(),
                    DerivedAlias {
                        key: source.key,
                        relation_id: source.relation_id,
                        side: source.side,
                        other_entry_id: source.other_entry_id,
                        other_handle: source.other_handle,
                        head: source.head,
                        values: source.values,
                        value_ids,
                        aliases_enabled: source.aliases_enabled,
                    },
                );
            }
        }
    }
    Ok(by_key.into_values().collect())
}

/// One relation's contribution to an entry's derived aliases, before values are merged by key.
#[derive(Debug, Clone, PartialEq)]
pub struct AliasSource {
    pub relation_id: String,
    pub key: String,
    pub head: String,
    pub side: String,
    pub other_entry_id: String,
    pub other_handle: String,
    pub values: Vec<AliasValue>,
    pub aliases_enabled: bool,
}

/// Per-relation alias sources of an entry, in the order `list_derived_aliases` merges them.
pub fn list_alias_sources(conn: &Connection, entry_id: &str) -> Result<Vec<AliasSource>> {
    let mut sources = Vec::new();
    for relation in list_effective_relations(conn, entry_id)? {
        let Some(side) = holding_side(&relation, entry_id) else {
            continue;
        };
        let other_id = if side == TARGET {
            relation.source_entry_id.clone()
        } else {
            relation.target_entry_id.clone()
        };
        let other = match get_effective_entry(conn, &other_id) {
            Ok(entry) => entry,
            Err(DbError::NotFound(_)) => continue,
            Err(e) => return Err(e),
        };
        let schema = match relation.origin {
            RelationOrigin::Own => "main",
            RelationOrigin::Group => "grp",
        };
        sources.push(AliasSource {
            aliases_enabled: relation.aliases_enabled,
            key: format!("{}:{}", relation.kind, other.handle),
            relation_id: relation.id.clone(),
            head: relation.kind.clone(),
            side: side.to_string(),
            other_entry_id: other_id,
            other_handle: other.handle.clone(),
            values: alias_values(conn, schema, &relation.id, side)?,
        });
    }
    Ok(sources)
}

/// Counts relation kinds that are empty or hold a reserved character. Kinds are not rewritten.
pub fn count_invalid_kinds(conn: &Connection) -> Result<i64> {
    let mut stmt = conn.prepare("SELECT kind FROM relations")?;
    let kinds = stmt.query_map([], |r| r.get::<_, String>(0))?;
    let mut count = 0;
    for kind in kinds {
        let kind = kind?;
        if kind.trim().is_empty() || has_forbidden_char(&kind) {
            count += 1;
        }
    }
    Ok(count)
}

pub fn rename_relation_alias(conn: &Connection, id: &str, text: &str) -> Result<RelationAlias> {
    let text = clean(text, "alias")?;
    let tx = begin_write(conn)?;
    let updated = rename_in(&tx, id, &text)?;
    tx.commit()?;
    Ok(updated)
}

/// Like `rename_relation_alias`, but refuses a side the relation does not edit.
pub fn rename_editable_relation_alias(
    conn: &Connection,
    id: &str,
    text: &str,
) -> Result<RelationAlias> {
    let text = clean(text, "alias")?;
    let tx = begin_write(conn)?;
    let current = get_relation_alias(&tx, id)?;
    ensure_side_writable(&get_relation(&tx, &current.relation_id)?, &current.side)?;
    let updated = rename_in(&tx, id, &text)?;
    tx.commit()?;
    Ok(updated)
}

fn rename_in(conn: &Connection, id: &str, text: &str) -> Result<RelationAlias> {
    let current = get_relation_alias(conn, id)?;
    ensure_alias_text_free(conn, &current.relation_id, &current.side, text, Some(id))?;
    conn.execute(
        "UPDATE relation_aliases SET text = ?2 WHERE id = ?1",
        params![id, text],
    )?;
    get_relation_alias(conn, id)
}

pub fn delete_relation_alias(conn: &Connection, id: &str) -> Result<()> {
    if conn.execute("DELETE FROM relation_aliases WHERE id = ?1", [id])? == 0 {
        return Err(DbError::NotFound(format!("relation alias {id}")));
    }
    Ok(())
}

/// Like `delete_relation_alias`, but refuses a side the relation does not edit.
pub fn delete_editable_relation_alias(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    let current = get_relation_alias(&tx, id)?;
    ensure_side_writable(&get_relation(&tx, &current.relation_id)?, &current.side)?;
    tx.execute("DELETE FROM relation_aliases WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

/// Source-side values of two-way relations sourced at the entry, plus target-side values of
/// relations targeting it. Used by the alias picker. Legacy source rows of one-way relations are skipped.
pub fn list_alias_options_for_entry(
    conn: &Connection,
    entry_id: &str,
) -> Result<Vec<RelationAlias>> {
    let mut stmt = conn.prepare(
        "SELECT a.id, a.relation_id, a.text, a.sort, a.side
         FROM relation_aliases a
         JOIN relations r ON r.id = a.relation_id
         WHERE ((r.source_entry_id = ?1 AND r.bidirectional = 1 AND a.side = 'source')
            OR (r.target_entry_id = ?1 AND a.side = 'target'))
           AND r.alias_disabled = 0
         ORDER BY r.created_at, r.id, a.sort, a.id",
    )?;
    let rows = stmt.query_map([entry_id], alias_from_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn get_relation_alias(conn: &Connection, id: &str) -> Result<RelationAlias> {
    conn.query_row(
        &format!("SELECT {ALIAS_COLUMNS} FROM relation_aliases WHERE id = ?1"),
        [id],
        alias_from_row,
    )
    .optional()?
    .ok_or_else(|| DbError::NotFound(format!("relation alias {id}")))
}

/// Target values are always writable. Source values exist only on two-way relations.
fn side_is_writable(relation: &Relation, side: &str) -> bool {
    side == TARGET || relation.bidirectional
}

fn ensure_side_writable(relation: &Relation, side: &str) -> Result<()> {
    if side_is_writable(relation, side) {
        return Ok(());
    }
    Err(DbError::Invalid(
        "這一側不可編輯 (this side is read-only for a one-way relation)".into(),
    ))
}

/// Distinct kinds in the file and, when `include_group` and the group is usable, in the group.
/// Blank kinds are skipped.
pub fn list_relation_kinds(conn: &Connection, include_group: bool) -> Result<Vec<String>> {
    let with_group = include_group && group_available(conn).unwrap_or(false);
    let mut parts = vec!["SELECT trim(kind) AS k FROM main.relations".to_string()];
    if with_group {
        parts.push(format!(
            "SELECT trim(kind) AS k FROM ({GROUP_RELATION_VIEW})"
        ));
    }
    let mut stmt = conn.prepare(&format!(
        "SELECT DISTINCT k FROM ({}) WHERE k <> '' ORDER BY k",
        parts.join(" UNION ALL ")
    ))?;
    let rows = stmt.query_map([], |r| r.get(0))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// A relation as one entry sees it. `own_side` is the side it may edit (`None` when read-only).
/// `other_side` holds what this entry calls the other end, and is read-only here.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationEnds {
    pub relation: Relation,
    pub own_side: Option<String>,
    pub other_side: Option<String>,
    /// Own relations are always editable. A group relation is editable when an end is inherited.
    pub editable: bool,
}

/// Group relations hold an `own_side` only for an inherited holder. `entry_inherited` says whether
/// the entry is inherited, and `editable` whether either end of a group relation is.
pub fn relation_ends(
    relation: &Relation,
    entry_id: &str,
    entry_inherited: bool,
    editable: bool,
) -> RelationEnds {
    let other_id = if relation.source_entry_id == entry_id {
        &relation.target_entry_id
    } else {
        &relation.source_entry_id
    };
    let own_origin = relation.origin == RelationOrigin::Own;
    let own = holding_side(relation, entry_id).filter(|_| own_origin || entry_inherited);
    RelationEnds {
        relation: relation.clone(),
        own_side: own.map(str::to_string),
        other_side: holding_side(relation, other_id).map(str::to_string),
        editable: own_origin || editable,
    }
}

pub(super) fn check_side(side: &str) -> Result<()> {
    match side {
        SOURCE | TARGET => Ok(()),
        _ => Err(DbError::Invalid(
            "側邊必須是 source 或 target (side must be source or target)".into(),
        )),
    }
}

fn ensure_alias_text_free(
    conn: &Connection,
    relation_id: &str,
    side: &str,
    text: &str,
    except_id: Option<&str>,
) -> Result<()> {
    let taken: bool = conn.query_row(
        "SELECT EXISTS (
           SELECT 1 FROM relation_aliases
           WHERE relation_id = ?1 AND side = ?2 AND text = ?3 AND id IS NOT ?4
         )",
        params![relation_id, side, text, except_id],
        |r| r.get(0),
    )?;
    if taken {
        return Err(DbError::Invalid(format!(
            "別名「{text}」已存在 (alias already exists)"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::create_entry;
    use crate::db::open::{create_group, create_project, open_project};

    fn group() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        (dir, conn)
    }

    fn is_invalid<T: std::fmt::Debug>(r: Result<T>) -> bool {
        matches!(r, Err(DbError::Invalid(_)))
    }

    #[test]
    fn set_aliases_enabled_toggles_and_keeps_values() {
        let (_dir, conn) = group();
        let r = create_relation(&conn, "a", "b", "師徒").unwrap();
        add_relation_alias(&conn, &r.id, "師父").unwrap();
        assert!(matches!(
            set_relation_aliases_enabled(&conn, "a", &r.id, false),
            Err(DbError::Invalid(_))
        ));
        let off = set_relation_aliases_enabled(&conn, "b", &r.id, false).unwrap();
        assert!(!off.aliases_enabled);
        assert_eq!(list_relation_aliases(&conn, &r.id).unwrap().len(), 1);
        assert!(set_relation_aliases_enabled(&conn, "b", &r.id, true).unwrap().aliases_enabled);
        assert!(matches!(
            set_relation_aliases_enabled(&conn, "b", "nope", false),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn own_alias_switch_defaults_on_and_reads_back_off() {
        let (_dir, conn) = group();
        let r = create_relation(&conn, "a", "b", "師徒").unwrap();
        assert!(r.aliases_enabled);
        conn.execute("UPDATE relations SET alias_disabled = 1 WHERE id = ?1", [&r.id])
            .unwrap();
        assert!(!get_relation(&conn, &r.id).unwrap().aliases_enabled);
    }

    #[test]
    fn create_get_list_update_delete() {
        let (_dir, conn) = group();
        let r = create_relation(&conn, "a", "b", "  師徒  ").unwrap();
        assert_eq!(r.kind, "師徒");
        assert_eq!(get_relation(&conn, &r.id).unwrap(), r);

        let updated = update_relation_kind(&conn, &r.id, "師父").unwrap();
        assert_eq!(updated.kind, "師父");
        assert_eq!(updated.id, r.id);
        assert_eq!(
            list_relations_for_entry(&conn, "a").unwrap(),
            vec![updated.clone()]
        );

        delete_relation(&conn, &r.id).unwrap();
        assert!(matches!(
            get_relation(&conn, &r.id),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            delete_relation(&conn, &r.id),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            update_relation_kind(&conn, &r.id, "x"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn invalid_input_is_rejected() {
        let (_dir, conn) = group();
        assert!(is_invalid(create_relation(&conn, "a", "a", "x")));
        assert!(is_invalid(create_relation(&conn, "a", "b", "   ")));
        let r = create_relation(&conn, "a", "b", "x").unwrap();
        assert!(is_invalid(update_relation_kind(&conn, &r.id, "")));
    }

    #[test]
    fn duplicate_triple_is_invalid() {
        let (_dir, conn) = group();
        create_relation(&conn, "a", "b", "x").unwrap();
        assert!(is_invalid(create_relation(&conn, "a", "b", " x ")));
        create_relation(&conn, "b", "a", "x").unwrap();
        create_relation(&conn, "a", "b", "y").unwrap();

        let other = create_relation(&conn, "a", "b", "z").unwrap();
        assert!(is_invalid(update_relation_kind(&conn, &other.id, "x")));
        assert_eq!(get_relation(&conn, &other.id).unwrap().kind, "z");
        update_relation_kind(&conn, &other.id, "w").unwrap();
    }

    #[test]
    fn listing_returns_both_directions() {
        let (_dir, conn) = group();
        let out = create_relation(&conn, "e", "t1", "x").unwrap();
        let inc = create_relation(&conn, "s1", "e", "y").unwrap();
        create_relation(&conn, "s1", "t1", "z").unwrap();
        assert_eq!(
            list_relations_for_entry(&conn, "e").unwrap(),
            vec![out, inc]
        );
    }

    #[test]
    fn deleting_relation_removes_its_aliases() {
        let (_dir, conn) = group();
        let r = create_relation(&conn, "a", "b", "x").unwrap();
        add_relation_alias(&conn, &r.id, "師父").unwrap();
        delete_relation(&conn, &r.id).unwrap();
        let n: i64 = conn
            .query_row("SELECT count(*) FROM relation_aliases", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn alias_add_rename_delete_and_order() {
        let (_dir, conn) = group();
        let r = create_relation_with(&conn, "a", "b", "x", true).unwrap();
        let first = add_relation_alias(&conn, &r.id, " 師父 ").unwrap();
        let second = add_relation_alias(&conn, &r.id, "老師").unwrap();
        assert_eq!(first.text, "師父");
        assert!(second.sort > first.sort);
        assert!(is_invalid(add_relation_alias(&conn, &r.id, "師父")));
        assert!(is_invalid(add_relation_alias(&conn, &r.id, "  ")));
        assert!(matches!(
            add_relation_alias(&conn, "missing", "x"),
            Err(DbError::NotFound(_))
        ));

        let renamed = rename_relation_alias(&conn, &first.id, "恩師").unwrap();
        assert_eq!(renamed.text, "恩師");
        rename_relation_alias(&conn, &first.id, "恩師").unwrap();
        assert!(is_invalid(rename_relation_alias(&conn, &second.id, "恩師")));

        assert_eq!(
            list_relation_aliases(&conn, &r.id)
                .unwrap()
                .iter()
                .map(|a| a.text.as_str())
                .collect::<Vec<_>>(),
            vec!["恩師", "老師"]
        );

        delete_relation_alias(&conn, &first.id).unwrap();
        assert!(matches!(
            delete_relation_alias(&conn, &first.id),
            Err(DbError::NotFound(_))
        ));
        assert_eq!(list_relation_aliases(&conn, &r.id).unwrap(), vec![second]);
    }

    #[test]
    fn alias_options_only_come_from_editable_sides_at_entry() {
        let (_dir, conn) = group();
        let as_source = create_relation_with(&conn, "a", "b", "x", true).unwrap();
        let as_target = create_relation(&conn, "c", "a", "y").unwrap();
        add_relation_alias(&conn, &as_source.id, "師父").unwrap();
        add_relation_alias_side(&conn, &as_target.id, "target", "徒弟").unwrap();

        let options = list_alias_options_for_entry(&conn, "a").unwrap();
        assert_eq!(options.len(), 2);
        assert_eq!(options[0].text, "師父");
        assert_eq!(options[0].relation_id, as_source.id);
        assert_eq!(options[1].text, "徒弟");
        assert!(list_alias_options_for_entry(&conn, "b").unwrap().is_empty());
    }

    #[test]
    fn disabled_relations_leave_alias_options() {
        let (_dir, conn) = group();
        let rel = create_relation(&conn, "c", "a", "y").unwrap();
        add_relation_alias_side(&conn, &rel.id, "target", "徒弟").unwrap();
        set_relation_aliases_enabled(&conn, "a", &rel.id, false).unwrap();
        assert!(list_alias_options_for_entry(&conn, "a").unwrap().is_empty());
    }

    #[test]
    fn two_way_duplicates_are_unordered() {
        let (_dir, conn) = group();
        create_relation_with(&conn, "a", "b", "x", true).unwrap();
        assert!(is_invalid(create_relation_with(&conn, "b", "a", "x", true)));
        assert!(is_invalid(create_relation_with(
            &conn, "b", "a", "x", false
        )));
        create_relation_with(&conn, "a", "b", "y", true).unwrap();
        create_relation(&conn, "c", "d", "x").unwrap();
        create_relation(&conn, "d", "c", "x").unwrap();
    }

    #[test]
    fn directed_then_two_way_reverse_is_invalid() {
        let (_dir, conn) = group();
        create_relation(&conn, "a", "b", "x").unwrap();
        assert!(is_invalid(create_relation_with(&conn, "b", "a", "x", true)));
        let reverse = create_relation(&conn, "b", "a", "x");
        assert!(reverse.is_ok());
        assert!(is_invalid(create_relation_with(&conn, "a", "b", "x", true)));
    }

    #[test]
    fn switching_to_two_way_checks_both_directions() {
        let (_dir, conn) = group();
        let ab = create_relation(&conn, "a", "b", "x").unwrap();
        create_relation(&conn, "b", "a", "x").unwrap();
        assert!(is_invalid(set_relation_bidirectional(&conn, &ab.id, true)));
        assert!(!get_relation(&conn, &ab.id).unwrap().bidirectional);

        let only = create_relation(&conn, "a", "c", "x").unwrap();
        let on = set_relation_bidirectional(&conn, &only.id, true).unwrap();
        assert!(on.bidirectional);
        assert!(is_invalid(create_relation(&conn, "c", "a", "x")));
        let off = set_relation_bidirectional(&conn, &only.id, false).unwrap();
        assert!(!off.bidirectional);
        assert!(matches!(
            set_relation_bidirectional(&conn, "missing", true),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn kind_change_respects_two_way_pairs() {
        let (_dir, conn) = group();
        create_relation_with(&conn, "a", "b", "x", true).unwrap();
        let other = create_relation(&conn, "b", "a", "y").unwrap();
        assert!(is_invalid(update_relation_kind(&conn, &other.id, "x")));
        assert_eq!(get_relation(&conn, &other.id).unwrap().kind, "y");
    }

    #[test]
    fn concurrent_reverse_pairs_one_wins() {
        for round in 0..10 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("race{round}.db"));
            drop(create_project(&path, "P", None).unwrap());
            let barrier = std::sync::Barrier::new(2);
            let (a, b) = std::thread::scope(|s| {
                let a = s.spawn(|| {
                    let conn = open_project(&path).unwrap().0;
                    barrier.wait();
                    create_relation_with(&conn, "a", "b", "x", true).map(|_| ())
                });
                let b = s.spawn(|| {
                    let conn = open_project(&path).unwrap().0;
                    barrier.wait();
                    create_relation_with(&conn, "b", "a", "x", true).map(|_| ())
                });
                (a.join().unwrap(), b.join().unwrap())
            });
            let results = [a, b];
            assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
            assert!(
                results
                    .iter()
                    .any(|r| matches!(r, Err(DbError::Invalid(_))))
            );
        }
    }

    #[test]
    fn alias_text_is_unique_per_side() {
        let (_dir, conn) = group();
        let r = create_relation_with(&conn, "a", "b", "友人", true).unwrap();
        let src = add_relation_alias(&conn, &r.id, "老友").unwrap();
        let tgt = add_relation_alias_side(&conn, &r.id, "target", "老友").unwrap();
        assert_eq!(tgt.side, "target");
        assert!(is_invalid(add_relation_alias(&conn, &r.id, "老友")));
        assert!(is_invalid(add_relation_alias_side(
            &conn, &r.id, "target", "老友"
        )));
        rename_relation_alias(&conn, &tgt.id, "老友").unwrap();
        rename_relation_alias(&conn, &src.id, "舊友").unwrap();
        let sides: Vec<(String, String)> = list_relation_aliases(&conn, &r.id)
            .unwrap()
            .into_iter()
            .map(|a| (a.side, a.text))
            .collect();
        assert_eq!(
            sides,
            vec![
                ("source".to_string(), "舊友".to_string()),
                ("target".to_string(), "老友".to_string())
            ]
        );
    }

    #[test]
    fn target_side_is_allowed_while_directed_and_bad_side_is_refused() {
        let (_dir, conn) = group();
        let r = create_relation(&conn, "a", "b", "x").unwrap();
        add_editable_relation_alias(&conn, &r.id, "target", "甲").unwrap();
        assert!(is_invalid(add_relation_alias_side(
            &conn, &r.id, "both", "甲"
        )));
        assert!(is_invalid(add_editable_relation_alias(
            &conn, &r.id, "source", "乙"
        )));
        assert!(is_invalid(add_relation_alias_side(
            &conn, &r.id, "target", "  "
        )));
        assert!(matches!(
            add_editable_relation_alias(&conn, "missing", "target", "甲"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn alias_options_give_each_end_its_own_side() {
        let (_dir, conn) = group();
        let two_way = create_relation_with(&conn, "a", "b", "友人", true).unwrap();
        add_relation_alias(&conn, &two_way.id, "老友").unwrap();
        add_relation_alias_side(&conn, &two_way.id, "target", "舊友").unwrap();
        let texts = |entry: &str| -> Vec<String> {
            list_alias_options_for_entry(&conn, entry)
                .unwrap()
                .into_iter()
                .map(|a| a.text)
                .collect()
        };
        assert_eq!(texts("a"), vec!["老友"]);
        assert_eq!(texts("b"), vec!["舊友"]);

        let directed = create_relation(&conn, "c", "d", "x").unwrap();
        add_relation_alias_side(&conn, &directed.id, "target", "甲稱").unwrap();
        assert!(texts("c").is_empty());
        assert_eq!(texts("d"), vec!["甲稱"]);
    }

    #[test]
    fn switching_direction_keeps_target_aliases() {
        let (_dir, conn) = group();
        let r = create_relation(&conn, "a", "b", "x").unwrap();
        set_relation_bidirectional(&conn, &r.id, true).unwrap();
        let tgt = add_relation_alias_side(&conn, &r.id, "target", "乙稱").unwrap();
        set_relation_bidirectional(&conn, &r.id, false).unwrap();
        assert_eq!(
            list_relation_aliases(&conn, &r.id).unwrap(),
            vec![tgt.clone()]
        );
        assert_eq!(list_alias_options_for_entry(&conn, "b").unwrap(), vec![tgt]);
    }

    fn project_with_people() -> (tempfile::TempDir, Connection, String, String, String) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let alice = create_entry(&conn, "t1", Some("Alice")).unwrap().id;
        let bob = create_entry(&conn, "t1", Some("Bob")).unwrap().id;
        let carol = create_entry(&conn, "t1", Some("Carol")).unwrap().id;
        (dir, conn, alice, bob, carol)
    }

    fn handle_of(conn: &Connection, id: &str) -> String {
        crate::db::effective_entries::get_effective_entry(conn, id)
            .unwrap()
            .handle
    }

    #[test]
    fn one_way_relation_gives_only_the_target_an_alias() {
        let (_dir, conn, alice, bob, _) = project_with_people();
        let r = create_relation(&conn, &alice, &bob, "師徒").unwrap();
        add_relation_alias_side(&conn, &r.id, "target", "師父").unwrap();

        let derived = list_derived_aliases(&conn, &bob).unwrap();
        assert_eq!(derived.len(), 1);
        assert_eq!(derived[0].key, format!("師徒:{}", handle_of(&conn, &alice)));
        assert_eq!(derived[0].head, "師徒");
        assert_eq!(derived[0].side, "target");
        assert_eq!(derived[0].relation_id, r.id);
        assert_eq!(derived[0].other_entry_id, alice);
        assert_eq!(derived[0].values.len(), 1);
        assert_eq!(derived[0].values[0].text, "師父");
        assert_eq!(derived[0].value_ids, vec![derived[0].values[0].id.clone()]);
        assert!(list_derived_aliases(&conn, &alice).unwrap().is_empty());
    }

    #[test]
    fn two_way_relation_gives_both_ends_an_alias() {
        let (_dir, conn, alice, bob, _) = project_with_people();
        let r = create_relation_with(&conn, &alice, &bob, "友人", true).unwrap();
        add_relation_alias(&conn, &r.id, "老友").unwrap();
        add_relation_alias_side(&conn, &r.id, "target", "舊友").unwrap();

        let a = list_derived_aliases(&conn, &alice).unwrap();
        let b = list_derived_aliases(&conn, &bob).unwrap();
        assert_eq!(a.len(), 1);
        assert_eq!(a[0].key, format!("友人:{}", handle_of(&conn, &bob)));
        assert_eq!(a[0].side, "source");
        assert_eq!(a[0].values[0].text, "老友");
        assert_eq!(b.len(), 1);
        assert_eq!(b[0].key, format!("友人:{}", handle_of(&conn, &alice)));
        assert_eq!(b[0].side, "target");
        assert_eq!(b[0].values[0].text, "舊友");
    }

    #[test]
    fn deleting_relation_removes_derived_alias_and_values() {
        let (_dir, conn, alice, bob, _) = project_with_people();
        let r = create_relation(&conn, &alice, &bob, "師徒").unwrap();
        add_relation_alias_side(&conn, &r.id, "target", "師父").unwrap();
        assert_eq!(list_derived_aliases(&conn, &bob).unwrap().len(), 1);
        delete_relation(&conn, &r.id).unwrap();
        assert!(list_derived_aliases(&conn, &bob).unwrap().is_empty());
        let n: i64 = conn
            .query_row("SELECT count(*) FROM relation_aliases", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn deleting_relation_unlinks_mentions_on_its_aliases() {
        let (_dir, conn, alice, bob, _) = project_with_people();
        let r = create_relation(&conn, &alice, &bob, "師徒").unwrap();
        let alias = add_relation_alias_side(&conn, &r.id, "target", "師父").unwrap();
        conn.execute(
            "INSERT INTO manuscript_nodes (id, parent_id, kind, title, word_count, sort)
             VALUES ('sc', NULL, 'scene', 'S', 0, 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO mentions (id, scene_id, entry_id, alias_id, position)
             VALUES ('m', 'sc', ?1, ?2, 0)",
            params![bob, alias.id],
        )
        .unwrap();
        delete_relation(&conn, &r.id).unwrap();
        let count = |sql: &str| -> i64 { conn.query_row(sql, [], |row| row.get(0)).unwrap() };
        assert_eq!(count("SELECT count(*) FROM mentions"), 1);
        assert_eq!(count("SELECT count(*) FROM mentions WHERE alias_id IS NULL"), 1);
    }

    #[test]
    fn same_kind_from_two_sources_gives_distinct_keys() {
        let (_dir, conn, alice, bob, carol) = project_with_people();
        create_relation(&conn, &alice, &carol, "友人").unwrap();
        create_relation(&conn, &bob, &carol, "友人").unwrap();
        let keys: Vec<String> = list_derived_aliases(&conn, &carol)
            .unwrap()
            .into_iter()
            .map(|a| a.key)
            .collect();
        let mut expected = vec![
            format!("友人:{}", handle_of(&conn, &alice)),
            format!("友人:{}", handle_of(&conn, &bob)),
        ];
        expected.sort();
        assert_eq!(keys, expected);
    }

    #[test]
    fn kind_with_reserved_character_is_rejected_on_create_and_update() {
        let (_dir, conn, alice, bob, _) = project_with_people();
        assert!(is_invalid(create_relation(&conn, &alice, &bob, "師:徒")));
        assert!(is_invalid(create_relation(&conn, &alice, &bob, "師：徒")));
        assert!(is_invalid(create_relation(
            &conn,
            &alice,
            &bob,
            "師\u{200B}徒"
        )));
        let r = create_relation(&conn, &alice, &bob, "師徒").unwrap();
        assert!(is_invalid(update_relation_kind(&conn, &r.id, "a.b")));
        assert_eq!(get_relation(&conn, &r.id).unwrap().kind, "師徒");
    }

    #[test]
    fn count_invalid_kinds_counts_stored_bad_kinds() {
        let (_dir, conn, alice, bob, _) = project_with_people();
        create_relation(&conn, &alice, &bob, "師徒").unwrap();
        assert_eq!(count_invalid_kinds(&conn).unwrap(), 0);
        for (id, kind) in [("bad1", "a:b"), ("bad2", "  "), ("bad3", "x[1]")] {
            conn.execute(
                "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at)
                 VALUES (?1, 'x', 'y', ?2, 0)",
                params![id, kind],
            )
            .unwrap();
        }
        assert_eq!(count_invalid_kinds(&conn).unwrap(), 3);
    }

    #[test]
    fn legacy_source_rows_on_one_way_relations_are_kept_read_only_and_hidden() {
        let (_dir, conn, alice, bob, _) = project_with_people();
        let r = create_relation(&conn, &alice, &bob, "師徒").unwrap();
        // Rows written before the target-only rule; the schema still allows them.
        conn.execute(
            "INSERT INTO relation_aliases (id, relation_id, text, sort, side)
             VALUES ('legacy', ?1, '舊別名', 0, 'source')",
            [&r.id],
        )
        .unwrap();

        assert!(list_derived_aliases(&conn, &alice).unwrap().is_empty());
        assert!(
            list_derived_aliases(&conn, &bob).unwrap()[0]
                .values
                .is_empty()
        );
        assert_eq!(list_relation_aliases(&conn, &r.id).unwrap().len(), 1);
        assert!(
            list_alias_options_for_entry(&conn, &alice)
                .unwrap()
                .is_empty()
        );
        assert!(is_invalid(add_editable_relation_alias(
            &conn, &r.id, "source", "新"
        )));
        assert!(is_invalid(rename_editable_relation_alias(
            &conn, "legacy", "新"
        )));
        assert!(is_invalid(delete_editable_relation_alias(&conn, "legacy")));
        assert_eq!(list_relation_aliases(&conn, &r.id).unwrap().len(), 1);
        let target = add_editable_relation_alias(&conn, &r.id, "target", "師父").unwrap();
        assert_eq!(target.side, "target");
    }

    #[test]
    fn works_on_project_file_derived() {
        let (_dir, conn, alice, bob, _) = project_with_people();
        create_relation(&conn, &alice, &bob, "師徒").unwrap();
        assert_eq!(list_derived_aliases(&conn, &bob).unwrap().len(), 1);
    }

    #[test]
    fn value_set_by_the_entry_that_is_called_changes_only_its_own_derived_alias() {
        let (_dir, conn, alice, bob, _) = project_with_people();
        let r = create_relation(&conn, &alice, &bob, "師徒").unwrap();
        let key = format!("師徒:{}", handle_of(&conn, &alice));
        // The side the frontend edits on B's page must feed B's `kind:aHandle` alias.
        let side = relation_ends(&r, &bob, false, false).own_side.unwrap();
        add_relation_alias_side(&conn, &r.id, &side, "師父").unwrap();

        let b = list_derived_aliases(&conn, &bob).unwrap();
        assert_eq!(b.len(), 1);
        assert_eq!(b[0].key, key);
        assert_eq!(b[0].values[0].text, "師父");
        assert!(list_derived_aliases(&conn, &alice).unwrap().is_empty());
    }

    #[test]
    fn two_way_each_side_sets_its_own_derived_alias() {
        let (_dir, conn, alice, bob, _) = project_with_people();
        let r = create_relation_with(&conn, &alice, &bob, "友人", true).unwrap();
        let alice_key = format!("友人:{}", handle_of(&conn, &bob));
        let bob_key = format!("友人:{}", handle_of(&conn, &alice));

        let alice_side = relation_ends(&r, &alice, false, false).own_side.unwrap();
        add_relation_alias_side(&conn, &r.id, &alice_side, "老友").unwrap();
        let a = list_derived_aliases(&conn, &alice).unwrap();
        assert_eq!(a[0].key, alice_key);
        assert_eq!(a[0].values[0].text, "老友");
        assert!(
            list_derived_aliases(&conn, &bob).unwrap()[0]
                .values
                .is_empty()
        );

        let bob_side = relation_ends(&r, &bob, false, false).own_side.unwrap();
        add_relation_alias_side(&conn, &r.id, &bob_side, "舊友").unwrap();
        let b = list_derived_aliases(&conn, &bob).unwrap();
        assert_eq!(b[0].key, bob_key);
        assert_eq!(b[0].values[0].text, "舊友");
        let a = list_derived_aliases(&conn, &alice).unwrap();
        assert_eq!(a[0].values.len(), 1);
        assert_eq!(a[0].values[0].text, "老友");
    }

    #[test]
    fn relation_ends_name_the_editable_side_and_the_read_only_side() {
        let (_dir, conn, alice, bob, carol) = project_with_people();
        let one_way = create_relation(&conn, &alice, &bob, "師徒").unwrap();
        let ends = relation_ends(&one_way, &alice, false, false);
        assert_eq!(ends.own_side, None);
        assert_eq!(ends.other_side.as_deref(), Some("target"));
        let ends = relation_ends(&one_way, &bob, false, false);
        assert_eq!(ends.own_side.as_deref(), Some("target"));
        assert_eq!(ends.other_side, None);

        let two_way = create_relation_with(&conn, &alice, &carol, "友人", true).unwrap();
        let ends = relation_ends(&two_way, &alice, false, false);
        assert_eq!(ends.own_side.as_deref(), Some("source"));
        assert_eq!(ends.other_side.as_deref(), Some("target"));
        let ends = relation_ends(&two_way, &carol, false, false);
        assert_eq!(ends.own_side.as_deref(), Some("target"));
        assert_eq!(ends.other_side.as_deref(), Some("source"));
    }

    #[test]
    fn relation_ends_have_no_own_side_for_group_relations() {
        let (_dir, conn, alice, bob, _) = project_with_people();
        let mut r = create_relation_with(&conn, &alice, &bob, "友人", true).unwrap();
        r.origin = RelationOrigin::Group;
        let ends = relation_ends(&r, &alice, false, false);
        assert_eq!(ends.own_side, None);
        assert_eq!(ends.other_side.as_deref(), Some("target"));
    }

    #[test]
    fn relation_kinds_are_distinct_trimmed_and_skip_blanks() {
        let (_dir, conn, alice, bob, carol) = project_with_people();
        create_relation(&conn, &alice, &bob, "師徒").unwrap();
        // Raw rows: legacy kinds may carry stray spaces or be blank.
        for (id, kind) in [("k1", " 師徒 "), ("k2", "友人"), ("k3", "   ")] {
            conn.execute(
                "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at)
                 VALUES (?1, ?2, ?3, ?4, 0)",
                params![id, carol, alice, kind],
            )
            .unwrap();
        }
        assert_eq!(
            list_relation_kinds(&conn, true).unwrap(),
            vec!["友人", "師徒"]
        );
    }

    #[test]
    fn created_and_updated_relations_are_own() {
        let (_dir, conn) = group();
        let r = create_relation(&conn, "a", "b", "x").unwrap();
        assert_eq!(r.origin, RelationOrigin::Own);
        let updated = update_relation_kind(&conn, &r.id, "y").unwrap();
        assert_eq!(updated.origin, RelationOrigin::Own);
        let two_way = set_relation_bidirectional(&conn, &r.id, true).unwrap();
        assert_eq!(two_way.origin, RelationOrigin::Own);
        assert_eq!(
            get_relation(&conn, &r.id).unwrap().origin,
            RelationOrigin::Own
        );
    }

    #[test]
    fn origin_serializes_lowercase_and_defaults_when_missing() {
        let (_dir, conn) = group();
        let r = create_relation(&conn, "a", "b", "x").unwrap();
        let json = serde_json::to_value(&r).unwrap();
        assert_eq!(json["origin"], "own");
        assert_eq!(
            serde_json::to_value(RelationOrigin::Group).unwrap(),
            "group"
        );

        let mut payload = json;
        payload.as_object_mut().unwrap().remove("origin");
        let parsed: Relation = serde_json::from_value(payload).unwrap();
        assert_eq!(parsed.origin, RelationOrigin::Own);
    }

    #[test]
    fn works_on_project_file() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let r = create_relation_with(&conn, "a", "b", "x", true).unwrap();
        add_relation_alias(&conn, &r.id, "師父").unwrap();
        assert_eq!(list_alias_options_for_entry(&conn, "a").unwrap().len(), 1);
        delete_relation(&conn, &r.id).unwrap();
        assert!(list_relations_for_entry(&conn, "a").unwrap().is_empty());
    }
}
