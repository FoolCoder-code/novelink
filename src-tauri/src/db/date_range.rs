//! The value of a DATE_RANGE slot: an optional start and end, a precision, and an optional ruleset.
//! Validated with the timeline event rules. Months are checked on the Gregorian calendar.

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

/// Rejects a DATE_RANGE `value_json` that is not valid JSON or breaks the event date rules.
pub fn validate_date_range_json(json: &str) -> Result<()> {
    let range: DateRange = serde_json::from_str(json)
        .map_err(|e| DbError::Invalid(format!("value_json: {e}")))?;
    validate_span(range.start.as_ref(), range.end.as_ref(), range.precision)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn is_invalid(json: &str) -> bool {
        matches!(validate_date_range_json(json), Err(DbError::Invalid(_)))
    }

    #[test]
    fn accepts_point_range_and_empty_values() {
        validate_date_range_json(r#"{"start":null,"end":null,"precision":null}"#).unwrap();
        validate_date_range_json(r#"{"start":{"year":1200,"month":null,"day":null,"hour":null},"end":null,"precision":"year"}"#).unwrap();
        validate_date_range_json(r#"{"start":{"year":1200,"month":2,"day":28,"hour":9},"end":{"year":1200,"month":2,"day":29,"hour":null},"precision":"hour","rulesetId":"gregorian"}"#).unwrap();
    }

    #[test]
    fn rejects_broken_dates_and_order() {
        assert!(is_invalid(r#"{"start":{"year":1200,"month":13,"day":null,"hour":null},"end":null,"precision":"month"}"#));
        assert!(is_invalid(r#"{"start":{"year":1201,"month":2,"day":29,"hour":null},"end":null,"precision":"day"}"#));
        assert!(is_invalid(r#"{"start":{"year":1200,"month":5,"day":1,"hour":null},"end":{"year":1199,"month":5,"day":1,"hour":null},"precision":"day"}"#));
    }

    #[test]
    fn rejects_precision_finer_than_fields_and_missing_start_parts() {
        assert!(is_invalid(r#"{"start":{"year":1200,"month":null,"day":null,"hour":null},"end":null,"precision":"day"}"#));
        assert!(is_invalid(r#"{"start":{"year":1200,"month":5,"day":null,"hour":null},"end":null,"precision":null}"#));
        assert!(is_invalid(r#"{"start":null,"end":{"year":1200,"month":null,"day":null,"hour":null},"precision":null}"#));
        assert!(is_invalid(r#"{"start":null,"end":null,"precision":"year"}"#));
    }

    #[test]
    fn rejects_malformed_json() {
        assert!(is_invalid("not json"));
        assert!(is_invalid(r#"{"start":"1200"}"#));
    }
}
