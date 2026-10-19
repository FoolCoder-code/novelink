//! The value of a DATE_RANGE slot: an optional start and end, a precision, and an optional ruleset.
//! Empty parts are filled before the timeline event rules check it. Months are checked on the Gregorian calendar.

use serde::{Deserialize, Serialize};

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

/// Normalizes a DATE_RANGE `value_json` and checks it with the event rules. Returns the filled JSON.
pub fn normalize_date_range_json(json: &str) -> Result<String> {
    let range: DateRange = serde_json::from_str(json)
        .map_err(|e| DbError::Invalid(format!("value_json: {e}")))?;
    let (start, end) = normalize_span(range.start, range.end)?;
    validate_span(start.as_ref(), end.as_ref(), range.precision)?;
    serde_json::to_string(&DateRange { start, end, ..range })
        .map_err(|e| DbError::Invalid(format!("value_json: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn is_invalid(json: &str) -> bool {
        matches!(normalize_date_range_json(json), Err(DbError::Invalid(_)))
    }

    fn normalized(json: &str) -> DateRange {
        serde_json::from_str(&normalize_date_range_json(json).unwrap()).unwrap()
    }

    fn date(year: i64, month: Option<i64>, day: Option<i64>, hour: Option<i64>) -> Option<EventDate> {
        Some(EventDate { year, month, day, hour })
    }

    #[test]
    fn accepts_point_range_and_empty_values() {
        normalize_date_range_json(r#"{"start":null,"end":null,"precision":null}"#).unwrap();
        normalize_date_range_json(r#"{"start":{"year":1200,"month":2,"day":28,"hour":9},"end":{"year":1200,"month":2,"day":29,"hour":null},"precision":"hour","rulesetId":"gregorian"}"#).unwrap();
    }

    #[test]
    fn fills_empty_parts_with_the_first_units() {
        let range = normalized(r#"{"start":{"year":1200,"month":null,"day":null,"hour":null},"end":null,"precision":"year"}"#);
        assert_eq!(range.start, date(1200, Some(1), Some(1), Some(0)));
        assert_eq!(range.end, range.start);
        assert_eq!(range.precision, Some(Precision::Year));
    }

    #[test]
    fn keeps_given_parts_and_fills_the_rest() {
        let range = normalized(r#"{"start":{"year":1200,"month":5,"day":null,"hour":null},"end":{"year":1201,"month":null,"day":null,"hour":6},"precision":null}"#);
        assert_eq!(range.start, date(1200, Some(5), Some(1), Some(0)));
        assert_eq!(range.end, date(1201, Some(1), Some(1), Some(6)));
        assert_eq!(range.precision, None);
    }

    #[test]
    fn rejects_broken_dates_and_order() {
        assert!(is_invalid(r#"{"start":{"year":1200,"month":13,"day":null,"hour":null},"end":null,"precision":"month"}"#));
        assert!(is_invalid(r#"{"start":{"year":1201,"month":2,"day":29,"hour":null},"end":null,"precision":"day"}"#));
        assert!(is_invalid(r#"{"start":{"year":1200,"month":5,"day":1,"hour":null},"end":{"year":1199,"month":5,"day":1,"hour":null},"precision":"day"}"#));
    }

    #[test]
    fn rejects_end_without_start_and_precision_without_start() {
        assert!(is_invalid(r#"{"start":null,"end":{"year":1200,"month":null,"day":null,"hour":null},"precision":null}"#));
        assert!(is_invalid(r#"{"start":null,"end":null,"precision":"year"}"#));
    }

    #[test]
    fn rejects_malformed_json() {
        assert!(is_invalid("not json"));
        assert!(is_invalid(r#"{"start":"1200"}"#));
    }
}
