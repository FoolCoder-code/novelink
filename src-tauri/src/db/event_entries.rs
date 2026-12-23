//! Timeline events are entries of the built-in event type. The title is the entry name, the date is
//! the `when` value, and the lane is an event placement. A project reads group events with its own
//! overrides on top, and cannot delete them.

use std::collections::{BTreeMap, HashMap, HashSet};

use rusqlite::{params, Connection, OptionalExtension, Params, Row};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;

use super::calendar::{event_ruleset, GREGORIAN_ID};
use super::date_range::{normalize_span, DateRange};
use super::effective_events::list_effective_lanes;
use super::effective_entries::{
    ensure_group_entry, get_effective_entry, group_available, list_effective_entries,
    EffectiveEntry, EntrySource, GROUP_ONLY, MAX_NAME_CHARS,
};
use super::effective_types::{find_system_slot, find_system_type, get_effective_type};
use super::entries::{create_entry_in, delete_entry, set_entry_name_in, touch_entry};
use super::event_links::{propagate_when, Propagation};
use super::event_placements::{
    clear_placement_override, has_overrides, set_placement, set_placement_override,
};
use super::events::{date_key, ensure_lane_exists, validate_span, EventDate, Precision};
use super::handle::normalize_nfc;
use super::open::{DbError, Result};
use super::tx::begin_write;
use super::visible::existing_entries;
use super::types::EVENT_SYSTEM_KEY;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EventSource {
    Own,
    Group,
    Overridden,
}

/// `scene_id` and `image` have no source yet, so they are always null.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: String,
    pub title: String,
    pub lane_id: Option<String>,
    pub ruleset_id: Option<String>,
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
    /// Required on create. A stored event with none is Gregorian.
    pub ruleset_id: Option<String>,
    pub start: Option<EventDate>,
    pub end: Option<EventDate>,
    pub precision: Option<Precision>,
    pub location_entry_id: Option<String>,
    pub scene_id: Option<String>,
    pub description: Option<String>,
    pub image: Option<String>,
    #[serde(default)]
    pub participants: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveEvent {
    pub event: Event,
    pub source: EventSource,
    pub overridden_fields: Vec<String>,
}

/// An own event after a write, with the events the write moved and the ones it could not move.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventWrite {
    #[serde(flatten)]
    pub event: Event,
    pub moved: Vec<String>,
    pub blocked: Vec<String>,
}

/// Field names of the override API. Start, end and precision are overridden together.
const OVERRIDABLE: [&str; 8] = [
    "title",
    "laneId",
    "start",
    "end",
    "precision",
    "locationEntryId",
    "description",
    "participants",
];
const DATE_FIELDS: [&str; 3] = ["start", "end", "precision"];
pub(crate) const INHERITED_TIME: &str = "群組事件的時間不能在專案中改變 A group event's time cannot change in a project";
const GROUP_EVENT_DELETE: &str =
    "群組事件不能在專案中刪除 Group events cannot be deleted in a project";

fn invalid(msg: impl Into<String>) -> DbError {
    DbError::Invalid(msg.into())
}

fn to_json<T: Serialize>(value: &T) -> Result<String> {
    serde_json::to_string(value).map_err(|e| invalid(e.to_string()))
}

fn parse<T: DeserializeOwned>(field: &str, json: &str) -> Result<T> {
    serde_json::from_str(json).map_err(|e| invalid(format!("{field}: {e}")))
}

/// Checks the title and the dates on the event's own calendar, read inside the caller's transaction.
fn validate(conn: &Connection, input: &EventInput) -> Result<()> {
    if input.title.trim().is_empty() {
        return Err(invalid("title must not be empty"));
    }
    let ruleset = event_ruleset(conn, input.ruleset_id.as_deref())?;
    validate_span(&ruleset, input.start.as_ref(), input.end.as_ref(), input.precision)
}

/// Fills the empty date parts of a new or changed event. Runs before `validate`.
fn fill_span(input: &EventInput) -> Result<EventInput> {
    let (start, end) = normalize_span(input.start.clone(), input.end.clone())?;
    Ok(EventInput { start, end, ..input.clone() })
}

fn to_input(event: &Event) -> EventInput {
    EventInput {
        title: event.title.clone(),
        lane_id: event.lane_id.clone(),
        ruleset_id: event.ruleset_id.clone(),
        start: event.start.clone(),
        end: event.end.clone(),
        precision: event.precision,
        location_entry_id: event.location_entry_id.clone(),
        scene_id: None,
        description: event.description.clone(),
        image: None,
        participants: event.participants.clone(),
    }
}

/// Slot ids of the event type's system slots. `None` when the type has no such slot.
struct Slots {
    when: Option<String>,
    participants: Option<String>,
    place: Option<String>,
    description: Option<String>,
}

fn required(slot: &Option<String>) -> Result<&str> {
    slot.as_deref()
        .ok_or_else(|| invalid("事件類型缺少系統欄位 The event type lacks a system slot"))
}

/// The type that creates events: the group's when reachable, else the project's own.
fn event_type_id(conn: &Connection) -> Result<Option<String>> {
    Ok(find_system_type(conn, EVENT_SYSTEM_KEY)?.map(|t| t.entry_type.id))
}

/// Every event type the file reads: the reachable group's, then the project's own. Events made
/// in the own type stay visible when the group comes back.
pub(crate) fn event_type_ids(conn: &Connection) -> Result<Vec<String>> {
    let mut ids: Vec<String> = event_type_id(conn)?.into_iter().collect();
    let own: Option<String> = conn
        .query_row(
            "SELECT id FROM main.entry_types WHERE system_key = ?1",
            [EVENT_SYSTEM_KEY],
            |r| r.get(0),
        )
        .optional()?;
    ids.extend(own.filter(|id| !ids.contains(id)));
    Ok(ids)
}

fn is_event_type(conn: &Connection, type_id: &str) -> Result<bool> {
    match get_effective_type(conn, type_id) {
        Ok(t) => Ok(t.entry_type.system_key.as_deref() == Some(EVENT_SYSTEM_KEY)),
        Err(DbError::NotFound(_)) => Ok(false),
        Err(e) => Err(e),
    }
}

fn slots_of(conn: &Connection, type_id: &str) -> Result<Slots> {
    let slot = |key: &str| -> Result<Option<String>> {
        Ok(find_system_slot(conn, type_id, key)?.map(|s| s.id.clone()))
    };
    Ok(Slots {
        when: slot("when")?,
        participants: slot("participants")?,
        place: slot("place")?,
        description: slot("description")?,
    })
}

/// Drops ids that name no entry, and repeats. A deleted participant leaves a stale id in its value.
fn existing_ids(ids: Vec<String>, existing: &HashSet<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    ids.into_iter()
        .filter(|id| seen.insert(id.clone()) && existing.contains(id))
        .collect()
}

fn stored<T: DeserializeOwned>(
    values: &HashMap<String, String>,
    slot: &Option<String>,
) -> Option<T> {
    let json = values.get(slot.as_ref()?)?;
    serde_json::from_str(json).ok()
}

fn ids_of(value: Option<Value>) -> Vec<String> {
    match value {
        Some(Value::Array(items)) => items
            .into_iter()
            .filter_map(|v| v.as_str().map(str::to_string))
            .collect(),
        Some(Value::String(id)) => vec![id],
        _ => Vec::new(),
    }
}

/// Field names of the entry's own overrides, as the override API shows them.
fn overridden_fields(facts: &EventFacts, entry: &EffectiveEntry, slots: &Slots) -> Vec<String> {
    if entry.source == EntrySource::Own {
        return Vec::new();
    }
    let mut fields = Vec::new();
    if facts.name_overridden.contains(&entry.id) {
        fields.push("title".to_string());
    }
    if facts.placement_overridden.contains(&entry.id) {
        fields.push("laneId".to_string());
    }
    for slot in facts.value_overrides.get(&entry.id).into_iter().flatten() {
        let names: &[&str] = if slots.when.as_ref() == Some(slot) {
            &DATE_FIELDS
        } else if slots.participants.as_ref() == Some(slot) {
            &["participants"]
        } else if slots.place.as_ref() == Some(slot) {
            &["locationEntryId"]
        } else if slots.description.as_ref() == Some(slot) {
            &["description"]
        } else {
            &[]
        };
        fields.extend(names.iter().map(|name| name.to_string()));
    }
    fields.sort();
    fields.dedup();
    fields
}

fn place_id(values: &HashMap<String, String>, slots: &Slots) -> Option<String> {
    stored::<Option<String>>(values, &slots.place).flatten()
}

fn participants_of(values: &HashMap<String, String>, slots: &Slots) -> Vec<String> {
    ids_of(stored::<Value>(values, &slots.participants))
}

/// What `read_event` reads, loaded for a batch of entries by `load_facts`.
#[derive(Default)]
struct EventFacts {
    /// Slot values per entry, as `effective_values` resolves them.
    values: HashMap<String, HashMap<String, String>>,
    /// The entry's lane when that lane exists.
    lanes: HashMap<String, String>,
    /// Ids that name an entry in either file.
    existing: HashSet<String>,
    name_overridden: HashSet<String>,
    placement_overridden: HashSet<String>,
    value_overrides: HashMap<String, Vec<String>>,
}

