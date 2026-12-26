//! Moves an entry between a project and its group. Ids are kept, so mentions and references keep working.
//! Each step is one write transaction on one file. The `entry_moves` marker in the project file
//! lets `recover_entry_moves` finish or undo a move that an interruption left half done.

use std::path::Path;

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use super::effective_entries::{effective_values, group_available};
use super::relation_overlay::GROUP_RELATION_VIEW;
use super::handle::{HANDLE_IN_USE, normalize_key};
use super::ids::now_ms;
use super::event_entries::{event_when, when_slot_of};
use super::open::{DbError, Result, meta_get, open_group};
use super::tx::begin_write;
use super::visible::in_group;

pub const NO_GROUP: &str = "此專案沒有可用的群組 No group is available for this project";
pub const NOT_OWN: &str = "只能移到群組的條目是專案自有 Only project entries can move to the group";
pub const NOT_GROUP: &str =
    "只能移到專案的條目是群組條目 Only group entries can move to the project";
pub const TYPE_ONLY_IN_PROJECT: &str = "類型只存在於此專案 The type exists only in this project";
const CALENDAR_ONLY_IN_PROJECT: &str = "曆法只存在於此專案 The calendar exists only in this project";
pub const ALREADY_IN_GROUP: &str = "條目已在群組中 The entry is already in the group";
pub const SLOT_UNKNOWN: &str = "有值的欄位不在群組類型中，也不是專案欄位 A value's slot is neither in the group type nor a project slot";
pub const RELATION_COLLIDES: &str = "專案已有同樣的關係 The project already has the same relation";
pub const IN_PROGRESS: &str = "條目正在移動中 The entry is already being moved";

/// Event links cannot cross files, so an event with links cannot move until they are removed.
pub fn links_block(count: i64) -> String {
    format!("條目有 {count} 條事件連結，請先移除 The entry has {count} event links; remove them first")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Direction {
    ToGroup,
    ToProject,
}

impl Direction {
    fn as_str(self) -> &'static str {
        match self {
            Direction::ToGroup => "to_group",
            Direction::ToProject => "to_project",
        }
    }

    fn parse(text: &str) -> Option<Direction> {
        match text {
            "to_group" => Some(Direction::ToGroup),
            "to_project" => Some(Direction::ToProject),
            _ => None,
        }
    }
}

/// What a move will change, for the confirm dialog. Reads only.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovePreview {
    pub entry_id: String,
    pub direction: Direction,
    pub values: i64,
    pub aliases: i64,
    pub relations_moved: i64,
    pub relations_to_group_entries: i64,
    pub relations_kept: i64,
    pub group_event_links: i64,
    pub affects_group_relations: bool,
    pub blocked_reason: Option<String>,
}

/// An entry row as stored in one file. Used to copy it between files.
struct EntryRow {
    id: String,
    type_id: String,
    created_at: i64,
    updated_at: i64,
    handle: Option<String>,
    handle_key: Option<String>,
    name: String,
    handle_sync: i64,
}

struct RelationRow {
    id: String,
    source: String,
    target: String,
    kind: String,
    created_at: i64,
    bidirectional: i64,
}

/// `schema` is `main` or `grp`, always a literal.
fn entry_row(conn: &Connection, schema: &str, id: &str) -> Result<Option<EntryRow>> {
    let sql = format!(
        "SELECT id, type_id, created_at, updated_at, handle, handle_key, name, handle_sync
         FROM {schema}.entries WHERE id = ?1"
    );
    Ok(conn
        .query_row(&sql, [id], |r| {
            Ok(EntryRow {
                id: r.get(0)?,
                type_id: r.get(1)?,
                created_at: r.get(2)?,
                updated_at: r.get(3)?,
                handle: r.get(4)?,
                handle_key: r.get(5)?,
                name: r.get(6)?,
                handle_sync: r.get(7)?,
            })
        })
        .optional()?)
}

