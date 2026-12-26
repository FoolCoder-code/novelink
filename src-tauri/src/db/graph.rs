//! Relations graph read model and cached node positions.
//! Positions sit in the file the window writes to. A project keeps its group entries' positions in the project file.

use std::collections::HashSet;
use std::hash::{DefaultHasher, Hash, Hasher};

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use super::effective_entries::EntrySource;
use super::event_entries::{event_ties, event_type_ids};
use super::open::{DbError, Result};
use super::tx::begin_write;
use super::visible::{Which, entry_rows, existing_entries, files, relation_rows};

/// Largest positions batch one call accepts.
pub const MAX_POSITIONS: usize = 20_000;
/// Positions are layout units around the origin. Larger values are rejected.
const MAX_COORD: f64 = 1.0e6;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub id: String,
    pub name: String,
    pub handle: String,
    pub type_id: String,
    pub source: EntrySource,
    /// Entries have no image field yet, so this is always false.
    pub has_image: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub id: String,
    pub source_id: String,
    pub target_id: String,
    pub kind: String,
    pub bidirectional: bool,
    /// False when the relation's alias values are hidden. The graph hides such edges by default.
    pub aliases_enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphData {
    /// Changes when the node or edge set changes. Equal versions mean the cache is still valid.
    pub version: String,
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphPosition {
    pub entry_id: String,
    pub x: f64,
    pub y: f64,
    pub pinned: bool,
}

/// An event is tied to its participants and its place. One without any tie or relation stays out, or a
/// long timeline would flood the graph with isolated nodes.
fn nodes_and_edges(conn: &Connection) -> Result<(Vec<GraphNode>, Vec<GraphEdge>)> {
    let ties = event_ties(conn)?.into_iter().map(|t| GraphEdge {
        id: format!("{}:{}:{}", t.event_id, t.field, t.target_id),
        source_id: t.event_id,
        target_id: t.target_id,
        kind: t.field,
        bidirectional: false,
        aliases_enabled: true,
    });
    let relations = relation_rows(conn, None)?.into_iter().map(|r| GraphEdge {
        id: r.id,
        source_id: r.source_entry_id,
        target_id: r.target_entry_id,
        kind: r.kind,
        bidirectional: r.bidirectional,
        aliases_enabled: r.aliases_enabled,
    });
    let edges: Vec<GraphEdge> = relations.chain(ties).collect();
    let tied: HashSet<&String> = edges.iter().flat_map(|e| [&e.source_id, &e.target_id]).collect();
    let events = event_type_ids(conn)?;
    let nodes = entry_rows(conn, Which::All)?
        .into_iter()
        .filter(|e| !events.contains(&e.type_id) || tied.contains(&e.id))
        .map(|e| GraphNode {
            id: e.id,
            name: e.name,
            handle: e.handle,
            type_id: e.type_id,
            source: e.source,
            has_image: false,
        })
        .collect();
    Ok((nodes, edges))
}

/// Counts and max stamps per file, in one statement. The project file also counts overrides.
fn version(conn: &Connection, schemas: &[&str]) -> Result<String> {
    let parts: Vec<String> = schemas
        .iter()
        .map(|s| {
            let extra = if *s == "main" && schemas.len() > 1 {
                " || ',' || (SELECT COUNT(*) FROM main.entry_value_overrides)
                  || ',' || (SELECT COALESCE(group_concat(group_entry_id || '=' || name, ','), '')
                             FROM main.entry_name_overrides)
                  || ',' || (SELECT COALESCE(group_concat(group_entry_id, ','), '') FROM main.inherited_entries)
                  || ',' || (SELECT COALESCE(group_concat(group_relation_id || '=' || deleted || ':'
                             || COALESCE(kind, '') || ':' || COALESCE(bidirectional, '') || ':'
                             || COALESCE(alias_disabled, ''), ','), '')
                             FROM main.relation_overrides)
                  || ',' || (SELECT COALESCE(group_concat(group_alias_id || '=' || deleted || ':'
                             || COALESCE(text, ''), ','), '') FROM main.relation_alias_overrides)
                  || ',' || (SELECT COALESCE(group_concat(id || '=' || group_relation_id || ':' || side
                             || ':' || text || ':' || sort, ','), '') FROM main.relation_alias_additions)"
            } else {
                ""
            };
            format!(
                "('{s}:' || (SELECT COUNT(*) FROM {s}.entries)
                  || ',' || (SELECT COALESCE(MAX(updated_at), 0) FROM {s}.entries)
                  || ',' || (SELECT COUNT(*) FROM {s}.relations)
                  || ',' || (SELECT COALESCE(MAX(rowid), 0) FROM {s}.relations)
                  || ',' || (SELECT COALESCE(SUM(bidirectional), 0) FROM {s}.relations)
                  || ',' || (SELECT COALESCE(SUM(LENGTH(kind)), 0) FROM {s}.relations)
                  || ',' || (SELECT COALESCE(SUM(alias_disabled), 0) FROM {s}.relations){extra})"
            )
        })
        .collect();
    Ok(
        conn.query_row(&format!("SELECT {}", parts.join(" || ';' || ")), [], |r| {
            r.get(0)
        })?,
    )
}

