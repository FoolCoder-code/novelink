use super::*;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use rusqlite::params;
use serde_json::{Value, json};
use tempfile::TempDir;

use crate::db::calendar::{Month, Origin, RulesetInput, create_ruleset, list_rulesets};
use crate::db::effective_entries::{
    alias_options, effective_aliases, effective_values, list_effective_entries,
    list_effective_relation_aliases, list_effective_relations, set_name_override, set_override,
};
use crate::db::effective_events::list_effective_lanes;
use crate::db::effective_types::{list_effective_slots, list_effective_types};
use crate::db::entries::{create_entry, set_value};
use crate::db::event_entries::{EventInput, create_event, list_events};
use crate::db::event_links::{Side, create_link, list_links};
use crate::db::event_placements::{effective_placement, set_placement_override};
use crate::db::events::{EventDate, Precision, create_lane};
use crate::db::graph::{GraphPosition, graph_data, positions_all, positions_set};
use crate::db::manuscript::{MentionInput, NodeKind, create_node, replace_mentions, scene_appearances};
use crate::db::mention_ids::Resolver;
use crate::db::mention_token::{TokenRef, format_alias, format_entry};
use crate::db::project_slots::{create_project_slot, write_group_value};
use crate::db::relation_overlay;
use crate::db::relations::{add_relation_alias_side, create_relation};
use crate::db::shared_aliases::list_shared_aliases;
use crate::db::slot_overrides::set_slot_override;
use crate::db::types::{SlotKind, create_slot, create_type, list_slots, list_types, seed_builtin_types};
use crate::db::{GroupStatus, create_group, create_project, meta_get, open_project};

struct Fx {
    _dir: TempDir,
    conn: Connection,
    /// Held open, as a window of the group would: a read-only attach needs the WAL file's lock.
    _group: Connection,
    gpath: PathBuf,
    ppath: PathBuf,
    hero: String,
    mentor: String,
    spell: String,
    character: String,
    full_name: String,
    r1: String,
    teacher: String,
    added: String,
    battle: String,
    peace: String,
    scene: String,
}

fn year(y: i64) -> Option<EventDate> {
    Some(EventDate { year: y, month: None, day: None, hour: None })
}

fn event(title: &str, lane: Option<&str>, start: i64) -> EventInput {
    EventInput {
        title: title.into(),
        lane_id: lane.map(Into::into),
        ruleset_id: Some("gregorian".into()),
        start: year(start),
        end: None,
        precision: Some(Precision::Year),
        scene_id: None,
        image: None,
    }
}

fn ruleset(name: &str) -> RulesetInput {
    RulesetInput {
        name: name.into(),
        hours_per_day: 24,
        minutes_per_hour: 60,
        months: vec![Month { name: "一".into(), days: 30 }, Month { name: "二".into(), days: 31 }],
        offset_hours: 0,
    }
}

