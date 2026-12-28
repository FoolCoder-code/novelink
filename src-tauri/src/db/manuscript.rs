//! Manuscript tree and mentions (project files only).

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use super::ids::new_id;
use super::mention_token::{CLOSE, OPEN, Segment, TokenRef, segments};
use super::open::{DbError, Result};
use super::snapshots::{self, Policy};
use super::tx::begin_write;
use super::visible::{entries_sql, files};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NodeKind {
    Volume,
    Chapter,
    Scene,
}

impl NodeKind {
    fn as_str(self) -> &'static str {
        match self {
            NodeKind::Volume => "volume",
            NodeKind::Chapter => "chapter",
            NodeKind::Scene => "scene",
        }
    }

    fn parse(s: &str) -> Option<Self> {
        match s {
            "volume" => Some(NodeKind::Volume),
            "chapter" => Some(NodeKind::Chapter),
            "scene" => Some(NodeKind::Scene),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Node {
    pub id: String,
    pub parent_id: Option<String>,
    pub kind: NodeKind,
    pub title: String,
    pub body_json: Option<String>,
    /// Without punctuation. Only scenes carry a count.
    pub word_count: i64,
    /// With punctuation.
    pub word_count_all: i64,
    pub sort: i64,
}

/// Rollup counts: `words` without punctuation, `all` with it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WordCounts {
    pub words: i64,
    pub all: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MentionInput {
    pub entry_id: String,
    pub alias_id: Option<String>,
    /// Character offset of the mention token start in the scene's stored plain text, 0-based.
    /// The editor fills it. A first appearance uses the smallest position in its scene.
    pub position: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Appearance {
    pub entry_id: String,
    pub count: i64,
    /// Null when the entry is missing from the project.
    pub name: Option<String>,
    pub type_id: Option<String>,
}

/// The first scene in manuscript order that mentions an entry. `path` runs from the top ancestor
/// down to the scene, and `index` is the smallest mention position in that scene.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FirstAppearance {
    pub scene_id: String,
    pub path: Vec<String>,
    pub index: i64,
}

fn node_from_row(r: &Row) -> rusqlite::Result<Node> {
    let kind: String = r.get(2)?;
    let kind = NodeKind::parse(&kind).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            2,
            rusqlite::types::Type::Text,
            format!("unknown node kind {kind}").into(),
        )
    })?;
    Ok(Node {
        id: r.get(0)?,
        parent_id: r.get(1)?,
        kind,
        title: r.get(3)?,
        body_json: r.get(4)?,
        word_count: r.get(5)?,
        word_count_all: r.get(6)?,
        sort: r.get(7)?,
    })
}

fn word_counts_from_row(r: &Row) -> rusqlite::Result<WordCounts> {
    Ok(WordCounts {
        words: r.get(0)?,
        all: r.get(1)?,
    })
}

fn clean_title(title: &str) -> Result<&str> {
    let title = title.trim();
    if title.is_empty() {
        return Err(DbError::Invalid("title is empty".into()));
    }
    Ok(title)
}

fn expect_one(changed: usize, id: &str) -> Result<()> {
    if changed == 0 {
        return Err(DbError::NotFound(format!("node {id}")));
    }
    Ok(())
}

fn kind_of(conn: &Connection, id: &str) -> Result<NodeKind> {
    let kind: Option<String> = conn
        .query_row(
            "SELECT kind FROM manuscript_nodes WHERE id = ?1",
            [id],
            |r| r.get(0),
        )
        .optional()?;
    let kind = kind.ok_or_else(|| DbError::NotFound(format!("node {id}")))?;
    NodeKind::parse(&kind).ok_or_else(|| DbError::Invalid(format!("unknown kind {kind}")))
}

fn parent_of(conn: &Connection, id: &str) -> Result<Option<String>> {
    let row: Option<Option<String>> = conn
        .query_row(
            "SELECT parent_id FROM manuscript_nodes WHERE id = ?1",
            [id],
            |r| r.get(0),
        )
        .optional()?;
    row.ok_or_else(|| DbError::NotFound(format!("node {id}")))
}

/// A volume has no parent, a chapter sits under a volume or nothing, a scene sits under a chapter.
fn check_parent(conn: &Connection, kind: NodeKind, parent_id: Option<&str>) -> Result<()> {
    let parent = parent_id.map(|p| kind_of(conn, p)).transpose()?;
    let allowed = matches!(
        (kind, parent),
        (NodeKind::Volume, None)
            | (NodeKind::Chapter, None)
            | (NodeKind::Chapter, Some(NodeKind::Volume))
            | (NodeKind::Scene, Some(NodeKind::Chapter))
    );
    if !allowed {
        return Err(DbError::Invalid(format!(
            "a {} cannot have this parent",
            kind.as_str()
        )));
    }
    Ok(())
}

fn next_sort(conn: &Connection, parent_id: Option<&str>) -> Result<i64> {
    Ok(conn.query_row(
        "SELECT COALESCE(MAX(sort) + 1, 0) FROM manuscript_nodes WHERE parent_id IS ?1",
        [parent_id],
        |r| r.get(0),
    )?)
}

