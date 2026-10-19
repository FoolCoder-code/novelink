//! The value of a DATE_RANGE slot: an optional start and end, a precision, and an optional ruleset.
//! Empty parts are filled before the timeline event rules check it. Dates are checked on the ruleset they name.

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use super::calendar::event_ruleset;
use super::events::{EventDate, Precision, validate_span};
use super::open::{DbError, Result};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DateRange {
    pub start: Option<EventDate>,
    pub end: Option<EventDate>,
    pub precision: Option<Precision>,
    pub ruleset_id: Option<String>,
}

/// Fills the empty parts of a span with the first units, and an empty end with the start.
/// A missing start with an end is refused. Runs before `validate_span`.
pub fn normalize_span(
    start: Option<EventDate>,
    end: Option<EventDate>,
) -> Result<(Option<EventDate>, Option<EventDate>)> {
    match start.map(fill_first_units) {
        Some(start) => {
            let end = end.map_or_else(|| start.clone(), fill_first_units);
            Ok((Some(start), Some(end)))
        }
        None if end.is_some() => Err(DbError::Invalid("end requires start".into())),
        None => Ok((None, None)),
    }
}

/// Months and days count from 1 and hours from 0 on every ruleset, so these are its first units.
fn fill_first_units(date: EventDate) -> EventDate {
    EventDate {
        year: date.year,
        month: date.month.or(Some(1)),
        day: date.day.or(Some(1)),
        hour: date.hour.or(Some(0)),
    }
}

