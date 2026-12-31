//! Leaves the group: the group's data that the project sees becomes the project's own, with the
//! project's overrides folded in and every id kept, then the group link is cleared. One write
//! transaction on the project file; the group file is attached read-only and never written.

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};

use super::effective_entries::group_available;
use super::entry_move::NO_GROUP;
use super::join_group::{fits, free_name_among, remap_choices};
use super::open::{DbError, Result};
use super::relation_overlay::GROUP_RELATION_VIEW;
use super::tx::begin_write;
use super::types::EVENT_SYSTEM_KEY;

/// Project tables that only make sense next to a group. Leaving empties them.
const OVERLAY_TABLES: [&str; 10] = [
    "project_slot_values",
    "project_slots",
    "project_slot_overrides",
    "entry_value_overrides",
    "entry_name_overrides",
    "inherited_entries",
    "relation_overrides",
    "relation_alias_overrides",
    "relation_alias_additions",
    "event_placement_overrides",
];

/// Copies the group's data into the project and clears the group link. Needs the group attached as `grp`.
/// Refuses, changing nothing, while a move is unfinished or an own handle is also a group handle.
pub fn leave_group(conn: &Connection) -> Result<()> {
    let tx = begin_write(conn)?;
    leave_in(&tx)?;
    tx.commit()?;
    if let Err(e) = conn.execute_batch("DETACH DATABASE grp") {
        log::error!("group not detached after leaving: {e}");
    }
    Ok(())
}

/// The leave, inside the caller's write transaction. The group stays attached until the caller detaches it.
pub(crate) fn leave_in(tx: &Connection) -> Result<()> {
    if !group_available(tx)? {
        return Err(DbError::Invalid(NO_GROUP.into()));
    }
    refuse_conflicts(tx)?;
    // Entries in both files count as the project's, so only the others are copied.
    tx.execute_batch(
        "CREATE TEMP TABLE leaving (id TEXT PRIMARY KEY NOT NULL);
         INSERT INTO temp.leaving SELECT id FROM grp.entries g WHERE NOT EXISTS (SELECT 1 FROM main.entries m WHERE m.id = g.id);",
    )?;
    let merge = copy_types(tx)?;
    copy_timeline_setup(tx)?;
    copy_entries(tx)?;
    // After the entries, so the values folded in from overrides have their field links rewritten too.
    if let Some((own, group)) = merge {
        merge_type_into(tx, &own, &group)?;
    }
    copy_relations(tx)?;
    fold_placements(tx)?;
    renumber_all(tx)?;
    for table in OVERLAY_TABLES {
        tx.execute(&format!("DELETE FROM main.{table}"), [])?;
    }
    tx.execute_batch(
        "DROP TABLE temp.leaving;
         DELETE FROM main.meta WHERE key IN ('group_id', 'group_path');",
    )?;
    Ok(())
}

fn refuse_conflicts(tx: &Connection) -> Result<()> {
    let moving: bool = tx.query_row("SELECT EXISTS (SELECT 1 FROM main.entry_moves)", [], |r| r.get(0))?;
    if moving {
        return Err(DbError::Refused("moveInProgress"));
    }
    refuse_shared_handles(tx, "grp")?;
    let doubled: bool = tx.query_row(
        &format!(
            "SELECT EXISTS (SELECT 1 FROM (
               SELECT source_entry_id, target_entry_id, kind FROM main.relations
               UNION ALL
               SELECT source_entry_id, target_entry_id, kind FROM ({GROUP_RELATION_VIEW} AND r.id NOT IN (SELECT id FROM main.relations))
             ) GROUP BY source_entry_id, target_entry_id, kind HAVING count(*) > 1)"
        ),
        [],
        |r| r.get(0),
    )?;
    if doubled {
        return Err(DbError::Refused("relationClash"));
    }
    // Alias texts are unique per relation side, and the group may have added one that the project added too.
    let doubled_alias: bool = tx.query_row(
        "SELECT EXISTS (SELECT 1 FROM (
           SELECT a.relation_id, a.side, COALESCE(o.text, a.text) AS text FROM grp.relation_aliases a
           LEFT JOIN main.relation_alias_overrides o ON o.group_alias_id = a.id
           LEFT JOIN main.relation_overrides ro ON ro.group_relation_id = a.relation_id
           WHERE COALESCE(o.deleted, 0) = 0 AND COALESCE(ro.deleted, 0) = 0
           UNION ALL
           SELECT ad.group_relation_id, ad.side, ad.text FROM main.relation_alias_additions ad
           LEFT JOIN main.relation_overrides ro ON ro.group_relation_id = ad.group_relation_id
           WHERE COALESCE(ro.deleted, 0) = 0
         ) GROUP BY relation_id, side, text HAVING count(*) > 1)",
        [],
        |r| r.get(0),
    )?;
    if doubled_alias {
        return Err(DbError::Refused("aliasClash"));
    }
    Ok(())
}