/// `table` is `main.entries` or `entries`, always a literal.
fn insert_entry_row(conn: &Connection, table: &str, row: &EntryRow) -> Result<()> {
    let sql = format!(
        "INSERT INTO {table} (id, type_id, created_at, updated_at, handle, handle_key, name, handle_sync)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)"
    );
    conn.execute(
        &sql,
        params![
            row.id,
            row.type_id,
            row.created_at,
            row.updated_at,
            row.handle,
            row.handle_key,
            row.name,
            row.handle_sync
        ],
    )?;
    Ok(())
}

fn exists(conn: &Connection, sql: &str, param: &str) -> Result<bool> {
    Ok(conn.query_row(sql, [param], |r| r.get(0))?)
}

fn count(conn: &Connection, sql: &str, id: &str) -> Result<i64> {
    Ok(conn.query_row(sql, [id], |r| r.get(0))?)
}

fn is_own(conn: &Connection, id: &str) -> Result<bool> {
    exists(
        conn,
        "SELECT EXISTS(SELECT 1 FROM main.entries WHERE id = ?1)",
        id,
    )
}

fn require_group(conn: &Connection) -> Result<()> {
    if group_available(conn)? {
        Ok(())
    } else {
        Err(DbError::Invalid(NO_GROUP.into()))
    }
}

/// Keeps an `Invalid` refusal as text for the preview. Other errors still fail.
fn refusal<T>(result: Result<T>) -> Result<Option<String>> {
    match result {
        Ok(_) => Ok(None),
        Err(DbError::Invalid(message)) => Ok(Some(message)),
        Err(e) => Err(e),
    }
}

fn type_in_group(conn: &Connection, type_id: &str) -> Result<bool> {
    exists(
        conn,
        "SELECT EXISTS(SELECT 1 FROM grp.entry_types WHERE id = ?1)",
        type_id,
    )
}

