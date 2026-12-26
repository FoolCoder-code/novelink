//! Entry types and slots.

use rusqlite::{Connection, OptionalExtension, Row, params, types::Type};
use serde::{Deserialize, Serialize};

use super::ids::new_id;
use super::open::{DbError, Result};
use super::tx::begin_write;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SlotKind {
    Text,
    LongText,
    Number,
    Date,
    Select,
    MultiSelect,
    Tags,
    Relation,
    List,
    Table,
    Image,
    DateRange,
}

impl SlotKind {
    pub fn as_str(self) -> &'static str {
        match self {
            SlotKind::Text => "TEXT",
            SlotKind::LongText => "LONG_TEXT",
            SlotKind::Number => "NUMBER",
            SlotKind::Date => "DATE",
            SlotKind::Select => "SELECT",
            SlotKind::MultiSelect => "MULTI_SELECT",
            SlotKind::Tags => "TAGS",
            SlotKind::Relation => "RELATION",
            SlotKind::List => "LIST",
            SlotKind::Table => "TABLE",
            SlotKind::Image => "IMAGE",
            SlotKind::DateRange => "DATE_RANGE",
        }
    }

    pub fn parse(s: &str) -> Result<SlotKind> {
        Ok(match s {
            "TEXT" => SlotKind::Text,
            "LONG_TEXT" => SlotKind::LongText,
            "NUMBER" => SlotKind::Number,
            "DATE" => SlotKind::Date,
            "SELECT" => SlotKind::Select,
            "MULTI_SELECT" => SlotKind::MultiSelect,
            "TAGS" => SlotKind::Tags,
            "RELATION" => SlotKind::Relation,
            "LIST" => SlotKind::List,
            "TABLE" => SlotKind::Table,
            "IMAGE" => SlotKind::Image,
            "DATE_RANGE" => SlotKind::DateRange,
            other => return Err(DbError::Invalid(format!("unknown slot kind {other}"))),
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryType {
    pub id: String,
    pub name: String,
    pub color: String,
    pub shape: String,
    pub sort: i64,
    pub system_key: Option<String>,
    pub undeletable: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Slot {
    pub id: String,
    pub type_id: String,
    pub name: String,
    pub kind: SlotKind,
    pub required: bool,
    pub show_in_list: bool,
    pub options_json: Option<String>,
    pub sort: i64,
    pub system_key: Option<String>,
    pub system: bool,
}

/// The built-in event type: its name, color and shape. Its key marks it as the system event type.
pub const EVENT_SYSTEM_KEY: &str = "event";
/// System key of the time slot. Its name, flags and options are fixed, and it always comes first.
pub(crate) const TIME_SYSTEM_KEY: &str = "when";
pub(crate) const TIME_SLOT_FIXED: &str = "時間欄位不可變更 The time slot is fixed";
const EVENT_TYPE: (&str, &str, &str) = ("事件", "entity-event", "rounded-square");

const BUILTIN_TYPES: [(&str, &str, &str); 4] = [
    ("角色", "entity-character", "circle"),
    ("地點", "entity-location", "diamond"),
    ("物品", "entity-item", "triangle"),
    ("勢力", "entity-faction", "hexagon"),
];

struct BuiltinSlot {
    type_name: &'static str,
    name: &'static str,
    kind: SlotKind,
    show_in_list: bool,
    options_json: Option<&'static str>,
}

/// Default slots of the built-in types. Listed per type in `sort` order.
const BUILTIN_SLOTS: [BuiltinSlot; 6] = [
    BuiltinSlot {
        type_name: "角色",
        name: "全名",
        kind: SlotKind::Text,
        show_in_list: true,
        options_json: None,
    },
    BuiltinSlot {
        type_name: "角色",
        name: "年齡",
        kind: SlotKind::Number,
        show_in_list: false,
        options_json: Some(r#"{"integer":true,"min":null,"max":null,"unit":null}"#),
    },
    BuiltinSlot {
        type_name: "角色",
        name: "簡介",
        kind: SlotKind::LongText,
        show_in_list: false,
        options_json: None,
    },
    BuiltinSlot {
        type_name: "地點",
        name: "簡介",
        kind: SlotKind::LongText,
        show_in_list: false,
        options_json: None,
    },
    BuiltinSlot {
        type_name: "物品",
        name: "簡介",
        kind: SlotKind::LongText,
        show_in_list: false,
        options_json: None,
    },
    BuiltinSlot {
        type_name: "勢力",
        name: "簡介",
        kind: SlotKind::LongText,
        show_in_list: false,
        options_json: None,
    },
];

/// A system slot of the event type. Its key is what the code finds it by, never its name.
struct SystemSlot {
    key: &'static str,
    name: &'static str,
    kind: SlotKind,
    options_json: Option<&'static str>,
}

/// The event type's system slots as upgrades before project version 24 and group version 16 added them.
/// Frozen, since those steps must not change: version 24 and 16 make all but the time ordinary slots.
const V15_EVENT_SYSTEM_SLOTS: [SystemSlot; 4] = [
    SystemSlot {
        key: TIME_SYSTEM_KEY,
        name: "時間",
        kind: SlotKind::DateRange,
        options_json: None,
    },
    SystemSlot {
        key: "participants",
        name: "參與者",
        kind: SlotKind::Relation,
        options_json: Some(r#"{"targetTypeId":null,"multiple":true}"#),
    },
    SystemSlot {
        key: "place",
        name: "地點",
        kind: SlotKind::Relation,
        options_json: Some(r#"{"targetTypeId":null,"multiple":false}"#),
    },
    SystemSlot {
        key: "description",
        name: "簡介",
        kind: SlotKind::LongText,
        options_json: None,
    },
];

/// The event type's system slots now: only its time, which the timeline sets. Any other field of an event is
/// the author's own, as on every other type.
const EVENT_SYSTEM_SLOTS: [SystemSlot; 1] = [SystemSlot {
    key: TIME_SYSTEM_KEY,
    name: "時間",
    kind: SlotKind::DateRange,
    options_json: None,
}];

/// The ordinary slots a new event type starts with, as the other built-in types have theirs.
const EVENT_STARTER_SLOTS: [(&str, SlotKind); 1] = [("簡介", SlotKind::LongText)];

const PALETTE_TOKENS: [&str; 5] = [
    "entity-character",
    "entity-location",
    "entity-item",
    "entity-faction",
    "entity-event",
];

/// Accepts a palette token or `#rrggbb` in either case; hex is returned lowercased for storage.
pub fn normalize_color(color: &str) -> Result<String> {
    if PALETTE_TOKENS.contains(&color) {
        return Ok(color.to_owned());
    }
    let b = color.as_bytes();
    let hex = b.len() == 7 && b[0] == b'#' && b[1..].iter().all(u8::is_ascii_hexdigit);
    if hex {
        return Ok(color.to_ascii_lowercase());
    }
    Err(DbError::Invalid(format!(
        "color {color} is not a palette token or #rrggbb"
    )))
}

/// The entity shapes a lane can take, the same set the UI offers for entry types.
const SHAPES: [&str; 5] = ["circle", "diamond", "triangle", "hexagon", "rounded-square"];

pub(crate) fn check_shape(shape: &str) -> Result<()> {
    if SHAPES.contains(&shape) {
        return Ok(());
    }
    Err(DbError::Invalid(format!("shape {shape} is not an entity shape")))
}

pub(crate) fn clean_name(name: &str) -> Result<&str> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(DbError::Invalid("name is empty".into()));
    }
    Ok(trimmed)
}

pub(crate) fn check_options_json(options_json: Option<&str>) -> Result<()> {
    if let Some(json) = options_json {
        serde_json::from_str::<serde_json::Value>(json)
            .map_err(|e| DbError::Invalid(format!("options_json: {e}")))?;
    }
    Ok(())
}

fn type_from_row(r: &Row) -> rusqlite::Result<EntryType> {
    Ok(EntryType {
        id: r.get(0)?,
        name: r.get(1)?,
        color: r.get(2)?,
        shape: r.get(3)?,
        sort: r.get(4)?,
        system_key: r.get(5)?,
        undeletable: r.get(6)?,
    })
}

pub(crate) fn slot_from_row(r: &Row) -> rusqlite::Result<Slot> {
    let kind: String = r.get(3)?;
    let kind = SlotKind::parse(&kind)
        .map_err(|_| rusqlite::Error::InvalidColumnType(3, kind, Type::Text))?;
    Ok(Slot {
        id: r.get(0)?,
        type_id: r.get(1)?,
        name: r.get(2)?,
        kind,
        required: r.get(4)?,
        show_in_list: r.get(5)?,
        options_json: r.get(6)?,
        sort: r.get(7)?,
        system_key: r.get(8)?,
        system: r.get(9)?,
    })
}

pub fn create_type(conn: &Connection, name: &str, color: &str, shape: &str) -> Result<EntryType> {
    let tx = begin_write(conn)?;
    let name = clean_name(name)?;
    let color = normalize_color(color)?;
    check_shape(shape)?;
    let id = new_id();
    tx.execute(
        "INSERT INTO entry_types (id, name, color, shape, sort)
         VALUES (?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(sort), -1) + 1 FROM entry_types))",
        params![id, name, color, shape],
    )?;
    let created = get_type(&tx, &id)?;
    tx.commit()?;
    Ok(created)
}

pub fn get_type(conn: &Connection, id: &str) -> Result<EntryType> {
    conn.query_row(
        "SELECT id, name, color, shape, sort, system_key, undeletable FROM entry_types WHERE id = ?1",
        [id],
        type_from_row,
    )
    .optional()?
    .ok_or_else(|| DbError::NotFound(format!("entry type {id}")))
}

pub fn list_types(conn: &Connection) -> Result<Vec<EntryType>> {
    let mut stmt =
        conn.prepare(
            "SELECT id, name, color, shape, sort, system_key, undeletable FROM entry_types ORDER BY sort, id",
        )?;
    let rows = stmt.query_map([], type_from_row)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn update_type(
    conn: &Connection,
    id: &str,
    name: &str,
    color: &str,
    shape: &str,
) -> Result<EntryType> {
    let tx = begin_write(conn)?;
    let name = clean_name(name)?;
    let color = normalize_color(color)?;
    // A legacy shape stays editable: only a changed shape is checked.
    let stored: Option<String> = tx
        .query_row("SELECT shape FROM entry_types WHERE id = ?1", [id], |r| r.get(0))
        .optional()?;
    if stored.as_deref() != Some(shape) {
        check_shape(shape)?;
    }
    let changed = tx.execute(
        "UPDATE entry_types SET name = ?2, color = ?3, shape = ?4 WHERE id = ?1",
        params![id, name, color, shape],
    )?;
    if changed == 0 {
        return Err(DbError::NotFound(format!("entry type {id}")));
    }
    let updated = get_type(&tx, id)?;
    tx.commit()?;
    Ok(updated)
}

/// Removes the type and its slots. Refuses while entries use it: `entries.type_id` has no FK.
pub fn delete_type(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    if get_type(&tx, id)?.undeletable {
        return Err(DbError::Invalid(
            "系統類型不可刪除 System types cannot be deleted".into(),
        ));
    }
    let entries: i64 = tx.query_row(
        "SELECT count(*) FROM entries WHERE type_id = ?1",
        [id],
        |r| r.get(0),
    )?;
    if entries > 0 {
        return Err(DbError::Invalid(format!(
            "entry type {id} still has {entries} entries"
        )));
    }
    tx.execute("DELETE FROM entry_types WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

/// Sets `sort` to each id's position in `ids_in_order`, in one transaction.
pub fn reorder_types(conn: &Connection, ids_in_order: &[String]) -> Result<()> {
    let tx = begin_write(conn)?;
    for (index, id) in ids_in_order.iter().enumerate() {
        let changed = tx.execute(
            "UPDATE entry_types SET sort = ?1 WHERE id = ?2",
            params![index as i64, id],
        )?;
        if changed == 0 {
            return Err(DbError::NotFound(format!("entry type {id}")));
        }
    }
    tx.commit()?;
    Ok(())
}

pub fn create_slot(
    conn: &Connection,
    type_id: &str,
    name: &str,
    kind: SlotKind,
    required: bool,
    show_in_list: bool,
    options_json: Option<&str>,
) -> Result<Slot> {
    let name = clean_name(name)?;
    check_options_json(options_json)?;
    if kind == SlotKind::DateRange {
        return Err(DbError::Invalid(
            "DATE_RANGE slots are system slots only 日期範圍只能是系統欄位".into(),
        ));
    }
    let tx = begin_write(conn)?;
    get_type(&tx, type_id)?;
    let id = new_id();
    tx.execute(
        "INSERT INTO slots (id, type_id, name, kind, required, show_in_list, options_json, sort)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7,
                 (SELECT COALESCE(MAX(sort), -1) + 1 FROM slots WHERE type_id = ?2))",
        params![
            id,
            type_id,
            name,
            kind.as_str(),
            required,
            show_in_list,
            options_json
        ],
    )?;
    tx.commit()?;
    get_slot(conn, &id)
}

pub fn get_slot(conn: &Connection, id: &str) -> Result<Slot> {
    conn.query_row(
        "SELECT id, type_id, name, kind, required, show_in_list, options_json, sort, system_key, system
         FROM slots WHERE id = ?1",
        [id],
        slot_from_row,
    )
    .optional()?
    .ok_or_else(|| DbError::NotFound(format!("slot {id}")))
}

pub fn list_slots(conn: &Connection, type_id: &str) -> Result<Vec<Slot>> {
    let mut stmt = conn.prepare(
        "SELECT id, type_id, name, kind, required, show_in_list, options_json, sort, system_key, system
         FROM slots WHERE type_id = ?1 ORDER BY (system_key IS 'when') DESC, sort, id",
    )?;
    let rows = stmt.query_map([type_id], slot_from_row)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

/// The id of the time slot of `type_id`, if the type has one.
pub(crate) fn time_slot_id(conn: &Connection, type_id: &str) -> Result<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT id FROM slots WHERE type_id = ?1 AND system_key = ?2",
            params![type_id, TIME_SYSTEM_KEY],
            |r| r.get(0),
        )
        .optional()?)
}

/// Refuses a name, required, show-in-list or options value that differs from the stored time slot's.
/// Any other slot passes.
pub(crate) fn ensure_time_slot_unchanged(
    conn: &Connection,
    id: &str,
    name: &str,
    required: bool,
    show_in_list: bool,
    options_json: Option<&str>,
) -> Result<()> {
    let stored = conn
        .query_row(
            "SELECT name, required, show_in_list, options_json, system_key IS ?2 FROM slots WHERE id = ?1",
            params![id, TIME_SYSTEM_KEY],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, bool>(1)?,
                    r.get::<_, bool>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, bool>(4)?,
                ))
            },
        )
        .optional()?;
    let Some((stored_name, stored_required, stored_show, stored_options, is_time)) = stored else {
        return Ok(());
    };
    let same = (stored_name.as_str(), stored_required, stored_show, stored_options.as_deref())
        == (name, required, show_in_list, options_json);
    if is_time && !same {
        return Err(DbError::Invalid(TIME_SLOT_FIXED.into()));
    }
    Ok(())
}