fn sibling_ids(conn: &Connection, parent_id: Option<&str>) -> Result<Vec<String>> {
    let mut stmt =
        conn.prepare("SELECT id FROM manuscript_nodes WHERE parent_id IS ?1 ORDER BY sort, id")?;
    let ids = stmt
        .query_map([parent_id], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<String>>>()?;
    Ok(ids)
}

fn renumber(conn: &Connection, ids: &[String]) -> Result<()> {
    for (sort, id) in ids.iter().enumerate() {
        conn.execute(
            "UPDATE manuscript_nodes SET sort = ?2 WHERE id = ?1",
            params![id, sort as i64],
        )?;
    }
    Ok(())
}

pub fn create_node(
    conn: &Connection,
    parent_id: Option<&str>,
    kind: NodeKind,
    title: &str,
) -> Result<Node> {
    let title = clean_title(title)?;
    let tx = begin_write(conn)?;
    check_parent(&tx, kind, parent_id)?;
    let id = new_id();
    let sort = next_sort(&tx, parent_id)?;
    tx.execute(
        "INSERT INTO manuscript_nodes (id, parent_id, kind, title, word_count, sort)
         VALUES (?1, ?2, ?3, ?4, 0, ?5)",
        params![id, parent_id, kind.as_str(), title, sort],
    )?;
    tx.commit()?;
    get_node(conn, &id)
}

pub fn get_node(conn: &Connection, id: &str) -> Result<Node> {
    let node = conn
        .query_row(
            "SELECT id, parent_id, kind, title, body_json, word_count, word_count_all, sort
             FROM manuscript_nodes WHERE id = ?1",
            [id],
            node_from_row,
        )
        .optional()?;
    node.ok_or_else(|| DbError::NotFound(format!("node {id}")))
}

pub fn list_children(conn: &Connection, parent_id: Option<&str>) -> Result<Vec<Node>> {
    let mut stmt = conn.prepare(
        "SELECT id, parent_id, kind, title, body_json, word_count, word_count_all, sort
         FROM manuscript_nodes WHERE parent_id IS ?1 ORDER BY sort, id",
    )?;
    let nodes = stmt
        .query_map([parent_id], node_from_row)?
        .collect::<rusqlite::Result<Vec<Node>>>()?;
    Ok(nodes)
}

/// All nodes, depth first: each parent is followed by its children, siblings by sort.
pub fn list_tree(conn: &Connection) -> Result<Vec<Node>> {
    let mut stmt = conn.prepare(
        "SELECT id, parent_id, kind, title, body_json, word_count, word_count_all, sort
         FROM manuscript_nodes ORDER BY sort, id",
    )?;
    let all = stmt
        .query_map([], node_from_row)?
        .collect::<rusqlite::Result<Vec<Node>>>()?;
    let mut children: HashMap<Option<String>, Vec<Node>> = HashMap::new();
    for node in all {
        children
            .entry(node.parent_id.clone())
            .or_default()
            .push(node);
    }
    let mut out = Vec::new();
    push_subtree(&children, None, &mut out);
    Ok(out)
}

fn push_subtree(
    children: &HashMap<Option<String>, Vec<Node>>,
    parent: Option<&str>,
    out: &mut Vec<Node>,
) {
    for node in children
        .get(&parent.map(str::to_owned))
        .into_iter()
        .flatten()
    {
        out.push(node.clone());
        push_subtree(children, Some(&node.id), out);
    }
}

pub fn rename_node(conn: &Connection, id: &str, title: &str) -> Result<()> {
    let title = clean_title(title)?;
    let tx = begin_write(conn)?;
    get_node(&tx, id)?;
    let changed = tx.execute(
        "UPDATE manuscript_nodes SET title = ?2 WHERE id = ?1",
        params![id, title],
    )?;
    expect_one(changed, id)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_node(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    get_node(&tx, id)?;
    let changed = tx.execute("DELETE FROM manuscript_nodes WHERE id = ?1", [id])?;
    expect_one(changed, id)?;
    tx.commit()?;
    Ok(())
}

/// Moves a node under `new_parent` at `index` among its siblings. An index past the end appends.
pub fn move_node(
    conn: &Connection,
    id: &str,
    new_parent: Option<&str>,
    index: usize,
) -> Result<()> {
    let tx = begin_write(conn)?;
    let node = get_node(&tx, id)?;

    let mut ancestor = new_parent.map(str::to_owned);
    while let Some(a) = ancestor {
        if a == id {
            return Err(DbError::Invalid(
                "cannot move a node under itself or its descendants".into(),
            ));
        }
        ancestor = parent_of(&tx, &a)?;
    }
    check_parent(&tx, node.kind, new_parent)?;

    let old_parent = node.parent_id.as_deref();
    tx.execute(
        "UPDATE manuscript_nodes SET parent_id = ?2 WHERE id = ?1",
        params![id, new_parent],
    )?;
    if old_parent != new_parent {
        let rest = sibling_ids(&tx, old_parent)?;
        renumber(&tx, &rest)?;
    }

    let mut siblings = sibling_ids(&tx, new_parent)?;
    siblings.retain(|s| s != id);
    siblings.insert(index.min(siblings.len()), id.to_owned());
    renumber(&tx, &siblings)?;
    tx.commit()?;
    Ok(())
}

/// Sets a scene's body and both counts, and records an autosave snapshot. The caller computes the
/// counts, and `word_count` must not exceed `word_count_all`.
pub fn set_body(
    conn: &Connection,
    scene_id: &str,
    body_json: Option<&str>,
    word_count: i64,
    word_count_all: i64,
    policy: Policy,
    now: i64,
) -> Result<()> {
    if word_count < 0 {
        return Err(DbError::Invalid("word count is negative".into()));
    }
    if word_count_all < word_count {
        return Err(DbError::Invalid(
            "word count with punctuation is below the count without".into(),
        ));
    }
    if let Some(body) = body_json {
        serde_json::from_str::<serde_json::Value>(body)
            .map_err(|e| DbError::Invalid(format!("body is not valid JSON: {e}")))?;
    }
    let tx = begin_write(conn)?;
    write_body(&tx, scene_id, body_json, word_count, word_count_all)?;
    if let Some(body) = body_json {
        snapshots::autosave(&tx, scene_id, body, word_count, word_count_all, policy, now)?;
    }
    tx.commit()?;
    Ok(())
}

/// Writes a scene's body and counts. The caller holds the write transaction.
pub(super) fn write_body(
    conn: &Connection,
    scene_id: &str,
    body_json: Option<&str>,
    word_count: i64,
    word_count_all: i64,
) -> Result<()> {
    if kind_of(conn, scene_id)? != NodeKind::Scene {
        return Err(DbError::Invalid("only scenes have a body".into()));
    }
    let changed = conn.execute(
        "UPDATE manuscript_nodes SET body_json = ?2, word_count = ?3, word_count_all = ?4
         WHERE id = ?1",
        params![scene_id, body_json, word_count, word_count_all],
    )?;
    expect_one(changed, scene_id)
}

/// A scene's stored body and both counts. Errors unless `scene_id` is a scene.
pub(super) fn scene_body(conn: &Connection, scene_id: &str) -> Result<(Option<String>, i64, i64)> {
    if kind_of(conn, scene_id)? != NodeKind::Scene {
        return Err(DbError::Invalid("only scenes have a body".into()));
    }
    Ok(conn.query_row(
        "SELECT body_json, word_count, word_count_all FROM manuscript_nodes WHERE id = ?1",
        [scene_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?)
}

/// A scene's own counts, or the sum over the scenes under a chapter or volume.
pub fn node_word_count(conn: &Connection, id: &str) -> Result<WordCounts> {
    kind_of(conn, id)?;
    Ok(conn.query_row(
        "WITH RECURSIVE sub(id) AS (
           SELECT id FROM manuscript_nodes WHERE id = ?1
           UNION ALL
           SELECT n.id FROM manuscript_nodes n JOIN sub s ON n.parent_id = s.id
         )
         SELECT COALESCE(SUM(m.word_count), 0), COALESCE(SUM(m.word_count_all), 0)
         FROM manuscript_nodes m
         WHERE m.kind = 'scene' AND m.id IN (SELECT id FROM sub)",
        [id],
        word_counts_from_row,
    )?)
}

pub fn book_word_count(conn: &Connection) -> Result<WordCounts> {
    Ok(conn.query_row(
        "WITH RECURSIVE sub(id) AS (
           SELECT id FROM manuscript_nodes WHERE parent_id IS NULL
           UNION ALL
           SELECT n.id FROM manuscript_nodes n JOIN sub s ON n.parent_id = s.id
         )
         SELECT COALESCE(SUM(m.word_count), 0), COALESCE(SUM(m.word_count_all), 0)
         FROM manuscript_nodes m
         WHERE m.kind = 'scene' AND m.id IN (SELECT id FROM sub)",
        [],
        word_counts_from_row,
    )?)
}

/// Each scene adds its counts to itself and to every ancestor. Every node gets a row, even at zero.
const WORD_COUNTS_SQL: &str = "
    WITH RECURSIVE up(scene_id, anc_id) AS (
        SELECT id, id FROM manuscript_nodes WHERE kind = 'scene'
        UNION ALL
        SELECT up.scene_id, n.parent_id FROM up
        JOIN manuscript_nodes n ON n.id = up.anc_id
        WHERE n.parent_id IS NOT NULL
    )
    SELECT n.id, COALESCE(SUM(m.word_count), 0), COALESCE(SUM(m.word_count_all), 0)
    FROM manuscript_nodes n
    LEFT JOIN up ON up.anc_id = n.id
    LEFT JOIN manuscript_nodes m ON m.id = up.scene_id
    GROUP BY n.id";

/// The counts of every node, keyed by node id.
pub fn word_counts_by_node(conn: &Connection) -> Result<HashMap<String, WordCounts>> {
    let mut stmt = conn.prepare(WORD_COUNTS_SQL)?;
    let counts = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                WordCounts {
                    words: r.get(1)?,
                    all: r.get(2)?,
                },
            ))
        })?
        .collect::<rusqlite::Result<HashMap<String, WordCounts>>>()?;
    Ok(counts)
}

