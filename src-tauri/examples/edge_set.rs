//! Writes the edge-case set: real project and group folders that stress the app's data paths.
//! Usage: `cargo run --example edge_set -- <out_dir> [--force] [--big 500,1500,5000]`
//! Everything goes through the app's own db layer (compiled from `src/db`). A case the db layer
//! refuses is not an error here: it is listed in the report, because the refusal is the finding.
#![allow(dead_code)]

#[path = "../src/db/mod.rs"]
mod db;
#[path = "support/mod.rs"]
mod support;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde_json::{Value, json};

use db::calendar::{Month, RulesetInput, create_ruleset};
use db::effective_entries::{set_name_override, set_override};
use db::entries::{create_entry, set_value};
use db::event_entries::{EventInput, create_event};
use db::event_links::{Side, create_link};
use db::events::{EventDate, Precision, create_lane};
use db::graph::{GraphPosition, positions_set};
use db::manuscript::{NodeKind, create_node, replace_mentions, set_body};
use db::project_general::{ProjectGeneralPatch, general_patch};
use db::project_meta::{ProjectMetaPatch, meta_patch};
use db::project_slots::create_project_slot;
use db::relations::{add_editable_relation_alias, create_relation_with, set_relation_aliases_enabled};
use db::snapshots::{Policy, create_manual};
use db::types::{SlotKind, create_slot, create_type, list_slots};
use db::{create_group, meta_get, meta_set, now_ms, open_project};

use support::{P, Res, Scene, compose, fast, finish, new_project, path_str, slot_id, type_id};

const README: &str = include_str!("edge_set_readme.md");

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(out) = args.iter().find(|a| !a.starts_with("--") && !a.chars().next().is_some_and(|c| c.is_ascii_digit())) else {
        eprintln!("usage: edge_set <out_dir> [--force] [--big 500,1500,5000]");
        std::process::exit(2);
    };
    let force = args.iter().any(|a| a == "--force");
    let big: Vec<usize> = args
        .iter()
        .position(|a| a == "--big")
        .and_then(|i| args.get(i + 1))
        .map(|list| list.split(',').filter_map(|n| n.trim().parse().ok()).collect())
        .unwrap_or_else(|| vec![500, 1500, 5000]);
    if let Err(e) = build(Path::new(out), force, &big) {
        eprintln!("edge set failed: {e}");
        std::process::exit(1);
    }
}

// ---------------------------------------------------------------------------------------------
// Report

#[derive(Default)]
struct Rep {
    made: usize,
    /// The db layer refused something that was meant to work.
    unexpected: Vec<String>,
    /// The db layer refused something that was meant to be refused.
    refused: Vec<String>,
    /// The db layer accepted something that was meant to be refused.
    accepted: Vec<String>,
}

impl Rep {
    fn ok<T>(&mut self, label: &str, result: Res<T>) -> Option<T> {
        match result {
            Ok(v) => {
                self.made += 1;
                Some(v)
            }
            Err(e) => {
                self.unexpected.push(format!("{label}: {e}"));
                None
            }
        }
    }

    fn refuse<T>(&mut self, label: &str, result: Res<T>) {
        match result {
            Ok(_) => self.accepted.push(label.to_string()),
            Err(e) => self.refused.push(format!("{label}: {e}")),
        }
    }
}

struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        self.0 >> 33
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
}

// ---------------------------------------------------------------------------------------------
// Small helpers

fn d(year: i64, month: Option<i64>, day: Option<i64>, hour: Option<i64>) -> EventDate {
    EventDate { year, month, day, hour }
}

fn day(year: i64, month: i64, dd: i64) -> EventDate {
    d(year, Some(month), Some(dd), None)
}

fn hour(year: i64, month: i64, dd: i64, h: i64) -> EventDate {
    d(year, Some(month), Some(dd), Some(h))
}

fn ev(title: &str, lane: Option<&str>, ruleset: &str, start: Option<EventDate>, end: Option<EventDate>, precision: Option<Precision>) -> EventInput {
    EventInput {
        title: title.to_string(),
        lane_id: lane.map(String::from),
        ruleset_id: Some(ruleset.to_string()),
        start,
        end,
        precision,
        scene_id: None,
        image: None,
    }
}

const SURNAMES: [&str; 16] = ["林", "沈", "陳", "蘇", "顧", "周", "吳", "鄭", "許", "趙", "孫", "李", "王", "張", "劉", "楊"];
const GIVEN: [&str; 20] = ["默", "舟", "雨", "晴", "鍾", "岸", "潮", "禾", "燈", "塔", "港", "霧", "風", "霜", "遠", "安", "寧", "川", "野", "白"];
const KINDS: [&str; 14] = ["同伴", "競爭", "隸屬", "持有", "守護", "來自", "出身", "駐地", "發生地", "師徒", "仇敵", "戀人", "親屬", "盟友"];
const SENTENCES: [&str; 8] = [
    "雨從黃昏開始下，像是港口忘了關上的水龍頭。",
    "他把領子豎起來，走進灰港最窄的那條巷子。",
    "The tide was out, and the harbour smelled of salt and diesel.",
    "「你來晚了。」她沒有回頭，只是把燈芯撥亮了一些。",
    "倉庫的門半掩著，裡頭傳來 42 個箱子被拖動的聲音……",
    "遠處的鐘敲了三下——不對，是四下。",
    "她想起父親說過的話：別相信潮水，也別相信承諾。",
    "海關署的燈一盞一盞熄了，只剩下最高那一扇還亮著。",
];

fn person(i: usize) -> String {
    format!("{}{}{}", SURNAMES[i % 16], GIVEN[(i / 16) % 20], GIVEN[(i * 7 + 3) % 20])
}

fn prose(rng: &mut Rng, chars: usize) -> String {
    let mut out = String::new();
    while out.chars().count() < chars {
        out.push_str(SENTENCES[rng.below(SENTENCES.len())]);
        if rng.below(5) == 0 {
            out.push('\n');
        }
    }
    out
}

fn plain(text: &str) -> Scene {
    compose(&[P::T(text)], &HashMap::new())
}

// ---------------------------------------------------------------------------------------------
// Folders

fn new_group(dir: &Path, name: &str) -> Res<(Connection, String, PathBuf)> {
    fs::create_dir_all(dir.join("assets"))?;
    let file = dir.join("novelink.db");
    let conn = create_group(&file, name)?;
    fast(&conn);
    let id = meta_get(&conn, "id")?.ok_or("group has no id")?;
    Ok((conn, id, file))
}

// ---------------------------------------------------------------------------------------------
// Types

struct AllKinds {
    type_id: String,
    slots: HashMap<&'static str, String>,
}

