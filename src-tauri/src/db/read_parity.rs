//! Every reader must give the same answer to the same question: which entries, names, sources and
//! relations a window sees. One project with a group holds each case that a reader could get wrong.

use std::collections::BTreeMap;

use rusqlite::{Connection, params};
use tempfile::TempDir;

use super::effective_entries::{EntrySource, list_effective_entries, list_effective_relations, set_name_override, set_override};
use super::entries::create_entry;
use super::event_entries::{EventInput, create_event};
use super::graph::graph_data;
use super::manuscript::{MentionInput, NodeKind, create_node, replace_mentions, scene_appearances};
use super::relations::{create_relation, list_relation_kinds};
use super::summary::{entries_summary, entry_names, overview_attention, relation_count, type_counts};
use super::types::{list_slots, list_types, seed_builtin_types};
use super::{GroupStatus, create_group, create_project, meta_get, open_project};

type Seen = BTreeMap<String, (String, String, EntrySource)>;

struct Case {
    _dir: TempDir,
    conn: Connection,
    event: String,
    hero: String,
    twin: String,
    scene: String,
}

fn event_input(title: &str, people: Vec<String>) -> EventInput {
    EventInput {
        title: title.into(),
        lane_id: None,
        ruleset_id: Some("gregorian".into()),
        start: None,
        end: None,
        precision: None,
        location_entry_id: None,
        scene_id: None,
        description: None,
        image: None,
        participants: people,
    }
}

fn case() -> Case {
    let dir = TempDir::new().unwrap();
    let gpath = dir.path().join("g.db");
    let group = create_group(&gpath, "G").unwrap();
    seed_builtin_types(&group).unwrap();
    let gid = meta_get(&group, "id").unwrap().unwrap();
    let type_id = |name: &str| list_types(&group).unwrap().into_iter().find(|t| t.name == name).unwrap().id;
    let (character, place) = (type_id("角色"), type_id("地點"));
    let add = |t: &str, name: &str| create_entry(&group, t, Some(name)).unwrap().id;
    let (plain, renamed, valued, twin) = (add(&character, "Plain"), add(&character, "Old name"), add(&place, "Valued"), add(&character, "Twin of the group"));
    create_relation(&group, &plain, &renamed, "師徒").unwrap();
    let gone = create_relation(&group, &plain, &valued, "舊識").unwrap().id;
    let full_name = list_slots(&group, &place).unwrap()[0].id.clone();
    drop(group);

    let ppath = dir.path().join("p.db");
    drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
    let (conn, status) = open_project(&ppath).unwrap();
    assert_eq!(status, GroupStatus::Attached);
    set_name_override(&conn, &renamed, "New name").unwrap();
    set_override(&conn, &valued, &full_name, "\"x\"").unwrap();
    // The project does without one of the group's relations.
    conn.execute("INSERT INTO main.relation_overrides (group_relation_id, deleted) VALUES (?1, 1)", [&gone]).unwrap();
    // Own entries of a type that only the group has.
    let hero = create_entry(&conn, &character, Some("Hero")).unwrap().id;
    create_entry(&conn, &character, Some("Loner")).unwrap();
    create_relation(&conn, &hero, &plain, "同伴").unwrap();
    let event = create_event(&conn, &event_input("Battle", vec![])).unwrap().id;
    // A move between the files that was cut short leaves the entry in both.
    conn.execute(
        "INSERT INTO main.entries (id, type_id, created_at, updated_at, handle, handle_key, name) VALUES (?1, ?2, 1, 1, 'twin', 'twin', 'Twin of the project')",
        params![twin, character],
    )
    .unwrap();
    let chapter = create_node(&conn, None, NodeKind::Chapter, "C").unwrap().id;
    let scene = create_node(&conn, Some(&chapter), NodeKind::Scene, "S").unwrap().id;
    let mention = |id: &String, position| MentionInput { entry_id: id.clone(), alias_id: None, position };
    replace_mentions(&conn, &scene, &[mention(&renamed, 0), mention(&hero, 9), mention(&twin, 20)]).unwrap();
    Case { _dir: dir, conn, event, hero, twin, scene }
}

