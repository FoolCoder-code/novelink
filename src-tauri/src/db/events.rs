//! Timeline lanes and the shared date rules. Events are entries, see `event_entries`.

use std::collections::HashSet;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use super::calendar::{DateTimeParts, gregorian, validate_datetime};
use super::effective_events::list_effective_lanes;
use super::event_placements::has_overrides;
use super::handle::normalize_nfc;
use super::ids::new_id;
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
const GET_LANE: &str = "SELECT id, name, sort FROM lanes WHERE id = ?1";
const LIST_LANES: &str = "SELECT id, name, sort FROM lanes ORDER BY sort, id";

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

/// Deletes the lane. Its placements read as no lane. A project's overrides that name it are set to
/// no lane, so the group's default lane does not come back.
pub fn delete_lane(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    let n = tx.execute("DELETE FROM lanes WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(DbError::NotFound(format!("lane {id}")));
    }
    tx.execute("DELETE FROM event_placements WHERE lane_id = ?1", [id])?;
    if has_overrides(&tx)? {
        tx.execute(
            "UPDATE event_placement_overrides SET lane_id = NULL WHERE lane_id = ?1",
            [id],
        )?;
    }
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

pub(crate) fn date_key(d: &EventDate) -> (i64, i64, i64, i64) {
    (
        d.year,
        d.month.unwrap_or(1),
        d.day.unwrap_or(1),
        d.hour.unwrap_or(0),
    )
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

/// `None` clears the lane and is always allowed. A set lane must be an own or group lane.
pub(crate) fn ensure_lane_exists(conn: &Connection, lane_id: Option<&str>) -> Result<()> {
    let Some(id) = lane_id else {
        return Ok(());
    };
    if list_effective_lanes(conn)?.iter().any(|lane| lane.id == id) {
        return Ok(());
    }
    Err(invalid("軌道不存在 Lane does not exist"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open::create_group;

    fn fresh() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        (dir, conn)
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