/// A group with entries, values, relations, aliases, a calendar, a lane, events and an event link, and a
/// project attached to it that overrides or adds to nearly every kind of group data.
fn fixture() -> Fx {
    let dir = TempDir::new().unwrap();
    let gpath = dir.path().join("g.db");
    let group = create_group(&gpath, "G").unwrap();
    seed_builtin_types(&group).unwrap();
    let gid = meta_get(&group, "id").unwrap().unwrap();
    let gtype = |name: &str| list_types(&group).unwrap().into_iter().find(|t| t.name == name).unwrap().id;
    let (character, place) = (gtype("角色"), gtype("地點"));
    let slot = |t: &str, name: &str| list_slots(&group, t).unwrap().into_iter().find(|s| s.name == name).unwrap().id;
    let (full_name, bio) = (slot(&character, "全名"), slot(&character, "簡介"));
    create_ruleset(&group, &ruleset("星曆")).unwrap();
    let glane = create_lane(&group, "主線", "circle", None, "gregorian").unwrap().id;
    let hero = create_entry(&group, &character, Some("Hero")).unwrap().id;
    let mentor = create_entry(&group, &character, Some("Mentor")).unwrap().id;
    let city = create_entry(&group, &place, Some("City")).unwrap().id;
    set_value(&group, &hero, &full_name, "\"Hero Full\"").unwrap();
    set_value(&group, &hero, &bio, "\"Born\"").unwrap();
    let r1 = create_relation(&group, &hero, &mentor, "師徒").unwrap().id;
    let gone = create_relation(&group, &hero, &city, "故鄉").unwrap().id;
    create_relation(&group, &mentor, &city, "住在").unwrap();
    let teacher = add_relation_alias_side(&group, &r1, "target", "老師").unwrap().id;
    group
        .execute("INSERT INTO shared_aliases (entry_id, other_entry_id, text) VALUES (?1, ?2, '師父'), (?2, ?3, '老家')", params![hero, mentor, city])
        .unwrap();
    let battle = create_event(&group, &event("Battle", Some(&glane), 100)).unwrap().id;
    let peace = create_event(&group, &event("Peace", Some(&glane), 120)).unwrap().id;
    create_link(&group, &battle, Side::Start, &peace, Side::Start).unwrap();
    // The group's author renamed the event type's starter field, which the project's standby event type still has.
    group
        .execute("UPDATE slots SET name = '經過' WHERE name = '簡介' AND type_id IN (SELECT id FROM entry_types WHERE system_key = 'event')", [])
        .unwrap();

    let ppath = dir.path().join("p.db");
    drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
    let (conn, status) = open_project(&ppath).unwrap();
    assert_eq!(status, GroupStatus::Attached);
    let magic = create_type(&conn, "魔法", "entity-item", "circle").unwrap().id;
    let element = create_slot(&conn, &magic, "屬性", SlotKind::Text, false, true, None).unwrap().id;
    let spell = create_entry(&conn, &magic, Some("Fireball")).unwrap().id;
    set_value(&conn, &spell, &element, "\"火\"").unwrap();
    let sidekick = create_entry(&conn, &character, Some("Sidekick")).unwrap().id;
    set_value(&conn, &sidekick, &full_name, "\"Side Kick\"").unwrap();
    let nickname = create_project_slot(&conn, &character, "綽號", SlotKind::Text, false, false, None).unwrap().id;
    write_group_value(&conn, &hero, &nickname, Some("\"H\"")).unwrap();
    set_value(&conn, &sidekick, &nickname, "\"S\"").unwrap();
    set_slot_override(&conn, &bio, "生平", false, true, None).unwrap();
    set_override(&conn, &hero, &full_name, "\"Hero Override\"").unwrap();
    set_name_override(&conn, &mentor, "Sensei").unwrap();
    relation_overlay::inherit(&conn, &hero).unwrap();
    relation_overlay::inherit(&conn, &mentor).unwrap();
    relation_overlay::update_kind(&conn, &r1, "師生").unwrap();
    relation_overlay::delete(&conn, &gone).unwrap();
    relation_overlay::rename_alias(&conn, &teacher, "恩師").unwrap();
    let added = relation_overlay::add_alias(&conn, &r1, "target", "先生").unwrap().id;
    create_relation(&conn, &sidekick, &hero, "夥伴").unwrap();
    let own_ruleset = create_ruleset(&conn, &ruleset("月曆")).unwrap().id;
    let plane = create_lane(&conn, "支線", "circle", None, &own_ruleset).unwrap().id;
    set_placement_override(&conn, &battle, Some(&plane)).unwrap();
    set_placement_override(&conn, &peace, None).unwrap();
    let dawn = create_event(&conn, &event("Dawn", Some(&glane), 90)).unwrap().id;
    let dusk = create_event(&conn, &event("Dusk", None, 95)).unwrap().id;
    create_link(&conn, &dawn, Side::Start, &dusk, Side::Start).unwrap();
    conn.execute(
        "INSERT INTO main.shared_aliases (entry_id, other_entry_id, text) VALUES (?1, ?2, '師尊'), (?3, ?1, '老大')",
        params![hero, mentor, sidekick],
    )
    .unwrap();
    let chapter = create_node(&conn, None, NodeKind::Chapter, "C").unwrap().id;
    let scene = create_node(&conn, Some(&chapter), NodeKind::Scene, "S").unwrap().id;
    let mention = |id: &String, position| MentionInput { entry_id: id.clone(), alias_id: None, position };
    replace_mentions(&conn, &scene, &[mention(&hero, 0), mention(&mentor, 5), mention(&spell, 9)]).unwrap();
    positions_set(&conn, &[GraphPosition { entry_id: hero.clone(), x: 1.0, y: 2.0, pinned: true }]).unwrap();
    Fx {
        _dir: dir,
        conn,
        _group: group,
        gpath,
        ppath,
        hero,
        mentor,
        spell,
        character,
        full_name,
        r1,
        teacher,
        added,
        battle,
        peace,
        scene,
    }
}

