//! Timeline lanes, events and participants.

use std::collections::HashSet;

use rusqlite::{Connection, OptionalExtension, Params, Row, params};
use serde::{Deserialize, Serialize};

use super::calendar::{DateTimeParts, gregorian, validate_datetime};
use super::effective_events::list_effective_lanes;
use super::handle::normalize_nfc;
use super::ids::{new_id, now_ms};
use super::open::{DbError, Result};
use super::tx::begin_write;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LaneOrigin {
    Own,
    Group,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lane {
    pub id: String,
    pub name: String,
    pub sort: i64,
    pub origin: LaneOrigin,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Precision {
    Year,
    Month,
    Day,
    Hour,
}

impl Precision {
    fn as_str(self) -> &'static str {
        match self {
            Precision::Year => "year",
            Precision::Month => "month",
            Precision::Day => "day",
            Precision::Hour => "hour",
        }
    }

    fn parse(s: &str) -> Option<Self> {
        match s {
            "year" => Some(Precision::Year),
            "month" => Some(Precision::Month),
            "day" => Some(Precision::Day),
            "hour" => Some(Precision::Hour),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventDate {
    pub year: i64,
    pub month: Option<i64>,
    pub day: Option<i64>,
    pub hour: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: String,
    pub title: String,
    pub lane_id: Option<String>,
    pub start: Option<EventDate>,
    pub end: Option<EventDate>,
    pub precision: Option<Precision>,
    pub location_entry_id: Option<String>,
    pub scene_id: Option<String>,
    pub description: Option<String>,
    pub image: Option<String>,
    pub participants: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventInput {
    pub title: String,
    pub lane_id: Option<String>,
    pub start: Option<EventDate>,
    pub end: Option<EventDate>,
    pub precision: Option<Precision>,
    pub location_entry_id: Option<String>,
    pub scene_id: Option<String>,
    pub description: Option<String>,
    pub image: Option<String>,
    pub participants: Vec<String>,
}

macro_rules! event_cols {
    () => {
        "id, title, lane_id, start_year, start_month, start_day, start_hour, end_year, end_month, end_day, end_hour, precision, location_entry_id, scene_id, description, image, created_at, updated_at"
    };
}

const GET_LANE: &str = "SELECT id, name, sort FROM lanes WHERE id = ?1";
const LIST_LANES: &str = "SELECT id, name, sort FROM lanes ORDER BY sort, id";
const GET_EVENT: &str = concat!("SELECT ", event_cols!(), " FROM events WHERE id = ?1");
const LIST_EVENTS: &str = concat!(
    "SELECT ",
    event_cols!(),
    " FROM events WHERE (?1 IS NULL OR lane_id = ?1)
      ORDER BY start_year IS NULL, start_year, COALESCE(start_month, 1),
               COALESCE(start_day, 1), COALESCE(start_hour, 0), created_at, id"
);
const LIST_UNSCHEDULED: &str = concat!(
    "SELECT ",
    event_cols!(),
    " FROM events WHERE start_year IS NULL ORDER BY created_at, id"
);
const UPDATE_EVENT: &str = "UPDATE events SET title = ?1, lane_id = ?2,
    start_year = ?3, start_month = ?4, start_day = ?5, start_hour = ?6,
    end_year = ?7, end_month = ?8, end_day = ?9, end_hour = ?10,
    precision = ?11, location_entry_id = ?12, scene_id = ?13,
    description = ?14, image = ?15, updated_at = ?16 WHERE id = ?17";
const LIST_PARTICIPANTS: &str =
    "SELECT entry_id FROM event_participants WHERE event_id = ?1 ORDER BY rowid";

fn invalid(msg: &str) -> DbError {
    DbError::Invalid(msg.to_string())
}

fn get_lane(conn: &Connection, id: &str) -> Result<Lane> {
    conn.query_row(GET_LANE, [id], |r| {
        Ok(Lane {
            id: r.get(0)?,
            name: r.get(1)?,
            sort: r.get(2)?,
            origin: LaneOrigin::Own,
        })
    })
    .optional()?
    .ok_or_else(|| DbError::NotFound(format!("lane {id}")))
}

/// Lane names compare trimmed, NFC-normalised and case-folded.
fn lane_name_key(name: &str) -> String {
    normalize_nfc(name.trim()).to_lowercase()
}

/// Rejects a name that another own or group lane already uses. `except_id` is the lane being renamed.
fn ensure_lane_name_free(conn: &Connection, name: &str, except_id: Option<&str>) -> Result<()> {
    let key = lane_name_key(name);
    let taken = list_effective_lanes(conn)?
        .iter()
        .any(|lane| Some(lane.id.as_str()) != except_id && lane_name_key(&lane.name) == key);
    if taken {
        return Err(invalid("軌道名稱已存在 Lane name already exists"));
    }
    Ok(())
}

pub fn create_lane(conn: &Connection, name: &str) -> Result<Lane> {
    let tx = begin_write(conn)?;
    ensure_lane_name_free(&tx, name, None)?;
    let id = new_id();
    tx.execute(
        "INSERT INTO lanes (id, name, sort)
         VALUES (?1, ?2, (SELECT COALESCE(MAX(sort) + 1, 0) FROM lanes))",
        params![id, name],
    )?;
    tx.commit()?;
    get_lane(conn, &id)
}

pub fn list_lanes(conn: &Connection) -> Result<Vec<Lane>> {
    let mut stmt = conn.prepare(LIST_LANES)?;
    let lanes = stmt
        .query_map([], |r| {
            Ok(Lane {
                id: r.get(0)?,
                name: r.get(1)?,
                sort: r.get(2)?,
                origin: LaneOrigin::Own,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(lanes)
}

pub fn rename_lane(conn: &Connection, id: &str, name: &str) -> Result<Lane> {
    let tx = begin_write(conn)?;
    ensure_lane_name_free(&tx, name, Some(id))?;
    let n = tx.execute("UPDATE lanes SET name = ?1 WHERE id = ?2", params![name, id])?;
    if n == 0 {
        return Err(DbError::NotFound(format!("lane {id}")));
    }
    tx.commit()?;
    get_lane(conn, id)
}

/// Deletes the lane and clears `lane_id` on its events, in one transaction.
pub fn delete_lane(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    let n = tx.execute("DELETE FROM lanes WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(DbError::NotFound(format!("lane {id}")));
    }
    tx.execute("UPDATE events SET lane_id = NULL WHERE lane_id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

/// `ids_in_order` must list every lane exactly once.
pub fn reorder_lanes(conn: &Connection, ids_in_order: &[&str]) -> Result<()> {
    let mut seen = HashSet::new();
    if !ids_in_order.iter().all(|id| seen.insert(*id)) {
        return Err(invalid("duplicate lane id"));
    }
    let tx = begin_write(conn)?;
    for (i, id) in ids_in_order.iter().enumerate() {
        let n = tx.execute(
            "UPDATE lanes SET sort = ?1 WHERE id = ?2",
            params![i as i64, *id],
        )?;
        if n == 0 {
            return Err(DbError::NotFound(format!("lane {id}")));
        }
    }
    let total: i64 = tx.query_row("SELECT count(*) FROM lanes", [], |r| r.get(0))?;
    if total != ids_in_order.len() as i64 {
        return Err(invalid("reorder must list every lane"));
    }
    tx.commit()?;
    Ok(())
}

fn validate_date(d: &EventDate) -> Result<()> {
    if d.month.is_some_and(|m| !(1..=12).contains(&m)) {
        return Err(invalid("month must be 1..=12"));
    }
    if d.day.is_some_and(|x| !(1..=31).contains(&x)) {
        return Err(invalid("day must be 1..=31"));
    }
    if d.month.is_some() && d.day.is_some() {
        let parts = DateTimeParts {
            year: Some(d.year),
            month: d.month,
            day: d.day,
            ..DateTimeParts::default()
        };
        if !validate_datetime(&gregorian(), &parts).is_empty() {
            return Err(invalid("該月沒有這一天 The month has no such day"));
        }
    }
    if d.hour.is_some_and(|h| !(0..=23).contains(&h)) {
        return Err(invalid("hour must be 0..=23"));
    }
    if d.month.is_none() && (d.day.is_some() || d.hour.is_some()) {
        return Err(invalid("month is required when day or hour is set"));
    }
    if d.day.is_none() && d.hour.is_some() {
        return Err(invalid("day is required when hour is set"));
    }
    Ok(())
}

fn finest_precision(d: &EventDate) -> Precision {
    if d.hour.is_some() {
        Precision::Hour
    } else if d.day.is_some() {
        Precision::Day
    } else if d.month.is_some() {
        Precision::Month
    } else {
        Precision::Year
    }
}

fn date_key(d: &EventDate) -> (i64, i64, i64, i64) {
    (
        d.year,
        d.month.unwrap_or(1),
        d.day.unwrap_or(1),
        d.hour.unwrap_or(0),
    )
}

pub(super) fn validate(input: &EventInput) -> Result<()> {
    if input.title.trim().is_empty() {
        return Err(invalid("title must not be empty"));
    }
    validate_span(input.start.as_ref(), input.end.as_ref(), input.precision)
}

/// Rules shared by events and DATE_RANGE slot values: a start needs a precision no finer than its
/// fields, an end needs a start, and the end is not before the start.
pub(crate) fn validate_span(
    start: Option<&EventDate>,
    end: Option<&EventDate>,
    precision: Option<Precision>,
) -> Result<()> {
    match start {
        Some(start) => {
            validate_date(start)?;
            let precision =
                precision.ok_or_else(|| invalid("precision is required for a scheduled event"))?;
            if precision > finest_precision(start) {
                return Err(invalid("precision is finer than the given fields"));
            }
        }
        None => {
            if end.is_some() {
                return Err(invalid("end requires start"));
            }
            if precision.is_some() {
                return Err(invalid("unscheduled event has no precision"));
            }
        }
    }
    if let (Some(start), Some(end)) = (start, end) {
        validate_date(end)?;
        if date_key(end) < date_key(start) {
            return Err(invalid("end is before start"));
        }
    }
    Ok(())
}

fn date_parts(d: &Option<EventDate>) -> [Option<i64>; 4] {
    match d {
        Some(d) => [Some(d.year), d.month, d.day, d.hour],
        None => [None; 4],
    }
}

fn date_from_parts([year, month, day, hour]: [Option<i64>; 4]) -> Option<EventDate> {
    year.map(|year| EventDate {
        year,
        month,
        day,
        hour,
    })
}

fn read_date(row: &Row, at: usize) -> rusqlite::Result<Option<EventDate>> {
    Ok(date_from_parts([
        row.get(at)?,
        row.get(at + 1)?,
        row.get(at + 2)?,
        row.get(at + 3)?,
    ]))
}

fn event_from_row(row: &Row) -> rusqlite::Result<Event> {
    let precision: Option<String> = row.get(11)?;
    Ok(Event {
        id: row.get(0)?,
        title: row.get(1)?,
        lane_id: row.get(2)?,
        start: read_date(row, 3)?,
        end: read_date(row, 7)?,
        precision: precision.as_deref().and_then(Precision::parse),
        location_entry_id: row.get(12)?,
        scene_id: row.get(13)?,
        description: row.get(14)?,
        image: row.get(15)?,
        participants: Vec::new(),
        created_at: row.get(16)?,
        updated_at: row.get(17)?,
    })
}

fn load_participants(conn: &Connection, event_id: &str) -> Result<Vec<String>> {
    let mut stmt = conn.prepare(LIST_PARTICIPANTS)?;
    let ids = stmt
        .query_map([event_id], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(ids)
}

fn query_events<P: Params>(conn: &Connection, sql: &str, params: P) -> Result<Vec<Event>> {
    let mut events = conn
        .prepare(sql)?
        .query_map(params, event_from_row)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for event in &mut events {
        event.participants = load_participants(conn, &event.id)?;
    }
    Ok(events)
}

/// Writes all editable fields and replaces participants (deduped, order kept).
/// Caller owns the transaction.
fn write_event(conn: &Connection, id: &str, input: &EventInput, now: i64) -> Result<()> {
    let [sy, sm, sd, sh] = date_parts(&input.start);
    let [ey, em, ed, eh] = date_parts(&input.end);
    let precision = input.precision.map(Precision::as_str);
    let n = conn.execute(
        UPDATE_EVENT,
        params![
            input.title.trim(),
            input.lane_id.as_deref(),
            sy,
            sm,
            sd,
            sh,
            ey,
            em,
            ed,
            eh,
            precision,
            input.location_entry_id.as_deref(),
            input.scene_id.as_deref(),
            input.description.as_deref(),
            input.image.as_deref(),
            now,
            id,
        ],
    )?;
    if n == 0 {
        return Err(DbError::NotFound(format!("event {id}")));
    }
    conn.execute("DELETE FROM event_participants WHERE event_id = ?1", [id])?;
    let mut seen = HashSet::new();
    for entry in input
        .participants
        .iter()
        .filter(|e| seen.insert(e.as_str()))
    {
        conn.execute(
            "INSERT INTO event_participants (event_id, entry_id) VALUES (?1, ?2)",
            params![id, entry],
        )?;
    }
    Ok(())
}

/// `None` clears the lane and is always allowed. A set lane must be an own or group lane.
pub(super) fn ensure_lane_exists(conn: &Connection, lane_id: Option<&str>) -> Result<()> {
    let Some(id) = lane_id else {
        return Ok(());
    };
    if list_effective_lanes(conn)?.iter().any(|lane| lane.id == id) {
        return Ok(());
    }
    Err(invalid("軌道不存在 Lane does not exist"))
}

pub fn create_event(conn: &Connection, input: &EventInput) -> Result<Event> {
    validate(input)?;
    let id = new_id();
    let now = now_ms();
    let tx = begin_write(conn)?;
    ensure_lane_exists(&tx, input.lane_id.as_deref())?;
    tx.execute(
        "INSERT INTO events (id, title, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)",
        params![id, input.title.trim(), now],
    )?;
    write_event(&tx, &id, input, now)?;
    tx.commit()?;
    get_event(conn, &id)
}

pub fn get_event(conn: &Connection, id: &str) -> Result<Event> {
    let mut event = conn
        .query_row(GET_EVENT, [id], event_from_row)
        .optional()?
        .ok_or_else(|| DbError::NotFound(format!("event {id}")))?;
    event.participants = load_participants(conn, id)?;
    Ok(event)
}

pub fn update_event(conn: &Connection, id: &str, input: &EventInput) -> Result<Event> {
    validate(input)?;
    let tx = begin_write(conn)?;
    ensure_lane_exists(&tx, input.lane_id.as_deref())?;
    write_event(&tx, id, input, now_ms())?;
    tx.commit()?;
    get_event(conn, id)
}

/// Participants cascade through the foreign key.
pub fn delete_event(conn: &Connection, id: &str) -> Result<()> {
    let n = conn.execute("DELETE FROM events WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(DbError::NotFound(format!("event {id}")));
    }
    Ok(())
}

/// Scheduled events by start, then unscheduled by `created_at`. `None` lists all lanes.
pub fn list_events(conn: &Connection, lane_id: Option<&str>) -> Result<Vec<Event>> {
    query_events(conn, LIST_EVENTS, params![lane_id])
}

pub fn list_unscheduled(conn: &Connection) -> Result<Vec<Event>> {
    query_events(conn, LIST_UNSCHEDULED, [])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open::{create_group, create_project};

    fn fresh() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        (dir, conn)
    }

    fn input(title: &str) -> EventInput {
        EventInput {
            title: title.to_string(),
            lane_id: None,
            start: None,
            end: None,
            precision: None,
            location_entry_id: None,
            scene_id: None,
            description: None,
            image: None,
            participants: Vec::new(),
        }
    }

    fn date(year: i64, month: Option<i64>, day: Option<i64>, hour: Option<i64>) -> EventDate {
        EventDate {
            year,
            month,
            day,
            hour,
        }
    }

    fn scheduled(title: &str, start: EventDate, precision: Precision) -> EventInput {
        EventInput {
            start: Some(start),
            precision: Some(precision),
            ..input(title)
        }
    }

    fn titles(events: &[Event]) -> Vec<&str> {
        events.iter().map(|e| e.title.as_str()).collect()
    }

    fn assert_invalid(result: Result<Event>) {
        assert!(matches!(result, Err(DbError::Invalid(_))), "{result:?}");
    }

    #[test]
    fn lane_crud() {
        let (_dir, conn) = fresh();
        let a = create_lane(&conn, "Main").unwrap();
        let b = create_lane(&conn, "Side").unwrap();
        assert_eq!((a.sort, b.sort), (0, 1));
        assert_eq!(list_lanes(&conn).unwrap(), vec![a.clone(), b.clone()]);

        let renamed = rename_lane(&conn, &a.id, "Plot").unwrap();
        assert_eq!(renamed.name, "Plot");
        delete_lane(&conn, &b.id).unwrap();
        assert_eq!(list_lanes(&conn).unwrap(), vec![renamed]);
        assert_eq!(serde_json::to_value(LaneOrigin::Group).unwrap(), "group");

        assert!(matches!(
            delete_lane(&conn, "missing"),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            rename_lane(&conn, "missing", "x"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn reorder_lanes_checks_its_input() {
        let (_dir, conn) = fresh();
        let a = create_lane(&conn, "A").unwrap();
        let b = create_lane(&conn, "B").unwrap();
        let c = create_lane(&conn, "C").unwrap();
        let names = |conn: &Connection| -> Vec<String> {
            list_lanes(conn)
                .unwrap()
                .into_iter()
                .map(|l| l.name)
                .collect()
        };

        reorder_lanes(&conn, &[&c.id, &a.id, &b.id]).unwrap();
        assert_eq!(names(&conn), ["C", "A", "B"]);

        assert!(matches!(
            reorder_lanes(&conn, &[&a.id, &b.id]),
            Err(DbError::Invalid(_))
        ));
        assert!(matches!(
            reorder_lanes(&conn, &[&a.id, &a.id, &b.id]),
            Err(DbError::Invalid(_))
        ));
        assert!(matches!(
            reorder_lanes(&conn, &[&a.id, "missing", &c.id]),
            Err(DbError::NotFound(_))
        ));
        assert_eq!(names(&conn), ["C", "A", "B"]);
    }

    #[test]
    fn delete_lane_nulls_event_lanes() {
        let (_dir, conn) = fresh();
        let lane = create_lane(&conn, "Main").unwrap();
        let event = create_event(
            &conn,
            &EventInput {
                lane_id: Some(lane.id.clone()),
                ..input("E")
            },
        )
        .unwrap();
        delete_lane(&conn, &lane.id).unwrap();
        let got = get_event(&conn, &event.id).unwrap();
        assert_eq!(got.lane_id, None);
    }

    #[test]
    fn event_round_trip_with_dates() {
        let (_dir, conn) = fresh();
        let lane = create_lane(&conn, "Main").unwrap();
        let inp = EventInput {
            lane_id: Some(lane.id.clone()),
            end: Some(date(1200, Some(3), Some(5), None)),
            location_entry_id: Some("loc".to_string()),
            scene_id: Some("scene".to_string()),
            description: Some("desc".to_string()),
            image: Some("img.png".to_string()),
            participants: vec!["e2".to_string(), "e1".to_string()],
            ..scheduled(
                "  Battle  ",
                date(1200, Some(3), Some(4), Some(9)),
                Precision::Hour,
            )
        };
        let created = create_event(&conn, &inp).unwrap();
        assert_eq!(created.title, "Battle");
        assert_eq!(created.start, Some(date(1200, Some(3), Some(4), Some(9))));
        assert_eq!(created.precision, Some(Precision::Hour));
        assert_eq!(created.participants, ["e2", "e1"]);
        assert_eq!(get_event(&conn, &created.id).unwrap(), created);

        let updated = update_event(&conn, &created.id, &input("Later")).unwrap();
        assert_eq!(updated.created_at, created.created_at);
        assert_eq!(updated.start, None);
        assert!(updated.participants.is_empty());
    }

    #[test]
    fn event_round_trip_without_dates() {
        let (_dir, conn) = fresh();
        let created = create_event(&conn, &input("Undated")).unwrap();
        assert_eq!(created.start, None);
        assert_eq!(created.end, None);
        assert_eq!(created.precision, None);
        assert_eq!(get_event(&conn, &created.id).unwrap(), created);
    }

    #[test]
    fn unscheduled_listing() {
        let (_dir, conn) = fresh();
        let loose = create_event(&conn, &input("Loose")).unwrap();
        create_event(
            &conn,
            &scheduled("Dated", date(1900, None, None, None), Precision::Year),
        )
        .unwrap();
        let found = list_unscheduled(&conn).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].id, loose.id);
    }

    #[test]
    fn events_list_in_start_order_with_unscheduled_last() {
        let (_dir, conn) = fresh();
        create_event(
            &conn,
            &scheduled("A", date(1900, None, None, None), Precision::Year),
        )
        .unwrap();
        create_event(
            &conn,
            &scheduled("B", date(1850, Some(6), None, None), Precision::Month),
        )
        .unwrap();
        create_event(
            &conn,
            &scheduled("C", date(1850, Some(6), Some(2), None), Precision::Day),
        )
        .unwrap();
        create_event(&conn, &input("D")).unwrap();
        create_event(
            &conn,
            &scheduled("E", date(1850, None, None, None), Precision::Year),
        )
        .unwrap();
        let all = list_events(&conn, None).unwrap();
        assert_eq!(titles(&all), ["E", "B", "C", "A", "D"]);
    }

    #[test]
    fn list_events_filters_by_lane() {
        let (_dir, conn) = fresh();
        let lane = create_lane(&conn, "Main").unwrap();
        create_event(
            &conn,
            &EventInput {
                lane_id: Some(lane.id.clone()),
                ..input("In")
            },
        )
        .unwrap();
        create_event(&conn, &input("Out")).unwrap();
        assert_eq!(titles(&list_events(&conn, Some(&lane.id)).unwrap()), ["In"]);
        assert_eq!(list_events(&conn, None).unwrap().len(), 2);
    }

    #[test]
    fn participants_replace_and_dedupe() {
        let (_dir, conn) = fresh();
        let created = create_event(
            &conn,
            &EventInput {
                participants: vec!["p1".into(), "p2".into(), "p1".into()],
                ..input("P")
            },
        )
        .unwrap();
        assert_eq!(created.participants, ["p1", "p2"]);

        let updated = update_event(
            &conn,
            &created.id,
            &EventInput {
                participants: vec!["p3".into(), "p3".into(), "p2".into()],
                ..input("P")
            },
        )
        .unwrap();
        assert_eq!(updated.participants, ["p3", "p2"]);
        let rows: i64 = conn
            .query_row("SELECT count(*) FROM event_participants", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 2);
    }

    #[test]
    fn validation_rejects_bad_titles_and_fields() {
        let (_dir, conn) = fresh();
        assert_invalid(create_event(&conn, &input("   ")));
        for month in [0, 13] {
            let inp = scheduled("M", date(1, Some(month), None, None), Precision::Month);
            assert_invalid(create_event(&conn, &inp));
        }
        for day in [0, 32] {
            let inp = scheduled("D", date(1, Some(1), Some(day), None), Precision::Day);
            assert_invalid(create_event(&conn, &inp));
        }
        for hour in [-1, 24] {
            let inp = scheduled("H", date(1, Some(1), Some(1), Some(hour)), Precision::Hour);
            assert_invalid(create_event(&conn, &inp));
        }
    }

    /// Mirrors `daysInMonth` and `isLeapYear` in `src/timeline/date.ts`.
    const MONTH_DAY_CASES: [(i64, i64, i64, bool); 16] = [
        (2023, 2, 28, true),
        (2023, 2, 29, false),
        (2024, 2, 29, true),
        (2024, 2, 30, false),
        (1900, 2, 29, false),
        (2000, 2, 29, true),
        (-4, 2, 29, true),
        (-1, 2, 29, false),
        (2023, 4, 30, true),
        (2023, 4, 31, false),
        (2023, 6, 30, true),
        (2023, 9, 31, false),
        (2023, 11, 31, false),
        (2023, 12, 31, true),
        (2023, 1, 31, true),
        (2023, 8, 31, true),
    ];

    #[test]
    fn create_rejects_days_the_month_does_not_have() {
        let (_dir, conn) = fresh();
        for (year, month, day, ok) in MONTH_DAY_CASES {
            let inp = scheduled(
                "D",
                date(year, Some(month), Some(day), None),
                Precision::Day,
            );
            let result = create_event(&conn, &inp);
            assert_eq!(result.is_ok(), ok, "{year}-{month}-{day}");
        }
    }

    #[test]
    fn update_rejects_days_the_month_does_not_have() {
        let (_dir, conn) = fresh();
        let created = create_event(&conn, &input("Keep")).unwrap();
        let bad = scheduled("Bad", date(2023, Some(2), Some(29), None), Precision::Day);
        assert_invalid(update_event(&conn, &created.id, &bad));
        assert_eq!(get_event(&conn, &created.id).unwrap(), created);
    }

    #[test]
    fn stored_bad_date_still_reads() {
        let (_dir, conn) = fresh();
        let created = create_event(&conn, &input("Old")).unwrap();
        let start = date(2023, Some(2), Some(1), None);
        let inp = scheduled("Old", start, Precision::Day);
        update_event(&conn, &created.id, &inp).unwrap();
        conn.execute(
            "UPDATE events SET start_day = 30 WHERE id = ?1",
            [&created.id],
        )
        .unwrap();
        assert!(get_event(&conn, &created.id).is_ok());
        assert_eq!(list_events(&conn, None).unwrap().len(), 1);
    }

    #[test]
    fn validation_rejects_gaps_in_coarser_fields() {
        let (_dir, conn) = fresh();
        let day_no_month = scheduled("X", date(1, None, Some(1), None), Precision::Day);
        assert_invalid(create_event(&conn, &day_no_month));
        let hour_no_day = scheduled("X", date(1, Some(1), None, Some(3)), Precision::Hour);
        assert_invalid(create_event(&conn, &hour_no_day));
        let hour_no_month = scheduled("X", date(1, None, None, Some(3)), Precision::Hour);
        assert_invalid(create_event(&conn, &hour_no_month));
    }

    #[test]
    fn validation_requires_precision_not_finer_than_fields() {
        let (_dir, conn) = fresh();
        let no_precision = EventInput {
            start: Some(date(1900, None, None, None)),
            ..input("X")
        };
        assert_invalid(create_event(&conn, &no_precision));
        let too_fine = scheduled("X", date(1900, None, None, None), Precision::Month);
        assert_invalid(create_event(&conn, &too_fine));
        let day_on_month = scheduled("X", date(1900, Some(5), None, None), Precision::Day);
        assert_invalid(create_event(&conn, &day_on_month));
        let coarser = scheduled("X", date(1900, Some(5), Some(1), None), Precision::Year);
        assert!(create_event(&conn, &coarser).is_ok());
    }

    #[test]
    fn validation_checks_end() {
        let (_dir, conn) = fresh();
        let end_without_start = EventInput {
            end: Some(date(1900, None, None, None)),
            ..input("X")
        };
        assert_invalid(create_event(&conn, &end_without_start));
        let unscheduled_precision = EventInput {
            precision: Some(Precision::Year),
            ..input("X")
        };
        assert_invalid(create_event(&conn, &unscheduled_precision));

        let start = date(1900, Some(5), None, None);
        let before = EventInput {
            end: Some(date(1900, Some(4), Some(30), None)),
            ..scheduled("X", start.clone(), Precision::Month)
        };
        assert_invalid(create_event(&conn, &before));

        let same = EventInput {
            end: Some(date(1900, Some(5), Some(1), Some(0))),
            ..scheduled("X", start.clone(), Precision::Month)
        };
        assert!(create_event(&conn, &same).is_ok());
    }

    #[test]
    fn create_and_update_reject_a_missing_lane() {
        let (_dir, conn) = fresh();
        let lane = create_lane(&conn, "Main").unwrap();
        let missing = EventInput {
            lane_id: Some("nope".into()),
            ..input("E")
        };
        assert_invalid(create_event(&conn, &missing));
        let placed = EventInput {
            lane_id: Some(lane.id.clone()),
            ..input("E")
        };
        let created = create_event(&conn, &placed).unwrap();
        assert_invalid(update_event(&conn, &created.id, &missing));
        let cleared = EventInput {
            lane_id: None,
            ..input("E")
        };
        assert_eq!(
            update_event(&conn, &created.id, &cleared).unwrap().lane_id,
            None
        );
    }

    #[test]
    fn failed_update_changes_nothing() {
        let (_dir, conn) = fresh();
        let created = create_event(&conn, &input("Keep")).unwrap();
        let bad = EventInput {
            title: "Changed".into(),
            participants: vec!["p".into()],
            ..scheduled("Changed", date(1, Some(13), None, None), Precision::Month)
        };
        assert_invalid(update_event(&conn, &created.id, &bad));
        assert_eq!(get_event(&conn, &created.id).unwrap(), created);
    }

    #[test]
    fn negative_year_is_accepted() {
        let (_dir, conn) = fresh();
        let inp = scheduled("Old", date(-500, Some(1), Some(1), None), Precision::Day);
        let created = create_event(&conn, &inp).unwrap();
        assert_eq!(get_event(&conn, &created.id).unwrap().start, inp.start);
    }

    #[test]
    fn delete_event_cascades_participants() {
        let (_dir, conn) = fresh();
        let created = create_event(
            &conn,
            &EventInput {
                participants: vec!["p1".into()],
                ..input("X")
            },
        )
        .unwrap();
        delete_event(&conn, &created.id).unwrap();
        let rows: i64 = conn
            .query_row("SELECT count(*) FROM event_participants", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 0);
        assert!(matches!(
            get_event(&conn, &created.id),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            delete_event(&conn, &created.id),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn works_on_project_file() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let lane = create_lane(&conn, "Main").unwrap();
        let event = create_event(
            &conn,
            &EventInput {
                lane_id: Some(lane.id.clone()),
                ..scheduled("E", date(2000, Some(1), None, None), Precision::Month)
            },
        )
        .unwrap();
        assert_eq!(list_events(&conn, Some(&lane.id)).unwrap(), vec![event]);
    }
}

#[cfg(test)]
mod lane_name_tests {
    use super::*;
    use crate::db::open::create_group;

    fn fresh() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        (dir, conn)
    }

    fn is_duplicate<T: std::fmt::Debug>(result: Result<T>) -> bool {
        matches!(result, Err(DbError::Invalid(msg)) if msg.contains("軌道名稱已存在"))
    }

    #[test]
    fn create_rejects_an_exact_duplicate() {
        let (_dir, conn) = fresh();
        create_lane(&conn, "主線").unwrap();
        assert!(is_duplicate(create_lane(&conn, "主線")));
    }

    #[test]
    fn names_match_regardless_of_case() {
        let (_dir, conn) = fresh();
        create_lane(&conn, "Alpha").unwrap();
        assert!(is_duplicate(create_lane(&conn, "ALPHA")));
    }

    #[test]
    fn names_match_after_nfc_normalisation() {
        let (_dir, conn) = fresh();
        create_lane(&conn, "caf\u{e9}").unwrap();
        assert!(is_duplicate(create_lane(&conn, "cafe\u{301}")));
    }

    #[test]
    fn names_match_ignoring_surrounding_spaces() {
        let (_dir, conn) = fresh();
        create_lane(&conn, "Beta").unwrap();
        assert!(is_duplicate(create_lane(&conn, "  Beta \t")));
    }

    #[test]
    fn rename_to_the_lanes_own_name_is_allowed() {
        let (_dir, conn) = fresh();
        let lane = create_lane(&conn, "Gamma").unwrap();
        assert_eq!(rename_lane(&conn, &lane.id, " gamma ").unwrap().name, " gamma ");
    }

    #[test]
    fn rename_rejects_another_lanes_name() {
        let (_dir, conn) = fresh();
        create_lane(&conn, "Delta").unwrap();
        let other = create_lane(&conn, "Epsilon").unwrap();
        assert!(is_duplicate(rename_lane(&conn, &other.id, "DELTA")));
    }
}