/// Fails when a reader lists an entry twice.
fn once(rows: impl IntoIterator<Item = (String, String, String, EntrySource)>, reader: &str) -> Seen {
    let mut out = Seen::new();
    for (id, name, type_id, source) in rows {
        let twice = out.insert(id, (name.clone(), type_id, source)).is_some();
        assert!(!twice, "{reader} lists {name} twice");
    }
    out
}

#[test]
fn every_reader_sees_the_same_entries() {
    let c = case();
    let list = once(list_effective_entries(&c.conn, None).unwrap().into_iter().map(|e| (e.id, e.name, e.type_id, e.source)), "entries_list");
    let names: Vec<&str> = list.values().map(|(name, _, _)| name.as_str()).collect();
    for name in ["Plain", "New name", "Valued", "Twin of the project", "Hero", "Loner", "Battle"] {
        assert!(names.contains(&name), "{name} is missing from {names:?}");
    }
    assert_eq!(list.len(), 7);
    let summary = once(entries_summary(&c.conn, None).unwrap().into_iter().map(|e| (e.id, e.name, e.type_id, e.source)), "entries_summary");
    assert_eq!(summary, list);
    let ids: Vec<String> = list.keys().cloned().collect();
    let named = once(entry_names(&c.conn, &ids).unwrap().into_iter().map(|e| (e.id, e.name, e.type_id, e.source)), "entry_names");
    assert_eq!(named, list);
    let mut without_events = list.clone();
    without_events.remove(&c.event);
    let graph = once(graph_data(&c.conn).unwrap().nodes.into_iter().map(|e| (e.id, e.name, e.type_id, e.source)), "graph_data");
    assert_eq!(graph, without_events);
    let counted: i64 = type_counts(&c.conn).unwrap().iter().map(|t| t.count).sum();
    assert_eq!(counted, 7, "type_counts");
    let appearances = scene_appearances(&c.conn, &c.scene).unwrap();
    assert_eq!(appearances.len(), 3, "scene_appearances");
    for a in appearances {
        assert_eq!((a.name.unwrap(), a.count), (list[&a.entry_id].0.clone(), 1));
    }
}

#[test]
fn every_reader_sees_the_same_relations() {
    let c = case();
    let edges = graph_data(&c.conn).unwrap().edges;
    let mut kinds: Vec<&str> = edges.iter().map(|e| e.kind.as_str()).collect();
    kinds.sort_unstable();
    assert_eq!(kinds, ["同伴", "師徒"]);
    let mut listed = list_relation_kinds(&c.conn).unwrap();
    listed.sort();
    assert_eq!(listed, kinds);
    let mut touching: Vec<String> = list_effective_entries(&c.conn, None).unwrap().iter().flat_map(|e| list_effective_relations(&c.conn, &e.id).unwrap()).map(|r| r.id).collect();
    touching.sort();
    touching.dedup();
    let mut ids: Vec<String> = edges.iter().map(|e| e.id.clone()).collect();
    ids.sort();
    assert_eq!(touching, ids);
    assert_eq!(relation_count(&c.conn).unwrap(), 2);
}

#[test]
fn the_overview_knows_the_types_of_the_group() {
    let c = case();
    let attention = overview_attention(&c.conn).unwrap();
    let names = |list: &[super::summary::EntryName]| list.iter().map(|e| e.name.clone()).collect::<Vec<_>>();
    // The event is no isolated entry, although its type is the group's.
    assert_eq!(names(&attention.isolated_entries), ["Twin of the project", "Loner"]);
    // The characters are found, although their type is the group's.
    assert_eq!(names(&attention.characters_outside_events), ["Twin of the project", "Hero", "Loner"]);
    let _ = (&c.hero, &c.twin);
}