/// When each scene last got a snapshot, in ms. Scenes without one are absent.
/// There is no edit time on a scene, so this stands in for it.
pub fn last_snapshot_by_scene(conn: &Connection) -> Result<HashMap<String, i64>> {
    let mut stmt = conn.prepare("SELECT scene_id, MAX(created_at) FROM scene_snapshots GROUP BY scene_id")?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?
        .collect::<rusqlite::Result<HashMap<_, _>>>()?;
    Ok(rows)
}

/// Replaces every mention of the scene in one transaction.
pub fn replace_mentions(
    conn: &Connection,
    scene_id: &str,
    mentions: &[MentionInput],
) -> Result<()> {
    let tx = begin_write(conn)?;
    write_mentions(&tx, scene_id, mentions)?;
    tx.commit()?;
    Ok(())
}

/// Replaces a scene's mention rows. The caller holds the write transaction.
pub(super) fn write_mentions(conn: &Connection, scene_id: &str, mentions: &[MentionInput]) -> Result<()> {
    if kind_of(conn, scene_id)? != NodeKind::Scene {
        return Err(DbError::Invalid("mentions belong to scenes".into()));
    }
    conn.execute("DELETE FROM mentions WHERE scene_id = ?1", [scene_id])?;
    for m in mentions {
        conn.execute(
            "INSERT INTO mentions (id, scene_id, entry_id, alias_id, position)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![new_id(), scene_id, m.entry_id, m.alias_id, m.position],
        )?;
    }
    Ok(())
}

