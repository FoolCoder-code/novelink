//! Scene snapshots: the version history of a scene's body. Autosaves merge into the newest
//! window, manual snapshots stand alone, and retention drops the oldest ones.

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use super::ids::new_id;
use super::manuscript::{mention_rows, scene_body, write_body, write_mentions};
use super::open::{DbError, Result};
use super::tx::begin_write;

pub const DEFAULT_MERGE_WINDOW_MINUTES: i64 = 30;
pub const DEFAULT_RETENTION: i64 = 200;

/// The frontend's snapshot settings. A missing value takes its default.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Policy {
    merge_window_ms: i64,
    retention: i64,
}

impl Policy {
    pub fn new(merge_window_minutes: Option<i64>, retention: Option<i64>) -> Result<Self> {
        let minutes = merge_window_minutes.unwrap_or(DEFAULT_MERGE_WINDOW_MINUTES);
        let retention = retention.unwrap_or(DEFAULT_RETENTION);
        if minutes < 0 {
            return Err(DbError::Invalid("merge window is negative".into()));
        }
        if retention < 1 {
            return Err(DbError::Invalid("retention is below one".into()));
        }
        Ok(Policy {
            merge_window_ms: minutes.saturating_mul(60_000),
            retention,
        })
    }
}

impl Default for Policy {
    fn default() -> Self {
        Policy {
            merge_window_ms: DEFAULT_MERGE_WINDOW_MINUTES * 60_000,
            retention: DEFAULT_RETENTION,
        }
    }
}

/// A snapshot in a list, without its body.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub id: String,
    pub scene_id: String,
    pub created_at: i64,
    pub word_count: i64,
    /// Against the next older snapshot. The oldest counts from zero.
    pub word_count_delta: i64,
    pub merged: bool,
    pub manual: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stored {
    pub id: String,
    pub created_at: i64,
    pub body: String,
    pub word_count: i64,
    pub merged: bool,
    pub manual: bool,
}

