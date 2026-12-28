use super::*;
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
use crate::db::types::{list_types, seed_builtin_types};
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
    join_group(&fx.conn, &fx.gpath, &fx.gid)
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
    assert!(matches!(join_group(&fx.conn, &fx.gpath, "another"), Err(DbError::Invalid(_))));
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
    assert!(matches!(join_group(&conn, &fx.gpath, &fx.gid), Err(DbError::Refused(HOLDS_GROUP_DATA))));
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
