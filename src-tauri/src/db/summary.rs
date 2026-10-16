//! Read models for the entry list: summaries, per-type counts and name lookups.
//! Each function runs a fixed number of statements; the count never depends on the entry count.

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, params_from_iter, types::Value};
use serde::{Deserialize, Serialize};

use super::effective_entries::{EntrySource, group_available};
use super::open::Result;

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
    pub list_values: Vec<ListValue>,
    pub mention_count: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TypeCount {
    pub type_id: String,
    pub count: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryName {
    pub id: String,
    pub name: String,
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

fn type_arg(type_id: Option<&str>) -> Value {
    type_id.map_or(Value::Null, |t| Value::Text(t.to_string()))
}

struct Base {
    grp: bool,
    id: String,
    type_id: String,
    created_at: i64,
    updated_at: i64,
}

/// 1 statement: entries of the given files matching `where_sql`, ordered by `created_at, id`.
fn raw_entries(
    conn: &Connection,
    files: &[&str],
    where_sql: &str,
    params: &[Value],
) -> Result<Vec<Base>> {
    let sql = per_file(files, |f| {
        format!(
            "SELECT '{f}' AS src, id, type_id, created_at, updated_at
             FROM {f}.entries WHERE {where_sql}"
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
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// 1 statement: primary alias text per (is group, entry id). Without a primary, the lowest sort wins.
fn alias_names(
    conn: &Connection,
    files: &[&str],
    where_sql: &str,
    params: &[Value],
) -> Result<HashMap<(bool, String), String>> {
    let sql = per_file(files, |f| {
        format!(
            "SELECT '{f}' AS src, a.entry_id AS eid, a.text AS text,
                    a.is_primary AS prim, a.sort AS srt, a.id AS aid
             FROM {f}.entry_aliases a WHERE {where_sql}"
        )
    });
    let mut stmt = conn.prepare(&format!("{sql} ORDER BY prim DESC, srt, aid"))?;
    let rows = stmt.query_map(params_from_iter(params.iter()), |r| {
        Ok((
            r.get::<_, String>(0)? == "grp",
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
        ))
    })?;
    let mut out = HashMap::new();
    for row in rows {
        let (grp, eid, text) = row?;
        out.entry((grp, eid)).or_insert(text);
    }
    Ok(out)
}

/// `SELECT id` of every show-in-list slot in the given files.
fn show_slot_ids(files: &[&str]) -> String {
    per_file(files, |f| {
        format!("SELECT id FROM {f}.slots WHERE show_in_list = 1")
    })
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
            "SELECT s.type_id AS tid, s.id AS sid, s.sort AS srt
             FROM {f}.slots s WHERE s.show_in_list = 1{owned_by_main}"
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

/// 1 statement: group entry ids (of `where_sql`) that have a value override or an alias addition.
/// Only call when the group is available: these tables exist in project files.
fn overridden_ids(conn: &Connection, where_sql: &str, params: &[Value]) -> Result<HashSet<String>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT group_entry_id FROM main.entry_value_overrides WHERE {where_sql}
         UNION SELECT group_entry_id FROM main.entry_alias_additions WHERE {where_sql}"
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

/// Statements: 2 group check, 1 entries, 1 names, 1 slots, 1-2 values, 1 overrides (group only),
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
    let names = alias_names(conn, &files, "1 = 1", &[])?;
    let slots = list_slots(conn, &files)?;
    let values = list_value_rows(conn, &files, type_id)?;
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
            let source = match (b.grp, touched.contains(&b.id)) {
                (false, _) => EntrySource::Own,
                (true, false) => EntrySource::Group,
                (true, true) => EntrySource::Overridden,
            };
            EntrySummary {
                source,
                name: names
                    .get(&(b.grp, b.id.clone()))
                    .cloned()
                    .unwrap_or_default(),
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::effective_entries::{add_alias_addition, set_override};
    use crate::db::manuscript::{MentionInput, NodeKind, create_node, replace_mentions};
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
    fn own_entries_names_values_and_mentions() {
        let dir = TempDir::new().unwrap();
        let p = project(&dir);
        let t = create_type(&p, "角色", "c", "circle").unwrap().id;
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
        entries::add_alias(&p, &ann, "Annie").unwrap();
        entries::set_value(&p, &ann, &show, "\"主角\"").unwrap();
        entries::set_value(&p, &ann, &hidden, "\"20\"").unwrap();
        entries::set_value(&p, &ann, &faction, "\"灰港商會\"").unwrap();

        let bob = entries::create_entry(&p, &t, None).unwrap().id;
        entries::add_alias(&p, &bob, "Bob").unwrap();

        let cy = entries::create_entry(&p, &t, None).unwrap().id;
        entries::add_alias(&p, &cy, "Cy").unwrap();
        entries::add_alias(&p, &cy, "Dee").unwrap();
        p.execute(
            "UPDATE entry_aliases SET is_primary = 0 WHERE entry_id = ?1",
            [&cy],
        )
        .unwrap();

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
        assert_eq!(n.name, "");
        assert!(n.list_values.is_empty());
        assert_eq!(n.mention_count, 0);

        let only = entries_summary(&p, Some(&t)).unwrap();
        assert_eq!(only.len(), 4);
        let other = create_type(&p, "道具", "c", "triangle").unwrap().id;
        assert!(entries_summary(&p, Some(&other)).unwrap().is_empty());
    }

    #[test]
    fn three_hundred_entries_in_one_call() {
        let dir = TempDir::new().unwrap();
        let p = project(&dir);
        let t = create_type(&p, "角色", "c", "circle").unwrap().id;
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
    fn group_entries_seen_from_a_project() {
        let dir = TempDir::new().unwrap();
        let gpath = dir.path().join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let t = create_type(&g, "角色", "c", "circle").unwrap().id;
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
        add_alias_addition(&p, &ivy, "Ivy alt").unwrap();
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
        let t = create_type(&g, "角色", "c", "circle").unwrap().id;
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
}
