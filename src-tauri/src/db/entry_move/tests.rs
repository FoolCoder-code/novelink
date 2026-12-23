use super::*;
use crate::db::effective_entries::{
    EntrySource, effective_aliases, effective_values, get_effective_entry, set_override,
};
use crate::db::entries::{create_entry, set_value};
use crate::db::event_entries::{EventInput, create_event};
use crate::db::event_links::{Side, create_link, delete_link, list_links};
use crate::db::events::{EventDate, Precision};
use crate::db::{create_group, create_project, meta_get, open_project};
use std::path::PathBuf;
use tempfile::TempDir;

/// A group with type `t1` (slots `s1` group-level, `s2` group-level), a project attached to it,
/// and a project slot `ps1` on `t1`. The project file is open with its group attached.
struct Fx {
    _dir: TempDir,
    project: Connection,
    group: Connection,
    ppath: PathBuf,
    gpath: PathBuf,
}

fn fixture() -> Fx {
    let dir = TempDir::new().unwrap();
    let gpath = dir.path().join("g.db");
    let group = create_group(&gpath, "G").unwrap();
    let gid = meta_get(&group, "id").unwrap().unwrap();
    crate::db::types::seed_builtin_types(&group).unwrap();
    group
        .execute_batch(
            "INSERT INTO entry_types (id, name, color, shape, sort) VALUES ('t1', 'Character', '#fff', 'circle', 0);
             INSERT INTO slots (id, type_id, name, kind, sort) VALUES ('s1', 't1', 'Age', 'NUMBER', 0), ('s2', 't1', 'Bio', 'TEXT', 1);",
        )
        .unwrap();
    let ppath = dir.path().join("p.db");
    drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
    let (project, status) = open_project(&ppath).unwrap();
    assert_eq!(status, crate::db::GroupStatus::Attached);
    project
        .execute_batch(
            "INSERT INTO project_slots (id, group_type_id, name, kind, sort) VALUES ('ps1', 't1', 'Note', 'TEXT', 0);
             INSERT INTO entry_types (id, name, color, shape, sort) VALUES ('ot', 'Own', '#000', 'square', 0);",
        )
        .unwrap();
    Fx {
        _dir: dir,
        project,
        group,
        ppath,
        gpath,
    }
}

fn sorted<T: Ord>(mut items: Vec<T>) -> Vec<T> {
    items.sort();
    items
}

fn count(conn: &Connection, sql: &str, id: &str) -> i64 {
    conn.query_row(sql, [id], |r| r.get(0)).unwrap()
}

fn markers(conn: &Connection) -> i64 {
    conn.query_row("SELECT count(*) FROM main.entry_moves", [], |r| r.get(0))
        .unwrap()
}

fn in_main(conn: &Connection, id: &str) -> bool {
    count(conn, "SELECT count(*) FROM main.entries WHERE id = ?1", id) == 1
}

fn in_grp(conn: &Connection, id: &str) -> bool {
    count(conn, "SELECT count(*) FROM grp.entries WHERE id = ?1", id) == 1
}

/// The group file itself, opened without an attachment.
fn in_file(conn: &Connection, id: &str) -> bool {
    count(conn, "SELECT count(*) FROM entries WHERE id = ?1", id) == 1
}

/// Every id the entry's relations and their aliases have, across both files. Duplicates show up here.
fn relation_ids(conn: &Connection, id: &str) -> Vec<String> {
    let mut stmt = conn
        .prepare(
            "SELECT id FROM main.relations WHERE source_entry_id = ?1 OR target_entry_id = ?1
             UNION ALL SELECT id FROM grp.relations WHERE source_entry_id = ?1 OR target_entry_id = ?1",
        )
        .unwrap();
    let rows = stmt.query_map([id], |r| r.get(0)).unwrap();
    sorted(rows.collect::<rusqlite::Result<Vec<String>>>().unwrap())
}

fn relation_alias_ids(conn: &Connection, id: &str) -> Vec<String> {
    let mut stmt = conn
        .prepare(
            "SELECT a.id FROM main.relation_aliases a JOIN main.relations r ON r.id = a.relation_id
             WHERE r.source_entry_id = ?1 OR r.target_entry_id = ?1
             UNION ALL
             SELECT a.id FROM grp.relation_aliases a JOIN grp.relations r ON r.id = a.relation_id
             WHERE r.source_entry_id = ?1 OR r.target_entry_id = ?1",
        )
        .unwrap();
    let rows = stmt.query_map([id], |r| r.get(0)).unwrap();
    sorted(rows.collect::<rusqlite::Result<Vec<String>>>().unwrap())
}

fn values(conn: &Connection, id: &str) -> Vec<(String, String)> {
    sorted(
        effective_values(conn, id)
            .unwrap()
            .into_iter()
            .map(|v| (v.slot_id, v.value_json))
            .collect(),
    )
}

