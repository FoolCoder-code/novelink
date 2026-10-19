//! Lane placement of event entries. A group file keeps the default lane of its events. A project
//! keeps the lanes of its own events, and its overrides of group events, where NULL means no lane.
//! A lane that no longer exists reads as no lane.

use rusqlite::{Connection, OptionalExtension, params};

use super::effective_entries::group_available;
use super::open::{DbError, Result};

/// True when the lane is one of the file's own lanes or, in a project, one of the group's.
pub(crate) fn lane_exists(conn: &Connection, lane_id: &str) -> Result<bool> {
    let own: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM main.lanes WHERE id = ?1)",
        [lane_id],
        |r| r.get(0),
    )?;
    if own || !group_available(conn)? {
        return Ok(own);
    }
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM grp.lanes WHERE id = ?1)",
        [lane_id],
        |r| r.get(0),
    )?)
}

pub(crate) fn ensure_lane(conn: &Connection, lane_id: &str) -> Result<()> {
    if lane_exists(conn, lane_id)? {
        Ok(())
    } else {
        Err(DbError::NotFound(format!("lane {lane_id}")))
    }
}

/// Only projects have the override table. A group file has no overrides.
pub(crate) fn has_overrides(conn: &Connection) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'event_placement_overrides')",
        [],
        |r| r.get(0),
    )?)
}

/// Sets the lane of an own event entry, or removes its placement with `None`. Caller owns the transaction.
pub fn set_placement(tx: &Connection, entry_id: &str, lane_id: Option<&str>) -> Result<()> {
    let own: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM main.entries WHERE id = ?1)",
        [entry_id],
        |r| r.get(0),
    )?;
    if !own {
        return Err(DbError::NotFound(format!("entry {entry_id}")));
    }
    match lane_id {
        Some(lane) => {
            ensure_lane(tx, lane)?;
            tx.execute(
                "INSERT INTO main.event_placements (entry_id, lane_id) VALUES (?1, ?2)
                 ON CONFLICT(entry_id) DO UPDATE SET lane_id = excluded.lane_id",
                params![entry_id, lane],
            )?;
        }
        None => {
            tx.execute("DELETE FROM main.event_placements WHERE entry_id = ?1", [entry_id])?;
        }
    }
    Ok(())
}

/// Sets a project's lane for a group event. `None` puts the event on no lane, even if the group has one.
/// Caller owns the transaction.
pub fn set_placement_override(
    tx: &Connection,
    group_entry_id: &str,
    lane_id: Option<&str>,
) -> Result<()> {
    let in_group: bool = group_available(tx)?
        && tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM grp.entries WHERE id = ?1)",
            [group_entry_id],
            |r| r.get(0),
        )?;
    if !in_group {
        return Err(DbError::NotFound(format!("group entry {group_entry_id}")));
    }
    if let Some(lane) = lane_id {
        ensure_lane(tx, lane)?;
    }
    tx.execute(
        "INSERT INTO main.event_placement_overrides (group_entry_id, lane_id) VALUES (?1, ?2)
         ON CONFLICT(group_entry_id) DO UPDATE SET lane_id = excluded.lane_id",
        params![group_entry_id, lane_id],
    )?;
    Ok(())
}

/// Removes a project's override, so the group's lane applies again. Caller owns the transaction.
pub fn clear_placement_override(tx: &Connection, group_entry_id: &str) -> Result<()> {
    tx.execute(
        "DELETE FROM main.event_placement_overrides WHERE group_entry_id = ?1",
        [group_entry_id],
    )?;
    Ok(())
}

fn own_or_group_placement(conn: &Connection, entry_id: &str) -> Result<Option<String>> {
    let own: Option<String> = conn
        .query_row(
            "SELECT lane_id FROM main.event_placements WHERE entry_id = ?1",
            [entry_id],
            |r| r.get(0),
        )
        .optional()?;
    if own.is_some() || !group_available(conn)? {
        return Ok(own);
    }
    Ok(conn
        .query_row(
            "SELECT lane_id FROM grp.event_placements WHERE entry_id = ?1",
            [entry_id],
            |r| r.get(0),
        )
        .optional()?)
}

