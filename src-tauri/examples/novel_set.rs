//! Turns a novel written by hand (JSON and Markdown) into a project folder.
//! Usage: `novel_set <source_dir> <out_dir> [--force]`, or `novel_set <source_dir> --check` to only look for mistakes.
//! It writes nothing of its own: every entry, relation, event and scene is in the source. See `novel_set_format.md`.
#![allow(dead_code)]

#[path = "../src/db/mod.rs"]
mod db;
#[path = "support/mod.rs"]
mod support;

use std::collections::{HashMap, HashSet};
use std::fmt::Display;
use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};

use db::calendar::{Month, RulesetInput, create_ruleset};
use db::entries::{create_entry, set_value};
use db::event_entries::{EventInput, create_event};
use db::event_links::{Side, create_link};
use db::events::{EventDate, Precision, create_lane};
use db::manuscript::{NodeKind, create_node, replace_mentions, set_body};
use db::mention_token::{CLOSE, OPEN};
use db::now_ms;
use db::project_general::{ProjectGeneralPatch, general_patch};
use db::project_meta::{ProjectMetaPatch, meta_patch};
use db::relations::{add_editable_relation_alias, create_relation_with};
use db::snapshots::Policy;
use db::types::{SlotKind, create_slot, create_type, list_slots, list_types};
use support::{P, Res, compose, fast, finish, new_project};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProjectFile {
    name: String,
    #[serde(default)]
    notes: String,
    meta: ProjectMetaPatch,
    types: Vec<TypeIn>,
    #[serde(default)]
    calendars: Vec<CalendarIn>,
    lanes: Vec<LaneIn>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TypeIn {
    name: String,
    /// Absent for a built-in type, which only gets more slots.
    color: Option<String>,
    shape: Option<String>,
    #[serde(default)]
    slots: Vec<SlotIn>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SlotIn {
    name: String,
    kind: SlotKind,
    #[serde(default)]
    required: bool,
    #[serde(default)]
    show_in_list: bool,
    /// SELECT, MULTI_SELECT
    #[serde(default)]
    choices: Vec<String>,
    /// NUMBER
    unit: Option<String>,
    /// RELATION
    target_type: Option<String>,
    #[serde(default)]
    multiple: bool,
    /// TABLE
    #[serde(default)]
    columns: Vec<ColumnIn>,
    /// DATE, LIST
    calendar: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ColumnIn {
    name: String,
    kind: SlotKind,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CalendarIn {
    name: String,
    hours_per_day: i64,
    minutes_per_hour: i64,
    months: Vec<Month>,
    /// Gregorian year in which this calendar's year 0 begins, about.
    year_zero: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LaneIn {
    name: String,
    shape: String,
    color: Option<String>,
    calendar: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EntryIn {
    #[serde(rename = "type")]
    kind: String,
    name: String,
    #[serde(default)]
    values: Map<String, Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RelationIn {
    from: String,
    to: String,
    kind: String,
    #[serde(default)]
    two_way: bool,
    /// What `from` is called in this relation. Two-way relations only.
    #[serde(default)]
    from_names: Vec<String>,
    /// What `to` is called in this relation.
    #[serde(default)]
    to_names: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EventsFile {
    #[serde(default)]
    events: Vec<EventIn>,
    #[serde(default)]
    links: Vec<LinkIn>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EventIn {
    title: String,
    lane: Option<String>,
    /// [year], [year, month], [year, month, day] or [year, month, day, hour]
    start: Option<Vec<i64>>,
    end: Option<Vec<i64>>,
    place: Option<String>,
    /// "chapter title/scene title"
    scene: Option<String>,
    description: Option<String>,
    #[serde(default)]
    people: Vec<String>,
}

/// `to` starts a fixed time after `from` ends, and moves along with it.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LinkIn {
    from: String,
    to: String,
}

struct SlotDef {
    id: String,
    kind: SlotKind,
    /// Choice or column id by its label.
    parts: HashMap<String, String>,
}

/// The build, and every mistake found on the way. It goes on after a mistake, so one run shows them all.
struct Build {
    conn: Connection,
    mistakes: Vec<String>,
    /// Entries and events by name.
    ids: HashMap<String, String>,
    names: HashMap<String, String>,
    mentioned: HashSet<String>,
}

impl Build {
    fn mistake(&mut self, at: impl Display, what: impl Display) {
        self.mistakes.push(format!("{at}: {what}"));
    }

    fn ok<T, E: Display>(&mut self, at: impl Display, result: Result<T, E>) -> Option<T> {
        result.map_err(|e| self.mistake(at, e)).ok()
    }

    fn id(&mut self, at: impl Display, name: &str) -> Option<String> {
        let id = self.ids.get(name).cloned();
        if id.is_none() {
            self.mistake(at, format!("no entry or event is named 「{name}」"));
        }
        id
    }

    fn add_name(&mut self, at: impl Display, name: &str, id: String) {
        if self.ids.insert(name.to_string(), id.clone()).is_some() {
            self.mistake(at, format!("the name 「{name}」 is used twice"));
        }
        self.names.insert(id, name.to_string());
    }

    /// Splits text at `{{name}}`. A pair of braces around a name that does not exist is a mistake.
    fn parts(&mut self, at: &str, text: &str) -> Vec<Part> {
        let mut out = Vec::new();
        let mut rest = text;
        while let Some(open) = rest.find("{{") {
            let Some(len) = rest[open..].find("}}") else {
                self.mistake(at, "{{ without }}");
                break;
            };
            let name = &rest[open + 2..open + len];
            out.push(Part::Text(rest[..open].to_string()));
            if let Some(id) = self.id(at, name) {
                self.mentioned.insert(id.clone());
                out.push(Part::Mention(id));
            }
            rest = &rest[open + len + 2..];
        }
        out.push(Part::Text(rest.to_string()));
        out
    }

    fn stored(&mut self, at: &str, text: &str) -> String {
        self.parts(at, text)
            .into_iter()
            .map(|p| match p {
                Part::Text(t) => t,
                Part::Mention(id) => format!("{OPEN}e:{id}{CLOSE}"),
            })
            .collect()
    }

    /// The stored form of a value written with names and labels.
    fn value(&mut self, at: &str, slot: &SlotDef, value: &Value) -> Option<Value> {
        let label = |build: &mut Build, v: &Value| -> Option<Value> {
            let found = v.as_str().and_then(|s| slot.parts.get(s)).map(|id| json!(id));
            if found.is_none() {
                build.mistake(at, format!("{v} is not one of the choices"));
            }
            found
        };
        let wrong = |build: &mut Build, want: &str| {
            build.mistake(at, format!("expected {want}, found {value}"));
            None
        };
        match slot.kind {
            SlotKind::Text => if value.is_string() { Some(value.clone()) } else { wrong(self, "text") },
            SlotKind::LongText => match value.as_str() {
                Some(text) => Some(json!(self.stored(at, text))),
                None => wrong(self, "text"),
            },
            SlotKind::Number => if value.is_number() { Some(value.clone()) } else { wrong(self, "a number") },
            SlotKind::Date => match date_value(value) {
                Some(date) => Some(date),
                None => wrong(self, "[year, month, day]"),
            },
            SlotKind::Select => label(self, value),
            SlotKind::MultiSelect => match value.as_array() {
                Some(items) => Some(json!(items.iter().filter_map(|v| label(self, v)).collect::<Vec<_>>())),
                None => wrong(self, "a list of choices"),
            },
            SlotKind::Tags => if value.is_array() { Some(value.clone()) } else { wrong(self, "a list of tags") },
            SlotKind::Relation => match value {
                Value::String(name) => self.id(at, name).map(|id| json!(id)),
                Value::Array(items) => Some(json!(items.iter().filter_map(|v| self.id(at, v.as_str().unwrap_or("?"))).collect::<Vec<_>>())),
                _ => wrong(self, "a name or a list of names"),
            },
            SlotKind::List => {
                let Some(rows) = value.as_array() else { return wrong(self, "a list of { date, text }") };
                let mut out = Vec::new();
                for row in rows {
                    let date = row.get("date").map(date_value);
                    let Some(text) = row.get("text").and_then(Value::as_str) else {
                        self.mistake(at, format!("a row has no text: {row}"));
                        continue;
                    };
                    if date == Some(None) {
                        self.mistake(at, format!("not a date: {row}"));
                    }
                    if text.contains("{{") {
                        self.mistake(at, format!("a list row cannot mention an entry: {row}"));
                    }
                    out.push(json!({ "date": date.flatten(), "text": text }));
                }
                Some(json!(out))
            }
            SlotKind::Table => {
                let Some(rows) = value.as_array() else { return wrong(self, "a list of rows") };
                let mut out = Vec::new();
                for row in rows {
                    let mut cells = Map::new();
                    for (column, cell) in row.as_object().into_iter().flatten() {
                        match slot.parts.get(column) {
                            Some(id) => { cells.insert(id.clone(), date_value(cell).unwrap_or_else(|| cell.clone())); }
                            None => self.mistake(at, format!("no column 「{column}」")),
                        }
                    }
                    out.push(Value::Object(cells));
                }
                Some(json!(out))
            }
            SlotKind::Image | SlotKind::DateRange => wrong(self, "no value here (this kind cannot be written)"),
        }
    }
}

enum Part {
    Text(String),
    Mention(String),
}

fn date_value(value: &Value) -> Option<Value> {
    let parts: Vec<i64> = value.as_array()?.iter().map(Value::as_i64).collect::<Option<_>>()?;
    (1..=3).contains(&parts.len()).then(|| json!({ "year": parts[0], "month": parts.get(1), "day": parts.get(2) }))
}

fn event_date(parts: &[i64]) -> Option<(EventDate, Precision)> {
    let date = EventDate { year: *parts.first()?, month: parts.get(1).copied(), day: parts.get(2).copied(), hour: parts.get(3).copied() };
    let precision = match parts.len() {
        1 => Precision::Year,
        2 => Precision::Month,
        3 => Precision::Day,
        4 => Precision::Hour,
        _ => return None,
    };
    Some((date, precision))
}

/// The files of one folder with one extension, in the order of their names.
fn files(dir: &Path, extension: &str) -> Res<Vec<PathBuf>> {
    let mut out: Vec<PathBuf> = fs::read_dir(dir).map_err(|e| format!("{}: {e}", dir.display()))?.map(|f| f.map(|f| f.path())).collect::<Result<_, _>>()?;
    out.retain(|p| p.extension().is_some_and(|e| e == extension));
    out.sort();
    Ok(out)
}

fn file_name(path: &Path) -> String {
    path.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

fn read<T: DeserializeOwned>(path: &Path) -> Res<T> {
    Ok(serde_json::from_str(&fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?).map_err(|e| format!("{}: {e}", path.display()))?)
}

fn build(source: &Path, out: &Path) -> Res<Build> {
    let project: ProjectFile = read(&source.join("project.json"))?;
    let conn = new_project(out, &project.name, None, false)?;
    fast(&conn);
    db::seed_builtin_types(&conn)?;
    let mut b = Build { conn, mistakes: vec![], ids: HashMap::new(), names: HashMap::new(), mentioned: HashSet::new() };
    let meta = meta_patch(&b.conn, &project.meta);
    b.ok("project.json meta", meta);
    let general = general_patch(&b.conn, &ProjectGeneralPatch { name: None, notes: Some(project.notes), use_scenes: None, backup_enabled: None, backup_interval_minutes: None });
    b.ok("project.json notes", general);

    // Calendars come first: date slots, lanes and events name them.
    let mut calendars: HashMap<String, String> = HashMap::from([("gregorian".into(), "gregorian".into())]);
    for c in project.calendars {
        let hours = (c.year_zero as f64 * 365.2425 * 24.0).round() as i64;
        let made = create_ruleset(&b.conn, &RulesetInput { name: c.name.clone(), hours_per_day: c.hours_per_day, minutes_per_hour: c.minutes_per_hour, months: c.months, offset_hours: hours });
        if let Some(made) = b.ok(format!("calendar {}", c.name), made) {
            calendars.insert(c.name, made.id);
        }
    }
    let calendar = |b: &mut Build, at: &str, name: &Option<String>| -> String {
        let name = name.as_deref().unwrap_or("gregorian");
        calendars.get(name).cloned().unwrap_or_else(|| {
            b.mistake(at, format!("no calendar 「{name}」"));
            "gregorian".into()
        })
    };
    let mut lanes: HashMap<String, (String, String)> = HashMap::new();
    for l in &project.lanes {
        let at = format!("lane {}", l.name);
        let rules = calendar(&mut b, &at, &l.calendar);
        let made = create_lane(&b.conn, &l.name, &l.shape, l.color.as_deref(), &rules);
        if let Some(made) = b.ok(&at, made) {
            lanes.insert(l.name.clone(), (made.id, rules));
        }
    }

    // Types, then their slots: a relation slot may name a type further down.
    let mut types: HashMap<String, String> = list_types(&b.conn)?.into_iter().map(|t| (t.name, t.id)).collect();
    for t in &project.types {
        if let (Some(color), Some(shape)) = (&t.color, &t.shape) {
            let made = create_type(&b.conn, &t.name, color, shape);
            if let Some(made) = b.ok(format!("type {}", t.name), made) {
                types.insert(t.name.clone(), made.id);
            }
        }
    }
    let mut slots: HashMap<(String, String), SlotDef> = HashMap::new();
    for (name, id) in &types {
        for s in list_slots(&b.conn, id)? {
            slots.insert((name.clone(), s.name), SlotDef { id: s.id, kind: s.kind, parts: HashMap::new() });
        }
    }
    for t in &project.types {
        let Some(type_id) = types.get(&t.name) else {
            b.mistake(format!("type {}", t.name), "not a built-in type, so it needs a color and a shape");
            continue;
        };
        for s in &t.slots {
            let at = format!("slot {}/{}", t.name, s.name);
            let mut parts = HashMap::new();
            let options = match s.kind {
                SlotKind::Select | SlotKind::MultiSelect => {
                    let choices: Vec<Value> = s.choices.iter().enumerate().map(|(i, label)| { parts.insert(label.clone(), format!("c{i}")); json!({ "id": format!("c{i}"), "label": label }) }).collect();
                    Some(json!({ "choices": choices }))
                }
                SlotKind::Number => Some(json!({ "integer": true, "min": null, "max": null, "unit": s.unit })),
                SlotKind::Date => Some(json!({ "rulesetId": calendar(&mut b, &at, &s.calendar) })),
                SlotKind::List => Some(json!({ "itemFields": [
                    { "id": "date", "name": "日期", "kind": "DATE", "options": { "rulesetId": calendar(&mut b, &at, &s.calendar) } },
                    { "id": "text", "name": "文字", "kind": "TEXT", "options": {} },
                ] })),
                SlotKind::Relation => {
                    let target = s.target_type.as_ref().and_then(|n| { let id = types.get(n).cloned(); if id.is_none() { b.mistake(&at, format!("no type 「{n}」")); } id });
                    Some(json!({ "targetTypeId": target, "multiple": s.multiple }))
                }
                SlotKind::Table => {
                    let columns: Vec<Value> = s.columns.iter().enumerate().map(|(i, c)| {
                        parts.insert(c.name.clone(), format!("col{i}"));
                        let options = match c.kind { SlotKind::Number => json!({ "integer": true, "min": null, "max": null, "unit": null }), SlotKind::Date => json!({ "rulesetId": "gregorian" }), _ => json!({}) };
                        json!({ "id": format!("col{i}"), "name": c.name, "kind": c.kind, "options": options })
                    }).collect();
                    Some(json!({ "defaultView": "table", "columns": columns }))
                }
                _ => None,
            };
            let made = create_slot(&b.conn, type_id, &s.name, s.kind, s.required, s.show_in_list, options.map(|o| o.to_string()).as_deref());
            if let Some(made) = b.ok(&at, made) {
                slots.insert((t.name.clone(), s.name.clone()), SlotDef { id: made.id, kind: s.kind, parts });
            }
        }
    }

    // Everything that has a name, before anything that uses one.
    let mut entries: Vec<(String, EntryIn)> = Vec::new();
    for path in files(&source.join("entries"), "json")? {
        for e in read::<Vec<EntryIn>>(&path)? {
            let at = format!("{} {}", file_name(&path), e.name);
            let Some(type_id) = types.get(&e.kind) else {
                b.mistake(&at, format!("no type 「{}」", e.kind));
                continue;
            };
            let made = create_entry(&b.conn, type_id, Some(&e.name));
            if let Some(made) = b.ok(&at, made) {
                b.add_name(&at, &e.name, made.id);
                entries.push((at, e));
            }
        }
    }
    let mut scenes: HashMap<String, String> = HashMap::new();
    let mut bodies: Vec<(String, String, String)> = Vec::new();
    let (mut volume, mut chapter): (Option<String>, Option<(String, String)>) = (None, None);
    for path in files(&source.join("manuscript"), "md")? {
        for (n, line) in fs::read_to_string(&path)?.lines().enumerate() {
            let at = format!("{}:{}", file_name(&path), n + 1);
            if let Some(title) = line.strip_prefix("### ") {
                let Some((chapter_id, chapter_title)) = &chapter else {
                    b.mistake(&at, "a scene before the first chapter");
                    continue;
                };
                let made = create_node(&b.conn, Some(chapter_id), NodeKind::Scene, title);
                let key = format!("{chapter_title}/{title}");
                if let Some(made) = b.ok(&at, made) {
                    bodies.push((at.clone(), made.id.clone(), String::new()));
                    if scenes.insert(key.clone(), made.id).is_some() {
                        b.mistake(&at, format!("two scenes are named 「{key}」"));
                    }
                }
            } else if let Some(title) = line.strip_prefix("## ") {
                let made = create_node(&b.conn, volume.as_deref(), NodeKind::Chapter, title);
                chapter = b.ok(&at, made).map(|c| (c.id, title.to_string()));
            } else if let Some(title) = line.strip_prefix("# ") {
                let made = create_node(&b.conn, None, NodeKind::Volume, title);
                volume = b.ok(&at, made).map(|v| v.id);
                chapter = None;
            } else if let Some((_, _, body)) = bodies.last_mut() {
                body.push_str(line);
                body.push('\n');
            } else if !line.trim().is_empty() {
                b.mistake(&at, "text before the first scene");
            }
        }
    }

    // The event type keeps only its time as a system field. Place and people are relation fields an author
    // adds, and the summary is an ordinary field the type starts with.
    let event_type = list_types(&b.conn)?.into_iter().find(|t| t.name == "事件").ok_or("no event type")?.id;
    let relation = |name: &str, multiple: bool| -> Result<String, Box<dyn std::error::Error>> {
        let options = format!(r#"{{"targetTypeId":null,"multiple":{multiple}}}"#);
        Ok(db::types::create_slot(&b.conn, &event_type, name, db::SlotKind::Relation, false, false, Some(&options))?.id)
    };
    let (place_field, people_field) = (relation("地點", false)?, relation("參與者", true)?);
    let mut events = Vec::new();
    let mut links = Vec::new();
    for path in files(&source.join("events"), "json")? {
        let file: EventsFile = read(&path)?;
        for e in file.events {
            let at = format!("{} {}", file_name(&path), e.title);
            let mut date = |parts: &Option<Vec<i64>>| parts.as_deref().and_then(|p| { let d = event_date(p); if d.is_none() { b.mistake(&at, "a date has 1 to 4 numbers"); } d });
            let (start, end) = (date(&e.start), date(&e.end));
            let lane = e.lane.as_ref().and_then(|name| { let lane = lanes.get(name).cloned(); if lane.is_none() { b.mistake(&at, format!("no lane 「{name}」")); } lane });
            let scene_id = e.scene.as_ref().and_then(|key| { let id = scenes.get(key).cloned(); if id.is_none() { b.mistake(&at, format!("no scene 「{key}」")); } id });
            let location = e.place.as_ref().and_then(|name| b.id(&at, name));
            let participants: Vec<String> = e.people.iter().filter_map(|name| b.id(&at, name)).collect();
            let input = EventInput {
                title: e.title.clone(),
                ruleset_id: Some(lane.as_ref().map_or("gregorian".into(), |l| l.1.clone())),
                lane_id: lane.map(|l| l.0),
                precision: start.as_ref().map(|s| s.1),
                start: start.map(|s| s.0),
                end: end.map(|s| s.0),
                scene_id,
                image: None,
            };
            let made = create_event(&b.conn, &input);
            if let Some(made) = b.ok(&at, made) {
                if let Some(place) = &location {
                    let set = set_value(&b.conn, &made.id, &place_field, &json!(place).to_string());
                    b.ok(&at, set);
                }
                if !participants.is_empty() {
                    let set = set_value(&b.conn, &made.id, &people_field, &json!(participants).to_string());
                    b.ok(&at, set);
                }
                b.add_name(&at, &e.title, made.id.clone());
                events.push((at, made.id, e.description));
            }
        }
        links.extend(file.links.into_iter().map(|l| (file_name(&path), l)));
    }
    let own_events: HashSet<String> = events.iter().map(|e| e.1.clone()).collect();
    for (file, l) in links {
        let at = format!("{file} link {} → {}", l.from, l.to);
        if let (Some(from), Some(to)) = (b.id(&at, &l.from), b.id(&at, &l.to)) {
            let made = create_link(&b.conn, &from, Side::End, &to, Side::Start);
            b.ok(&at, made);
        }
    }

    // What uses the names: values, relations, descriptions and scenes.
    for (at, e) in &entries {
        for (name, value) in &e.values {
            let at = format!("{at} / {name}");
            let Some(slot) = slots.get(&(e.kind.clone(), name.clone())) else {
                b.mistake(&at, format!("the type 「{}」 has no such slot", e.kind));
                continue;
            };
            if let (Some(value), Some(id)) = (b.value(&at, slot, value), b.ids.get(&e.name).cloned()) {
                let made = set_value(&b.conn, &id, &slot.id, &value.to_string());
                b.ok(&at, made);
            }
        }
    }
    let description = list_slots(&b.conn, &event_type)?.into_iter().find(|s| s.name == "簡介").ok_or("the event type has no 簡介 slot")?;
    for (at, id, text) in events {
        if let Some(text) = text {
            let stored = json!(b.stored(&at, &text)).to_string();
            let made = set_value(&b.conn, &id, &description.id, &stored);
            b.ok(&at, made);
        }
    }
    let mut related: HashSet<String> = HashSet::new();
    let mut count = 0;
    for path in files(&source.join("relations"), "json")? {
        for r in read::<Vec<RelationIn>>(&path)? {
            let at = format!("{} {} —{}→ {}", file_name(&path), r.from, r.kind, r.to);
            let (Some(from), Some(to)) = (b.id(&at, &r.from), b.id(&at, &r.to)) else { continue };
            if !r.two_way && !r.from_names.is_empty() {
                b.mistake(&at, "only a two-way relation has fromNames");
            }
            let made = create_relation_with(&b.conn, &from, &to, &r.kind, r.two_way);
            let Some(made) = b.ok(&at, made) else { continue };
            count += 1;
            related.extend([from, to]);
            let sides = if r.two_way { vec![("source", &r.from_names), ("target", &r.to_names)] } else { vec![("target", &r.to_names)] };
            for (side, names) in sides {
                for name in names {
                    let added = add_editable_relation_alias(&b.conn, &made.id, side, name);
                    b.ok(&at, added);
                }
            }
        }
    }
    let (mut words, mut written) = (0, 0);
    for (at, id, text) in bodies.iter() {
        let text = text.trim();
        // A scene with no text has never been opened.
        if text.is_empty() {
            continue;
        }
        let parts = b.parts(at, text);
        let parts: Vec<P> = parts.iter().map(|p| match p { Part::Text(t) => P::T(t), Part::Mention(id) => P::M(id) }).collect();
        let scene = compose(&parts, &b.names);
        let made = set_body(&b.conn, id, Some(&scene.body), scene.words, scene.all, Policy::default(), now_ms());
        b.ok(at, made);
        let made = replace_mentions(&b.conn, id, &scene.mentions);
        b.ok(at, made);
        words += scene.words;
        written += 1;
    }

    println!("entries {}, events {}, relations {count}, scenes {} ({written} written, {words} words)", entries.len(), own_events.len(), bodies.len());
    let mut by_type: HashMap<&str, (usize, usize, usize)> = HashMap::new();
    for (_, e) in &entries {
        let id = &b.ids[&e.name];
        let row = by_type.entry(&e.kind).or_default();
        row.0 += 1;
        row.1 += usize::from(!related.contains(id));
        row.2 += usize::from(!b.mentioned.contains(id));
    }
    for (name, (all, loose, unseen)) in by_type {
        println!("  {name}: {all}, with no relation {loose}, never mentioned {unseen}");
    }
    finish(&b.conn);
    Ok(b)
}

fn run() -> Res<usize> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let paths: Vec<&String> = args.iter().filter(|a| !a.starts_with("--")).collect();
    let check = args.iter().any(|a| a == "--check");
    let (source, out) = match (paths.as_slice(), check) {
        ([source], true) => (Path::new(source), std::env::temp_dir().join(format!("novel-set-{}", std::process::id()))),
        ([source, out], false) => (Path::new(source), PathBuf::from(out)),
        _ => return Err("usage: novel_set <source_dir> <out_dir> [--force] | novel_set <source_dir> --check".into()),
    };
    if out.join("novelink.db").exists() {
        if !args.iter().any(|a| a == "--force") {
            return Err(format!("{} has a project already. --force builds it again and drops what you changed in it.", out.display()).into());
        }
        fs::remove_dir_all(&out)?;
    }
    let built = build(source, &out);
    if check {
        let _ = fs::remove_dir_all(&out);
    }
    let mistakes = built?.mistakes;
    for m in &mistakes {
        println!("MISTAKE {m}");
    }
    println!("{} mistakes", mistakes.len());
    Ok(mistakes.len())
}

fn main() {
    match run() {
        Ok(0) => {}
        Ok(_) => std::process::exit(1),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
}