/// Normalizes a DATE_RANGE `value_json` and checks it with the event rules on its ruleset. Returns the filled JSON.
pub fn normalize_date_range_json(conn: &Connection, json: &str) -> Result<String> {
    let range: DateRange = serde_json::from_str(json)
        .map_err(|e| DbError::Invalid(format!("value_json: {e}")))?;
    let (start, end) = normalize_span(range.start, range.end)?;
    let ruleset = event_ruleset(conn, range.ruleset_id.as_deref())?;
    validate_span(&ruleset, start.as_ref(), end.as_ref(), range.precision)?;
    serde_json::to_string(&DateRange { start, end, ..range })
        .map_err(|e| DbError::Invalid(format!("value_json: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::calendar::{Month, RulesetInput, create_ruleset};
    use crate::db::open::create_group;

    fn fresh() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        (dir, conn)
    }

    fn is_invalid(conn: &Connection, json: &str) -> bool {
        matches!(normalize_date_range_json(conn, json), Err(DbError::Invalid(_)))
    }

    fn normalized(conn: &Connection, json: &str) -> DateRange {
        serde_json::from_str(&normalize_date_range_json(conn, json).unwrap()).unwrap()
    }

    fn date(year: i64, month: Option<i64>, day: Option<i64>, hour: Option<i64>) -> Option<EventDate> {
        Some(EventDate { year, month, day, hour })
    }

    #[test]
    fn accepts_point_range_and_empty_values() {
        let (_dir, conn) = fresh();
        normalize_date_range_json(&conn, r#"{"start":null,"end":null,"precision":null}"#).unwrap();
        normalize_date_range_json(&conn, r#"{"start":{"year":1200,"month":2,"day":28,"hour":9},"end":{"year":1200,"month":2,"day":29,"hour":null},"precision":"hour","rulesetId":"gregorian"}"#).unwrap();
    }

    #[test]
    fn fills_empty_parts_with_the_first_units() {
        let (_dir, conn) = fresh();
        let range = normalized(&conn, r#"{"start":{"year":1200,"month":null,"day":null,"hour":null},"end":null,"precision":"year"}"#);
        assert_eq!(range.start, date(1200, Some(1), Some(1), Some(0)));
        assert_eq!(range.end, range.start);
        assert_eq!(range.precision, Some(Precision::Year));
    }

    #[test]
    fn keeps_given_parts_and_fills_the_rest() {
        let (_dir, conn) = fresh();
        let range = normalized(&conn, r#"{"start":{"year":1200,"month":5,"day":null,"hour":null},"end":{"year":1201,"month":null,"day":null,"hour":6},"precision":null}"#);
        assert_eq!(range.start, date(1200, Some(5), Some(1), Some(0)));
        assert_eq!(range.end, date(1201, Some(1), Some(1), Some(6)));
        assert_eq!(range.precision, None);
    }

    #[test]
    fn rejects_broken_dates_and_order() {
        let (_dir, conn) = fresh();
        assert!(is_invalid(&conn, r#"{"start":{"year":1200,"month":13,"day":null,"hour":null},"end":null,"precision":"month"}"#));
        assert!(is_invalid(&conn, r#"{"start":{"year":1201,"month":2,"day":29,"hour":null},"end":null,"precision":"day"}"#));
        assert!(is_invalid(&conn, r#"{"start":{"year":1200,"month":5,"day":1,"hour":null},"end":{"year":1199,"month":5,"day":1,"hour":null},"precision":"day"}"#));
    }

    #[test]
    fn rejects_end_without_start_and_precision_without_start() {
        let (_dir, conn) = fresh();
        assert!(is_invalid(&conn, r#"{"start":null,"end":{"year":1200,"month":null,"day":null,"hour":null},"precision":null}"#));
        assert!(is_invalid(&conn, r#"{"start":null,"end":null,"precision":"year"}"#));
    }

    #[test]
    fn rejects_malformed_json() {
        let (_dir, conn) = fresh();
        assert!(is_invalid(&conn, "not json"));
        assert!(is_invalid(&conn, r#"{"start":"1200"}"#));
    }

    #[test]
    fn custom_calendar_dates_follow_its_months_and_hours() {
        let (_dir, conn) = fresh();
        let months = (1..=13).map(|i| Month { name: format!("M{i}"), days: 28 }).collect();
        let id = create_ruleset(
            &conn,
            &RulesetInput {
                name: "Moon".into(),
                hours_per_day: 20,
                minutes_per_hour: 60,
                offset_hours: 0,
                months,
            },
        )
        .unwrap()
        .id;
        let json = |start: &str| format!(r#"{{"start":{start},"end":null,"precision":"hour","rulesetId":"{id}"}}"#);
        let range = normalized(&conn, &json(r#"{"year":1,"month":13,"day":28,"hour":19}"#));
        assert_eq!(range.start, date(1, Some(13), Some(28), Some(19)));
        assert!(is_invalid(&conn, &json(r#"{"year":1,"month":14,"day":1,"hour":0}"#)));
        assert!(is_invalid(&conn, &json(r#"{"year":1,"month":2,"day":29,"hour":0}"#)));
        assert!(is_invalid(&conn, &json(r#"{"year":1,"month":1,"day":1,"hour":20}"#)));
        let missing = r#"{"start":{"year":1,"month":1,"day":1,"hour":0},"end":null,"precision":"hour","rulesetId":"missing"}"#;
        assert!(matches!(normalize_date_range_json(&conn, missing), Err(DbError::NotFound(_))));
    }

    #[test]
    fn gregorian_leap_years_and_month_lengths_are_unchanged() {
        let (_dir, conn) = fresh();
        normalized(&conn, r#"{"start":{"year":1200,"month":2,"day":29,"hour":23},"end":null,"precision":"hour","rulesetId":null}"#);
        assert!(is_invalid(&conn, r#"{"start":{"year":1201,"month":2,"day":29,"hour":null},"end":null,"precision":"day","rulesetId":null}"#));
        assert!(is_invalid(&conn, r#"{"start":{"year":1200,"month":4,"day":31,"hour":null},"end":null,"precision":"day","rulesetId":null}"#));
        assert!(is_invalid(&conn, r#"{"start":{"year":1200,"month":1,"day":1,"hour":24},"end":null,"precision":"hour","rulesetId":null}"#));
    }
}