/// `kind` is not changeable and has no parameter here.
pub fn update_slot(
    conn: &Connection,
    id: &str,
    name: &str,
    required: bool,
    show_in_list: bool,
    options_json: Option<&str>,
) -> Result<Slot> {
    let name = clean_name(name)?;
    check_options_json(options_json)?;
    let tx = begin_write(conn)?;
    ensure_time_slot_unchanged(&tx, id, &name, required, show_in_list, options_json)?;
    let changed = tx.execute(
        "UPDATE slots SET name = ?2, required = ?3, show_in_list = ?4, options_json = ?5
         WHERE id = ?1",
        params![id, name, required, show_in_list, options_json],
    )?;
    if changed == 0 {
        return Err(DbError::NotFound(format!("slot {id}")));
    }
    let slot = get_slot(&tx, id)?;
    tx.commit()?;
    Ok(slot)
}

pub fn delete_slot(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    if get_slot(&tx, id)?.system {
        return Err(DbError::Invalid(
            "系統欄位不可刪除 System slots cannot be deleted".into(),
        ));
    }
    tx.execute("DELETE FROM slots WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

/// Sets `sort` for the slots of one type, in one transaction. A slot of another type is NotFound.
pub fn reorder_slots(conn: &Connection, type_id: &str, ids_in_order: &[String]) -> Result<()> {
    let tx = begin_write(conn)?;
    get_type(&tx, type_id)?;
    if let (Some(time), Some(first)) = (time_slot_id(&tx, type_id)?, ids_in_order.first()) {
        if *first != time {
            return Err(DbError::Invalid(TIME_SLOT_FIXED.into()));
        }
    }
    for (index, id) in ids_in_order.iter().enumerate() {
        let changed = tx.execute(
            "UPDATE slots SET sort = ?1 WHERE id = ?2 AND type_id = ?3",
            params![index as i64, id, type_id],
        )?;
        if changed == 0 {
            return Err(DbError::NotFound(format!("slot {id}")));
        }
    }
    tx.commit()?;
    Ok(())
}

/// Inserts the built-in types and their default slots, and the event type, unless a project or
/// group already has a type of its own. The event type is added last, so it sorts last.
pub fn seed_builtin_types(conn: &Connection) -> Result<()> {
    let tx = begin_write(conn)?;
    let count: i64 = tx.query_row(
        "SELECT count(*) FROM entry_types WHERE system_key IS NULL",
        [],
        |r| r.get(0),
    )?;
    if count > 0 {
        return Ok(());
    }
    let mut type_ids: Vec<(&str, String)> = Vec::with_capacity(BUILTIN_TYPES.len());
    for &(name, color, shape) in BUILTIN_TYPES.iter() {
        let id = new_id();
        tx.execute(
            "INSERT INTO entry_types (id, name, color, shape, sort)
             VALUES (?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(sort), -1) + 1 FROM entry_types))",
            params![id, name, color, shape],
        )?;
        type_ids.push((name, id));
    }
    for slot in &BUILTIN_SLOTS {
        let type_id = type_ids
            .iter()
            .find(|(name, _)| *name == slot.type_name)
            .map(|(_, id)| id)
            .expect("builtin slot names a builtin type");
        tx.execute(
            "INSERT INTO slots (id, type_id, name, kind, required, show_in_list, options_json, sort)
             VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6,
                     (SELECT COALESCE(MAX(sort), -1) + 1 FROM slots WHERE type_id = ?2))",
            params![
                new_id(),
                type_id,
                slot.name,
                slot.kind.as_str(),
                slot.show_in_list,
                slot.options_json
            ],
        )?;
    }
    ensure_event_type(&tx)?;
    tx.execute(
        "UPDATE entry_types SET sort = (SELECT COALESCE(MAX(sort), -1) + 1 FROM entry_types) WHERE system_key = ?1",
        [EVENT_SYSTEM_KEY],
    )?;
    tx.commit()?;
    Ok(())
}