/// Newest first.
pub fn list(conn: &Connection, scene_id: &str) -> Result<Vec<Summary>> {
    let mut stmt = conn.prepare(
        "SELECT id, scene_id, created_at, word_count, merged, manual FROM scene_snapshots
         WHERE scene_id = ?1 ORDER BY created_at DESC, rowid DESC",
    )?;
    let mut rows = stmt
        .query_map([scene_id], |r| {
            Ok(Summary {
                id: r.get(0)?,
                scene_id: r.get(1)?,
                created_at: r.get(2)?,
                word_count: r.get(3)?,
                word_count_delta: 0,
                merged: r.get::<_, i64>(4)? == 1,
                manual: r.get::<_, i64>(5)? == 1,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for i in 0..rows.len() {
        let older = rows.get(i + 1).map_or(0, |s| s.word_count);
        rows[i].word_count_delta = rows[i].word_count - older;
    }
    Ok(rows)
}

pub fn get(conn: &Connection, id: &str) -> Result<Stored> {
    conn.query_row(
        "SELECT id, created_at, body, word_count, merged, manual FROM scene_snapshots WHERE id = ?1",
        [id],
        |r| {
            Ok(Stored {
                id: r.get(0)?,
                created_at: r.get(1)?,
                body: r.get(2)?,
                word_count: r.get(3)?,
                merged: r.get::<_, i64>(4)? == 1,
                manual: r.get::<_, i64>(5)? == 1,
            })
        },
    )
    .optional()?
    .ok_or_else(|| DbError::NotFound(format!("snapshot {id}")))
}

/// Manual snapshot of the scene's saved body, which must exist. Returns its id.
pub fn create_manual(
    conn: &Connection,
    scene_id: &str,
    policy: Policy,
    now: i64,
) -> Result<String> {
    let tx = begin_write(conn)?;
    let (body, words, all) = scene_body(&tx, scene_id)?;
    let body = body.ok_or_else(|| DbError::Invalid("scene has no body".into()))?;
    let id = insert(&tx, scene_id, now, &body, words, all, true)?;
    trim(&tx, scene_id, policy.retention)?;
    tx.commit()?;
    Ok(id)
}

/// Removes one snapshot. The scene's text stays as it is.
pub fn delete(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    if tx.execute("DELETE FROM scene_snapshots WHERE id = ?1", [id])? == 0 {
        return Err(DbError::NotFound(format!("snapshot {id}")));
    }
    tx.commit()?;
    Ok(())
}

/// Replaces the scene's body and mention rows with the snapshot's. The current body is kept first
/// when the latest snapshot lacks it, and the restored body is recorded as a new snapshot.
pub fn restore(conn: &Connection, id: &str, policy: Policy, now: i64) -> Result<String> {
    let tx = begin_write(conn)?;
    let (scene_id, body, words, all) = tx
        .query_row(
            "SELECT scene_id, body, word_count, word_count_all FROM scene_snapshots WHERE id = ?1",
            [id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            },
        )
        .optional()?
        .ok_or_else(|| DbError::NotFound(format!("snapshot {id}")))?;
    let (current, current_words, current_all) = scene_body(&tx, &scene_id)?;
    if let Some(current) = current {
        if latest_body(&tx, &scene_id)?.as_deref() != Some(current.as_str()) {
            insert(
                &tx,
                &scene_id,
                now,
                &current,
                current_words,
                current_all,
                false,
            )?;
        }
    }
    write_body(&tx, &scene_id, Some(&body), words, all)?;
    let text = serde_json::from_str::<serde_json::Value>(&body)
        .ok()
        .and_then(|v| v["text"].as_str().map(str::to_owned))
        .unwrap_or_default();
    write_mentions(&tx, &scene_id, &mention_rows(&text))?;
    insert(&tx, &scene_id, now, &body, words, all, false)?;
    trim(&tx, &scene_id, policy.retention)?;
    tx.commit()?;
    Ok(body)
}

/// Records an autosaved body. A save within the window of the newest snapshot updates that snapshot
/// when it is an automatic one; otherwise it starts a new one, so the list stays in the order of the text. A body the latest snapshot already holds is skipped.
pub(super) fn autosave(
    conn: &Connection,
    scene_id: &str,
    body: &str,
    words: i64,
    all: i64,
    policy: Policy,
    now: i64,
) -> Result<()> {
    if latest_body(conn, scene_id)?.as_deref() == Some(body) {
        return Ok(());
    }
    let newest: Option<(String, i64, bool)> = conn
        .query_row(
            "SELECT id, created_at, manual FROM scene_snapshots
             WHERE scene_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1",
            [scene_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    match newest {
        Some((id, created_at, false)) if now - created_at <= policy.merge_window_ms => {
            conn.execute(
                "UPDATE scene_snapshots SET body = ?2, word_count = ?3, word_count_all = ?4, merged = 1
                 WHERE id = ?1",
                params![id, body, words, all],
            )?;
        }
        _ => {
            insert(conn, scene_id, now, body, words, all, false)?;
        }
    }
    trim(conn, scene_id, policy.retention)
}

fn latest_body(conn: &Connection, scene_id: &str) -> Result<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT body FROM scene_snapshots WHERE scene_id = ?1
             ORDER BY created_at DESC, rowid DESC LIMIT 1",
            [scene_id],
            |r| r.get(0),
        )
        .optional()?)
}

fn insert(
    conn: &Connection,
    scene_id: &str,
    now: i64,
    body: &str,
    words: i64,
    all: i64,
    manual: bool,
) -> Result<String> {
    let id = new_id();
    conn.execute(
        "INSERT INTO scene_snapshots (id, scene_id, created_at, body, word_count, word_count_all, manual)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, scene_id, now, body, words, all, manual],
    )?;
    Ok(id)
}

/// Drops the oldest automatic snapshots first, then the oldest manual ones, down to `retention`.
fn trim(conn: &Connection, scene_id: &str, retention: i64) -> Result<()> {
    let count: i64 = conn.query_row(
        "SELECT count(*) FROM scene_snapshots WHERE scene_id = ?1",
        [scene_id],
        |r| r.get(0),
    )?;
    if count > retention {
        conn.execute(
            "DELETE FROM scene_snapshots WHERE id IN (
               SELECT id FROM scene_snapshots WHERE scene_id = ?1
               ORDER BY manual ASC, created_at ASC, rowid ASC LIMIT ?2)",
            params![scene_id, count - retention],
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::create_project;
    use crate::db::manuscript::{NodeKind, create_node, delete_node, get_node, set_body};
    use crate::db::mention_token::{format_alias, format_entry};
    use tempfile::TempDir;

    const MIN: i64 = 60_000;

    fn project() -> (TempDir, Connection, String) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let chapter = create_node(&conn, None, NodeKind::Chapter, "c").unwrap();
        let scene = create_node(&conn, Some(&chapter.id), NodeKind::Scene, "s").unwrap();
        (dir, conn, scene.id)
    }

    fn body(text: &str) -> String {
        format!(r#"{{"v":1,"text":"{text}"}}"#)
    }

    /// Saves `text` with `words` words (and one more with punctuation) at `at` ms.
    fn save(conn: &Connection, scene: &str, text: &str, words: i64, at: i64, policy: Policy) {
        set_body(conn, scene, Some(&body(text)), words, words + 1, policy, at).unwrap();
    }

    fn bodies(conn: &Connection, scene: &str) -> Vec<String> {
        list(conn, scene)
            .unwrap()
            .iter()
            .map(|s| get(conn, &s.id).unwrap().body)
            .collect()
    }

    fn count(conn: &Connection) -> i64 {
        conn.query_row("SELECT count(*) FROM scene_snapshots", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn save_inside_the_window_merges_into_the_first_snapshot() {
        let (_dir, conn, scene) = project();
        save(&conn, &scene, "a", 1, 0, Policy::default());
        save(&conn, &scene, "b", 2, 10 * MIN, Policy::default());
        let rows = list(&conn, &scene).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(
            (rows[0].created_at, rows[0].merged, rows[0].word_count),
            (0, true, 2)
        );
        assert_eq!(get(&conn, &rows[0].id).unwrap().body, body("b"));
    }

    #[test]
    fn a_save_after_a_manual_snapshot_is_newer_than_it() {
        let (_dir, conn, scene) = project();
        save(&conn, &scene, "one", 1, 0, Policy::default());
        create_manual(&conn, &scene, Policy::default(), MIN).unwrap();
        save(&conn, &scene, "two", 2, 2 * MIN, Policy::default());
        assert_eq!(bodies(&conn, &scene), [body("two"), body("one"), body("one")]);
    }

    #[test]
    fn delete_takes_one_snapshot_and_leaves_the_text() {
        let (_dir, conn, scene) = project();
        for (i, text) in ["a", "b", "c"].iter().enumerate() {
            save(&conn, &scene, text, 1, i as i64 * 31 * MIN, Policy::default());
        }
        let rows = list(&conn, &scene).unwrap();
        delete(&conn, &rows[1].id).unwrap();
        assert_eq!(bodies(&conn, &scene), [body("c"), body("a")]);
        delete(&conn, &rows[0].id).unwrap();
        delete(&conn, &rows[2].id).unwrap();
        assert!(list(&conn, &scene).unwrap().is_empty());
        assert_eq!(scene_body(&conn, &scene).unwrap().0, Some(body("c")));
        assert!(matches!(delete(&conn, &rows[0].id), Err(DbError::NotFound(_))));
    }

    #[test]
    fn save_after_the_window_starts_a_new_snapshot() {
        let (_dir, conn, scene) = project();
        save(&conn, &scene, "a", 1, 0, Policy::default());
        save(&conn, &scene, "b", 2, 31 * MIN, Policy::default());
        let rows = list(&conn, &scene).unwrap();
        assert_eq!(rows.len(), 2);
        assert!(!rows[0].merged && !rows[1].merged);
    }

    #[test]
    fn exact_window_boundary_merges() {
        let (_dir, conn, scene) = project();
        save(&conn, &scene, "a", 1, 0, Policy::default());
        save(&conn, &scene, "b", 2, 30 * MIN, Policy::default());
        assert_eq!(count(&conn), 1);
        save(&conn, &scene, "c", 3, 61 * MIN, Policy::default());
        assert_eq!(count(&conn), 2);
    }

    #[test]
    fn manual_snapshots_are_never_merged_into_or_away() {
        let (_dir, conn, scene) = project();
        save(&conn, &scene, "a", 1, 0, Policy::default());
        create_manual(&conn, &scene, Policy::default(), MIN).unwrap();
        save(&conn, &scene, "b", 2, 2 * MIN, Policy::default());
        let rows = list(&conn, &scene).unwrap();
        assert_eq!(rows.iter().map(|s| (s.manual, s.merged)).collect::<Vec<_>>(), [(false, false), (true, false), (false, false)]);
        assert_eq!(bodies(&conn, &scene), [body("b"), body("a"), body("a")]);
    }

    #[test]
    fn identical_body_records_nothing() {
        let (_dir, conn, scene) = project();
        save(&conn, &scene, "a", 1, 0, Policy::default());
        save(&conn, &scene, "a", 1, 40 * MIN, Policy::default());
        assert_eq!(count(&conn), 1);
    }

    #[test]
    fn retention_drops_the_oldest_automatic_snapshot_first() {
        let (_dir, conn, scene) = project();
        let policy = Policy::new(Some(0), Some(2)).unwrap();
        save(&conn, &scene, "m", 1, 0, policy);
        create_manual(&conn, &scene, policy, MIN).unwrap();
        save(&conn, &scene, "a", 1, 5 * MIN, policy);
        save(&conn, &scene, "b", 2, 10 * MIN, policy);
        assert_eq!(bodies(&conn, &scene), vec![body("b"), body("m")]);
    }

    #[test]
    fn retention_drops_manual_snapshots_only_when_nothing_else_is_left() {
        let (_dir, conn, scene) = project();
        let policy = Policy::new(None, Some(1)).unwrap();
        save(&conn, &scene, "a", 1, 0, policy);
        create_manual(&conn, &scene, policy, MIN).unwrap();
        assert_eq!(count(&conn), 1);
        assert!(list(&conn, &scene).unwrap()[0].manual);
    }

    #[test]
    fn manual_snapshot_needs_a_body_and_a_scene() {
        let (_dir, conn, scene) = project();
        let chapter = create_node(&conn, None, NodeKind::Chapter, "c2").unwrap();
        let err = create_manual(&conn, &scene, Policy::default(), 0).unwrap_err();
        assert!(matches!(err, DbError::Invalid(_)));
        let err = create_manual(&conn, &chapter.id, Policy::default(), 0).unwrap_err();
        assert!(matches!(err, DbError::Invalid(_)));
    }

    #[test]
    fn policy_rejects_negative_window_and_small_retention() {
        assert!(Policy::new(Some(-1), None).is_err());
        assert!(Policy::new(None, Some(0)).is_err());
        assert_eq!(Policy::new(None, None).unwrap(), Policy::default());
    }

    #[test]
    fn restore_adds_a_snapshot_and_returns_the_body() {
        let (_dir, conn, scene) = project();
        save(&conn, &scene, "x", 1, 0, Policy::default());
        save(&conn, &scene, "y", 2, 40 * MIN, Policy::default());
        let first = list(&conn, &scene).unwrap()[1].id.clone();
        let restored = restore(&conn, &first, Policy::default(), 80 * MIN).unwrap();
        assert_eq!(restored, body("x"));
        assert_eq!(count(&conn), 3);
        let node = get_node(&conn, &scene).unwrap();
        assert_eq!(
            (
                node.body_json.as_deref(),
                node.word_count,
                node.word_count_all
            ),
            (Some(body("x").as_str()), 1, 2)
        );
        assert_eq!(bodies(&conn, &scene)[0], body("x"));
    }

    #[test]
    fn restore_keeps_the_current_body_before_restoring() {
        let (_dir, conn, scene) = project();
        save(&conn, &scene, "a", 1, 0, Policy::default());
        let manual = create_manual(&conn, &scene, Policy::default(), MIN).unwrap();
        save(&conn, &scene, "b", 2, 2 * MIN, Policy::default());
        restore(&conn, &manual, Policy::default(), 3 * MIN).unwrap();
        assert_eq!(count(&conn), 4);
        assert!(bodies(&conn, &scene).contains(&body("b")));
        assert_eq!(get_node(&conn, &scene).unwrap().body_json, Some(body("a")));
    }

    #[test]
    fn restore_rebuilds_the_mention_rows_of_the_restored_body() {
        let (_dir, conn, scene) = project();
        let text = format!("ab{}cd{}", format_entry("e1"), format_alias("h1", "v1"));
        save(&conn, &scene, &text, 2, 0, Policy::default());
        let first = list(&conn, &scene).unwrap()[0].id.clone();
        save(&conn, &scene, "plain", 1, 40 * MIN, Policy::default());
        restore(&conn, &first, Policy::default(), 80 * MIN).unwrap();
        let rows: Vec<(String, Option<String>, i64)> = conn
            .prepare("SELECT entry_id, alias_id, position FROM mentions WHERE scene_id = ?1 ORDER BY position")
            .unwrap()
            .query_map([&scene], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(
            rows,
            vec![
                ("e1".to_string(), None, 2),
                ("h1".to_string(), Some("v1".to_string()), 10),
            ]
        );
    }

    #[test]
    fn restore_of_an_unknown_snapshot_is_not_found() {
        let (_dir, conn, _scene) = project();
        let err = restore(&conn, "missing", Policy::default(), 0).unwrap_err();
        assert!(matches!(err, DbError::NotFound(_)));
    }

    #[test]
    fn deleting_the_scene_deletes_its_snapshots() {
        let (_dir, conn, scene) = project();
        save(&conn, &scene, "a", 1, 0, Policy::default());
        create_manual(&conn, &scene, Policy::default(), MIN).unwrap();
        delete_node(&conn, &scene).unwrap();
        assert_eq!(count(&conn), 0);
    }

    #[test]
    fn word_count_delta_is_against_the_next_older_snapshot() {
        let (_dir, conn, scene) = project();
        let policy = Policy::new(Some(0), None).unwrap();
        save(&conn, &scene, "a", 10, 0, policy);
        save(&conn, &scene, "b", 25, 5 * MIN, policy);
        save(&conn, &scene, "c", 20, 10 * MIN, policy);
        let deltas: Vec<i64> = list(&conn, &scene)
            .unwrap()
            .iter()
            .map(|s| s.word_count_delta)
            .collect();
        assert_eq!(deltas, vec![-5, 15, 10]);
    }
}
