//! Joins a group: a project on its own becomes a member that reads the group's data. The group file is attached
//! read-only and never written; the project keeps every own entry, with its ids.

use std::path::Path;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::effective_entries::{group_available, schema_available};
use super::entry_move::NO_GROUP;
use super::leave_group::{leave_in, refuse_shared_handles, rewrite_everywhere};
use super::open::{DbError, GroupStatus, Result, attach_group, attach_group_as, detach, meta_get};
use super::tx::begin_write;
use super::types::{EVENT_SYSTEM_KEY, ensure_event_type};

pub const ALREADY_GROUPED: &str = "專案已在群組中 The project is already in a group";
/// The IPC code of a project that holds rows with the group's ids, as one that left this group does.
pub const HOLDS_GROUP_DATA: &str = "holdsGroupData";

/// Links the project to the group in `group_file`, whose `meta.id` must be `group_id`. Refuses, changing nothing, when
/// the project already has a group, already holds the group's rows, or has a handle that the group has too.
pub fn join_group(conn: &Connection, group_file: &Path, group_id: &str, mode: SameNames) -> Result<()> {
    if meta_get(conn, "group_id")?.is_some() {
        return Err(DbError::Invalid(ALREADY_GROUPED.into()));
    }
    if attach_group(conn, group_file, group_id) != GroupStatus::Attached {
        return Err(DbError::Invalid(NO_GROUP.into()));
    }
    let joined = begin_write(conn).map_err(DbError::from).and_then(|tx| {
        join_in(&tx, "grp", group_file, group_id, mode)?;
        Ok(tx.commit()?)
    });
    // The window opens the file again, which attaches the group by the new link.
    if let Err(e) = conn.execute_batch("DETACH DATABASE grp") {
        log::error!("group not detached after joining: {e}");
    }
    joined
}

/// The schema a change attaches the new group as, while the old one is still `grp`.
const NEW_GROUP: &str = "grp_new";

/// Leaves the attached group and joins the one in `group_file` in one write transaction, so the file is left in its
/// old group or in the new one, never in neither. The new group is attached as `grp_new` while it runs. On success both
/// groups are detached, and the caller opens the file again; on failure the old group stays attached.
pub fn change_group(conn: &Connection, group_file: &Path, group_id: &str, mode: SameNames) -> Result<()> {
    if attach_group_as(conn, group_file, group_id, NEW_GROUP) != GroupStatus::Attached {
        return Err(DbError::Invalid(NO_GROUP.into()));
    }
    let changed = begin_write(conn).map_err(DbError::from).and_then(|tx| {
        leave_in(&tx)?;
        join_in(&tx, NEW_GROUP, group_file, group_id, mode)?;
        Ok(tx.commit()?)
    });
    detach(conn, NEW_GROUP);
    if changed.is_ok() {
        detach(conn, "grp");
    }
    changed
}

/// The join, inside the caller's write transaction, with the group attached as `g` (a fixed name of this crate's).
fn join_in(tx: &Connection, g: &str, group_file: &Path, group_id: &str, mode: SameNames) -> Result<()> {
    if meta_get(tx, "group_id")?.is_some() {
        return Err(DbError::Invalid(ALREADY_GROUPED.into()));
    }
    if !schema_available(tx, g)? {
        return Err(DbError::Invalid(NO_GROUP.into()));
    }
    let overlap: bool = tx.query_row(
        &format!(
            "SELECT EXISTS (SELECT 1 FROM main.entries WHERE id IN (SELECT id FROM {g}.entries))
                 OR EXISTS (SELECT 1 FROM main.entry_types WHERE id IN (SELECT id FROM {g}.entry_types))
                 OR EXISTS (SELECT 1 FROM main.lanes WHERE id IN (SELECT id FROM {g}.lanes))
                 OR EXISTS (SELECT 1 FROM main.calendar_rulesets WHERE id IN (SELECT id FROM {g}.calendar_rulesets))"
        ),
        [],
        |r| r.get(0),
    )?;
    if overlap {
        return Err(DbError::Refused(HOLDS_GROUP_DATA));
    }
    refuse_shared_handles(tx, g)?;
    merge_calendars(tx, g, mode)?;
    merge_types(tx, g, &type_pairs(tx, g, mode)?)?;
    tx.execute(
        "INSERT INTO main.meta (key, value) VALUES ('group_id', ?1), ('group_path', ?2)",
        params![group_id, group_file.to_string_lossy()],
    )?;
    Ok(())
}