/// Appends the event type's system slots to `type_id`, after its existing slots.
fn insert_system_slots(conn: &Connection, type_id: &str, list: &[SystemSlot]) -> Result<()> {
    for slot in list {
        conn.execute(
            "INSERT INTO slots (id, type_id, name, kind, required, show_in_list, options_json, sort, system_key, system)
             VALUES (?1, ?2, ?3, ?4, 0, 0, ?5,
                     (SELECT COALESCE(MAX(sort), -1) + 1 FROM slots WHERE type_id = ?2), ?6, 1)",
            params![
                new_id(),
                type_id,
                slot.name,
                slot.kind.as_str(),
                slot.options_json,
                slot.key
            ],
        )?;
    }
    Ok(())
}

/// A name for a slot that is moved aside, `name (備份)`, numbered when that is taken too.
fn free_backup_name(conn: &Connection, type_id: &str, name: &str) -> Result<String> {
    let mut n = 1;
    loop {
        let candidate = if n == 1 {
            format!("{name} (備份)")
        } else {
            format!("{name} (備份 {n})")
        };
        let taken: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM slots WHERE type_id = ?1 AND name = ?2)",
            params![type_id, candidate],
            |r| r.get(0),
        )?;
        if !taken {
            return Ok(candidate);
        }
        n += 1;
    }
}