fn alias_texts(conn: &Connection, id: &str) -> Vec<(String, Option<String>)> {
    sorted(
        effective_aliases(conn, id)
            .unwrap()
            .into_iter()
            .map(|a| (a.text, a.key))
            .collect(),
    )
}

/// Group entry `Ann` with values, a project override, a project-slot value,
/// a group relation to `Bob` (with aliases), a project relation to own `Cy`, a mention and a group event.
struct Ann {
    ann: String,
    bob: String,
    cy: String,
    alias: String,
}

fn seed_ann(fx: &Fx) -> Ann {
    let ann = create_entry(&fx.group, "t1", Some("Ann")).unwrap().id;
    let bob = create_entry(&fx.group, "t1", Some("Bob")).unwrap().id;
    set_value(&fx.group, &ann, "s1", "30").unwrap();
    set_value(&fx.group, &ann, "s2", "\"group bio\"").unwrap();
    set_override(&fx.project, &ann, "s2", "\"override bio\"").unwrap();
    fx.project
        .execute(
            "INSERT INTO project_slot_values (group_entry_id, slot_id, value_json) VALUES (?1, 'ps1', '\"pv\"')",
            [&ann],
        )
        .unwrap();
    let alias: String = fx
        .group
        .query_row(
            "SELECT id FROM entry_aliases WHERE entry_id = ?1 AND is_primary = 1",
            [&ann],
            |r| r.get(0),
        )
        .unwrap();
    fx.group
        .execute_batch(&format!(
            "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at, bidirectional)
               VALUES ('r1', '{ann}', '{bob}', 'friend', 1, 1);
             INSERT INTO relation_aliases (id, relation_id, text, sort, side) VALUES
               ('ra1', 'r1', 'mentor', 0, 'source'), ('ra2', 'r1', 'mentee', 0, 'target');"
        ))
        .unwrap();
    create_event(
        &fx.group,
        &EventInput {
            ruleset_id: Some("gregorian".into()),
            title: "Party".into(),
            lane_id: None,
            start: None,
            end: None,
            precision: None,
            location_entry_id: Some(ann.clone()),
            scene_id: None,
            description: None,
            image: None,
            participants: vec![ann.clone()],
        },
    )
    .unwrap();
    let cy = create_entry(&fx.project, "t1", Some("Cy")).unwrap().id;
    fx.project
        .execute_batch(&format!(
            "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at, bidirectional)
               VALUES ('pr1', '{cy}', '{ann}', 'rival', 2, 0);
             INSERT INTO manuscript_nodes (id, kind, title, sort) VALUES ('sc1', 'scene', 'S1', 0);
             INSERT INTO mentions (id, scene_id, entry_id, alias_id, position)
               VALUES ('m1', 'sc1', '{ann}', '{alias}', 0);"
        ))
        .unwrap();
    Ann {
        ann,
        bob,
        cy,
        alias,
    }
}

fn mention_count(conn: &Connection, id: &str) -> i64 {
    count(
        conn,
        "SELECT count(*) FROM main.mentions WHERE entry_id = ?1",
        id,
    )
}

// --- group -> project ---