/// One type with every user slot kind, and the option variants worth testing.
fn all_kinds_type(conn: &Connection, name: &str, color: &str, shape: &str, rep: &mut Rep) -> Res<AllKinds> {
    let t = create_type(conn, name, color, shape)?;
    let mut slots = HashMap::new();
    let specs: Vec<(&'static str, SlotKind, bool, bool, Option<Value>)> = vec![
        ("文字", SlotKind::Text, true, true, None),
        ("長文字", SlotKind::LongText, false, false, None),
        ("整數", SlotKind::Number, false, true, Some(json!({ "integer": true, "min": 0, "max": 120, "unit": "歲" }))),
        ("小數", SlotKind::Number, false, false, Some(json!({ "integer": false, "min": null, "max": null, "unit": null }))),
        ("日期", SlotKind::Date, false, false, Some(json!({ "rulesetId": "gregorian" }))),
        ("選擇", SlotKind::Select, false, true, Some(json!({ "choices": [{ "id": "c1", "label": "甲" }, { "id": "c2", "label": "乙" }, { "id": "c3", "label": "一個很長很長很長很長很長的選項標籤" }, { "id": "c4", "label": "" }] }))),
        ("多選", SlotKind::MultiSelect, false, false, Some(json!({ "choices": [{ "id": "c1", "label": "甲" }, { "id": "c2", "label": "乙" }, { "id": "c3", "label": "丙" }, { "id": "c4", "label": "丁" }] }))),
        ("標籤", SlotKind::Tags, false, false, None),
        ("單一關聯", SlotKind::Relation, false, false, Some(json!({ "targetTypeId": null, "multiple": false }))),
        ("多重關聯", SlotKind::Relation, false, false, Some(json!({ "targetTypeId": null, "multiple": true }))),
        ("列表", SlotKind::List, false, false, None),
        (
            "表格",
            SlotKind::Table,
            false,
            false,
            Some(json!({ "defaultView": "cards", "columns": [
                { "id": "col-a", "name": "名稱", "kind": "TEXT", "options": {} },
                { "id": "col-b", "name": "數量", "kind": "NUMBER", "options": { "integer": true, "min": null, "max": null, "unit": null } },
                { "id": "col-c", "name": "日期", "kind": "DATE", "options": { "rulesetId": "gregorian" } },
            ] })),
        ),
        ("單張圖片", SlotKind::Image, false, false, Some(json!({ "multiple": false }))),
        ("多張圖片", SlotKind::Image, false, false, Some(json!({ "multiple": true }))),
    ];
    for (slot_name, kind, required, list, options) in specs {
        let json = options.map(|o| o.to_string());
        if let Some(slot) = rep.ok(&format!("slot {name}/{slot_name}"), create_slot(conn, &t.id, slot_name, kind, required, list, json.as_deref()).map_err(Into::into)) {
            slots.insert(slot_name, slot.id);
        }
    }
    Ok(AllKinds { type_id: t.id, slots })
}

fn fill_values(conn: &Connection, entry: &str, k: &AllKinds, people: &[String], rep: &mut Rep) {
    let table = json!([
        { "col-a": "木箱", "col-b": 12, "col-c": { "year": 1921, "month": 10, "day": 3 } },
        { "col-a": "鐵釘", "col-b": 3000, "col-c": null },
        { "col-a": "", "col-b": null, "col-c": { "year": 1921, "month": null, "day": null } },
        { "col-a": "一個名稱很長很長很長很長很長很長很長很長很長的貨物", "col-b": 0, "col-c": { "year": 1922, "month": 1, "day": 1 } },
    ]);
    let list = json!([
        { "date": { "year": 1921, "month": 10, "day": 3 }, "text": "抵達灰港" },
        { "date": { "year": 1921, "month": 12, "day": null }, "text": "受雇於商會" },
        { "date": null, "text": "" },
    ]);
    let multi: Vec<&String> = people.iter().take(6).collect();
    let values: Vec<(&str, Value)> = vec![
        ("文字", json!("短文字")),
        ("長文字", json!("第一段。\n\n第二段，含「引號」與 English words。\n- 清單一\n- 清單二")),
        ("整數", json!(42)),
        ("小數", json!(3.14159)),
        ("日期", json!({ "year": 1921, "month": 10, "day": 3 })),
        ("選擇", json!("c2")),
        ("多選", json!(["c1", "c3", "c4"])),
        ("標籤", json!(["tag-a", "標籤", "🏷️", "a very long tag with many words in it"])),
        ("單一關聯", json!(people.first())),
        ("多重關聯", json!(multi)),
        ("列表", list),
        ("表格", table),
    ];
    for (slot, value) in values {
        if let Some(id) = k.slots.get(slot) {
            rep.ok(&format!("value {slot}"), set_value(conn, entry, id, &value.to_string()).map_err(Into::into));
        }
    }
}

