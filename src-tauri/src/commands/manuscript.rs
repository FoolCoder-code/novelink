//! Manuscript commands. The manuscript exists only in project files.
use std::collections::HashMap;

use rusqlite::Connection;

use crate::db::snapshots::Policy;
use crate::db::{DbError, now_ms};
use crate::db::manuscript::{
    self, Appearance, FirstAppearance, MentionInput, Node, NodeKind, WordCounts,
};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

const PROJECT_ONLY: &str = "the manuscript exists only in project files";

pub(super) fn with_project<T>(
    sessions: &Sessions,
    label: &str,
    f: impl FnOnce(&Connection) -> Result<T, DbError>,
) -> Result<T, IpcError> {
    sessions.with(label, |s| match &*s {
        Session::Project { .. } => Ok(f(s.conn())?),
        Session::Group { .. } => Err(IpcError {
            code: "invalid".into(),
            message: PROJECT_ONLY.into(),
        }),
    })
}

pub fn manuscript_tree_impl(sessions: &Sessions, label: &str) -> Result<Vec<Node>, IpcError> {
    with_project(sessions, label, manuscript::list_tree)
}

pub fn manuscript_children_impl(
    sessions: &Sessions,
    label: &str,
    parent_id: Option<&str>,
) -> Result<Vec<Node>, IpcError> {
    with_project(sessions, label, |c| manuscript::list_children(c, parent_id))
}

pub fn manuscript_node_create_impl(
    sessions: &Sessions,
    label: &str,
    parent_id: Option<&str>,
    kind: NodeKind,
    title: &str,
) -> Result<Node, IpcError> {
    with_project(sessions, label, |c| {
        manuscript::create_node(c, parent_id, kind, title)
    })
}

pub fn manuscript_node_rename_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    title: &str,
) -> Result<(), IpcError> {
    with_project(sessions, label, |c| manuscript::rename_node(c, id, title))
}

pub fn manuscript_node_delete_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
) -> Result<(), IpcError> {
    with_project(sessions, label, |c| manuscript::delete_node(c, id))
}

pub fn manuscript_node_move_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    new_parent: Option<&str>,
    index: usize,
) -> Result<(), IpcError> {
    with_project(sessions, label, |c| {
        manuscript::move_node(c, id, new_parent, index)
    })
}

pub fn manuscript_set_body_impl(
    sessions: &Sessions,
    label: &str,
    scene_id: &str,
    body_json: Option<&str>,
    word_count: i64,
    word_count_all: i64,
    policy: Policy,
) -> Result<(), IpcError> {
    with_project(sessions, label, |c| {
        manuscript::set_body(c, scene_id, body_json, word_count, word_count_all, policy, now_ms())
    })
}

pub fn manuscript_word_count_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
) -> Result<WordCounts, IpcError> {
    with_project(sessions, label, |c| manuscript::node_word_count(c, id))
}

pub fn manuscript_book_word_count_impl(
    sessions: &Sessions,
    label: &str,
) -> Result<WordCounts, IpcError> {
    with_project(sessions, label, manuscript::book_word_count)
}

pub fn manuscript_word_counts_impl(
    sessions: &Sessions,
    label: &str,
) -> Result<HashMap<String, WordCounts>, IpcError> {
    with_project(sessions, label, manuscript::word_counts_by_node)
}

pub fn manuscript_last_edits_impl(
    sessions: &Sessions,
    label: &str,
) -> Result<HashMap<String, i64>, IpcError> {
    with_project(sessions, label, manuscript::last_snapshot_by_scene)
}

pub fn entry_first_appearance_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Option<FirstAppearance>, IpcError> {
    with_project(sessions, label, |c| {
        manuscript::entry_first_appearance(c, entry_id)
    })
}

pub fn entries_first_appearance_impl(
    sessions: &Sessions,
    label: &str,
) -> Result<HashMap<String, FirstAppearance>, IpcError> {
    with_project(sessions, label, manuscript::entries_first_appearance)
}

pub fn mentions_replace_impl(
    sessions: &Sessions,
    label: &str,
    scene_id: &str,
    mentions: &[MentionInput],
) -> Result<(), IpcError> {
    with_project(sessions, label, |c| {
        manuscript::replace_mentions(c, scene_id, mentions)
    })
}

pub fn scene_appearances_impl(
    sessions: &Sessions,
    label: &str,
    scene_id: &str,
) -> Result<Vec<Appearance>, IpcError> {
    with_project(sessions, label, |c| {
        manuscript::scene_appearances(c, scene_id)
    })
}