/// Where a row comes from (and which of its fields were overridden), its sort number and the graph's cache key
/// are allowed to change; nothing else.
fn strip(value: &mut Value) {
    match value {
        Value::Object(map) => {
            for key in ["source", "origin", "overriddenFields", "sort", "version"] {
                map.remove(key);
            }
            map.values_mut().for_each(strip);
        }
        Value::Array(items) => items.iter_mut().for_each(strip),
        _ => {}
    }
}

fn tokens(fx: &Fx) -> String {
    [
        format_entry(&fx.hero),
        format_entry(&fx.spell),
        TokenRef::Slot { entry_id: fx.hero.clone(), slot_id: fx.full_name.clone() }.format(),
        format_alias(&fx.mentor, &fx.teacher),
        format_alias(&fx.mentor, &fx.added),
        TokenRef::RelationTarget { holder_id: fx.mentor.clone(), relation_id: fx.r1.clone() }.format(),
        TokenRef::RelationKind { holder_id: fx.mentor.clone(), relation_id: fx.r1.clone() }.format(),
    ]
    .join("|")
}

/// Everything the project's readers show, in their order.
fn seen(conn: &Connection, fx: &Fx) -> Value {
    let types: Vec<Value> = list_effective_types(conn)
        .unwrap()
        .into_iter()
        .map(|t| json!({ "slots": list_effective_slots(conn, &t.entry_type.id).unwrap(), "type": t }))
        .collect();
    let entries: Vec<Value> = list_effective_entries(conn, None)
        .unwrap()
        .into_iter()
        .map(|e| {
            let relations: Vec<Value> = list_effective_relations(conn, &e.id)
                .unwrap()
                .into_iter()
                .map(|r| json!({ "aliases": list_effective_relation_aliases(conn, &r.id).unwrap(), "relation": r }))
                .collect();
            json!({
                "values": effective_values(conn, &e.id).unwrap(),
                "aliases": effective_aliases(conn, &e.id).unwrap(),
                "options": alias_options(conn, &e.id).unwrap(),
                "shared": list_shared_aliases(conn, &e.id).unwrap(),
                "placement": effective_placement(conn, &e.id).unwrap(),
                "relations": relations,
                "entry": e,
            })
        })
        .collect();
    let mut all = json!({
        "types": types,
        "entries": entries,
        "rulesets": list_rulesets(conn, Origin::Project).unwrap(),
        "lanes": list_effective_lanes(conn).unwrap(),
        "events": list_events(conn, None).unwrap(),
        "graph": graph_data(conn).unwrap(),
        "positions": positions_all(conn).unwrap(),
        "appearances": scene_appearances(conn, &fx.scene).unwrap(),
        "tokens": Resolver::new(conn).unwrap().render(conn, &tokens(fx)).unwrap(),
    });
    strip(&mut all);
    all
}

fn reopen(path: &Path) -> Connection {
    let (conn, status) = open_project(path).unwrap();
    assert_eq!(status, GroupStatus::None);
    conn
}

/// The group's file and its WAL file, as bytes.
fn group_bytes(path: &Path) -> (Vec<u8>, Option<Vec<u8>>) {
    let wal = PathBuf::from(format!("{}-wal", path.display()));
    (std::fs::read(path).unwrap(), std::fs::read(wal).ok())
}

fn cell(value: rusqlite::types::ValueRef) -> String {
    match value {
        rusqlite::types::ValueRef::Text(t) => String::from_utf8_lossy(t).into_owned(),
        other => format!("{other:?}"),
    }
}

