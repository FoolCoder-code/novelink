//! Joins a group: a project on its own becomes a member that reads the group's data. The group file is attached
//! read-only and never written; the project keeps every own entry, with its ids.

use std::path::Path;

use rusqlite::{Connection, OptionalExtension, params};

use super::effective_entries::group_available;
use super::entry_move::NO_GROUP;
use super::leave_group::{refuse_shared_handles, rewrite_id};
use super::open::{DbError, GroupStatus, Result, attach_group, meta_get};
use super::tx::begin_write;
use super::types::{EVENT_SYSTEM_KEY, ensure_event_type};

pub const ALREADY_GROUPED: &str = "專案已在群組中 The project is already in a group";
/// The IPC code of a project that holds rows with the group's ids, as one that left this group does.
pub const HOLDS_GROUP_DATA: &str = "holdsGroupData";

/// Links the project to the group in `group_file`, whose `meta.id` must be `group_id`. Refuses, changing nothing, when
/// the project already has a group, already holds the group's rows, or has a handle that the group has too.
pub fn join_group(conn: &Connection, group_file: &Path, group_id: &str) -> Result<()> {
    if meta_get(conn, "group_id")?.is_some() {
        return Err(DbError::Invalid(ALREADY_GROUPED.into()));
    }
    if attach_group(conn, group_file, group_id) != GroupStatus::Attached {
        return Err(DbError::Invalid(NO_GROUP.into()));
    }
    let joined = join_attached(conn, group_file, group_id);
    // The window opens the file again, which attaches the group by the new link.
    if let Err(e) = conn.execute_batch("DETACH DATABASE grp") {
        log::error!("group not detached after joining: {e}");
    }
    joined
}

fn join_attached(conn: &Connection, group_file: &Path, group_id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    if meta_get(&tx, "group_id")?.is_some() {
        return Err(DbError::Invalid(ALREADY_GROUPED.into()));
    }
    if !group_available(&tx)? {
        return Err(DbError::Invalid(NO_GROUP.into()));
    }
    let overlap: bool = tx.query_row(
        "SELECT EXISTS (SELECT 1 FROM main.entries WHERE id IN (SELECT id FROM grp.entries))
             OR EXISTS (SELECT 1 FROM main.entry_types WHERE id IN (SELECT id FROM grp.entry_types))
             OR EXISTS (SELECT 1 FROM main.lanes WHERE id IN (SELECT id FROM grp.lanes))
             OR EXISTS (SELECT 1 FROM main.calendar_rulesets WHERE id IN (SELECT id FROM grp.calendar_rulesets))",
        [],
        |r| r.get(0),
    )?;
    if overlap {
        return Err(DbError::Refused(HOLDS_GROUP_DATA));
    }
    refuse_shared_handles(&tx)?;
    merge_event_type(&tx)?;
    tx.execute(
        "INSERT INTO main.meta (key, value) VALUES ('group_id', ?1), ('group_path', ?2)",
        params![group_id, group_file.to_string_lossy()],
    )?;
    tx.commit()?;
    Ok(())
}

/// Own events take the group's event type, which stands in for the own one while grouped. A slot that matches a group
/// slot by system key, or by name and kind, gives it its values; any other becomes a project slot with its id. A
/// fresh own event type then stands by for when the group cannot be read.
fn merge_event_type(tx: &Connection) -> Result<()> {
    let find = |schema: &str| -> Result<Option<String>> {
        Ok(tx
            .query_row(&format!("SELECT id FROM {schema}.entry_types WHERE system_key = ?1"), [EVENT_SYSTEM_KEY], |r| r.get(0))
            .optional()?)
    };
    let (Some(own), Some(group)) = (find("main")?, find("grp")?) else {
        return Ok(());
    };
    let slots: Vec<(String, Option<String>, String, String)> = tx
        .prepare("SELECT id, system_key, name, kind FROM main.slots WHERE type_id = ?1 ORDER BY sort, id")?
        .query_map([&own], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
        .collect::<rusqlite::Result<_>>()?;
    for (id, system_key, name, kind) in slots {
        let target: Option<String> = tx
            .query_row(
                "SELECT id FROM grp.slots WHERE type_id = ?1
                   AND CASE WHEN ?2 IS NULL THEN system_key IS NULL AND name = ?3 AND kind = ?4 ELSE system_key = ?2 END
                 ORDER BY sort, id LIMIT 1",
                params![group, system_key, name, kind],
                |r| r.get(0),
            )
            .optional()?;
        match target {
            Some(target) => {
                tx.execute("UPDATE main.entry_values SET slot_id = ?2 WHERE slot_id = ?1", params![id, target])?;
                rewrite_id(tx, &id, &target)?;
            }
            None => {
                tx.execute(
                    "INSERT INTO main.project_slots (id, group_type_id, name, kind, required, show_in_list, options_json, sort)
                     SELECT id, ?2, name, kind, required, show_in_list, options_json,
                            (SELECT COALESCE(MAX(sort), -1) + 1 FROM main.project_slots WHERE group_type_id = ?2)
                     FROM main.slots WHERE id = ?1",
                    params![id, group],
                )?;
            }
        }
        tx.execute("DELETE FROM main.slots WHERE id = ?1", [&id])?;
    }
    tx.execute("UPDATE main.entries SET type_id = ?2 WHERE type_id = ?1", params![own, group])?;
    for table in ["slots", "project_slots"] {
        tx.execute(
            &format!(
                "UPDATE main.{table} SET options_json = json_set(options_json, '$.targetTypeId', ?2)
                 WHERE json_valid(options_json) AND json_extract(options_json, '$.targetTypeId') = ?1"
            ),
            params![own, group],
        )?;
    }
    tx.execute("DELETE FROM main.entry_types WHERE id = ?1", [&own])?;
    ensure_event_type(tx)
}

#[cfg(test)]
mod tests;