/// The event type of a file: the one named 事件 or Event (any case), preferring the built-in
/// shape and color. A type with the built-in shape and color counts when no name matches.
fn find_event_type(conn: &Connection) -> Result<Option<String>> {
    let mut stmt = conn.prepare("SELECT id, name, shape, color FROM entry_types ORDER BY sort, id")?;
    let rows: Vec<(String, String, String, String)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let styled = |shape: &str, color: &str| shape == EVENT_TYPE.2 && color == EVENT_TYPE.1;
    let named = |name: &str| matches!(name.trim().to_lowercase().as_str(), "事件" | "event");
    let pick = rows
        .iter()
        .find(|(_, name, shape, color)| named(name) && styled(shape, color))
        .or_else(|| rows.iter().find(|(_, name, _, _)| named(name)))
        .or_else(|| rows.iter().find(|(_, _, shape, color)| styled(shape, color)));
    Ok(pick.map(|(id, ..)| id.clone()))
}

/// Adds the built-in event type with its system slots. Never claims an existing type.
fn add_event_type(conn: &Connection) -> Result<()> {
    let id = insert_event_type(conn)?;
    insert_system_slots(conn, &id, &EVENT_SYSTEM_SLOTS)?;
    for (name, kind) in EVENT_STARTER_SLOTS {
        conn.execute(
            "INSERT INTO slots (id, type_id, name, kind, required, show_in_list, options_json, sort)
             VALUES (?1, ?2, ?3, ?4, 0, 0, NULL, (SELECT COALESCE(MAX(sort), -1) + 1 FROM slots WHERE type_id = ?2))",
            params![new_id(), id, name, kind.as_str()],
        )?;
    }
    Ok(())
}

fn insert_event_type(conn: &Connection) -> Result<String> {
    let id = new_id();
    conn.execute(
        "INSERT INTO entry_types (id, name, color, shape, sort, system_key, undeletable)
         VALUES (?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(sort), -1) + 1 FROM entry_types), ?5, 1)",
        params![id, EVENT_TYPE.0, EVENT_TYPE.1, EVENT_TYPE.2, EVENT_SYSTEM_KEY],
    )?;
    Ok(id)
}

/// The event type as project version 19 added it, for that frozen step.
pub(crate) fn ensure_event_type_v19(conn: &Connection) -> Result<()> {
    if has_event_type(conn)? {
        return Ok(());
    }
    let id = insert_event_type(conn)?;
    insert_system_slots(conn, &id, &V15_EVENT_SYSTEM_SLOTS)
}

fn has_event_type(conn: &Connection) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM entry_types WHERE system_key = ?1)",
        [EVENT_SYSTEM_KEY],
        |r| r.get(0),
    )?)
}

/// Gives a project its own event type when it has none. Used by an attached project, which
/// otherwise has no event type while its group is unavailable.
pub(crate) fn ensure_event_type(conn: &Connection) -> Result<()> {
    if has_event_type(conn)? {
        return Ok(());
    }
    add_event_type(conn)
}