/// The paths at which two readings differ, for a readable failure.
fn differences(a: &Value, b: &Value, path: &str, out: &mut Vec<String>) {
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => {
            for key in x.keys().chain(y.keys().filter(|k| !x.contains_key(*k))) {
                differences(x.get(key).unwrap_or(&Value::Null), y.get(key).unwrap_or(&Value::Null), &format!("{path}.{key}"), out);
            }
        }
        (Value::Array(x), Value::Array(y)) if x.len() == y.len() => {
            for (i, (p, q)) in x.iter().zip(y).enumerate() {
                differences(p, q, &format!("{path}[{i}]"), out);
            }
        }
        _ if a != b => out.push(format!("{path}: {a} != {b}")),
        _ => {}
    }
}

/// Every row of every table of the main file, by table.
pub(crate) fn dump(conn: &Connection) -> BTreeMap<String, Vec<String>> {
    let tables: Vec<String> = conn
        .prepare("SELECT name FROM main.sqlite_master WHERE type = 'table' ORDER BY name")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap();
    tables
        .into_iter()
        .map(|t| {
            let mut stmt = conn.prepare(&format!("SELECT * FROM main.\"{t}\"")).unwrap();
            let width = stmt.column_count();
            let mut rows: Vec<String> = stmt
                .query_map([], |r| {
                    Ok((0..width).map(|i| cell(r.get_ref(i).unwrap())).collect::<Vec<_>>().join(","))
                })
                .unwrap()
                .collect::<rusqlite::Result<_>>()
                .unwrap();
            rows.sort();
            (t, rows)
        })
        .collect()
}

#[test]
fn leaving_keeps_everything_the_project_saw_with_the_same_ids() {
    let fx = fixture();
    let before = seen(&fx.conn, &fx);
    let text = before["tokens"].as_str().unwrap();
    for part in ["Hero", "Fireball", "Hero Override", "恩師", "先生", "師尊", "師生"] {
        assert!(text.contains(part), "{part} renders in {text}");
    }
    assert_eq!(before["lanes"].as_array().unwrap().len(), 2);
    assert_eq!(before["rulesets"].as_array().unwrap().len(), 3);
    assert_eq!(before["events"].as_array().unwrap().len(), 4);
    leave_group(&fx.conn).unwrap();
    let after = reopen(&fx.ppath);
    let mut changed = Vec::new();
    differences(&before, &seen(&after, &fx), "", &mut changed);
    assert!(changed.is_empty(), "{changed:#?}");
    assert_eq!(meta_get(&after, "group_id").unwrap(), None);
    assert_eq!(meta_get(&after, "group_path").unwrap(), None);
    // The override became the value, and the copies are the project's own now.
    let full: Vec<String> = effective_values(&after, &fx.hero).unwrap().into_iter().filter(|v| v.slot_id == fx.full_name).map(|v| v.value_json).collect();
    assert_eq!(full, ["\"Hero Override\""]);
    let own: i64 = after.query_row("SELECT count(*) FROM main.entries WHERE id IN (?1, ?2, ?3)", params![fx.hero, fx.mentor, fx.battle], |r| r.get(0)).unwrap();
    assert_eq!(own, 3);
    let character: i64 = after.query_row("SELECT count(*) FROM main.entry_types WHERE id = ?1", [&fx.character], |r| r.get(0)).unwrap();
    assert_eq!(character, 1);
}

#[test]
fn leaving_copies_no_group_event_link_since_the_project_never_showed_them() {
    let fx = fixture();
    let own = list_links(&fx.conn).unwrap();
    assert_eq!(own.len(), 1, "the project's own link");
    leave_group(&fx.conn).unwrap();
    let after = reopen(&fx.ppath);
    assert_eq!(list_links(&after).unwrap(), own);
    let _ = (&fx.battle, &fx.peace);
}

#[test]
fn leaving_never_writes_the_group_file() {
    let fx = fixture();
    fx._group.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)").unwrap();
    let before = group_bytes(&fx.gpath);
    leave_group(&fx.conn).unwrap();
    drop(reopen(&fx.ppath));
    assert_eq!(group_bytes(&fx.gpath), before);
}

/// Tables that leaving fills, rewrites or clears. Every other table of the project file must not change.
const CHANGED: [&str; 23] = [
    "meta",
    "entry_types",
    "slots",
    "entries",
    "entry_values",
    "entry_aliases",
    "relations",
    "relation_aliases",
    "lanes",
    "calendar_rulesets",
    "calendar_months",
    "event_placements",
    "shared_aliases",
    "entry_value_overrides",
    "project_slots",
    "project_slot_values",
    "project_slot_overrides",
    "entry_name_overrides",
    "inherited_entries",
    "relation_overrides",
    "relation_alias_overrides",
    "relation_alias_additions",
    "event_placement_overrides",
];