pub fn scenes_mentioning_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<String>, IpcError> {
    with_project(sessions, label, |c| {
        manuscript::scenes_mentioning(c, entry_id)
    })
}

#[tauri::command(async)]
pub fn manuscript_set_body(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    scene_id: String,
    body_json: Option<String>,
    word_count: i64,
    word_count_all: i64,
    merge_window_minutes: Option<i64>,
    retention: Option<i64>,
) -> Result<(), IpcError> {
    let policy = Policy::new(merge_window_minutes, retention)?;
    manuscript_set_body_impl(
        &state,
        window.label(),
        &scene_id,
        body_json.as_deref(),
        word_count,
        word_count_all,
        policy,
    )
}

#[tauri::command(async)]
pub fn manuscript_word_count(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<WordCounts, IpcError> {
    manuscript_word_count_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn manuscript_book_word_count(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<WordCounts, IpcError> {
    manuscript_book_word_count_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn manuscript_last_edits(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<HashMap<String, i64>, IpcError> {
    manuscript_last_edits_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn manuscript_word_counts(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<HashMap<String, WordCounts>, IpcError> {
    manuscript_word_counts_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn entry_first_appearance(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Option<FirstAppearance>, IpcError> {
    entry_first_appearance_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn entries_first_appearance(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<HashMap<String, FirstAppearance>, IpcError> {
    entries_first_appearance_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn manuscript_tree(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<Node>, IpcError> {
    manuscript_tree_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn manuscript_children(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    parent_id: Option<String>,
) -> Result<Vec<Node>, IpcError> {
    manuscript_children_impl(&state, window.label(), parent_id.as_deref())
}

#[tauri::command(async)]
pub fn manuscript_node_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    parent_id: Option<String>,
    kind: NodeKind,
    title: String,
) -> Result<Node, IpcError> {
    manuscript_node_create_impl(&state, window.label(), parent_id.as_deref(), kind, &title)
}

#[tauri::command(async)]
pub fn manuscript_node_rename(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    title: String,
) -> Result<(), IpcError> {
    manuscript_node_rename_impl(&state, window.label(), &id, &title)
}

#[tauri::command(async)]
pub fn manuscript_node_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    manuscript_node_delete_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn manuscript_node_move(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    new_parent: Option<String>,
    index: usize,
) -> Result<(), IpcError> {
    manuscript_node_move_impl(&state, window.label(), &id, new_parent.as_deref(), index)
}

#[tauri::command(async)]
pub fn mentions_replace(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    scene_id: String,
    mentions: Vec<MentionInput>,
) -> Result<(), IpcError> {
    mentions_replace_impl(&state, window.label(), &scene_id, &mentions)
}

#[tauri::command(async)]
pub fn scene_appearances(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    scene_id: String,
) -> Result<Vec<Appearance>, IpcError> {
    scene_appearances_impl(&state, window.label(), &scene_id)
}

#[tauri::command(async)]
pub fn scenes_mentioning(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<String>, IpcError> {
    scenes_mentioning_impl(&state, window.label(), &entry_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::session::{session_create_group_impl, session_create_project_impl};
    use tempfile::TempDir;

    fn project(dir: &TempDir) -> Sessions {
        let sessions = Sessions::default();
        let path = dir.path().join("p.db");
        session_create_project_impl(
            &sessions,
            "w",
            path.to_str().unwrap(),
            "P",
            None,
            "blank",
            true,
            None,
        )
        .unwrap();
        sessions
            .with("w", |s| {
                s.conn()
                    .execute("DELETE FROM manuscript_nodes", [])
                    .unwrap();
                Ok(())
            })
            .unwrap();
        sessions
    }

    fn titles(nodes: &[Node]) -> Vec<&str> {
        nodes.iter().map(|n| n.title.as_str()).collect()
    }

    #[test]
    fn tree_is_depth_first_in_order() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        let v1 = manuscript_node_create_impl(&s, "w", None, NodeKind::Volume, "v1").unwrap();
        manuscript_node_create_impl(&s, "w", None, NodeKind::Volume, "v2").unwrap();
        let c1 =
            manuscript_node_create_impl(&s, "w", Some(&v1.id), NodeKind::Chapter, "c1").unwrap();
        manuscript_node_create_impl(&s, "w", Some(&c1.id), NodeKind::Scene, "s1").unwrap();
        manuscript_node_create_impl(&s, "w", Some(&c1.id), NodeKind::Scene, "s2").unwrap();

        let tree = manuscript_tree_impl(&s, "w").unwrap();
        assert_eq!(titles(&tree), ["v1", "c1", "s1", "s2", "v2"]);
        let roots = manuscript_children_impl(&s, "w", None).unwrap();
        assert_eq!(titles(&roots), ["v1", "v2"]);
    }

    #[test]
    fn rename_move_and_delete_cascade() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        let v1 = manuscript_node_create_impl(&s, "w", None, NodeKind::Volume, "v1").unwrap();
        let v2 = manuscript_node_create_impl(&s, "w", None, NodeKind::Volume, "v2").unwrap();
        let c1 =
            manuscript_node_create_impl(&s, "w", Some(&v1.id), NodeKind::Chapter, "c1").unwrap();
        let c2 =
            manuscript_node_create_impl(&s, "w", Some(&v2.id), NodeKind::Chapter, "c2").unwrap();
        let s1 = manuscript_node_create_impl(&s, "w", Some(&c1.id), NodeKind::Scene, "s1").unwrap();

        manuscript_node_rename_impl(&s, "w", &c1.id, "Ch").unwrap();
        manuscript_node_move_impl(&s, "w", &s1.id, Some(&c2.id), 0).unwrap();
        let tree = manuscript_tree_impl(&s, "w").unwrap();
        assert_eq!(titles(&tree), ["v1", "Ch", "v2", "c2", "s1"]);

        manuscript_node_delete_impl(&s, "w", &v2.id).unwrap();
        let tree = manuscript_tree_impl(&s, "w").unwrap();
        assert_eq!(titles(&tree), ["v1", "Ch"]);
    }

    #[test]
    fn hierarchy_violations_are_invalid_and_unknown_ids_not_found() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        let v = manuscript_node_create_impl(&s, "w", None, NodeKind::Volume, "v").unwrap();
        let c = manuscript_node_create_impl(&s, "w", None, NodeKind::Chapter, "c").unwrap();

        let err =
            manuscript_node_create_impl(&s, "w", Some(&v.id), NodeKind::Scene, "s").unwrap_err();
        assert_eq!(err.code, "invalid");
        let err = manuscript_node_move_impl(&s, "w", &v.id, Some(&c.id), 0).unwrap_err();
        assert_eq!(err.code, "invalid");
        let err = manuscript_node_create_impl(&s, "w", Some("missing"), NodeKind::Scene, "s")
            .unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = manuscript_node_rename_impl(&s, "w", "missing", "x").unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = manuscript_node_delete_impl(&s, "w", "missing").unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = manuscript_node_move_impl(&s, "w", "missing", None, 0).unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    /// Every command, for the guard tests. The ids are fake: the guard runs before any lookup.
    fn all_commands(s: &Sessions, label: &str) -> Vec<Option<IpcError>> {
        vec![
            manuscript_tree_impl(s, label).err(),
            manuscript_children_impl(s, label, None).err(),
            manuscript_node_create_impl(s, label, None, NodeKind::Volume, "v").err(),
            manuscript_node_rename_impl(s, label, "x", "t").err(),
            manuscript_node_delete_impl(s, label, "x").err(),
            manuscript_node_move_impl(s, label, "x", None, 0).err(),
            manuscript_set_body_impl(s, label, "x", None, 0, 0, Policy::default()).err(),
            manuscript_word_count_impl(s, label, "x").err(),
            manuscript_book_word_count_impl(s, label).err(),
            manuscript_word_counts_impl(s, label).err(),
            manuscript_last_edits_impl(s, label).err(),
            mentions_replace_impl(s, label, "x", &[]).err(),
            scene_appearances_impl(s, label, "x").err(),
            scenes_mentioning_impl(s, label, "x").err(),
            entry_first_appearance_impl(s, label, "x").err(),
            entries_first_appearance_impl(s, label).err(),
        ]
    }

    #[test]
    fn group_session_rejects_every_command() {
        let dir = TempDir::new().unwrap();
        let s = Sessions::default();
        let path = dir.path().join("g.db");
        session_create_group_impl(&s, "g", path.to_str().unwrap(), "G", true, None).unwrap();
        for err in all_commands(&s, "g") {
            let err = err.expect("group session must reject the command");
            assert_eq!(err.code, "invalid");
            assert_eq!(err.message, PROJECT_ONLY);
        }
    }

    #[test]
    fn absent_session_rejects_every_command_with_no_session() {
        let s = Sessions::default();
        for err in all_commands(&s, "nobody") {
            assert_eq!(err.expect("must fail").code, "noSession");
        }
    }

    fn create(s: &Sessions, parent: Option<&Node>, kind: NodeKind, title: &str) -> Node {
        let parent_id = parent.map(|p| p.id.as_str());
        manuscript_node_create_impl(s, "w", parent_id, kind, title).unwrap()
    }

    #[test]
    fn body_and_counts_roll_up_and_match_bulk_map() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        let v1 = create(&s, None, NodeKind::Volume, "v1");
        let v2 = create(&s, None, NodeKind::Volume, "v2");
        let c1 = create(&s, Some(&v1), NodeKind::Chapter, "c1");
        let c2 = create(&s, Some(&v1), NodeKind::Chapter, "c2");
        let c3 = create(&s, Some(&v2), NodeKind::Chapter, "empty");
        let loose = create(&s, None, NodeKind::Chapter, "loose");
        let s1 = create(&s, Some(&c1), NodeKind::Scene, "s1");
        let s2 = create(&s, Some(&c1), NodeKind::Scene, "s2");
        let s3 = create(&s, Some(&c2), NodeKind::Scene, "s3");
        let s4 = create(&s, Some(&loose), NodeKind::Scene, "s4");
        manuscript_set_body_impl(&s, "w", &s1.id, Some(r#"{"type":"doc"}"#), 10, 12, Policy::default()).unwrap();
        manuscript_set_body_impl(&s, "w", &s2.id, None, 5, 5, Policy::default()).unwrap();
        manuscript_set_body_impl(&s, "w", &s3.id, None, 7, 9, Policy::default()).unwrap();
        manuscript_set_body_impl(&s, "w", &s4.id, None, 3, 4, Policy::default()).unwrap();

        let count = |id: &str| manuscript_word_count_impl(&s, "w", id).unwrap();
        assert_eq!(count(&s1.id), wc(10, 12));
        assert_eq!(count(&c1.id), wc(15, 17));
        assert_eq!(count(&v1.id), wc(22, 26));
        assert_eq!(count(&c3.id), wc(0, 0));
        assert_eq!(count(&v2.id), wc(0, 0));
        assert_eq!(manuscript_book_word_count_impl(&s, "w").unwrap(), wc(25, 30));

        let bulk = manuscript_word_counts_impl(&s, "w").unwrap();
        let tree = manuscript_tree_impl(&s, "w").unwrap();
        assert_eq!(bulk.len(), tree.len());
        for n in &tree {
            assert_eq!(bulk[&n.id], count(&n.id), "node {}", n.title);
        }
        assert_eq!(bulk[&c2.id], wc(7, 9));
        assert_eq!(bulk[&loose.id], wc(3, 4));
    }

    #[test]
    fn last_edits_lists_only_scenes_that_have_a_snapshot() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        let c = create(&s, None, NodeKind::Chapter, "c");
        let edited = create(&s, Some(&c), NodeKind::Scene, "edited");
        let untouched = create(&s, Some(&c), NodeKind::Scene, "untouched");
        manuscript_set_body_impl(&s, "w", &edited.id, Some(r#"{"type":"doc"}"#), 1, 1, Policy::default()).unwrap();

        let edits = manuscript_last_edits_impl(&s, "w").unwrap();
        assert!(edits.contains_key(&edited.id));
        assert!(!edits.contains_key(&untouched.id));
    }

    fn wc(words: i64, all: i64) -> WordCounts {
        WordCounts { words, all }
    }

    #[test]
    fn body_rules_and_clear() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        let c = create(&s, None, NodeKind::Chapter, "c");
        let sc = create(&s, Some(&c), NodeKind::Scene, "s");

        let err = manuscript_set_body_impl(&s, "w", &c.id, Some("{}"), 0, 0, Policy::default()).unwrap_err();
        assert_eq!(err.code, "invalid");
        let err = manuscript_set_body_impl(&s, "w", &sc.id, Some("{not json"), 0, 0, Policy::default()).unwrap_err();
        assert_eq!(err.code, "invalid");
        let err = manuscript_set_body_impl(&s, "w", &sc.id, Some("{}"), -1, 0, Policy::default()).unwrap_err();
        assert_eq!(err.code, "invalid");
        let err = manuscript_set_body_impl(&s, "w", &sc.id, Some("{}"), 5, 4, Policy::default()).unwrap_err();
        assert_eq!(err.code, "invalid");
        let err = manuscript_set_body_impl(&s, "w", "missing", None, 0, 0, Policy::default()).unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = manuscript_word_count_impl(&s, "w", "missing").unwrap_err();
        assert_eq!(err.code, "notFound");

        manuscript_set_body_impl(&s, "w", &sc.id, Some("{}"), 4, 6, Policy::default()).unwrap();
        assert_eq!(manuscript_book_word_count_impl(&s, "w").unwrap(), wc(4, 6));
        manuscript_set_body_impl(&s, "w", &sc.id, None, 0, 0, Policy::default()).unwrap();
        let tree = manuscript_tree_impl(&s, "w").unwrap();
        assert_eq!(tree[1].body_json, None);
        assert_eq!(manuscript_book_word_count_impl(&s, "w").unwrap(), wc(0, 0));
    }

    #[test]
    fn first_appearance_and_appearance_names_through_commands() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        let c = create(&s, None, NodeKind::Chapter, "c");
        let s1 = create(&s, Some(&c), NodeKind::Scene, "s1");
        let s2 = create(&s, Some(&c), NodeKind::Scene, "s2");
        s.with("w", |sess| {
            sess.conn()
                .execute_batch(
                    "INSERT INTO entries (id, type_id, name, created_at, updated_at)
                       VALUES ('e1', 'person', 'Alice', 0, 0);",
                )
                .unwrap();
            Ok(())
        })
        .unwrap();
        mentions_replace_impl(&s, "w", &s2.id, &[mention("e1", None, 3)]).unwrap();
        mentions_replace_impl(&s, "w", &s1.id, &[mention("e1", None, 8)]).unwrap();

        let first = entry_first_appearance_impl(&s, "w", "e1").unwrap().unwrap();
        assert_eq!(first.scene_id, s1.id);
        assert_eq!(first.path, ["c", "s1"]);
        assert_eq!(first.index, 8);
        assert_eq!(entry_first_appearance_impl(&s, "w", "none").unwrap(), None);
        let all = entries_first_appearance_impl(&s, "w").unwrap();
        assert_eq!(all["e1"], first);

        let got = scene_appearances_impl(&s, "w", &s1.id).unwrap();
        assert_eq!(got[0].name.as_deref(), Some("Alice"));
        assert_eq!(got[0].type_id.as_deref(), Some("person"));
    }

    fn mention(entry: &str, alias: Option<&str>, position: i64) -> MentionInput {
        MentionInput {
            entry_id: entry.into(),
            alias_id: alias.map(Into::into),
            position,
        }
    }

    #[test]
    fn mentions_replace_appearances_and_scenes_mentioning() {
        let dir = TempDir::new().unwrap();
        let s = project(&dir);
        let c = create(&s, None, NodeKind::Chapter, "c");
        let s1 = create(&s, Some(&c), NodeKind::Scene, "s1");
        let s2 = create(&s, Some(&c), NodeKind::Scene, "s2");

        mentions_replace_impl(
            &s,
            "w",
            &s1.id,
            &[
                mention("e3", None, 0),
                mention("e1", None, 1),
                mention("e1", None, 2),
            ],
        )
        .unwrap();
        mentions_replace_impl(&s, "w", &s2.id, &[mention("e1", None, 0)]).unwrap();
        mentions_replace_impl(
            &s,
            "w",
            &s1.id,
            &[mention("e1", None, 0), mention("e2", Some("a"), 1)],
        )
        .unwrap();

        let got = scene_appearances_impl(&s, "w", &s1.id).unwrap();
        let pairs: Vec<(&str, i64)> = got.iter().map(|a| (a.entry_id.as_str(), a.count)).collect();
        assert_eq!(pairs, [("e1", 1), ("e2", 1)]);

        let mut expected = vec![s1.id.clone(), s2.id.clone()];
        expected.sort();
        assert_eq!(scenes_mentioning_impl(&s, "w", "e1").unwrap(), expected);
        assert!(scenes_mentioning_impl(&s, "w", "none").unwrap().is_empty());

        let err = mentions_replace_impl(&s, "w", &c.id, &[mention("e1", None, 0)]).unwrap_err();
        assert_eq!(err.code, "invalid");
        let err = mentions_replace_impl(&s, "w", "missing", &[]).unwrap_err();
        assert_eq!(err.code, "notFound");
    }
}