/// Same-name types merge into the group's, or both stay. Event types always merge.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SameNames {
    Keep,
    Merge,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SameCalendar {
    pub name: String,
    /// Same months, hours per day, minutes per hour and offset: it can merge into the group's.
    pub same_settings: bool,
}

/// Names that the project and a group both use, for the join dialog.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SameNamesFound {
    pub types: Vec<String>,
    pub calendars: Vec<SameCalendar>,
}

/// What the project would share by name with the group in `target`. A project in a group counts its group's rows as
/// its own, since changing group copies them first.
pub fn same_names(project: &Connection, target: &Connection) -> Result<SameNamesFound> {
    let mut schemas = vec!["main"];
    if group_available(project)? {
        schemas.push("grp");
    }
    let mut own_types = BTreeSet::new();
    let mut own_calendars: BTreeMap<String, Vec<CalendarSettings>> = BTreeMap::new();
    for schema in schemas {
        own_types.extend(type_names(project, schema)?);
        for (name, _, settings) in calendar_rows(project, schema)? {
            own_calendars.entry(name).or_default().push(settings);
        }
    }
    let types = type_names(target, "main")?.into_iter().filter(|n| own_types.contains(n)).collect::<BTreeSet<_>>();
    let calendars = calendar_rows(target, "main")?
        .into_iter()
        .filter_map(|(name, _, settings)| {
            own_calendars.get(&name).map(|own| SameCalendar { same_settings: own.iter().all(|o| *o == settings), name })
        })
        .collect();
    Ok(SameNamesFound { types: types.into_iter().collect(), calendars })
}

/// The refusals a join or change to the group in `target` would meet whatever is chosen for same names: shared ids
/// (as a project that left it holds) and shared handles. A project in a group counts its group's rows too.
pub fn refuse_shared_rows(project: &Connection, target: &Connection) -> Result<()> {
    let mut schemas = vec!["main"];
    if group_available(project)? {
        schemas.push("grp");
    }
    let rows = |conn: &Connection, schema: &str, sql: &str| -> Result<Vec<(String, String)>> {
        let mut stmt = conn.prepare(&sql.replace("{s}", schema))?;
        let found = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(found.collect::<rusqlite::Result<_>>()?)
    };
    const IDS: &str = "SELECT id, '' FROM {s}.entries UNION ALL SELECT id, '' FROM {s}.entry_types
                       UNION ALL SELECT id, '' FROM {s}.lanes UNION ALL SELECT id, '' FROM {s}.calendar_rulesets";
    const HANDLES: &str = "SELECT handle_key, COALESCE(handle, '') FROM {s}.entries WHERE handle_key IS NOT NULL";
    let target_ids: HashSet<String> = rows(target, "main", IDS)?.into_iter().map(|(id, _)| id).collect();
    let target_keys: HashSet<String> = rows(target, "main", HANDLES)?.into_iter().map(|(key, _)| key).collect();
    let (mut overlap, mut handles) = (false, BTreeSet::new());
    for schema in &schemas {
        overlap |= rows(project, schema, IDS)?.iter().any(|(id, _)| target_ids.contains(id));
        handles.extend(rows(project, schema, HANDLES)?.into_iter().filter(|(key, _)| target_keys.contains(key)).map(|(_, handle)| handle));
    }
    if overlap {
        return Err(DbError::Refused(HOLDS_GROUP_DATA));
    }
    if !handles.is_empty() {
        return Err(DbError::HandlesInUse(handles.into_iter().collect()));
    }
    Ok(())
}

