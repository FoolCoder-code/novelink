//! Read models for the entry list: summaries, per-type counts and name lookups.
//! Each function runs a fixed number of statements; the count never depends on the entry count.

use std::collections::HashMap;

use rusqlite::{Connection, params_from_iter, types::Value};
use serde::{Deserialize, Serialize};

use super::effective_entries::EntrySource;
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

/// 1 statement: show-in-list slot ids per type, ordered by sort, id.
fn list_slots(conn: &Connection, files: &[&str]) -> Result<HashMap<String, Vec<String>>> {
    let sql = per_file(files, |f| {
        format!(
            "SELECT s.type_id AS tid, s.id AS sid, s.sort AS srt
             FROM {f}.slots s WHERE s.show_in_list = 1"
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

/// 1 statement: values of show-in-list slots, keyed by (is group, entry id, slot id).
fn list_value_rows(
    conn: &Connection,
    files: &[&str],
    type_id: Option<&str>,
) -> Result<HashMap<(bool, String, String), String>> {
    let sql = format!(
        "SELECT v.entry_id, v.slot_id, v.value_json
         FROM main.entry_values v JOIN main.entries e ON e.id = v.entry_id
         WHERE (?1 IS NULL OR e.type_id = ?1) AND v.slot_id IN ({})",
        show_slot_ids(files)
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([type_arg(type_id)], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
        ))
    })?;
    let mut out = HashMap::new();
    for row in rows {
        let (eid, sid, value) = row?;
        out.insert((false, eid, sid), value);
    }
    Ok(out)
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

/// Statements: 5 (entries, names, slots, values, mentions table check) + at most 1 count. Never grows with entries.
pub fn entries_summary(conn: &Connection, type_id: Option<&str>) -> Result<Vec<EntrySummary>> {
    let files = ["main"];
    let bases = raw_entries(
        conn,
        &files,
        "?1 IS NULL OR type_id = ?1",
        &[type_arg(type_id)],
    )?;
    let names = alias_names(conn, &files, "1 = 1", &[])?;
    let slots = list_slots(conn, &files)?;
    let values = list_value_rows(conn, &files, type_id)?;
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
            EntrySummary {
                source: EntrySource::Own,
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
    use crate::db::manuscript::{MentionInput, NodeKind, create_node, replace_mentions};
    use crate::db::types::{SlotKind, create_slot, create_type};
    use crate::db::{create_project, entries};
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
}