/// Values the editor should survive: out of range, unknown ids, impossible dates, wrong JSON types.
fn fill_bad_values(conn: &Connection, entry: &str, k: &AllKinds, rep: &mut Rep) {
    let huge = "很長的一段文字。".repeat(4000);
    let values: Vec<(&str, Value)> = vec![
        ("文字", json!(huge)),
        ("整數", json!(-999)),
        ("小數", json!(1e300)),
        ("日期", json!({ "year": 1921, "month": 2, "day": 30 })),
        ("選擇", json!("no-such-choice")),
        ("多選", json!(["c1", "gone", "c1"])),
        ("標籤", json!(["a", "a", "a", ""])),
        ("單一關聯", json!("00000000-0000-0000-0000-000000000000")),
        ("多重關聯", json!(["00000000-0000-0000-0000-000000000000", "also-missing"])),
        ("列表", json!([{ "unknown": 1 }, "not-an-object", { "date": { "year": 1921, "month": 99, "day": 99 }, "text": 5 }])),
        ("表格", json!([{ "col-z": "unknown column" }, {}, { "col-b": "not a number" }])),
        ("長文字", json!(12345)),
    ];
    for (slot, value) in values {
        if let Some(id) = k.slots.get(slot) {
            rep.ok(&format!("bad value {slot}"), set_value(conn, entry, id, &value.to_string()).map_err(Into::into));
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Group

struct GroupCtx {
    character: String,
    full_name_slot: String,
    location: String,
    faction: String,
    people: Vec<String>,
    places: Vec<String>,
    all_kinds: AllKinds,
    harbor_ruleset: String,
    lane_history: String,
    lane_harbor: String,
}

fn harbor_ruleset(conn: &Connection, name: &str) -> Res<String> {
    let months: Vec<Month> = [("霧月", 30), ("潮月", 31), ("燈月", 28), ("風月", 30), ("鹽月", 31), ("錨月", 29), ("星月", 30), ("暮月", 31), ("霜月", 30), ("夜月", 29)]
        .iter()
        .map(|(n, days)| Month { name: n.to_string(), days: *days })
        .collect();
    let input = RulesetInput { name: name.to_string(), hours_per_day: 28, minutes_per_hour: 50, months, offset_hours: 24 * 365 * 400 };
    Ok(create_ruleset(conn, &input)?.id)
}

fn build_group(conn: &Connection, rep: &mut Rep) -> Res<GroupCtx> {
    db::seed_builtin_types(conn)?;
    // The event type keeps only its time as a system field: people and place are relation fields an author adds.
    let event_type = type_id(conn, "事件")?;
    create_slot(conn, &event_type, "參與者", SlotKind::Relation, false, false, Some(r#"{"targetTypeId":null,"multiple":true}"#))?;
    create_slot(conn, &event_type, "地點", SlotKind::Relation, false, false, Some(r#"{"targetTypeId":null,"multiple":false}"#))?;
    let character = type_id(conn, "角色")?;
    let location = type_id(conn, "地點")?;
    let faction = type_id(conn, "勢力")?;
    let item = type_id(conn, "物品")?;
    let full_name = slot_id(conn, &character, "全名")?;
    let intro = slot_id(conn, &character, "簡介")?;
    let age = slot_id(conn, &character, "年齡")?;
    let mut people = Vec::new();
    for (i, name) in ["林默", "沈舟", "陳雨", "蘇晴", "老鍾", "顧岸", "阿潮", "蘇禾"].iter().enumerate() {
        let e = create_entry(conn, &character, Some(name))?;
        if i % 2 == 0 {
            set_value(conn, &e.id, &full_name, &json!(format!("{name}（群組全名）")).to_string())?;
        }
        if i % 3 == 0 {
            set_value(conn, &e.id, &age, &json!(20 + i).to_string())?;
        }
        if i == 0 {
            set_value(conn, &e.id, &intro, &json!("群組裡的主角。\n專案可以覆寫名稱與欄位。").to_string())?;
        }
        people.push(e.id);
    }
    let mut places = Vec::new();
    for name in ["灰港", "舊燈塔", "海關署"] {
        places.push(create_entry(conn, &location, Some(name))?.id);
    }
    let factions: Vec<String> = ["船工公會", "灰港商會", "海關署（勢力）"].iter().map(|n| create_entry(conn, &faction, Some(n)).map(|e| e.id)).collect::<Result<_, _>>()?;
    create_entry(conn, &item, Some("潮汐石"))?;
    for (a, b, kind) in [(0, 1, "同伴"), (0, 2, "競爭"), (1, 3, "師徒"), (4, 0, "守護")] {
        rep.ok("group relation", create_relation_with(conn, &people[a], &people[b], kind, false).map(|_| ()).map_err(Into::into));
    }
    rep.ok("group relation faction", create_relation_with(conn, &people[0], &factions[0], "隸屬", false).map(|_| ()).map_err(Into::into));

    let all_kinds = all_kinds_type(conn, "群組・全欄位類型", "#2f6b4f", "hexagon", rep)?;
    let sample = create_entry(conn, &all_kinds.type_id, Some("群組範例條目"))?;
    fill_values(conn, &sample.id, &all_kinds, &people, rep);

    let harbor = harbor_ruleset(conn, "灰港曆（群組）")?;
    let lane_history = create_lane(conn, "歷史", "circle", None, "gregorian")?.id;
    let lane_harbor = create_lane(conn, "灰港紀年", "diamond", Some("#6b8e23"), &harbor)?.id;
    for (title, start, end, precision, lane, ruleset) in [
        ("城市大火", Some(d(1919, Some(7), None, None)), None, Some(Precision::Month), &lane_history, "gregorian"),
        ("港口建成", Some(d(1850, None, None, None)), Some(d(1862, None, None, None)), Some(Precision::Year), &lane_history, "gregorian"),
        ("灰港創城", Some(day(1, 1, 1)), None, Some(Precision::Day), &lane_harbor, harbor.as_str()),
        ("潮汐大改道", Some(day(412, 3, 9)), Some(day(412, 6, 2)), Some(Precision::Day), &lane_harbor, harbor.as_str()),
    ] {
        rep.ok(&format!("group event {title}"), create_event(conn, &ev(title, Some(lane), ruleset, start, end, precision)).map(|_| ()).map_err(Into::into));
    }
    rep.ok("group event unscheduled", create_event(conn, &ev("群組・尚未排程的事件", None, "gregorian", None, None, None)).map(|_| ()).map_err(Into::into));
    Ok(GroupCtx { character, full_name_slot: full_name, location, faction, people, places, all_kinds, harbor_ruleset: harbor, lane_history, lane_harbor })
}

// ---------------------------------------------------------------------------------------------
// The main project: every edge case in one place

fn build_everything(conn: &Connection, g: &GroupCtx, rep: &mut Rng2) -> Res<()> {
    let Rng2 { rep, rng } = rep;
    let char_slot_name = g.full_name_slot.clone();

    // Project meta and general.
    rep.ok(
        "meta",
        meta_patch(
            conn,
            &ProjectMetaPatch {
                title: Some("邊界案例・主專案".into()),
                author: Some("作者名字很長很長很長很長很長很長很長很長很長很長很長很長".into()),
                language: Some("zh-Hant".into()),
                publisher: Some("".into()),
                series: Some("系列 ①".into()),
                identifier: Some("edge-set-0001".into()),
                rights: Some("權".repeat(200)),
                subjects: Some((0..30).map(|i| format!("主題{i}")).collect()),
            },
        )
        .map(|_| ())
        .map_err(Into::into),
    );
    rep.ok(
        "general",
        general_patch(conn, &ProjectGeneralPatch { notes: Some("備註\n".repeat(400)), use_scenes: None, name: None })
            .and_then(|_| db::backup::settings_patch(conn, &db::backup::BackupPatch { enabled: Some(true), interval_minutes: Some(5) }))
            .map(|_| ())
            .map_err(Into::into),
    );

    // Own types.
    let own = all_kinds_type(conn, "專案・全欄位類型", "entity-event", "diamond", rep)?;
    let empty_type = create_type(conn, "空類型（沒有欄位）", "#888888", "circle")?;
    let long_type = create_type(conn, "這是一個名稱非常非常非常非常非常非常長的類型用來測試截斷與換行", "#aa3377", "triangle")?;
    let rtl_type = create_type(conn, "🐉 龍族 · العربية · Dragons", "#117788", "rounded-square")?;
    let thirty = create_type(conn, "三十欄位類型", "entity-item", "hexagon")?;
    for i in 1..=30 {
        rep.ok("thirty slots", create_slot(conn, &thirty.id, &format!("欄位 {i:02}"), if i % 5 == 0 { SlotKind::Number } else { SlotKind::Text }, false, i <= 6, None).map(|_| ()).map_err(Into::into));
    }
    rep.refuse("type with empty name", create_type(conn, "   ", "#000000", "circle").map_err(Into::into));
    rep.refuse("type with bad shape", create_type(conn, "壞形狀", "#000000", "star").map_err(Into::into));
    rep.refuse("type with bad color", create_type(conn, "壞顏色", "red", "circle").map_err(Into::into));
    rep.refuse("DATE_RANGE user slot", create_slot(conn, &own.type_id, "日期範圍", SlotKind::DateRange, false, false, None).map_err(Into::into));
    let mut shape_types = Vec::new();
    for (shape, color) in [("circle", "#d9480f"), ("diamond", "#2b8a3e"), ("triangle", "#e8b923"), ("hexagon", "#1c7ed6"), ("rounded-square", "#ae3ec9")] {
        shape_types.push(create_type(conn, &format!("形狀・{shape}"), color, shape)?.id);
    }

    // Project slots and overrides on group types.
    rep.ok("project slot", create_project_slot(conn, &g.character, "專案專用欄位", SlotKind::Text, false, true, None).map(|_| ()).map_err(Into::into));
    rep.ok(
        "project slot select",
        create_project_slot(conn, &g.character, "專案專用選擇", SlotKind::Select, true, false, Some(&json!({ "choices": [{ "id": "p1", "label": "是" }, { "id": "p2", "label": "否" }] }).to_string()))
            .map(|_| ())
            .map_err(Into::into),
    );

    // Entries: names that stress handles, lists and layout.
    let mut named: HashMap<String, String> = HashMap::new();
    let mut add = |rep: &mut Rep, type_id: &str, name: Option<&str>| -> Option<String> {
        let e = rep.ok(&format!("entry {name:?}"), create_entry(conn, type_id, name).map_err(Into::into))?;
        if let Some(n) = name {
            named.insert(e.id.clone(), n.to_string());
        }
        Some(e.id)
    };
    let full_filled = add(rep, &own.type_id, Some("全填滿"));
    let all_empty = add(rep, &own.type_id, Some("全空"));
    let corrupt = add(rep, &own.type_id, Some("壞資料"));
    let wrong_types = add(rep, &own.type_id, Some("型別錯誤"));
    let nameless = add(rep, &own.type_id, None);
    let exactly_200 = "二".repeat(200);
    let over_200 = "超".repeat(201);
    let long_name = add(rep, &g.character, Some(&exactly_200));
    rep.refuse("entry name of 201 chars", create_entry(conn, &g.character, Some(&over_200)).map(|e| e.id).map_err(Into::into));
    let weird: Vec<Option<String>> = [
        "👩‍👩‍👧‍👦 家族",
        "Cafe\u{301}（組合重音）",
        "Café（單一字元）",
        "  前後有空白  ",
        "內部   多個   空白",
        "12345",
        "@at!#$%^&*()",
        "العربية שלום",
        "Ａｂｃ　全形",
        "a/b\\c:d",
        "林默",
        "林默",
        "無名", "無名", "無名", "無名", "無名",
    ]
    .iter()
    .map(|n| add(rep, &g.character, Some(n)))
    .collect();
    for (i, id) in [(0, &all_empty), (1, &corrupt)] {
        let _ = (i, id);
    }
    for i in 0..120 {
        add(rep, &shape_types[i % 5], Some(&format!("路人{i:03}")));
    }
    let hub = add(rep, &g.character, Some("樞紐人物")).ok_or("no hub")?;
    let mut crowd = Vec::new();
    for i in 0..70 {
        if let Some(id) = add(rep, &g.location, Some(&format!("{}（地點）", person(i + 40)))) {
            crowd.push(id);
        }
    }
    let loners: Vec<Option<String>> = (0..3).map(|i| add(rep, &g.faction, Some(&format!("孤立勢力{i}")))).collect();
    let _ = (&loners, &nameless, &long_name, &weird, &empty_type, &long_type, &rtl_type);
    for i in 0..4 {
        add(rep, &empty_type.id, Some(&format!("空類型條目{i}")));
    }
    for i in 0..3 {
        add(rep, &long_type.id, Some(&format!("長類型條目{i}")));
        add(rep, &rtl_type.id, Some(&format!("龍{i} · تنين{i}")));
    }
    for i in 0..6 {
        let id = add(rep, &thirty.id, Some(&format!("三十欄位條目{i}")));
        if let Some(id) = id {
            for (n, slot) in list_slots(conn, &thirty.id)?.iter().enumerate().take(12) {
                let v = if slot.kind == SlotKind::Number { json!(n * 7) } else { json!(format!("值 {n}")) };
                rep.ok("thirty value", set_value(conn, &id, &slot.id, &v.to_string()).map_err(Into::into));
            }
        }
    }

    let people = g.people.clone();
    if let Some(id) = &full_filled {
        fill_values(conn, id, &own, &people, rep);
    }
    if let Some(id) = &corrupt {
        fill_bad_values(conn, id, &own, rep);
    }
    if let Some(id) = &wrong_types {
        for (slot, v) in [("文字", json!(123)), ("整數", json!("abc")), ("選擇", json!(["array"])), ("標籤", json!("not-an-array")), ("日期", json!("1921-10-03"))] {
            if let Some(sid) = own.slots.get(slot) {
                rep.ok("wrong type value", set_value(conn, id, sid, &v.to_string()).map_err(Into::into));
            }
        }
    }
    let _ = (&char_slot_name, &g.all_kinds.type_id, &g.places, &g.location);

    // Overrides on group entries.
    rep.ok("name override", set_name_override(conn, &people[0], "林默（專案覆寫）").map(|_| ()).map_err(Into::into));
    rep.ok("name override long", set_name_override(conn, &people[1], &"覆".repeat(200)).map(|_| ()).map_err(Into::into));
    rep.ok("value override", set_override(conn, &people[2], &g.full_name_slot, &json!("陳雨（專案覆寫全名）").to_string()).map_err(Into::into));

    // Relations.
    let rel = |rep: &mut Rep, a: &str, b: &str, kind: &str, two_way: bool| -> Option<String> {
        rep.ok(&format!("relation {kind}"), create_relation_with(conn, a, b, kind, two_way).map(|r| r.id).map_err(Into::into))
    };
    for (i, target) in crowd.iter().enumerate() {
        rel(rep, &hub, target, KINDS[i % KINDS.len()], i % 9 == 0);
    }
    for id in people.iter().skip(1) {
        rel(rep, &hub, id, "同伴", false);
    }
    if let (Some(a), Some(b), Some(c)) = (&full_filled, &all_empty, &corrupt) {
        rel(rep, a, b, "同伴", false);
        rel(rep, a, b, "競爭", false);
        rel(rep, b, a, "師徒", false);
        rel(rep, a, b, "戀人", true);
        rel(rep, b, c, "仇敵", false);
        rel(rep, c, a, "親屬", false);
        let long_kind = "非常非常非常非常非常非常長的關係種類名稱";
        rel(rep, a, c, long_kind, false);
        rel(rep, a, c, "含空白 與 symbols!?", false);
        rep.refuse("self relation", create_relation_with(conn, a, a, "自己", false).map(|_| ()).map_err(Into::into));
        rep.refuse("duplicate relation", create_relation_with(conn, a, b, "同伴", false).map(|_| ()).map_err(Into::into));
        rep.refuse("empty relation kind", create_relation_with(conn, a, c, " ", false).map(|_| ()).map_err(Into::into));
        if let Some(id) = rel(rep, c, b, "多別名關係", false) {
            for i in 0..8 {
                rep.ok("relation alias", add_editable_relation_alias(conn, &id, "target", &format!("別名{i}")).map(|_| ()).map_err(Into::into));
            }
        }
        if let Some(id) = rel(rep, b, c, "別名已停用", false) {
            rep.ok("relation alias", add_editable_relation_alias(conn, &id, "target", "停用中的別名").map(|_| ()).map_err(Into::into));
            rep.ok("aliases off", set_relation_aliases_enabled(conn, c, &id, false).map(|_| ()).map_err(Into::into));
        }
    }
    let cycle: Vec<String> = (0..4).filter_map(|i| add(rep, &shape_types[0], Some(&format!("環{i}")))).collect();
    for i in 0..cycle.len() {
        rel(rep, &cycle[i], &cycle[(i + 1) % cycle.len()], "下一個", false);
    }
    let chain: Vec<String> = (0..12).filter_map(|i| add(rep, &shape_types[1], Some(&format!("鏈{i}")))).collect();
    for pair in chain.windows(2) {
        rel(rep, &pair[0], &pair[1], "接續", false);
    }
    // A project entry related to group entries, in both directions.
    if let Some(id) = &full_filled {
        rel(rep, id, &people[0], "指向群組條目", false);
        rel(rep, &people[3], id, "來自群組條目", false);
    }

    // Manuscript.
    let mut body_names = named.clone();
    for (i, id) in people.iter().enumerate() {
        body_names.insert(id.clone(), ["林默", "沈舟", "陳雨", "蘇晴", "老鍾", "顧岸", "阿潮", "蘇禾"][i].to_string());
    }
    let mut scenes: Vec<String> = Vec::new();
    let put_scene = |rep: &mut Rep, parent: &str, title: &str, scene: Option<Scene>, now: i64| -> Option<String> {
        let node = rep.ok(&format!("scene {title}"), create_node(conn, Some(parent), NodeKind::Scene, title).map_err(Into::into))?;
        if let Some(s) = scene {
            rep.ok("scene body", set_body(conn, &node.id, Some(&s.body), s.words, s.all, Policy::default(), now).map_err(Into::into));
            if !s.mentions.is_empty() {
                rep.ok("scene mentions", replace_mentions(conn, &node.id, &s.mentions).map_err(Into::into));
            }
        }
        Some(node.id)
    };
    let now = now_ms();
    let vol1 = create_node(conn, None, NodeKind::Volume, "第一卷 · 正常的內容")?;
    let ch_normal = create_node(conn, Some(&vol1.id), NodeKind::Chapter, "第 1 章 雨夜")?;
    let ch_empty = create_node(conn, Some(&vol1.id), NodeKind::Chapter, "第 2 章（沒有場景）")?;
    let ch_many = create_node(conn, Some(&vol1.id), NodeKind::Chapter, "第 3 章 四十個短場景")?;
    let ch_huge = create_node(conn, Some(&vol1.id), NodeKind::Chapter, "第 4 章 一個巨大的場景")?;
    let vol_empty = create_node(conn, None, NodeKind::Volume, "第二卷（空卷）")?;
    let vol_long = create_node(conn, None, NodeKind::Volume, "第三卷 · 一個名稱非常非常非常非常非常非常非常長的卷用來測試章節樹的截斷")?;
    let ch_loose = create_node(conn, None, NodeKind::Chapter, "不屬於任何卷的章節")?;
    let _ = &vol_empty;
    let ch_long = create_node(conn, Some(&vol_long.id), NodeKind::Chapter, "第 5 章 🌊 emoji 與 English title with spaces")?;
    rep.refuse("scene at root", create_node(conn, None, NodeKind::Scene, "根場景").map(|_| ()).map_err(Into::into));
    rep.refuse("scene under volume", create_node(conn, Some(&vol1.id), NodeKind::Scene, "卷下場景").map(|_| ()).map_err(Into::into));
    rep.refuse("chapter under chapter", create_node(conn, Some(&ch_normal.id), NodeKind::Chapter, "章下章").map(|_| ()).map_err(Into::into));
    rep.refuse("empty title", create_node(conn, Some(&ch_normal.id), NodeKind::Scene, "  ").map(|_| ()).map_err(Into::into));

    let (lin, shen, chen, su, zhong) = (people[0].as_str(), people[1].as_str(), people[2].as_str(), people[3].as_str(), people[4].as_str());
    let s1 = compose(&[P::M(lin), P::T("走進巷子。"), P::M(shen), P::T("在盡頭等他，身旁是 "), P::M(chen), P::T("。\n"), P::T(&prose(rng, 400))], &body_names);
    scenes.extend(put_scene(rep, &ch_normal.id, "場景 1.1 有提及", Some(s1), now - 86_400_000 * 40));
    let s2 = compose(&[P::T("這裡提到一個不存在的條目："), P::Raw("\u{E000}e:00000000-0000-0000-0000-000000000000\u{E001}".into()), P::T("，以及一個沒有收尾的記號："), P::Raw("\u{E000}e:abc".into()), P::T("。後面還有字。")], &body_names);
    scenes.extend(put_scene(rep, &ch_normal.id, "場景 1.2 壞的提及記號", Some(s2), now - 86_400_000 * 30));
    scenes.extend(put_scene(rep, &ch_normal.id, "場景 1.3 從未開啟（沒有內容）", None, now));
    scenes.extend(put_scene(rep, &ch_normal.id, "場景 1.4 空字串", Some(plain("")), now - 86_400_000 * 20));
    scenes.extend(put_scene(rep, &ch_normal.id, "場景 1.5 只有空白", Some(plain("   \n\n\t  \n")), now - 86_400_000 * 19));
    scenes.extend(put_scene(rep, &ch_normal.id, "場景 1.6 混合文字", Some(plain("中文 English 日本語のテキスト 한국어 العربية 12345 🌊🌊 \u{200B}零寬 e\u{301}")), now - 86_400_000 * 18));
    let s_all = compose(&[P::M(lin), P::M(shen), P::M(chen), P::M(su), P::M(zhong), P::T(" 五個人擠在一起，連續提及。"), P::M(lin), P::M(lin)], &body_names);
    scenes.extend(put_scene(rep, &ch_normal.id, "場景 1.7 連續提及", Some(s_all), now - 86_400_000 * 17));

    // Body formats the editor must refuse to overwrite.
    for (title, body) in [
        ("場景 1.8 舊格式 {text}", json!({ "text": "舊格式的內容，只有 text 欄位。" }).to_string()),
        ("場景 1.9 未知版本 v2", json!({ "v": 2, "text": "未來版本的內容。" }).to_string()),
        ("場景 1.10 不是物件的 JSON", json!([1, 2, 3]).to_string()),
        ("場景 1.11 text 不是字串", json!({ "v": 1, "text": 42 }).to_string()),
    ] {
        if let Some(id) = rep.ok(&format!("scene {title}"), create_node(conn, Some(&ch_normal.id), NodeKind::Scene, title).map_err(Into::into)) {
            rep.ok("odd body", set_body(conn, &id.id, Some(&body), 3, 3, Policy::default(), now - 86_400_000 * 10).map_err(Into::into));
            scenes.push(id.id);
        }
    }
    rep.refuse("body that is not JSON", set_body(conn, &scenes[0], Some("this is not json"), 1, 1, Policy::default(), now).map_err(Into::into));
    rep.refuse("counts reversed", set_body(conn, &scenes[0], Some("{}"), 5, 1, Policy::default(), now).map_err(Into::into));

    for i in 1..=40 {
        let text = format!("第 {i} 個短場景。{}", SENTENCES[i % SENTENCES.len()]);
        scenes.extend(put_scene(rep, &ch_many.id, &format!("場景 3.{i}"), Some(plain(&text)), now - 3_600_000 * (50 - i as i64)));
    }
    let huge = prose(rng, 60_000);
    scenes.extend(put_scene(rep, &ch_huge.id, "場景 4.1 六萬字的場景", Some(plain(&huge)), now - 3_600_000));
    scenes.extend(put_scene(rep, &ch_long.id, "場景 5.1 一個名稱很長很長很長很長很長很長很長很長的場景標題", Some(plain("短內容。")), now));
    scenes.extend(put_scene(rep, &ch_loose.id, "場景 6.1 無卷章節下的場景", Some(plain(&prose(rng, 200))), now));
    let _ = &ch_empty;

    // A scene with many versions: autosaves apart, merged edits, manual snapshots, past retention.
    if let Some(id) = rep.ok("history scene", create_node(conn, Some(&ch_normal.id), NodeKind::Scene, "場景 1.12 有 250 個版本").map(|n| n.id).map_err(Into::into)) {
        let base = now - 86_400_000 * 60;
        let mut text = String::new();
        for i in 0..250i64 {
            text.push_str(SENTENCES[(i as usize) % SENTENCES.len()]);
            let s = plain(&text);
            // Every tenth edit lands inside the merge window of the one before it.
            let at = if i % 10 == 9 { base + (i - 1) * 45 * 60_000 + 5 * 60_000 } else { base + i * 45 * 60_000 };
            rep.ok("history body", set_body(conn, &id, Some(&s.body), s.words, s.all, Policy::default(), at).map_err(Into::into));
            if i % 80 == 79 {
                rep.ok("manual snapshot", create_manual(conn, &id, Policy::default(), at + 1000).map(|_| ()).map_err(Into::into));
            }
        }
        scenes.push(id);
    }

    // Timeline.
    let harbor = g.harbor_ruleset.as_str();
    let project_ruleset = harbor_ruleset(conn, "專案曆法・十二月三十日").ok();
    let lane = |name: &str, shape: &str, color: Option<&str>, ruleset: &str| create_lane(conn, name, shape, color, ruleset).map(|l| l.id);
    let main = lane("主線", "circle", None, "gregorian")?;
    let sparse = lane("稀疏（時間跨度極大）", "triangle", Some("#e8b923"), "gregorian")?;
    let dense = lane("密集（同一天很多事件）", "hexagon", Some("entity-faction"), "gregorian")?;
    let _empty = lane("空軌道", "rounded-square", Some("#888888"), "gregorian")?;
    let alt = match &project_ruleset {
        Some(id) => Some(lane("專案曆法軌道", "diamond", Some("#117788"), id)?),
        None => None,
    };
    let _long_lane = lane("一個名稱非常非常非常非常非常非常長的軌道用來測試軌道標籤的截斷", "circle", None, "gregorian")?;
    let ev_mk = |rep: &mut Rep, _key: &'static str, input: EventInput| -> Option<String> {
        rep.ok(&format!("event {}", input.title), create_event(conn, &input).map(|e| e.id).map_err(Into::into))
    };
    let g_main = Some(main.as_str());
    let participants: Vec<String> = people.iter().cloned().chain(crowd.iter().take(17).cloned()).collect();
    let mut with_everything = ev("事件・參與者很多、有地點與場景", g_main, "gregorian", Some(day(1921, 10, 3)), Some(day(1921, 10, 5)), Some(Precision::Day));
    with_everything.scene_id = scenes.first().cloned();
    if let Some(id) = ev_mk(rep, "everything", with_everything) {
        let event_type = db::effective_types::find_system_type(conn, "event")?.ok_or("no event type")?.entry_type.id;
        let fields = db::effective_types::list_effective_slots(conn, &event_type)?;
        let field = |name: &str| fields.iter().find(|s| s.name == name).map(|s| s.id.clone()).ok_or(format!("no event field {name}"));
        for (name, value) in [("參與者", json!(participants)), ("地點", json!(g.places[0])), ("簡介", json!(prose(rng, 3000)))] {
            rep.ok(&format!("event field {name}"), set_value(conn, &id, &field(name)?, &value.to_string()).map_err(Into::into));
        }
    }
    for i in 0..12 {
        let m = 1 + (i % 12);
        let span = i % 3 == 0;
        ev_mk(rep, "normal", ev(&format!("一般事件 {i}"), g_main, "gregorian", Some(day(1921, m, 1 + i)), span.then(|| day(1921, m, 10 + i)), Some(Precision::Day)));
    }
    for i in 0..30 {
        ev_mk(rep, "stack", ev(&format!("撞期 {i}"), g_main, "gregorian", Some(day(1921, 10, 3)), None, Some(Precision::Day)));
    }
    ev_mk(rep, "millennium", ev("千年戰爭", g_main, "gregorian", Some(d(1000, None, None, None)), Some(d(2000, None, None, None)), Some(Precision::Year)));
    ev_mk(rep, "year0", ev("零年", g_main, "gregorian", Some(d(0, None, None, None)), None, Some(Precision::Year)));
    ev_mk(rep, "bc", ev("公元前 500 年", g_main, "gregorian", Some(d(-500, None, None, None)), None, Some(Precision::Year)));
    ev_mk(rep, "zero_len", ev("零長度區間", g_main, "gregorian", Some(day(1921, 6, 6)), Some(day(1921, 6, 6)), Some(Precision::Day)));
    for h in [0, 6, 12, 23] {
        ev_mk(rep, "hour", ev(&format!("{h} 點整"), g_main, "gregorian", Some(hour(1921, 10, 4, h)), None, Some(Precision::Hour)));
    }
    ev_mk(rep, "month", ev("只到月份", g_main, "gregorian", Some(d(1921, Some(3), None, None)), None, Some(Precision::Month)));
    ev_mk(rep, "long", ev(&"長".repeat(200), g_main, "gregorian", Some(day(1921, 2, 2)), None, Some(Precision::Day)));
    rep.refuse("event title of 201 chars", create_event(conn, &ev(&"超".repeat(201), g_main, "gregorian", Some(day(1921, 2, 3)), None, Some(Precision::Day))).map(|_| ()).map_err(Into::into));
    rep.refuse("event end before start", create_event(conn, &ev("結束早於開始", g_main, "gregorian", Some(day(1921, 5, 5)), Some(day(1921, 5, 1)), Some(Precision::Day))).map(|_| ()).map_err(Into::into));
    rep.refuse("event month 13", create_event(conn, &ev("十三月", g_main, "gregorian", Some(day(1921, 13, 1)), None, Some(Precision::Day))).map(|_| ()).map_err(Into::into));
    rep.refuse("event Feb 30", create_event(conn, &ev("二月三十", g_main, "gregorian", Some(day(1921, 2, 30)), None, Some(Precision::Day))).map(|_| ()).map_err(Into::into));
    rep.refuse("event in missing lane", create_event(conn, &ev("沒有這條軌道", Some("no-such-lane"), "gregorian", Some(day(1921, 1, 1)), None, Some(Precision::Day))).map(|_| ()).map_err(Into::into));

    for (i, year) in [-5000, 1, 1500, 1921, 40_000, 1_000_000].into_iter().enumerate() {
        ev_mk(rep, "sparse", ev(&format!("稀疏 {i}（{year} 年）"), Some(&sparse), "gregorian", Some(d(year, None, None, None)), None, Some(Precision::Year)));
    }
    for i in 0..80 {
        let start = hour(1921, 10, 3 + (i % 3) as i64, (i % 20) as i64);
        let end = (i % 2 == 0).then(|| hour(1921, 10, 3 + (i % 3) as i64, (i % 20) as i64 + 3));
        ev_mk(rep, "dense", ev(&format!("密集 {i}"), Some(&dense), "gregorian", Some(start), end, Some(Precision::Hour)));
    }
    if let (Some(lane_id), Some(rs)) = (&alt, &project_ruleset) {
        for (i, (m, dd)) in [(1, 1), (3, 28), (10, 29), (5, 14)].into_iter().enumerate() {
            ev_mk(rep, "alt", ev(&format!("專案曆法事件 {i}"), Some(lane_id), rs, Some(day(100, m, dd)), None, Some(Precision::Day)));
        }
    }
    // A project lane that uses the group's custom calendar.
    if let Ok(l) = lane("使用群組曆法的軌道", "diamond", None, harbor) {
        ev_mk(rep, "group_ruleset", ev("群組曆法事件", Some(&l), harbor, Some(day(412, 4, 4)), None, Some(Precision::Day)));
    }
    for i in 0..6 {
        ev_mk(rep, "unscheduled", ev(&format!("未排程 {i}"), (i % 2 == 0).then_some(main.as_str()), "gregorian", None, None, None));
    }
    ev_mk(rep, "nolane", ev("沒有軌道的事件", None, "gregorian", Some(day(1921, 7, 7)), None, Some(Precision::Day)));
    // Linked events: moving the first moves the rest.
    let mut chain_events = Vec::new();
    for i in 0..5 {
        let key: &'static str = ["link0", "link1", "link2", "link3", "link4"][i];
        if let Some(id) = ev_mk(rep, key, ev(&format!("連動 {i}"), g_main, "gregorian", Some(day(1921, 8, 1 + i as i64 * 3)), Some(day(1921, 8, 2 + i as i64 * 3)), Some(Precision::Day))) {
            chain_events.push(id);
        }
    }
    for pair in chain_events.windows(2) {
        rep.ok("event link", create_link(conn, &pair[0], Side::End, &pair[1], Side::Start).map(|_| ()).map_err(Into::into));
    }
    if let Some(first) = chain_events.first() {
        rep.refuse("event link to itself", create_link(conn, first, Side::Start, first, Side::End).map(|_| ()).map_err(Into::into));
    }

    // Graph positions: some placed, some pinned, the rest left for the layout.
    let entries = db::entries::list_entries(conn, None)?;
    let positions: Vec<GraphPosition> = entries
        .iter()
        .enumerate()
        .filter(|(i, _)| i % 3 != 0)
        .map(|(i, e)| GraphPosition { entry_id: e.id.clone(), x: (i % 20) as f64 * 160.0 - 1600.0, y: (i / 20) as f64 * 160.0 - 800.0, pinned: i % 11 == 0 })
        .collect();
    rep.ok("positions", positions_set(conn, &positions).map_err(Into::into));
    rep.refuse("position out of range", positions_set(conn, &[GraphPosition { entry_id: entries[0].id.clone(), x: 1e30, y: 0.0, pinned: false }]).map_err(Into::into));
    Ok(())
}

struct Rng2<'a> {
    rep: &'a mut Rep,
    rng: &'a mut Rng,
}

// ---------------------------------------------------------------------------------------------
// Other folders

fn build_small_standalone(conn: &Connection, rep: &mut Rep) -> Res<()> {
    db::seed_builtin_types(conn)?;
    let character = type_id(conn, "角色")?;
    let place = type_id(conn, "地點")?;
    let a = create_entry(conn, &character, Some("獨立角色甲"))?;
    let b = create_entry(conn, &character, Some("獨立角色乙"))?;
    let p = create_entry(conn, &place, Some("獨立地點"))?;
    rep.ok("standalone relation", create_relation_with(conn, &a.id, &b.id, "同伴", true).map(|_| ()).map_err(Into::into));
    rep.ok("standalone relation", create_relation_with(conn, &a.id, &p.id, "駐地", false).map(|_| ()).map_err(Into::into));
    let vol = create_node(conn, None, NodeKind::Volume, "第一卷")?;
    let ch = create_node(conn, Some(&vol.id), NodeKind::Chapter, "第 1 章")?;
    let sc = create_node(conn, Some(&ch.id), NodeKind::Scene, "場景 1.1")?;
    let s = plain("沒有群組的專案。只有自己的類型、條目與稿件。");
    set_body(conn, &sc.id, Some(&s.body), s.words, s.all, Policy::default(), now_ms())?;
    let lane = create_lane(conn, "主線", "circle", None, "gregorian")?;
    create_event(conn, &ev("獨立專案的事件", Some(&lane.id), "gregorian", Some(day(2000, 1, 1)), None, Some(Precision::Day)))?;
    Ok(())
}

/// Entries and relations only, at a given size, for graph layout and drawing speed.
fn build_big(conn: &Connection, n: usize, rep: &mut Rep) -> Res<()> {
    db::seed_builtin_types(conn)?;
    let types: Vec<String> = ["角色", "地點", "物品", "勢力"].iter().map(|t| type_id(conn, t)).collect::<Result<_, _>>()?;
    let mut rng = Rng(7 + n as u64);
    let mut ids = Vec::with_capacity(n);
    for i in 0..n {
        ids.push(create_entry(conn, &types[i % 4], Some(&format!("{}{}", person(i), i)))?.id);
    }
    let mut links = 0usize;
    for i in 1..n {
        if i % 33 == 0 {
            continue; // isolated nodes
        }
        let hub_pool = (i / 25).max(1);
        let j = if rng.below(4) == 0 { rng.below(hub_pool) * 25 % i } else { rng.below(i) };
        if create_relation_with(conn, &ids[i], &ids[j], KINDS[rng.below(KINDS.len())], rng.below(15) == 0).is_ok() {
            links += 1;
        }
    }
    for h in (0..n).step_by(25) {
        for _ in 0..40.min(n / 10) {
            let t = rng.below(n);
            if t != h && create_relation_with(conn, &ids[h], &ids[t], KINDS[rng.below(KINDS.len())], false).is_ok() {
                links += 1;
            }
        }
    }
    for _ in 0..n / 2 {
        let (a, b) = (rng.below(n), rng.below(n));
        if a != b && create_relation_with(conn, &ids[a], &ids[b], KINDS[rng.below(KINDS.len())], false).is_ok() {
            links += 1;
        }
    }
    println!("    {n} entries, {links} relations");
    rep.made += n + links;
    Ok(())
}

// ---------------------------------------------------------------------------------------------

fn build(out: &Path, force: bool, big: &[usize]) -> Res<()> {
    if out.exists() && fs::read_dir(out)?.next().is_some() {
        if !force {
            return Err(format!("{} is not empty. Pass --force to replace it (this deletes any edits you made there)", out.display()).into());
        }
        fs::remove_dir_all(out)?;
    }
    fs::create_dir_all(out)?;
    let out = out.canonicalize()?;
    let mut rep = Rep::default();
    let mut rng = Rng(42);

    println!("group-a");
    let (gconn, gid, gfile) = new_group(&out.join("group-a"), "邊界案例・群組")?;
    let ctx = build_group(&gconn, &mut rep)?;

    println!("p1-everything");
    let p1 = new_project(&out.join("p1-everything"), "邊界案例・主專案", Some((&gid, &gfile)), true)?;
    build_everything(&p1, &ctx, &mut Rng2 { rep: &mut rep, rng: &mut rng })?;
    finish(&p1);

    println!("p2-empty-in-group");
    let p2 = new_project(&out.join("p2-empty-in-group"), "邊界案例・群組內的空專案", Some((&gid, &gfile)), true)?;
    finish(&p2);

    println!("group-b-empty + p3/p4/p5");
    let (gb, gbid, gbfile) = new_group(&out.join("group-b-empty"), "邊界案例・空群組")?;
    finish(&gb);
    let p3 = new_project(&out.join("p3-standalone"), "邊界案例・沒有群組", None, false)?;
    build_small_standalone(&p3, &mut rep)?;
    finish(&p3);
    // Its group is somewhere else now: the saved path is wrong, the group file exists.
    let p4 = new_project(&out.join("p4-group-path-wrong"), "邊界案例・群組路徑錯誤", Some((&gbid, &gbfile)), true)?;
    meta_set(&p4, "group_path", &path_str(&out.join("nowhere").join("novelink.db")))?;
    finish(&p4);
    // The file at the saved path is a different group.
    let p5 = new_project(&out.join("p5-group-id-mismatch"), "邊界案例・群組 ID 不符", Some((&gid, &gfile)), false)?;
    meta_set(&p5, "group_id", "00000000-0000-0000-0000-00000000dead")?;
    finish(&p5);

    for &n in big {
        println!("big-{n}");
        let conn = new_project(&out.join(format!("big-{n:04}")), &format!("邊界案例・{n} 個節點"), None, false)?;
        build_big(&conn, n, &mut rep)?;
        finish(&conn);
    }
    finish(&gconn);

    let mut checks = Vec::new();
    for name in ["p1-everything", "p2-empty-in-group", "p3-standalone", "p4-group-path-wrong", "p5-group-id-mismatch", "big-0500", "big-1500", "big-5000"] {
        let file = out.join(name).join("novelink.db");
        if !file.exists() {
            continue;
        }
        let line = match open_project(&file) {
            Ok((conn, status)) => {
                let entries = db::entries::count_entries(&conn).unwrap_or(-1);
                let words = db::manuscript::book_word_count(&conn).map(|w| w.words).unwrap_or(-1);
                let events = db::event_entries::list_events(&conn, None).map(|e| e.len() as i64).unwrap_or(-1);
                let loose = db::event_entries::list_unscheduled(&conn).map(|e| e.len() as i64).unwrap_or(-1);
                let relations: i64 = conn.query_row("SELECT count(*) FROM relations", [], |r| r.get(0)).unwrap_or(-1);
                format!("- `{name}`：群組狀態 {status:?}、本檔條目 {entries}、關係 {relations}、有日期的事件（含群組）{events}、未排程 {loose}、全書字數 {words}")
            }
            Err(e) => format!("- `{name}`：**打不開** {e}"),
        };
        println!("{line}");
        checks.push(line);
    }
    let mut report = String::from(README);
    report.push_str("\n## 開啟驗證（產生後立刻用 app 的 db 層重新打開）\n\n");
    for line in &checks {
        report.push_str(line);
        report.push('\n');
    }
    report.push_str(&format!("\n## 產生報告\n\n- 成功寫入：{} 筆\n", rep.made));
    for (title, list) in [("預期被拒絕，而且確實被拒絕（資料層的保護）", &rep.refused), ("預期被拒絕，但被接受了（可能是缺少驗證）", &rep.accepted), ("預期成功，但被拒絕了（這些案例沒寫進去）", &rep.unexpected)] {
        report.push_str(&format!("\n### {title}（{} 項）\n\n", list.len()));
        for line in list {
            report.push_str(&format!("- {line}\n"));
        }
    }
    fs::write(out.join("README.md"), &report)?;
    println!("done: {} written, {} refused as expected, {} accepted but should be refused, {} unexpected failures", rep.made, rep.refused.len(), rep.accepted.len(), rep.unexpected.len());
    Ok(())
}