#[test]
fn group_entry_moves_into_project_keeping_ids_values_aliases_and_relations() {
    let fx = fixture();
    let a = seed_ann(&fx);
    let before_values = values(&fx.project, &a.ann);
    let before_aliases = alias_texts(&fx.project, &a.ann);
    let before_relations = relation_ids(&fx.project, &a.ann);
    let before_relation_aliases = relation_alias_ids(&fx.project, &a.ann);

    move_to_project(&fx.project, &fx.group, &a.ann).unwrap();

    let entry = get_effective_entry(&fx.project, &a.ann).unwrap();
    assert_eq!(entry.source, EntrySource::Own);
    assert_eq!(values(&fx.project, &a.ann), before_values);
    assert!(before_values.contains(&("s2".into(), "\"override bio\"".into())));
    assert!(before_values.contains(&("ps1".into(), "\"pv\"".into())));
    assert_eq!(alias_texts(&fx.project, &a.ann), before_aliases);
    assert_eq!(relation_ids(&fx.project, &a.ann), before_relations);
    assert_eq!(
        relation_alias_ids(&fx.project, &a.ann),
        before_relation_aliases
    );
    let bidirectional: i64 = fx
        .project
        .query_row(
            "SELECT bidirectional FROM main.relations WHERE id = 'r1'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(bidirectional, 1);
    let side: String = fx
        .project
        .query_row(
            "SELECT side FROM main.relation_aliases WHERE id = 'ra2'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(side, "target");
    assert_eq!(
        count(
            &fx.project,
            "SELECT count(*) FROM main.relations WHERE id = ?1",
            "pr1"
        ),
        1
    );
    assert_eq!(mention_count(&fx.project, &a.ann), 1);
    let mention_alias: String = fx
        .project
        .query_row(
            "SELECT alias_id FROM main.mentions WHERE id = 'm1'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(mention_alias, a.alias);
}

#[test]
fn group_side_is_cleared_and_overrides_are_folded_away() {
    let fx = fixture();
    let a = seed_ann(&fx);
    move_to_project(&fx.project, &fx.group, &a.ann).unwrap();

    assert!(!in_file(&fx.group, &a.ann));
    assert_eq!(
        count(
            &fx.group,
            "SELECT count(*) FROM relations WHERE source_entry_id = ?1 OR target_entry_id = ?1",
            &a.ann
        ),
        0
    );
    assert_eq!(
        count(
            &fx.group,
            "SELECT count(*) FROM relation_aliases WHERE relation_id = ?1",
            "r1"
        ),
        0
    );
    assert_eq!(
        count(
            &fx.group,
            "SELECT count(*) FROM entry_values WHERE entry_id = ?1",
            &a.ann
        ),
        0
    );
    assert_eq!(
        count(
            &fx.group,
            "SELECT count(*) FROM entry_values WHERE value_json LIKE '%' || ?1 || '%'",
            &a.ann
        ),
        0
    );
    assert_eq!(
        count(
            &fx.project,
            "SELECT count(*) FROM main.entry_value_overrides WHERE group_entry_id = ?1",
            &a.ann
        ),
        0
    );
    assert_eq!(
        count(
            &fx.project,
            "SELECT count(*) FROM main.project_slot_values WHERE group_entry_id = ?1",
            &a.ann
        ),
        0
    );
    assert_eq!(markers(&fx.project), 0);
    assert!(in_file(&fx.group, &a.bob), "the other group entry stays");
}

#[test]
fn shared_aliases_of_a_group_entry_move_with_it_and_a_project_value_wins() {
    let fx = fixture();
    let a = seed_ann(&fx);
    fx.group
        .execute_batch(&format!(
            "INSERT INTO shared_aliases (entry_id, other_entry_id, text) VALUES ('{ann}', '{bob}', '阿博'), ('{bob}', '{ann}', '安安');",
            ann = a.ann,
            bob = a.bob
        ))
        .unwrap();
    crate::db::shared_aliases::set_shared_alias(&fx.project, &a.bob, &a.ann, "小安").unwrap();
    move_to_project(&fx.project, &fx.group, &a.ann).unwrap();
    let text = |conn: &Connection, from: &str, to: &str| crate::db::shared_aliases::shared_alias(conn, from, to).unwrap();
    assert_eq!(text(&fx.project, &a.ann, &a.bob).as_deref(), Some("阿博"));
    assert_eq!(text(&fx.project, &a.bob, &a.ann).as_deref(), Some("小安"));
    let left: i64 = fx.group.query_row("SELECT count(*) FROM shared_aliases", [], |r| r.get(0)).unwrap();
    assert_eq!(left, 0);
}

#[test]
fn group_entry_with_no_relations_moves_cleanly() {
    let fx = fixture();
    let solo = create_entry(&fx.group, "t1", Some("Solo")).unwrap().id;
    move_to_project(&fx.project, &fx.group, &solo).unwrap();
    assert!(in_main(&fx.project, &solo));
    assert!(!in_file(&fx.group, &solo));
}

#[test]
fn preview_counts_what_a_group_to_project_move_changes() {
    let fx = fixture();
    let a = seed_ann(&fx);
    let p = preview(&fx.project, &a.ann).unwrap();
    assert_eq!(p.direction, Direction::ToProject);
    assert_eq!(p.relations_moved, 1);
    assert_eq!(p.relations_to_group_entries, 1);
    assert_eq!(p.values, 3);
    assert_eq!(p.aliases, 1);
    assert_eq!(p.group_event_links, 1);
    assert!(p.affects_group_relations);
    assert_eq!(p.blocked_reason, None);
}

#[test]
fn preview_without_group_relations_does_not_need_confirm() {
    let fx = fixture();
    let solo = create_entry(&fx.group, "t1", Some("Solo")).unwrap().id;
    let p = preview(&fx.project, &solo).unwrap();
    assert!(!p.affects_group_relations);
    assert_eq!(p.relations_moved, 0);
}

#[test]
fn group_to_project_refuses_a_handle_taken_in_the_project() {
    let fx = fixture();
    let a = seed_ann(&fx);
    fx.project
        .execute(
            "INSERT INTO main.entries (id, type_id, created_at, updated_at, handle, handle_key, name, handle_sync)
             VALUES ('px', 't1', 0, 0, 'Ann2', 'ann', 'Ann2', 0)",
            [],
        )
        .unwrap();
    let err = move_to_project(&fx.project, &fx.group, &a.ann).unwrap_err();
    assert!(
        matches!(err, DbError::Invalid(ref m) if m == HANDLE_IN_USE),
        "{err:?}"
    );
    assert!(
        in_file(&fx.group, &a.ann),
        "refused move leaves the group entry"
    );
    assert_eq!(markers(&fx.project), 0);
}

#[test]
fn group_to_project_refuses_a_relation_the_project_already_has() {
    let fx = fixture();
    let a = seed_ann(&fx);
    fx.project
        .execute(
            "INSERT INTO main.relations (id, source_entry_id, target_entry_id, kind, created_at, bidirectional)
             VALUES ('dup', ?1, ?2, 'friend', 0, 0)",
            [&a.ann, &a.bob],
        )
        .unwrap();
    let err = move_to_project(&fx.project, &fx.group, &a.ann).unwrap_err();
    assert!(
        matches!(err, DbError::Invalid(ref m) if m == RELATION_COLLIDES),
        "{err:?}"
    );
    let p = preview(&fx.project, &a.ann).unwrap();
    assert_eq!(p.blocked_reason.as_deref(), Some(RELATION_COLLIDES));
    assert!(in_file(&fx.group, &a.ann));
}

// --- project -> group ---

struct Dee {
    dee: String,
    cy: String,
}

fn seed_dee(fx: &Fx) -> Dee {
    let dee = create_entry(&fx.project, "t1", Some("Dee")).unwrap().id;
    let cy = create_entry(&fx.project, "t1", Some("Cy")).unwrap().id;
    set_value(&fx.project, &dee, "s1", "5").unwrap();
    fx.project
        .execute(
            "INSERT INTO main.entry_values (entry_id, slot_id, value_json) VALUES (?1, 'ps1', '\"pv2\"')",
            [&dee],
        )
        .unwrap();
    fx.project
        .execute_batch(&format!(
            "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at, bidirectional)
               VALUES ('pr2', '{dee}', '{cy}', 'rival', 3, 0);
             INSERT INTO manuscript_nodes (id, kind, title, sort) VALUES ('sc2', 'scene', 'S2', 0);
             INSERT INTO mentions (id, scene_id, entry_id, alias_id, position) VALUES ('m2', 'sc2', '{dee}', NULL, 0);"
        ))
        .unwrap();
    Dee { dee, cy }
}

#[test]
fn project_entry_moves_into_group_and_project_slot_values_stay_in_project() {
    let fx = fixture();
    let d = seed_dee(&fx);
    let before_values = values(&fx.project, &d.dee);
    let before_aliases = alias_texts(&fx.project, &d.dee);

    move_to_group(&fx.project, &fx.group, &d.dee).unwrap();

    assert!(in_file(&fx.group, &d.dee));
    assert!(!in_main(&fx.project, &d.dee));
    assert_eq!(
        get_effective_entry(&fx.project, &d.dee).unwrap().source,
        EntrySource::Group
    );
    assert_eq!(values(&fx.project, &d.dee), before_values);
    assert_eq!(alias_texts(&fx.project, &d.dee), before_aliases);
    assert_eq!(
        count(
            &fx.group,
            "SELECT count(*) FROM entry_values WHERE entry_id = ?1 AND slot_id = 's1'",
            &d.dee
        ),
        1
    );
    assert_eq!(
        count(
            &fx.group,
            "SELECT count(*) FROM entry_values WHERE entry_id = ?1",
            &d.dee
        ),
        1
    );
    assert_eq!(
        count(
            &fx.project,
            "SELECT count(*) FROM main.project_slot_values WHERE group_entry_id = ?1 AND slot_id = 'ps1'",
            &d.dee
        ),
        1
    );
    assert_eq!(markers(&fx.project), 0);
}

#[test]
fn project_entry_keeps_its_relations_and_mentions_after_moving_to_group() {
    let fx = fixture();
    let d = seed_dee(&fx);
    let before_relations = relation_ids(&fx.project, &d.dee);
    move_to_group(&fx.project, &fx.group, &d.dee).unwrap();
    assert_eq!(relation_ids(&fx.project, &d.dee), before_relations);
    assert_eq!(
        count(
            &fx.project,
            "SELECT count(*) FROM main.relations WHERE id = ?1",
            "pr2"
        ),
        1
    );
    assert_eq!(mention_count(&fx.project, &d.dee), 1);
}

#[test]
fn project_entry_moves_into_group_with_its_aliases_under_the_same_ids() {
    let fx = fixture();
    let d = seed_dee(&fx);
    let alias_id: String = fx
        .project
        .query_row(
            "SELECT id FROM main.entry_aliases WHERE entry_id = ?1",
            [&d.dee],
            |r| r.get(0),
        )
        .unwrap();
    move_to_group(&fx.project, &fx.group, &d.dee).unwrap();
    assert_eq!(
        count(
            &fx.group,
            "SELECT count(*) FROM entry_aliases WHERE id = ?1",
            &alias_id
        ),
        1
    );
}

#[test]
fn preview_of_project_entry_reports_direction_and_no_group_relation_change() {
    let fx = fixture();
    let d = seed_dee(&fx);
    let p = preview(&fx.project, &d.dee).unwrap();
    assert_eq!(p.direction, Direction::ToGroup);
    assert_eq!(p.values, 2);
    assert_eq!(p.relations_kept, 1);
    assert!(!p.affects_group_relations);
    assert_eq!(p.blocked_reason, None);
}

#[test]
fn project_only_type_blocks_move_to_group() {
    let fx = fixture();
    let own = create_entry(&fx.project, "ot", Some("Own")).unwrap().id;
    let p = preview(&fx.project, &own).unwrap();
    assert_eq!(p.blocked_reason.as_deref(), Some(TYPE_ONLY_IN_PROJECT));
    let err = move_to_group(&fx.project, &fx.group, &own).unwrap_err();
    assert!(matches!(err, DbError::Invalid(ref m) if m == TYPE_ONLY_IN_PROJECT));
    assert!(in_main(&fx.project, &own));
    assert_eq!(markers(&fx.project), 0);
}

#[test]
fn event_on_a_project_only_calendar_cannot_move_to_group() {
    let fx = fixture();
    let ruleset = crate::db::calendar::create_ruleset(
        &fx.project,
        &crate::db::calendar::RulesetInput {
            name: "Own".into(),
            hours_per_day: 24,
            minutes_per_hour: 60,
            offset_hours: 0,
            months: vec![crate::db::calendar::Month { name: "a".into(), days: 10 }],
        },
    )
    .unwrap()
    .id;
    let event = create_event(
        &fx.project,
        &EventInput {
            ruleset_id: Some(ruleset),
            title: "Own event".into(),
            lane_id: None,
            start: Some(EventDate { year: 417, month: Some(1), day: Some(2), hour: None }),
            end: None,
            precision: Some(Precision::Day),
            location_entry_id: None,
            scene_id: None,
            description: None,
            image: None,
            participants: Vec::new(),
        },
    )
    .unwrap()
    .id;
    let err = move_to_group(&fx.project, &fx.group, &event).unwrap_err();
    assert!(matches!(err, DbError::Invalid(_)));
    assert!(in_main(&fx.project, &event));
    assert_eq!(markers(&fx.project), 0);
}

#[test]
fn value_of_a_slot_that_exists_nowhere_blocks_the_move() {
    let fx = fixture();
    let d = seed_dee(&fx);
    fx.project
        .execute("INSERT INTO main.entry_values (entry_id, slot_id, value_json) VALUES (?1, 'ghost', '1')", [&d.dee])
        .unwrap();
    let p = preview(&fx.project, &d.dee).unwrap();
    assert_eq!(p.blocked_reason.as_deref(), Some(SLOT_UNKNOWN));
    let err = move_to_group(&fx.project, &fx.group, &d.dee).unwrap_err();
    assert!(matches!(err, DbError::Invalid(ref m) if m == SLOT_UNKNOWN));
    assert!(in_main(&fx.project, &d.dee), "nothing is dropped silently");
}

#[test]
fn project_entry_handle_taken_in_group_blocks_the_move() {
    let fx = fixture();
    let d = seed_dee(&fx);
    fx.group
        .execute(
            "INSERT INTO entries (id, type_id, created_at, updated_at, handle, handle_key, name, handle_sync)
             VALUES ('gx', 't1', 0, 0, 'Dee', 'dee', 'Dee', 0)",
            [],
        )
        .unwrap();
    let err = move_to_group(&fx.project, &fx.group, &d.dee).unwrap_err();
    assert!(matches!(err, DbError::Invalid(ref m) if m == HANDLE_IN_USE));
    assert!(in_main(&fx.project, &d.dee));
}

#[test]
fn direction_is_checked_on_both_moves() {
    let fx = fixture();
    let a = seed_ann(&fx);
    let d = seed_dee(&fx);
    let err = move_to_group(&fx.project, &fx.group, &a.ann).unwrap_err();
    assert!(matches!(err, DbError::Invalid(ref m) if m == NOT_OWN));
    let err = move_to_project(&fx.project, &fx.group, &d.dee).unwrap_err();
    assert!(matches!(err, DbError::Invalid(ref m) if m == NOT_GROUP));
    assert_eq!(markers(&fx.project), 0);
}

#[test]
fn unknown_entry_is_not_found() {
    let fx = fixture();
    let err = move_to_project(&fx.project, &fx.group, "nope").unwrap_err();
    assert!(matches!(err, DbError::NotFound(_)));
}

#[test]
fn a_move_already_in_progress_is_refused() {
    let fx = fixture();
    let d = seed_dee(&fx);
    fx.project
        .execute("INSERT INTO main.entry_moves (entry_id, direction, started_at) VALUES (?1, 'to_group', 0)", [&d.dee])
        .unwrap();
    let err = move_to_group(&fx.project, &fx.group, &d.dee).unwrap_err();
    assert!(matches!(err, DbError::Invalid(ref m) if m == IN_PROGRESS));
}

#[test]
fn project_without_group_refuses_both_moves() {
    let dir = TempDir::new().unwrap();
    let ppath = dir.path().join("solo.db");
    drop(create_project(&ppath, "Solo", None).unwrap());
    let (project, status) = open_project(&ppath).unwrap();
    assert_eq!(status, crate::db::GroupStatus::None);
    project
        .execute("INSERT INTO main.entry_types (id, name, color, shape, sort) VALUES ('ot', 'Own', '#000', 'square', 0)", [])
        .unwrap();
    let own = create_entry(&project, "ot", Some("X")).unwrap();
    let gpath = dir.path().join("g.db");
    let group = create_group(&gpath, "G").unwrap();
    let err = move_to_group(&project, &group, &own.id).unwrap_err();
    assert!(matches!(err, DbError::Invalid(ref m) if m == NO_GROUP));
    let err = preview(&project, &own.id).unwrap_err();
    assert!(matches!(err, DbError::Invalid(ref m) if m == NO_GROUP));
}

#[test]
fn project_with_missing_group_file_refuses_moves() {
    let dir = TempDir::new().unwrap();
    let gpath = dir.path().join("g.db");
    let group = create_group(&gpath, "G").unwrap();
    let gid = meta_get(&group, "id").unwrap().unwrap();
    drop(group);
    let ppath = dir.path().join("p.db");
    drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
    std::fs::remove_file(&gpath).unwrap();
    let (project, status) = open_project(&ppath).unwrap();
    assert_ne!(status, crate::db::GroupStatus::Attached);
    let other = create_group(&dir.path().join("other.db"), "O").unwrap();
    let err = move_to_project(&project, &other, "x").unwrap_err();
    assert!(matches!(err, DbError::Invalid(ref m) if m == NO_GROUP));
}

// --- interruption at each boundary, then recovery ---

/// Snapshot of what an entry means to the project, before and after a move.
#[derive(Debug, PartialEq)]
struct View {
    values: Vec<(String, String)>,
    aliases: Vec<(String, Option<String>)>,
    relations: Vec<String>,
    relation_aliases: Vec<String>,
    mentions: i64,
}

fn view(conn: &Connection, id: &str) -> View {
    View {
        values: values(conn, id),
        aliases: alias_texts(conn, id),
        relations: relation_ids(conn, id),
        relation_aliases: relation_alias_ids(conn, id),
        mentions: mention_count(conn, id),
    }
}

/// After a finished or recovered move: exactly one file holds the entry, no marker remains.
fn assert_settled(fx: &Fx, id: &str, in_project: bool) {
    assert_eq!(
        in_main(&fx.project, id),
        in_project,
        "project placement of {id}"
    );
    assert_eq!(
        in_grp(&fx.project, id),
        !in_project,
        "group placement of {id}"
    );
    assert_eq!(markers(&fx.project), 0);
    let rel = relation_ids(&fx.project, id);
    let mut dedup = rel.clone();
    dedup.dedup();
    assert_eq!(rel, dedup, "no duplicate relation rows");
}

#[test]
fn to_group_interrupted_after_marker_is_undone_by_recovery() {
    let fx = fixture();
    let d = seed_dee(&fx);
    let before = view(&fx.project, &d.dee);
    mark(&fx.project, &d.dee, Direction::ToGroup).unwrap();
    assert_eq!(recover_entry_moves(&fx.project, &fx.gpath).unwrap(), 1);
    assert_settled(&fx, &d.dee, true);
    assert_eq!(view(&fx.project, &d.dee), before);
}

#[test]
fn to_group_interrupted_after_copy_is_finished_by_recovery() {
    let fx = fixture();
    let d = seed_dee(&fx);
    let before = view(&fx.project, &d.dee);
    mark(&fx.project, &d.dee, Direction::ToGroup).unwrap();
    copy_to_group(&fx.project, &fx.group, &d.dee).unwrap();
    assert_eq!(recover_entry_moves(&fx.project, &fx.gpath).unwrap(), 1);
    assert_settled(&fx, &d.dee, false);
    assert_eq!(view(&fx.project, &d.dee), before);
    assert_eq!(
        recover_entry_moves(&fx.project, &fx.gpath).unwrap(),
        0,
        "recovery is idempotent"
    );
    assert_settled(&fx, &d.dee, false);
}

#[test]
fn to_group_full_move_leaves_no_recovery_work() {
    let fx = fixture();
    let d = seed_dee(&fx);
    move_to_group(&fx.project, &fx.group, &d.dee).unwrap();
    assert_eq!(recover_entry_moves(&fx.project, &fx.gpath).unwrap(), 0);
    assert_settled(&fx, &d.dee, false);
}

#[test]
fn to_project_interrupted_after_marker_is_undone_by_recovery() {
    let fx = fixture();
    let a = seed_ann(&fx);
    let before = view(&fx.project, &a.ann);
    mark(&fx.project, &a.ann, Direction::ToProject).unwrap();
    assert_eq!(recover_entry_moves(&fx.project, &fx.gpath).unwrap(), 1);
    assert_settled(&fx, &a.ann, false);
    assert_eq!(view(&fx.project, &a.ann), before);
}

#[test]
fn to_project_interrupted_after_copy_is_finished_by_recovery() {
    let fx = fixture();
    let a = seed_ann(&fx);
    let before = view(&fx.project, &a.ann);
    mark(&fx.project, &a.ann, Direction::ToProject).unwrap();
    copy_to_project(&fx.project, &a.ann).unwrap();
    assert_eq!(recover_entry_moves(&fx.project, &fx.gpath).unwrap(), 1);
    assert_settled(&fx, &a.ann, true);
    assert_eq!(
        view(&fx.project, &a.ann),
        before,
        "no lost data, no duplicates"
    );
    assert_eq!(
        count(
            &fx.project,
            "SELECT count(*) FROM main.relations WHERE id = ?1",
            "r1"
        ),
        1
    );
    assert_eq!(recover_entry_moves(&fx.project, &fx.gpath).unwrap(), 0);
}

#[test]
fn to_project_interrupted_after_source_delete_is_finished_by_recovery() {
    let fx = fixture();
    let a = seed_ann(&fx);
    let before = view(&fx.project, &a.ann);
    mark(&fx.project, &a.ann, Direction::ToProject).unwrap();
    copy_to_project(&fx.project, &a.ann).unwrap();
    drop_group_source(&fx.group, &a.ann).unwrap();
    assert_eq!(recover_entry_moves(&fx.project, &fx.gpath).unwrap(), 1);
    assert_settled(&fx, &a.ann, true);
    assert_eq!(view(&fx.project, &a.ann), before);
}

#[test]
fn to_project_full_move_leaves_no_recovery_work() {
    let fx = fixture();
    let a = seed_ann(&fx);
    move_to_project(&fx.project, &fx.group, &a.ann).unwrap();
    assert_eq!(recover_entry_moves(&fx.project, &fx.gpath).unwrap(), 0);
    assert_settled(&fx, &a.ann, true);
}

#[test]
fn recovery_does_nothing_without_an_attached_group_and_keeps_markers() {
    let fx = fixture();
    let d = seed_dee(&fx);
    mark(&fx.project, &d.dee, Direction::ToGroup).unwrap();
    drop(fx.project);
    let raw = Connection::open(&fx.ppath).unwrap();
    raw.execute_batch("PRAGMA foreign_keys = ON").unwrap();
    assert_eq!(recover_entry_moves(&raw, &fx.gpath).unwrap(), 0);
    assert_eq!(markers(&raw), 1);
    assert!(in_main(&raw, &d.dee));
}

#[test]
fn recovery_without_markers_is_a_noop() {
    let fx = fixture();
    seed_ann(&fx);
    assert_eq!(recover_entry_moves(&fx.project, &fx.gpath).unwrap(), 0);
}

#[test]
fn move_from_one_direction_does_not_disturb_a_pending_move_of_another_entry() {
    let fx = fixture();
    let a = seed_ann(&fx);
    let d = seed_dee(&fx);
    mark(&fx.project, &a.ann, Direction::ToProject).unwrap();
    move_to_group(&fx.project, &fx.group, &d.dee).unwrap();
    assert_eq!(markers(&fx.project), 1);
    assert_eq!(recover_entry_moves(&fx.project, &fx.gpath).unwrap(), 1);
    assert_settled(&fx, &a.ann, false);
    assert!(in_file(&fx.group, &d.dee));
}

#[test]
fn group_already_holding_the_id_refuses_the_move_and_leaves_both_sides() {
    let fx = fixture();
    let d = seed_dee(&fx);
    let before = view(&fx.project, &d.dee);
    fx.group
        .execute(
            "INSERT INTO entries (id, type_id, created_at, updated_at, handle, handle_key, name, handle_sync)
             VALUES (?1, 't1', 0, 0, 'Other', 'other', 'Other', 0)",
            [&d.dee],
        )
        .unwrap();
    let err = move_to_group(&fx.project, &fx.group, &d.dee).unwrap_err();
    assert!(
        matches!(err, DbError::Invalid(ref m) if m == ALREADY_IN_GROUP),
        "{err:?}"
    );
    assert_eq!(markers(&fx.project), 0);
    assert!(in_main(&fx.project, &d.dee));
    assert_eq!(view(&fx.project, &d.dee), before);
    let handle: String = fx
        .group
        .query_row("SELECT handle FROM entries WHERE id = ?1", [&d.dee], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(handle, "Other");
}

#[test]
fn group_file_with_another_id_is_refused_when_opened_for_a_move() {
    let fx = fixture();
    let other_path = fx._dir.path().join("other.db");
    drop(create_group(&other_path, "Other").unwrap());
    let err = open_group_for(&fx.project, &other_path).unwrap_err();
    assert!(matches!(err, DbError::Invalid(ref m) if m == NO_GROUP));
    assert!(open_group_for(&fx.project, &fx.gpath).is_ok());
}

#[test]
fn graph_positions_survive_a_move_to_group() {
    let fx = fixture();
    let own = create_entry(&fx.project, "t1", Some("Own")).unwrap().id;
    let pos = crate::db::graph::GraphPosition {
        entry_id: own.clone(),
        x: 3.0,
        y: -4.0,
        pinned: true,
    };
    crate::db::graph::positions_set(&fx.project, std::slice::from_ref(&pos)).unwrap();
    move_to_group(&fx.project, &fx.group, &own).unwrap();
    assert_eq!(get_effective_entry(&fx.project, &own).unwrap().source, EntrySource::Group);
    assert_eq!(crate::db::graph::positions_all(&fx.project).unwrap(), [pos]);
}

#[test]
fn graph_positions_survive_a_move_to_project_and_group_copy_is_dropped() {
    let fx = fixture();
    let a = seed_ann(&fx);
    let pos = crate::db::graph::GraphPosition {
        entry_id: a.ann.clone(),
        x: 3.0,
        y: -4.0,
        pinned: false,
    };
    crate::db::graph::positions_set(&fx.group, std::slice::from_ref(&pos)).unwrap();
    move_to_project(&fx.project, &fx.group, &a.ann).unwrap();
    assert!(crate::db::graph::positions_all(&fx.group).unwrap().is_empty());
}

// --- event links: a link cannot cross files, so a move with links is refused ---

/// A one-hour event on day `day` of March 417, created in the file that `conn` writes.
fn timed_event(conn: &Connection, title: &str, day: i64) -> String {
    let at = |d: i64| EventDate {
        year: 417,
        month: Some(3),
        day: Some(d),
        hour: Some(0),
    };
    let input = EventInput {
        ruleset_id: Some("gregorian".into()),
        title: title.into(),
        lane_id: None,
        start: Some(at(day)),
        end: Some(at(day + 1)),
        precision: Some(Precision::Hour),
        location_entry_id: None,
        scene_id: None,
        description: None,
        image: None,
        participants: Vec::new(),
    };
    create_event(conn, &input).unwrap().id
}

#[test]
fn project_event_with_links_is_refused_before_any_copy_and_keeps_its_links() {
    let fx = fixture();
    let a = timed_event(&fx.project, "A", 1);
    let b = timed_event(&fx.project, "B", 5);
    let c = timed_event(&fx.project, "C", 9);
    create_link(&fx.project, &a, Side::Start, &b, Side::Start).unwrap();
    create_link(&fx.project, &a, Side::End, &c, Side::Start).unwrap();
    let links = list_links(&fx.project).unwrap();

    let err = move_to_group(&fx.project, &fx.group, &a).unwrap_err();
    assert!(matches!(err, DbError::Invalid(ref m) if *m == links_block(2)), "{err:?}");
    assert_eq!(preview(&fx.project, &a).unwrap().blocked_reason, Some(links_block(2)));
    assert!(in_main(&fx.project, &a));
    assert!(!in_file(&fx.group, &a));
    assert_eq!(markers(&fx.project), 0);
    assert_eq!(list_links(&fx.project).unwrap(), links);

    for link in &links {
        delete_link(&fx.project, &link.id).unwrap();
    }
    move_to_group(&fx.project, &fx.group, &a).unwrap();
    assert!(in_file(&fx.group, &a));
    assert!(!in_main(&fx.project, &a));
}

#[test]
fn group_event_with_links_is_refused_before_any_copy_and_keeps_its_links() {
    let fx = fixture();
    let g1 = timed_event(&fx.group, "G1", 1);
    let g2 = timed_event(&fx.group, "G2", 5);
    create_link(&fx.group, &g1, Side::Start, &g2, Side::End).unwrap();
    let links = list_links(&fx.group).unwrap();

    let err = move_to_project(&fx.project, &fx.group, &g1).unwrap_err();
    assert!(matches!(err, DbError::Invalid(ref m) if *m == links_block(1)), "{err:?}");
    assert_eq!(preview(&fx.project, &g1).unwrap().blocked_reason, Some(links_block(1)));
    assert!(in_file(&fx.group, &g1));
    assert!(!in_main(&fx.project, &g1));
    assert_eq!(markers(&fx.project), 0);
    assert_eq!(list_links(&fx.group).unwrap(), links);

    for link in &links {
        delete_link(&fx.group, &link.id).unwrap();
    }
    move_to_project(&fx.project, &fx.group, &g1).unwrap();
    assert!(in_main(&fx.project, &g1));
    assert!(!in_file(&fx.group, &g1));
}

#[test]
fn events_without_links_move_in_both_directions_as_before() {
    let fx = fixture();
    let own = timed_event(&fx.project, "Own", 1);
    let grp = timed_event(&fx.group, "Grp", 5);
    move_to_group(&fx.project, &fx.group, &own).unwrap();
    move_to_project(&fx.project, &fx.group, &grp).unwrap();
    assert!(in_file(&fx.group, &own));
    assert!(in_main(&fx.project, &grp));
    assert!(list_links(&fx.project).unwrap().is_empty());
}