/// The rows the editor writes for a stored text: one per token that names an entry, positioned by code point. Stray
/// markers are not counted, as the editor strips them. Mirrors `mentionRows` in `SceneEditor.vue`.
pub(super) fn mention_rows(text: &str) -> Vec<MentionInput> {
    let mut rows = Vec::new();
    let mut offset = 0;
    for segment in segments(text) {
        match segment {
            Segment::Text(run) => {
                offset += run.chars().filter(|c| *c != OPEN && *c != CLOSE).count() as i64;
            }
            Segment::Token(token) => {
                let named = match &token {
                    TokenRef::Entry { entry_id } => Some((entry_id, None)),
                    TokenRef::RelationTarget { holder_id, .. } => Some((holder_id, None)),
                    TokenRef::Alias { holder_id, alias_value_id } => Some((holder_id, Some(alias_value_id.clone()))),
                    TokenRef::RelationKind { .. } | TokenRef::Slot { .. } => None,
                };
                if let Some((entry_id, alias_id)) = named {
                    rows.push(MentionInput { entry_id: entry_id.clone(), alias_id, position: offset });
                }
                offset += token.format().chars().count() as i64;
            }
        }
    }
    rows
}

/// Names are the effective ones: a group entry shows the project's name override when it has one.
pub fn scene_appearances(conn: &Connection, scene_id: &str) -> Result<Vec<Appearance>> {
    let entries = entries_sql(files(conn)?);
    let mut stmt = conn.prepare(&format!(
        "SELECT m.entry_id, COUNT(*) AS c, e.name, e.type_id FROM mentions m
         LEFT JOIN ({entries}) e ON e.id = m.entry_id
         WHERE m.scene_id = ?1
         GROUP BY m.entry_id, e.name, e.type_id ORDER BY c DESC, m.entry_id"
    ))?;
    let rows = stmt
        .query_map([scene_id], |r| {
            Ok(Appearance {
                entry_id: r.get(0)?,
                count: r.get(1)?,
                name: r.get(2)?,
                type_id: r.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<Appearance>>>()?;
    Ok(rows)
}

/// Rank of each scene in manuscript order, the order `list_tree` returns them in.
fn scene_ranks(tree: &[Node]) -> HashMap<&str, usize> {
    tree.iter()
        .filter(|n| n.kind == NodeKind::Scene)
        .enumerate()
        .map(|(rank, n)| (n.id.as_str(), rank))
        .collect()
}

/// Scenes that mention the entry, in manuscript order.
pub fn scenes_mentioning(conn: &Connection, entry_id: &str) -> Result<Vec<String>> {
    let mut stmt = conn.prepare("SELECT DISTINCT scene_id FROM mentions WHERE entry_id = ?1")?;
    let mut ids = stmt
        .query_map([entry_id], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<String>>>()?;
    let tree = list_tree(conn)?;
    let ranks = scene_ranks(&tree);
    ids.sort_by_key(|id| ranks.get(id.as_str()).copied().unwrap_or(usize::MAX));
    Ok(ids)
}

/// Titles from the top ancestor down to the node itself.
fn title_path(by_id: &HashMap<&str, &Node>, id: &str) -> Vec<String> {
    let mut path = Vec::new();
    let mut cursor = by_id.get(id).copied();
    while let Some(node) = cursor {
        path.push(node.title.clone());
        cursor = node
            .parent_id
            .as_deref()
            .and_then(|p| by_id.get(p).copied());
    }
    path.reverse();
    path
}

/// The first mention of each entry in manuscript order, or only `entry_id`'s when given.
fn first_appearances(
    conn: &Connection,
    entry_id: Option<&str>,
) -> Result<HashMap<String, FirstAppearance>> {
    let tree = list_tree(conn)?;
    let ranks = scene_ranks(&tree);
    let by_id: HashMap<&str, &Node> = tree.iter().map(|n| (n.id.as_str(), n)).collect();
    let mut stmt = conn.prepare(
        "SELECT scene_id, entry_id, MIN(position) FROM mentions
         WHERE ?1 IS NULL OR entry_id = ?1 GROUP BY scene_id, entry_id",
    )?;
    let mut rows = stmt
        .query_map([entry_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<(String, String, i64)>>>()?;
    rows.sort_by_key(|(scene, _, position)| {
        let rank = ranks.get(scene.as_str()).copied().unwrap_or(usize::MAX);
        (rank, *position)
    });

    let mut first = HashMap::new();
    for (scene_id, entry, index) in rows {
        if first.contains_key(&entry) {
            continue;
        }
        let path = title_path(&by_id, &scene_id);
        first.insert(
            entry,
            FirstAppearance {
                scene_id,
                path,
                index,
            },
        );
    }
    Ok(first)
}

/// Where the entry first appears, or None when no scene mentions it.
pub fn entry_first_appearance(conn: &Connection, entry_id: &str) -> Result<Option<FirstAppearance>> {
    Ok(first_appearances(conn, Some(entry_id))?.remove(entry_id))
}

/// The first appearance of every entry that a scene mentions.
pub fn entries_first_appearance(conn: &Connection) -> Result<HashMap<String, FirstAppearance>> {
    first_appearances(conn, None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::create_project;
    use std::fmt::Debug;
    use tempfile::TempDir;

    #[test]
    fn a_slot_link_is_no_appearance() {
        use crate::db::mention_token::TokenRef;
        let slot = TokenRef::Slot { entry_id: "e1".into(), slot_id: "s1".into() }.format();
        let entry = TokenRef::Entry { entry_id: "e1".into() }.format();
        let rows = mention_rows(&format!("{slot}x{entry}"));
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].position, slot.chars().count() as i64 + 1);
    }

    fn project() -> (TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        (dir, conn)
    }

    fn invalid<T: Debug>(r: Result<T>) {
        assert!(matches!(&r, Err(DbError::Invalid(_))), "{r:?}");
    }

    fn not_found<T: Debug>(r: Result<T>) {
        assert!(matches!(&r, Err(DbError::NotFound(_))), "{r:?}");
    }

    fn mention(entry: &str, alias: Option<&str>, position: i64) -> MentionInput {
        MentionInput {
            entry_id: entry.into(),
            alias_id: alias.map(Into::into),
            position,
        }
    }

    fn titles(nodes: &[Node]) -> Vec<&str> {
        nodes.iter().map(|n| n.title.as_str()).collect()
    }

    #[test]
    fn create_and_get_each_kind() {
        let (_dir, conn) = project();
        let v = create_node(&conn, None, NodeKind::Volume, "Vol").unwrap();
        let c = create_node(&conn, Some(&v.id), NodeKind::Chapter, "Ch").unwrap();
        let s = create_node(&conn, Some(&c.id), NodeKind::Scene, "Sc").unwrap();
        assert_eq!(v.kind, NodeKind::Volume);
        assert_eq!(c.parent_id.as_deref(), Some(v.id.as_str()));
        assert_eq!(s.parent_id.as_deref(), Some(c.id.as_str()));
        assert_eq!(get_node(&conn, &s.id).unwrap(), s);
        assert_eq!(s.body_json, None);
        assert_eq!(s.word_count, 0);
    }

    #[test]
    fn chapter_without_volume_works() {
        let (_dir, conn) = project();
        let c = create_node(&conn, None, NodeKind::Chapter, "Loose").unwrap();
        assert_eq!(c.parent_id, None);
    }

    #[test]
    fn titles_are_trimmed_and_non_empty() {
        let (_dir, conn) = project();
        let c = create_node(&conn, None, NodeKind::Chapter, "  Ch  ").unwrap();
        assert_eq!(c.title, "Ch");
        invalid(create_node(&conn, None, NodeKind::Chapter, "   "));
        invalid(rename_node(&conn, &c.id, ""));
        rename_node(&conn, &c.id, " New ").unwrap();
        assert_eq!(get_node(&conn, &c.id).unwrap().title, "New");
    }

    #[test]
    fn hierarchy_violations_are_invalid() {
        let (_dir, conn) = project();
        let v = create_node(&conn, None, NodeKind::Volume, "V").unwrap();
        let c = create_node(&conn, None, NodeKind::Chapter, "C").unwrap();
        let s = create_node(&conn, Some(&c.id), NodeKind::Scene, "S").unwrap();

        invalid(create_node(&conn, Some(&v.id), NodeKind::Volume, "V2"));
        invalid(create_node(&conn, Some(&c.id), NodeKind::Volume, "V2"));
        invalid(create_node(&conn, Some(&s.id), NodeKind::Chapter, "C2"));
        invalid(create_node(&conn, Some(&v.id), NodeKind::Scene, "S2"));
        invalid(create_node(&conn, None, NodeKind::Scene, "S2"));
        invalid(create_node(&conn, Some(&s.id), NodeKind::Scene, "S2"));
        not_found(create_node(&conn, Some("missing"), NodeKind::Scene, "S2"));
        not_found(get_node(&conn, "missing"));
    }

    #[test]
    fn list_tree_is_depth_first_by_sort() {
        let (_dir, conn) = project();
        let v1 = create_node(&conn, None, NodeKind::Volume, "v1").unwrap();
        let v2 = create_node(&conn, None, NodeKind::Volume, "v2").unwrap();
        create_node(&conn, None, NodeKind::Chapter, "loose").unwrap();
        let c1 = create_node(&conn, Some(&v1.id), NodeKind::Chapter, "c1").unwrap();
        let s1 = create_node(&conn, Some(&c1.id), NodeKind::Scene, "s1").unwrap();
        let s2 = create_node(&conn, Some(&c1.id), NodeKind::Scene, "s2").unwrap();

        let tree = list_tree(&conn).unwrap();
        assert_eq!(titles(&tree), ["v1", "c1", "s1", "s2", "v2", "loose"]);
        let roots = list_children(&conn, None).unwrap();
        assert_eq!(titles(&roots), ["v1", "v2", "loose"]);
        let kids = list_children(&conn, Some(&c1.id)).unwrap();
        assert_eq!(
            kids,
            vec![
                get_node(&conn, &s1.id).unwrap(),
                get_node(&conn, &s2.id).unwrap()
            ]
        );
        assert_eq!(get_node(&conn, &v2.id).unwrap().sort, 1);
    }

    #[test]
    fn move_within_and_across_parents_renumbers_densely() {
        let (_dir, conn) = project();
        let v1 = create_node(&conn, None, NodeKind::Volume, "v1").unwrap();
        let v2 = create_node(&conn, None, NodeKind::Volume, "v2").unwrap();
        let c1 = create_node(&conn, Some(&v1.id), NodeKind::Chapter, "c1").unwrap();
        let c2 = create_node(&conn, Some(&v2.id), NodeKind::Chapter, "c2").unwrap();
        let s1 = create_node(&conn, Some(&c1.id), NodeKind::Scene, "s1").unwrap();
        let s2 = create_node(&conn, Some(&c1.id), NodeKind::Scene, "s2").unwrap();
        let s3 = create_node(&conn, Some(&c1.id), NodeKind::Scene, "s3").unwrap();

        move_node(&conn, &s1.id, Some(&c1.id), 2).unwrap();
        assert_eq!(
            titles(&list_children(&conn, Some(&c1.id)).unwrap()),
            ["s2", "s3", "s1"]
        );

        move_node(&conn, &s2.id, Some(&c2.id), 0).unwrap();
        let c1_kids = list_children(&conn, Some(&c1.id)).unwrap();
        assert_eq!(titles(&c1_kids), ["s3", "s1"]);
        assert_eq!(c1_kids.iter().map(|n| n.sort).collect::<Vec<_>>(), [0, 1]);
        let c2_kids = list_children(&conn, Some(&c2.id)).unwrap();
        assert_eq!(titles(&c2_kids), ["s2"]);
        assert_eq!(c2_kids[0].sort, 0);
        assert_eq!(get_node(&conn, &s3.id).unwrap().sort, 0);

        invalid(move_node(&conn, &c1.id, Some(&s1.id), 0));
        invalid(move_node(&conn, &s1.id, None, 0));
        assert_eq!(
            get_node(&conn, &s1.id).unwrap().parent_id,
            Some(c1.id.clone())
        );
    }

    #[test]
    fn move_under_descendant_is_rejected() {
        let (_dir, conn) = project();
        let v = create_node(&conn, None, NodeKind::Volume, "v").unwrap();
        let c = create_node(&conn, Some(&v.id), NodeKind::Chapter, "c").unwrap();
        let s = create_node(&conn, Some(&c.id), NodeKind::Scene, "s").unwrap();
        invalid(move_node(&conn, &v.id, Some(&s.id), 0));
        invalid(move_node(&conn, &c.id, Some(&c.id), 0));
        assert_eq!(
            get_node(&conn, &c.id).unwrap().parent_id,
            Some(v.id.clone())
        );
    }

    #[test]
    fn move_chapter_to_and_from_no_volume() {
        let (_dir, conn) = project();
        let v = create_node(&conn, None, NodeKind::Volume, "v").unwrap();
        let c = create_node(&conn, Some(&v.id), NodeKind::Chapter, "c").unwrap();
        move_node(&conn, &c.id, None, 1).unwrap();
        assert_eq!(get_node(&conn, &c.id).unwrap().parent_id, None);
        assert_eq!(titles(&list_children(&conn, None).unwrap()), ["v", "c"]);
        assert!(list_children(&conn, Some(&v.id)).unwrap().is_empty());
        move_node(&conn, &c.id, Some(&v.id), 0).unwrap();
        invalid(move_node(&conn, &v.id, Some(&c.id), 0));
    }

    #[test]
    fn delete_cascades_children_and_mentions() {
        let (_dir, conn) = project();
        let v = create_node(&conn, None, NodeKind::Volume, "v").unwrap();
        let c = create_node(&conn, Some(&v.id), NodeKind::Chapter, "c").unwrap();
        let s = create_node(&conn, Some(&c.id), NodeKind::Scene, "s").unwrap();
        replace_mentions(&conn, &s.id, &[mention("e1", None, 0)]).unwrap();

        delete_node(&conn, &v.id).unwrap();
        assert!(list_tree(&conn).unwrap().is_empty());
        let n: i64 = conn
            .query_row("SELECT count(*) FROM mentions", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
        not_found(delete_node(&conn, &v.id));
    }

    #[test]
    fn set_body_enforces_rules() {
        let (_dir, conn) = project();
        let c = create_node(&conn, None, NodeKind::Chapter, "c").unwrap();
        let s = create_node(&conn, Some(&c.id), NodeKind::Scene, "s").unwrap();

        invalid(set_body(&conn, &c.id, Some("{}"), 0, 0, Policy::default(), 0));
        invalid(set_body(&conn, &s.id, Some("{not json"), 0, 0, Policy::default(), 0));
        invalid(set_body(&conn, &s.id, Some("{}"), -1, 0, Policy::default(), 0));
        invalid(set_body(&conn, &s.id, Some("{}"), 5, 4, Policy::default(), 0));
        not_found(set_body(&conn, "missing", None, 0, 0, Policy::default(), 0));

        set_body(&conn, &s.id, Some(r#"{"type":"doc"}"#), 42, 50, Policy::default(), 0).unwrap();
        let got = get_node(&conn, &s.id).unwrap();
        assert_eq!(got.body_json.as_deref(), Some(r#"{"type":"doc"}"#));
        assert_eq!((got.word_count, got.word_count_all), (42, 50));
        set_body(&conn, &s.id, None, 0, 0, Policy::default(), 0).unwrap();
        assert_eq!(get_node(&conn, &s.id).unwrap().body_json, None);
    }

    fn wc(words: i64, all: i64) -> WordCounts {
        WordCounts { words, all }
    }

    #[test]
    fn word_counts_roll_up_both_numbers() {
        let (_dir, conn) = project();
        let v1 = create_node(&conn, None, NodeKind::Volume, "v1").unwrap();
        let v2 = create_node(&conn, None, NodeKind::Volume, "v2").unwrap();
        let c1 = create_node(&conn, Some(&v1.id), NodeKind::Chapter, "c1").unwrap();
        let c2 = create_node(&conn, Some(&v1.id), NodeKind::Chapter, "c2").unwrap();
        create_node(&conn, Some(&v2.id), NodeKind::Chapter, "empty").unwrap();
        let loose = create_node(&conn, None, NodeKind::Chapter, "loose").unwrap();
        let s1 = create_node(&conn, Some(&c1.id), NodeKind::Scene, "s1").unwrap();
        let s2 = create_node(&conn, Some(&c1.id), NodeKind::Scene, "s2").unwrap();
        let s3 = create_node(&conn, Some(&c2.id), NodeKind::Scene, "s3").unwrap();
        let s4 = create_node(&conn, Some(&loose.id), NodeKind::Scene, "s4").unwrap();
        set_body(&conn, &s1.id, None, 10, 12, Policy::default(), 0).unwrap();
        set_body(&conn, &s2.id, None, 5, 5, Policy::default(), 0).unwrap();
        set_body(&conn, &s3.id, None, 7, 9, Policy::default(), 0).unwrap();
        set_body(&conn, &s4.id, None, 3, 4, Policy::default(), 0).unwrap();

        assert_eq!(node_word_count(&conn, &s1.id).unwrap(), wc(10, 12));
        assert_eq!(node_word_count(&conn, &c1.id).unwrap(), wc(15, 17));
        assert_eq!(node_word_count(&conn, &v1.id).unwrap(), wc(22, 26));
        assert_eq!(node_word_count(&conn, &v2.id).unwrap(), wc(0, 0));
        assert_eq!(book_word_count(&conn).unwrap(), wc(25, 30));
        not_found(node_word_count(&conn, "missing"));

        let bulk = word_counts_by_node(&conn).unwrap();
        assert_eq!(bulk[&v1.id], wc(22, 26));
        assert_eq!(bulk[&c2.id], wc(7, 9));
        assert_eq!(bulk[&loose.id], wc(3, 4));
        assert_eq!(bulk.len(), 10);
    }

    #[test]
    fn rename_and_delete_missing_leave_the_tree_unchanged() {
        let (_dir, conn) = project();
        let c = create_node(&conn, None, NodeKind::Chapter, "c").unwrap();
        not_found(rename_node(&conn, "missing", "x"));
        not_found(delete_node(&conn, "missing"));
        assert_eq!(get_node(&conn, &c.id).unwrap().title, "c");
        rename_node(&conn, &c.id, "renamed").unwrap();
        delete_node(&conn, &c.id).unwrap();
        assert!(list_tree(&conn).unwrap().is_empty());
    }

    #[test]
    fn replace_mentions_replaces_and_is_atomic() {
        let (_dir, conn) = project();
        let c = create_node(&conn, None, NodeKind::Chapter, "c").unwrap();
        let s = create_node(&conn, Some(&c.id), NodeKind::Scene, "s").unwrap();
        replace_mentions(
            &conn,
            &s.id,
            &[mention("a", None, 0), mention("b", None, 1)],
        )
        .unwrap();
        replace_mentions(&conn, &s.id, &[mention("c", None, 0)]).unwrap();
        let got = scene_appearances(&conn, &s.id).unwrap();
        assert_eq!(
            got,
            vec![Appearance {
                entry_id: "c".into(),
                count: 1,
                name: None,
                type_id: None,
            }]
        );

        conn.execute_batch(
            "CREATE TRIGGER boom BEFORE INSERT ON mentions WHEN NEW.entry_id = 'boom'
             BEGIN SELECT RAISE(ABORT, 'boom'); END;",
        )
        .unwrap();
        let failed = replace_mentions(
            &conn,
            &s.id,
            &[mention("x", None, 0), mention("boom", None, 1)],
        );
        assert!(failed.is_err());
        assert_eq!(scene_appearances(&conn, &s.id).unwrap(), got);

        let c2 = create_node(&conn, None, NodeKind::Chapter, "c2").unwrap();
        invalid(replace_mentions(&conn, &c2.id, &[mention("x", None, 0)]));
        assert_eq!(scene_appearances(&conn, &s.id).unwrap(), got);
    }

    #[test]
    fn scene_appearances_count_and_order() {
        let (_dir, conn) = project();
        let c = create_node(&conn, None, NodeKind::Chapter, "c").unwrap();
        let s = create_node(&conn, Some(&c.id), NodeKind::Scene, "s").unwrap();
        let input = [
            mention("e3", None, 0),
            mention("e1", None, 1),
            mention("e1", None, 2),
            mention("e4", None, 3),
            mention("e1", Some("alias"), 4),
            mention("e3", None, 5),
            mention("e2", None, 6),
        ];
        replace_mentions(&conn, &s.id, &input).unwrap();
        let got = scene_appearances(&conn, &s.id).unwrap();
        let pairs: Vec<(&str, i64)> = got.iter().map(|a| (a.entry_id.as_str(), a.count)).collect();
        assert_eq!(pairs, [("e1", 3), ("e3", 2), ("e2", 1), ("e4", 1)]);
        assert!(scene_appearances(&conn, "none").unwrap().is_empty());
    }

    #[test]
    fn scenes_mentioning_lists_distinct_scenes() {
        let (_dir, conn) = project();
        let c = create_node(&conn, None, NodeKind::Chapter, "c").unwrap();
        let s1 = create_node(&conn, Some(&c.id), NodeKind::Scene, "s1").unwrap();
        let s2 = create_node(&conn, Some(&c.id), NodeKind::Scene, "s2").unwrap();
        let s3 = create_node(&conn, Some(&c.id), NodeKind::Scene, "s3").unwrap();
        replace_mentions(
            &conn,
            &s1.id,
            &[mention("e1", None, 0), mention("e1", None, 1)],
        )
        .unwrap();
        replace_mentions(&conn, &s2.id, &[mention("e1", None, 0)]).unwrap();
        replace_mentions(&conn, &s3.id, &[mention("e2", None, 0)]).unwrap();

        assert_eq!(
            scenes_mentioning(&conn, "e1").unwrap(),
            vec![s1.id.clone(), s2.id.clone()]
        );
        assert!(scenes_mentioning(&conn, "none").unwrap().is_empty());
    }

    /// Ids are chosen so that id order is the reverse of manuscript order.
    #[test]
    fn scenes_mentioning_follows_manuscript_order_not_ids() {
        let (_dir, conn) = project();
        conn.execute_batch(
            "INSERT INTO manuscript_nodes (id, parent_id, kind, title, sort) VALUES
               ('v', NULL, 'volume', 'V', 0),
               ('c1', 'v', 'chapter', 'C1', 0),
               ('c2', 'v', 'chapter', 'C2', 1),
               ('z', 'c1', 'scene', 'First', 0),
               ('a', 'c2', 'scene', 'Second', 0);",
        )
        .unwrap();
        replace_mentions(&conn, "a", &[mention("e1", None, 0)]).unwrap();
        replace_mentions(&conn, "z", &[mention("e1", None, 0)]).unwrap();
        assert_eq!(scenes_mentioning(&conn, "e1").unwrap(), ["z", "a"]);
    }

    #[test]
    fn first_appearance_is_first_scene_in_manuscript_order() {
        let (_dir, conn) = project();
        conn.execute_batch(
            "INSERT INTO manuscript_nodes (id, parent_id, kind, title, sort) VALUES
               ('v', NULL, 'volume', 'Vol', 0),
               ('c1', 'v', 'chapter', 'Ch1', 0),
               ('c2', 'v', 'chapter', 'Ch2', 1),
               ('z', 'c1', 'scene', 'First', 0),
               ('a', 'c2', 'scene', 'Second', 0);",
        )
        .unwrap();
        assert_eq!(entry_first_appearance(&conn, "e1").unwrap(), None);
        replace_mentions(
            &conn,
            "a",
            &[mention("e1", None, 5), mention("e1", None, 2), mention("e2", None, 7)],
        )
        .unwrap();
        let only_a = FirstAppearance {
            scene_id: "a".into(),
            path: vec!["Vol".into(), "Ch2".into(), "Second".into()],
            index: 2,
        };
        assert_eq!(entry_first_appearance(&conn, "e1").unwrap(), Some(only_a.clone()));

        replace_mentions(&conn, "z", &[mention("e1", None, 9), mention("e1", None, 4)]).unwrap();
        let first = FirstAppearance {
            scene_id: "z".into(),
            path: vec!["Vol".into(), "Ch1".into(), "First".into()],
            index: 4,
        };
        assert_eq!(entry_first_appearance(&conn, "e1").unwrap(), Some(first.clone()));

        let all = entries_first_appearance(&conn).unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all["e1"], first);
        assert_eq!(all["e2"].scene_id, "a");
        assert_eq!(all["e2"].index, 7);

        delete_node(&conn, "z").unwrap();
        assert_eq!(entry_first_appearance(&conn, "e1").unwrap(), Some(only_a));
        delete_node(&conn, "a").unwrap();
        assert_eq!(entry_first_appearance(&conn, "e1").unwrap(), None);
        assert!(entries_first_appearance(&conn).unwrap().is_empty());
    }

    #[test]
    fn appearances_carry_entry_name_and_type() {
        let (_dir, conn) = project();
        let c = create_node(&conn, None, NodeKind::Chapter, "c").unwrap();
        let s = create_node(&conn, Some(&c.id), NodeKind::Scene, "s").unwrap();
        conn.execute_batch(
            "INSERT INTO entries (id, type_id, name, created_at, updated_at)
               VALUES ('e1', 'person', 'Alice', 0, 0);",
        )
        .unwrap();
        replace_mentions(&conn, &s.id, &[mention("e1", None, 0), mention("ghost", None, 1)]).unwrap();
        let got = scene_appearances(&conn, &s.id).unwrap();
        assert_eq!(
            got,
            vec![
                Appearance {
                    entry_id: "e1".into(),
                    count: 1,
                    name: Some("Alice".into()),
                    type_id: Some("person".into()),
                },
                Appearance {
                    entry_id: "ghost".into(),
                    count: 1,
                    name: None,
                    type_id: None,
                },
            ]
        );
    }

    #[test]
    fn null_alias_round_trips() {
        let (_dir, conn) = project();
        let c = create_node(&conn, None, NodeKind::Chapter, "c").unwrap();
        let s = create_node(&conn, Some(&c.id), NodeKind::Scene, "s").unwrap();
        replace_mentions(
            &conn,
            &s.id,
            &[mention("e1", None, 0), mention("e1", Some("a1"), 1)],
        )
        .unwrap();
        let mut stmt = conn
            .prepare("SELECT alias_id FROM mentions WHERE scene_id = ?1 ORDER BY position")
            .unwrap();
        let aliases: Vec<Option<String>> = stmt
            .query_map([&s.id], |r| r.get(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(aliases, vec![None, Some("a1".to_string())]);
    }
}