/// Values of an own entry whose slot is in the group type, and those of its project slots.
fn split_values(
    conn: &Connection,
    id: &str,
    type_id: &str,
) -> Result<(Vec<(String, String)>, Vec<(String, String)>)> {
    let mut group_stmt = conn.prepare(
        "SELECT v.slot_id, v.value_json FROM main.entry_values v
         JOIN grp.slots s ON s.id = v.slot_id AND s.type_id = ?2
         WHERE v.entry_id = ?1 ORDER BY v.slot_id",
    )?;
    let group_values = group_stmt
        .query_map(params![id, type_id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<(String, String)>>>()?;
    let mut project_stmt = conn.prepare(
        "SELECT v.slot_id, v.value_json FROM main.entry_values v
         JOIN main.project_slots p ON p.id = v.slot_id AND p.group_type_id = ?2
         WHERE v.entry_id = ?1 ORDER BY v.slot_id",
    )?;
    let project_values = project_stmt
        .query_map(params![id, type_id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<(String, String)>>>()?;
    Ok((group_values, project_values))
}

fn own_aliases(
    conn: &Connection,
    id: &str,
) -> Result<Vec<(String, String, i64, i64, Option<String>)>> {
    let mut stmt = conn.prepare(
        "SELECT id, text, is_primary, sort, key FROM main.entry_aliases WHERE entry_id = ?1 AND is_primary = 1",
    )?;
    let rows = stmt.query_map([id], |r| {
        Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// Relations of a group entry, read from the group file.
fn group_relations(conn: &Connection, id: &str) -> Result<Vec<RelationRow>> {
    let mut stmt = conn.prepare(
        &format!(
            "SELECT id, source_entry_id, target_entry_id, kind, created_at, bidirectional
             FROM ({GROUP_RELATION_VIEW}) AS v WHERE source_entry_id = ?1 OR target_entry_id = ?1 ORDER BY id"
        ),
    )?;
    let rows = stmt.query_map([id], |r| {
        Ok(RelationRow {
            id: r.get(0)?,
            source: r.get(1)?,
            target: r.get(2)?,
            kind: r.get(3)?,
            created_at: r.get(4)?,
            bidirectional: r.get(5)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// Checks that an own entry can move into the group. Runs inside the transaction that writes the marker.
fn check_to_group(conn: &Connection, id: &str) -> Result<()> {
    let Some(row) = entry_row(conn, "main", id)? else {
        return Err(if in_group(conn, id)? {
            DbError::Invalid(NOT_OWN.into())
        } else {
            DbError::NotFound(format!("entry {id}"))
        });
    };
    if !type_in_group(conn, &row.type_id)? {
        return Err(DbError::Invalid(TYPE_ONLY_IN_PROJECT.into()));
    }
    if let Some(key) = &row.handle_key {
        if exists(
            conn,
            "SELECT EXISTS(SELECT 1 FROM grp.entries WHERE handle_key = ?1)",
            key,
        )? {
            return Err(DbError::Invalid(HANDLE_IN_USE.into()));
        }
    }
    let stray: i64 = conn.query_row(
        "SELECT count(*) FROM main.entry_values v
         WHERE v.entry_id = ?1
           AND v.slot_id NOT IN (SELECT id FROM grp.slots WHERE type_id = ?2)
           AND v.slot_id NOT IN (SELECT id FROM main.project_slots WHERE group_type_id = ?2)",
        params![id, row.type_id],
        |r| r.get(0),
    )?;
    if stray > 0 {
        return Err(DbError::Invalid(SLOT_UNKNOWN.into()));
    }
    check_no_links(conn, "main", id)
}

/// Refuses a move while the event has links, since its other end stays in the file it leaves.
fn check_no_links(conn: &Connection, schema: &str, id: &str) -> Result<()> {
    let links = count(
        conn,
        &format!(
            "SELECT count(*) FROM {schema}.event_links WHERE a_entry_id = ?1 OR b_entry_id = ?1"
        ),
        id,
    )?;
    if links > 0 {
        return Err(DbError::Invalid(links_block(links)));
    }
    Ok(())
}

/// Checks that a group entry can become a project entry. Runs inside the transaction that writes the marker.
fn check_to_project(conn: &Connection, id: &str) -> Result<()> {
    if is_own(conn, id)? {
        return Err(DbError::Invalid(NOT_GROUP.into()));
    }
    let row =
        entry_row(conn, "grp", id)?.ok_or_else(|| DbError::NotFound(format!("entry {id}")))?;
    if !type_in_group(conn, &row.type_id)? {
        return Err(DbError::NotFound(format!("type {}", row.type_id)));
    }
    if let Some(key) = &row.handle_key {
        if exists(
            conn,
            "SELECT EXISTS(SELECT 1 FROM main.entries WHERE handle_key = ?1)",
            key,
        )? {
            return Err(DbError::Invalid(HANDLE_IN_USE.into()));
        }
    }
    for relation in group_relations(conn, id)? {
        let clash = exists_relation_clash(conn, &relation)?;
        if clash {
            return Err(DbError::Invalid(RELATION_COLLIDES.into()));
        }
    }
    check_no_links(conn, "grp", id)
}

fn exists_relation_clash(conn: &Connection, relation: &RelationRow) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM main.relations
         WHERE source_entry_id = ?1 AND target_entry_id = ?2 AND kind = ?3 AND id <> ?4)",
        params![relation.source, relation.target, relation.kind, relation.id],
        |r| r.get(0),
    )?)
}

/// Step 1 (project file): validates and writes the marker, in one transaction.
fn mark(conn: &Connection, id: &str, direction: Direction) -> Result<()> {
    let tx = begin_write(conn)?;
    if exists(
        &tx,
        "SELECT EXISTS(SELECT 1 FROM main.entry_moves WHERE entry_id = ?1)",
        id,
    )? {
        return Err(DbError::Invalid(IN_PROGRESS.into()));
    }
    match direction {
        Direction::ToGroup => check_to_group(&tx, id)?,
        Direction::ToProject => check_to_project(&tx, id)?,
    }
    tx.execute(
        "INSERT INTO main.entry_moves (entry_id, direction, started_at) VALUES (?1, ?2, ?3)",
        params![id, direction.as_str(), now_ms()],
    )?;
    tx.commit()?;
    Ok(())
}

/// Step 2a (group file): writes the entry, its group-slot values and its aliases, in one transaction.
fn copy_to_group(conn: &Connection, group: &Connection, id: &str) -> Result<()> {
    let row =
        entry_row(conn, "main", id)?.ok_or_else(|| DbError::NotFound(format!("entry {id}")))?;
    let (group_values, _) = split_values(conn, id, &row.type_id)?;
    let aliases = own_aliases(conn, id)?;
    let tx = begin_write(group)?;
    if exists(
        &tx,
        "SELECT EXISTS(SELECT 1 FROM entries WHERE id = ?1)",
        id,
    )? {
        return Err(DbError::Invalid(ALREADY_IN_GROUP.into()));
    }
    if let Some(key) = &row.handle_key {
        if exists(
            &tx,
            "SELECT EXISTS(SELECT 1 FROM entries WHERE handle_key = ?1)",
            key,
        )? {
            return Err(DbError::Invalid(HANDLE_IN_USE.into()));
        }
    }
    if !exists(
        &tx,
        "SELECT EXISTS(SELECT 1 FROM entry_types WHERE id = ?1)",
        &row.type_id,
    )? {
        return Err(DbError::Invalid(TYPE_ONLY_IN_PROJECT.into()));
    }
    insert_entry_row(&tx, "entries", &row)?;
    for (slot_id, value_json) in &group_values {
        tx.execute(
            "INSERT INTO entry_values (entry_id, slot_id, value_json) VALUES (?1, ?2, ?3)
             ON CONFLICT(entry_id, slot_id) DO NOTHING",
            params![id, slot_id, value_json],
        )?;
    }
    for (alias_id, text, is_primary, sort, key) in &aliases {
        tx.execute(
            "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort, key)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(id) DO NOTHING",
            params![alias_id, id, text, is_primary, sort, key],
        )?;
    }
    tx.commit()?;
    Ok(())
}

/// Step 3a (project file): project-slot values stay here, then the own entry leaves, then the marker.
/// Only runs once the group copy is present.
fn finish_to_group(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    if !in_group(&tx, id)? {
        return Err(DbError::Invalid("group copy is missing".into()));
    }
    tx.execute(
        "INSERT INTO main.project_slot_values (group_entry_id, slot_id, value_json)
         SELECT entry_id, slot_id, value_json FROM main.entry_values
         WHERE entry_id = ?1 AND slot_id IN (SELECT id FROM main.project_slots)
         ON CONFLICT(group_entry_id, slot_id) DO NOTHING",
        [id],
    )?;
    tx.execute("DELETE FROM main.entry_values WHERE entry_id = ?1", [id])?;
    tx.execute("DELETE FROM main.entry_aliases WHERE entry_id = ?1", [id])?;
    tx.execute("DELETE FROM main.entries WHERE id = ?1", [id])?;
    tx.execute("DELETE FROM main.entry_moves WHERE entry_id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

/// Step 2b (project file): copies the group entry, its folded values, aliases and relations here,
/// then removes the project-side rows that were folded in. One transaction.
fn copy_to_project(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    check_to_project(&tx, id)?;
    let row = entry_row(&tx, "grp", id)?.ok_or_else(|| DbError::NotFound(format!("entry {id}")))?;
    // Read the folded values before the row exists here, or the entry would read as own.
    let folded = effective_values(&tx, id)?;
    insert_entry_row(&tx, "main.entries", &row)?;
    for value in folded {
        tx.execute(
            "INSERT INTO main.entry_values (entry_id, slot_id, value_json) VALUES (?1, ?2, ?3)
             ON CONFLICT(entry_id, slot_id) DO NOTHING",
            params![id, value.slot_id, value.value_json],
        )?;
    }
    tx.execute(
        "INSERT INTO main.entry_aliases (id, entry_id, text, is_primary, sort, key)
         SELECT id, entry_id, text, is_primary, sort, key FROM grp.entry_aliases
         WHERE entry_id = ?1 AND is_primary = 1 ON CONFLICT(id) DO NOTHING",
        [id],
    )?;
    // The overlay is folded in: tombstones drop out, renames and direction or kind changes apply,
    // and project additions keep their ids so their tokens stay valid.
    tx.execute(
        &format!(
            "INSERT INTO main.relations (id, source_entry_id, target_entry_id, kind, created_at, bidirectional, alias_disabled)
             SELECT id, source_entry_id, target_entry_id, kind, created_at, bidirectional, alias_disabled
             FROM ({GROUP_RELATION_VIEW}) AS v WHERE v.source_entry_id = ?1 OR v.target_entry_id = ?1
             ON CONFLICT(id) DO NOTHING"
        ),
        [id],
    )?;
    tx.execute(
        "INSERT INTO main.relation_aliases (id, relation_id, text, sort, side)
         SELECT a.id, a.relation_id, COALESCE(o.text, a.text), a.sort, a.side FROM grp.relation_aliases a
         JOIN grp.relations r ON r.id = a.relation_id
         LEFT JOIN main.relation_alias_overrides o ON o.group_alias_id = a.id
         LEFT JOIN main.relation_overrides ro ON ro.group_relation_id = r.id
         WHERE (r.source_entry_id = ?1 OR r.target_entry_id = ?1)
           AND COALESCE(o.deleted, 0) = 0 AND COALESCE(ro.deleted, 0) = 0
         ON CONFLICT(id) DO NOTHING",
        [id],
    )?;
    tx.execute(
        "INSERT INTO main.relation_aliases (id, relation_id, text, sort, side)
         SELECT ad.id, ad.group_relation_id, ad.text, ad.sort, ad.side FROM main.relation_alias_additions ad
         JOIN grp.relations r ON r.id = ad.group_relation_id
         LEFT JOIN main.relation_overrides ro ON ro.group_relation_id = r.id
         WHERE (r.source_entry_id = ?1 OR r.target_entry_id = ?1) AND COALESCE(ro.deleted, 0) = 0
         ON CONFLICT(id) DO NOTHING",
        [id],
    )?;
    // Shared aliases go with the relations: a project row already set wins.
    tx.execute(
        "INSERT INTO main.shared_aliases (entry_id, other_entry_id, text)
         SELECT entry_id, other_entry_id, text FROM grp.shared_aliases WHERE entry_id = ?1 OR other_entry_id = ?1
         ON CONFLICT(entry_id, other_entry_id) DO NOTHING",
        [id],
    )?;
    tx.execute(
        "DELETE FROM main.relation_alias_overrides WHERE group_alias_id IN (
           SELECT a.id FROM grp.relation_aliases a JOIN grp.relations r ON r.id = a.relation_id
           WHERE r.source_entry_id = ?1 OR r.target_entry_id = ?1)",
        [id],
    )?;
    tx.execute(
        "DELETE FROM main.relation_alias_additions WHERE group_relation_id IN
           (SELECT id FROM grp.relations WHERE source_entry_id = ?1 OR target_entry_id = ?1)",
        [id],
    )?;
    tx.execute(
        "DELETE FROM main.relation_overrides WHERE group_relation_id IN
           (SELECT id FROM grp.relations WHERE source_entry_id = ?1 OR target_entry_id = ?1)",
        [id],
    )?;
    tx.execute("DELETE FROM main.inherited_entries WHERE group_entry_id = ?1", [id])?;
    tx.execute(
        "DELETE FROM main.entry_value_overrides WHERE group_entry_id = ?1",
        [id],
    )?;
    tx.execute(
        "DELETE FROM main.project_slot_values WHERE group_entry_id = ?1",
        [id],
    )?;
    tx.commit()?;
    Ok(())
}

/// Step 3b (group file): removes the entry and everything the group holds for it. Idempotent.
/// Group events lose it from their relation fields, since a project cannot write group events.
fn drop_group_source(group: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(group)?;
    tx.execute(
        "DELETE FROM relation_aliases WHERE relation_id IN
           (SELECT id FROM relations WHERE source_entry_id = ?1 OR target_entry_id = ?1)",
        [id],
    )?;
    tx.execute(
        "DELETE FROM relations WHERE source_entry_id = ?1 OR target_entry_id = ?1",
        [id],
    )?;
    tx.execute("DELETE FROM shared_aliases WHERE entry_id = ?1 OR other_entry_id = ?1", [id])?;
    tx.execute(
        "UPDATE entry_values SET value_json = (
           SELECT json_group_array(j.value) FROM json_each(entry_values.value_json) j WHERE j.value <> ?1)
         WHERE slot_id IN (SELECT id FROM slots WHERE kind = 'RELATION'
                             AND type_id IN (SELECT id FROM entry_types WHERE system_key = 'event'))
           AND json_type(entry_values.value_json) = 'array'
           AND EXISTS (SELECT 1 FROM json_each(entry_values.value_json) j WHERE j.value = ?1)",
        [id],
    )?;
    tx.execute(
        "UPDATE entry_values SET value_json = 'null'
         WHERE slot_id IN (SELECT id FROM slots WHERE kind = 'RELATION'
                             AND type_id IN (SELECT id FROM entry_types WHERE system_key = 'event'))
           AND value_json = json_quote(?1)",
        [id],
    )?;
    tx.execute("DELETE FROM entry_values WHERE entry_id = ?1", [id])?;
    tx.execute("DELETE FROM entry_aliases WHERE entry_id = ?1", [id])?;
    tx.execute("DELETE FROM graph_positions WHERE entry_id = ?1", [id])?;
    tx.execute("DELETE FROM entries WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

/// Step 4 (project file): the copy is complete and the source is gone, so only the marker is left to clear.
fn finish_to_project(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    if !is_own(&tx, id)? {
        return Err(DbError::Invalid("project copy is missing".into()));
    }
    tx.execute("DELETE FROM main.entry_moves WHERE entry_id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

/// Drops the marker of a move whose copy never happened. A failed copy wrote nothing, because it is one transaction.
fn clear_marker(conn: &Connection, id: &str) -> Result<()> {
    conn.execute("DELETE FROM main.entry_moves WHERE entry_id = ?1", [id])?;
    Ok(())
}

/// A group cannot count the dates of an event on a calendar that only this project has.
fn ensure_calendar_in_group(conn: &Connection, id: &str) -> Result<()> {
    if when_slot_of(conn, id)?.is_none() {
        return Ok(());
    }
    let Some(ruleset) = event_when(conn, id)?.ruleset_id else {
        return Ok(());
    };
    let own: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM main.calendar_rulesets WHERE id = ?1)",
        [&ruleset],
        |r| r.get(0),
    )?;
    if own {
        return Err(DbError::Invalid(CALENDAR_ONLY_IN_PROJECT.into()));
    }
    Ok(())
}

/// Moves an own entry into the group. `group` is a writable connection to the project's group file.
pub fn move_to_group(conn: &Connection, group: &Connection, id: &str) -> Result<()> {
    require_group(conn)?;
    ensure_calendar_in_group(conn, id)?;
    mark(conn, id, Direction::ToGroup)?;
    if let Err(e) = copy_to_group(conn, group, id) {
        let _ = clear_marker(conn, id);
        return Err(e);
    }
    finish_to_group(conn, id)
}

/// Moves a group entry into this project. `group` is a writable connection to the group file.
/// If the source delete fails, the marker stays and `recover_entry_moves` finishes at the next open.
pub fn move_to_project(conn: &Connection, group: &Connection, id: &str) -> Result<()> {
    require_group(conn)?;
    mark(conn, id, Direction::ToProject)?;
    if let Err(e) = copy_to_project(conn, id) {
        let _ = clear_marker(conn, id);
        return Err(e);
    }
    drop_group_source(group, id)?;
    finish_to_project(conn, id)
}

/// Reads what a move would change. Reports a refusal in `blocked_reason` rather than failing.
pub fn preview(conn: &Connection, id: &str) -> Result<MovePreview> {
    require_group(conn)?;
    if is_own(conn, id)? {
        let values = count(
            conn,
            "SELECT count(*) FROM main.entry_values WHERE entry_id = ?1",
            id,
        )?;
        let aliases = count(
            conn,
            "SELECT count(*) FROM main.entry_aliases WHERE entry_id = ?1 AND is_primary = 1",
            id,
        )?;
        let kept = relation_ends(conn, id)?;
        return Ok(MovePreview {
            entry_id: id.into(),
            direction: Direction::ToGroup,
            values,
            aliases,
            relations_moved: 0,
            relations_to_group_entries: 0,
            relations_kept: kept,
            group_event_links: 0,
            affects_group_relations: false,
            blocked_reason: refusal(check_to_group(conn, id))?,
        });
    }
    let relations = group_relations(conn, id)?;
    let mut to_group_entries = 0;
    for relation in &relations {
        let other = if relation.source == id {
            &relation.target
        } else {
            &relation.source
        };
        if in_group(conn, other)? {
            to_group_entries += 1;
        }
    }
    let aliases = count(
        conn,
        "SELECT count(*) FROM grp.entry_aliases WHERE entry_id = ?1 AND is_primary = 1",
        id,
    )?;
    let events = count(
        conn,
        "SELECT count(DISTINCT v.entry_id) FROM grp.entry_values v
         WHERE v.slot_id IN (SELECT id FROM grp.slots WHERE kind = 'RELATION'
                               AND type_id IN (SELECT id FROM grp.entry_types WHERE system_key = 'event'))
           AND EXISTS (SELECT 1 FROM json_each(v.value_json) j WHERE j.value = ?1)",
        id,
    )?;
    Ok(MovePreview {
        entry_id: id.into(),
        direction: Direction::ToProject,
        values: effective_values(conn, id)?.len() as i64,
        aliases,
        relations_moved: relations.len() as i64,
        relations_to_group_entries: to_group_entries,
        relations_kept: relation_ends(conn, id)?,
        group_event_links: events,
        affects_group_relations: !relations.is_empty(),
        blocked_reason: refusal(check_to_project(conn, id))?,
    })
}

/// Project relations that name this entry. They stay in the project during a move.
fn relation_ends(conn: &Connection, id: &str) -> Result<i64> {
    count(
        conn,
        "SELECT count(*) FROM main.relations WHERE source_entry_id = ?1 OR target_entry_id = ?1",
        id,
    )
}

/// Opens the group file for writing. Refuses a file whose `meta.id` is not the project's `group_id`.
pub fn open_group_for(conn: &Connection, path: &Path) -> Result<Connection> {
    let group = open_group(path)?;
    if meta_get(&group, "id")? != meta_get(conn, "group_id")? {
        return Err(DbError::Invalid(NO_GROUP.into()));
    }
    Ok(group)
}

/// Finishes or undoes the moves left by an interruption. Called when a project opens with its group attached.
/// Does nothing, and leaves the markers, when the group is not available. Returns the number of markers found.
pub fn recover_entry_moves(conn: &Connection, group_path: &Path) -> Result<usize> {
    if !group_available(conn)? {
        return Ok(0);
    }
    let pending: Vec<(String, String)> = {
        let mut stmt = conn.prepare(
            "SELECT entry_id, direction FROM main.entry_moves ORDER BY started_at, entry_id",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    if pending.is_empty() {
        return Ok(0);
    }
    let group = open_group_for(conn, group_path)?;
    for (id, direction) in &pending {
        match Direction::parse(direction) {
            Some(Direction::ToGroup) if in_group(conn, id)? => finish_to_group(conn, id)?,
            Some(Direction::ToProject) if is_own(conn, id)? => {
                drop_group_source(&group, id)?;
                finish_to_project(conn, id)?;
            }
            _ => clear_marker(conn, id)?,
        }
    }
    log::info!("entry moves recovered count={}", pending.len());
    Ok(pending.len())
}

#[cfg(test)]
mod tests;