const CLEARED: [&str; 10] = [
    "entry_value_overrides",
    "project_slots",
    "project_slot_values",
    "project_slot_overrides",
    "entry_name_overrides",
    "inherited_entries",
    "relation_overrides",
    "relation_alias_overrides",
    "relation_alias_additions",
    "event_placement_overrides",
];

#[test]
fn leaving_changes_no_other_table_and_clears_every_overlay() {
    let fx = fixture();
    let before = dump(&fx.conn);
    leave_group(&fx.conn).unwrap();
    let after = dump(&reopen(&fx.ppath));
    assert_eq!(after.keys().collect::<Vec<_>>(), before.keys().collect::<Vec<_>>(), "no table comes or goes");
    for (table, rows) in &before {
        if CLEARED.contains(&table.as_str()) {
            assert!(!rows.is_empty(), "the fixture fills {table}");
            assert!(after[table].is_empty(), "{table} is cleared");
        } else if !CHANGED.contains(&table.as_str()) {
            assert_eq!(&after[table], rows, "{table} is unchanged");
        }
    }
    let unchanged_meta: Vec<&String> = before["meta"].iter().filter(|r| !r.contains("group_")).collect();
    assert_eq!(after["meta"].iter().collect::<Vec<_>>(), unchanged_meta);
}

#[test]
fn a_failure_part_way_leaves_the_project_as_it_was() {
    let fx = fixture();
    let before = dump(&fx.conn);
    fx.conn
        .execute_batch("CREATE TEMP TRIGGER fail BEFORE INSERT ON main.event_placements BEGIN SELECT RAISE(ABORT, 'boom'); END")
        .unwrap();
    assert!(leave_group(&fx.conn).is_err());
    fx.conn.execute_batch("DROP TRIGGER temp.fail").unwrap();
    assert_eq!(dump(&fx.conn), before);
}

#[test]
fn a_handle_that_the_group_also_has_refuses_and_names_it() {
    let fx = fixture();
    fx.conn
        .execute("UPDATE main.entries SET handle = 'Hero', handle_key = (SELECT handle_key FROM grp.entries WHERE id = ?1) WHERE id = ?2", params![fx.hero, fx.spell])
        .unwrap();
    let before = dump(&fx.conn);
    let err = leave_group(&fx.conn).unwrap_err();
    assert!(matches!(&err, DbError::HandlesInUse(h) if h == &["Hero"]), "{err}");
    assert_eq!(dump(&fx.conn), before);
}

#[test]
fn an_alias_that_the_project_added_and_the_group_added_later_refuses_plainly() {
    let fx = fixture();
    add_relation_alias_side(&fx._group, &fx.r1, "target", "先生").unwrap();
    let before = dump(&fx.conn);
    assert!(matches!(leave_group(&fx.conn), Err(DbError::Refused("aliasClash"))));
    assert_eq!(dump(&fx.conn), before);
}

#[test]
fn a_project_relation_that_the_group_has_too_refuses_plainly() {
    let fx = fixture();
    // The group's 住在 relation, made in the project too while the group was away: same ends, same kind.
    fx.conn
        .execute(
            "INSERT INTO main.relations (id, source_entry_id, target_entry_id, kind, created_at)
             SELECT 'twin-relation', source_entry_id, target_entry_id, kind, 0 FROM grp.relations WHERE kind = '住在'",
            [],
        )
        .unwrap();
    assert!(matches!(leave_group(&fx.conn), Err(DbError::Refused("relationClash"))));
}

#[test]
fn a_move_cut_short_or_a_missing_group_refuses() {
    let fx = fixture();
    fx.conn.execute("INSERT INTO main.entry_moves (entry_id, direction, started_at) VALUES (?1, 'to_project', 0)", [&fx.hero]).unwrap();
    assert!(matches!(leave_group(&fx.conn), Err(DbError::Refused("moveInProgress"))));
    fx.conn.execute("DELETE FROM main.entry_moves", []).unwrap();
    fx.conn.execute_batch("DETACH DATABASE grp").unwrap();
    assert!(matches!(leave_group(&fx.conn), Err(DbError::Invalid(_))));
    assert!(meta_get(&fx.conn, "group_id").unwrap().is_some());
}

