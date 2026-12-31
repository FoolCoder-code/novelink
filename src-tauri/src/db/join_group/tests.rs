use super::*;
use std::collections::HashSet;
use std::path::PathBuf;

use rusqlite::params;
use tempfile::TempDir;

use crate::db::effective_entries::list_effective_entries;
use crate::db::entries::create_entry;
use crate::db::event_entries::{EventInput, create_event, list_events};
use crate::db::events::{EventDate, Precision};
use crate::db::leave_group::tests::dump;
use crate::db::manuscript::{NodeKind, create_node};
use crate::db::mention_token::TokenRef;
use crate::db::calendar::{Month, RulesetInput, create_ruleset};
use crate::db::entries::set_value;
use crate::db::events::create_lane;
use crate::db::types::{SlotKind, create_slot, list_types, seed_builtin_types};
use crate::db::{GroupStatus, create_group, create_project, meta_get, open_project};

struct Fx {
    _dir: TempDir,
    conn: Connection,
    group: Connection,
    gpath: PathBuf,
    ppath: PathBuf,
    gid: String,
    hero: String,
    lost: String,
    scene: String,
}

/// A group with the built-in types and one entry, and a project on its own with the built-in types, an own event and
/// a scene that links to the event's time.
fn fixture() -> Fx {
    let dir = TempDir::new().unwrap();
    let gpath = dir.path().join("g.db");
    let group = create_group(&gpath, "G").unwrap();
    seed_builtin_types(&group).unwrap();
    let gid = meta_get(&group, "id").unwrap().unwrap();
    let character = list_types(&group).unwrap().into_iter().find(|t| t.name == "角色").unwrap().id;
    let hero = create_entry(&group, &character, Some("Hero")).unwrap().id;
    group.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)").unwrap();

    let ppath = dir.path().join("p.db");
    drop(create_project(&ppath, "P", None).unwrap());
    let (conn, _) = open_project(&ppath).unwrap();
    seed_builtin_types(&conn).unwrap();
    let input = EventInput {
        title: "Lost".into(),
        lane_id: None,
        ruleset_id: Some("gregorian".into()),
        start: Some(EventDate { year: 50, month: None, day: None, hour: None }),
        end: None,
        precision: Some(Precision::Year),
        scene_id: None,
        image: None,
    };
    let lost = create_event(&conn, &input).unwrap().id;
    let when: String = conn
        .query_row(
            "SELECT s.id FROM main.slots s JOIN main.entries e ON e.type_id = s.type_id WHERE e.id = ?1 AND s.system_key = 'when'",
            [&lost],
            |r| r.get(0),
        )
        .unwrap();
    let chapter = create_node(&conn, None, NodeKind::Chapter, "C").unwrap().id;
    let scene = create_node(&conn, Some(&chapter), NodeKind::Scene, "S").unwrap().id;
    let link = TokenRef::Slot { entry_id: lost.clone(), slot_id: when }.format();
    conn.execute("UPDATE main.manuscript_nodes SET body_json = ?2 WHERE id = ?1", params![scene, link]).unwrap();
    Fx { _dir: dir, conn, group, gpath, ppath, gid, hero, lost, scene }
}

fn join(fx: &Fx) -> Result<()> {
    join_group(&fx.conn, &fx.gpath, &fx.gid, SameNames::Keep)
}

