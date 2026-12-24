//! Links between timeline events. A link joins one side (start or end) of an event to one side of another
//! event. It is undirected, and both events must be own events of the file being written. Moving a side
//! moves the event at its other end by the same hours, and that event moves whole.

use std::collections::{HashMap, VecDeque};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use super::calendar::{date_at_index, event_ruleset, index_at, GREGORIAN_ID};
use super::date_range::DateRange;
use super::entries::touch_entry;
use super::event_entries::{event_when, get_effective_event, write_when, Event, EventSource};
use super::events::{finest_precision, EventDate, Precision};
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

    fn index(self) -> usize {
        match self {
            Side::Start => 0,
            Side::End => 1,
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

/// The events that a write moved, and the ones whose move was refused. A refused event keeps its time.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Propagation {
    pub moved: Vec<String>,
    pub blocked: Vec<String>,
}

fn is_complete(date: &EventDate) -> bool {
    date.month.is_some() && date.day.is_some() && date.hour.is_some()
}

/// Hours that a side moved, or 0 when either end is not a complete date.
fn side_delta(ruleset: &super::calendar::Ruleset, before: Option<&EventDate>, after: Option<&EventDate>) -> i64 {
    match (before, after) {
        (Some(b), Some(a)) if is_complete(b) && is_complete(a) => {
            index_at(ruleset, a, Precision::Hour) - index_at(ruleset, b, Precision::Hour)
        }
        _ => 0,
    }
}

/// Where a range stops. A stored end is the last unit the range includes: a year, month or day end covers that
/// whole unit, counted in the event's precision but no finer than the end's fields. An hour end is an instant.
/// Matches `endEdge` in `src/timeline/date.ts`.
fn end_edge(ruleset: &super::calendar::Ruleset, end: &EventDate, precision: Option<Precision>) -> EventDate {
    let own = finest_precision(end);
    let unit = precision.map_or(own, |p| p.min(own));
    if unit == Precision::Hour {
        return end.clone();
    }
    date_at_index(ruleset, index_at(ruleset, end, unit) + 1, unit)
}

/// Hours that the end side moved, measured where the range stops, so a change of precision counts too.
fn end_delta(ruleset: &super::calendar::Ruleset, before: &DateRange, after: &DateRange) -> i64 {
    match (&before.end, &after.end) {
        (Some(b), Some(a)) if is_complete(b) && is_complete(a) => {
            let b = end_edge(ruleset, b, before.precision);
            let a = end_edge(ruleset, a, after.precision);
            index_at(ruleset, &a, Precision::Hour) - index_at(ruleset, &b, Precision::Hour)
        }
        _ => 0,
    }
}

/// Every side at the other end of a link from `(entry, side)`.
fn linked_sides(tx: &Connection, entry: &str, side: Side) -> Result<Vec<(String, Side)>> {
    let mut stmt = tx.prepare(
        "SELECT b_entry_id, b_side FROM main.event_links WHERE a_entry_id = ?1 AND a_side = ?2
         UNION ALL
         SELECT a_entry_id, a_side FROM main.event_links WHERE b_entry_id = ?1 AND b_side = ?2",
    )?;
    let rows = stmt.query_map(params![entry, side.as_str()], |r| {
        let side = if r.get::<_, String>(1)? == "start" { Side::Start } else { Side::End };
        Ok((r.get::<_, String>(0)?, side))
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// The `when` of `entry` with both sides moved by `hours`. `None` when a side is not a complete date.
fn shifted(tx: &Connection, entry: &str, hours: i64) -> Result<Option<DateRange>> {
    let range = event_when(tx, entry)?;
    let ruleset = event_ruleset(tx, range.ruleset_id.as_deref())?;
    let shift = |date: &Option<EventDate>| match date {
        None => Some(None),
        Some(d) if is_complete(d) => {
            let index = index_at(&ruleset, d, Precision::Hour) + hours;
            Some(Some(date_at_index(&ruleset, index, Precision::Hour)))
        }
        Some(_) => None,
    };
    let (Some(start), Some(end)) = (shift(&range.start), shift(&range.end)) else {
        return Ok(None);
    };
    Ok(Some(DateRange { start, end, ..range }))
}

/// Moves the events linked to the sides that `origin` changed, from `before` to `after`, in the caller's
/// transaction. The origin keeps its own time. Each moved event shifts whole, so both its sides spread
/// to their links. Conflicts with the origin or with a different shift are blocked, and the walk goes on.
pub fn propagate_when(
    tx: &Connection,
    origin: &str,
    before: &DateRange,
    after: &DateRange,
) -> Result<Propagation> {
    let ruleset = event_ruleset(tx, before.ruleset_id.as_deref())?;
    let origin_deltas = [
        side_delta(&ruleset, before.start.as_ref(), after.start.as_ref()),
        end_delta(&ruleset, before, after),
    ];
    let mut out = Propagation::default();
    let mut moved_by: HashMap<String, i64> = HashMap::new();
    let mut queue: VecDeque<(String, Side, i64)> = VecDeque::new();
    for side in [Side::Start, Side::End] {
        let delta = origin_deltas[side.index()];
        if delta != 0 {
            queue.push_back((origin.to_string(), side, delta));
        }
    }
    while let Some((entry, side, delta)) = queue.pop_front() {
        for (other, other_side) in linked_sides(tx, &entry, side)? {
            let blocked = |out: &mut Propagation| {
                if !out.blocked.contains(&other) {
                    out.blocked.push(other.clone());
                }
            };
            if other == origin {
                if origin_deltas[other_side.index()] != delta {
                    blocked(&mut out);
                }
                continue;
            }
            match moved_by.get(&other) {
                Some(&shift) if shift == delta => continue,
                Some(_) => {
                    blocked(&mut out);
                    continue;
                }
                None => {}
            }
            let Some(range) = shifted(tx, &other, delta)? else {
                blocked(&mut out);
                continue;
            };
            write_when(tx, &other, &range)?;
            touch_entry(tx, &other)?;
            moved_by.insert(other.clone(), delta);
            out.moved.push(other.clone());
            queue.push_back((other.clone(), Side::Start, delta));
            queue.push_back((other.clone(), Side::End, delta));
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::event_entries::{create_event, EventInput};
    use crate::db::events::Precision;
    use crate::db::open::{create_group, open_group};
    use crate::db::types::seed_builtin_types;
    use tempfile::TempDir;

    #[test]
    fn an_end_counts_its_whole_unit_and_its_move_is_measured_where_the_range_stops() {
        let g = crate::db::calendar::gregorian();
        let range = |end: EventDate, precision: Precision| DateRange {
            start: Some(hour(2024, 1, 1, 0)),
            end: Some(end),
            precision: Some(precision),
            ruleset_id: None,
        };
        // A day end stops where the next day starts; an hour end is an instant.
        assert_eq!(end_edge(&g, &hour(2024, 2, 29, 0), Some(Precision::Day)), hour(2024, 3, 1, 0));
        assert_eq!(end_edge(&g, &hour(2024, 2, 29, 15), Some(Precision::Hour)), hour(2024, 2, 29, 15));
        // Through March as a month end, then through 15 April as a day end: the edge moves from 1 April to 16 April.
        let before = range(hour(2024, 3, 1, 0), Precision::Month);
        let after = range(hour(2024, 4, 15, 0), Precision::Day);
        assert_eq!(end_delta(&g, &before, &after), 15 * 24);
    }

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
            ruleset_id: Some("gregorian".into()),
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

    /// Stores a `when` past the normalize step that `create_event` runs, as legacy rows are stored.
    fn store_legacy_when(g: &Connection, id: &str, start: EventDate, end: Option<EventDate>) {
        let range = DateRange { start: Some(start), end, precision: Some(Precision::Month), ruleset_id: None };
        write_when(g, id, &range).unwrap();
    }

    fn group_with_events(dir: &TempDir) -> (Connection, String, String) {
        let path = dir.path().join("g.db");
        let g = create_group(&path, "G").unwrap();
        seed_builtin_types(&g).unwrap();
        drop(g);
        let g = open_group(&path).unwrap();
        let a = create_event(&g, &scheduled("A", hour(417, 3, 1, 0), Some(hour(417, 3, 2, 0)))).unwrap();
        let b = create_event(&g, &scheduled("B", hour(417, 4, 1, 0), Some(hour(417, 4, 2, 0)))).unwrap();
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
            ruleset_id: Some("gregorian".into()),
            precision: Some(Precision::Month),
            ..scheduled("P", EventDate { year: 417, month: Some(3), day: None, hour: None }, None)
        };
        let partial = create_event(&g, &month_only).unwrap();
        store_legacy_when(&g, &partial.id, EventDate { year: 417, month: Some(3), day: None, hour: None }, None);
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

    fn span(title: &str, start: EventDate, end: EventDate) -> EventInput {
        scheduled(title, start, Some(end))
    }

    fn at(hour_of_day: i64, month: i64, day: i64) -> EventDate {
        hour(417, month, day, hour_of_day)
    }

    fn walk_fixture(dir: &TempDir) -> (Connection, String, String) {
        group_with_events(dir)
    }

    fn start_end(conn: &Connection, id: &str) -> (Option<EventDate>, Option<EventDate>) {
        let e = crate::db::event_entries::get_event(conn, id).unwrap();
        (e.start, e.end)
    }

    #[test]
    fn moving_an_event_moves_its_linked_event_whole_and_the_back_link_is_consistent() {
        let dir = tempfile::tempdir().unwrap();
        let (g, a, b) = walk_fixture(&dir);
        create_link(&g, &a, Side::Start, &b, Side::Start).unwrap();
        let moved = crate::db::event_entries::update_event(
            &g,
            &a,
            &span("A", at(3, 3, 1), at(3, 3, 2)),
        )
        .unwrap();
        assert_eq!(moved.moved, vec![b.clone()]);
        assert!(moved.blocked.is_empty());
        assert_eq!(start_end(&g, &b), (Some(at(3, 4, 1)), Some(at(3, 4, 2))));
    }

    #[test]
    fn a_save_of_the_when_slot_moves_the_linked_event_too() {
        let dir = tempfile::tempdir().unwrap();
        let (g, a, b) = walk_fixture(&dir);
        create_link(&g, &a, Side::Start, &b, Side::Start).unwrap();
        let slot = crate::db::event_entries::when_slot_of(&g, &a).unwrap().unwrap();
        let json = r#"{"start":{"year":417,"month":3,"day":1,"hour":7},"end":{"year":417,"month":3,"day":2,"hour":0},"precision":"hour","rulesetId":null}"#;
        let changes = crate::db::save::EntryChanges {
            values: vec![crate::db::save::ValueChange { slot_id: slot, value_json: Some(json.into()) }],
            aliases: None,
            handle: None,
        };
        let saved = crate::db::save::save_entry(&g, &a, &changes).unwrap();
        assert_eq!(saved.moved, vec![b.clone()]);
        assert_eq!(start_end(&g, &b).0, Some(at(7, 4, 1)));
    }

    #[test]
    fn a_chain_and_a_cycle_move_every_event_once_and_terminate() {
        let dir = tempfile::tempdir().unwrap();
        let (g, a, b) = walk_fixture(&dir);
        let c = create_event(&g, &scheduled("C", at(0, 5, 1), Some(at(0, 5, 2)))).unwrap().id;
        create_link(&g, &a, Side::End, &b, Side::Start).unwrap();
        create_link(&g, &b, Side::End, &c, Side::Start).unwrap();
        create_link(&g, &c, Side::End, &a, Side::Start).unwrap();
        let moved = crate::db::event_entries::update_event(
            &g,
            &a,
            &span("A", at(1, 3, 1), at(1, 3, 2)),
        )
        .unwrap();
        let mut got = moved.moved.clone();
        got.sort();
        let mut want = vec![b.clone(), c.clone()];
        want.sort();
        assert_eq!(got, want);
        assert!(moved.blocked.is_empty());
        assert_eq!(start_end(&g, &c).0, Some(at(1, 5, 1)));
    }

    #[test]
    fn a_resize_that_reaches_the_edited_event_is_blocked_and_the_rest_applies() {
        let dir = tempfile::tempdir().unwrap();
        let (g, a, b) = walk_fixture(&dir);
        create_link(&g, &a, Side::End, &b, Side::Start).unwrap();
        create_link(&g, &b, Side::End, &a, Side::Start).unwrap();
        let resized = crate::db::event_entries::update_event(
            &g,
            &a,
            &span("A", at(0, 3, 1), at(5, 3, 2)),
        )
        .unwrap();
        assert_eq!(resized.moved, vec![b.clone()]);
        assert_eq!(resized.blocked, vec![a.clone()]);
        assert_eq!(start_end(&g, &b).0, Some(at(5, 4, 1)));
    }

    #[test]
    fn a_linked_event_with_an_incomplete_side_is_blocked_and_keeps_its_time() {
        let dir = tempfile::tempdir().unwrap();
        let (g, a, b) = walk_fixture(&dir);
        let partial = EventInput {
            ruleset_id: Some("gregorian".into()),
            precision: Some(Precision::Month),
            ..scheduled("P", at(0, 6, 1), Some(EventDate { year: 417, month: Some(7), day: None, hour: None }))
        };
        let p = create_event(&g, &partial).unwrap().id;
        store_legacy_when(&g, &p, at(0, 6, 1), Some(EventDate { year: 417, month: Some(7), day: None, hour: None }));
        create_link(&g, &a, Side::Start, &p, Side::Start).unwrap();
        let moved = crate::db::event_entries::update_event(&g, &a, &span("A", at(2, 3, 1), at(2, 3, 2))).unwrap();
        assert!(moved.moved.is_empty());
        assert_eq!(moved.blocked, vec![p.clone()]);
        assert_eq!(start_end(&g, &p).0, Some(at(0, 6, 1)));
        let _ = b;
    }
}
