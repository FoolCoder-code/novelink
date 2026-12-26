//! Writes the e2e fixture: a group folder, a project attached to it, and the app registry.
//! Usage: `cargo run --example e2e_fixture -- <work_dir> <app_config_dir>`
//! The db layer is compiled from `src/db` so the fixture goes through the app's own code.
#![allow(dead_code)]

#[path = "../src/db/mod.rs"]
mod db;

use std::error::Error;
use std::fs;
use std::path::Path;

use rusqlite::{Connection, params};

use db::effective_entries::{set_name_override, set_override};
use db::entries::{create_entry, set_value};
use db::event_entries::{EventInput, create_event};
use db::events::{EventDate, Precision, create_lane};
use db::manuscript::{MentionInput, NodeKind, create_node, replace_mentions, set_body};
use db::{create_group, create_project, meta_get, open_group, open_project};
use db::registry::{open_registry, set_stats, upsert_group, upsert_project};
use db::snapshots::Policy;
use db::relations::{add_relation_alias, create_relation};
use db::types::{list_slots, list_types};

type Res<T> = Result<T, Box<dyn Error>>;

const GROUP_NAME: &str = "E2E 群組";
const PROJECT_NAME: &str = "E2E 專案";
const SCENE_TEXTS: [(&str, &str); 3] = [
    ("場景一 車站", "林默在車站等了一整夜。雨停時，他終於看見了那封信。"),
    ("場景二 旅館", "旅館的櫃檯後，老闆娘認出了林默。"),
    ("場景三 河岸", "天亮後，他們在河岸邊重逢。"),
];

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 3 {
        eprintln!("usage: e2e_fixture <work_dir> <app_config_dir>");
        std::process::exit(2);
    }
    if let Err(e) = build(Path::new(&args[1]), Path::new(&args[2])) {
        eprintln!("e2e fixture failed: {e}");
        std::process::exit(1);
    }
}