/// Gives the event type of an existing file its system key and system slots. A same-named slot
/// is renamed to a backup first. If no event type is found, a built-in one is added. A new file
/// has no meta id yet, so it is left alone: `seed_builtin_types` makes its types.
pub(crate) fn upgrade_event_type(conn: &Connection) -> Result<()> {
    let existing: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM meta WHERE key = 'id')",
        [],
        |r| r.get(0),
    )?;
    if !existing {
        return Ok(());
    }
    let Some(type_id) = find_event_type(conn)? else {
        let id = insert_event_type(conn)?;
        return insert_system_slots(conn, &id, &V15_EVENT_SYSTEM_SLOTS);
    };
    conn.execute(
        "UPDATE entry_types SET system_key = ?2, undeletable = 1 WHERE id = ?1",
        params![type_id, EVENT_SYSTEM_KEY],
    )?;
    for slot in &V15_EVENT_SYSTEM_SLOTS {
        let clashing: Vec<String> = {
            let mut stmt = conn.prepare("SELECT id FROM slots WHERE type_id = ?1 AND name = ?2")?;
            let rows = stmt.query_map(params![type_id, slot.name], |r| r.get(0))?;
            rows.collect::<rusqlite::Result<_>>()?
        };
        for id in clashing {
            let backup = free_backup_name(conn, &type_id, slot.name)?;
            conn.execute("UPDATE slots SET name = ?2 WHERE id = ?1", params![id, backup])?;
        }
    }
    insert_system_slots(conn, &type_id, &V15_EVENT_SYSTEM_SLOTS)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open::{create_group, create_project, open_project};

    fn fresh_group() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        (dir, conn)
    }

    fn names(conn: &Connection) -> Vec<String> {
        list_types(conn)
            .unwrap()
            .into_iter()
            .map(|t| t.name)
            .collect()
    }

    fn is_not_found<T: std::fmt::Debug>(r: Result<T>) -> bool {
        matches!(r, Err(DbError::NotFound(_)))
    }

    fn is_invalid<T: std::fmt::Debug>(r: Result<T>) -> bool {
        matches!(r, Err(DbError::Invalid(_)))
    }

    #[test]
    fn normalize_color_accepts_palette_tokens_and_hex_in_any_case() {
        for token in PALETTE_TOKENS {
            assert_eq!(normalize_color(token).unwrap(), token);
        }
        for hex in ["#000000", "#ffffff", "#a1b2c3", "#0f0f0f"] {
            assert_eq!(normalize_color(hex).unwrap(), hex);
        }
        assert_eq!(normalize_color("#FFFFFF").unwrap(), "#ffffff");
        assert_eq!(normalize_color("#A1b2C3").unwrap(), "#a1b2c3");
    }

    #[test]
    fn normalize_color_rejects_anything_else() {
        let bad = [
            "",
            "red",
            "ink",
            "entity-unknown",
            "#GGGGGG",
            "#fff",
            "#ffffffff",
            "ffffff",
            "#12345g",
            "#ffffff\n",
            " #ffffff",
            "red); background: url(x",
        ];
        for color in bad {
            assert!(is_invalid(normalize_color(color)), "{color:?}");
        }
    }

    #[test]
    fn create_and_update_reject_invalid_color_text() {
        let (_dir, conn) = fresh_group();
        let bad = ["", "red", "#12345", "#gggggg", "#FFFFFG"];
        for color in bad {
            assert!(is_invalid(create_type(&conn, "T", color, "circle")), "{color:?}");
        }
        assert!(list_types(&conn).unwrap().is_empty());

        let t = create_type(&conn, "T", "entity-item", "circle").unwrap();
        for color in bad {
            let r = update_type(&conn, &t.id, "T", color, "circle");
            assert!(is_invalid(r), "{color:?}");
        }
        assert_eq!(get_type(&conn, &t.id).unwrap().color, "entity-item");
    }

    #[test]
    fn create_and_update_store_hex_lowercased() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "T", "#A1B2C3", "circle").unwrap();
        assert_eq!(t.color, "#a1b2c3");
        assert_eq!(get_type(&conn, &t.id).unwrap().color, "#a1b2c3");
        let u = update_type(&conn, &t.id, "T", "#FFFFFF", "circle").unwrap();
        assert_eq!(u.color, "#ffffff");
        assert_eq!(get_type(&conn, &t.id).unwrap().color, "#ffffff");
    }

    #[test]
    fn create_and_update_accept_palette_tokens_and_hex() {
        let (_dir, conn) = fresh_group();
        for color in PALETTE_TOKENS.iter().copied().chain(["#000000", "#a1b2c3"]) {
            let t = create_type(&conn, "T", color, "circle").unwrap();
            assert_eq!(t.color, color);
            let u = update_type(&conn, &t.id, "T", color, "circle").unwrap();
            assert_eq!(u.color, color);
        }
    }

    #[test]
    fn type_crud_round_trip() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "  角色 ", "entity-character", "circle").unwrap();
        assert_eq!(t.name, "角色");
        assert_eq!(t.sort, 0);
        assert_eq!(get_type(&conn, &t.id).unwrap(), t);

        let u = update_type(&conn, &t.id, "人物", "entity-location", "diamond").unwrap();
        assert_eq!(
            (u.name.as_str(), u.color.as_str(), u.shape.as_str()),
            ("人物", "entity-location", "diamond")
        );
        assert_eq!(list_types(&conn).unwrap(), vec![u.clone()]);

        delete_type(&conn, &t.id).unwrap();
        assert!(list_types(&conn).unwrap().is_empty());
    }

    #[test]
    fn types_append_and_reorder() {
        let (_dir, conn) = fresh_group();
        let a = create_type(&conn, "A", "entity-character", "circle").unwrap();
        let b = create_type(&conn, "B", "entity-character", "circle").unwrap();
        let c = create_type(&conn, "C", "entity-character", "circle").unwrap();
        assert_eq!((a.sort, b.sort, c.sort), (0, 1, 2));
        assert_eq!(names(&conn), ["A", "B", "C"]);

        reorder_types(&conn, &[c.id.clone(), a.id.clone(), b.id.clone()]).unwrap();
        assert_eq!(names(&conn), ["C", "A", "B"]);
    }

    #[test]
    fn failed_reorder_changes_nothing() {
        let (_dir, conn) = fresh_group();
        let a = create_type(&conn, "A", "entity-character", "circle").unwrap();
        let b = create_type(&conn, "B", "entity-character", "circle").unwrap();
        let r = reorder_types(&conn, &[b.id.clone(), "missing".into(), a.id.clone()]);
        assert!(is_not_found(r));
        assert_eq!(names(&conn), ["A", "B"]);
    }

    #[test]
    fn slot_crud_round_trip() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "T", "entity-character", "circle").unwrap();
        let s = create_slot(
            &conn,
            &t.id,
            "年齡",
            SlotKind::Number,
            true,
            false,
            Some("{\"min\":0}"),
        )
        .unwrap();
        assert_eq!(s.kind, SlotKind::Number);
        assert!(s.required && !s.show_in_list);
        assert_eq!(s.options_json.as_deref(), Some("{\"min\":0}"));
        assert_eq!(get_slot(&conn, &s.id).unwrap(), s);

        let u = update_slot(&conn, &s.id, "歲數", false, true, None).unwrap();
        assert_eq!(u.name, "歲數");
        assert!(!u.required && u.show_in_list);
        assert_eq!(u.options_json, None);
        assert_eq!(u.kind, SlotKind::Number);

        delete_slot(&conn, &s.id).unwrap();
        assert!(list_slots(&conn, &t.id).unwrap().is_empty());
    }

    #[test]
    fn every_kind_round_trips() {
        let kinds = [
            SlotKind::Text,
            SlotKind::LongText,
            SlotKind::Number,
            SlotKind::Date,
            SlotKind::Select,
            SlotKind::MultiSelect,
            SlotKind::Tags,
            SlotKind::Relation,
            SlotKind::List,
            SlotKind::Table,
            SlotKind::Image,
        ];
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "T", "entity-character", "circle").unwrap();
        for kind in kinds {
            let s = create_slot(&conn, &t.id, "x", kind, false, false, None).unwrap();
            assert_eq!(get_slot(&conn, &s.id).unwrap().kind, kind);
            assert_eq!(SlotKind::parse(kind.as_str()).unwrap(), kind);
            let json = serde_json::to_string(&kind).unwrap();
            assert_eq!(json, format!("\"{}\"", kind.as_str()));
        }
        assert!(is_invalid(SlotKind::parse("text")));
    }

    #[test]
    fn slots_order_and_reorder() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "T", "entity-character", "circle").unwrap();
        let other = create_type(&conn, "O", "entity-character", "circle").unwrap();
        let a = create_slot(&conn, &t.id, "a", SlotKind::Text, false, false, None).unwrap();
        let b = create_slot(&conn, &t.id, "b", SlotKind::Text, false, false, None).unwrap();
        let o = create_slot(&conn, &other.id, "o", SlotKind::Text, false, false, None).unwrap();
        assert_eq!((a.sort, b.sort, o.sort), (0, 1, 0));

        reorder_slots(&conn, &t.id, &[b.id.clone(), a.id.clone()]).unwrap();
        let order: Vec<String> = list_slots(&conn, &t.id)
            .unwrap()
            .into_iter()
            .map(|s| s.name)
            .collect();
        assert_eq!(order, ["b", "a"]);

        let r = reorder_slots(&conn, &t.id, &[o.id.clone()]);
        assert!(is_not_found(r));
        assert_eq!(list_slots(&conn, &t.id).unwrap()[0].name, "b");
    }

    #[test]
    fn delete_type_removes_its_slots() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "T", "entity-character", "circle").unwrap();
        create_slot(&conn, &t.id, "a", SlotKind::Text, false, false, None).unwrap();
        create_slot(&conn, &t.id, "b", SlotKind::Text, false, false, None).unwrap();
        delete_type(&conn, &t.id).unwrap();
        let n: i64 = conn
            .query_row("SELECT count(*) FROM slots", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn delete_type_refuses_while_entries_use_it() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "T", "entity-character", "circle").unwrap();
        create_slot(&conn, &t.id, "a", SlotKind::Text, false, false, None).unwrap();
        crate::db::entries::create_entry(&conn, &t.id, Some("Ann")).unwrap();
        crate::db::entries::create_entry(&conn, &t.id, Some("Bo")).unwrap();
        let err = delete_type(&conn, &t.id).unwrap_err();
        assert!(matches!(&err, DbError::Invalid(m) if m.contains("2 entries")), "{err:?}");
        assert_eq!(names(&conn), vec!["T"]);
        let slots: i64 = conn
            .query_row("SELECT count(*) FROM slots", [], |r| r.get(0))
            .unwrap();
        assert_eq!(slots, 1);
        let entries: i64 = conn
            .query_row("SELECT count(*) FROM entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(entries, 2);
    }

    #[test]
    fn delete_type_allows_a_type_with_no_entries_after_its_entries_go() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "角色", "entity-character", "circle").unwrap();
        let e = crate::db::entries::create_entry(&conn, &t.id, Some("Ann")).unwrap();
        assert!(is_invalid(delete_type(&conn, &t.id)));
        crate::db::entries::delete_entry(&conn, &e.id).unwrap();
        delete_type(&conn, &t.id).unwrap();
        assert!(names(&conn).is_empty());
    }

    #[test]
    fn unknown_ids_are_not_found() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "T", "entity-character", "circle").unwrap();
        assert!(is_not_found(get_type(&conn, "nope")));
        assert!(is_not_found(update_type(&conn, "nope", "x", "entity-character", "circle")));
        assert!(is_not_found(delete_type(&conn, "nope")));
        assert!(is_not_found(reorder_types(&conn, &["nope".into()])));
        assert!(is_not_found(get_slot(&conn, "nope")));
        assert!(is_not_found(update_slot(
            &conn, "nope", "x", false, false, None
        )));
        assert!(is_not_found(delete_slot(&conn, "nope")));
        assert!(is_not_found(reorder_slots(&conn, "nope", &[])));
        assert!(is_not_found(create_slot(
            &conn,
            "nope",
            "x",
            SlotKind::Text,
            false,
            false,
            None
        )));
        assert!(list_slots(&conn, &t.id).unwrap().is_empty());
    }

    #[test]
    fn empty_name_is_invalid() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "T", "entity-character", "circle").unwrap();
        let s = create_slot(&conn, &t.id, "a", SlotKind::Text, false, false, None).unwrap();
        assert!(is_invalid(create_type(&conn, "   ", "entity-character", "circle")));
        assert!(is_invalid(update_type(&conn, &t.id, "", "entity-character", "circle")));
        assert!(is_invalid(create_slot(
            &conn,
            &t.id,
            " ",
            SlotKind::Text,
            false,
            false,
            None
        )));
        assert!(is_invalid(update_slot(
            &conn, &s.id, "", false, false, None
        )));
    }

    #[test]
    fn bad_options_json_is_invalid() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "T", "entity-character", "circle").unwrap();
        let s = create_slot(&conn, &t.id, "a", SlotKind::Select, false, false, None).unwrap();
        for bad in ["{oops", ""] {
            assert!(is_invalid(create_slot(
                &conn,
                &t.id,
                "b",
                SlotKind::Select,
                false,
                false,
                Some(bad)
            )));
            assert!(is_invalid(update_slot(
                &conn,
                &s.id,
                "a",
                false,
                false,
                Some(bad)
            )));
        }
    }

    #[test]
    fn update_slot_cannot_change_kind() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "T", "entity-character", "circle").unwrap();
        let s = create_slot(&conn, &t.id, "a", SlotKind::Date, false, false, None).unwrap();
        let u = update_slot(&conn, &s.id, "a2", true, true, None).unwrap();
        assert_eq!(u.kind, SlotKind::Date);
        assert_eq!(get_slot(&conn, &s.id).unwrap().kind, SlotKind::Date);
    }

    #[test]
    fn seed_is_idempotent_and_creates_five_types() {
        let (_dir, conn) = fresh_group();
        seed_builtin_types(&conn).unwrap();
        seed_builtin_types(&conn).unwrap();
        let types = list_types(&conn).unwrap();
        assert_eq!(types.len(), 5);
        assert_eq!(
            types.iter().map(|t| t.color.as_str()).collect::<Vec<_>>(),
            [
                "entity-character",
                "entity-location",
                "entity-item",
                "entity-faction",
                "entity-event"
            ]
        );
        assert_eq!(types[0].shape, "circle");
        assert_eq!(types[4].shape, "rounded-square");
    }

    #[test]
    fn type_shape_must_be_an_entity_shape() {
        let (_dir, conn) = fresh_group();
        assert!(is_invalid(create_type(&conn, "X", "entity-item", "blob")));
        let t = create_type(&conn, "X", "entity-item", "hexagon").unwrap();
        assert!(is_invalid(update_type(&conn, &t.id, "X", "entity-item", "blob")));
        assert_eq!(update_type(&conn, &t.id, "X", "entity-item", "diamond").unwrap().shape, "diamond");

        conn.execute("UPDATE entry_types SET shape = 'square' WHERE id = ?1", [&t.id]).unwrap();
        let renamed = update_type(&conn, &t.id, "Y", "entity-item", "square").unwrap();
        assert_eq!((renamed.name.as_str(), renamed.shape.as_str()), ("Y", "square"));
    }

    /// Seeded slots as (type name, slot name, kind, show_in_list, options_json), in order.
    fn seeded_slots(conn: &Connection) -> Vec<(String, String, SlotKind, bool, Option<String>)> {
        let mut out = Vec::new();
        for t in list_types(conn).unwrap() {
            for s in list_slots(conn, &t.id).unwrap() {
                assert_eq!(s.type_id, t.id);
                assert!(!s.required);
                out.push((
                    t.name.clone(),
                    s.name,
                    s.kind,
                    s.show_in_list,
                    s.options_json,
                ));
            }
        }
        out
    }

    fn expected_default_slots() -> Vec<(String, String, SlotKind, bool, Option<String>)> {
        let row = |t: &str, n: &str, k: SlotKind, show: bool, opts: Option<&str>| {
            (
                t.to_string(),
                n.to_string(),
                k,
                show,
                opts.map(String::from),
            )
        };
        vec![
            row("角色", "全名", SlotKind::Text, true, None),
            row(
                "角色",
                "年齡",
                SlotKind::Number,
                false,
                Some(r#"{"integer":true,"min":null,"max":null,"unit":null}"#),
            ),
            row("角色", "簡介", SlotKind::LongText, false, None),
            row("地點", "簡介", SlotKind::LongText, false, None),
            row("物品", "簡介", SlotKind::LongText, false, None),
            row("勢力", "簡介", SlotKind::LongText, false, None),
            row("事件", "時間", SlotKind::DateRange, false, None),
            row("事件", "簡介", SlotKind::LongText, false, None),
        ]
    }

    #[test]
    fn fresh_file_gets_default_slots() {
        let (_dir, conn) = fresh_group();
        seed_builtin_types(&conn).unwrap();
        assert_eq!(seeded_slots(&conn), expected_default_slots());
        let ids: Vec<String> = list_types(&conn)
            .unwrap()
            .iter()
            .flat_map(|t| list_slots(&conn, &t.id).unwrap())
            .map(|s| s.id)
            .collect();
        let unique: std::collections::HashSet<_> = ids.iter().collect();
        assert_eq!(unique.len(), ids.len());
    }

    #[test]
    fn seeding_twice_does_not_duplicate() {
        let (_dir, conn) = fresh_group();
        seed_builtin_types(&conn).unwrap();
        seed_builtin_types(&conn).unwrap();
        assert_eq!(list_types(&conn).unwrap().len(), 5);
        assert_eq!(seeded_slots(&conn), expected_default_slots());
    }

    #[test]
    fn file_with_custom_types_gets_no_slots() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "Custom", "entity-character", "circle").unwrap();
        seed_builtin_types(&conn).unwrap();
        assert_eq!(list_types(&conn).unwrap(), vec![t.clone()]);
        assert!(list_slots(&conn, &t.id).unwrap().is_empty());
        let n: i64 = conn
            .query_row("SELECT count(*) FROM slots", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn number_default_options_are_exact_json() {
        let (_dir, conn) = fresh_group();
        seed_builtin_types(&conn).unwrap();
        let age = list_types(&conn)
            .unwrap()
            .iter()
            .flat_map(|t| list_slots(&conn, &t.id).unwrap())
            .find(|s| s.name == "年齡")
            .unwrap();
        let json: serde_json::Value =
            serde_json::from_str(age.options_json.as_deref().unwrap()).unwrap();
        assert_eq!(
            json,
            serde_json::json!({"integer": true, "min": null, "max": null, "unit": null})
        );
        assert_eq!(json.as_object().unwrap().len(), 4);
    }

    #[test]
    fn seeding_an_unavailable_project_keeps_the_event_type_last() {
        let dir = tempfile::tempdir().unwrap();
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some(("gid", "/missing/g.db"))).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();
        seed_builtin_types(&conn).unwrap();
        let names: Vec<String> = list_types(&conn).unwrap().into_iter().map(|t| t.name).collect();
        assert_eq!(names.len(), 5);
        assert_eq!(names.last().map(String::as_str), Some("事件"));
    }

    #[test]
    fn works_on_project_file() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        seed_builtin_types(&conn).unwrap();
        assert_eq!(list_types(&conn).unwrap().len(), 5);
        assert_eq!(seeded_slots(&conn), expected_default_slots());
        let t = create_type(&conn, "Extra", "entity-character", "circle").unwrap();
        create_slot(&conn, &t.id, "a", SlotKind::Tags, false, true, None).unwrap();
        assert_eq!(list_slots(&conn, &t.id).unwrap().len(), 1);
    }

    #[test]
    fn works_on_group_file() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        seed_builtin_types(&conn).unwrap();
        assert_eq!(seeded_slots(&conn), expected_default_slots());
    }

    fn system_key_of(conn: &Connection, type_id: &str) -> (Option<String>, bool) {
        get_type(conn, type_id)
            .map(|t| (t.system_key, t.undeletable))
            .unwrap()
    }

    #[test]
    fn event_type_is_a_system_type_that_cannot_be_deleted() {
        let (_dir, conn) = fresh_group();
        seed_builtin_types(&conn).unwrap();
        let event = list_types(&conn)
            .unwrap()
            .into_iter()
            .find(|t| t.name == "事件")
            .unwrap();
        assert_eq!(system_key_of(&conn, &event.id), (Some("event".into()), true));
        let err = delete_type(&conn, &event.id).unwrap_err();
        assert!(matches!(&err, DbError::Invalid(m) if m.contains("系統類型不可刪除")), "{err:?}");
        assert_eq!(list_types(&conn).unwrap().len(), 5);
    }

    #[test]
    fn system_type_can_be_renamed_and_recolored_but_keeps_its_key() {
        let (_dir, conn) = fresh_group();
        seed_builtin_types(&conn).unwrap();
        let event = list_types(&conn)
            .unwrap()
            .into_iter()
            .find(|t| t.name == "事件")
            .unwrap();
        let u = update_type(&conn, &event.id, "Lore", "#123456", "circle").unwrap();
        assert_eq!((u.name.as_str(), u.color.as_str()), ("Lore", "#123456"));
        assert_eq!(system_key_of(&conn, &event.id), (Some("event".into()), true));
    }

    #[test]
    fn only_the_time_is_a_system_slot_and_it_cannot_be_deleted() {
        let (_dir, conn) = fresh_group();
        seed_builtin_types(&conn).unwrap();
        let event = list_types(&conn)
            .unwrap()
            .into_iter()
            .find(|t| t.name == "事件")
            .unwrap();
        let slots = list_slots(&conn, &event.id).unwrap();
        let keys: Vec<Option<&str>> = slots.iter().map(|s| s.system_key.as_deref()).collect();
        assert_eq!(keys, [Some("when"), None]);
        assert_eq!(slots.iter().map(|s| s.system).collect::<Vec<_>>(), [true, false]);
        assert_eq!(slots[0].kind, SlotKind::DateRange);
        let err = delete_slot(&conn, &slots[0].id).unwrap_err();
        assert!(matches!(&err, DbError::Invalid(m) if m.contains("系統欄位不可刪除")), "{err:?}");
        // The summary the type starts with is the author's, as on every other type.
        delete_slot(&conn, &slots[1].id).unwrap();
        assert_eq!(list_slots(&conn, &event.id).unwrap().len(), 1);
    }

    /// The event type of a seeded group, with its slots in order. The time slot is first.
    fn seeded_event(conn: &Connection) -> (String, Vec<Slot>) {
        seed_builtin_types(conn).unwrap();
        let t = list_types(conn).unwrap().into_iter().find(|t| t.name == "事件").unwrap().id;
        let slots = list_slots(conn, &t).unwrap();
        (t, slots)
    }

    #[test]
    fn time_slot_refuses_name_flag_and_option_changes() {
        let (_dir, conn) = fresh_group();
        let (_, slots) = seeded_event(&conn);
        let when = &slots[0];
        assert!(is_invalid(update_slot(&conn, &when.id, "何時", false, false, None)));
        assert!(is_invalid(update_slot(&conn, &when.id, &when.name, true, false, None)));
        assert!(is_invalid(update_slot(&conn, &when.id, &when.name, false, true, None)));
        assert!(is_invalid(update_slot(&conn, &when.id, &when.name, false, false, Some("{}"))));
        assert_eq!(get_slot(&conn, &when.id).unwrap(), *when);
        update_slot(&conn, &when.id, &when.name, false, false, None).unwrap();
    }

    #[test]
    fn time_slot_stays_first_on_reorder() {
        let (_dir, conn) = fresh_group();
        let (t, slots) = seeded_event(&conn);
        let reversed: Vec<String> = slots.iter().rev().map(|s| s.id.clone()).collect();
        assert!(is_invalid(reorder_slots(&conn, &t, &reversed)));
        assert!(is_invalid(reorder_slots(&conn, &t, &[slots[1].id.clone()])));
        assert_eq!(list_slots(&conn, &t).unwrap(), slots);
        let mut kept_first = vec![slots[0].id.clone()];
        kept_first.extend(slots[1..].iter().rev().map(|s| s.id.clone()));
        reorder_slots(&conn, &t, &kept_first).unwrap();
        assert_eq!(list_slots(&conn, &t).unwrap()[0].system_key.as_deref(), Some("when"));
    }

    #[test]
    fn time_slot_lists_first_when_appended_after_user_slots() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "事件", "entity-event", "rounded-square").unwrap();
        create_slot(&conn, &t.id, "甲", SlotKind::Text, false, false, None).unwrap();
        insert_system_slots(&conn, &t.id, &EVENT_SYSTEM_SLOTS).unwrap();
        assert_eq!(list_slots(&conn, &t.id).unwrap()[0].system_key.as_deref(), Some("when"));
    }

    #[test]
    fn user_slots_are_not_system_and_date_range_is_refused() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "T", "entity-character", "circle").unwrap();
        let s = create_slot(&conn, &t.id, "a", SlotKind::Text, false, false, None).unwrap();
        assert_eq!((s.system_key, s.system), (None, false));
        assert!(delete_slot(&conn, &s.id).is_ok());
        let err = create_slot(&conn, &t.id, "r", SlotKind::DateRange, false, false, None).unwrap_err();
        assert!(matches!(err, DbError::Invalid(_)), "{err:?}");
    }

    #[test]
    fn user_types_are_deletable() {
        let (_dir, conn) = fresh_group();
        let t = create_type(&conn, "T", "entity-character", "circle").unwrap();
        assert_eq!(system_key_of(&conn, &t.id), (None, false));
        delete_type(&conn, &t.id).unwrap();
    }
}
