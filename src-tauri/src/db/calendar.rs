//! Calendar rulesets: a named month list with time units. A project also sees its group's rulesets, read-only.
//! The built-in Gregorian ruleset lives in code. Its leap rule is the only day rule fixed lists cannot express.

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use super::effective_entries::group_available;
use super::events::{EventDate, Precision};
use super::ids::new_id;
use super::open::{DbError, Result};
use super::tx::begin_write;
use super::types::clean_name;

pub const GREGORIAN_ID: &str = "gregorian";
const GREGORIAN_NAME: &str = "公曆 Gregorian";
/// The interface shows the built-in calendar as either of these, by language, so no other calendar may take them.
const GREGORIAN_SHOWN: [&str; 2] = ["公曆", "Gregorian"];
const MAX_MONTHS: usize = 99;
/// Matches the CHECK bounds in the migration.
const MAX_UNITS: i64 = 999;
/// About 114 million years of 24 hours. Keeps `absolute_hours` far from i64 overflow.
pub const MAX_OFFSET_HOURS: i64 = 1_000_000_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LeapRule {
    None,
    /// The second month has one extra day in Gregorian leap years.
    Gregorian,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Month {
    pub name: String,
    pub days: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ruleset {
    pub id: String,
    pub name: String,
    pub hours_per_day: i64,
    pub minutes_per_hour: i64,
    pub months: Vec<Month>,
    pub leap: LeapRule,
    /// Hours from the Gregorian origin to this calendar's year 0. The built-in one is 0.
    #[serde(default)]
    pub offset_hours: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Origin {
    Builtin,
    Group,
    Project,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveRuleset {
    #[serde(flatten)]
    pub ruleset: Ruleset,
    pub origin: Origin,
    /// Derived on read: the hours in a common year. Custom calendars have no leap years.
    pub year_hours: i64,
}

impl EffectiveRuleset {
    pub fn new(ruleset: Ruleset, origin: Origin) -> Self {
        let year_hours = ruleset.months.iter().map(|m| m.days).sum::<i64>() * ruleset.hours_per_day;
        Self { ruleset, origin, year_hours }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RulesetInput {
    pub name: String,
    pub hours_per_day: i64,
    pub minutes_per_hour: i64,
    pub months: Vec<Month>,
    pub offset_hours: i64,
}

/// Every part is optional. Numbers are signed so that bad input becomes a violation, not a parse error.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct DateTimeParts {
    pub year: Option<i64>,
    pub month: Option<i64>,
    pub day: Option<i64>,
    pub hour: Option<i64>,
    pub minute: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Part {
    Month,
    Day,
    Hour,
    Minute,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ViolationCode {
    OutOfRange,
    NeedsMonth,
    NeedsHour,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Violation {
    pub part: Part,
    pub code: ViolationCode,
}

pub fn is_gregorian_leap(year: i64) -> bool {
    year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
}

/// The built-in Gregorian ruleset. Its id is reserved and it is never stored.
pub fn gregorian() -> Ruleset {
    const NAMES: [&str; 12] = [
        "一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月",
        "十二月",
    ];
    const DAYS: [i64; 12] = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    Ruleset {
        id: GREGORIAN_ID.into(),
        name: GREGORIAN_NAME.into(),
        hours_per_day: 24,
        minutes_per_hour: 60,
        months: NAMES
            .iter()
            .zip(DAYS.iter().copied())
            .map(|(name, days)| Month {
                name: (*name).into(),
                days,
            })
            .collect(),
        leap: LeapRule::Gregorian,
        offset_hours: 0,
    }
}

fn month_index(ruleset: &Ruleset, month: i64) -> Option<usize> {
    let index = usize::try_from(month.checked_sub(1)?).ok()?;
    (index < ruleset.months.len()).then_some(index)
}

/// A missing year allows the leap day, since the year is unknown.
fn days_in(ruleset: &Ruleset, index: usize, year: Option<i64>) -> i64 {
    let base = ruleset.months[index].days;
    let leap_month = ruleset.leap == LeapRule::Gregorian && index == 1;
    let leap = year.is_none_or(is_gregorian_leap);
    if leap_month && leap { base + 1 } else { base }
}

/// Leap years in `[0, year)`, counted only by the Gregorian rule. Works for negative years too.
fn leap_years_before(ruleset: &Ruleset, year: i64) -> i64 {
    if ruleset.leap == LeapRule::None {
        return 0;
    }
    let count = |y: i64| y.div_euclid(4) - y.div_euclid(100) + y.div_euclid(400);
    count(year - 1) + 1
}

/// Days from year 0 to the first day of `year`.
fn year_start(ruleset: &Ruleset, year: i64) -> i64 {
    let length: i64 = ruleset.months.iter().map(|m| m.days).sum();
    year * length + leap_years_before(ruleset, year)
}

/// Days from 1970-01-01 to a day, counted on the ruleset's calendar. Negative before that day.
fn epoch_days(ruleset: &Ruleset, year: i64, month_slot: usize, day: i64) -> i64 {
    let before_month: i64 = (0..month_slot).map(|i| days_in(ruleset, i, Some(year))).sum();
    year_start(ruleset, year) - year_start(ruleset, 1970) + before_month + day - 1
}

/// The inverse of `epoch_days`: the year, the zero-based month slot and the day.
fn civil_from_epoch_days(ruleset: &Ruleset, days: i64) -> (i64, usize, i64) {
    let absolute = days + year_start(ruleset, 1970);
    let length: i64 = ruleset.months.iter().map(|m| m.days).sum::<i64>().max(1);
    let mut year = match ruleset.leap {
        LeapRule::Gregorian => (absolute * 400).div_euclid(146_097),
        LeapRule::None => absolute.div_euclid(length),
    };
    while year_start(ruleset, year) > absolute {
        year -= 1;
    }
    while year_start(ruleset, year + 1) <= absolute {
        year += 1;
    }
    let mut rest = absolute - year_start(ruleset, year);
    let last = ruleset.months.len() - 1;
    for slot in 0..last {
        let len = days_in(ruleset, slot, Some(year));
        if rest < len {
            return (year, slot, rest + 1);
        }
        rest -= len;
    }
    (year, last, rest + 1)
}

/// The 1-based month as a slot in the ruleset's months. Out-of-range months clamp to the nearest.
fn month_slot(ruleset: &Ruleset, month: i64) -> usize {
    (month - 1).clamp(0, ruleset.months.len() as i64 - 1) as usize
}

/// Lowers a day past the end of its month. Dates without a month or day keep the first unit.
fn clamped_day(ruleset: &Ruleset, date: &EventDate) -> i64 {
    match (date.month, date.day) {
        (Some(month), Some(day)) => {
            day.min(days_in(ruleset, month_slot(ruleset, month), Some(date.year)))
        }
        _ => date.day.unwrap_or(1),
    }
}

/// Position of a date in `precision` units on the ruleset's calendar, from 1970-01-01 for days and
/// from year 0 for years and months. Missing fields count as the first unit, and a day the month lacks is clamped.
pub fn index_at(ruleset: &Ruleset, date: &EventDate, precision: Precision) -> i64 {
    let month = date.month.unwrap_or(1);
    let months = ruleset.months.len() as i64;
    match precision {
        Precision::Year => date.year,
        Precision::Month => date.year * months + month - 1,
        Precision::Day | Precision::Hour => {
            let days = epoch_days(
                ruleset,
                date.year,
                month_slot(ruleset, month),
                clamped_day(ruleset, date),
            );
            match precision {
                Precision::Hour => days * ruleset.hours_per_day + date.hour.unwrap_or(0),
                _ => days,
            }
        }
    }
}

/// The complete date at an index from `index_at`. Fields finer than `precision` take their first value.
pub fn date_at_index(ruleset: &Ruleset, index: i64, precision: Precision) -> EventDate {
    let months = ruleset.months.len() as i64;
    match precision {
        Precision::Year => EventDate {
            year: index,
            month: Some(1),
            day: Some(1),
            hour: Some(0),
        },
        Precision::Month => {
            let year = index.div_euclid(months);
            EventDate {
                year,
                month: Some(index - year * months + 1),
                day: Some(1),
                hour: Some(0),
            }
        }
        Precision::Day | Precision::Hour => {
            let hours = if precision == Precision::Hour { ruleset.hours_per_day } else { 1 };
            let days = index.div_euclid(hours);
            let (year, slot, day) = civil_from_epoch_days(ruleset, days);
            EventDate {
                year,
                month: Some(slot as i64 + 1),
                day: Some(day),
                hour: Some(index - days * hours),
            }
        }
    }
}

/// Hours from the Gregorian origin (year 0, month 1, day 1, hour 0) to `date`. Each calendar's year 0 sits at its offset.
pub fn absolute_hours(ruleset: &Ruleset, date: &EventDate) -> i64 {
    ruleset.offset_hours + index_at(ruleset, date, Precision::Hour) - origin_index(ruleset)
}

/// The inverse of `absolute_hours`. The minute is always 0, since hours are the finest unit.
pub fn date_at_absolute(ruleset: &Ruleset, hours: i64) -> DateTimeParts {
    let date = date_at_index(
        ruleset,
        hours - ruleset.offset_hours + origin_index(ruleset),
        Precision::Hour,
    );
    DateTimeParts {
        year: Some(date.year),
        month: date.month,
        day: date.day,
        hour: date.hour,
        minute: Some(0),
    }
}

/// The `index_at` of this calendar's year 0, month 1, day 1, hour 0. `index_at` counts from 1970.
fn origin_index(ruleset: &Ruleset) -> i64 {
    index_at(ruleset, &EventDate { year: 0, month: Some(1), day: Some(1), hour: Some(0) }, Precision::Hour)
}

/// Checks each present part in order: month, day, hour, minute. The year is never out of range.
/// A day is checked only against a valid month, and a month that is out of range is reported once.
pub fn validate_datetime(ruleset: &Ruleset, parts: &DateTimeParts) -> Vec<Violation> {
    let mut out = Vec::new();
    let mut push = |part, code| out.push(Violation { part, code });
    let index = parts.month.and_then(|m| month_index(ruleset, m));
    if parts.month.is_some() && index.is_none() {
        push(Part::Month, ViolationCode::OutOfRange);
    }
    match (parts.day, index) {
        (Some(_), None) if parts.month.is_none() => push(Part::Day, ViolationCode::NeedsMonth),
        (Some(day), Some(i)) if day < 1 || day > days_in(ruleset, i, parts.year) => {
            push(Part::Day, ViolationCode::OutOfRange)
        }
        _ => {}
    }
    if parts.hour.is_some_and(|h| h < 0 || h >= ruleset.hours_per_day) {
        push(Part::Hour, ViolationCode::OutOfRange);
    }
    if let Some(minute) = parts.minute {
        if parts.hour.is_none() {
            push(Part::Minute, ViolationCode::NeedsHour);
        }
        if minute < 0 || minute >= ruleset.minutes_per_hour {
            push(Part::Minute, ViolationCode::OutOfRange);
        }
    }
    out
}

fn head_rows(conn: &Connection, schema: &str, id: Option<&str>) -> Result<Vec<(String, String, i64, i64, i64)>> {
    let sql = format!(
        "SELECT id, name, hours_per_day, minutes_per_hour, offset_hours FROM {schema}.calendar_rulesets
         WHERE ?1 IS NULL OR id = ?1 ORDER BY sort, id"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn months_of(conn: &Connection, schema: &str, ruleset_id: &str) -> Result<Vec<Month>> {
    let sql = format!("SELECT name, days FROM {schema}.calendar_months WHERE ruleset_id = ?1 ORDER BY ordinal");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([ruleset_id], |r| {
        Ok(Month {
            name: r.get(0)?,
            days: r.get(1)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// `schema` is only ever `"main"` or `"grp"`, never user input.
fn load_rulesets(conn: &Connection, schema: &str, id: Option<&str>) -> Result<Vec<Ruleset>> {
    head_rows(conn, schema, id)?
        .into_iter()
        .map(|(id, name, hours_per_day, minutes_per_hour, offset_hours)| -> Result<Ruleset> {
            let months = months_of(conn, schema, &id)?;
            Ok(Ruleset {
                id,
                name,
                hours_per_day,
                minutes_per_hour,
                months,
                leap: LeapRule::None,
                offset_hours,
            })
        })
        .collect()
}

fn names_in(conn: &Connection, schema: &str) -> Result<Vec<(String, String)>> {
    let sql = format!("SELECT id, name FROM {schema}.calendar_rulesets");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// The built-in first, then the group's (project windows only), then `own`. `own` is `Group` or `Project`.
pub fn list_rulesets(conn: &Connection, own: Origin) -> Result<Vec<EffectiveRuleset>> {
    let mut out = vec![EffectiveRuleset::new(gregorian(), Origin::Builtin)];
    let mut push = |rulesets: Vec<Ruleset>, origin| {
        out.extend(rulesets.into_iter().map(|ruleset| EffectiveRuleset::new(ruleset, origin)));
    };
    if group_available(conn)? {
        push(load_rulesets(conn, "grp", None)?, Origin::Group);
    }
    push(load_rulesets(conn, "main", None)?, own);
    Ok(out)
}

pub fn get_ruleset(conn: &Connection, id: &str, own: Origin) -> Result<EffectiveRuleset> {
    list_rulesets(conn, own)?
        .into_iter()
        .find(|r| r.ruleset.id == id)
        .ok_or_else(|| DbError::NotFound(format!("calendar ruleset {id}")))
}

/// The ruleset that counts an event's date. A missing id is the built-in Gregorian ruleset.
pub fn event_ruleset(conn: &Connection, ruleset_id: Option<&str>) -> Result<Ruleset> {
    match ruleset_id {
        None => Ok(gregorian()),
        Some(id) => Ok(get_ruleset(conn, id, Origin::Project)?.ruleset),
    }
}

fn clean_input(input: &RulesetInput) -> Result<RulesetInput> {
    let name = clean_name(&input.name)?.to_string();
    check_units("hours per day", input.hours_per_day)?;
    check_units("minutes per hour", input.minutes_per_hour)?;
    if !(-MAX_OFFSET_HOURS..=MAX_OFFSET_HOURS).contains(&input.offset_hours) {
        return Err(DbError::Invalid(format!("offset hours must be -{MAX_OFFSET_HOURS} to {MAX_OFFSET_HOURS}")));
    }
    if input.months.is_empty() || input.months.len() > MAX_MONTHS {
        return Err(DbError::Invalid(format!("months must be 1 to {MAX_MONTHS}")));
    }
    let months = input
        .months
        .iter()
        .map(|m| -> Result<Month> {
            check_units("days in a month", m.days)?;
            Ok(Month {
                name: clean_name(&m.name)?.to_string(),
                days: m.days,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(RulesetInput {
        name,
        hours_per_day: input.hours_per_day,
        minutes_per_hour: input.minutes_per_hour,
        offset_hours: input.offset_hours,
        months,
    })
}

fn check_units(what: &str, value: i64) -> Result<()> {
    if (1..=MAX_UNITS).contains(&value) {
        Ok(())
    } else {
        Err(DbError::Invalid(format!("{what} must be 1 to {MAX_UNITS}")))
    }
}

/// Names are unique across the built-in, the group's and the project's rulesets. `except` is the id being renamed.
fn ensure_name_free(conn: &Connection, name: &str, except: Option<&str>) -> Result<()> {
    let mut taken = vec![(GREGORIAN_ID.to_string(), GREGORIAN_NAME.to_string())];
    taken.extend(names_in(conn, "main")?);
    if group_available(conn)? {
        taken.extend(names_in(conn, "grp")?);
    }
    // A calendar named so before the names were reserved keeps its name through later edits; no other may take it.
    let keeps = except.is_some_and(|id| taken.iter().any(|(own, own_name)| own == id && own_name == name));
    if !keeps {
        taken.extend(GREGORIAN_SHOWN.iter().map(|shown| (GREGORIAN_ID.to_string(), shown.to_string())));
    }
    let clash = taken
        .iter()
        .any(|(id, taken_name)| taken_name == name && Some(id.as_str()) != except);
    if clash {
        return Err(DbError::Invalid(format!("calendar name already used: {name}")));
    }
    Ok(())
}

/// Only rows in this file can change. The built-in and the group's rulesets are refused with a reason.
fn ensure_own(conn: &Connection, id: &str) -> Result<()> {
    if id == GREGORIAN_ID {
        return Err(DbError::Invalid("the built-in calendar is read-only".into()));
    }
    let own: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM calendar_rulesets WHERE id = ?1)",
        [id],
        |r| r.get(0),
    )?;
    if own {
        return Ok(());
    }
    if group_available(conn)? && load_rulesets(conn, "grp", Some(id))?.first().is_some() {
        return Err(DbError::Invalid("group calendars are read-only in a project".into()));
    }
    Err(DbError::NotFound(format!("calendar ruleset {id}")))
}

fn insert_months(conn: &Connection, ruleset_id: &str, months: &[Month]) -> Result<()> {
    for (ordinal, month) in months.iter().enumerate() {
        conn.execute(
            "INSERT INTO calendar_months (ruleset_id, ordinal, name, days) VALUES (?1, ?2, ?3, ?4)",
            params![ruleset_id, ordinal as i64, month.name, month.days],
        )?;
    }
    Ok(())
}

fn own_ruleset(conn: &Connection, id: &str) -> Result<Ruleset> {
    load_rulesets(conn, "main", Some(id))?
        .pop()
        .ok_or_else(|| DbError::NotFound(format!("calendar ruleset {id}")))
}

pub fn create_ruleset(conn: &Connection, input: &RulesetInput) -> Result<Ruleset> {
    let tx = begin_write(conn)?;
    let input = clean_input(input)?;
    ensure_name_free(&tx, &input.name, None)?;
    let id = new_id();
    tx.execute(
        "INSERT INTO calendar_rulesets (id, name, hours_per_day, minutes_per_hour, offset_hours, sort)
         VALUES (?1, ?2, ?3, ?4, ?5, (SELECT COALESCE(MAX(sort), -1) + 1 FROM calendar_rulesets))",
        params![id, input.name, input.hours_per_day, input.minutes_per_hour, input.offset_hours],
    )?;
    insert_months(&tx, &id, &input.months)?;
    let created = own_ruleset(&tx, &id)?;
    tx.commit()?;
    Ok(created)
}

/// Replaces the name, the units and the whole month list.
pub fn update_ruleset(conn: &Connection, id: &str, input: &RulesetInput) -> Result<Ruleset> {
    let tx = begin_write(conn)?;
    ensure_own(&tx, id)?;
    let input = clean_input(input)?;
    ensure_name_free(&tx, &input.name, Some(id))?;
    tx.execute(
        "UPDATE calendar_rulesets SET name = ?2, hours_per_day = ?3, minutes_per_hour = ?4, offset_hours = ?5 WHERE id = ?1",
        params![id, input.name, input.hours_per_day, input.minutes_per_hour, input.offset_hours],
    )?;
    tx.execute("DELETE FROM calendar_months WHERE ruleset_id = ?1", [id])?;
    insert_months(&tx, id, &input.months)?;
    let updated = own_ruleset(&tx, id)?;
    tx.commit()?;
    Ok(updated)
}

/// Refuses while a lane or a stored event date in this file, or in the attached group file, names the ruleset.
fn ensure_unused(conn: &Connection, id: &str) -> Result<()> {
    let mut schemas = vec!["main"];
    if group_available(conn)? {
        schemas.push("grp");
    }
    for schema in schemas {
        let used: bool = conn.query_row(
            &format!(
                "SELECT EXISTS (SELECT 1 FROM {schema}.lanes WHERE ruleset_id = ?1)
                 OR EXISTS (SELECT 1 FROM {schema}.entry_values WHERE json_extract(value_json, '$.rulesetId') = ?1)"
            ),
            [id],
            |r| r.get(0),
        )?;
        if used {
            return Err(DbError::Invalid("曆法仍被軌道或事件使用，不能刪除 Calendar is used by a lane or event and cannot be deleted".into()));
        }
    }
    Ok(())
}

/// Deletes an own ruleset that no lane or event uses. A group calendar used by a project is not visible from the group file.
pub fn delete_ruleset(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    ensure_own(&tx, id)?;
    ensure_unused(&tx, id)?;
    tx.execute("DELETE FROM calendar_rulesets WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

/// Sets `sort` to each id's position. Every id must be an own ruleset.
pub fn reorder_rulesets(conn: &Connection, ids_in_order: &[String]) -> Result<()> {
    let tx = begin_write(conn)?;
    for (index, id) in ids_in_order.iter().enumerate() {
        ensure_own(&tx, id)?;
        tx.execute(
            "UPDATE calendar_rulesets SET sort = ?1 WHERE id = ?2",
            params![index as i64, id],
        )?;
    }
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open::{GroupStatus, create_group, create_project, meta_get, open_project};
    use crate::db::schema::{GROUP_MIGRATIONS, PROJECT_MIGRATIONS};
    use serde::Deserialize;
    use std::collections::BTreeMap;
    use std::path::Path;

    const VECTORS: &str = include_str!("../../../src/db/calendar-vectors.json");

    #[derive(Deserialize)]
    struct Fixture {
        rulesets: BTreeMap<String, Ruleset>,
        cases: Vec<Case>,
    }

    #[derive(Deserialize)]
    struct Case {
        name: String,
        ruleset: String,
        parts: DateTimeParts,
        violations: Vec<Violation>,
    }

    fn month(name: &str, days: i64) -> Month {
        Month {
            name: name.into(),
            days,
        }
    }

    fn input(name: &str, months: Vec<Month>) -> RulesetInput {
        RulesetInput {
            name: name.into(),
            hours_per_day: 24,
            minutes_per_hour: 60,
            offset_hours: 0,
            months,
        }
    }

    fn fantasy_months() -> Vec<Month> {
        let mut months: Vec<Month> = (1..=12).map(|i| month(&format!("M{i}"), 28)).collect();
        months.push(month("M13", 30));
        months
    }

    fn parts(year: Option<i64>, month: Option<i64>, day: Option<i64>) -> DateTimeParts {
        DateTimeParts {
            year,
            month,
            day,
            ..Default::default()
        }
    }

    fn project_in_group(dir: &Path) -> (Connection, Connection) {
        let group_path = dir.join("g.db");
        let group = create_group(&group_path, "G").unwrap();
        let group_id = meta_get(&group, "id").unwrap().unwrap();
        let project_path = dir.join("p.db");
        drop(
            create_project(&project_path, "P", Some((group_id.as_str(), group_path.to_str().unwrap())))
                .unwrap(),
        );
        let (project, status) = open_project(&project_path).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        (group, project)
    }

    fn invalid(result: Result<impl std::fmt::Debug>) {
        assert!(matches!(result, Err(DbError::Invalid(_))), "{result:?}");
    }

    #[test]
    fn leap_years_follow_the_gregorian_rule() {
        for year in [1600, 2000, 2024, 0, -4, -400, 1_000_000_000_000] {
            assert!(is_gregorian_leap(year), "{year}");
        }
        for year in [1900, 2100, 2023, -100, -3] {
            assert!(!is_gregorian_leap(year), "{year}");
        }
    }

    #[test]
    fn validate_matches_shared_vectors() {
        let fixture: Fixture = serde_json::from_str(VECTORS).unwrap();
        assert_eq!(fixture.rulesets["gregorian"], gregorian());
        assert!(fixture.cases.len() >= 30);
        for case in &fixture.cases {
            let ruleset = &fixture.rulesets[&case.ruleset];
            assert_eq!(
                validate_datetime(ruleset, &case.parts),
                case.violations,
                "{}",
                case.name
            );
        }
    }

    #[test]
    fn gregorian_is_listed_first_and_immutable() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let listed = list_rulesets(&conn, Origin::Group).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].origin, Origin::Builtin);
        assert_eq!(listed[0].ruleset, gregorian());
        invalid(update_ruleset(&conn, GREGORIAN_ID, &input("X", vec![month("a", 1)])));
        invalid(delete_ruleset(&conn, GREGORIAN_ID));
        invalid(reorder_rulesets(&conn, &[GREGORIAN_ID.to_string()]));
        invalid(create_ruleset(&conn, &input("公曆 Gregorian", vec![month("a", 1)])));
        invalid(create_ruleset(&conn, &input("公曆", vec![month("a", 1)])));
        invalid(create_ruleset(&conn, &input("Gregorian", vec![month("a", 1)])));
    }

    #[test]
    fn a_calendar_already_named_like_gregorian_keeps_its_name() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let old = create_ruleset(&conn, &input("Old", vec![month("a", 1)])).unwrap().id;
        conn.execute("UPDATE calendar_rulesets SET name = '公曆' WHERE id = ?1", [&old]).unwrap();
        update_ruleset(&conn, &old, &input("公曆", vec![month("a", 2)])).unwrap();
        let other = create_ruleset(&conn, &input("Other", vec![month("a", 1)])).unwrap().id;
        invalid(update_ruleset(&conn, &other, &input("Gregorian", vec![month("a", 1)])));
    }

    #[test]
    fn group_crud_and_reorder() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let a = create_ruleset(&conn, &input("Alpha", vec![month("A", 10)])).unwrap();
        let b = create_ruleset(&conn, &input("Beta", fantasy_months())).unwrap();
        let own = list_rulesets(&conn, Origin::Group).unwrap();
        assert_eq!(own.iter().map(|r| r.origin).collect::<Vec<_>>(), [Origin::Builtin, Origin::Group, Origin::Group]);
        assert_eq!(own[2].ruleset.months.len(), 13);
        reorder_rulesets(&conn, &[b.id.clone(), a.id.clone()]).unwrap();
        let order: Vec<String> = list_rulesets(&conn, Origin::Group)
            .unwrap()
            .into_iter()
            .skip(1)
            .map(|r| r.ruleset.name)
            .collect();
        assert_eq!(order, ["Beta", "Alpha"]);
        let renamed = update_ruleset(
            &conn,
            &a.id,
            &RulesetInput {
                name: "  Alpha Two ".into(),
                hours_per_day: 20,
                minutes_per_hour: 50,
                offset_hours: -40,
                months: vec![month("only", 5), month("two", 6)],
            },
        )
        .unwrap();
        assert_eq!(renamed.name, "Alpha Two");
        assert_eq!((renamed.hours_per_day, renamed.minutes_per_hour), (20, 50));
        assert_eq!(renamed.months.len(), 2);
        delete_ruleset(&conn, &b.id).unwrap();
        assert_eq!(list_rulesets(&conn, Origin::Group).unwrap().len(), 2);
        assert!(matches!(delete_ruleset(&conn, &b.id), Err(DbError::NotFound(_))));
    }

    #[test]
    fn delete_is_refused_while_a_lane_uses_the_ruleset() {
        use crate::db::events::{create_lane, delete_lane};
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let id = create_ruleset(&conn, &input("Used", vec![month("a", 1)])).unwrap().id;
        let lane = create_lane(&conn, "L", "circle", None, &id).unwrap();
        invalid(delete_ruleset(&conn, &id));
        delete_lane(&conn, &lane.id).unwrap();
        delete_ruleset(&conn, &id).unwrap();
    }

    const MATH_VECTORS: &str = include_str!("../../../shared/calendar-math-vectors.json");

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct MathVector {
        ruleset: Ruleset,
        offset_hours: i64,
        parts: EventDate,
        absolute_hours: i64,
    }

    #[test]
    fn shared_math_vectors_match_absolute_hours() {
        let vectors: Vec<MathVector> = serde_json::from_str(MATH_VECTORS).unwrap();
        assert!(!vectors.is_empty());
        for v in vectors {
            let ruleset = Ruleset { offset_hours: v.offset_hours, ..v.ruleset };
            assert_eq!(absolute_hours(&ruleset, &v.parts), v.absolute_hours, "{:?}", v.parts);
            // Some vector dates overflow their month, so the round trip is checked in hours, as the TypeScript test does.
            let back = date_at_absolute(&ruleset, v.absolute_hours);
            let date = EventDate { year: back.year.unwrap(), month: back.month, day: back.day, hour: back.hour };
            assert_eq!(absolute_hours(&ruleset, &date), v.absolute_hours, "{:?}", v.parts);
        }
    }

    #[test]
    fn offset_and_year_hours_are_stored_and_listed() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let mut shifted = input("Shifted", vec![month("a", 10), month("b", 20)]);
        shifted.offset_hours = -5000;
        shifted.hours_per_day = 10;
        let created = create_ruleset(&conn, &shifted).unwrap();
        assert_eq!(created.offset_hours, -5000);
        let listed = list_rulesets(&conn, Origin::Group).unwrap();
        assert_eq!(listed[0].ruleset.offset_hours, 0);
        assert_eq!(listed[0].year_hours, 365 * 24);
        assert_eq!(listed[1].year_hours, 300);
        let mut max = shifted.clone();
        max.offset_hours = MAX_OFFSET_HOURS;
        update_ruleset(&conn, &created.id, &max).unwrap();
        assert_eq!(get_ruleset(&conn, &created.id, Origin::Group).unwrap().ruleset.offset_hours, MAX_OFFSET_HOURS);
    }

    #[test]
    fn offset_is_bounded_to_a_trillion_hours() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        for bad in [MAX_OFFSET_HOURS + 1, -MAX_OFFSET_HOURS - 1, i64::MAX] {
            let mut out = input("Far", vec![month("a", 1)]);
            out.offset_hours = bad;
            invalid(create_ruleset(&conn, &out));
        }
        let mut edge = input("Edge", vec![month("a", 1)]);
        edge.offset_hours = -MAX_OFFSET_HOURS;
        create_ruleset(&conn, &edge).unwrap();
    }

    #[test]
    fn input_limits_are_enforced() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        invalid(create_ruleset(&conn, &input("  ", vec![month("a", 1)])));
        invalid(create_ruleset(&conn, &input("N", vec![])));
        invalid(create_ruleset(&conn, &input("N", vec![month("a", 0)])));
        invalid(create_ruleset(&conn, &input("N", vec![month(" ", 1)])));
        invalid(create_ruleset(&conn, &input("N", vec![month("a", 1000)])));
        invalid(create_ruleset(&conn, &input("N", (0..100).map(|i| month(&i.to_string(), 1)).collect())));
        let mut zero_hours = input("N", vec![month("a", 1)]);
        zero_hours.hours_per_day = 0;
        invalid(create_ruleset(&conn, &zero_hours));
        let mut zero_minutes = input("N", vec![month("a", 1)]);
        zero_minutes.minutes_per_hour = 1000;
        invalid(create_ruleset(&conn, &zero_minutes));
        assert!(list_rulesets(&conn, Origin::Group).unwrap().len() == 1);
    }

    #[test]
    fn names_are_unique_across_builtin_group_and_project() {
        let dir = tempfile::tempdir().unwrap();
        let (group, project) = project_in_group(dir.path());
        create_ruleset(&group, &input("Dune", vec![month("a", 1)])).unwrap();
        create_ruleset(&project, &input("Own", vec![month("a", 1)])).unwrap();
        invalid(create_ruleset(&project, &input("Dune", vec![month("a", 1)])));
        invalid(create_ruleset(&project, &input("公曆 Gregorian", vec![month("a", 1)])));
        let own = create_ruleset(&project, &input("Third", vec![month("a", 1)])).unwrap();
        invalid(update_ruleset(&project, &own.id, &input("Dune", vec![month("a", 1)])));
        update_ruleset(&project, &own.id, &input("Third", vec![month("b", 2)])).unwrap();
        assert_eq!(list_rulesets(&project, Origin::Project).unwrap().len(), 4);
    }

    #[test]
    fn project_sees_group_rulesets_read_only_and_tagged() {
        let dir = tempfile::tempdir().unwrap();
        let (group, project) = project_in_group(dir.path());
        let g = create_ruleset(&group, &input("Dune", fantasy_months())).unwrap();
        let p = create_ruleset(&project, &input("Own", vec![month("a", 1)])).unwrap();
        let listed = list_rulesets(&project, Origin::Project).unwrap();
        let origins: Vec<Origin> = listed.iter().map(|r| r.origin).collect();
        assert_eq!(origins, [Origin::Builtin, Origin::Group, Origin::Project]);
        assert_eq!(listed[1].ruleset.id, g.id);
        assert_eq!(listed[2].ruleset.id, p.id);
        invalid(update_ruleset(&project, &g.id, &input("Dune 2", vec![month("a", 1)])));
        invalid(delete_ruleset(&project, &g.id));
        invalid(reorder_rulesets(&project, &[g.id.clone()]));
        assert!(matches!(
            delete_ruleset(&project, "missing"),
            Err(DbError::NotFound(_))
        ));
        assert_eq!(list_rulesets(&group, Origin::Group).unwrap().len(), 2);
    }

    #[test]
    fn validate_uses_the_visible_ruleset() {
        let dir = tempfile::tempdir().unwrap();
        let (group, project) = project_in_group(dir.path());
        let g = create_ruleset(&group, &input("Dune", fantasy_months())).unwrap();
        let found = get_ruleset(&project, &g.id, Origin::Project).unwrap();
        assert_eq!(found.origin, Origin::Group);
        assert_eq!(
            validate_datetime(&found.ruleset, &parts(None, Some(13), Some(31))),
            [Violation { part: Part::Day, code: ViolationCode::OutOfRange }]
        );
        assert!(matches!(
            get_ruleset(&project, "missing", Origin::Project),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn tables_arrive_on_both_files_and_keep_data() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(GROUP_MIGRATIONS.len(), 15);
        assert_eq!(PROJECT_MIGRATIONS.len(), 23);
        let group_path = dir.path().join("g.db");
        let g = create_group(&group_path, "G").unwrap();
        drop(create_ruleset(&g, &input("Old", vec![month("a", 1)])).unwrap());
        g.execute_batch("DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; DROP TABLE IF EXISTS event_links; DROP INDEX IF EXISTS entry_types_system_key; ALTER TABLE entry_types DROP COLUMN system_key; ALTER TABLE entry_types DROP COLUMN undeletable; DROP INDEX IF EXISTS slots_system_key; ALTER TABLE slots DROP COLUMN system_key; ALTER TABLE slots DROP COLUMN system; ALTER TABLE relations DROP COLUMN alias_disabled; DROP TABLE IF EXISTS event_placements; DROP TABLE IF EXISTS event_placement_overrides; DROP TABLE IF EXISTS inherited_entries; DROP TABLE IF EXISTS relation_overrides; DROP TABLE IF EXISTS relation_alias_overrides; DROP TABLE IF EXISTS relation_alias_additions; DROP TABLE IF EXISTS inherited_entries; DROP TABLE IF EXISTS relation_overrides; DROP TABLE IF EXISTS relation_alias_overrides; DROP TABLE IF EXISTS relation_alias_additions; DROP TABLE calendar_months; DROP TABLE calendar_rulesets; DROP TABLE graph_positions; DROP TABLE graph_settings; PRAGMA user_version = 5")
            .unwrap();
        drop(g);
        let g = crate::db::open::open_group(&group_path).unwrap();
        assert_eq!(list_rulesets(&g, Origin::Group).unwrap().len(), 1);
        let version: i64 = g.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(version, 15);
        let p = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        p.execute_batch("CREATE TABLE entry_alias_additions (id TEXT PRIMARY KEY NOT NULL, group_entry_id TEXT NOT NULL, text TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0, key TEXT) STRICT;")
            .unwrap();
        p.execute_batch("DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; DROP TABLE IF EXISTS event_links; DROP INDEX IF EXISTS entry_types_system_key; ALTER TABLE entry_types DROP COLUMN system_key; ALTER TABLE entry_types DROP COLUMN undeletable; DROP INDEX IF EXISTS slots_system_key; ALTER TABLE slots DROP COLUMN system_key; ALTER TABLE slots DROP COLUMN system; ALTER TABLE relations DROP COLUMN alias_disabled; DROP TABLE IF EXISTS event_placements; DROP TABLE IF EXISTS event_placement_overrides; DROP TABLE IF EXISTS inherited_entries; DROP TABLE IF EXISTS relation_overrides; DROP TABLE IF EXISTS relation_alias_overrides; DROP TABLE IF EXISTS relation_alias_additions; DROP TABLE IF EXISTS inherited_entries; DROP TABLE IF EXISTS relation_overrides; DROP TABLE IF EXISTS relation_alias_overrides; DROP TABLE IF EXISTS relation_alias_additions; DROP TABLE calendar_months; DROP TABLE calendar_rulesets; DROP TABLE graph_positions; DROP TABLE graph_settings; DROP TABLE project_slot_overrides; DROP TABLE entry_name_overrides; ALTER TABLE manuscript_nodes DROP COLUMN word_count_all; PRAGMA user_version = 7")
            .unwrap();
        drop(p);
        let (p, _) = open_project(&dir.path().join("p.db")).unwrap();
        assert_eq!(list_rulesets(&p, Origin::Project).unwrap().len(), 1);
        let version: i64 = p.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(version, 23);
    }

    #[test]
    fn fantasy_thirteen_month_calendar_validates_its_own_days() {
        let fantasy = Ruleset {
            id: "f".into(),
            name: "F".into(),
            hours_per_day: 24,
            minutes_per_hour: 60,
            months: fantasy_months(),
            leap: LeapRule::None,
            offset_hours: 0,
        };
        assert!(validate_datetime(&fantasy, &parts(Some(2024), Some(13), Some(30))).is_empty());
        assert_eq!(
            validate_datetime(&fantasy, &parts(Some(2024), Some(2), Some(29))),
            [Violation { part: Part::Day, code: ViolationCode::OutOfRange }]
        );
    }

    fn at(year: i64, month: i64, day: i64, hour: i64) -> EventDate {
        EventDate { year, month: Some(month), day: Some(day), hour: Some(hour) }
    }

    fn calendar(leap: LeapRule, days: &[i64]) -> Ruleset {
        Ruleset {
            id: "test".into(),
            name: "test".into(),
            hours_per_day: 10,
            minutes_per_hour: 60,
            months: days
                .iter()
                .enumerate()
                .map(|(i, &days)| Month { name: format!("m{i}"), days })
                .collect(),
            leap,
            offset_hours: 0,
        }
    }

    #[test]
    fn gregorian_index_mirrors_the_timeline_date_rules() {
        let g = gregorian();
        assert_eq!(index_at(&g, &at(1970, 1, 1, 0), Precision::Day), 0);
        assert_eq!(index_at(&g, &at(1970, 1, 1, 23), Precision::Hour), 23);
        assert_eq!(index_at(&g, &at(417, 3, 1, 0), Precision::Day) - index_at(&g, &at(417, 2, 28, 0), Precision::Day), 1);
        assert_eq!(index_at(&g, &at(416, 3, 1, 0), Precision::Day) - index_at(&g, &at(416, 2, 28, 0), Precision::Day), 2);
        assert_eq!(index_at(&g, &at(417, 5, 9, 0), Precision::Year), 417);
        let may = EventDate { year: 417, month: Some(5), day: None, hour: None };
        assert_eq!(index_at(&g, &may, Precision::Month), 417 * 12 + 4);
    }

    #[test]
    fn index_clamps_a_day_the_month_lacks() {
        let g = gregorian();
        assert_eq!(index_at(&g, &at(417, 2, 31, 9), Precision::Hour), index_at(&g, &at(417, 2, 28, 9), Precision::Hour));
        assert_eq!(index_at(&g, &at(416, 2, 31, 0), Precision::Day), index_at(&g, &at(416, 2, 29, 0), Precision::Day));
    }

    #[test]
    fn gregorian_index_reads_back_at_its_precision() {
        let g = gregorian();
        let hour = date_at_index(&g, index_at(&g, &at(417, 3, 17, 9), Precision::Hour), Precision::Hour);
        assert_eq!(hour, at(417, 3, 17, 9));
        let day = date_at_index(&g, index_at(&g, &at(-99_999, 12, 31, 0), Precision::Day), Precision::Day);
        assert_eq!(day, at(-99_999, 12, 31, 0));
        let month = EventDate { year: 417, month: Some(5), day: None, hour: None };
        assert_eq!(date_at_index(&g, index_at(&g, &month, Precision::Month), Precision::Month), at(417, 5, 1, 0));
        let year = EventDate { year: 417, month: Some(5), day: Some(9), hour: None };
        assert_eq!(date_at_index(&g, index_at(&g, &year, Precision::Year), Precision::Year), at(417, 1, 1, 0));
        for days in [-800_000, -719_468, -1, 0, 10_957, 2_900_000] {
            let date = date_at_index(&g, days, Precision::Day);
            assert_eq!(index_at(&g, &date, Precision::Day), days);
        }
        for days in (-100_000..100_000).step_by(997) {
            let date = date_at_index(&g, days, Precision::Day);
            assert_eq!(index_at(&g, &date, Precision::Day), days);
        }
    }

    #[test]
    fn custom_year_length_comes_from_the_month_list() {
        let c = calendar(LeapRule::None, &[10, 20, 30, 40]);
        assert_eq!(index_at(&c, &at(1, 1, 1, 0), Precision::Hour) - index_at(&c, &at(0, 1, 1, 0), Precision::Hour), 1000);
        let third = EventDate { year: 1, month: Some(3), day: None, hour: None };
        assert_eq!(index_at(&c, &third, Precision::Month), 6);
        assert_eq!(date_at_index(&c, index_at(&c, &at(1, 1, 1, 0), Precision::Hour), Precision::Hour), at(1, 1, 1, 0));
        for hours in [-15, 0, 9, 1005, 12_345] {
            let date = date_at_index(&c, hours, Precision::Hour);
            assert_eq!(index_at(&c, &date, Precision::Hour), hours);
        }
    }

    fn parts_of(date: &EventDate) -> DateTimeParts {
        DateTimeParts {
            year: Some(date.year),
            month: date.month,
            day: date.day,
            hour: date.hour,
            minute: Some(0),
        }
    }

    #[test]
    fn gregorian_absolute_hours_match_the_day_count_and_round_trip() {
        let g = gregorian();
        assert_eq!(absolute_hours(&g, &at(0, 1, 1, 0)), 0);
        let origin = absolute_hours(&g, &at(1970, 1, 1, 0));
        assert_eq!(absolute_hours(&g, &at(2000, 1, 1, 0)) - origin, 10_957 * 24);
        assert_eq!(absolute_hours(&g, &at(2024, 3, 1, 0)) - absolute_hours(&g, &at(2024, 2, 29, 0)), 24);
        assert_eq!(absolute_hours(&g, &at(1900, 3, 1, 0)) - absolute_hours(&g, &at(1900, 2, 28, 0)), 24);
        for date in [at(2024, 2, 29, 23), at(1900, 12, 31, 5), at(-4, 2, 29, 0), at(0, 1, 1, 0), at(-100, 3, 1, 0)] {
            let hours = absolute_hours(&g, &date);
            assert_eq!(date_at_absolute(&g, hours), parts_of(&date), "{date:?}");
        }
        for hours in (-3_000_000..3_000_000).step_by(99_991) {
            assert_eq!(absolute_hours(&g, &date_at_absolute_event(&g, hours)), hours);
        }
    }

    /// Test-only: the `EventDate` a `date_at_absolute` value names, to check the inverse both ways.
    fn date_at_absolute_event(ruleset: &Ruleset, hours: i64) -> EventDate {
        let parts = date_at_absolute(ruleset, hours);
        EventDate { year: parts.year.unwrap(), month: parts.month, day: parts.day, hour: parts.hour }
    }

    #[test]
    fn custom_absolute_hours_follow_the_offset_and_negative_years() {
        let mut shifted = calendar(LeapRule::None, &[10, 20, 30, 40]);
        shifted.offset_hours = -250;
        let plain = calendar(LeapRule::None, &[10, 20, 30, 40]);
        let date = at(-3, 2, 5, 7);
        assert_eq!(absolute_hours(&shifted, &date) - absolute_hours(&plain, &date), -250);
        assert_eq!(absolute_hours(&plain, &at(1, 1, 1, 0)) - absolute_hours(&plain, &at(0, 1, 1, 0)), 1000);
        for hours in [-123_457, -1000, -1, 0, 1, 5_005, 98_765] {
            let parts = date_at_absolute(&shifted, hours);
            let back = date_at_absolute_event(&shifted, hours);
            assert_eq!(absolute_hours(&shifted, &back), hours, "{parts:?}");
        }
        assert_eq!(absolute_hours(&shifted, &at(0, 1, 1, 0)), -250);
        let year_zero = absolute_hours(&shifted, &at(0, 1, 1, 0));
        assert_eq!(date_at_absolute(&shifted, year_zero), parts_of(&at(0, 1, 1, 0)));
    }

    #[test]
    fn custom_leap_rule_adds_a_day_to_the_second_month_in_gregorian_leap_years() {
        let c = calendar(LeapRule::Gregorian, &[31, 28, 31]);
        assert_eq!(index_at(&c, &at(4, 1, 1, 0), Precision::Day) - index_at(&c, &at(3, 1, 1, 0), Precision::Day), 90);
        assert_eq!(index_at(&c, &at(5, 1, 1, 0), Precision::Day) - index_at(&c, &at(4, 1, 1, 0), Precision::Day), 91);
        assert_eq!(index_at(&c, &at(4, 2, 29, 0), Precision::Day) - index_at(&c, &at(4, 2, 28, 0), Precision::Day), 1);
        assert_eq!(index_at(&c, &at(3, 2, 29, 0), Precision::Day), index_at(&c, &at(3, 2, 28, 0), Precision::Day));
        for days in (-400..400).step_by(37) {
            let date = date_at_index(&c, days, Precision::Day);
            assert_eq!(index_at(&c, &date, Precision::Day), days);
        }
    }
}