/// Refuses, naming them, while own entries have handles that entries of the attached group also have.
pub(crate) fn refuse_shared_handles(tx: &Connection, schema: &str) -> Result<()> {
    let handles: Vec<String> = tx
        .prepare(&format!(
            "SELECT DISTINCT m.handle FROM main.entries m JOIN {schema}.entries g ON g.handle_key = m.handle_key AND g.id <> m.id
             ORDER BY m.handle"
        ))?
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    if handles.is_empty() {
        return Ok(());
    }
    Err(DbError::HandlesInUse(handles))
}

/// The group's types with their slots, the slot overrides applied, then the project's slots on them. Returns the own
/// and the group's event type when both exist: the own one is merged into the copy once the entries are in.
fn copy_types(tx: &Connection) -> Result<Option<(String, String)>> {
    let event_type = |schema: &str| -> Result<Option<String>> {
        Ok(tx
            .query_row(&format!("SELECT id FROM {schema}.entry_types WHERE system_key = ?1"), [EVENT_SYSTEM_KEY], |r| r.get(0))
            .optional()?)
    };
    let own_event = event_type("main")?;
    let group_event = event_type("grp")?;
    let merge = own_event.zip(group_event);
    if let Some((own, _)) = &merge {
        // Only one event type can hold the system key; the group's stood in for this one while grouped.
        tx.execute("UPDATE main.entry_types SET system_key = NULL WHERE id = ?1", [own])?;
    }
    tx.execute_batch(
        "INSERT INTO main.entry_types (id, name, color, shape, sort, system_key, undeletable)
           SELECT id, name, color, shape, sort, system_key, undeletable FROM grp.entry_types;
         INSERT INTO main.slots (id, type_id, name, kind, required, show_in_list, options_json, sort, system_key, system)
           SELECT g.id, g.type_id,
                  CASE WHEN o.group_slot_id IS NULL THEN g.name ELSE o.name END, g.kind,
                  CASE WHEN o.group_slot_id IS NULL THEN g.required ELSE o.required END,
                  CASE WHEN o.group_slot_id IS NULL THEN g.show_in_list ELSE o.show_in_list END,
                  CASE WHEN o.group_slot_id IS NULL THEN g.options_json ELSE o.options_json END,
                  g.sort, g.system_key, g.system
           FROM grp.slots g LEFT JOIN main.project_slot_overrides o ON o.group_slot_id = g.id;
         INSERT INTO main.slots (id, type_id, name, kind, required, show_in_list, options_json, sort)
           SELECT id, group_type_id, name, kind, required, show_in_list, options_json, sort FROM main.project_slots
           WHERE group_type_id IN (SELECT id FROM grp.entry_types);",
    )?;
    Ok(merge)
}

