//! Timeline lanes and the shared date rules. Events are entries, see `event_entries`.

use std::collections::HashSet;

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use super::calendar::{DateTimeParts, Origin, Part, Ruleset, ViolationCode, get_ruleset, validate_datetime};
use super::effective_events::list_effective_lanes;
use super::event_placements::has_overrides;
use super::handle::normalize_nfc;
use super::ids::new_id;
use super::open::{DbError, Result};
use super::tx::begin_write;
use super::types::{check_shape, normalize_color};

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
    pub shape: String,
    /// NULL is the neutral mark that lanes had before colors.
    pub color: Option<String>,
    /// The calendar the lane was created with. It cannot change.
    pub ruleset_id: String,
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
const GET_LANE: &str = "SELECT id, name, sort, shape, color, ruleset_id FROM lanes WHERE id = ?1";
const LIST_LANES: &str = "SELECT id, name, sort, shape, color, ruleset_id FROM lanes ORDER BY sort, id";

fn invalid(msg: &str) -> DbError {
    DbError::Invalid(msg.to_string())
}

pub(crate) fn lane_from_row(r: &Row, origin: LaneOrigin) -> rusqlite::Result<Lane> {
    Ok(Lane {
        id: r.get(0)?,
        name: r.get(1)?,
        sort: r.get(2)?,
        shape: r.get(3)?,
        color: r.get(4)?,
        ruleset_id: r.get(5)?,
        origin,
    })
}

fn get_lane(conn: &Connection, id: &str) -> Result<Lane> {
    conn.query_row(GET_LANE, [id], |r| lane_from_row(r, LaneOrigin::Own))
        .optional()?
        .ok_or_else(|| DbError::NotFound(format!("lane {id}")))
}