/// The lane an event shows on: the project's override if it has one, else the entry's own lane,
/// else the group's default. `None` is no lane, including a lane that no longer exists.
pub fn effective_placement(conn: &Connection, entry_id: &str) -> Result<Option<String>> {
    let lane = match has_overrides(conn)?.then(|| {
        conn.query_row(
            "SELECT lane_id FROM main.event_placement_overrides WHERE group_entry_id = ?1",
            [entry_id],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()
    }) {
        Some(row) => match row? {
            Some(overridden) => overridden,
            None => own_or_group_placement(conn, entry_id)?,
        },
        None => own_or_group_placement(conn, entry_id)?,
    };
    match lane {
        Some(lane) if lane_exists(conn, &lane)? => Ok(Some(lane)),
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::create_entry;
    use crate::db::events::create_lane;
    use crate::db::open::{create_group, create_project, meta_get, open_group, open_project};
    use crate::db::types::create_type;
    use std::path::Path;

    /// A group with event entry `g1` on lane `gl`, and a project attached to it with own entry `p1`
    /// on own lane `pl`. Returns the open project.
    fn project_with_group(dir: &Path) -> Connection {
        let gpath = dir.join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let t = create_type(&g, "事件", "entity-event", "rounded-square").unwrap();
        g.execute(
            "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('g1', ?1, 0, 0)",
            [&t.id],
        )
        .unwrap();
        create_lane(&g, "群組軌道", "circle", None, "gregorian").unwrap();
        let gl = g.query_row("SELECT id FROM lanes", [], |r| r.get::<_, String>(0)).unwrap();
        g.execute("INSERT INTO event_placements (entry_id, lane_id) VALUES ('g1', ?1)", [&gl])
            .unwrap();
        drop(g);
        let ppath = dir.join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (p, _) = open_project(&ppath).unwrap();
        let pl = create_lane(&p, "自有軌道", "circle", None, "gregorian").unwrap().id;
        p.execute("INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('p1', ?1, 0, 0)", [&t.id])
            .unwrap();
        set_placement(&p, "p1", Some(&pl)).unwrap();
        p
    }

    fn group_lane(conn: &Connection) -> String {
        conn.query_row("SELECT lane_id FROM grp.event_placements WHERE entry_id = 'g1'", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn group_file_places_its_own_events() {
        let dir = tempfile::tempdir().unwrap();
        let g = create_group(&dir.path().join("g.db"), "G").unwrap();
        let t = create_type(&g, "事件", "entity-event", "rounded-square").unwrap();
        let e = create_entry(&g, &t.id, Some("E")).unwrap().id;
        let lane = create_lane(&g, "L", "circle", None, "gregorian").unwrap().id;
        set_placement(&g, &e, Some(&lane)).unwrap();
        assert_eq!(effective_placement(&g, &e).unwrap(), Some(lane.clone()));
        set_placement(&g, &e, None).unwrap();
        assert_eq!(effective_placement(&g, &e).unwrap(), None);
        assert!(matches!(set_placement(&g, &e, Some("missing")), Err(DbError::NotFound(_))));
        assert!(matches!(set_placement(&g, "nobody", None), Err(DbError::NotFound(_))));
    }

    #[test]
    fn project_reads_own_then_group_default_then_override() {
        let dir = tempfile::tempdir().unwrap();
        let p = project_with_group(dir.path());
        let own = effective_placement(&p, "p1").unwrap();
        assert!(own.is_some());
        let group_default = effective_placement(&p, "g1").unwrap();
        assert!(group_default.is_some());
        assert_ne!(group_default, own);

        let own_lane = create_lane(&p, "新軌道", "circle", None, "gregorian").unwrap().id;
        set_placement_override(&p, "g1", Some(&own_lane)).unwrap();
        assert_eq!(effective_placement(&p, "g1").unwrap(), Some(own_lane));
        set_placement_override(&p, "g1", None).unwrap();
        assert_eq!(effective_placement(&p, "g1").unwrap(), None);
        clear_placement_override(&p, "g1").unwrap();
        assert_eq!(effective_placement(&p, "g1").unwrap(), group_default);
    }

    #[test]
    fn project_may_place_its_own_event_on_a_group_lane_only_if_it_exists() {
        let dir = tempfile::tempdir().unwrap();
        let p = project_with_group(dir.path());
        let group_lane_id = group_lane(&p);
        set_placement(&p, "p1", Some(&group_lane_id)).unwrap();
        assert_eq!(effective_placement(&p, "p1").unwrap(), Some(group_lane_id));
        assert!(matches!(
            set_placement(&p, "p1", Some("missing")),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn override_needs_a_group_entry_and_an_existing_lane() {
        let dir = tempfile::tempdir().unwrap();
        let p = project_with_group(dir.path());
        assert!(matches!(
            set_placement_override(&p, "nobody", None),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            set_placement_override(&p, "g1", Some("missing")),
            Err(DbError::NotFound(_))
        ));
        let rows: i64 = p
            .query_row("SELECT count(*) FROM event_placement_overrides", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 0);
    }

    #[test]
    fn a_lane_that_no_longer_exists_reads_as_no_lane() {
        let dir = tempfile::tempdir().unwrap();
        let p = project_with_group(dir.path());
        let own_lane = effective_placement(&p, "p1").unwrap().unwrap();
        p.execute("DELETE FROM lanes WHERE id = ?1", [&own_lane]).unwrap();
        assert_eq!(effective_placement(&p, "p1").unwrap(), None);
    }
}