/// Moves the entries of type `from` onto type `into`, then removes `from`. A slot of `from` that `into` has too, by
/// system key or by name and kind, with options that keep the values' meaning, gives it its values; any other slot
/// moves to `into` with its values, renamed when `into` has its name. The rules are the join's.
fn merge_type_into(tx: &Connection, from: &str, into: &str) -> Result<()> {
    let slots: Vec<(String, Option<String>, String, String, Option<String>)> = tx
        .prepare("SELECT id, system_key, name, kind, options_json FROM main.slots WHERE type_id = ?1 ORDER BY sort, id")?
        .query_map([from], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let types = HashMap::from([(from.to_string(), into.to_string())]);
    let mut taken = HashSet::new();
    let mut rewrites = vec![(from.to_string(), into.to_string())];
    for (id, system_key, name, kind, options) in slots {
        let target: Option<(String, Option<String>)> = tx
            .query_row(
                "SELECT id, options_json FROM main.slots WHERE type_id = ?1
                   AND CASE WHEN ?2 IS NULL THEN system_key IS NULL AND name = ?3 AND kind = ?4 ELSE system_key = ?2 END
                 ORDER BY sort, id LIMIT 1",
                params![into, system_key, name, kind],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let matched = target
            .filter(|(target, _)| !taken.contains(target))
            .and_then(|(target, target_options)| fits(&kind, options.as_deref(), target_options.as_deref(), &types).map(|c| (target, c)));
        match matched {
            Some((target, choices)) => {
                remap_choices(tx, &id, &kind, &choices)?;
                tx.execute("DELETE FROM main.slots WHERE id = ?1", [&id])?;
                rewrites.push((id, target.clone()));
                taken.insert(target);
            }
            // The standby type's fields that nothing uses were never shown, so they do not come along.
            None if !in_use(tx, &id)? => {
                tx.execute("DELETE FROM main.slots WHERE id = ?1", [&id])?;
            }
            None => {
                let names: HashSet<String> = tx
                    .prepare("SELECT name FROM main.slots WHERE type_id = ?1")?
                    .query_map([into], |r| r.get(0))?
                    .collect::<rusqlite::Result<_>>()?;
                tx.execute(
                    "UPDATE main.slots SET type_id = ?2, name = ?3 WHERE id = ?1",
                    params![id, into, free_name_among(&names, &name)],
                )?;
            }
        }
    }
    tx.execute("DELETE FROM main.entry_types WHERE id = ?1", [from])?;
    rewrite_everywhere(tx, &rewrites)
}

/// Every text column of the project file, as `(table, column)`.
fn text_columns(tx: &Connection) -> Result<Vec<(String, String)>> {
    let mut stmt = tx.prepare(
        "SELECT t.name, c.name FROM main.sqlite_master t JOIN pragma_table_info(t.name, 'main') c
         WHERE t.type = 'table' AND t.name NOT LIKE 'sqlite_%' AND c.type = 'TEXT'",
    )?;
    let columns = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(columns.collect::<rusqlite::Result<_>>()?)
}

/// Whether any text cell outside the slot's own row names the slot: a value, a link, an option.
fn in_use(tx: &Connection, slot: &str) -> Result<bool> {
    for (table, column) in text_columns(tx)? {
        let sql = format!("SELECT EXISTS (SELECT 1 FROM main.\"{table}\" WHERE instr(\"{column}\", ?1) > 0)");
        if table != "slots" && tx.query_row(&sql, [slot], |r| r.get::<_, bool>(0))? {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Replaces each old id with its new one in every text cell of the project file, one pass per column: field links in
/// scene text and snapshots, values, type and slot references in options and settings. Ids are UUIDs, so a plain
/// replace touches only that id. Delete the rows that the old ids name first, or their own ids would change too.
pub(crate) fn rewrite_everywhere(tx: &Connection, pairs: &[(String, String)]) -> Result<()> {
    let columns = text_columns(tx)?;
    for chunk in pairs.chunks(200) {
        let values: Vec<&str> = chunk.iter().flat_map(|(old, new)| [old.as_str(), new.as_str()]).collect();
        for (table, column) in &columns {
            let mut set = format!("\"{column}\"");
            let mut found = Vec::new();
            for i in 0..chunk.len() {
                set = format!("replace({set}, ?{}, ?{})", 2 * i + 1, 2 * i + 2);
                found.push(format!("instr(\"{column}\", ?{}) > 0", 2 * i + 1));
            }
            let sql = format!("UPDATE main.\"{table}\" SET \"{column}\" = {set} WHERE {}", found.join(" OR "));
            tx.execute(&sql, rusqlite::params_from_iter(&values))?;
        }
    }
    Ok(())
}

/// The group's calendars and lanes.
fn copy_timeline_setup(tx: &Connection) -> Result<()> {
    tx.execute_batch(
        "INSERT INTO main.calendar_rulesets (id, name, hours_per_day, minutes_per_hour, sort, offset_hours)
           SELECT id, name, hours_per_day, minutes_per_hour, sort, offset_hours FROM grp.calendar_rulesets;
         INSERT INTO main.calendar_months (ruleset_id, ordinal, name, days)
           SELECT ruleset_id, ordinal, name, days FROM grp.calendar_months;
         INSERT INTO main.lanes (id, name, sort, shape, color, ruleset_id)
           SELECT id, name, sort, shape, color, ruleset_id FROM grp.lanes;",
    )?;
    Ok(())
}

/// The group's entries with the project's names, their values with the overrides and project slot values
/// folded in, and their aliases. The group's event links stay behind: a project never shows them.
fn copy_entries(tx: &Connection) -> Result<()> {
    tx.execute_batch(
        "INSERT INTO main.entries (id, type_id, created_at, updated_at, handle, handle_key, name, handle_sync)
           SELECT g.id, g.type_id, g.created_at, g.updated_at, g.handle, g.handle_key, COALESCE(o.name, g.name), g.handle_sync
           FROM grp.entries g JOIN temp.leaving l ON l.id = g.id
           LEFT JOIN main.entry_name_overrides o ON o.group_entry_id = g.id;
         INSERT INTO main.entry_values (entry_id, slot_id, value_json)
           SELECT g.entry_id, g.slot_id, COALESCE(o.value_json, g.value_json)
           FROM grp.entry_values g JOIN temp.leaving l ON l.id = g.entry_id
           LEFT JOIN main.entry_value_overrides o ON o.group_entry_id = g.entry_id AND o.slot_id = g.slot_id
           UNION ALL
           SELECT o.group_entry_id, o.slot_id, o.value_json
           FROM main.entry_value_overrides o JOIN temp.leaving l ON l.id = o.group_entry_id
           WHERE NOT EXISTS (SELECT 1 FROM grp.entry_values g WHERE g.entry_id = o.group_entry_id AND g.slot_id = o.slot_id)
           UNION ALL
           SELECT p.group_entry_id, p.slot_id, p.value_json
           FROM main.project_slot_values p JOIN temp.leaving l ON l.id = p.group_entry_id
           WHERE p.slot_id IN (SELECT id FROM main.slots);
         INSERT INTO main.entry_aliases (id, entry_id, text, is_primary, sort, key)
           SELECT a.id, a.entry_id, a.text, a.is_primary, a.sort, a.key
           FROM grp.entry_aliases a JOIN temp.leaving l ON l.id = a.entry_id;",
    )?;
    Ok(())
}

/// The group's relations as the project saw them: tombstones dropped, kind and direction overrides applied,
/// aliases renamed or dropped, project additions kept with their ids. Then the shared aliases, the project's winning.
fn copy_relations(tx: &Connection) -> Result<()> {
    tx.execute_batch(&format!(
        "INSERT INTO main.relations (id, source_entry_id, target_entry_id, kind, created_at, bidirectional, alias_disabled)
           SELECT id, source_entry_id, target_entry_id, kind, created_at, bidirectional, alias_disabled
           FROM ({GROUP_RELATION_VIEW} AND r.id NOT IN (SELECT id FROM main.relations));
         INSERT INTO main.relation_aliases (id, relation_id, text, sort, side)
           SELECT a.id, a.relation_id, COALESCE(o.text, a.text), a.sort, a.side FROM grp.relation_aliases a
           JOIN grp.relations r ON r.id = a.relation_id
           LEFT JOIN main.relation_alias_overrides o ON o.group_alias_id = a.id
           LEFT JOIN main.relation_overrides ro ON ro.group_relation_id = r.id
           WHERE COALESCE(o.deleted, 0) = 0 AND COALESCE(ro.deleted, 0) = 0
             AND a.id NOT IN (SELECT id FROM main.relation_aliases);
         INSERT INTO main.relation_aliases (id, relation_id, text, sort, side)
           SELECT ad.id, ad.group_relation_id, ad.text, ad.sort, ad.side FROM main.relation_alias_additions ad
           JOIN grp.relations r ON r.id = ad.group_relation_id
           LEFT JOIN main.relation_overrides ro ON ro.group_relation_id = r.id
           WHERE COALESCE(ro.deleted, 0) = 0;
         INSERT INTO main.shared_aliases (entry_id, other_entry_id, text)
           SELECT entry_id, other_entry_id, text FROM grp.shared_aliases WHERE true
           ON CONFLICT(entry_id, other_entry_id) DO NOTHING;"
    ))?;
    Ok(())
}

/// The lane each event showed on becomes its own placement: the project's override, else its own row, else the
/// group's default. An override of no lane leaves no row.
fn fold_placements(tx: &Connection) -> Result<()> {
    tx.execute_batch(
        "DELETE FROM main.event_placements WHERE entry_id IN (SELECT group_entry_id FROM main.event_placement_overrides);
         INSERT INTO main.event_placements (entry_id, lane_id)
           SELECT group_entry_id, lane_id FROM main.event_placement_overrides
           WHERE lane_id IS NOT NULL AND group_entry_id IN (SELECT id FROM main.entries);
         INSERT INTO main.event_placements (entry_id, lane_id)
           SELECT g.entry_id, g.lane_id FROM grp.event_placements g JOIN temp.leaving l ON l.id = g.entry_id
           WHERE NOT EXISTS (SELECT 1 FROM main.event_placement_overrides o WHERE o.group_entry_id = g.entry_id)
             AND NOT EXISTS (SELECT 1 FROM main.event_placements m WHERE m.entry_id = g.entry_id);",
    )?;
    Ok(())
}

/// Sets `sort` to the order the project showed: `rank` puts the rows of one file before the other's.
fn renumber(tx: &Connection, table: &str, partition: &str, order: &str) -> Result<()> {
    tx.execute(
        &format!(
            "UPDATE main.{table} SET sort = (SELECT n FROM (
               SELECT id, row_number() OVER (PARTITION BY {partition} ORDER BY {order}) - 1 AS n FROM main.{table}
             ) r WHERE r.id = {table}.id)"
        ),
        [],
    )?;
    Ok(())
}

/// Own types and lanes listed before the group's, the group's calendars before the own ones, and a group
/// type's slots before the project's slots on it.
fn renumber_all(tx: &Connection) -> Result<()> {
    renumber(tx, "entry_types", "1", "id IN (SELECT id FROM grp.entry_types), sort, id")?;
    renumber(tx, "lanes", "1", "id IN (SELECT id FROM grp.lanes), sort, id")?;
    renumber(tx, "calendar_rulesets", "1", "id NOT IN (SELECT id FROM grp.calendar_rulesets), sort, id")?;
    renumber(tx, "slots", "type_id", "(system_key IS 'when') DESC, id NOT IN (SELECT id FROM grp.slots), sort, id")
}

#[cfg(test)]
pub(crate) mod tests;