const GROUP_VALUES: &str = "SELECT g.entry_id, g.slot_id,
       CASE WHEN o.slot_id IS NOT NULL THEN o.value_json ELSE g.value_json END
     FROM grp.entry_values g
     LEFT JOIN main.entry_value_overrides o
       ON o.group_entry_id = g.entry_id AND o.slot_id = g.slot_id
     WHERE g.entry_id IN (SELECT value FROM json_each(?1))
     UNION ALL
     SELECT o.group_entry_id, o.slot_id, o.value_json
     FROM main.entry_value_overrides o
     WHERE o.group_entry_id IN (SELECT value FROM json_each(?1))
       AND NOT EXISTS (
         SELECT 1 FROM grp.entry_values g
         WHERE g.entry_id = o.group_entry_id AND g.slot_id = o.slot_id)
     UNION ALL
     SELECT p.group_entry_id, p.slot_id, p.value_json
     FROM main.project_slot_values p
     WHERE p.group_entry_id IN (SELECT value FROM json_each(?1))";

fn column_set(conn: &Connection, sql: &str, params: impl Params) -> Result<HashSet<String>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params, |r| r.get(0))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn rows_of<T>(
    conn: &Connection,
    sql: &str,
    params: impl Params,
    row: fn(&Row<'_>) -> rusqlite::Result<T>,
) -> Result<Vec<T>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params, row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn str_pair(r: &Row<'_>) -> rusqlite::Result<(String, String)> {
    Ok((r.get(0)?, r.get(1)?))
}

fn nullable_pair(r: &Row<'_>) -> rusqlite::Result<(String, Option<String>)> {
    Ok((r.get(0)?, r.get(1)?))
}

fn value_row(r: &Row<'_>) -> rusqlite::Result<(String, String, String)> {
    Ok((r.get(0)?, r.get(1)?, r.get(2)?))
}

/// Reads what the events need in a fixed number of set queries. The ids go in as one JSON array.
fn load_facts(conn: &Connection, entries: &[EffectiveEntry], slots: &Slots) -> Result<EventFacts> {
    let group = group_available(conn)?;
    let ids: Vec<&str> = entries.iter().map(|e| e.id.as_str()).collect();
    let ids = to_json(&ids)?;
    let ids = ids.as_str();
    let mut facts = EventFacts::default();

    let own = column_set(
        conn,
        "SELECT id FROM main.entries WHERE id IN (SELECT value FROM json_each(?1))",
        [ids],
    )?;
    let own_values = rows_of(
        conn,
        "SELECT entry_id, slot_id, value_json FROM main.entry_values
         WHERE entry_id IN (SELECT value FROM json_each(?1))",
        [ids],
        value_row,
    )?;
    for (id, slot, json) in own_values.into_iter().filter(|(id, _, _)| own.contains(id)) {
        facts.values.entry(id).or_default().insert(slot, json);
    }
    if group {
        for (id, slot, json) in rows_of(conn, GROUP_VALUES, [ids], value_row)? {
            if !own.contains(&id) {
                facts.values.entry(id).or_default().insert(slot, json);
            }
        }
    }

    let own_lanes: HashMap<String, String> = rows_of(
        conn,
        "SELECT entry_id, lane_id FROM main.event_placements
         WHERE entry_id IN (SELECT value FROM json_each(?1))",
        [ids],
        str_pair,
    )?
    .into_iter()
    .collect();
    let group_lanes: HashMap<String, String> = if group {
        rows_of(
            conn,
            "SELECT entry_id, lane_id FROM grp.event_placements
             WHERE entry_id IN (SELECT value FROM json_each(?1))",
            [ids],
            str_pair,
        )?
        .into_iter()
        .collect()
    } else {
        HashMap::new()
    };
    let lane_overrides: HashMap<String, Option<String>> = if has_overrides(conn)? {
        rows_of(
            conn,
            "SELECT group_entry_id, lane_id FROM main.event_placement_overrides
             WHERE group_entry_id IN (SELECT value FROM json_each(?1))",
            [ids],
            nullable_pair,
        )?
        .into_iter()
        .collect()
    } else {
        HashMap::new()
    };
    facts.placement_overridden = lane_overrides.keys().cloned().collect();
    let lanes_sql = if group {
        "SELECT id FROM main.lanes UNION SELECT id FROM grp.lanes"
    } else {
        "SELECT id FROM main.lanes"
    };
    let existing_lanes = column_set(conn, lanes_sql, [])?;
    for entry in entries {
        let lane = match lane_overrides.get(&entry.id) {
            Some(overridden) => overridden.clone(),
            None => own_lanes
                .get(&entry.id)
                .or_else(|| group_lanes.get(&entry.id))
                .cloned(),
        };
        if let Some(lane) = lane.filter(|lane| existing_lanes.contains(lane)) {
            facts.lanes.insert(entry.id.clone(), lane);
        }
    }

    if entries.iter().any(|e| e.source != EntrySource::Own) {
        facts.name_overridden = column_set(
            conn,
            "SELECT group_entry_id FROM main.entry_name_overrides
             WHERE group_entry_id IN (SELECT value FROM json_each(?1))",
            [ids],
        )?;
        for (id, slot) in rows_of(
            conn,
            "SELECT group_entry_id, slot_id FROM main.entry_value_overrides
             WHERE group_entry_id IN (SELECT value FROM json_each(?1))",
            [ids],
            str_pair,
        )? {
            facts.value_overrides.entry(id).or_default().push(slot);
        }
    }

    let refs: Vec<String> = entries
        .iter()
        .filter_map(|e| facts.values.get(&e.id))
        .flat_map(|values| {
            place_id(values, slots)
                .into_iter()
                .chain(participants_of(values, slots))
        })
        .collect();
    facts.existing = existing_entries(conn, &refs)?;
    Ok(facts)
}

/// The event's calendar must exist and be visible, and match its lane's calendar when it has a lane.
pub(crate) fn ensure_event_calendar(conn: &Connection, ruleset_id: Option<&str>, lane_id: Option<&str>) -> Result<()> {
    event_ruleset(conn, ruleset_id)?;
    let Some(lane) = lane_id else {
        return Ok(());
    };
    let lane_calendar = list_effective_lanes(conn)?.into_iter().find(|l| l.id == lane).map(|l| l.ruleset_id);
    if lane_calendar.as_deref() == Some(ruleset_id.unwrap_or(GREGORIAN_ID)) {
        return Ok(());
    }
    Err(invalid("事件的曆法必須與軌道相同 The event calendar must match its lane calendar"))
}

/// Reads one event entry with its values, placement and overrides.
fn read_event(conn: &Connection, entry: EffectiveEntry, slots: &Slots) -> Result<EffectiveEvent> {
    let facts = load_facts(conn, std::slice::from_ref(&entry), slots)?;
    Ok(read_from(&facts, entry, slots))
}

/// Reads one event entry from facts loaded for its batch.
fn read_from(facts: &EventFacts, entry: EffectiveEntry, slots: &Slots) -> EffectiveEvent {
    let empty = HashMap::new();
    let values = facts.values.get(&entry.id).unwrap_or(&empty);
    let range = stored::<DateRange>(values, &slots.when).unwrap_or(DateRange {
        start: None,
        end: None,
        precision: None,
        ruleset_id: None,
    });
    let place = place_id(values, slots).filter(|id| facts.existing.contains(id));
    let participants = existing_ids(participants_of(values, slots), &facts.existing);
    let fields = overridden_fields(facts, &entry, slots);
    let source = match (entry.source, fields.is_empty()) {
        (EntrySource::Own, _) => EventSource::Own,
        (_, true) => EventSource::Group,
        (_, false) => EventSource::Overridden,
    };
    let event = Event {
        lane_id: facts.lanes.get(&entry.id).cloned(),
        ruleset_id: range.ruleset_id.clone(),
        start: range.start,
        end: range.end,
        precision: range.precision,
        location_entry_id: place,
        scene_id: None,
        description: stored::<Option<String>>(values, &slots.description).flatten(),
        image: None,
        participants,
        created_at: entry.created_at,
        updated_at: entry.updated_at,
        id: entry.id,
        title: entry.name,
    };
    EffectiveEvent {
        event,
        source,
        overridden_fields: fields,
    }
}

/// The event entry with its slots. `NotFound` when the id names no event.
fn event_entry(conn: &Connection, id: &str) -> Result<(EffectiveEntry, Slots)> {
    let missing = || DbError::NotFound(format!("event {id}"));
    let entry = match get_effective_entry(conn, id) {
        Ok(entry) => entry,
        Err(DbError::NotFound(_)) => return Err(missing()),
        Err(e) => return Err(e),
    };
    if !is_event_type(conn, &entry.type_id)? {
        return Err(missing());
    }
    let slots = slots_of(conn, &entry.type_id)?;
    Ok((entry, slots))
}

/// Every event the file sees, of each event type it reads.
fn all_events(conn: &Connection) -> Result<Vec<EffectiveEvent>> {
    let mut events = Vec::new();
    for type_id in event_type_ids(conn)? {
        let slots = slots_of(conn, &type_id)?;
        let entries = list_effective_entries(conn, Some(type_id.as_str()))?;
        let facts = load_facts(conn, &entries, &slots)?;
        events.extend(entries.into_iter().map(|entry| read_from(&facts, entry, &slots)));
    }
    Ok(events)
}

/// Scheduled events by start, then unscheduled ones by `created_at`, then id.
fn schedule_key(e: &EffectiveEvent) -> (bool, (i64, i64, i64, i64), i64, String) {
    let event = &e.event;
    (
        event.start.is_none(),
        event.start.as_ref().map_or((0, 0, 0, 0), date_key),
        event.created_at,
        event.id.clone(),
    )
}

/// Events on `lane_id`, or on every lane when `None`, in schedule order.
pub fn list_events(conn: &Connection, lane_id: Option<&str>) -> Result<Vec<EffectiveEvent>> {
    let mut events: Vec<EffectiveEvent> = all_events(conn)?
        .into_iter()
        .filter(|e| lane_id.is_none_or(|lane| e.event.lane_id.as_deref() == Some(lane)))
        .collect();
    events.sort_by_key(schedule_key);
    Ok(events)
}

/// What an event names in its participants and place, with the name of the field that does.
pub(crate) struct EventTie {
    pub event_id: String,
    pub target_id: String,
    pub field: String,
}

/// The ties of every event the file sees. Only entries that exist are named.
pub(crate) fn event_ties(conn: &Connection) -> Result<Vec<EventTie>> {
    let mut ties = Vec::new();
    for type_id in event_type_ids(conn)? {
        let slots = slots_of(conn, &type_id)?;
        let name = |key: &str| -> Result<String> { Ok(find_system_slot(conn, &type_id, key)?.map_or(String::new(), |s| s.name.clone())) };
        let (participants, place) = (name("participants")?, name("place")?);
        let entries = list_effective_entries(conn, Some(type_id.as_str()))?;
        let facts = load_facts(conn, &entries, &slots)?;
        for entry in entries {
            let event = read_from(&facts, entry, &slots).event;
            let named = event.participants.into_iter().map(|id| (id, &participants));
            for (target_id, field) in named.chain(event.location_entry_id.map(|id| (id, &place))) {
                ties.push(EventTie { event_id: event.id.clone(), target_id, field: field.clone() });
            }
        }
    }
    Ok(ties)
}

/// Ids that some event lists as a participant, in own or group events.
pub fn participant_ids(conn: &Connection) -> Result<HashSet<String>> {
    Ok(list_events(conn, None)?
        .into_iter()
        .flat_map(|e| e.event.participants)
        .collect())
}

pub fn list_unscheduled(conn: &Connection) -> Result<Vec<EffectiveEvent>> {
    let mut events: Vec<EffectiveEvent> = all_events(conn)?
        .into_iter()
        .filter(|e| e.event.start.is_none())
        .collect();
    events.sort_by_key(|e| (e.event.created_at, e.event.id.clone()));
    Ok(events)
}

pub fn get_effective_event(conn: &Connection, id: &str) -> Result<EffectiveEvent> {
    let (entry, slots) = event_entry(conn, id)?;
    read_event(conn, entry, &slots)
}

pub fn get_event(conn: &Connection, id: &str) -> Result<Event> {
    Ok(get_effective_event(conn, id)?.event)
}

/// The `when` slot of an event, or `None` for any other entry. Own and group events both count.
pub(crate) fn when_slot_of(conn: &Connection, entry_id: &str) -> Result<Option<String>> {
    let entry = match get_effective_entry(conn, entry_id) {
        Ok(entry) => entry,
        Err(DbError::NotFound(_)) => return Ok(None),
        Err(e) => return Err(e),
    };
    if !is_event_type(conn, &entry.type_id)? {
        return Ok(None);
    }
    Ok(slots_of(conn, &entry.type_id)?.when)
}

/// The stored `when` value of an own event, with empty fields when none is stored.
pub fn event_when(conn: &Connection, id: &str) -> Result<DateRange> {
    let (_, slots) = event_entry(conn, id)?;
    let json: Option<String> = conn
        .query_row(
            "SELECT value_json FROM main.entry_values WHERE entry_id = ?1 AND slot_id = ?2",
            params![id, required(&slots.when)?],
            |r| r.get(0),
        )
        .optional()?;
    match json {
        Some(json) => parse("when", &json),
        None => Ok(DateRange {
            start: None,
            end: None,
            precision: None,
            ruleset_id: None,
        }),
    }
}

/// Writes the `when` value of an own event. Caller owns the transaction.
pub(crate) fn write_when(tx: &Connection, entry_id: &str, range: &DateRange) -> Result<()> {
    let (_, slots) = event_entry(tx, entry_id)?;
    set_own_value(tx, entry_id, required(&slots.when)?, Some(to_json(range)?))
}

/// Writes an own value, or removes it with `None`. Caller owns the transaction.
fn set_own_value(
    tx: &Connection,
    entry_id: &str,
    slot_id: &str,
    json: Option<String>,
) -> Result<()> {
    match json {
        Some(json) => tx.execute(
            "INSERT INTO main.entry_values (entry_id, slot_id, value_json) VALUES (?1, ?2, ?3)
             ON CONFLICT(entry_id, slot_id) DO UPDATE SET value_json = excluded.value_json",
            params![entry_id, slot_id, json],
        )?,
        None => tx.execute(
            "DELETE FROM main.entry_values WHERE entry_id = ?1 AND slot_id = ?2",
            params![entry_id, slot_id],
        )?,
    };
    Ok(())
}

/// Writes the schedule and lane of an own event. Caller owns the transaction.
fn write_schedule(tx: &Connection, entry_id: &str, slots: &Slots, input: &EventInput) -> Result<()> {
    let range = DateRange {
        start: input.start.clone(),
        end: input.end.clone(),
        precision: input.precision,
        ruleset_id: input.ruleset_id.clone(),
    };
    set_own_value(tx, entry_id, required(&slots.when)?, Some(to_json(&range)?))?;
    set_placement(tx, entry_id, input.lane_id.as_deref())
}

/// Writes every field of a new own event. Caller owns the transaction.
fn write_fields(tx: &Connection, entry_id: &str, slots: &Slots, input: &EventInput) -> Result<()> {
    write_schedule(tx, entry_id, slots, input)?;
    let mut seen = HashSet::new();
    let participants: Vec<&String> = input
        .participants
        .iter()
        .filter(|id| seen.insert(id.as_str()))
        .collect();
    set_own_value(
        tx,
        entry_id,
        required(&slots.participants)?,
        Some(to_json(&participants)?),
    )?;
    let place = input.location_entry_id.as_ref().map(to_json).transpose()?;
    set_own_value(tx, entry_id, required(&slots.place)?, place)?;
    let description = input.description.as_ref().map(to_json).transpose()?;
    set_own_value(tx, entry_id, required(&slots.description)?, description)
}

pub fn create_event(conn: &Connection, input: &EventInput) -> Result<Event> {
    let input = &fill_span(input)?;
    let tx = begin_write(conn)?;
    let type_id = event_type_id(&tx)?.ok_or_else(|| DbError::NotFound("event type".into()))?;
    let ruleset_id = input.ruleset_id.as_deref().ok_or_else(|| invalid("event calendar is required 事件需要曆法"))?;
    ensure_lane_exists(&tx, input.lane_id.as_deref())?;
    ensure_event_calendar(&tx, Some(ruleset_id), input.lane_id.as_deref())?;
    validate(&tx, input)?;
    let slots = slots_of(&tx, &type_id)?;
    let entry = create_entry_in(&tx, &type_id, Some(input.title.trim()))?;
    write_fields(&tx, &entry.id, &slots, input)?;
    tx.commit()?;
    get_event(conn, &entry.id)
}

/// Updates an own event in one transaction. A group event is read-only here.
pub fn update_event(conn: &Connection, id: &str, input: &EventInput) -> Result<EventWrite> {
    let input = &fill_span(input)?;
    let tx = begin_write(conn)?;
    if get_effective_event(&tx, id)?.source != EventSource::Own {
        return Err(invalid(GROUP_ONLY));
    }
    ensure_lane_exists(&tx, input.lane_id.as_deref())?;
    ensure_event_calendar(&tx, input.ruleset_id.as_deref(), input.lane_id.as_deref())?;
    validate(&tx, input)?;
    let slots = event_entry(&tx, id)?.1;
    let before = event_when(&tx, id)?;
    set_entry_name_in(&tx, id, &input.title)?;
    // The timeline panel sends no participants, place or description, so they stay as stored.
    write_schedule(&tx, id, &slots, input)?;
    touch_entry(&tx, id)?;
    let after = event_when(&tx, id)?;
    let Propagation { moved, blocked } = propagate_when(&tx, id, &before, &after)?;
    tx.commit()?;
    Ok(EventWrite {
        event: get_event(conn, id)?,
        moved,
        blocked,
    })
}

pub fn delete_event(conn: &Connection, id: &str) -> Result<()> {
    if get_effective_event(conn, id)?.source != EventSource::Own {
        return Err(invalid(GROUP_EVENT_DELETE));
    }
    delete_entry(conn, id)
}

fn group_event_entry(conn: &Connection, id: &str) -> Result<(EffectiveEntry, Slots)> {
    ensure_group_entry(conn, id)?;
    event_entry(conn, id)
}

fn upsert_value_override(
    tx: &Connection,
    group_entry_id: &str,
    slot_id: &str,
    json: &str,
) -> Result<()> {
    tx.execute(
        "INSERT INTO main.entry_value_overrides (group_entry_id, slot_id, value_json) VALUES (?1, ?2, ?3)
         ON CONFLICT(group_entry_id, slot_id) DO UPDATE SET value_json = excluded.value_json",
        params![group_entry_id, slot_id, json],
    )?;
    Ok(())
}

fn revert_value_override(tx: &Connection, group_entry_id: &str, slot_id: &str) -> Result<()> {
    tx.execute(
        "DELETE FROM main.entry_value_overrides WHERE group_entry_id = ?1 AND slot_id = ?2",
        params![group_entry_id, slot_id],
    )?;
    Ok(())
}

/// Sets one non-date override. Dates are written together by the caller.
fn set_field(tx: &Connection, id: &str, slots: &Slots, field: &str, json: &str) -> Result<()> {
    match field {
        "title" => {
            let name = normalize_nfc(parse::<String>(field, json)?.trim());
            if name.is_empty() || name.chars().count() > MAX_NAME_CHARS {
                return Err(invalid("title: 名稱長度不合法 Name length is out of range"));
            }
            tx.execute(
                "INSERT INTO main.entry_name_overrides (group_entry_id, name) VALUES (?1, ?2)
                 ON CONFLICT(group_entry_id) DO UPDATE SET name = excluded.name",
                params![id, name],
            )?;
        }
        "laneId" => {
            let lane: Option<String> = parse(field, json)?;
            ensure_lane_exists(tx, lane.as_deref())?;
            let calendar = get_effective_event(tx, id)?.event.ruleset_id;
            ensure_event_calendar(tx, calendar.as_deref(), lane.as_deref())?;
            set_placement_override(tx, id, lane.as_deref())?;
        }
        "locationEntryId" => {
            let place: Option<String> = parse(field, json)?;
            upsert_value_override(tx, id, required(&slots.place)?, &to_json(&place)?)?;
        }
        "description" => {
            let text: Option<String> = parse(field, json)?;
            upsert_value_override(tx, id, required(&slots.description)?, &to_json(&text)?)?;
        }
        "participants" => {
            let ids: Vec<String> = parse(field, json)?;
            let mut seen = HashSet::new();
            let ids: Vec<&String> = ids.iter().filter(|id| seen.insert(id.as_str())).collect();
            upsert_value_override(tx, id, required(&slots.participants)?, &to_json(&ids)?)?;
        }
        _ => {}
    }
    Ok(())
}

fn clear_field(tx: &Connection, id: &str, slots: &Slots, field: &str) -> Result<()> {
    match field {
        "title" => {
            tx.execute(
                "DELETE FROM main.entry_name_overrides WHERE group_entry_id = ?1",
                [id],
            )?;
        }
        "laneId" => clear_placement_override(tx, id)?,
        "locationEntryId" => revert_value_override(tx, id, required(&slots.place)?)?,
        "description" => revert_value_override(tx, id, required(&slots.description)?)?,
        "participants" => revert_value_override(tx, id, required(&slots.participants)?)?,
        _ => {}
    }
    Ok(())
}

/// Sets and clears overrides of one group event in one transaction. The final event is validated
/// inside it, so a refused change writes nothing. Start, end and precision are all set or all cleared.
pub fn apply_event_overrides(
    conn: &Connection,
    id: &str,
    set: &BTreeMap<String, String>,
    clear: &[String],
) -> Result<()> {
    for field in set.keys().chain(clear) {
        if !OVERRIDABLE.contains(&field.as_str()) {
            return Err(invalid(format!("unknown event field {field}")));
        }
    }
    if clear.iter().any(|field| set.contains_key(field)) {
        return Err(invalid("a field cannot be set and cleared in one change"));
    }
    let dates_in = |fields: Vec<&String>| {
        fields
            .into_iter()
            .filter(|f| DATE_FIELDS.contains(&f.as_str()))
            .count()
    };
    let set_dates = dates_in(set.keys().collect());
    let clear_dates = dates_in(clear.iter().collect());
    let partial = |n: usize| n != 0 && n != DATE_FIELDS.len();
    if partial(set_dates) || partial(clear_dates) {
        return Err(invalid("start, end and precision are overridden together"));
    }
    if set_dates == DATE_FIELDS.len() {
        return Err(invalid(INHERITED_TIME));
    }

    let tx = begin_write(conn)?;
    let (_, slots) = group_event_entry(&tx, id)?;
    for field in clear {
        clear_field(&tx, id, &slots, field)?;
    }
    if clear_dates == DATE_FIELDS.len() {
        revert_value_override(&tx, id, required(&slots.when)?)?;
    }
    if set_dates == DATE_FIELDS.len() {
        let date = |field: &str| -> Result<Value> {
            let json = set.get(field).map_or("null", String::as_str);
            parse(field, json)
        };
        let range = DateRange {
            start: serde_json::from_value(date("start")?)
                .map_err(|e| invalid(format!("start: {e}")))?,
            end: serde_json::from_value(date("end")?).map_err(|e| invalid(format!("end: {e}")))?,
            precision: serde_json::from_value(date("precision")?)
                .map_err(|e| invalid(format!("precision: {e}")))?,
            ruleset_id: None,
        };
        upsert_value_override(&tx, id, required(&slots.when)?, &to_json(&range)?)?;
    }
    for (field, json) in set {
        set_field(&tx, id, &slots, field, json)?;
    }
    let (entry, slots) = event_entry(&tx, id)?;
    let event = read_event(&tx, entry, &slots)?.event;
    validate(&tx, &to_input(&event))?;
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::create_entry;
    use crate::db::events::{create_lane, delete_lane};
    use crate::db::calendar::{create_ruleset, Month, RulesetInput};
    use crate::db::open::{create_group, create_project, meta_get, open_group, open_project, GroupStatus};
    use crate::db::types::{list_types, seed_builtin_types};
    use rusqlite::trace::{TraceEvent, TraceEventCodes};
    use std::path::{Path, PathBuf};
    use tempfile::TempDir;

    /// The stored form of `date`: empty month, day and hour are filled with the first units.
    fn filled(year: i64, month: Option<i64>, day: Option<i64>) -> EventDate {
        EventDate {
            year,
            month: month.or(Some(1)),
            day: day.or(Some(1)),
            hour: Some(0),
        }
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
            ruleset_id: Some("gregorian".into()),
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

    fn scheduled(title: &str, start: EventDate) -> EventInput {
        EventInput {
            ruleset_id: Some("gregorian".into()),
            start: Some(start),
            precision: Some(Precision::Day),
            ..input(title)
        }
    }

    fn character_type(conn: &Connection) -> String {
        list_types(conn)
            .unwrap()
            .into_iter()
            .find(|t| t.name == "角色")
            .unwrap()
            .id
    }

    fn fresh_group(dir: &Path) -> (Connection, String, PathBuf) {
        let path = dir.join("g.db");
        let g = create_group(&path, "G").unwrap();
        seed_builtin_types(&g).unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        drop(g);
        (open_group(&path).unwrap(), gid, path)
    }

    /// Group with two lanes, a character `Ann`, and one event `Battle` on `G1`.
    struct Fixture {
        _dir: TempDir,
        group: Connection,
        gid: String,
        gpath: PathBuf,
        ppath: PathBuf,
        event: String,
        ann: String,
        lane1: String,
        lane2: String,
    }

    fn fixture() -> Fixture {
        let dir = tempfile::tempdir().unwrap();
        let (group, gid, gpath) = fresh_group(dir.path());
        let lane1 = create_lane(&group, "G1", "circle", None, "gregorian").unwrap().id;
        let lane2 = create_lane(&group, "G2", "circle", None, "gregorian").unwrap().id;
        let ann = create_entry(&group, &character_type(&group), Some("Ann"))
            .unwrap()
            .id;
        let event = create_event(
            &group,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some(lane1.clone()),
                end: Some(date(1850, Some(6), Some(5))),
                precision: Some(Precision::Day),
                participants: vec![ann.clone()],
                ..scheduled("Battle", date(1850, Some(6), Some(2)))
            },
        )
        .unwrap()
        .id;
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        Fixture {
            _dir: dir,
            group,
            gid,
            gpath,
            ppath,
            event,
            ann,
            lane1,
            lane2,
        }
    }

    fn attached(f: &Fixture) -> Connection {
        open_project(&f.ppath).unwrap().0
    }

    fn set_of(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    fn assert_invalid<T: std::fmt::Debug>(result: Result<T>) {
        assert!(matches!(result, Err(DbError::Invalid(_))), "{result:?}");
    }

    /// A group calendar of one 10-day month, so its lanes and events differ from Gregorian.
    fn dune_calendar(conn: &Connection) -> String {
        create_ruleset(
            conn,
            &RulesetInput {
                name: "Dune".into(),
                hours_per_day: 24,
                minutes_per_hour: 60,
                offset_hours: 0,
                months: vec![Month { name: "a".into(), days: 10 }],
            },
        )
        .unwrap()
        .id
    }

    #[test]
    fn event_calendar_is_required_and_must_match_its_lane() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let dune = dune_calendar(&conn);
        let greg_lane = create_lane(&conn, "G", "circle", None, "gregorian").unwrap().id;
        let dune_lane = create_lane(&conn, "D", "circle", None, &dune).unwrap().id;
        let when = date(1200, Some(1), Some(2));
        assert_invalid(create_event(&conn, &EventInput { ruleset_id: None, ..scheduled("N", when.clone()) }));
        assert!(matches!(
            create_event(&conn, &EventInput { ruleset_id: Some("missing".into()), ..scheduled("N", when.clone()) }),
            Err(DbError::NotFound(_))
        ));
        assert_invalid(create_event(&conn, &EventInput { lane_id: Some(dune_lane.clone()), ..scheduled("X", when.clone()) }));
        let on_lane = create_event(
            &conn,
            &EventInput { ruleset_id: Some(dune.clone()), lane_id: Some(dune_lane.clone()), ..scheduled("Y", when.clone()) },
        )
        .unwrap();
        assert_eq!(on_lane.ruleset_id.as_deref(), Some(dune.as_str()));
        assert_invalid(update_event(
            &conn,
            &on_lane.id,
            &EventInput { ruleset_id: Some("gregorian".into()), lane_id: Some(dune_lane.clone()), ..scheduled("Y", when.clone()) },
        ));
        let on_greg = create_event(
            &conn,
            &EventInput { lane_id: Some(greg_lane), ..scheduled("Z", when.clone()) },
        )
        .unwrap();
        assert_eq!(on_greg.ruleset_id.as_deref(), Some("gregorian"));
        let unassigned = create_event(&conn, &EventInput { ruleset_id: Some(dune), ..scheduled("U", when) }).unwrap();
        assert_eq!(unassigned.lane_id, None);
    }

    #[test]
    fn a_lane_override_must_match_the_group_event_calendar() {
        let f = fixture();
        let dune = dune_calendar(&f.group);
        let dune_lane = create_lane(&f.group, "D", "circle", None, &dune).unwrap().id;
        let project = attached(&f);
        assert_invalid(apply_event_overrides(
            &project,
            &f.event,
            &set_of(&[("laneId", &serde_json::to_string(&dune_lane).unwrap())]),
            &[],
        ));
        assert_eq!(get_effective_event(&project, &f.event).unwrap().event.lane_id, Some(f.lane1.clone()));
    }

    #[test]
    fn update_keeps_participants_place_and_description() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let lane = create_lane(&conn, "Main", "circle", None, "gregorian").unwrap();
        let ann = create_entry(&conn, &character_type(&conn), Some("Ann"))
            .unwrap()
            .id;
        let place = create_entry(&conn, &character_type(&conn), Some("Hall"))
            .unwrap()
            .id;
        let id = create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some(lane.id.clone()),
                location_entry_id: Some(place.clone()),
                description: Some("desc".into()),
                participants: vec![ann.clone()],
                ..scheduled("Battle", date(1850, Some(6), Some(2)))
            },
        )
        .unwrap()
        .id;
        update_event(
            &conn,
            &id,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                title: "Renamed".into(),
                ..scheduled("Battle", date(1851, Some(1), Some(1)))
            },
        )
        .unwrap();
        let kept = get_event(&conn, &id).unwrap();
        assert_eq!(kept.title, "Renamed");
        assert_eq!(kept.participants, [ann]);
        assert_eq!(kept.location_entry_id, Some(place));
        assert_eq!(kept.description.as_deref(), Some("desc"));
    }

    #[test]
    fn own_event_round_trip_keeps_every_field() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let lane = create_lane(&conn, "Main", "circle", None, "gregorian").unwrap();
        let ann = create_entry(&conn, &character_type(&conn), Some("Ann"))
            .unwrap()
            .id;
        let place = create_entry(&conn, &character_type(&conn), Some("Hall"))
            .unwrap()
            .id;
        let created = create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some(lane.id.clone()),
                location_entry_id: Some(place.clone()),
                description: Some("desc".into()),
                participants: vec![ann.clone(), ann.clone()],
                ..scheduled("Battle", date(1850, Some(6), Some(2)))
            },
        )
        .unwrap();
        let got = get_effective_event(&conn, &created.id).unwrap();
        assert_eq!(got.source, EventSource::Own);
        assert!(got.overridden_fields.is_empty());
        assert_eq!(got.event.title, "Battle");
        assert_eq!(got.event.lane_id, Some(lane.id));
        assert_eq!(got.event.start, Some(filled(1850, Some(6), Some(2))));
        assert_eq!(got.event.precision, Some(Precision::Day));
        assert_eq!(got.event.location_entry_id, Some(place));
        assert_eq!(got.event.description.as_deref(), Some("desc"));
        assert_eq!(got.event.participants, vec![ann]);
        assert_eq!(got.event.scene_id, None);
        assert_eq!(got.event.image, None);
    }

    #[test]
    fn scheduled_events_sort_by_start_then_unscheduled_last() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let late = create_event(
            &conn,
            &scheduled("Late", date(1900, None, None))
                .clone()
                .with_precision(Precision::Year),
        )
        .unwrap();
        let none = create_event(&conn, &input("Undated")).unwrap();
        let early = create_event(
            &conn,
            &scheduled("Early", date(1800, None, None)).with_precision(Precision::Year),
        )
        .unwrap();
        let titles = |events: Vec<EffectiveEvent>| -> Vec<String> {
            events.into_iter().map(|e| e.event.title).collect()
        };
        assert_eq!(
            titles(list_events(&conn, None).unwrap()),
            ["Early", "Late", "Undated"]
        );
        assert_eq!(titles(list_unscheduled(&conn).unwrap()), ["Undated"]);
        assert_eq!(get_event(&conn, &early.id).unwrap().title, "Early");
        assert_eq!(get_event(&conn, &late.id).unwrap().title, "Late");
        assert_eq!(get_event(&conn, &none.id).unwrap().start, None);
    }

    trait WithPrecision {
        fn with_precision(self, precision: Precision) -> Self;
    }

    impl WithPrecision for EventInput {
        fn with_precision(self, precision: Precision) -> Self {
            EventInput {
                ruleset_id: Some("gregorian".into()),
                precision: Some(precision),
                ..self
            }
        }
    }

    #[test]
    fn list_filters_by_lane_and_get_rejects_non_events() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let lane = create_lane(&conn, "Main", "circle", None, "gregorian").unwrap();
        create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some(lane.id.clone()),
                ..input("A")
            },
        )
        .unwrap();
        create_event(&conn, &input("B")).unwrap();
        let on_lane = list_events(&conn, Some(&lane.id)).unwrap();
        assert_eq!(on_lane.len(), 1);
        assert_eq!(on_lane[0].event.title, "A");
        let character = create_entry(&conn, &character_type(&conn), Some("Ann")).unwrap();
        assert!(matches!(
            get_event(&conn, &character.id),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn update_renames_and_reschedules() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let created = create_event(&conn, &input("Old")).unwrap();
        let updated = update_event(
            &conn,
            &created.id,
            &scheduled("New", date(1200, None, None)).with_precision(Precision::Year),
        )
        .unwrap();
        assert_eq!(updated.event.title, "New");
        assert_eq!(updated.event.start, Some(filled(1200, None, None)));
        assert_eq!(
            crate::db::entries::get_entry(&conn, &created.id)
                .unwrap()
                .handle,
            "Old"
        );
    }

    #[test]
    fn delete_removes_the_entry_and_its_lane_placement() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let lane = create_lane(&conn, "Main", "circle", None, "gregorian").unwrap();
        let created = create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some(lane.id.clone()),
                ..input("A")
            },
        )
        .unwrap();
        delete_event(&conn, &created.id).unwrap();
        assert!(matches!(
            get_event(&conn, &created.id),
            Err(DbError::NotFound(_))
        ));
        let left: i64 = conn
            .query_row("SELECT count(*) FROM event_placements", [], |r| r.get(0))
            .unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn invalid_create_and_update_change_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let created = create_event(&conn, &input("Kept")).unwrap();
        assert_invalid(create_event(
            &conn,
            &scheduled("", date(1200, Some(2), Some(30))),
        ));
        assert_invalid(create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some("missing".into()),
                ..input("X")
            },
        ));
        assert_invalid(update_event(
            &conn,
            &created.id,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                end: Some(date(1199, None, None)),
                ..scheduled("Changed", date(1200, None, None)).with_precision(Precision::Year)
            },
        ));
        let after = get_event(&conn, &created.id).unwrap();
        assert_eq!(after.title, "Kept");
        assert_eq!(list_events(&conn, None).unwrap().len(), 1);
    }

    #[test]
    fn project_reads_group_event_read_only() {
        let f = fixture();
        let conn = attached(&f);
        let got = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(got.source, EventSource::Group);
        assert_eq!(got.event.lane_id.as_deref(), Some(f.lane1.as_str()));
        assert_eq!(got.event.participants, vec![f.ann.clone()]);
        assert!(matches!(
            delete_event(&conn, &f.event),
            Err(DbError::Invalid(msg)) if msg.contains("群組事件不能在專案中刪除")
        ));
        assert_invalid(update_event(&conn, &f.event, &input("Edited")));
        assert_eq!(get_event(&conn, &f.event).unwrap().title, "Battle");
    }

    #[test]
    fn overrides_apply_per_field_and_revert() {
        let f = fixture();
        let conn = attached(&f);
        apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[
                ("title", "\"Duel\""),
                ("laneId", &format!("\"{}\"", f.lane2)),
                ("description", "\"d\""),
                ("locationEntryId", "null"),
                ("participants", "[]"),
            ]),
            &[],
        )
        .unwrap();
        let got = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(got.source, EventSource::Overridden);
        assert_eq!(
            got.overridden_fields,
            [
                "description",
                "laneId",
                "locationEntryId",
                "participants",
                "title"
            ]
        );
        assert_eq!(got.event.title, "Duel");
        assert_eq!(got.event.lane_id.as_deref(), Some(f.lane2.as_str()));
        assert_eq!(got.event.participants, Vec::<String>::new());
        assert_eq!(got.event.description.as_deref(), Some("d"));

        apply_event_overrides(
            &conn,
            &f.event,
            &BTreeMap::new(),
            &[
                "title",
                "laneId",
                "locationEntryId",
                "description",
                "participants",
            ]
            .map(String::from),
        )
        .unwrap();
        let back = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(back.source, EventSource::Group);
        assert_eq!(back.event.title, "Battle");
        assert_eq!(back.event.lane_id.as_deref(), Some(f.lane1.as_str()));
        assert_eq!(back.event.end, Some(filled(1850, Some(6), Some(5))));
    }

    #[test]
    fn refused_apply_writes_nothing() {
        let f = fixture();
        let conn = attached(&f);
        assert_invalid(apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[
                ("title", "\"Duel\""),
                ("start", r#"{"year":1851,"month":2,"day":30,"hour":null}"#),
                ("end", "null"),
                ("precision", "\"day\""),
            ]),
            &[],
        ));
        assert_eq!(
            get_effective_event(&conn, &f.event).unwrap().source,
            EventSource::Group
        );
        assert_eq!(get_event(&conn, &f.event).unwrap().title, "Battle");
    }

    #[test]
    fn dates_are_overridden_together_or_not_at_all() {
        let f = fixture();
        let conn = attached(&f);
        assert_invalid(apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[("start", "null")]),
            &[],
        ));
        assert_invalid(apply_event_overrides(
            &conn,
            &f.event,
            &BTreeMap::new(),
            &["end".into()],
        ));
        assert_invalid(apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[("sceneId", "null")]),
            &[],
        ));
        assert_invalid(apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[("title", "\"x\"")]),
            &["title".into()],
        ));
    }

    #[test]
    fn group_lane_deleted_in_group_reads_as_no_lane() {
        let f = fixture();
        let conn = attached(&f);
        apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[("laneId", &format!("\"{}\"", f.lane2))]),
            &[],
        )
        .unwrap();
        delete_lane(&f.group, &f.lane2).unwrap();
        assert_eq!(get_event(&conn, &f.event).unwrap().lane_id, None);
    }

    #[test]
    fn deleting_a_project_lane_moves_its_events_to_no_lane() {
        let f = fixture();
        let conn = attached(&f);
        let own_lane = create_lane(&conn, "Own", "circle", None, "gregorian").unwrap();
        let own = create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some(own_lane.id.clone()),
                ..input("Mine")
            },
        )
        .unwrap();
        apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[("laneId", &format!("\"{}\"", own_lane.id))]),
            &[],
        )
        .unwrap();
        delete_lane(&conn, &own_lane.id).unwrap();
        assert_eq!(get_event(&conn, &own.id).unwrap().lane_id, None);
        assert_eq!(get_event(&conn, &f.event).unwrap().lane_id, None);
        let override_row: Option<String> = conn
            .query_row(
                "SELECT lane_id FROM event_placement_overrides WHERE group_entry_id = ?1",
                [&f.event],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(override_row, None);
        assert!(f.gpath.exists());
    }

    #[test]
    fn stale_participant_is_dropped_on_read() {
        let f = fixture();
        delete_entry(&f.group, &f.ann).unwrap();
        let conn = attached(&f);
        assert!(get_event(&conn, &f.event).unwrap().participants.is_empty());
    }

    fn hour_date(year: i64, month: i64, day: i64, hour: i64) -> EventDate {
        EventDate {
            year,
            month: Some(month),
            day: Some(day),
            hour: Some(hour),
        }
    }

    fn clear(conn: &Connection, id: &str, fields: &[&str]) {
        let fields: Vec<String> = fields.iter().map(|f| f.to_string()).collect();
        apply_event_overrides(conn, id, &BTreeMap::new(), &fields).unwrap();
    }

    fn override_one(conn: &Connection, id: &str, field: &str, json: &str) -> EffectiveEvent {
        apply_event_overrides(conn, id, &set_of(&[(field, json)]), &[]).unwrap();
        get_effective_event(conn, id).unwrap()
    }

    #[test]
    fn update_rejects_days_the_month_does_not_have_and_keeps_the_event() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let created =
            create_event(&conn, &scheduled("Kept", date(1200, Some(2), Some(2)))).unwrap();
        assert_invalid(update_event(
            &conn,
            &created.id,
            &scheduled("Changed", date(1200, Some(2), Some(30))),
        ));
        let after = get_event(&conn, &created.id).unwrap();
        assert_eq!(after.title, "Kept");
        assert_eq!(after.start, Some(filled(1200, Some(2), Some(2))));
    }

    /// A 13-month calendar of 28-day months with 20-hour days.
    fn moon_calendar(conn: &Connection) -> String {
        create_ruleset(
            conn,
            &RulesetInput {
                name: "Moon".into(),
                hours_per_day: 20,
                minutes_per_hour: 60,
                offset_hours: 0,
                months: (1..=13).map(|i| Month { name: format!("M{i}"), days: 28 }).collect(),
            },
        )
        .unwrap()
        .id
    }

    fn on_calendar(title: &str, ruleset: &str, start: EventDate) -> EventInput {
        EventInput {
            ruleset_id: Some(ruleset.into()),
            start: Some(start),
            precision: Some(Precision::Hour),
            ..input(title)
        }
    }

    #[test]
    fn custom_calendar_dates_are_stored_and_checked_by_its_months_and_hours() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let moon = moon_calendar(&conn);
        let last = create_event(&conn, &on_calendar("Last", &moon, hour_date(1, 13, 28, 19))).unwrap();
        let stored = get_event(&conn, &last.id).unwrap();
        assert_eq!((stored.start, stored.ruleset_id), (Some(hour_date(1, 13, 28, 19)), Some(moon.clone())));
        assert_invalid(create_event(&conn, &on_calendar("Month", &moon, hour_date(1, 14, 1, 0))));
        assert_invalid(create_event(&conn, &on_calendar("Day", &moon, hour_date(1, 2, 29, 0))));
        assert_invalid(create_event(&conn, &on_calendar("Hour", &moon, hour_date(1, 1, 1, 20))));
        assert_invalid(update_event(&conn, &last.id, &on_calendar("Hour", &moon, hour_date(1, 1, 1, 20))));
        assert_eq!(get_event(&conn, &last.id).unwrap().start, Some(hour_date(1, 13, 28, 19)));
    }

    #[test]
    fn gregorian_leap_days_and_month_lengths_are_unchanged() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        create_event(&conn, &on_calendar("Leap", "gregorian", hour_date(1200, 2, 29, 23))).unwrap();
        create_event(&conn, &on_calendar("Long", "gregorian", hour_date(1200, 1, 31, 0))).unwrap();
        assert_invalid(create_event(&conn, &on_calendar("Common", "gregorian", hour_date(1201, 2, 29, 0))));
        assert_invalid(create_event(&conn, &on_calendar("April", "gregorian", hour_date(1200, 4, 31, 0))));
        assert_invalid(create_event(&conn, &on_calendar("Hour", "gregorian", hour_date(1200, 1, 1, 24))));
    }

    #[test]
    fn delete_ruleset_is_refused_while_an_event_date_uses_it() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let moon = moon_calendar(&conn);
        let event = create_event(&conn, &on_calendar("Last", &moon, hour_date(1, 13, 28, 19))).unwrap();
        assert_invalid(crate::db::calendar::delete_ruleset(&conn, &moon));
        delete_event(&conn, &event.id).unwrap();
        crate::db::calendar::delete_ruleset(&conn, &moon).unwrap();
    }

    #[test]
    fn create_rejects_bad_dates_precision_and_end() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let year_only = date(1200, None, None);
        let gap = create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                start: Some(date(1200, None, Some(3))),
                precision: Some(Precision::Year),
                ..input("Gap")
            },
        )
        .unwrap();
        assert_eq!(gap.start, Some(filled(1200, None, Some(3))));
        let no_precision = create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                start: Some(year_only.clone()),
                ..input("NoPrecision")
            },
        )
        .unwrap();
        assert_eq!(no_precision.precision, None);
        assert_invalid(create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                end: Some(year_only.clone()),
                ..input("EndOnly")
            },
        ));
        assert_invalid(create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                precision: Some(Precision::Year),
                ..input("Unscheduled")
            },
        ));
        assert_invalid(create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                start: Some(date(1200, Some(5), None)),
                end: Some(date(1200, Some(4), None)),
                precision: Some(Precision::Month),
                ..input("Backwards")
            },
        ));
        assert_invalid(create_event(
            &conn,
            &scheduled("Hour", hour_date(1200, 1, 1, 24)).with_precision(Precision::Hour),
        ));
        assert_eq!(list_events(&conn, None).unwrap().len(), 2);
        let same_day = create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                end: Some(date(1200, Some(1), Some(1))),
                ..scheduled("Same", date(1200, Some(1), Some(1)))
            },
        );
        assert!(same_day.is_ok());
    }

    #[test]
    fn update_rejects_a_missing_lane_and_keeps_the_lane() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let lane = create_lane(&conn, "Main", "circle", None, "gregorian").unwrap();
        let created = create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some(lane.id.clone()),
                ..input("Kept")
            },
        )
        .unwrap();
        assert_invalid(update_event(
            &conn,
            &created.id,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some("missing".into()),
                ..input("Changed")
            },
        ));
        let after = get_event(&conn, &created.id).unwrap();
        assert_eq!(after.title, "Kept");
        assert_eq!(after.lane_id, Some(lane.id));
    }

    #[test]
    fn negative_years_and_undated_events_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let ancient = create_event(
            &conn,
            &scheduled("Flood", date(-500, None, None)).with_precision(Precision::Year),
        )
        .unwrap();
        assert_eq!(
            get_event(&conn, &ancient.id).unwrap().start,
            Some(filled(-500, None, None))
        );
        let undated = create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                description: Some("note".into()),
                ..input("Rumour")
            },
        )
        .unwrap();
        let got = get_event(&conn, &undated.id).unwrap();
        assert_eq!((got.start, got.end, got.precision), (None, None, None));
        assert_eq!(got.description.as_deref(), Some("note"));
    }

    #[test]
    fn participants_keep_first_occurrence_order_and_survive_update() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let a = create_entry(&conn, &character_type(&conn), Some("A"))
            .unwrap()
            .id;
        let b = create_entry(&conn, &character_type(&conn), Some("B"))
            .unwrap()
            .id;
        let created = create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                participants: vec![b.clone(), a.clone(), b.clone()],
                ..input("E")
            },
        )
        .unwrap();
        assert_eq!(created.participants, vec![b.clone(), a.clone()]);
        let updated = update_event(&conn, &created.id, &input("E")).unwrap();
        assert_eq!(updated.event.participants, vec![b, a]);
    }

    #[test]
    fn deleting_an_own_event_clears_its_lane_place_and_mentions() {
        let f = fixture();
        let conn = attached(&f);
        let place = create_entry(&f.group, &character_type(&f.group), Some("Hall"))
            .unwrap()
            .id;
        let feast = create_event(
            &conn,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some(f.lane2.clone()),
                location_entry_id: Some(place.clone()),
                participants: vec![f.ann.clone()],
                ..input("Feast")
            },
        )
        .unwrap();
        conn.execute(
            "INSERT INTO manuscript_nodes (id, kind, title) VALUES ('scene1', 'scene', 'S')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO mentions (id, scene_id, entry_id, position) VALUES ('m1', 'scene1', ?1, 0)",
            [&feast.id],
        )
        .unwrap();
        delete_event(&conn, &feast.id).unwrap();
        let count = |sql: &str| -> i64 { conn.query_row(sql, [&feast.id], |r| r.get(0)).unwrap() };
        assert_eq!(
            count("SELECT count(*) FROM event_placements WHERE entry_id = ?1"),
            0
        );
        assert_eq!(
            count("SELECT count(*) FROM entry_values WHERE entry_id = ?1"),
            0
        );
        assert_eq!(
            count("SELECT count(*) FROM mentions WHERE entry_id = ?1"),
            0
        );
        assert_eq!(count("SELECT count(*) FROM entries WHERE id = ?1"), 0);
        assert!(crate::db::entries::get_entry(&f.group, &place).is_ok());
    }

    #[test]
    fn group_event_reads_as_group_data_and_new_group_events_show_up() {
        let f = fixture();
        let conn = attached(&f);
        let group_view = get_event(&f.group, &f.event).unwrap();
        let projected = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(projected.source, EventSource::Group);
        assert!(projected.overridden_fields.is_empty());
        assert_eq!(projected.event, group_view);
        let late = create_event(&f.group, &input("Late")).unwrap();
        let listed = list_events(&conn, None).unwrap();
        assert_eq!(listed.len(), 2);
        let late_view = listed.iter().find(|e| e.event.id == late.id).unwrap();
        assert_eq!(late_view.source, EventSource::Group);
        assert!(late_view.overridden_fields.is_empty());
    }

    #[test]
    fn each_field_override_changes_only_its_own_field() {
        let f = fixture();
        let conn = attached(&f);
        let base = get_event(&f.group, &f.event).unwrap();
        let hall = create_entry(&f.group, &character_type(&f.group), Some("Hall"))
            .unwrap()
            .id;
        let hall_json = format!("\"{hall}\"");
        let lane2_json = format!("\"{}\"", f.lane2);

        let title = override_one(&conn, &f.event, "title", "\"Duel\"");
        assert_eq!(title.overridden_fields, ["title"]);
        assert_eq!(title.event.title, "Duel");
        assert_eq!(title.event.lane_id, base.lane_id);
        assert_eq!(title.event.participants, base.participants);
        clear(&conn, &f.event, &["title"]);

        let desc = override_one(&conn, &f.event, "description", "\"d\"");
        assert_eq!(desc.overridden_fields, ["description"]);
        assert_eq!(desc.event.description.as_deref(), Some("d"));
        assert_eq!(desc.event.title, base.title);
        clear(&conn, &f.event, &["description"]);

        let people = override_one(&conn, &f.event, "participants", "[]");
        assert_eq!(people.overridden_fields, ["participants"]);
        assert!(people.event.participants.is_empty());
        assert_eq!(people.event.description, base.description);
        clear(&conn, &f.event, &["participants"]);

        let place = override_one(&conn, &f.event, "locationEntryId", &hall_json);
        assert_eq!(place.overridden_fields, ["locationEntryId"]);
        assert_eq!(place.event.location_entry_id, Some(hall));
        assert_eq!(place.event.start, base.start);
        clear(&conn, &f.event, &["locationEntryId"]);

        let no_lane = override_one(&conn, &f.event, "laneId", "null");
        assert_eq!(no_lane.overridden_fields, ["laneId"]);
        assert_eq!(no_lane.event.lane_id, None);
        assert_eq!(no_lane.event.title, base.title);
        let to_lane2 = override_one(&conn, &f.event, "laneId", &lane2_json);
        assert_eq!(to_lane2.event.lane_id.as_deref(), Some(f.lane2.as_str()));
        clear(&conn, &f.event, &["laneId"]);
        assert_eq!(
            get_effective_event(&conn, &f.event).unwrap().source,
            EventSource::Group
        );
        assert_eq!(get_event(&conn, &f.event).unwrap().lane_id, base.lane_id);
    }

    #[test]
    fn date_override_is_validated_as_a_whole() {
        let f = fixture();
        let conn = attached(&f);
        assert_invalid(apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[
                ("start", r#"{"year":1851,"month":6,"day":5,"hour":null}"#),
                ("end", r#"{"year":1851,"month":6,"day":4,"hour":null}"#),
                ("precision", "\"day\""),
            ]),
            &[],
        ));
        assert_invalid(apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[
                (
                    "start",
                    r#"{"year":1851,"month":null,"day":null,"hour":null}"#,
                ),
                ("end", "null"),
                ("precision", "\"day\""),
            ]),
            &[],
        ));
        assert_invalid(apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[
                ("start", r#"{"year":1851,"month":1,"day":1,"hour":null}"#),
                ("end", "null"),
                ("precision", "null"),
            ]),
            &[],
        ));
        let got = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(got.source, EventSource::Group);
        assert_eq!(got.event.start, Some(filled(1850, Some(6), Some(2))));
        assert_eq!(got.event.end, Some(filled(1850, Some(6), Some(5))));
    }

    #[test]
    fn apply_mixes_sets_and_clears_and_refusal_keeps_earlier_overrides() {
        let f = fixture();
        let conn = attached(&f);
        apply_event_overrides(&conn, &f.event, &set_of(&[("title", "\"Duel\"")]), &[]).unwrap();
        apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[("description", "\"e\"")]),
            &["title".to_string()],
        )
        .unwrap();
        let mixed = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(mixed.event.title, "Battle");
        assert_eq!(mixed.event.description.as_deref(), Some("e"));
        assert_eq!(mixed.overridden_fields, ["description"]);

        assert_invalid(apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[("description", "\"f\""), ("laneId", "\"nope\"")]),
            &[],
        ));
        let kept = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(kept.event.description.as_deref(), Some("e"));
        assert_eq!(kept.overridden_fields, ["description"]);

        let too_long = format!("\"{}\"", "字".repeat(MAX_NAME_CHARS + 1));
        for title in ["\"   \"", too_long.as_str()] {
            assert_invalid(apply_event_overrides(
                &conn,
                &f.event,
                &set_of(&[("title", title)]),
                &[],
            ));
        }
        assert_eq!(get_event(&conn, &f.event).unwrap().title, "Battle");
    }

    #[test]
    fn apply_is_refused_for_own_missing_and_deleted_group_events() {
        let f = fixture();
        let conn = attached(&f);
        let own = create_event(&conn, &input("Mine")).unwrap();
        let title = set_of(&[("title", "\"x\"")]);
        assert!(matches!(
            apply_event_overrides(&conn, &own.id, &title, &[]),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            apply_event_overrides(&conn, "missing", &title, &[]),
            Err(DbError::NotFound(_))
        ));
        delete_entry(&f.group, &f.event).unwrap();
        assert!(matches!(
            apply_event_overrides(&conn, &f.event, &title, &[]),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn project_writes_leave_the_group_file_unchanged() {
        let f = fixture();
        let conn = attached(&f);
        let before = get_event(&f.group, &f.event).unwrap();
        apply_event_overrides(
            &conn,
            &f.event,
            &set_of(&[("title", "\"Duel\""), ("laneId", "null")]),
            &[],
        )
        .unwrap();
        create_event(&conn, &input("Mine")).unwrap();
        assert_eq!(get_event(&f.group, &f.event).unwrap(), before);
        assert_eq!(list_events(&f.group, None).unwrap().len(), 1);
    }

    #[test]
    fn standalone_project_keeps_own_events_without_a_group() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        seed_builtin_types(&conn).unwrap();
        let own = create_event(&conn, &input("Own")).unwrap();
        let listed = list_events(&conn, None).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].event, own);
        assert_eq!(listed[0].source, EventSource::Own);
        assert!(matches!(
            get_effective_event(&conn, "missing"),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            apply_event_overrides(&conn, "missing", &set_of(&[("title", "\"x\"")]), &[]),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn events_made_while_the_group_is_unavailable_return_with_it() {
        let dir = tempfile::tempdir().unwrap();
        let (group, gid, gpath) = fresh_group(dir.path());
        drop(group);
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let away = dir.path().join("away.db");
        std::fs::rename(&gpath, &away).unwrap();
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Unavailable);
        let own = create_event(&conn, &input("Own")).unwrap();
        drop(conn);
        std::fs::rename(&away, &gpath).unwrap();

        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        assert_eq!(get_effective_event(&conn, &own.id).unwrap().event.title, "Own");
        let listed = list_events(&conn, None).unwrap();
        assert!(listed.iter().any(|e| e.event.id == own.id && e.source == EventSource::Own));
        let renamed = update_event(&conn, &own.id, &input("Renamed")).unwrap();
        assert_eq!(renamed.event.title, "Renamed");
    }

    #[test]
    fn events_are_created_and_listed_while_the_group_is_unavailable() {
        let dir = tempfile::tempdir().unwrap();
        let ppath = dir.path().join("p.db");
        let gone = dir.path().join("gone.db");
        drop(create_project(&ppath, "P", Some(("gid", gone.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Unavailable);
        let own = create_event(&conn, &input("Own")).unwrap();
        let listed = list_events(&conn, None).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].event, own);
        assert_eq!(listed[0].source, EventSource::Own);
    }

    #[test]
    fn ties_sort_by_created_at_then_id() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _) = fresh_group(dir.path());
        let year = date(1200, None, None);
        let first = create_event(
            &conn,
            &scheduled("First", year.clone()).with_precision(Precision::Year),
        )
        .unwrap();
        let second = create_event(
            &conn,
            &scheduled("Second", year).with_precision(Precision::Year),
        )
        .unwrap();
        let u1 = create_event(&conn, &input("U1")).unwrap();
        let u2 = create_event(&conn, &input("U2")).unwrap();

        let mut dated = vec![first.clone(), second.clone()];
        dated.sort_by_key(|e| (e.created_at, e.id.clone()));
        let mut undated = vec![u1, u2];
        undated.sort_by_key(|e| (e.created_at, e.id.clone()));

        let ids: Vec<String> = list_events(&conn, None)
            .unwrap()
            .into_iter()
            .map(|e| e.event.id)
            .collect();
        let expected: Vec<String> = dated.iter().chain(&undated).map(|e| e.id.clone()).collect();
        assert_eq!(ids, expected);
        let unscheduled: Vec<String> = list_unscheduled(&conn)
            .unwrap()
            .into_iter()
            .map(|e| e.event.id)
            .collect();
        assert_eq!(
            unscheduled,
            undated.iter().map(|e| e.id.clone()).collect::<Vec<_>>()
        );
    }

    #[test]
    fn group_lane_deletion_clears_group_and_own_events() {
        let f = fixture();
        let conn = attached(&f);
        delete_lane(&f.group, &f.lane1).unwrap();
        assert_eq!(get_event(&conn, &f.event).unwrap().lane_id, None);
        assert_eq!(
            get_effective_event(&conn, &f.event).unwrap().source,
            EventSource::Group
        );

        let lane = create_lane(&f.group, "Keep", "circle", None, "gregorian").unwrap();
        let own = create_event(
            &f.group,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some(lane.id.clone()),
                ..input("Own")
            },
        )
        .unwrap();
        delete_lane(&f.group, &lane.id).unwrap();
        let after = get_event(&f.group, &own.id).unwrap();
        assert_eq!(after.lane_id, None);
        assert_eq!(after.title, "Own");
    }

    #[test]
    fn place_deleted_in_group_reads_as_no_place() {
        let f = fixture();
        let hall = create_entry(&f.group, &character_type(&f.group), Some("Hall"))
            .unwrap()
            .id;
        let feast = create_event(
            &f.group,
            &EventInput {
                ruleset_id: Some("gregorian".into()),
                location_entry_id: Some(hall.clone()),
                ..input("Feast")
            },
        )
        .unwrap();
        assert_eq!(
            get_event(&f.group, &feast.id).unwrap().location_entry_id,
            Some(hall.clone())
        );
        delete_entry(&f.group, &hall).unwrap();
        let conn = attached(&f);
        assert_eq!(get_event(&conn, &feast.id).unwrap().location_entry_id, None);
        assert_eq!(
            get_event(&f.group, &feast.id).unwrap().location_entry_id,
            None
        );
    }

    #[test]
    fn project_and_group_handles_stay_unique() {
        let f = fixture();
        let conn = attached(&f);
        let own = create_event(&conn, &input("Battle")).unwrap();
        let own_handle = crate::db::entries::get_entry(&conn, &own.id)
            .unwrap()
            .handle;
        let group_handle = crate::db::effective_entries::get_effective_entry(&conn, &f.event)
            .unwrap()
            .handle;
        assert_ne!(own_handle, group_handle);
    }

    #[test]
    fn moved_events_stay_readable_on_both_sides() {
        let f = fixture();
        let conn = attached(&f);
        let mine = create_event(&conn, &input("Mine")).unwrap();
        crate::db::entry_move::move_to_group(&conn, &f.group, &mine.id).unwrap();
        let in_group = get_effective_event(&conn, &mine.id).unwrap();
        assert_eq!(in_group.source, EventSource::Group);
        assert_eq!(in_group.event.title, "Mine");

        crate::db::entry_move::move_to_project(&conn, &f.group, &f.event).unwrap();
        let back = get_effective_event(&conn, &f.event).unwrap();
        assert_eq!(back.source, EventSource::Own);
        assert_eq!(back.event.title, "Battle");
        assert_eq!(back.event.participants, vec![f.ann.clone()]);
        assert_eq!(back.event.start, Some(filled(1850, Some(6), Some(2))));
    }

    thread_local! {
        static STATEMENTS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    }

    fn count_statement(event: TraceEvent<'_>) {
        if let TraceEvent::Stmt(..) = event {
            STATEMENTS.with(|n| n.set(n.get() + 1));
        }
    }

    /// Statements `read` runs on `conn`. The trace hook fires on the calling thread.
    fn statements_of<T>(conn: &mut Connection, read: impl FnOnce(&Connection) -> T) -> usize {
        STATEMENTS.with(|n| n.set(0));
        conn.trace_v2(TraceEventCodes::SQLITE_TRACE_STMT, Some(count_statement)).unwrap();
        read(conn);
        conn.trace_v2(TraceEventCodes::empty(), None::<fn(TraceEvent<'_>)>).unwrap();
        STATEMENTS.with(|n| n.get())
    }

    /// A project over a group, with `n` group events and `n` own events. Every event has a lane,
    /// a place, a participant and a description, and every fifth group event has a project override.
    fn busy_timeline(n: usize) -> (TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let (group, gid, gpath) = fresh_group(dir.path());
        let glane = create_lane(&group, "G1", "circle", None, "gregorian").unwrap().id;
        let ann = create_entry(&group, &character_type(&group), Some("Ann"))
            .unwrap()
            .id;
        let hall = create_entry(&group, &character_type(&group), Some("Hall"))
            .unwrap()
            .id;
        let mut group_events = Vec::new();
        for i in 0..n {
            let event = EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some(glane.clone()),
                location_entry_id: Some(hall.clone()),
                description: Some(format!("g{i}")),
                participants: vec![ann.clone()],
                ..scheduled(&format!("G{i}"), date(1000 + i as i64, Some(1), Some(1)))
            };
            group_events.push(create_event(&group, &event).unwrap().id);
        }
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (project, _) = open_project(&ppath).unwrap();
        let plane = create_lane(&project, "P1", "circle", None, "gregorian").unwrap().id;
        for (i, id) in group_events.iter().enumerate().step_by(5) {
            let note = format!("\"override {i}\"");
            let set = set_of(&[("description", note.as_str())]);
            apply_event_overrides(&project, id, &set, &[]).unwrap();
        }
        for i in 0..n {
            let event = EventInput {
                ruleset_id: Some("gregorian".into()),
                lane_id: Some(plane.clone()),
                location_entry_id: Some(hall.clone()),
                participants: vec![ann.clone()],
                ..scheduled(&format!("P{i}"), date(2000 + i as i64, Some(1), Some(1)))
            };
            create_event(&project, &event).unwrap();
        }
        (dir, project)
    }

    /// Statements run by a list, the unscheduled list, and the participant ids.
    fn read_statements(conn: &mut Connection) -> [usize; 3] {
        [
            statements_of(conn, |c| list_events(c, None).unwrap()),
            statements_of(conn, |c| list_unscheduled(c).unwrap()),
            statements_of(conn, |c| participant_ids(c).unwrap()),
        ]
    }

    #[test]
    fn event_reads_run_the_same_statements_at_any_size() {
        let (_small_dir, mut small) = busy_timeline(5);
        let (_big_dir, mut big) = busy_timeline(300);
        let small_counts = read_statements(&mut small);
        let big_counts = read_statements(&mut big);
        eprintln!("statements for 10 events: {small_counts:?}");
        eprintln!("statements for 600 events: {big_counts:?}");
        assert_eq!(small_counts, big_counts);
    }
}
