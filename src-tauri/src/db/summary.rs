//! Read models for the entry list: summaries, per-type counts and name lookups.
//! Each function runs a fixed number of statements; the count never depends on the entry count.

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, params_from_iter, types::Value};
use serde::{Deserialize, Serialize};

use super::effective_entries::{EntrySource, group_available, name_sql};
use super::event_entries;
use super::mention_ids::render_value_json;
use super::open::Result;

/// Ids per `IN (...)` list, to stay under SQLite's bound-variable limit.
const CHUNK: usize = 500;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListValue {
    pub slot_id: String,
    pub value_json: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntrySummary {
    pub id: String,
    pub type_id: String,
    pub source: EntrySource,
    pub name: String,
    pub handle: String,
    pub handle_conflict: bool,
    pub list_values: Vec<ListValue>,
    pub mention_count: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TypeCount {
    pub type_id: String,
    /// Own plus group entries.
    pub count: i64,
    /// Group entries only. Zero when the group is not available.
    pub inherited: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryName {
    pub id: String,
    pub name: String,
    pub handle: String,
    pub type_id: String,
    pub source: EntrySource,
}

/// One SELECT per file, joined with UNION ALL. `body` receives the file name.
fn per_file(files: &[&str], body: impl Fn(&str) -> String) -> String {
    files
        .iter()
        .map(|f| body(f))
        .collect::<Vec<_>>()
        .join(" UNION ALL ")
}

/// Group entries are `Overridden` when they have a value override or an alias addition.
fn source_of(grp: bool, overridden: bool) -> EntrySource {
    match (grp, overridden) {
        (false, _) => EntrySource::Own,
        (true, false) => EntrySource::Group,
        (true, true) => EntrySource::Overridden,
    }
}

/// `?1,?2,...` and the matching bound values.
fn in_list(ids: &[String]) -> (String, Vec<Value>) {
    let list = (1..=ids.len())
        .map(|i| format!("?{i}"))
        .collect::<Vec<_>>()
        .join(",");
    (list, ids.iter().cloned().map(Value::Text).collect())
}

fn type_arg(type_id: Option<&str>) -> Value {
    type_id.map_or(Value::Null, |t| Value::Text(t.to_string()))
}

struct Base {
    grp: bool,
    id: String,
    type_id: String,
    created_at: i64,
    updated_at: i64,
    handle: String,
    name: String,
    /// A project entry whose handle key a group entry also has.
    conflict: bool,
}

/// 1 statement: entries of the given files matching `where_sql`, ordered by `created_at, id`.
/// `handle_conflict` is computed here, so no extra statement is needed.
fn raw_entries(
    conn: &Connection,
    files: &[&str],
    where_sql: &str,
    params: &[Value],
) -> Result<Vec<Base>> {
    let grp_attached = files.contains(&"grp");
    let sql = per_file(files, |f| {
        let conflict = if f == "main" && grp_attached {
            "EXISTS (SELECT 1 FROM grp.entries g WHERE g.handle_key = e.handle_key)"
        } else {
            "0"
        };
        format!(
            "SELECT '{f}' AS src, e.id, e.type_id, e.created_at, e.updated_at,
                    COALESCE(e.handle, '') AS handle, {conflict} AS conflict, {name} AS name
             FROM {f}.entries AS e WHERE {where_sql}",
            name = name_sql(f)
        )
    });
    let mut stmt = conn.prepare(&format!("{sql} ORDER BY created_at, id"))?;
    let rows = stmt.query_map(params_from_iter(params.iter()), |r| {
        Ok(Base {
            grp: r.get::<_, String>(0)? == "grp",
            id: r.get(1)?,
            type_id: r.get(2)?,
            created_at: r.get(3)?,
            updated_at: r.get(4)?,
            handle: r.get(5)?,
            conflict: r.get::<_, i64>(6)? != 0,
            name: r.get(7)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// FROM and WHERE of the show-in-list slots of one file, aliased `s`. In `grp` the project's overrides decide.
fn shown_slots_from(f: &str) -> String {
    if f == "grp" {
        "FROM grp.slots s LEFT JOIN main.project_slot_overrides o ON o.group_slot_id = s.id
         WHERE (CASE WHEN o.group_slot_id IS NULL THEN s.show_in_list ELSE o.show_in_list END) = 1"
            .into()
    } else {
        format!("FROM {f}.slots s WHERE s.show_in_list = 1")
    }
}

/// `SELECT id` of every show-in-list slot in the given files.
fn show_slot_ids(files: &[&str]) -> String {
    per_file(files, |f| format!("SELECT s.id {}", shown_slots_from(f)))
}

/// 1 statement: show-in-list slot ids per type, ordered by sort, id. A type in `main` reads only `main`'s slots.
fn list_slots(conn: &Connection, files: &[&str]) -> Result<HashMap<String, Vec<String>>> {
    let sql = per_file(files, |f| {
        let owned_by_main = if f == "grp" {
            " AND s.type_id NOT IN (SELECT id FROM main.entry_types)"
        } else {
            ""
        };
        format!(
            "SELECT s.type_id AS tid, s.id AS sid, s.sort AS srt {}{owned_by_main}",
            shown_slots_from(f)
        )
    });
    let mut stmt = conn.prepare(&format!("{sql} ORDER BY srt, sid"))?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    let mut out: HashMap<String, Vec<String>> = HashMap::new();
    for row in rows {
        let (tid, sid) = row?;
        out.entry(tid).or_default().push(sid);
    }
    Ok(out)
}

/// Values of show-in-list slots, keyed by (is group, entry id, slot id). Group values apply overrides.
/// Statements: 1 for own values, plus 1 for group values when `grp` is in `files`.
fn list_value_rows(
    conn: &Connection,
    files: &[&str],
    type_id: Option<&str>,
) -> Result<HashMap<(bool, String, String), String>> {
    let show = show_slot_ids(files);
    let own = format!(
        "SELECT v.entry_id, v.slot_id, v.value_json
         FROM main.entry_values v JOIN main.entries e ON e.id = v.entry_id
         WHERE (?1 IS NULL OR e.type_id = ?1) AND v.slot_id IN ({show})"
    );
    let mut out = HashMap::new();
    let mut collect = |sql: &str, grp: bool| -> Result<()> {
        let mut stmt = conn.prepare(sql)?;
        let rows = stmt.query_map([type_arg(type_id)], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        for row in rows {
            let (eid, sid, value) = row?;
            out.insert((grp, eid, sid), value);
        }
        Ok(())
    };
    collect(&own, false)?;
    if files.contains(&"grp") {
        let group = format!(
            "SELECT g.entry_id, g.slot_id,
                    CASE WHEN o.slot_id IS NOT NULL THEN o.value_json ELSE g.value_json END
             FROM grp.entry_values g JOIN grp.entries ge ON ge.id = g.entry_id
             LEFT JOIN main.entry_value_overrides o
               ON o.group_entry_id = g.entry_id AND o.slot_id = g.slot_id
             WHERE (?1 IS NULL OR ge.type_id = ?1) AND g.slot_id IN ({show})
             UNION ALL
             SELECT o.group_entry_id, o.slot_id, o.value_json
             FROM main.entry_value_overrides o JOIN grp.entries ge ON ge.id = o.group_entry_id
             WHERE (?1 IS NULL OR ge.type_id = ?1) AND o.slot_id IN ({show})
               AND NOT EXISTS (
                 SELECT 1 FROM grp.entry_values g
                 WHERE g.entry_id = o.group_entry_id AND g.slot_id = o.slot_id
               )"
        );
        collect(&group, true)?;
    }
    Ok(out)
}

/// Tokens in stored values show as display text, so no marker reaches the list.
fn render_values(
    conn: &Connection,
    values: HashMap<(bool, String, String), String>,
) -> Result<HashMap<(bool, String, String), String>> {
    let mut resolver = None;
    values
        .into_iter()
        .map(|(key, value)| Ok((key, render_value_json(conn, &mut resolver, &value)?)))
        .collect()
}

/// 1 statement: group entry ids (of `where_sql`) that have a value override.
/// Only call when the group is available: this table exists in project files.
fn overridden_ids(conn: &Connection, where_sql: &str, params: &[Value]) -> Result<HashSet<String>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT group_entry_id FROM main.entry_value_overrides WHERE {where_sql}
         UNION SELECT group_entry_id FROM main.entry_name_overrides WHERE {where_sql}"
    ))?;
    let rows = stmt.query_map(params_from_iter(params.iter()), |r| r.get::<_, String>(0))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// `main`, plus `grp` when the group is available.
fn file_set(conn: &Connection) -> Result<Vec<&'static str>> {
    Ok(if group_available(conn)? {
        vec!["main", "grp"]
    } else {
        vec!["main"]
    })
}

/// 1 statement or 2: mention counts per entry id. A file without a `mentions` table counts zero.
fn mention_counts(conn: &Connection) -> Result<HashMap<String, i64>> {
    let has_table: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM main.sqlite_master WHERE type = 'table' AND name = 'mentions')",
        [],
        |r| r.get(0),
    )?;
    if !has_table {
        return Ok(HashMap::new());
    }
    let mut stmt =
        conn.prepare("SELECT entry_id, COUNT(*) FROM main.mentions GROUP BY entry_id")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// Statements: 2 group check, 1 entries (names included), 1 slots, 1-2 values, 1 overrides (group only),
/// 1-2 mentions. The count never grows with entries.
pub fn entries_summary(conn: &Connection, type_id: Option<&str>) -> Result<Vec<EntrySummary>> {
    let files = file_set(conn)?;
    let grp = files.contains(&"grp");
    let bases = raw_entries(
        conn,
        &files,
        "?1 IS NULL OR type_id = ?1",
        &[type_arg(type_id)],
    )?;
    let slots = list_slots(conn, &files)?;
    let values = render_values(conn, list_value_rows(conn, &files, type_id)?)?;
    let touched = if grp {
        overridden_ids(conn, "1 = 1", &[])?
    } else {
        HashSet::new()
    };
    let mentions = mention_counts(conn)?;
    Ok(bases
        .into_iter()
        .map(|b| {
            let list_values = slots
                .get(&b.type_id)
                .into_iter()
                .flatten()
                .filter_map(|slot| {
                    let value = values.get(&(b.grp, b.id.clone(), slot.clone()))?;
                    Some(ListValue {
                        slot_id: slot.clone(),
                        value_json: value.clone(),
                    })
                })
                .collect();
            let source = source_of(b.grp, touched.contains(&b.id));
            EntrySummary {
                source,
                name: b.name,
                handle: b.handle,
                handle_conflict: b.conflict,
                list_values,
                mention_count: mentions.get(&b.id).copied().unwrap_or(0),
                id: b.id,
                type_id: b.type_id,
                created_at: b.created_at,
                updated_at: b.updated_at,
            }
        })
        .collect())
}

/// Statements: 2 group check + 1 count. Types with no entries are not listed.
pub fn type_counts(conn: &Connection) -> Result<Vec<TypeCount>> {
    let files = file_set(conn)?;
    let sql = format!(
        "SELECT type_id, COUNT(*), COALESCE(SUM(inherited), 0) FROM ({}) GROUP BY type_id ORDER BY type_id",
        per_file(&files, |f| format!(
            "SELECT type_id, {} AS inherited FROM {f}.entries",
            i64::from(f == "grp")
        ))
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], |r| {
        Ok(TypeCount {
            type_id: r.get(0)?,
            count: r.get(1)?,
            inherited: r.get(2)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// Names for the given ids, in input order. Unknown ids are omitted; `main` wins over `grp`.
/// Per chunk of CHUNK ids: 2 statements (entries, overrides). Group check: 2, once.
pub fn entry_names(conn: &Connection, ids: &[String]) -> Result<Vec<EntryName>> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let files = file_set(conn)?;
    let grp = files.contains(&"grp");
    let mut found: HashMap<String, EntryName> = HashMap::new();
    for chunk in ids.chunks(CHUNK) {
        let (list, params) = in_list(chunk);
        let mut bases = raw_entries(conn, &files, &format!("id IN ({list})"), &params)?;
        let touched = if grp {
            overridden_ids(conn, &format!("group_entry_id IN ({list})"), &params)?
        } else {
            HashSet::new()
        };
        bases.sort_by_key(|b| b.grp);
        for b in bases {
            if found.contains_key(&b.id) {
                continue;
            }
            found.insert(
                b.id.clone(),
                EntryName {
                    name: b.name,
                    source: source_of(b.grp, touched.contains(&b.id)),
                    handle: b.handle,
                    id: b.id,
                    type_id: b.type_id,
                },
            );
        }
    }
    Ok(ids.iter().filter_map(|id| found.get(id).cloned()).collect())
}

/// Relations live in `main` only, the rows `list_relations_for_entry` reads. One statement.
pub fn relation_count(conn: &Connection) -> Result<i64> {
    Ok(conn.query_row("SELECT COUNT(*) FROM main.relations", [], |r| r.get(0))?)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewAttention {
    pub isolated_entries: Vec<EntryName>,
    pub characters_outside_events: Vec<EntryName>,
}

/// Own entries (`main`) with no relation at either end, oldest first. One statement.
pub fn isolated_entries(conn: &Connection) -> Result<Vec<EntryName>> {
    let sql = format!(
        "SELECT e.id, {name}, COALESCE(e.handle, ''), e.type_id
         FROM main.entries AS e
         WHERE NOT EXISTS (
           SELECT 1 FROM main.relations r
           WHERE r.source_entry_id = e.id OR r.target_entry_id = e.id)
           AND e.type_id NOT IN (SELECT id FROM main.entry_types WHERE system_key = 'event')
         ORDER BY e.created_at, e.id",
        name = name_sql("main")
    );
    own_entry_names(conn, &sql)
}

/// Own entries of the builtin character color (`entity-character`) that no event lists, in own or
/// group events. One statement, plus the group check.
pub fn characters_outside_events(conn: &Connection) -> Result<Vec<EntryName>> {
    let listed = event_entries::participant_ids(conn)?;
    let sql = format!(
        "SELECT e.id, {name}, COALESCE(e.handle, ''), e.type_id
         FROM main.entries AS e
         JOIN main.entry_types AS t ON t.id = e.type_id
         WHERE t.color = 'entity-character'
         ORDER BY e.created_at, e.id",
        name = name_sql("main")
    );
    Ok(own_entry_names(conn, &sql)?
        .into_iter()
        .filter(|e| !listed.contains(&e.id))
        .collect())
}

pub fn overview_attention(conn: &Connection) -> Result<OverviewAttention> {
    Ok(OverviewAttention {
        isolated_entries: isolated_entries(conn)?,
        characters_outside_events: characters_outside_events(conn)?,
    })
}

fn own_entry_names(conn: &Connection, sql: &str) -> Result<Vec<EntryName>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map([], |r| {
        Ok(EntryName {
            id: r.get(0)?,
            name: r.get(1)?,
            handle: r.get(2)?,
            type_id: r.get(3)?,
            source: EntrySource::Own,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::effective_entries::set_override;
    use crate::db::manuscript::{MentionInput, NodeKind, create_node, replace_mentions};
    use crate::db::relations::create_relation;
    use crate::db::types::{SlotKind, create_slot, create_type};
    use crate::db::{GroupStatus, create_group, create_project, entries, meta_get, open_project};
    use tempfile::TempDir;

    fn project(dir: &TempDir) -> Connection {
        create_project(&dir.path().join("p.db"), "P", None).unwrap()
    }

    fn find<'a>(list: &'a [EntrySummary], id: &str) -> &'a EntrySummary {
        list.iter().find(|e| e.id == id).unwrap()
    }

    #[test]
    fn overview_counts_relations_once_and_lists_isolated_and_unplaced_characters() {
        let dir = TempDir::new().unwrap();
        let conn = project(&dir);
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let types = crate::db::types::list_types(&conn).unwrap();
        let type_named = |name: &str| types.iter().find(|t| t.name == name).unwrap().id.clone();
        let (character, place) = (type_named("角色"), type_named("地點"));
        let gray = entries::create_entry(&conn, &character, Some("Gray"))
            .unwrap()
            .id;
        let hal = entries::create_entry(&conn, &character, Some("Hal"))
            .unwrap()
            .id;
        let port = entries::create_entry(&conn, &place, Some("Port"))
            .unwrap()
            .id;
        let lone = entries::create_entry(&conn, &character, Some("Lone"))
            .unwrap()
            .id;
        create_relation(&conn, &gray, &hal, "師徒").unwrap();
        create_relation(&conn, &gray, &port, "居住").unwrap();
        event_entries::create_event(
            &conn,
            &event_entries::EventInput {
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
                participants: vec![gray.clone()],
            },
        )
        .unwrap();

        assert_eq!(relation_count(&conn).unwrap(), 2);
        let attention = overview_attention(&conn).unwrap();
        assert_eq!(names(&attention.isolated_entries), vec!["Lone"]);
        assert_eq!(
            names(&attention.characters_outside_events),
            vec!["Hal", "Lone"]
        );
        assert_eq!(attention.isolated_entries[0].id, lone);
        assert_eq!(attention.isolated_entries[0].source, EntrySource::Own);
    }

    fn names(list: &[EntryName]) -> Vec<&str> {
        let mut names: Vec<&str> = list.iter().map(|e| e.name.as_str()).collect();
        names.sort();
        names
    }

    #[test]
    fn overview_on_empty_project_is_zero() {
        let dir = TempDir::new().unwrap();
        let conn = project(&dir);
        assert_eq!(relation_count(&conn).unwrap(), 0);
        assert_eq!(
            overview_attention(&conn).unwrap(),
            OverviewAttention {
                isolated_entries: vec![],
                characters_outside_events: vec![],
            }
        );
    }

    #[test]
    fn own_entries_names_values_and_mentions() {
        let dir = TempDir::new().unwrap();
        let p = project(&dir);
        let t = create_type(&p, "角色", "entity-character", "circle").unwrap().id;
        let show = create_slot(&p, &t, "身分", SlotKind::Text, false, true, None)
            .unwrap()
            .id;
        let hidden = create_slot(&p, &t, "年齡", SlotKind::Text, false, false, None)
            .unwrap()
            .id;
        let faction = create_slot(&p, &t, "陣營", SlotKind::Text, false, true, None)
            .unwrap()
            .id;

        let ann = entries::create_entry(&p, &t, Some("Ann")).unwrap().id;
        entries::set_value(&p, &ann, &show, "\"主角\"").unwrap();
        entries::set_value(&p, &ann, &hidden, "\"20\"").unwrap();
        entries::set_value(&p, &ann, &faction, "\"灰港商會\"").unwrap();

        let bob = entries::create_entry(&p, &t, Some("Bob")).unwrap().id;
        let cy = entries::create_entry(&p, &t, Some("Cy")).unwrap().id;

        let nameless = entries::create_entry(&p, &t, None).unwrap().id;

        let scene = {
            let v = create_node(&p, None, NodeKind::Volume, "V").unwrap().id;
            let c = create_node(&p, Some(&v), NodeKind::Chapter, "C")
                .unwrap()
                .id;
            create_node(&p, Some(&c), NodeKind::Scene, "S").unwrap().id
        };
        let mention = |pos| MentionInput {
            entry_id: ann.clone(),
            alias_id: None,
            position: pos,
        };
        replace_mentions(&p, &scene, &[mention(0), mention(1)]).unwrap();

        let all = entries_summary(&p, None).unwrap();
        assert_eq!(all.len(), 4);
        assert!(all.iter().all(|e| e.source == EntrySource::Own));

        let a = find(&all, &ann);
        assert_eq!(a.name, "Ann");
        assert_eq!(a.mention_count, 2);
        assert_eq!(
            a.list_values,
            vec![
                ListValue {
                    slot_id: show.clone(),
                    value_json: "\"主角\"".into()
                },
                ListValue {
                    slot_id: faction.clone(),
                    value_json: "\"灰港商會\"".into()
                },
            ]
        );
        assert_eq!(find(&all, &bob).name, "Bob");
        assert_eq!(find(&all, &cy).name, "Cy");
        let n = find(&all, &nameless);
        assert_eq!(n.name, n.handle);
        assert!(n.list_values.is_empty());
        assert_eq!(n.mention_count, 0);

        let only = entries_summary(&p, Some(&t)).unwrap();
        assert_eq!(only.len(), 4);
        let other = create_type(&p, "道具", "entity-character", "triangle").unwrap().id;
        assert!(entries_summary(&p, Some(&other)).unwrap().is_empty());
    }

    #[test]
    fn three_hundred_entries_in_one_call() {
        let dir = TempDir::new().unwrap();
        let p = project(&dir);
        let t = create_type(&p, "角色", "entity-character", "circle").unwrap().id;
        let slots: Vec<String> = (0..3)
            .map(|i| {
                create_slot(&p, &t, &format!("s{i}"), SlotKind::Text, false, true, None)
                    .unwrap()
                    .id
            })
            .collect();
        for i in 0..300 {
            let id = entries::create_entry(&p, &t, Some(&format!("E{i}")))
                .unwrap()
                .id;
            for s in &slots {
                entries::set_value(&p, &id, s, "\"v\"").unwrap();
            }
        }
        let started = std::time::Instant::now();
        let list = entries_summary(&p, None).unwrap();
        assert!(started.elapsed().as_secs() < 5);
        assert_eq!(list.len(), 300);
        assert!(
            list.iter()
                .all(|e| e.list_values.len() == 3 && !e.name.is_empty())
        );
    }

    #[test]
    fn handles_and_read_time_conflicts_across_files() {
        let dir = TempDir::new().unwrap();
        let gpath = dir.path().join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let t = create_type(&g, "角色", "entity-character", "circle").unwrap().id;
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (p, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);

        let mine = entries::create_entry(&p, &t, Some("Ann")).unwrap().id;
        let plain = entries::create_entry(&p, &t, Some("Bo")).unwrap().id;
        let theirs = entries::create_entry(&g, &t, Some("Ann")).unwrap().id;

        let list = entries_summary(&p, None).unwrap();
        let mine_s = find(&list, &mine);
        assert_eq!(mine_s.handle, "Ann");
        assert!(mine_s.handle_conflict);
        assert!(!find(&list, &plain).handle_conflict);
        let theirs_s = find(&list, &theirs);
        assert_eq!(theirs_s.handle, "Ann");
        assert!(!theirs_s.handle_conflict);
        let names = entry_names(&p, std::slice::from_ref(&mine)).unwrap();
        assert_eq!(names[0].handle, "Ann");
        assert_eq!(
            crate::db::effective_entries::get_effective_entry(&p, &plain)
                .unwrap()
                .handle,
            "Bo"
        );

        let group_list = entries_summary(&g, None).unwrap();
        assert!(group_list.iter().all(|e| !e.handle_conflict));
    }

    #[test]
    fn name_column_wins_then_primary_alias_then_handle() {
        let dir = tempfile::tempdir().unwrap();
        let p = project(&dir);
        let named = entries::create_entry(&p, "t1", Some("Ann")).unwrap().id;
        let aliased = entries::create_entry(&p, "t1", Some("Cy")).unwrap().id;
        p.execute("UPDATE entries SET name = '' WHERE id = ?1", [&aliased])
            .unwrap();
        let bare = entries::create_entry(&p, "t1", None).unwrap().id;
        p.execute("UPDATE entries SET name = 'Stored' WHERE id = ?1", [&named])
            .unwrap();
        let list = entries_summary(&p, None).unwrap();
        assert_eq!(find(&list, &named).name, "Stored");
        assert_eq!(find(&list, &aliased).name, "Cy");
        let handle = find(&list, &bare).handle.clone();
        assert!(!handle.is_empty());
        assert_eq!(find(&list, &bare).name, handle);
        let names = entry_names(&p, std::slice::from_ref(&bare)).unwrap();
        assert_eq!(names[0].name, handle);
    }

    #[test]
    fn null_handle_reads_as_empty_string() {
        let dir = TempDir::new().unwrap();
        let p = project(&dir);
        p.execute(
            "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('raw', 't', 0, 0)",
            [],
        )
        .unwrap();
        assert_eq!(find(&entries_summary(&p, None).unwrap(), "raw").handle, "");
        let names = entry_names(&p, &["raw".to_string()]).unwrap();
        assert_eq!(names[0].handle, "");
    }

    #[test]
    fn group_entries_seen_from_a_project() {
        let dir = TempDir::new().unwrap();
        let gpath = dir.path().join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let t = create_type(&g, "角色", "entity-character", "circle").unwrap().id;
        let show = create_slot(&g, &t, "身分", SlotKind::Text, false, true, None)
            .unwrap()
            .id;
        let faction = create_slot(&g, &t, "陣營", SlotKind::Text, false, true, None)
            .unwrap()
            .id;
        let hidden = create_slot(&g, &t, "年齡", SlotKind::Text, false, false, None)
            .unwrap()
            .id;
        let gray = entries::create_entry(&g, &t, Some("Gray")).unwrap().id;
        entries::set_value(&g, &gray, &show, "\"主角\"").unwrap();
        entries::set_value(&g, &gray, &faction, "\"商會\"").unwrap();
        entries::set_value(&g, &gray, &hidden, "\"x\"").unwrap();
        let hal = entries::create_entry(&g, &t, Some("Hal")).unwrap().id;
        entries::set_value(&g, &hal, &show, "\"配角\"").unwrap();
        entries::set_value(&g, &hal, &faction, "\"商會\"").unwrap();
        let ivy = entries::create_entry(&g, &t, Some("Ivy")).unwrap().id;
        let jay = entries::create_entry(&g, &t, Some("Jay")).unwrap().id;
        drop(g);

        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (p, status) = open_project(&ppath).unwrap();
        assert!(matches!(status, GroupStatus::Attached));
        let own = entries::create_entry(&p, &t, Some("Own")).unwrap().id;
        entries::set_value(&p, &own, &show, "\"自己\"").unwrap();

        set_override(&p, &gray, &show, "\"反派\"").unwrap();
        set_override(&p, &hal, &faction, "null").unwrap();
        set_override(&p, &ivy, &hidden, "\"y\"").unwrap();
        let v = create_node(&p, None, NodeKind::Volume, "V").unwrap().id;
        let c = create_node(&p, Some(&v), NodeKind::Chapter, "C")
            .unwrap()
            .id;
        let scene = create_node(&p, Some(&c), NodeKind::Scene, "S").unwrap().id;
        replace_mentions(
            &p,
            &scene,
            &[MentionInput {
                entry_id: gray.clone(),
                alias_id: None,
                position: 0,
            }],
        )
        .unwrap();

        let all = entries_summary(&p, None).unwrap();
        assert_eq!(all.len(), 5);
        let find = |id: &str| all.iter().find(|e| e.id == id).unwrap();

        let o = find(&own);
        assert_eq!(o.source, EntrySource::Own);
        assert_eq!(o.list_values.len(), 1);

        let g1 = find(&gray);
        assert_eq!(g1.source, EntrySource::Overridden);
        assert_eq!(g1.name, "Gray");
        assert_eq!(g1.mention_count, 1);
        assert_eq!(
            g1.list_values,
            vec![
                ListValue {
                    slot_id: show.clone(),
                    value_json: "\"反派\"".into()
                },
                ListValue {
                    slot_id: faction.clone(),
                    value_json: "\"商會\"".into()
                },
            ]
        );

        let h = find(&hal);
        assert_eq!(h.source, EntrySource::Overridden);
        assert_eq!(
            h.list_values,
            vec![
                ListValue {
                    slot_id: show.clone(),
                    value_json: "\"配角\"".into()
                },
                ListValue {
                    slot_id: faction.clone(),
                    value_json: "null".into()
                },
            ]
        );

        let i = find(&ivy);
        assert_eq!(i.source, EntrySource::Overridden);
        assert_eq!(i.name, "Ivy");
        assert!(i.list_values.is_empty());

        let j = find(&jay);
        assert_eq!(j.source, EntrySource::Group);
        assert_eq!(j.name, "Jay");
    }

    #[test]
    fn group_session_has_no_mentions_and_no_error() {
        let dir = TempDir::new().unwrap();
        let g = create_group(&dir.path().join("g.db"), "G").unwrap();
        let t = create_type(&g, "角色", "entity-character", "circle").unwrap().id;
        let show = create_slot(&g, &t, "身分", SlotKind::Text, false, true, None)
            .unwrap()
            .id;
        let id = entries::create_entry(&g, &t, Some("Gray")).unwrap().id;
        entries::set_value(&g, &id, &show, "\"主角\"").unwrap();

        let list = entries_summary(&g, None).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].source, EntrySource::Own);
        assert_eq!(list[0].name, "Gray");
        assert_eq!(list[0].mention_count, 0);
        assert_eq!(list[0].list_values.len(), 1);
    }

    #[test]
    fn type_counts_merge_own_and_group_and_skip_empty_types() {
        let dir = TempDir::new().unwrap();
        let gpath = dir.path().join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let t = create_type(&g, "角色", "entity-character", "circle").unwrap().id;
        for name in ["Gray", "Hal"] {
            entries::create_entry(&g, &t, Some(name)).unwrap();
        }
        drop(g);

        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (p, _) = open_project(&ppath).unwrap();
        entries::create_entry(&p, &t, Some("Own")).unwrap();
        let x = create_type(&p, "道具", "entity-character", "triangle").unwrap().id;
        entries::create_entry(&p, &x, Some("Sword")).unwrap();
        create_type(&p, "空", "entity-character", "circle").unwrap();

        let mut expected = vec![
            TypeCount {
                type_id: t.clone(),
                count: 3,
                inherited: 2,
            },
            TypeCount {
                type_id: x.clone(),
                count: 1,
                inherited: 0,
            },
        ];
        expected.sort_by(|a, b| a.type_id.cmp(&b.type_id));
        assert_eq!(type_counts(&p).unwrap(), expected);
    }

    #[test]
    fn type_counts_unavailable_group_inherits_nothing() {
        let dir = TempDir::new().unwrap();
        let gpath = dir.path().join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let t = create_type(&g, "角色", "entity-character", "circle").unwrap().id;
        entries::create_entry(&g, &t, Some("Gray")).unwrap();
        drop(g);
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        std::fs::remove_file(&gpath).unwrap();

        let (p, status) = open_project(&ppath).unwrap();
        assert_ne!(status, GroupStatus::Attached);
        entries::create_entry(&p, &t, Some("Own")).unwrap();
        assert_eq!(
            type_counts(&p).unwrap(),
            vec![TypeCount {
                type_id: t,
                count: 1,
                inherited: 0,
            }]
        );
    }

    #[test]
    fn type_counts_plain_project_and_group_session() {
        let dir = TempDir::new().unwrap();
        let p = project(&dir);
        let t = create_type(&p, "角色", "entity-character", "circle").unwrap().id;
        entries::create_entry(&p, &t, Some("A")).unwrap();
        entries::create_entry(&p, &t, Some("B")).unwrap();
        assert_eq!(
            type_counts(&p).unwrap(),
            vec![TypeCount {
                type_id: t.clone(),
                count: 2,
                inherited: 0,
            }]
        );

        let g = create_group(&dir.path().join("g.db"), "G").unwrap();
        let gt = create_type(&g, "角色", "entity-character", "circle").unwrap().id;
        entries::create_entry(&g, &gt, Some("C")).unwrap();
        assert_eq!(
            type_counts(&g).unwrap(),
            vec![TypeCount {
                type_id: gt,
                count: 1,
                inherited: 0,
            }]
        );
    }

    #[test]
    fn entry_names_follow_input_order_and_skip_unknown_ids() {
        let dir = TempDir::new().unwrap();
        let gpath = dir.path().join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let t = create_type(&g, "角色", "entity-character", "circle").unwrap().id;
        let g1 = entries::create_entry(&g, &t, Some("Gray")).unwrap().id;
        let g2 = entries::create_entry(&g, &t, Some("Hal")).unwrap().id;
        drop(g);

        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (p, _) = open_project(&ppath).unwrap();
        let own = entries::create_entry(&p, &t, Some("Own")).unwrap().id;

        let ids = vec![g2.clone(), "missing".to_string(), own.clone(), g1.clone()];
        let got = entry_names(&p, &ids).unwrap();
        let shape: Vec<(&str, &str, EntrySource)> = got
            .iter()
            .map(|e| (e.id.as_str(), e.name.as_str(), e.source))
            .collect();
        assert_eq!(
            shape,
            vec![
                (g2.as_str(), "Hal", EntrySource::Group),
                (own.as_str(), "Own", EntrySource::Own),
                (g1.as_str(), "Gray", EntrySource::Group),
            ]
        );
        assert!(got.iter().all(|e| e.type_id == t));
        assert!(entry_names(&p, &[]).unwrap().is_empty());
    }

    #[test]
    fn entry_names_longer_than_one_chunk() {
        let dir = TempDir::new().unwrap();
        let p = project(&dir);
        let t = create_type(&p, "角色", "entity-character", "circle").unwrap().id;
        let ids: Vec<String> = (0..300)
            .map(|i| {
                entries::create_entry(&p, &t, Some(&format!("E{i}")))
                    .unwrap()
                    .id
            })
            .collect();
        let mut input = Vec::new();
        for (i, id) in ids.iter().enumerate() {
            input.push(format!("unknown-{i}"));
            input.push(id.clone());
        }
        assert!(input.len() > CHUNK);
        let got = entry_names(&p, &input).unwrap();
        assert_eq!(got.len(), 300);
        for (e, id) in got.iter().zip(&ids) {
            assert_eq!(&e.id, id);
        }
    }
}
