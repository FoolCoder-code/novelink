//! Links between timeline events. A link joins one side (start or end) of an event to one side of another
//! event. It is undirected, and both events must be own events of the file being written.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use super::calendar::GREGORIAN_ID;
use super::event_entries::{event_when, get_effective_event, Event, EventSource};
use super::events::EventDate;
use super::ids::new_id;
use super::open::{DbError, Result};
use super::tx::begin_write;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Start,
    End,
}

impl Side {
    fn as_str(self) -> &'static str {
        match self {
            Side::Start => "start",
            Side::End => "end",
        }
    }

    fn date(self, event: &Event) -> Option<&EventDate> {
        match self {
            Side::Start => event.start.as_ref(),
            Side::End => event.end.as_ref(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventLink {
    pub id: String,
    pub a_entry_id: String,
    pub a_side: Side,
    pub b_entry_id: String,
    pub b_side: Side,
}

fn invalid(msg: impl Into<String>) -> DbError {
    DbError::Invalid(msg.into())
}

pub fn list_links(conn: &Connection) -> Result<Vec<EventLink>> {
    let mut stmt = conn.prepare(
        "SELECT id, a_entry_id, a_side, b_entry_id, b_side FROM main.event_links ORDER BY id",
    )?;
    let rows = stmt.query_map([], |r| {
        let side = |s: String| if s == "start" { Side::Start } else { Side::End };
        Ok(EventLink {
            id: r.get(0)?,
            a_entry_id: r.get(1)?,
            a_side: side(r.get(2)?),
            b_entry_id: r.get(3)?,
            b_side: side(r.get(4)?),
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// The event at one end of a link. It must be an own event, so a group event is refused in a project.
fn own_event(conn: &Connection, id: &str) -> Result<Event> {
    let found = match get_effective_event(conn, id) {
        Ok(found) => found,
        Err(DbError::NotFound(_)) => return Err(invalid(format!("event {id} not found"))),
        Err(e) => return Err(e),
    };
    if found.source != EventSource::Own {
        return Err(invalid(format!("event {id} is inherited and cannot be linked")));
    }
    Ok(found.event)
}

/// Both sides of a link need a complete date: year, month, day and hour.
fn check_complete(event: &Event, side: Side) -> Result<()> {
    match side.date(event) {
        Some(EventDate {
            month: Some(_),
            day: Some(_),
            hour: Some(_),
            ..
        }) => Ok(()),
        _ => Err(invalid(format!("{} needs a complete date", side.as_str()))),
    }
}

fn ruleset_key(ruleset_id: Option<String>) -> String {
    ruleset_id.unwrap_or_else(|| GREGORIAN_ID.to_string())
}

pub fn create_link(
    conn: &Connection,
    a_entry_id: &str,
    a_side: Side,
    b_entry_id: &str,
    b_side: Side,
) -> Result<EventLink> {
    let tx = begin_write(conn)?;
    if a_entry_id == b_entry_id {
        return Err(invalid("an event cannot link to itself"));
    }
    let a = own_event(&tx, a_entry_id)?;
    let b = own_event(&tx, b_entry_id)?;
    check_complete(&a, a_side)?;
    check_complete(&b, b_side)?;
    let a_ruleset = ruleset_key(event_when(&tx, a_entry_id)?.ruleset_id);
    let b_ruleset = ruleset_key(event_when(&tx, b_entry_id)?.ruleset_id);
    if a_ruleset != b_ruleset {
        return Err(invalid("linked events must use the same calendar ruleset"));
    }
    let taken: i64 = tx.query_row(
        "SELECT count(*) FROM main.event_links
         WHERE (a_entry_id = ?1 AND a_side = ?2 AND b_entry_id = ?3 AND b_side = ?4)
            OR (a_entry_id = ?3 AND a_side = ?4 AND b_entry_id = ?1 AND b_side = ?2)",
        params![a_entry_id, a_side.as_str(), b_entry_id, b_side.as_str()],
        |r| r.get(0),
    )?;
    if taken > 0 {
        return Err(invalid("these two sides are already linked"));
    }
    let link = EventLink {
        id: new_id(),
        a_entry_id: a_entry_id.to_string(),
        a_side,
        b_entry_id: b_entry_id.to_string(),
        b_side,
    };
    tx.execute(
        "INSERT INTO main.event_links (id, a_entry_id, a_side, b_entry_id, b_side) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![link.id, link.a_entry_id, a_side.as_str(), link.b_entry_id, b_side.as_str()],
    )?;
    tx.commit()?;
    Ok(link)
}

pub fn delete_link(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    let removed = tx.execute("DELETE FROM main.event_links WHERE id = ?1", [id])?;
    if removed == 0 {
        return Err(DbError::NotFound(format!("event link {id}")));
    }
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::event_entries::{create_event, EventInput};
    use crate::db::events::Precision;
    use crate::db::open::{create_group, open_group};
    use crate::db::types::seed_builtin_types;
    use tempfile::TempDir;

    fn hour(year: i64, month: i64, day: i64, hour: i64) -> EventDate {
        EventDate {
            year,
            month: Some(month),
            day: Some(day),
            hour: Some(hour),
        }
    }

    fn scheduled(title: &str, start: EventDate, end: Option<EventDate>) -> EventInput {
        EventInput {
            title: title.to_string(),
            lane_id: None,
            start: Some(start),
            end,
            precision: Some(Precision::Hour),
            location_entry_id: None,
            scene_id: None,
            description: None,
            image: None,
            participants: Vec::new(),
        }
    }

    fn group_with_events(dir: &TempDir) -> (Connection, String, String) {
        let path = dir.path().join("g.db");
        let g = create_group(&path, "G").unwrap();
        seed_builtin_types(&g).unwrap();
        drop(g);
        let g = open_group(&path).unwrap();
        let a = create_event(&g, &scheduled("A", hour(417, 3, 1, 0), Some(hour(417, 3, 2, 0)))).unwrap();
        let b = create_event(&g, &scheduled("B", hour(417, 4, 1, 0), None)).unwrap();
        (g, a.id, b.id)
    }

    #[test]
    fn create_list_and_delete_round_trip_and_refuse_duplicates() {
        let dir = tempfile::tempdir().unwrap();
        let (g, a, b) = group_with_events(&dir);
        let link = create_link(&g, &a, Side::Start, &b, Side::Start).unwrap();
        assert_eq!(list_links(&g).unwrap(), vec![link.clone()]);
        assert!(matches!(
            create_link(&g, &b, Side::Start, &a, Side::Start),
            Err(DbError::Invalid(_))
        ));
        assert!(create_link(&g, &a, Side::End, &b, Side::Start).is_ok());
        delete_link(&g, &link.id).unwrap();
        assert_eq!(list_links(&g).unwrap().len(), 1);
        assert!(matches!(delete_link(&g, &link.id), Err(DbError::NotFound(_))));
    }

    #[test]
    fn refuses_self_links_and_incomplete_sides() {
        let dir = tempfile::tempdir().unwrap();
        let (g, a, b) = group_with_events(&dir);
        assert!(matches!(create_link(&g, &a, Side::Start, &a, Side::End), Err(DbError::Invalid(_))));
        let month_only = EventInput {
            precision: Some(Precision::Month),
            ..scheduled("P", EventDate { year: 417, month: Some(3), day: None, hour: None }, None)
        };
        let partial = create_event(&g, &month_only).unwrap();
        assert!(matches!(
            create_link(&g, &partial.id, Side::Start, &b, Side::Start),
            Err(DbError::Invalid(_))
        ));
        assert!(create_link(&g, &a, Side::End, &b, Side::Start).is_ok());
        assert!(matches!(
            create_link(&g, &a, Side::End, &a, Side::Start),
            Err(DbError::Invalid(_))
        ));
        assert!(matches!(
            create_link(&g, &a, Side::Start, "missing", Side::Start),
            Err(DbError::Invalid(_))
        ));
    }
}
