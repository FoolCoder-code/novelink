//! Effective reads and overrides for events (project files with a group).
//! A field override is a row in `event_overrides`. Its existence overrides the group value.

use std::collections::{BTreeMap, HashMap};

use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::events::{self, Event, EventDate, EventInput, Lane, LaneOrigin, Precision};
use super::open::{DbError, Result};
use super::schema;
use super::tx::begin_write;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EventSource {
    Own,
    Group,
    Overridden,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveEvent {
    pub event: Event,
    pub source: EventSource,
    pub overridden_fields: Vec<String>,
}

const FIELDS: &[&str] = &[
    "title",
    "laneId",
    "start",
    "end",
    "precision",
    "locationEntryId",
    "sceneId",
    "description",
    "image",
    "participants",
];

/// Fields that carry a date. An override of one of them needs the other two.
const DATE_FIELDS: &[&str] = &["start", "end", "precision"];

const GROUP_EVENTS: &str =
    "SELECT id, title, lane_id, start_year, start_month, start_day, start_hour,
    end_year, end_month, end_day, end_hour, precision, location_entry_id, scene_id,
    description, image, created_at, updated_at
    FROM grp.events WHERE ?1 IS NULL OR id = ?1";
const GROUP_PARTICIPANTS: &str = "SELECT event_id, entry_id FROM grp.event_participants
    WHERE ?1 IS NULL OR event_id = ?1 ORDER BY rowid";
const GROUP_LANES: &str = "SELECT id, name, sort FROM grp.lanes ORDER BY sort, id";
const OVERRIDE_ROWS: &str = "SELECT group_event_id, field, value_json FROM event_overrides
    WHERE ?1 IS NULL OR group_event_id = ?1 ORDER BY field";

fn invalid(msg: impl Into<String>) -> DbError {
    DbError::Invalid(msg.into())
}

fn not_found(id: &str) -> DbError {
    DbError::NotFound(format!("group event {id}"))
}

fn group_available(conn: &Connection) -> Result<bool> {
    let attached = {
        let mut stmt = conn.prepare("PRAGMA database_list")?;
        let names = stmt
            .query_map([], |r| r.get::<_, String>(1))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        names.iter().any(|n| n == "grp")
    };
    if !attached {
        return Ok(false);
    }
    let found: i64 = conn.query_row("PRAGMA grp.user_version", [], |r| r.get(0))?;
    let supported = schema::GROUP_MIGRATIONS.len() as i64;
    if found < supported {
        return Err(invalid("group file needs an upgrade"));
    }
    if found > supported {
        return Err(DbError::NewerSchema { found, supported });
    }
    Ok(true)
}

fn check_field(field: &str) -> Result<()> {
    if FIELDS.contains(&field) {
        Ok(())
    } else {
        Err(invalid(format!("unknown event field {field}")))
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

fn sort_key(e: &Event) -> (bool, (i64, i64, i64, i64), i64, String) {
    (
        e.start.is_none(),
        e.start.as_ref().map_or((0, 0, 0, 0), date_key),
        e.created_at,
        e.id.clone(),
    )
}

fn date_at(row: &Row, at: usize) -> rusqlite::Result<Option<EventDate>> {
    let Some(year) = row.get::<_, Option<i64>>(at)? else {
        return Ok(None);
    };
    Ok(Some(EventDate {
        year,
        month: row.get(at + 1)?,
        day: row.get(at + 2)?,
        hour: row.get(at + 3)?,
    }))
}

fn group_event_from_row(row: &Row) -> rusqlite::Result<Event> {
    let precision: Option<String> = row.get(11)?;
    Ok(Event {
        id: row.get(0)?,
        title: row.get(1)?,
        lane_id: row.get(2)?,
        start: date_at(row, 3)?,
        end: date_at(row, 7)?,
        precision: precision.and_then(|p| serde_json::from_value(Value::String(p)).ok()),
        location_entry_id: row.get(12)?,
        scene_id: row.get(13)?,
        description: row.get(14)?,
        image: row.get(15)?,
        participants: Vec::new(),
        created_at: row.get(16)?,
        updated_at: row.get(17)?,
    })
}

/// Reads group events (all, or only `id`) with their participants. Requires `grp`.
fn load_group_events(conn: &Connection, id: Option<&str>) -> Result<Vec<Event>> {
    let mut events = conn
        .prepare(GROUP_EVENTS)?
        .query_map(params![id], group_event_from_row)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut by_event: HashMap<String, Vec<String>> = HashMap::new();
    let rows = conn
        .prepare(GROUP_PARTICIPANTS)?
        .query_map(params![id], |r| Ok((r.get::<_, String>(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<(String, String)>>>()?;
    for (event_id, entry_id) in rows {
        by_event.entry(event_id).or_default().push(entry_id);
    }
    for event in &mut events {
        if let Some(participants) = by_event.remove(&event.id) {
            event.participants = participants;
        }
    }
    Ok(events)
}

fn load_group_event(conn: &Connection, id: &str) -> Result<Event> {
    if !group_available(conn)? {
        return Err(not_found(id));
    }
    load_group_events(conn, Some(id))?
        .into_iter()
        .next()
        .ok_or_else(|| not_found(id))
}

/// Override rows keyed by group event id, ordered by field. `None` loads all of them.
fn override_rows(
    conn: &Connection,
    group_event_id: Option<&str>,
) -> Result<HashMap<String, Vec<(String, String)>>> {
    let rows = conn
        .prepare(OVERRIDE_ROWS)?
        .query_map(params![group_event_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut by_event: HashMap<String, Vec<(String, String)>> = HashMap::new();
    for (event_id, field, value_json) in rows {
        by_event
            .entry(event_id)
            .or_default()
            .push((field, value_json));
    }
    Ok(by_event)
}

/// Applies one override. The JSON must deserialize into the field's type.
fn apply_override(event: &mut Event, field: &str, value_json: &str) -> Result<()> {
    fn typed<T: serde::de::DeserializeOwned>(field: &str, json: &str) -> Result<T> {
        serde_json::from_str(json).map_err(|e| invalid(format!("{field}: {e}")))
    }
    match field {
        "title" => event.title = typed(field, value_json)?,
        "laneId" => event.lane_id = typed(field, value_json)?,
        "start" => event.start = typed(field, value_json)?,
        "end" => event.end = typed(field, value_json)?,
        "precision" => event.precision = typed(field, value_json)?,
        "locationEntryId" => event.location_entry_id = typed(field, value_json)?,
        "sceneId" => event.scene_id = typed(field, value_json)?,
        "description" => event.description = typed(field, value_json)?,
        "image" => event.image = typed(field, value_json)?,
        "participants" => {
            let ids: Vec<String> = typed(field, value_json)?;
            let mut seen = std::collections::HashSet::new();
            event.participants = ids
                .into_iter()
                .filter(|id| seen.insert(id.clone()))
                .collect();
        }
        _ => return Err(invalid(format!("unknown event field {field}"))),
    }
    Ok(())
}

fn apply_all(event: &mut Event, rows: &[(String, String)]) -> Result<()> {
    for (field, value_json) in rows {
        apply_override(event, field, value_json)?;
    }
    Ok(())
}

fn effective_from_group(mut event: Event, rows: &[(String, String)]) -> Result<EffectiveEvent> {
    apply_all(&mut event, rows)?;
    let source = if rows.is_empty() {
        EventSource::Group
    } else {
        EventSource::Overridden
    };
    Ok(EffectiveEvent {
        event,
        source,
        overridden_fields: rows.iter().map(|(field, _)| field.clone()).collect(),
    })
}

fn to_input(event: &Event) -> EventInput {
    EventInput {
        title: event.title.clone(),
        lane_id: event.lane_id.clone(),
        start: event.start.clone(),
        end: event.end.clone(),
        precision: event.precision,
        location_entry_id: event.location_entry_id.clone(),
        scene_id: event.scene_id.clone(),
        description: event.description.clone(),
        image: event.image.clone(),
        participants: event.participants.clone(),
    }
}

/// Own events plus group events with overrides applied. Ordered like `events::list_events`.
pub fn list_effective_events(
    conn: &Connection,
    lane_id: Option<&str>,
) -> Result<Vec<EffectiveEvent>> {
    let mut out: Vec<EffectiveEvent> = events::list_events(conn, lane_id)?
        .into_iter()
        .map(|event| EffectiveEvent {
            event,
            source: EventSource::Own,
            overridden_fields: Vec::new(),
        })
        .collect();
    if group_available(conn)? {
        let mut overrides = override_rows(conn, None)?;
        for event in load_group_events(conn, None)? {
            let rows = overrides.remove(&event.id).unwrap_or_default();
            let effective = effective_from_group(event, &rows)?;
            if lane_id.is_none_or(|lane| effective.event.lane_id.as_deref() == Some(lane)) {
                out.push(effective);
            }
        }
    }
    out.sort_by_key(|e| sort_key(&e.event));
    Ok(out)
}

/// Own event first, then group event (with overrides). `NotFound` if neither has it.
pub fn get_effective_event(conn: &Connection, id: &str) -> Result<EffectiveEvent> {
    match events::get_event(conn, id) {
        Ok(event) => {
            return Ok(EffectiveEvent {
                event,
                source: EventSource::Own,
                overridden_fields: Vec::new(),
            });
        }
        Err(DbError::NotFound(_)) => {}
        Err(e) => return Err(e),
    }
    let event = load_group_event(conn, id)?;
    let rows = override_rows(conn, Some(id))?
        .remove(id)
        .unwrap_or_default();
    effective_from_group(event, &rows)
}

/// Stores an override for one field of a group event. Rejects it if the result is invalid.
pub fn set_event_override(
    conn: &Connection,
    group_event_id: &str,
    field: &str,
    value_json: &str,
) -> Result<()> {
    check_field(field)?;
    let mut event = load_group_event(conn, group_event_id)?;
    let rows = override_rows(conn, Some(group_event_id))?
        .remove(group_event_id)
        .unwrap_or_default();
    apply_all(&mut event, &rows)?;
    apply_override(&mut event, field, value_json)?;
    events::validate(&to_input(&event))?;
    conn.execute(
        "INSERT INTO event_overrides (group_event_id, field, value_json) VALUES (?1, ?2, ?3)
         ON CONFLICT(group_event_id, field) DO UPDATE SET value_json = excluded.value_json",
        params![group_event_id, field, value_json],
    )?;
    Ok(())
}

/// Sets and clears overrides of one group event in one transaction. The final event is validated once.
/// Start, end and precision must be overridden together, or none of them.
pub fn apply_event_overrides(
    conn: &Connection,
    group_event_id: &str,
    set: &BTreeMap<String, String>,
    clear: &[String],
) -> Result<()> {
    for field in set.keys().chain(clear) {
        check_field(field)?;
    }
    if clear.iter().any(|field| set.contains_key(field)) {
        return Err(invalid("a field cannot be set and cleared in one change"));
    }
    let tx = begin_write(conn)?;
    let mut event = load_group_event(&tx, group_event_id)?;
    let mut rows = override_rows(&tx, Some(group_event_id))?
        .remove(group_event_id)
        .unwrap_or_default();
    rows.retain(|(field, _)| !clear.contains(field) && !set.contains_key(field));
    rows.extend(set.iter().map(|(f, v)| (f.clone(), v.clone())));
    rows.sort_by(|a, b| a.0.cmp(&b.0));

    let touches_dates = set
        .keys()
        .chain(clear)
        .any(|f| DATE_FIELDS.contains(&f.as_str()));
    let dated = rows
        .iter()
        .filter(|(f, _)| DATE_FIELDS.contains(&f.as_str()))
        .count();
    if touches_dates && dated != 0 && dated != DATE_FIELDS.len() {
        return Err(invalid("start, end and precision are overridden together"));
    }
    apply_all(&mut event, &rows)?;
    if set.contains_key("laneId") {
        events::ensure_lane_exists(&tx, event.lane_id.as_deref())?;
    }
    events::validate(&to_input(&event))?;

    for field in clear {
        tx.execute(
            "DELETE FROM event_overrides WHERE group_event_id = ?1 AND field = ?2",
            params![group_event_id, field],
        )?;
    }
    for (field, value_json) in set {
        tx.execute(
            "INSERT INTO event_overrides (group_event_id, field, value_json) VALUES (?1, ?2, ?3)
             ON CONFLICT(group_event_id, field) DO UPDATE SET value_json = excluded.value_json",
            params![group_event_id, field, value_json],
        )?;
    }
    tx.commit()?;
    Ok(())
}

/// Removes the override row, so the group value applies again. A missing row is fine.
pub fn revert_event_override(conn: &Connection, group_event_id: &str, field: &str) -> Result<()> {
    check_field(field)?;
    conn.execute(
        "DELETE FROM event_overrides WHERE group_event_id = ?1 AND field = ?2",
        params![group_event_id, field],
    )?;
    Ok(())
}

pub fn list_event_overrides(conn: &Connection, group_event_id: &str) -> Result<Vec<String>> {
    let mut stmt =
        conn.prepare("SELECT field FROM event_overrides WHERE group_event_id = ?1 ORDER BY field")?;
    let fields = stmt
        .query_map([group_event_id], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<String>>>()?;
    Ok(fields)
}

/// Own lanes, then group lanes (read-only).
pub fn list_effective_lanes(conn: &Connection) -> Result<Vec<Lane>> {
    let mut lanes = events::list_lanes(conn)?;
    if group_available(conn)? {
        let group = conn
            .prepare(GROUP_LANES)?
            .query_map([], |r| {
                Ok(Lane {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    sort: r.get(2)?,
                    origin: LaneOrigin::Group,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        lanes.extend(group);
    }
    Ok(lanes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open::{
        GroupStatus, create_group, create_project, meta_get, open_group, open_project,
    };
    use std::path::PathBuf;
    use tempfile::TempDir;

    struct Fixture {
        _dir: TempDir,
        gpath: PathBuf,
        ppath: PathBuf,
        gid: String,
        event: String,
        lane1: String,
        lane2: String,
    }

    fn date(year: i64, month: Option<i64>, day: Option<i64>) -> EventDate {
        EventDate {
            year,
            month,
            day,
            hour: None,
        }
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

    /// Group with lanes `G1`, `G2` and one event in `G1`. The project is attached to it.
    fn fixture() -> Fixture {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        drop(g);
        let g = open_group(&gpath).unwrap();
        let lane1 = events::create_lane(&g, "G1").unwrap().id;
        let lane2 = events::create_lane(&g, "G2").unwrap().id;
        let event = events::create_event(
            &g,
            &EventInput {
                lane_id: Some(lane1.clone()),
                start: Some(date(1850, Some(6), Some(2))),
                end: Some(date(1850, Some(6), Some(5))),
                precision: Some(Precision::Day),
                location_entry_id: Some("loc1".into()),
                scene_id: Some("scene1".into()),
                description: Some("desc".into()),
                image: Some("img.png".into()),
                participants: vec!["p1".into(), "p2".into()],
                ..input("Battle")
            },
        )
        .unwrap()
        .id;
        drop(g);
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        Fixture {
            _dir: dir,
            gpath,
            ppath,
            gid,
            event,
            lane1,
            lane2,
        }
    }

    fn attached(f: &Fixture) -> Connection {
        let (conn, status) = open_project(&f.ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        conn
    }

    fn set(conn: &Connection, id: &str, field: &str, json: &str) {
        set_event_override(conn, id, field, json).unwrap();
    }

    fn names(e: &EffectiveEvent) -> Vec<&str> {
        e.overridden_fields.iter().map(String::as_str).collect()
    }

    fn assert_invalid(result: Result<()>) {
        assert!(matches!(result, Err(DbError::Invalid(_))), "{result:?}");
    }

    #[test]
    fn no_group_lists_only_own_events() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let (conn, status) = open_project(&path).unwrap();
        assert_eq!(status, GroupStatus::None);
        let own = events::create_event(&conn, &input("Own")).unwrap();
        assert_eq!(
            list_effective_events(&conn, None).unwrap(),
            vec![EffectiveEvent {
                event: own.clone(),
                source: EventSource::Own,
                overridden_fields: Vec::new(),
            }]
        );
        assert_eq!(get_effective_event(&conn, &own.id).unwrap().event, own);
    }

    #[test]
    fn group_event_without_override_equals_group_data() {
        let f = fixture();
        let conn = attached(&f);
        let g = open_group(&f.gpath).unwrap();
        let expected = events::get_event(&g, &f.event).unwrap();
        let got = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(
            got,
            EffectiveEvent {
                event: expected,
                source: EventSource::Group,
                overridden_fields: Vec::new(),
            }
        );
        assert_eq!(
            list_effective_events(&conn, None).unwrap(),
            vec![got.clone()]
        );
        assert_eq!(
            list_effective_events(&conn, Some(&f.lane1)).unwrap(),
            vec![got]
        );
        assert!(
            list_effective_events(&conn, Some(&f.lane2))
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn each_field_override_wins() {
        let f = fixture();
        let conn = attached(&f);
        let id = f.event.as_str();
        set(&conn, id, "title", "\"Renamed\"");
        set(&conn, id, "laneId", &format!("\"{}\"", f.lane2));
        set(&conn, id, "start", r#"{"year":1850,"month":6,"day":3}"#);
        set(&conn, id, "end", r#"{"year":1850,"month":6,"day":10}"#);
        set(&conn, id, "precision", "\"month\"");
        set(&conn, id, "locationEntryId", "\"loc2\"");
        set(&conn, id, "sceneId", "\"scene2\"");
        set(&conn, id, "description", "\"new\"");
        set(&conn, id, "image", "\"img2.png\"");
        set(&conn, id, "participants", r#"["p3"]"#);

        let got = get_effective_event(&conn, id).unwrap();
        assert_eq!(got.event.title, "Renamed");
        assert_eq!(got.event.lane_id.as_deref(), Some(f.lane2.as_str()));
        assert_eq!(got.event.start, Some(date(1850, Some(6), Some(3))));
        assert_eq!(got.event.end, Some(date(1850, Some(6), Some(10))));
        assert_eq!(got.event.precision, Some(Precision::Month));
        assert_eq!(got.event.location_entry_id.as_deref(), Some("loc2"));
        assert_eq!(got.event.scene_id.as_deref(), Some("scene2"));
        assert_eq!(got.event.description.as_deref(), Some("new"));
        assert_eq!(got.event.image.as_deref(), Some("img2.png"));
        assert_eq!(got.event.participants, ["p3"]);
        assert_eq!(got.source, EventSource::Overridden);
        assert_eq!(
            names(&got),
            [
                "description",
                "end",
                "image",
                "laneId",
                "locationEntryId",
                "participants",
                "precision",
                "sceneId",
                "start",
                "title",
            ]
        );
        assert!(
            list_effective_events(&conn, Some(&f.lane1))
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            list_effective_events(&conn, Some(&f.lane2)).unwrap().len(),
            1
        );
    }

    #[test]
    fn null_override_clears_end_and_description() {
        let f = fixture();
        let conn = attached(&f);
        set(&conn, &f.event, "end", "null");
        set(&conn, &f.event, "description", "null");
        let got = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(got.event.end, None);
        assert_eq!(got.event.description, None);
        assert_eq!(got.source, EventSource::Overridden);
        assert_eq!(names(&got), ["description", "end"]);
    }

    #[test]
    fn revert_restores_group_value() {
        let f = fixture();
        let conn = attached(&f);
        set(&conn, &f.event, "title", "\"Renamed\"");
        set(&conn, &f.event, "description", "null");
        revert_event_override(&conn, &f.event, "title").unwrap();
        let got = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(got.event.title, "Battle");
        assert_eq!(names(&got), ["description"]);

        revert_event_override(&conn, &f.event, "description").unwrap();
        revert_event_override(&conn, &f.event, "description").unwrap();
        let got = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(got.event.description.as_deref(), Some("desc"));
        assert_eq!(got.source, EventSource::Group);
        assert!(got.overridden_fields.is_empty());
        assert!(matches!(
            revert_event_override(&conn, &f.event, "bogus"),
            Err(DbError::Invalid(_))
        ));
    }

    #[test]
    fn participants_override_replaces_whole_set() {
        let f = fixture();
        let conn = attached(&f);
        set(&conn, &f.event, "participants", r#"["p3","p3"]"#);
        assert_eq!(
            get_effective_event(&conn, &f.event)
                .unwrap()
                .event
                .participants,
            ["p3"]
        );
        set(&conn, &f.event, "participants", "[]");
        assert!(
            get_effective_event(&conn, &f.event)
                .unwrap()
                .event
                .participants
                .is_empty()
        );
    }

    #[test]
    fn invalid_overrides_are_rejected() {
        let f = fixture();
        let conn = attached(&f);
        let id = f.event.as_str();
        assert_invalid(set_event_override(&conn, id, "bogus", "\"x\""));
        assert_invalid(set_event_override(&conn, id, "title", "1"));
        assert_invalid(set_event_override(&conn, id, "title", "null"));
        assert_invalid(set_event_override(&conn, id, "title", "\"   \""));
        assert_invalid(set_event_override(&conn, id, "laneId", "5"));
        assert_invalid(set_event_override(&conn, id, "precision", "\"week\""));
        assert_invalid(set_event_override(&conn, id, "end", r#"{"year":1849}"#));
        assert_invalid(set_event_override(&conn, id, "start", "null"));
        assert!(matches!(
            set_event_override(&conn, "missing", "title", "\"x\""),
            Err(DbError::NotFound(_))
        ));
        assert!(list_event_overrides(&conn, id).unwrap().is_empty());
        assert_eq!(
            get_effective_event(&conn, id).unwrap().source,
            EventSource::Group
        );
    }

    #[test]
    fn project_writes_leave_group_file_unchanged() {
        let f = fixture();
        let conn = attached(&f);
        let (before_events, before_lanes) = {
            let g = open_group(&f.gpath).unwrap();
            (
                events::list_events(&g, None).unwrap(),
                events::list_lanes(&g).unwrap(),
            )
        };
        set(&conn, &f.event, "title", "\"Renamed\"");
        set(&conn, &f.event, "participants", r#"["p3"]"#);
        revert_event_override(&conn, &f.event, "title").unwrap();
        events::create_event(&conn, &input("Own")).unwrap();
        events::create_lane(&conn, "P1").unwrap();

        let g = open_group(&f.gpath).unwrap();
        assert_eq!(events::list_events(&g, None).unwrap(), before_events);
        assert_eq!(events::list_lanes(&g).unwrap(), before_lanes);
    }

    #[test]
    fn missing_group_file_keeps_own_events_working() {
        let dir = tempfile::tempdir().unwrap();
        let ppath = dir.path().join("p.db");
        let gone = dir.path().join("gone.db");
        drop(create_project(&ppath, "P", Some(("gid", gone.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Unavailable);

        let own = events::create_event(&conn, &input("Own")).unwrap();
        let lane = events::create_lane(&conn, "P1").unwrap();
        assert_eq!(
            list_effective_events(&conn, None).unwrap(),
            vec![EffectiveEvent {
                event: own.clone(),
                source: EventSource::Own,
                overridden_fields: Vec::new(),
            }]
        );
        assert_eq!(get_effective_event(&conn, &own.id).unwrap().event, own);
        assert_eq!(list_effective_lanes(&conn).unwrap(), vec![lane]);
        assert!(matches!(
            get_effective_event(&conn, "missing"),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            set_event_override(&conn, "missing", "title", "\"x\""),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn lanes_list_own_then_group() {
        let f = fixture();
        let conn = attached(&f);
        events::create_lane(&conn, "P1").unwrap();
        let names: Vec<String> = list_effective_lanes(&conn)
            .unwrap()
            .into_iter()
            .map(|l| l.name)
            .collect();
        assert_eq!(names, ["P1", "G1", "G2"]);
    }

    fn apply(conn: &Connection, id: &str, set: &[(&str, &str)], clear: &[&str]) -> Result<()> {
        let set = set
            .iter()
            .map(|(f, v)| (f.to_string(), v.to_string()))
            .collect::<BTreeMap<_, _>>();
        let clear: Vec<String> = clear.iter().map(|f| f.to_string()).collect();
        apply_event_overrides(conn, id, &set, &clear)
    }

    const DATES: [&str; 3] = [
        r#"{"year":1850,"month":6,"day":3}"#,
        r#"{"year":1850,"month":6,"day":10}"#,
        "\"month\"",
    ];

    #[test]
    fn apply_sets_dates_lane_and_title_in_one_write() {
        let f = fixture();
        let conn = attached(&f);
        let lane2 = format!("\"{}\"", f.lane2);
        apply(
            &conn,
            &f.event,
            &[
                ("start", DATES[0]),
                ("end", DATES[1]),
                ("precision", DATES[2]),
                ("laneId", &lane2),
                ("title", "\"Renamed\""),
            ],
            &[],
        )
        .unwrap();
        let got = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(got.event.start, Some(date(1850, Some(6), Some(3))));
        assert_eq!(got.event.end, Some(date(1850, Some(6), Some(10))));
        assert_eq!(got.event.precision, Some(Precision::Month));
        assert_eq!(got.event.lane_id.as_deref(), Some(f.lane2.as_str()));
        assert_eq!(got.event.title, "Renamed");
        assert_eq!(
            names(&got),
            ["end", "laneId", "precision", "start", "title"]
        );
    }

    #[test]
    fn apply_mixes_sets_and_clears() {
        let f = fixture();
        let conn = attached(&f);
        apply(
            &conn,
            &f.event,
            &[("title", "\"Renamed\""), ("description", "null")],
            &[],
        )
        .unwrap();
        apply(
            &conn,
            &f.event,
            &[("image", "\"x.png\"")],
            &["title", "description"],
        )
        .unwrap();
        let got = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(got.event.title, "Battle");
        assert_eq!(got.event.description.as_deref(), Some("desc"));
        assert_eq!(got.event.image.as_deref(), Some("x.png"));
        assert_eq!(names(&got), ["image"]);
    }

    #[test]
    fn refused_apply_writes_nothing_even_for_earlier_sets() {
        let f = fixture();
        let conn = attached(&f);
        let before = get_effective_event(&conn, &f.event).unwrap();
        let result = apply(
            &conn,
            &f.event,
            &[
                ("title", "\"Renamed\""),
                ("start", DATES[1]),
                ("end", r#"{"year":1850,"month":6,"day":5}"#),
                ("precision", "\"day\""),
                ("description", "\"new\""),
            ],
            &[],
        );
        assert_invalid(result);
        assert!(list_event_overrides(&conn, &f.event).unwrap().is_empty());
        assert_eq!(get_effective_event(&conn, &f.event).unwrap(), before);
    }

    #[test]
    fn refused_apply_keeps_existing_overrides() {
        let f = fixture();
        let conn = attached(&f);
        apply(&conn, &f.event, &[("title", "\"Renamed\"")], &[]).unwrap();
        assert_invalid(apply(
            &conn,
            &f.event,
            &[("description", "\"x\"")],
            &["title", "bogus"],
        ));
        assert_eq!(list_event_overrides(&conn, &f.event).unwrap(), ["title"]);
    }

    #[test]
    fn lane_override_must_name_an_existing_lane() {
        let f = fixture();
        let conn = attached(&f);
        let missing = apply(
            &conn,
            &f.event,
            &[("title", "\"Renamed\""), ("laneId", "\"nope\"")],
            &[],
        );
        assert_invalid(missing);
        assert!(list_event_overrides(&conn, &f.event).unwrap().is_empty());
        apply(&conn, &f.event, &[("laneId", &format!("\"{}\"", f.lane2))], &[]).unwrap();
        apply(&conn, &f.event, &[("laneId", "null")], &[]).unwrap();
        assert_eq!(get_effective_event(&conn, &f.event).unwrap().event.lane_id, None);
    }

    #[test]
    fn override_rejects_days_the_month_does_not_have() {
        let f = fixture();
        let conn = attached(&f);
        let bad = r#"{"year":2023,"month":2,"day":29}"#;
        assert_invalid(apply(
            &conn,
            &f.event,
            &[("start", bad), ("end", bad), ("precision", "\"day\"")],
            &[],
        ));
        assert!(list_event_overrides(&conn, &f.event).unwrap().is_empty());
    }

    #[test]
    fn date_fields_are_overridden_together_or_not_at_all() {
        let f = fixture();
        let conn = attached(&f);
        assert_invalid(apply(&conn, &f.event, &[("end", DATES[1])], &[]));
        assert_invalid(apply(
            &conn,
            &f.event,
            &[("start", DATES[0]), ("end", DATES[1])],
            &[],
        ));
        assert_invalid(apply(&conn, &f.event, &[("precision", DATES[2])], &[]));
        assert!(list_event_overrides(&conn, &f.event).unwrap().is_empty());

        apply(
            &conn,
            &f.event,
            &[
                ("start", DATES[0]),
                ("end", DATES[1]),
                ("precision", DATES[2]),
            ],
            &[],
        )
        .unwrap();
        apply(&conn, &f.event, &[("end", "null")], &[]).unwrap();
        assert_invalid(apply(&conn, &f.event, &[], &["start"]));
        assert_invalid(apply(&conn, &f.event, &[], &["start", "end"]));
        assert_eq!(list_event_overrides(&conn, &f.event).unwrap().len(), 3);

        apply(&conn, &f.event, &[], &["start", "end", "precision"]).unwrap();
        let got = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(got.event.start, Some(date(1850, Some(6), Some(2))));
        assert_eq!(got.event.end, Some(date(1850, Some(6), Some(5))));
        assert_eq!(got.source, EventSource::Group);
    }

    #[test]
    fn non_date_change_ignores_a_partial_date_override() {
        let f = fixture();
        let conn = attached(&f);
        set(&conn, &f.event, "end", DATES[1]);
        apply(&conn, &f.event, &[("title", "\"Renamed\"")], &[]).unwrap();
        assert_eq!(
            list_event_overrides(&conn, &f.event).unwrap(),
            ["end", "title"]
        );
    }

    #[test]
    fn apply_rejects_unknown_and_contradictory_fields() {
        let f = fixture();
        let conn = attached(&f);
        assert_invalid(apply(&conn, &f.event, &[("bogus", "\"x\"")], &[]));
        assert_invalid(apply(&conn, &f.event, &[], &["bogus"]));
        assert_invalid(apply(&conn, &f.event, &[("title", "\"x\"")], &["title"]));
        assert!(list_event_overrides(&conn, &f.event).unwrap().is_empty());
    }

    #[test]
    fn apply_is_refused_for_own_and_missing_events() {
        let f = fixture();
        let conn = attached(&f);
        let own = events::create_event(&conn, &input("Own")).unwrap();
        assert!(matches!(
            apply(&conn, &own.id, &[("title", "\"x\"")], &[]),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            apply(&conn, "missing", &[("title", "\"x\"")], &[]),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn apply_without_group_is_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", None).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();
        let own = events::create_event(&conn, &input("Own")).unwrap();
        assert!(matches!(
            apply(&conn, &own.id, &[("title", "\"x\"")], &[]),
            Err(DbError::NotFound(_))
        ));
    }
}
