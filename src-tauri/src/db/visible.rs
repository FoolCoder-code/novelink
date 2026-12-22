//! What a window sees: its own file, and the group's when a project has one that can be read.
//! Every list, count, name and graph asks here, so all parts of the app agree on which entries and
//! relations there are, what they are called and where they come from. An entry that is in both files
//! counts once, as the project's.
//!
//! Writes, moves between the files and repairs ask about one certain file and do not belong here.

use std::collections::HashSet;

use rusqlite::{Connection, Row};

use super::effective_entries::{EntrySource, group_available};
use super::open::Result;
use super::relation_overlay::GROUP_RELATION_VIEW;
use super::relations::{RELATION_COLUMNS, Relation, RelationOrigin, relation_from_row};

/// The files to read: `main`, and `grp` when the group is available.
pub(crate) fn files(conn: &Connection) -> Result<&'static [&'static str]> {
    Ok(if group_available(conn)? { &["main", "grp"] } else { &["main"] })
}

/// One SELECT per file, joined with UNION ALL. `body` receives the file name.
pub(crate) fn per_file(files: &[&str], body: impl Fn(&str) -> String) -> String {
    files.iter().map(|f| body(f)).collect::<Vec<_>>().join(" UNION ALL ")
}

/// Leaves out the group's copy of an entry `e` that the project has too.
fn once(file: &str) -> &'static str {
    if file == "grp" { "NOT EXISTS (SELECT 1 FROM main.entries m WHERE m.id = e.id)" } else { "1" }
}

/// The name as read: a group entry's project override first, then the `name` column, else the
/// primary alias, else the handle. Expects the entries table as `e`. `file` is `main` or `grp`.
pub(crate) fn name_sql(file: &str) -> String {
    let stored = format!(
        "CASE WHEN e.name <> '' THEN e.name ELSE COALESCE(
           (SELECT a.text FROM {file}.entry_aliases a WHERE a.entry_id = e.id AND a.is_primary = 1),
           COALESCE(e.handle, '')) END"
    );
    if file != "grp" {
        return stored;
    }
    format!("COALESCE((SELECT o.name FROM main.entry_name_overrides o WHERE o.group_entry_id = e.id), {stored})")
}

/// SELECT of `id`, `type_id`, `name` and `is_group` of every visible entry, for joins.
pub(crate) fn entries_sql(files: &[&str]) -> String {
    per_file(files, |f| {
        format!(
            "SELECT e.id, e.type_id, {name} AS name, {grp} AS is_group FROM {f}.entries e WHERE {once}",
            name = name_sql(f),
            grp = i64::from(f == "grp"),
            once = once(f)
        )
    })
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct EntryRow {
    pub id: String,
    pub type_id: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub handle: String,
    pub handle_sync: bool,
    /// A project entry whose handle a group entry also has.
    pub handle_conflict: bool,
    pub name: String,
    pub source: EntrySource,
}

pub(crate) enum Which<'a> {
    All,
    OfType(&'a str),
    Ids(&'a [String]),
    /// A condition on the entry `e`, and the value of its `?1`.
    Where(String, String),
}

/// The visible entries, ordered by `created_at, id`. One statement, whatever their number.
/// A group entry is `Overridden` when the project gives it a value or a name of its own.
pub(crate) fn entry_rows(conn: &Connection, which: Which) -> Result<Vec<EntryRow>> {
    let files = files(conn)?;
    let has_group = files.len() > 1;
    let (filter, param) = match which {
        Which::All => ("?1 IS NULL".to_string(), None),
        Which::OfType(id) => ("e.type_id = ?1".to_string(), Some(id.to_string())),
        Which::Ids(ids) => ("e.id IN (SELECT value FROM json_each(?1))".to_string(), Some(serde_json::Value::from(ids).to_string())),
        Which::Where(condition, value) => (condition, Some(value)),
    };
    let sql = per_file(files, |f| {
        let conflict = if f == "main" && has_group {
            "EXISTS (SELECT 1 FROM grp.entries g WHERE g.handle_key = e.handle_key)"
        } else {
            "0"
        };
        let source = if f == "grp" {
            "CASE WHEN EXISTS (SELECT 1 FROM main.entry_value_overrides o WHERE o.group_entry_id = e.id)
               OR EXISTS (SELECT 1 FROM main.entry_name_overrides o WHERE o.group_entry_id = e.id) THEN 2 ELSE 1 END"
        } else {
            "0"
        };
        format!(
            "SELECT e.id, e.type_id, e.created_at, e.updated_at, COALESCE(e.handle, ''), e.handle_sync,
                    {conflict}, {name}, {source}
             FROM {f}.entries e WHERE ({filter}) AND {once}",
            name = name_sql(f),
            once = once(f)
        )
    });
    let mut stmt = conn.prepare(&format!("{sql} ORDER BY 3, 1"))?;
    let rows = stmt.query_map([param], |r| {
        Ok(EntryRow {
            id: r.get(0)?,
            type_id: r.get(1)?,
            created_at: r.get(2)?,
            updated_at: r.get(3)?,
            handle: r.get(4)?,
            handle_sync: r.get(5)?,
            handle_conflict: r.get(6)?,
            name: r.get(7)?,
            source: match r.get::<_, i64>(8)? {
                0 => EntrySource::Own,
                1 => EntrySource::Group,
                _ => EntrySource::Overridden,
            },
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// Those of the ids that are visible entries.
pub(crate) fn existing_entries(conn: &Connection, ids: &[String]) -> Result<HashSet<String>> {
    let sql = per_file(files(conn)?, |f| format!("SELECT e.id FROM {f}.entries e WHERE e.id IN (SELECT value FROM json_each(?1))"));
    let mut stmt = conn.prepare(&sql)?;
    let found = stmt.query_map([serde_json::Value::from(ids).to_string()], |r| r.get(0))?;
    Ok(found.collect::<rusqlite::Result<_>>()?)
}

pub(crate) fn in_group(conn: &Connection, entry_id: &str) -> Result<bool> {
    Ok(group_available(conn)? && conn.query_row("SELECT EXISTS (SELECT 1 FROM grp.entries WHERE id = ?1)", [entry_id], |r| r.get(0))?)
}

/// SELECT of `RELATION_COLUMNS` and `is_group` of every visible relation. Group relations carry the
/// project's changes, and the ones it does without are left out.
pub(crate) fn relations_sql(files: &[&str]) -> String {
    per_file(files, |f| {
        if f == "grp" {
            format!("SELECT {RELATION_COLUMNS}, 1 AS is_group FROM ({GROUP_RELATION_VIEW})")
        } else {
            format!("SELECT {RELATION_COLUMNS}, 0 AS is_group FROM {f}.relations")
        }
    })
}

fn relation_row(r: &Row) -> rusqlite::Result<Relation> {
    let origin = if r.get(7)? { RelationOrigin::Group } else { RelationOrigin::Own };
    Ok(Relation { origin, ..relation_from_row(r)? })
}

/// The visible relations, or only those of one entry, oldest first. One statement.
pub(crate) fn relation_rows(conn: &Connection, entry_id: Option<&str>) -> Result<Vec<Relation>> {
    // Written out for one entry, so the indexes on both ends are used.
    let touching = if entry_id.is_some() { "source_entry_id = ?1 OR target_entry_id = ?1" } else { "?1 IS NULL" };
    let sql = format!("SELECT * FROM ({}) WHERE {touching} ORDER BY created_at, id", relations_sql(files(conn)?));
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([entry_id], relation_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}