#[test]
fn an_event_made_while_the_group_was_away_joins_the_group_event_type() {
    let mut fx = fixture();
    let group_path = meta_get(&fx.conn, "group_path").unwrap().unwrap();
    crate::db::meta_set(&fx.conn, "group_path", "/nowhere/g.db").unwrap();
    drop(std::mem::replace(&mut fx.conn, Connection::open_in_memory().unwrap()));
    let (away, status) = open_project(&fx.ppath).unwrap();
    assert_eq!(status, GroupStatus::Unavailable);
    let lost = create_event(&away, &event("Lost", None, 50)).unwrap().id;
    let own_type: String = away.query_row("SELECT type_id FROM main.entries WHERE id = ?1", [&lost], |r| r.get(0)).unwrap();
    let own_when: String = away
        .query_row("SELECT id FROM main.slots WHERE type_id = ?1 AND system_key = 'when'", [&own_type], |r| r.get(0))
        .unwrap();
    let magic: String = away.query_row("SELECT id FROM main.entry_types WHERE name = '魔法'", [], |r| r.get(0)).unwrap();
    let options = format!(r#"{{"targetTypeId":"{own_type}","multiple":false}}"#);
    let aim = create_slot(&away, &magic, "目標", SlotKind::Relation, false, false, Some(&options)).unwrap().id;
    let link = TokenRef::Slot { entry_id: lost.clone(), slot_id: own_when.clone() }.format();
    away.execute("UPDATE main.manuscript_nodes SET body_json = ?2 WHERE id = ?1", params![fx.scene, link]).unwrap();
    crate::db::meta_set(&away, "group_path", &group_path).unwrap();
    drop(away);
    fx.conn = open_project(&fx.ppath).unwrap().0;
    // An override of a group entry's text links to the event's time too.
    let bio: String = fx.conn
        .query_row("SELECT id FROM grp.slots WHERE type_id = ?1 AND name = '簡介'", [&fx.character], |r| r.get(0))
        .unwrap();
    set_override(&fx.conn, &fx.hero, &bio, &serde_json::to_string(&link).unwrap()).unwrap();
    let start_before = list_events(&fx.conn, None).unwrap().into_iter().find(|e| e.event.id == lost).unwrap().event.start;
    assert_eq!(start_before.as_ref().map(|d| d.year), Some(50));

    leave_group(&fx.conn).unwrap();
    let after = reopen(&fx.ppath);
    let group_type: String = fx._group.query_row("SELECT id FROM entry_types WHERE system_key = 'event'", [], |r| r.get(0)).unwrap();
    let group_when: String = fx._group
        .query_row("SELECT id FROM slots WHERE type_id = ?1 AND system_key = 'when'", [&group_type], |r| r.get(0))
        .unwrap();
    let event_types: Vec<String> = after
        .prepare("SELECT id FROM main.entry_types WHERE system_key = 'event'")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap();
    assert_eq!(event_types, [group_type.clone()]);
    let moved = list_events(&after, None).unwrap().into_iter().find(|e| e.event.id == lost).unwrap().event;
    assert_eq!(moved.start, start_before);
    let moved_type: String = after.query_row("SELECT type_id FROM main.entries WHERE id = ?1", [&lost], |r| r.get(0)).unwrap();
    assert_eq!(moved_type, group_type);
    let body: String = after.query_row("SELECT body_json FROM main.manuscript_nodes WHERE id = ?1", [&fx.scene], |r| r.get(0)).unwrap();
    let relinked = TokenRef::Slot { entry_id: lost, slot_id: group_when }.format();
    assert_eq!(body, relinked);
    let overridden: Vec<String> = effective_values(&after, &fx.hero).unwrap().into_iter().filter(|v| v.slot_id == bio).map(|v| v.value_json).collect();
    assert_eq!(overridden, [serde_json::to_string(&relinked).unwrap()]);
    let aimed: String = after.query_row("SELECT options_json FROM main.slots WHERE id = ?1", [&aim], |r| r.get(0)).unwrap();
    assert!(aimed.contains(&group_type), "{aimed}");
}