/// Nodes, edges and version for the session.
pub fn graph_data(conn: &Connection) -> Result<GraphData> {
    let (nodes, edges) = nodes_and_edges(conn)?;
    // The ties of events are field values, which the counts do not see.
    let mut ids = DefaultHasher::new();
    edges.iter().for_each(|e| e.id.hash(&mut ids));
    let version = format!("{};{:x}", version(conn, files(conn)?)?, ids.finish());
    Ok(GraphData { version, nodes, edges })
}

pub fn positions_all(conn: &Connection) -> Result<Vec<GraphPosition>> {
    let mut stmt =
        conn.prepare("SELECT entry_id, x, y, pinned FROM graph_positions ORDER BY entry_id")?;
    let rows = stmt.query_map([], |r| {
        Ok(GraphPosition {
            entry_id: r.get(0)?,
            x: r.get(1)?,
            y: r.get(2)?,
            pinned: r.get(3)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn check_position(p: &GraphPosition) -> Result<()> {
    let in_range = |v: f64| v.is_finite() && v.abs() <= MAX_COORD;
    if in_range(p.x) && in_range(p.y) {
        Ok(())
    } else {
        Err(DbError::Invalid(format!(
            "position of {} is out of range",
            p.entry_id
        )))
    }
}

/// Upserts a batch in one write transaction. Every entry must be visible in this session.
pub fn positions_set(conn: &Connection, positions: &[GraphPosition]) -> Result<()> {
    if positions.len() > MAX_POSITIONS {
        return Err(DbError::Invalid(format!(
            "more than {MAX_POSITIONS} positions"
        )));
    }
    let tx = begin_write(conn)?;
    let ids: Vec<String> = positions.iter().map(|p| p.entry_id.clone()).collect();
    let visible = existing_entries(&tx, &ids)?;
    for p in positions {
        check_position(p)?;
        if !visible.contains(&p.entry_id) {
            return Err(DbError::NotFound(format!("entry {}", p.entry_id)));
        }
        tx.execute(
            "INSERT INTO graph_positions (entry_id, x, y, pinned) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(entry_id) DO UPDATE SET x = excluded.x, y = excluded.y, pinned = excluded.pinned",
            params![p.entry_id, p.x, p.y, p.pinned],
        )?;
    }
    tx.commit()?;
    Ok(())
}

pub fn positions_clear(conn: &Connection) -> Result<()> {
    let tx = begin_write(conn)?;
    tx.execute("DELETE FROM graph_positions", [])?;
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::effective_entries::set_override;
    use crate::db::entries::delete_entry;
    use crate::db::{create_group, create_project, meta_get, open_group, open_project};
    use std::path::{Path, PathBuf};

    fn pos(id: &str, x: f64, y: f64) -> GraphPosition {
        GraphPosition {
            entry_id: id.into(),
            x,
            y,
            pinned: false,
        }
    }

    /// Group `g` has entries g1, g2 and relation rg1 (g1 -> g2). Project `p` has p1, p2, relation r1 (p1 -> g1, two-way).
    /// g1 is overridden by the project. Returns the open project and the group path.
    fn project_with_group(dir: &Path) -> (Connection, PathBuf) {
        let gpath = dir.join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        g.execute_batch(
            "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('g1', 'gt', 1, 1), ('g2', 'gt', 2, 2);
             INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('rg1', 'g1', 'g2', 'knows', 3);",
        )
        .unwrap();
        drop(g);
        let ppath = dir.join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();
        conn.execute_batch(
            "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('p1', 'ot', 0, 0), ('p2', 'ot', 0, 0);
             INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at, bidirectional) VALUES ('r1', 'p1', 'g1', 'friend', 4, 1);",
        )
        .unwrap();
        set_override(&conn, "g1", "s1", "\"x\"").unwrap();
        (conn, gpath)
    }

    fn node<'a>(data: &'a GraphData, id: &str) -> &'a GraphNode {
        data.nodes.iter().find(|n| n.id == id).unwrap()
    }

    #[test]
    fn project_window_lists_own_and_group_nodes_with_sources() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        let data = graph_data(&conn).unwrap();
        assert_eq!(data.nodes.len(), 4);
        assert_eq!(node(&data, "p1").source, EntrySource::Own);
        assert_eq!(node(&data, "g1").source, EntrySource::Overridden);
        assert_eq!(node(&data, "g2").source, EntrySource::Group);
        assert!(!node(&data, "g2").has_image);
        assert_eq!(data.edges.len(), 2);
        let r1 = data.edges.iter().find(|e| e.id == "r1").unwrap();
        assert!(r1.bidirectional);
        assert_eq!((r1.source_id.as_str(), r1.target_id.as_str()), ("p1", "g1"));
        let rg1 = data.edges.iter().find(|e| e.id == "rg1").unwrap();
        assert!(!rg1.bidirectional);
        assert_eq!(rg1.kind, "knows");
    }

    #[test]
    fn events_show_tied_through_their_relation_fields() {
        use crate::db::event_entries::{create_event, fields, EventInput};
        use crate::db::types::create_type;
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        crate::db::types::ensure_event_type(&conn).unwrap();
        let kind = create_type(&conn, "角色", "entity-character", "circle").unwrap().id;
        let entry = |name: &str| crate::db::entries::create_entry(&conn, &kind, Some(name)).unwrap().id;
        let (ann, pier) = (entry("ann"), entry("pier"));
        let input = |title: &str| EventInput {
            title: title.into(),
            lane_id: None,
            ruleset_id: Some("gregorian".into()),
            start: None,
            end: None,
            precision: None,
            scene_id: None,
            image: None,
        };
        // Fields the author made: the graph names each tie by its field.
        let people = fields::relation(&conn, "見證者", true);
        let place = fields::relation(&conn, "地點", false);
        let storm = create_event(&conn, &input("storm")).unwrap().id;
        let lone = create_event(&conn, &input("lone")).unwrap().id;
        fields::write(&conn, &storm, &people, &format!(r#"["{ann}","{ann}"]"#));
        fields::write(&conn, &storm, &place, &format!(r#""{pier}""#));
        let data = graph_data(&conn).unwrap();
        assert!(data.nodes.iter().any(|n| n.id == storm) && data.nodes.iter().all(|n| n.id != lone));
        let mut ties: Vec<_> = data.edges.iter().map(|e| (e.source_id.as_str(), e.target_id.as_str(), e.kind.as_str())).collect();
        ties.sort();
        let mut expected = vec![(storm.as_str(), ann.as_str(), "見證者"), (storm.as_str(), pier.as_str(), "地點")];
        expected.sort();
        assert_eq!(ties, expected);
        fields::write(&conn, &lone, &place, &format!(r#""{pier}""#));
        crate::db::entries::touch_entry(&conn, &lone).unwrap();
        let after = graph_data(&conn).unwrap();
        assert_ne!(after.version, data.version);
        assert!(after.nodes.iter().any(|n| n.id == lone));
        // Renaming or deleting a field changes the ties, so a cached graph is redrawn.
        crate::db::types::update_slot(&conn, &place, "場所", false, false, Some(r#"{"targetTypeId":null,"multiple":false}"#)).unwrap();
        let renamed = graph_data(&conn).unwrap();
        assert_ne!(renamed.version, after.version);
        assert!(renamed.edges.iter().any(|e| e.kind == "場所"));
        crate::db::types::delete_slot(&conn, &place).unwrap();
        let deleted = graph_data(&conn).unwrap();
        assert_ne!(deleted.version, renamed.version);
        assert!(deleted.nodes.iter().all(|n| n.id != lone));
        positions_set(&conn, &[pos(&storm, 1.0, 1.0)]).unwrap();
    }

    #[test]
    fn group_window_lists_only_group_entries() {
        let dir = tempfile::tempdir().unwrap();
        let (_conn, gpath) = project_with_group(dir.path());
        let group = open_group(&gpath).unwrap();
        let data = graph_data(&group).unwrap();
        assert_eq!(data.nodes.len(), 2);
        assert!(data.nodes.iter().all(|n| n.source == EntrySource::Own));
        assert_eq!(data.edges.len(), 1);
    }

    #[test]
    fn version_changes_after_a_relation_write() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        let before = graph_data(&conn).unwrap().version;
        assert_eq!(graph_data(&conn).unwrap().version, before);
        conn.execute(
            "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r2', 'p2', 'p1', 'k', 5)",
            [],
        )
        .unwrap();
        assert_ne!(graph_data(&conn).unwrap().version, before);
    }

    #[test]
    fn positions_upsert_get_and_clear() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        positions_set(&conn, &[pos("p1", 1.0, 2.0), pos("g2", -3.5, 4.0)]).unwrap();
        positions_set(
            &conn,
            &[GraphPosition {
                pinned: true,
                ..pos("p1", 9.0, 8.0)
            }],
        )
        .unwrap();
        let rows = positions_all(&conn).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(
            rows[0],
            GraphPosition {
                entry_id: "g2".into(),
                x: -3.5,
                y: 4.0,
                pinned: false
            }
        );
        assert_eq!(
            rows[1],
            GraphPosition {
                entry_id: "p1".into(),
                x: 9.0,
                y: 8.0,
                pinned: true
            }
        );
        positions_clear(&conn).unwrap();
        assert!(positions_all(&conn).unwrap().is_empty());
    }

    #[test]
    fn positions_reject_unknown_entries_and_bad_numbers_atomically() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        let unknown = positions_set(&conn, &[pos("p1", 1.0, 1.0), pos("nope", 0.0, 0.0)]);
        assert!(matches!(unknown, Err(DbError::NotFound(_))));
        let nan = positions_set(&conn, &[pos("p1", f64::NAN, 0.0)]);
        assert!(matches!(nan, Err(DbError::Invalid(_))));
        let huge = positions_set(&conn, &[pos("p1", 2.0e6, 0.0)]);
        assert!(matches!(huge, Err(DbError::Invalid(_))));
        assert!(positions_all(&conn).unwrap().is_empty());
    }

    #[test]
    fn positions_reject_oversized_batches() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        let batch = vec![pos("p1", 0.0, 0.0); MAX_POSITIONS + 1];
        assert!(matches!(
            positions_set(&conn, &batch),
            Err(DbError::Invalid(_))
        ));
    }

    #[test]
    fn project_positions_never_touch_the_group_file() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, gpath) = project_with_group(dir.path());
        let group_bytes = std::fs::read(&gpath).unwrap();
        positions_set(&conn, &[pos("p1", 1.0, 1.0), pos("g2", 2.0, 2.0)]).unwrap();
        assert_eq!(positions_all(&conn).unwrap().len(), 2);
        drop(conn);
        assert_eq!(std::fs::read(&gpath).unwrap(), group_bytes);
        let group = open_group(&gpath).unwrap();
        let rows: i64 = group
            .query_row("SELECT count(*) FROM graph_positions", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 0);
    }

    #[test]
    fn deleting_an_own_entry_drops_its_position() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        positions_set(&conn, &[pos("p1", 1.0, 1.0), pos("p2", 2.0, 2.0)]).unwrap();
        delete_entry(&conn, "p1").unwrap();
        let rows = positions_all(&conn).unwrap();
        assert_eq!(
            rows.iter().map(|r| r.entry_id.as_str()).collect::<Vec<_>>(),
            ["p2"]
        );
    }

    #[test]
    fn edges_carry_the_alias_switch_and_version_follows_it() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        assert!(graph_data(&conn).unwrap().edges.iter().all(|e| e.aliases_enabled));
        crate::db::relation_overlay::inherit(&conn, "g1").unwrap();
        let inherited = graph_data(&conn).unwrap().version;
        crate::db::relation_overlay::set_aliases_enabled(&conn, "g2", "rg1", false).unwrap();
        let data = graph_data(&conn).unwrap();
        assert!(!data.edges.iter().find(|e| e.id == "rg1").unwrap().aliases_enabled);
        assert_ne!(data.version, inherited);
        let before = data.version;
        crate::db::relations::set_relation_aliases_enabled(&conn, "p1", "r1", false).unwrap();
        let data = graph_data(&conn).unwrap();
        assert!(!data.edges.iter().find(|e| e.id == "r1").unwrap().aliases_enabled);
        assert_ne!(data.version, before);
    }

    #[test]
    fn edges_and_version_follow_the_overlay() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _) = project_with_group(dir.path());
        let before = graph_data(&conn).unwrap().version;
        crate::db::relation_overlay::inherit(&conn, "g1").unwrap();
        let inherited = graph_data(&conn).unwrap().version;
        assert_ne!(inherited, before);
        crate::db::relation_overlay::update_kind(&conn, "rg1", "rival").unwrap();
        let data = graph_data(&conn).unwrap();
        assert_eq!(
            data.edges.iter().find(|e| e.id == "rg1").unwrap().kind,
            "rival"
        );
        assert_ne!(data.version, inherited);
        crate::db::relation_overlay::delete(&conn, "rg1").unwrap();
        assert!(
            graph_data(&conn)
                .unwrap()
                .edges
                .iter()
                .all(|e| e.id != "rg1")
        );
    }
}