fn path_str(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

fn type_id(conn: &Connection, name: &str) -> Res<String> {
    let found = list_types(conn)?.into_iter().find(|t| t.name == name);
    Ok(found.ok_or(format!("missing type {name}"))?.id)
}

fn slot_id(conn: &Connection, type_id: &str, name: &str) -> Res<String> {
    let found = list_slots(conn, type_id)?.into_iter().find(|s| s.name == name);
    Ok(found.ok_or(format!("missing slot {name}"))?.id)
}

fn build(work: &Path, config_dir: &Path) -> Res<()> {
    let group_dir = work.join("group");
    let project_dir = work.join("project");
    for dir in [&group_dir, &project_dir] {
        let _ = fs::remove_dir_all(dir);
        fs::create_dir_all(dir.join("assets"))?;
    }
    fs::create_dir_all(config_dir)?;
    let _ = fs::remove_file(config_dir.join("app.db"));
    let registry = open_registry(&config_dir.join("app.db"))?;

    let group_file = group_dir.join("novelink.db");
    let gconn = create_group(&group_file, GROUP_NAME)?;
    db::seed_builtin_types(&gconn)?;
    let gid = meta_get(&gconn, "id")?.ok_or("group has no id")?;
    upsert_group(&registry, &gid, &path_str(&group_dir), GROUP_NAME)?;

    let character = type_id(&gconn, "角色")?;
    let location = type_id(&gconn, "地點")?;
    let full_name = slot_id(&gconn, &character, "全名")?;
    let lin = create_entry(&gconn, &character, Some("林默"))?;
    set_value(&gconn, &lin.id, &full_name, "\"林默（全名）\"")?;
    create_entry(&gconn, &character, Some("陳雨"))?;
    create_entry(&gconn, &location, Some("舊車站"))?;

    let history = create_lane(&gconn, "歷史", "circle", None, "gregorian")?;
    // The event type keeps only its time as a system field: participants are a relation field an author adds.
    let event_type = type_id(&gconn, "事件")?;
    let summary = slot_id(&gconn, &event_type, "簡介")?;
    let people = db::types::create_slot(&gconn, &event_type, "參與者", db::SlotKind::Relation, false, false, Some(r#"{"targetTypeId":null,"multiple":true}"#))?.id;
    let fire = create_event(
        &gconn,
        &EventInput {
            ruleset_id: Some("gregorian".into()),
            title: "城市大火".into(),
            lane_id: Some(history.id.clone()),
            start: Some(EventDate { year: 1919, month: Some(7), day: None, hour: None }),
            end: None,
            precision: Some(Precision::Month),
            scene_id: None,
            image: None,
        },
    )?;
    set_value(&gconn, &fire.id, &summary, "\"群組共用的背景事件\"")?;
    drop(gconn);

    let project_file = project_dir.join("novelink.db");
    let group_path = path_str(&group_file);
    drop(create_project(&project_file, PROJECT_NAME, Some((&gid, &group_path)))?);
    let (pconn, _) = open_project(&project_file)?;
    let pid = meta_get(&pconn, "id")?.ok_or("project has no id")?;
    open_group(&group_file)?.execute(
        "INSERT INTO members (project_id, path) VALUES (?1, ?2)",
        params![pid, path_str(&project_dir)],
    )?;

    set_name_override(&pconn, &lin.id, "林默（專案覆寫）")?;
    set_override(&pconn, &lin.id, &full_name, "\"林默（專案覆寫）\"")?;

    let sofia = create_entry(&pconn, &character, Some("蘇晴"))?;
    let companion = create_relation(&pconn, &sofia.id, &lin.id, "同行")?;
    add_relation_alias(&pconn, &companion.id, "旅伴")?;

    let volume = create_node(&pconn, None, NodeKind::Volume, "第一卷 迷霧")?;
    let chapter1 = create_node(&pconn, Some(&volume.id), NodeKind::Chapter, "第一章 雨夜")?;
    let chapter2 = create_node(&pconn, Some(&volume.id), NodeKind::Chapter, "第二章 晨光")?;
    let parents = [&chapter1.id, &chapter1.id, &chapter2.id];
    let mut scene_ids = Vec::new();
    for (i, (title, text)) in SCENE_TEXTS.iter().enumerate() {
        let scene = create_node(&pconn, Some(parents[i]), NodeKind::Scene, title)?;
        let words = text.chars().filter(|c| !c.is_whitespace()).count() as i64;
        let body = serde_json::json!({ "v": 1, "text": text }).to_string();
        set_body(&pconn, &scene.id, Some(&body), words, words, Policy::default(), db::now_ms())?;
        scene_ids.push(scene.id);
    }
    let mut mentions = Vec::new();
    for (i, (_, text)) in SCENE_TEXTS.iter().enumerate().take(2) {
        if let Some(byte) = text.find("林默") {
            let position = text[..byte].chars().count() as i64;
            mentions.push((i, MentionInput { entry_id: lin.id.clone(), alias_id: None, position }));
        }
    }
    for (i, mention) in mentions {
        replace_mentions(&pconn, &scene_ids[i], &[mention])?;
    }

    let timeline = create_lane(&pconn, "主線", "circle", None, "gregorian")?;
    for (title, day, scene) in [("雨夜抵達車站", 3, &scene_ids[0]), ("旅館重逢", 4, &scene_ids[1])] {
        let made = create_event(
            &pconn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                title: title.into(),
                lane_id: Some(timeline.id.clone()),
                start: Some(EventDate { year: 1921, month: Some(10), day: Some(day), hour: None }),
                end: None,
                precision: Some(Precision::Day),
                scene_id: Some(scene.clone()),
                image: None,
            },
        )?;
        set_value(&pconn, &made.id, &people, &format!("[\"{}\"]", lin.id))?;
    }

    let words = db::manuscript::book_word_count(&pconn)?.words;
    let entries = db::entries::count_entries(&pconn)?;
    upsert_project(&registry, &pid, &path_str(&project_dir), PROJECT_NAME, Some(&gid))?;
    set_stats(&registry, &pid, words, entries)?;
    Ok(())
}