fn group_event_slot(group: &Connection, key: &str) -> (String, String) {
    group
        .query_row(
            "SELECT t.id, s.id FROM entry_types t JOIN slots s ON s.type_id = t.id WHERE t.system_key = 'event' AND s.system_key = ?1",
            [key],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap()
}

#[test]
fn joining_reads_the_group_and_keeps_own_events_on_the_group_event_type() {
    let fx = fixture();
    let start = list_events(&fx.conn, None).unwrap()[0].event.start.clone();
    join(&fx).unwrap();
    let (after, status) = open_project(&fx.ppath).unwrap();
    assert_eq!(status, GroupStatus::Attached);
    assert_eq!(meta_get(&after, "group_id").unwrap(), Some(fx.gid.clone()));
    let names: Vec<String> = list_effective_entries(&after, None).unwrap().into_iter().map(|e| e.name).collect();
    assert!(names.contains(&"Hero".to_string()), "{names:?}");
    let _ = &fx.hero;

    let (group_type, group_when) = group_event_slot(&fx.group, "when");
    let events = list_events(&after, None).unwrap();
    assert_eq!(events.len(), 1);
    assert_eq!((events[0].event.id.clone(), events[0].event.start.clone()), (fx.lost.clone(), start));
    let lost_type: String = after.query_row("SELECT type_id FROM main.entries WHERE id = ?1", [&fx.lost], |r| r.get(0)).unwrap();
    assert_eq!(lost_type, group_type);
    let body: String = after.query_row("SELECT body_json FROM main.manuscript_nodes WHERE id = ?1", [&fx.scene], |r| r.get(0)).unwrap();
    assert_eq!(body, TokenRef::Slot { entry_id: fx.lost.clone(), slot_id: group_when }.format());
    // A fresh own event type stands by for when the group cannot be read, as a project made in a group has.
    let own_event_types: i64 = after
        .query_row("SELECT count(*) FROM main.entry_types WHERE system_key = 'event' AND id NOT IN (SELECT type_id FROM main.entries)", [], |r| r.get(0))
        .unwrap();
    assert_eq!(own_event_types, 1);
}

#[test]
fn a_handle_that_the_group_has_refuses_the_join_and_names_it() {
    let fx = fixture();
    let character = list_types(&fx.conn).unwrap().into_iter().find(|t| t.name == "角色").unwrap().id;
    create_entry(&fx.conn, &character, Some("Hero")).unwrap();
    let before = dump(&fx.conn);
    let err = join(&fx).unwrap_err();
    assert!(matches!(&err, DbError::HandlesInUse(h) if h == &["Hero"]), "{err}");
    assert_eq!(dump(&fx.conn), before);
    assert!(fx.conn.query_row("SELECT count(*) FROM pragma_database_list WHERE name = 'grp'", [], |r| r.get::<_, i64>(0)).unwrap() == 0);
}

#[test]
fn a_project_already_in_a_group_or_a_group_of_another_id_refuses() {
    let fx = fixture();
    assert!(matches!(join_group(&fx.conn, &fx.gpath, "another", SameNames::Keep), Err(DbError::Invalid(_))));
    crate::db::meta_set(&fx.conn, "group_id", "elsewhere").unwrap();
    let before = dump(&fx.conn);
    assert!(matches!(join(&fx), Err(DbError::Invalid(_))));
    assert_eq!(dump(&fx.conn), before);
}

#[test]
fn rejoining_the_group_the_project_left_refuses_with_one_plain_reason() {
    let fx = fixture();
    // The group's types are the project's own copies now, with the same ids; no entry, so no handle is shared.
    fx.group.execute_batch("DELETE FROM entries").unwrap();
    join(&fx).unwrap();
    let (conn, _) = open_project(&fx.ppath).unwrap();
    crate::db::leave_group::leave_group(&conn).unwrap();
    let before = dump(&conn);
    assert!(matches!(join_group(&conn, &fx.gpath, &fx.gid, SameNames::Keep), Err(DbError::Refused(HOLDS_GROUP_DATA))));
    assert_eq!(dump(&conn), before);
}

#[test]
fn a_shared_id_refuses_before_shared_handles_are_named() {
    let fx = fixture();
    let character: String = fx.group.query_row("SELECT type_id FROM entries WHERE id = ?1", [&fx.hero], |r| r.get(0)).unwrap();
    // The group's entry, under its own id and handle, as a project that left the group holds it.
    fx.conn
        .execute(
            "INSERT INTO main.entries (id, type_id, created_at, updated_at, handle, handle_key, name) VALUES (?1, ?2, 0, 0, 'Hero', ?3, 'Hero')",
            params![fx.hero, character, crate::db::handle::normalize_key("Hero")],
        )
        .unwrap();
    assert!(matches!(join(&fx), Err(DbError::Refused(HOLDS_GROUP_DATA))));
}

#[test]
fn joining_never_writes_the_group_file() {
    let fx = fixture();
    let before = std::fs::read(&fx.gpath).unwrap();
    join(&fx).unwrap();
    drop(open_project(&fx.ppath).unwrap());
    assert_eq!(std::fs::read(&fx.gpath).unwrap(), before);
}

/// A slot of `type_id` by name, in the file `conn` reads as `schema`.
fn slot_named(conn: &Connection, schema: &str, type_id: &str, name: &str) -> String {
    conn.query_row(&format!("SELECT id FROM {schema}.slots WHERE type_id = ?1 AND name = ?2"), params![type_id, name], |r| r.get(0))
        .unwrap()
}

fn type_named(conn: &Connection, schema: &str, name: &str) -> String {
    conn.query_row(&format!("SELECT id FROM {schema}.entry_types WHERE name = ?1"), [name], |r| r.get(0)).unwrap()
}

/// Every text cell of every table of the project file that holds `id`, as `table.column`.
fn cells_holding(conn: &Connection, id: &str) -> Vec<String> {
    let tables: Vec<String> = conn
        .prepare("SELECT name FROM main.sqlite_master WHERE type = 'table'")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap();
    let mut found = Vec::new();
    for table in tables {
        let columns: Vec<String> = conn
            .prepare(&format!("SELECT name FROM pragma_table_info('{table}')"))
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        for column in columns {
            let hit: bool = conn
                .query_row(&format!("SELECT EXISTS (SELECT 1 FROM main.\"{table}\" WHERE instr(CAST(\"{column}\" AS TEXT), ?1) > 0)"), [id], |r| r.get(0))
                .unwrap();
            if hit {
                found.push(format!("{table}.{column}"));
            }
        }
    }
    found
}

struct Merge {
    fx: Fx,
    ann: String,
    /// Every type, field, calendar and choice id that the project file defined before the join.
    defined: HashSet<String>,
    group_character: String,
}

/// The ids of every type, field, project field, calendar and choice that a file defines in `main`.
fn defined_ids(conn: &Connection) -> HashSet<String> {
    let mut ids: HashSet<String> = HashSet::new();
    for sql in [
        "SELECT id FROM main.entry_types",
        "SELECT id FROM main.slots",
        "SELECT id FROM main.project_slots",
        "SELECT id FROM main.calendar_rulesets",
        "SELECT j.value ->> '$.id' FROM main.slots s, json_each(s.options_json, '$.choices') j WHERE json_valid(s.options_json)",
        "SELECT j.value ->> '$.id' FROM main.project_slots s, json_each(s.options_json, '$.choices') j WHERE json_valid(s.options_json)",
    ] {
        let mut stmt = conn.prepare(sql).unwrap();
        ids.extend(stmt.query_map([], |r| r.get::<_, Option<String>>(0)).unwrap().filter_map(|r| r.unwrap()));
    }
    ids
}

/// The project and the group both have 角色 with fields that match, fields whose options or unit differ, a calendar
/// of the same name and settings, and links to all of them in the project's text and settings.
fn merge_fixture() -> Merge {
    let fx = fixture();
    let (g, p) = (&fx.group, &fx.conn);
    let group_character = type_named(g, "main", "角色");
    let own_character = type_named(p, "main", "角色");
    let own_item = type_named(p, "main", "物品");
    let choices = |a: &str, b: &str| format!(r#"{{"choices":[{{"id":"{a}","label":"善"}},{{"id":"{b}","label":"惡"}}]}}"#);
    let select = |c: &Connection, t: &str, name: &str, options: &str| create_slot(c, t, name, SlotKind::Select, false, false, Some(options)).unwrap().id;
    let side_g = select(g, &group_character, "陣營", &choices("0000g-good", "0000g-evil"));
    let side_p = select(p, &own_character, "陣營", &choices("0000p-good", "0000p-evil"));
    select(g, &group_character, "等級", r#"{"choices":[{"id":"0000g-s","label":"S"}]}"#);
    let rank_p = select(p, &own_character, "等級", r#"{"choices":[{"id":"0000p-a","label":"A"}]}"#);
    let unit = |u: &str| format!(r#"{{"integer":false,"min":null,"max":null,"unit":"{u}"}}"#);
    create_slot(g, &group_character, "身高", SlotKind::Number, false, false, Some(&unit("m"))).unwrap();
    let height_p = create_slot(p, &own_character, "身高", SlotKind::Number, false, false, Some(&unit("cm"))).unwrap().id;
    // Absent options and spelled-out defaults mean the same field.
    create_slot(g, &group_character, "標記", SlotKind::Image, false, false, None).unwrap();
    let mark_p = create_slot(p, &own_character, "標記", SlotKind::Image, false, false, Some(r#"{"multiple":false}"#)).unwrap().id;
    let holder = create_slot(p, &own_item, "持有者", SlotKind::Relation, false, false, Some(&format!(r#"{{"targetTypeId":"{own_character}","multiple":false}}"#))).unwrap().id;
    let ruleset = |c: &Connection| create_ruleset(c, &RulesetInput { name: "星曆".into(), hours_per_day: 24, minutes_per_hour: 60, months: vec![Month { name: "一".into(), days: 30 }], offset_hours: 0 }).unwrap().id;
    let group_ruleset = ruleset(g);
    let own_ruleset = ruleset(p);
    // A multiple choice maps each value by label; a date on the same-name calendar follows it into the group's.
    let traits = |a: &str, b: &str| format!(r#"{{"choices":[{{"id":"{a}","label":"勇"}},{{"id":"{b}","label":"智"}}]}}"#);
    create_slot(g, &group_character, "特質", SlotKind::MultiSelect, false, false, Some(&traits("0000g-brave", "0000g-wise"))).unwrap();
    let traits_p = create_slot(p, &own_character, "特質", SlotKind::MultiSelect, false, false, Some(&traits("0000p-brave", "0000p-wise"))).unwrap().id;
    let on = |id: &str| format!(r#"{{"rulesetId":"{id}"}}"#);
    create_slot(g, &group_character, "生日", SlotKind::Date, false, false, Some(&on(&group_ruleset))).unwrap();
    let birthday_p = create_slot(p, &own_character, "生日", SlotKind::Date, false, false, Some(&on(&own_ruleset))).unwrap().id;
    let lane = create_lane(p, "支線", "circle", None, &own_ruleset).unwrap().id;

    let ann = create_entry(p, &own_character, Some("Ann")).unwrap().id;
    let full_p = slot_named(p, "main", &own_character, "全名");
    set_value(p, &ann, &full_p, "\"Ann Full\"").unwrap();
    set_value(p, &ann, &side_p, "\"0000p-evil\"").unwrap();
    set_value(p, &ann, &rank_p, "\"0000p-a\"").unwrap();
    set_value(p, &ann, &height_p, "170").unwrap();
    set_value(p, &ann, &mark_p, "\"ann.png\"").unwrap();
    set_value(p, &ann, &traits_p, r#"["0000p-wise","0000p-brave"]"#).unwrap();
    set_value(p, &ann, &birthday_p, &format!(r#"{{"year":3,"month":1,"day":2,"rulesetId":"{own_ruleset}"}}"#)).unwrap();
    // Links to a merged field in a long text, and in a snapshot of the scene.
    let link = TokenRef::Slot { entry_id: ann.clone(), slot_id: slot_named(p, "main", &own_character, "全名") }.format();
    let bio_p = slot_named(p, "main", &own_character, "簡介");
    set_value(p, &ann, &bio_p, &serde_json::to_string(&format!("見 {link}")).unwrap()).unwrap();
    p.execute(
        "INSERT INTO main.scene_snapshots (id, scene_id, created_at, body, word_count, word_count_all) VALUES ('snap', ?1, 0, ?2, 0, 0)",
        params![fx.scene, link],
    )
    .unwrap();
    let sword = create_entry(p, &own_item, Some("Sword")).unwrap().id;
    set_value(p, &sword, &holder, &serde_json::to_string(&ann).unwrap()).unwrap();
    let body = [TokenRef::Slot { entry_id: ann.clone(), slot_id: full_p.clone() }.format(), TokenRef::Entry { entry_id: ann.clone() }.format()].join(" ");
    p.execute("UPDATE main.manuscript_nodes SET body_json = ?2 WHERE id = ?1", params![fx.scene, body]).unwrap();
    p.execute("INSERT INTO main.graph_settings (key, value) VALUES ('filters', ?1)", [format!(r#"{{"types":["{own_character}"]}}"#)]).unwrap();
    let _ = (lane, side_g);
    let _ = (own_item, side_p, own_ruleset);
    let defined = defined_ids(p);
    Merge { fx, ann, defined, group_character }
}

/// The values of an entry by field name, as the project reads them.
fn values_by_name(conn: &Connection, entry: &str) -> std::collections::BTreeMap<String, String> {
    let entry_type = crate::db::effective_entries::get_effective_entry(conn, entry).unwrap().type_id;
    let names: std::collections::HashMap<String, String> = crate::db::effective_types::list_effective_slots(conn, &entry_type)
        .unwrap()
        .into_iter()
        .map(|s| (s.slot.id.clone(), s.slot.name.clone()))
        .collect();
    crate::db::effective_entries::effective_values(conn, entry)
        .unwrap()
        .into_iter()
        .map(|v| (names[&v.slot_id].clone(), v.value_json))
        .collect()
}

#[test]
fn merging_moves_own_entries_onto_the_group_types_and_loses_no_value() {
    let m = merge_fixture();
    let before = values_by_name(&m.fx.conn, &m.ann);
    join_group(&m.fx.conn, &m.fx.gpath, &m.fx.gid, SameNames::Merge).unwrap();
    let (after, _) = open_project(&m.fx.ppath).unwrap();

    let ann_type: String = after.query_row("SELECT type_id FROM main.entries WHERE id = ?1", [&m.ann], |r| r.get(0)).unwrap();
    assert_eq!(ann_type, m.group_character);
    let values = values_by_name(&after, &m.ann);
    assert_eq!(values["全名"], before["全名"]);
    assert_eq!(values["陣營"], "\"0000g-evil\"", "a choice maps by its label");
    // A field whose options or unit differ stays the project's, under a name of its own.
    assert_eq!(values["等級（本專案）"], before["等級"]);
    assert_eq!(values["身高（本專案）"], before["身高"]);
    assert_eq!(values["標記"], before["標記"], "an absent option reads as its default");
    assert_eq!(values["特質"], r#"["0000g-wise","0000g-brave"]"#);
    let group_ruleset: String = m.fx.group.query_row("SELECT id FROM calendar_rulesets WHERE name = '星曆'", [], |r| r.get(0)).unwrap();
    assert_eq!(values["生日"], before["生日"].replace(&before_ruleset(&before["生日"]), &group_ruleset), "the date is on the group's calendar now");
    assert!(!values.contains_key("生日（本專案）"));
    assert_eq!(values.len(), before.len());
    // One type of each name is left: the group's.
    let characters: i64 = after.query_row("SELECT count(*) FROM main.entry_types WHERE name = '角色'", [], |r| r.get(0)).unwrap();
    assert_eq!(characters, 0);
    let lane_ruleset: String = after.query_row("SELECT ruleset_id FROM main.lanes WHERE name = '支線'", [], |r| r.get(0)).unwrap();
    let group_ruleset: String = m.fx.group.query_row("SELECT id FROM calendar_rulesets WHERE name = '星曆'", [], |r| r.get(0)).unwrap();
    assert_eq!(lane_ruleset, group_ruleset, "the same calendar merges into the group's");
}

#[test]
fn after_merging_no_text_in_the_project_file_holds_a_removed_id() {
    let m = merge_fixture();
    join_group(&m.fx.conn, &m.fx.gpath, &m.fx.gid, SameNames::Merge).unwrap();
    let (after, _) = open_project(&m.fx.ppath).unwrap();
    let left = defined_ids(&after);
    let removed: Vec<&String> = m.defined.iter().filter(|id| !left.contains(*id)).collect();
    assert!(removed.len() >= 7, "the merge removed the own types, fields, calendar and choices: {removed:?}");
    for id in removed {
        assert_eq!(cells_holding(&after, id), Vec::<String>::new(), "{id} is gone");
    }
}

#[test]
fn keeping_both_leaves_the_own_types_and_refuses_a_calendar_of_the_same_name() {
    let m = merge_fixture();
    let before = dump(&m.fx.conn);
    assert!(matches!(join_group(&m.fx.conn, &m.fx.gpath, &m.fx.gid, SameNames::Keep), Err(DbError::CalendarsInUse(c)) if c == ["星曆"]));
    assert_eq!(dump(&m.fx.conn), before);
    m.fx.conn.execute("UPDATE main.calendar_rulesets SET name = '月曆' WHERE name = '星曆'", []).unwrap();
    join_group(&m.fx.conn, &m.fx.gpath, &m.fx.gid, SameNames::Keep).unwrap();
    let (after, _) = open_project(&m.fx.ppath).unwrap();
    let characters: i64 = after.query_row("SELECT count(*) FROM main.entry_types WHERE name = '角色'", [], |r| r.get(0)).unwrap();
    assert_eq!(characters, 1, "the project's 角色 stays beside the group's");
}

#[test]
fn a_calendar_of_the_same_name_with_other_settings_refuses_a_merge() {
    let m = merge_fixture();
    m.fx.conn.execute("UPDATE main.calendar_rulesets SET hours_per_day = 30 WHERE name = '星曆'", []).unwrap();
    let before = dump(&m.fx.conn);
    assert!(matches!(join_group(&m.fx.conn, &m.fx.gpath, &m.fx.gid, SameNames::Merge), Err(DbError::CalendarsInUse(c)) if c == ["星曆"]));
    assert_eq!(dump(&m.fx.conn), before);
}

#[test]
fn two_own_calendars_of_one_name_are_both_weighed() {
    let m = merge_fixture();
    // A project that left a group can hold its own calendar and the group's copy under one name.
    m.fx.conn
        .execute("INSERT INTO main.calendar_rulesets (id, name, hours_per_day, minutes_per_hour, sort) VALUES ('copied-calendar', '星曆', 30, 60, 9)", [])
        .unwrap();
    assert!(!same_names(&m.fx.conn, &m.fx.group).unwrap().calendars[0].same_settings);
    assert!(matches!(join_group(&m.fx.conn, &m.fx.gpath, &m.fx.gid, SameNames::Merge), Err(DbError::CalendarsInUse(c)) if c == ["星曆"]));
}

#[test]
fn the_preview_names_the_same_types_and_calendars() {
    let m = merge_fixture();
    let found = same_names(&m.fx.conn, &m.fx.group).unwrap();
    assert_eq!(found.types, ["物品", "角色", "勢力", "地點"].iter().map(|s| s.to_string()).collect::<std::collections::BTreeSet<_>>().into_iter().collect::<Vec<_>>());
    assert_eq!(found.calendars, [SameCalendar { name: "星曆".into(), same_settings: true }]);
}

fn before_ruleset(date_json: &str) -> String {
    serde_json::from_str::<serde_json::Value>(date_json).unwrap()["rulesetId"].as_str().unwrap().to_string()
}

/// The fixture's project, joined to its group and opened again so the group is attached, and a second group with one
/// entry named `entry`. Returns the open project and the second group's file and id.
fn grouped_and_second_group(fx: &Fx, entry: &str) -> (Connection, PathBuf, String) {
    join(fx).unwrap();
    let (conn, status) = open_project(&fx.ppath).unwrap();
    assert_eq!(status, GroupStatus::Attached);
    let hpath = fx.ppath.with_file_name("h.db");
    let other = create_group(&hpath, "H").unwrap();
    seed_builtin_types(&other).unwrap();
    let character = list_types(&other).unwrap().into_iter().find(|t| t.name == "角色").unwrap().id;
    create_entry(&other, &character, Some(entry)).unwrap();
    other.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)").unwrap();
    let hid = meta_get(&other, "id").unwrap().unwrap();
    (conn, hpath, hid)
}

fn own_entry_count(conn: &Connection) -> i64 {
    conn.query_row("SELECT count(*) FROM main.entries", [], |r| r.get(0)).unwrap()
}

#[test]
fn changing_group_leaves_and_joins_in_one_write() {
    let fx = fixture();
    let (conn, hpath, hid) = grouped_and_second_group(&fx, "Wanderer");

    change_group(&conn, &hpath, &hid, SameNames::Keep).unwrap();

    assert_eq!(meta_get(&conn, "group_id").unwrap(), Some(hid));
    let (conn, status) = open_project(&fx.ppath).unwrap();
    assert_eq!(status, GroupStatus::Attached);
    let mut names: Vec<String> = list_effective_entries(&conn, None).unwrap().into_iter().map(|e| e.name).collect();
    names.sort();
    assert!(names.contains(&"Hero".to_string()) && names.contains(&"Wanderer".to_string()), "{names:?}");
}

#[test]
fn a_join_that_fails_after_the_leave_keeps_the_old_group_and_copies_nothing() {
    let fx = fixture();
    // Leaving copies Hero, and the second group has a Hero too, so the join step refuses after the leave step ran.
    let (conn, hpath, hid) = grouped_and_second_group(&fx, "Hero");
    let before = own_entry_count(&conn);

    let err = change_group(&conn, &hpath, &hid, SameNames::Keep).unwrap_err();

    assert!(matches!(err, DbError::HandlesInUse(_)), "{err:?}");
    assert_eq!(meta_get(&conn, "group_id").unwrap(), Some(fx.gid.clone()), "still in the old group");
    assert_eq!(own_entry_count(&conn), before, "nothing was copied");
    assert!(group_available(&conn).unwrap(), "the old group stays attached");
    let schemas: Vec<String> = conn.prepare("PRAGMA database_list").unwrap().query_map([], |r| r.get(1)).unwrap().collect::<rusqlite::Result<_>>().unwrap();
    assert!(!schemas.iter().any(|s| s != "main" && s != "temp" && s != "grp"), "the new group is detached: {schemas:?}");
}