/// Checks the shape and color a lane is written with. A NULL color is the neutral mark.
fn lane_appearance(shape: &str, color: Option<&str>) -> Result<(String, Option<String>)> {
    check_shape(shape)?;
    let color = color.map(normalize_color).transpose()?;
    Ok((shape.to_owned(), color))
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

pub fn create_lane(conn: &Connection, name: &str, shape: &str, color: Option<&str>, ruleset_id: &str) -> Result<Lane> {
    let tx = begin_write(conn)?;
    ensure_lane_name_free(&tx, name, None)?;
    let (shape, color) = lane_appearance(shape, color)?;
    get_ruleset(&tx, ruleset_id, Origin::Project)?;
    let id = new_id();
    tx.execute(
        "INSERT INTO lanes (id, name, sort, shape, color, ruleset_id)
         VALUES (?1, ?2, (SELECT COALESCE(MAX(sort) + 1, 0) FROM lanes), ?3, ?4, ?5)",
        params![id, name, shape, color, ruleset_id],
    )?;
    tx.commit()?;
    get_lane(conn, &id)
}

pub fn list_lanes(conn: &Connection) -> Result<Vec<Lane>> {
    let mut stmt = conn.prepare(LIST_LANES)?;
    let lanes = stmt
        .query_map([], |r| lane_from_row(r, LaneOrigin::Own))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(lanes)
}

pub fn update_lane(
    conn: &Connection,
    id: &str,
    name: &str,
    shape: &str,
    color: Option<&str>,
    ruleset_id: &str,
) -> Result<Lane> {
    let tx = begin_write(conn)?;
    if get_lane(&tx, id)?.ruleset_id != ruleset_id {
        return Err(invalid("軌道的曆法不能更改 A lane's calendar cannot change"));
    }
    ensure_lane_name_free(&tx, name, Some(id))?;
    let (shape, color) = lane_appearance(shape, color)?;
    let n = tx.execute(
        "UPDATE lanes SET name = ?1, shape = ?2, color = ?3 WHERE id = ?4",
        params![name, shape, color, id],
    )?;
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

fn validate_date(ruleset: &Ruleset, d: &EventDate) -> Result<()> {
    let parts = DateTimeParts {
        year: Some(d.year),
        month: d.month,
        day: d.day,
        hour: d.hour,
        minute: None,
    };
    if let Some(violation) = validate_datetime(ruleset, &parts).first() {
        return Err(invalid(match violation.part {
            Part::Month => "month is not in the calendar 月份不在曆法中",
            Part::Day if violation.code == ViolationCode::NeedsMonth => "month is required when day or hour is set",
            Part::Day => "該月沒有這一天 The month has no such day",
            _ => "hour is not in the calendar 時數不在曆法中",
        }));
    }
    if d.month.is_none() && (d.day.is_some() || d.hour.is_some()) {
        return Err(invalid("month is required when day or hour is set"));
    }
    if d.day.is_none() && d.hour.is_some() {
        return Err(invalid("day is required when hour is set"));
    }
    Ok(())
}

pub(crate) fn finest_precision(d: &EventDate) -> Precision {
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
/// Rules shared by events and DATE_RANGE slot values: a set precision is no finer than the start's
/// fields, an end needs a start, and the end is not before the start. Dates are checked on `ruleset`.
pub(crate) fn validate_span(
    ruleset: &Ruleset,
    start: Option<&EventDate>,
    end: Option<&EventDate>,
    precision: Option<Precision>,
) -> Result<()> {
    match start {
        Some(start) => {
            validate_date(ruleset, start)?;
            if precision.is_some_and(|p| p > finest_precision(start)) {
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
        validate_date(ruleset, end)?;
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
        let a = create_lane(&conn, "Main", "circle", None, "gregorian").unwrap();
        let b = create_lane(&conn, "Side", "circle", None, "gregorian").unwrap();
        assert_eq!((a.sort, b.sort), (0, 1));
        assert_eq!(list_lanes(&conn).unwrap(), vec![a.clone(), b.clone()]);

        let renamed = update_lane(&conn, &a.id, "Plot", "circle", None, "gregorian").unwrap();
        assert_eq!(renamed.name, "Plot");
        delete_lane(&conn, &b.id).unwrap();
        assert_eq!(list_lanes(&conn).unwrap(), vec![renamed]);
        assert_eq!(serde_json::to_value(LaneOrigin::Group).unwrap(), "group");

        assert!(matches!(
            delete_lane(&conn, "missing"),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            update_lane(&conn, "missing", "x", "circle", None, "gregorian"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn reorder_lanes_checks_its_input() {
        let (_dir, conn) = fresh();
        let a = create_lane(&conn, "A", "circle", None, "gregorian").unwrap();
        let b = create_lane(&conn, "B", "circle", None, "gregorian").unwrap();
        let c = create_lane(&conn, "C", "circle", None, "gregorian").unwrap();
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
    fn lane_calendar_is_checked_on_create_and_fixed_after() {
        use crate::db::calendar::{Month, RulesetInput, create_ruleset};
        let (_dir, conn) = fresh();
        let dune = create_ruleset(
            &conn,
            &RulesetInput {
                name: "Dune".into(),
                hours_per_day: 24,
                minutes_per_hour: 60,
                offset_hours: 0,
                months: vec![Month { name: "a".into(), days: 10 }],
            },
        )
        .unwrap();
        assert!(matches!(
            create_lane(&conn, "Far", "circle", None, "missing"),
            Err(DbError::NotFound(_))
        ));
        let lane = create_lane(&conn, "Dune lane", "circle", None, &dune.id).unwrap();
        assert_eq!(lane.ruleset_id, dune.id);
        assert_eq!(create_lane(&conn, "Plain", "circle", None, "gregorian").unwrap().ruleset_id, "gregorian");
        assert!(is_invalid(update_lane(&conn, &lane.id, "Dune lane", "circle", None, "gregorian")));
        assert_eq!(
            update_lane(&conn, &lane.id, "Renamed", "circle", None, &dune.id).unwrap().ruleset_id,
            dune.id
        );
    }

    fn is_duplicate<T: std::fmt::Debug>(result: Result<T>) -> bool {
        matches!(result, Err(DbError::Invalid(msg)) if msg.contains("軌道名稱已存在"))
    }

    #[test]
    fn create_rejects_an_exact_duplicate() {
        let (_dir, conn) = fresh();
        create_lane(&conn, "主線", "circle", None, "gregorian").unwrap();
        assert!(is_duplicate(create_lane(&conn, "主線", "circle", None, "gregorian")));
    }

    #[test]
    fn names_match_regardless_of_case() {
        let (_dir, conn) = fresh();
        create_lane(&conn, "Alpha", "circle", None, "gregorian").unwrap();
        assert!(is_duplicate(create_lane(&conn, "ALPHA", "circle", None, "gregorian")));
    }

    #[test]
    fn names_match_after_nfc_normalisation() {
        let (_dir, conn) = fresh();
        create_lane(&conn, "caf\u{e9}", "circle", None, "gregorian").unwrap();
        assert!(is_duplicate(create_lane(&conn, "cafe\u{301}", "circle", None, "gregorian")));
    }

    #[test]
    fn names_match_ignoring_surrounding_spaces() {
        let (_dir, conn) = fresh();
        create_lane(&conn, "Beta", "circle", None, "gregorian").unwrap();
        assert!(is_duplicate(create_lane(&conn, "  Beta \t", "circle", None, "gregorian")));
    }

    #[test]
    fn rename_to_the_lanes_own_name_is_allowed() {
        let (_dir, conn) = fresh();
        let lane = create_lane(&conn, "Gamma", "circle", None, "gregorian").unwrap();
        assert_eq!(update_lane(&conn, &lane.id, " gamma ", "circle", None, "gregorian").unwrap().name, " gamma ");
    }

    #[test]
    fn rename_rejects_another_lanes_name() {
        let (_dir, conn) = fresh();
        create_lane(&conn, "Delta", "circle", None, "gregorian").unwrap();
        let other = create_lane(&conn, "Epsilon", "circle", None, "gregorian").unwrap();
        assert!(is_duplicate(update_lane(&conn, &other.id, "DELTA", "circle", None, "gregorian")));
    }

    fn is_invalid<T: std::fmt::Debug>(result: Result<T>) -> bool {
        matches!(result, Err(DbError::Invalid(_)))
    }

    #[test]
    fn lane_appearance_is_validated_and_stored() {
        let (_dir, conn) = fresh();
        let a = create_lane(&conn, "A", "hexagon", Some("#A1B2C3"), "gregorian").unwrap();
        assert_eq!((a.shape.as_str(), a.color.as_deref()), ("hexagon", Some("#a1b2c3")));
        let plain = create_lane(&conn, "B", "circle", None, "gregorian").unwrap();
        assert_eq!(plain.color, None);
        assert!(is_invalid(create_lane(&conn, "C", "square", None, "gregorian")));
        assert!(is_invalid(create_lane(&conn, "C", "circle", Some("red"), "gregorian")));
        assert!(is_invalid(update_lane(&conn, &a.id, "A", "", None, "gregorian")));
        assert!(is_invalid(update_lane(&conn, &a.id, "A", "circle", Some("#12345"), "gregorian")));
        let updated = update_lane(&conn, &a.id, "A", "rounded-square", Some("entity-event"), "gregorian").unwrap();
        assert_eq!(
            (updated.shape.as_str(), updated.color.as_deref()),
            ("rounded-square", Some("entity-event"))
        );
        let cleared = update_lane(&conn, &a.id, "A", "circle", None, "gregorian").unwrap();
        assert_eq!(cleared.color, None);
        assert_eq!(list_lanes(&conn).unwrap(), vec![cleared, plain]);
    }
}