/// The refusals a change to the group in `target` would meet once the project left its group, checked before it
/// leaves: shared rows, and same-name calendars that cannot merge.
pub fn refuse_before_change(project: &Connection, target: &Connection, mode: SameNames) -> Result<()> {
    refuse_shared_rows(project, target)?;
    let refused: Vec<String> = same_names(project, target)?
        .calendars
        .into_iter()
        .filter(|c| mode == SameNames::Keep || !c.same_settings)
        .map(|c| c.name)
        .collect();
    if !refused.is_empty() {
        return Err(DbError::CalendarsInUse(refused));
    }
    Ok(())
}

fn type_names(conn: &Connection, schema: &str) -> Result<Vec<String>> {
    let mut stmt = conn.prepare(&format!("SELECT name FROM {schema}.entry_types WHERE system_key IS NULL"))?;
    let names = stmt.query_map([], |r| r.get(0))?;
    Ok(names.collect::<rusqlite::Result<_>>()?)
}

/// Hours per day, minutes per hour, offset and months: what makes two calendars count the same dates.
type CalendarSettings = (i64, i64, i64, Vec<(String, i64)>);

/// The calendars of one file, as name, id and settings.
fn calendar_rows(conn: &Connection, schema: &str) -> Result<Vec<(String, String, CalendarSettings)>> {
    let heads: Vec<(String, String, i64, i64, i64)> = conn
        .prepare(&format!("SELECT id, name, hours_per_day, minutes_per_hour, offset_hours FROM {schema}.calendar_rulesets"))?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let mut out = Vec::new();
    for (id, name, hours, minutes, offset) in heads {
        let months: Vec<(String, i64)> = conn
            .prepare(&format!("SELECT name, days FROM {schema}.calendar_months WHERE ruleset_id = ?1 ORDER BY ordinal"))?
            .query_map([&id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        out.push((name, id, (hours, minutes, offset, months)));
    }
    Ok(out)
}

/// A same-name calendar merges into the group's when it counts the same; names must stay unique, so any other
/// same-name calendar refuses the join, named.
fn merge_calendars(tx: &Connection, g: &str, mode: SameNames) -> Result<()> {
    let group: HashMap<String, (String, CalendarSettings)> =
        calendar_rows(tx, g)?.into_iter().map(|(name, id, settings)| (name, (id, settings))).collect();
    let (mut merges, mut refused) = (Vec::new(), Vec::new());
    // Names are unique in a file, but a project that left a group may hold two calendars of one name.
    for (name, id, settings) in calendar_rows(tx, "main")? {
        match group.get(&name) {
            Some((group_id, group_settings)) if mode == SameNames::Merge && *group_settings == settings => merges.push((id, group_id.clone())),
            Some(_) if !refused.contains(&name) => refused.push(name),
            _ => {}
        }
    }
    if !refused.is_empty() {
        return Err(DbError::CalendarsInUse(refused));
    }
    for (own, _) in &merges {
        tx.execute("DELETE FROM main.calendar_rulesets WHERE id = ?1", [own])?;
    }
    rewrite_everywhere(tx, &merges)
}

/// Pairs of an own type and the group type it merges into: the event types always, and under `Merge` every own
/// type whose name a group type has.
fn type_pairs(tx: &Connection, g: &str, mode: SameNames) -> Result<Vec<(String, String)>> {
    let find = |schema: &str| -> Result<Option<String>> {
        Ok(tx
            .query_row(&format!("SELECT id FROM {schema}.entry_types WHERE system_key = ?1"), [EVENT_SYSTEM_KEY], |r| r.get(0))
            .optional()?)
    };
    let mut pairs: Vec<(String, String)> = find("main")?.zip(find(g)?).into_iter().collect();
    if mode == SameNames::Merge {
        let named: Vec<(String, String)> = tx
            .prepare(&format!(
                "SELECT m.id, (SELECT g.id FROM {g}.entry_types g WHERE g.name = m.name AND g.system_key IS NULL ORDER BY g.sort, g.id LIMIT 1)
                 FROM main.entry_types m WHERE m.system_key IS NULL
                   AND EXISTS (SELECT 1 FROM {g}.entry_types g WHERE g.name = m.name AND g.system_key IS NULL)
                 ORDER BY m.sort, m.id"
            ))?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        pairs.extend(named);
    }
    Ok(pairs)
}

/// Merges each own type of `pairs` into its group type, then gives the project a fresh own event type, which stands
/// by for when the group cannot be read.
fn merge_types(tx: &Connection, g: &str, pairs: &[(String, String)]) -> Result<()> {
    let into: HashMap<String, String> = pairs.iter().cloned().collect();
    let mut rewrites = pairs.to_vec();
    for (own, group) in pairs {
        merge_into_group_type(tx, g, own, group, &into, &mut rewrites)?;
    }
    rewrite_everywhere(tx, &rewrites)?;
    if !pairs.is_empty() {
        ensure_event_type(tx)?;
    }
    Ok(())
}

/// Own entries of `own` take the group type `group`. A field that the group type has, by system key or by name and
/// kind, with options that keep the values' meaning, gives it its values; any other stays the project's, as a project
/// slot with its id, renamed when a group field has its name. The ids that go are added to `rewrites`.
fn merge_into_group_type(tx: &Connection, g: &str, own: &str, group: &str, types: &HashMap<String, String>, rewrites: &mut Vec<(String, String)>) -> Result<()> {
    let slots: Vec<(String, Option<String>, String, String, Option<String>)> = tx
        .prepare("SELECT id, system_key, name, kind, options_json FROM main.slots WHERE type_id = ?1 ORDER BY sort, id")?
        .query_map([own], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let mut taken: HashSet<String> = HashSet::new();
    for (id, system_key, name, kind, options) in slots {
        let target: Option<(String, Option<String>)> = tx
            .query_row(
                &format!(
                    "SELECT id, options_json FROM {g}.slots WHERE type_id = ?1
                       AND CASE WHEN ?2 IS NULL THEN system_key IS NULL AND name = ?3 AND kind = ?4 ELSE system_key = ?2 END
                     ORDER BY sort, id LIMIT 1"
                ),
                params![group, system_key, name, kind],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let matched = target
            .filter(|(target, _)| !taken.contains(target))
            .and_then(|(target, target_options)| fits(&kind, options.as_deref(), target_options.as_deref(), types).map(|choices| (target, choices)));
        match matched {
            Some((target, choices)) => {
                remap_choices(tx, &id, &kind, &choices)?;
                tx.execute("DELETE FROM main.slots WHERE id = ?1", [&id])?;
                rewrites.push((id, target.clone()));
                taken.insert(target);
            }
            None => {
                let kept = free_name(tx, g, group, &name)?;
                tx.execute(
                    "INSERT INTO main.project_slots (id, group_type_id, name, kind, required, show_in_list, options_json, sort)
                     SELECT id, ?2, ?3, kind, required, show_in_list, options_json,
                            (SELECT COALESCE(MAX(sort), -1) + 1 FROM main.project_slots WHERE group_type_id = ?2)
                     FROM main.slots WHERE id = ?1",
                    params![id, group, kept],
                )?;
                tx.execute("DELETE FROM main.slots WHERE id = ?1", [&id])?;
            }
        }
    }
    tx.execute("DELETE FROM main.entry_types WHERE id = ?1", [own])?;
    Ok(())
}

/// Options without the display width, which does not touch the values.
fn options_of(json: Option<&str>) -> serde_json::Map<String, Value> {
    let mut map = json.and_then(|j| serde_json::from_str::<Value>(j).ok()).and_then(|v| v.as_object().cloned()).unwrap_or_default();
    map.remove("width");
    map
}

/// Whether the group field can hold the own field's values with the same meaning. For a choice field, returns how
/// its choice ids map by label; every own choice needs a group choice of the same label.
pub(crate) fn fits(kind: &str, own: Option<&str>, group: Option<&str>, types: &HashMap<String, String>) -> Option<HashMap<String, String>> {
    let (own, group) = (options_of(own), options_of(group));
    let text = |m: &serde_json::Map<String, Value>, key: &str| m.get(key).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_string);
    // An absent switch reads as off, as the editor reads it.
    let same = |key: &str| own.get(key).and_then(Value::as_bool).unwrap_or(false) == group.get(key).and_then(Value::as_bool).unwrap_or(false);
    let none = HashMap::new;
    match kind {
        "TEXT" | "LONG_TEXT" | "TAGS" | "DATE_RANGE" => Some(none()),
        "NUMBER" => (text(&own, "unit") == text(&group, "unit") && same("integer")).then(none),
        "DATE" => {
            let calendar = |m| text(m, "rulesetId").unwrap_or_else(|| "gregorian".into());
            (calendar(&own) == calendar(&group)).then(none)
        }
        "RELATION" => {
            let target = text(&own, "targetTypeId").map(|t| types.get(&t).cloned().unwrap_or(t));
            (target == text(&group, "targetTypeId") && same("multiple")).then(none)
        }
        "SELECT" | "MULTI_SELECT" => {
            let choices = |m: &serde_json::Map<String, Value>| -> Vec<(String, String)> {
                m.get("choices").and_then(Value::as_array).map_or_else(Vec::new, |list| {
                    list.iter().filter_map(|c| Some((c.get("id")?.as_str()?.to_string(), c.get("label")?.as_str()?.to_string()))).collect()
                })
            };
            let group_choices = choices(&group);
            choices(&own)
                .into_iter()
                .map(|(id, label)| group_choices.iter().find(|(_, l)| *l == label).map(|(gid, _)| (id, gid.clone())))
                .collect()
        }
        "IMAGE" => same("multiple").then(none),
        _ => (own == group).then(none),
    }
}

/// Rewrites the choice ids in the values of one choice field. Ids that the field has no longer drop out, as they read.
pub(crate) fn remap_choices(tx: &Connection, slot: &str, kind: &str, choices: &HashMap<String, String>) -> Result<()> {
    if choices.is_empty() || !matches!(kind, "SELECT" | "MULTI_SELECT") {
        return Ok(());
    }
    let rows: Vec<(String, String)> = tx
        .prepare("SELECT entry_id, value_json FROM main.entry_values WHERE slot_id = ?1")?
        .query_map([slot], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let map = |v: &Value| v.as_str().and_then(|id| choices.get(id)).map(|id| Value::from(id.as_str()));
    for (entry, json) in rows {
        let value: Value = serde_json::from_str(&json).map_err(|e| DbError::Invalid(format!("value_json: {e}")))?;
        let mapped = match &value {
            Value::Array(ids) => {
                let mut seen = HashSet::new();
                Value::Array(ids.iter().filter_map(map).filter(|id| seen.insert(id.to_string())).collect())
            }
            single => map(single).unwrap_or(Value::Null),
        };
        tx.execute(
            "UPDATE main.entry_values SET value_json = ?3 WHERE entry_id = ?1 AND slot_id = ?2",
            params![entry, slot, mapped.to_string()],
        )?;
    }
    Ok(())
}

/// The name a kept field takes on the group type: its own, unless a group or project field there has it; then it takes
/// 「（本專案）」, and a number after that while that is taken too. `{{entry.field}}` reads fields by name.
fn free_name(tx: &Connection, g: &str, group: &str, name: &str) -> Result<String> {
    let taken: HashSet<String> = tx
        .prepare(&format!("SELECT name FROM {g}.slots WHERE type_id = ?1 UNION SELECT name FROM main.project_slots WHERE group_type_id = ?1"))?
        .query_map([group], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(free_name_among(&taken, name))
}

/// `name`, or the first of 「name（本專案）」, 「name（本專案 2）」 and so on that `taken` lacks.
pub(crate) fn free_name_among(taken: &HashSet<String>, name: &str) -> String {
    let candidates = std::iter::once(name.to_string()).chain(std::iter::once(format!("{name}（本專案）"))).chain((2..).map(|n| format!("{name}（本專案 {n}）")));
    candidates.into_iter().find(|c| !taken.contains(c)).expect("an endless list has a free name")
}

#[cfg(test)]
mod tests;
