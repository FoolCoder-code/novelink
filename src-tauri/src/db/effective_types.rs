//! Effective reads of entry types and slots (project files with a group; group types are read-only).

use rusqlite::{Connection, OptionalExtension, Row, types::Type};
use serde::{Deserialize, Serialize};

use super::effective_entries::group_available;
use super::open::{DbError, Result};
use super::project_slots::list_project_slots;
use super::types::{EVENT_SYSTEM_KEY, EntryType, Slot, SlotKind};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TypeSource {
    Own,
    Group,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveType {
    pub entry_type: EntryType,
    pub source: TypeSource,
}

/// `Own` is a slot of an own type or of the group's own window. `Group` is read-only in a project.
/// `Overridden` is a group slot whose properties the project replaced (kind and id stay the group's).
/// `Project` is a project slot on a group type.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SlotOrigin {
    Own,
    Group,
    Overridden,
    Project,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveSlot {
    #[serde(flatten)]
    pub slot: Slot,
    pub origin: SlotOrigin,
}

impl std::ops::Deref for EffectiveSlot {
    type Target = Slot;

    fn deref(&self) -> &Slot {
        &self.slot
    }
}

fn type_row(r: &Row) -> rusqlite::Result<EntryType> {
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

fn slot_row(r: &Row) -> rusqlite::Result<Slot> {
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

/// `schema` is only ever `"main"` or `"grp"`, never user input.
fn raw_types(conn: &Connection, schema: &str) -> Result<Vec<EntryType>> {
    let sql = format!(
        "SELECT id, name, color, shape, sort, system_key, undeletable FROM {schema}.entry_types ORDER BY sort, id"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], type_row)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn tag(types: Vec<EntryType>, source: TypeSource) -> Vec<EffectiveType> {
    types
        .into_iter()
        .map(|entry_type| EffectiveType { entry_type, source })
        .collect()
}

/// With the group reachable, its event type stands in for the project's own one.
pub fn list_effective_types(conn: &Connection) -> Result<Vec<EffectiveType>> {
    let group = group_available(conn)?;
    let mut own = raw_types(conn, "main")?;
    if group {
        own.retain(|t| t.system_key.as_deref() != Some(EVENT_SYSTEM_KEY));
    }
    let mut out = tag(own, TypeSource::Own);
    if group {
        out.extend(tag(raw_types(conn, "grp")?, TypeSource::Group));
    }
    Ok(out)
}

fn find_type(conn: &Connection, schema: &str, id: &str) -> Result<Option<EntryType>> {
    let sql =
        format!("SELECT id, name, color, shape, sort, system_key, undeletable FROM {schema}.entry_types WHERE id = ?1");
    Ok(conn.query_row(&sql, [id], type_row).optional()?)
}

/// Own types win. The group is checked only when the id is not an own type.
pub fn get_effective_type(conn: &Connection, id: &str) -> Result<EffectiveType> {
    if let Some(entry_type) = find_type(conn, "main", id)? {
        return Ok(EffectiveType {
            entry_type,
            source: TypeSource::Own,
        });
    }
    if group_available(conn)? {
        if let Some(entry_type) = find_type(conn, "grp", id)? {
            return Ok(EffectiveType {
                entry_type,
                source: TypeSource::Group,
            });
        }
    }
    Err(DbError::NotFound(format!("entry type {id}")))
}

/// The type with a system key. A project reads the group's first, so an own type cannot shadow it.
pub fn find_system_type(conn: &Connection, key: &str) -> Result<Option<EffectiveType>> {
    let by_key = |schema: &str| -> Result<Option<EntryType>> {
        let sql = format!(
            "SELECT id, name, color, shape, sort, system_key, undeletable FROM {schema}.entry_types WHERE system_key = ?1"
        );
        Ok(conn.query_row(&sql, [key], type_row).optional()?)
    };
    if group_available(conn)? {
        if let Some(entry_type) = by_key("grp")? {
            return Ok(Some(EffectiveType {
                entry_type,
                source: TypeSource::Group,
            }));
        }
    }
    Ok(by_key("main")?.map(|entry_type| EffectiveType {
        entry_type,
        source: TypeSource::Own,
    }))
}

/// The slot of `type_id` with a system key, as `list_effective_slots` shows it.
pub fn find_system_slot(conn: &Connection, type_id: &str, key: &str) -> Result<Option<EffectiveSlot>> {
    Ok(list_effective_slots(conn, type_id)?
        .into_iter()
        .find(|slot| slot.system_key.as_deref() == Some(key)))
}

/// `schema` is only ever `"main"` or `"grp"`, never user input.
fn raw_slots(conn: &Connection, schema: &str, type_id: &str) -> Result<Vec<Slot>> {
    let sql = format!(
        "SELECT id, type_id, name, kind, required, show_in_list, options_json, sort, system_key, system
         FROM {schema}.slots WHERE type_id = ?1 ORDER BY (system_key IS 'when') DESC, sort, id"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([type_id], slot_row)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn tag_slots(slots: Vec<Slot>, origin: SlotOrigin) -> Vec<EffectiveSlot> {
    slots
        .into_iter()
        .map(|slot| EffectiveSlot { slot, origin })
        .collect()
}

/// Group slot columns with the project's override applied. Column 8 says whether an override exists.
/// Options use `CASE`, not `COALESCE`, because an override may clear them to NULL.
const GROUP_SLOT_SQL: &str = "SELECT g.id, g.type_id,
       CASE WHEN o.group_slot_id IS NULL THEN g.name ELSE o.name END,
       g.kind,
       CASE WHEN o.group_slot_id IS NULL THEN g.required ELSE o.required END,
       CASE WHEN o.group_slot_id IS NULL THEN g.show_in_list ELSE o.show_in_list END,
       CASE WHEN o.group_slot_id IS NULL THEN g.options_json ELSE o.options_json END,
       g.sort, g.system_key, g.system, o.group_slot_id IS NOT NULL
FROM grp.slots g LEFT JOIN main.project_slot_overrides o ON o.group_slot_id = g.id";

fn group_slot_row(r: &Row) -> rusqlite::Result<EffectiveSlot> {
    let overridden: bool = r.get(10)?;
    let origin = if overridden {
        SlotOrigin::Overridden
    } else {
        SlotOrigin::Group
    };
    Ok(EffectiveSlot {
        slot: slot_row(r)?,
        origin,
    })
}

/// A group type's group slots with the project's overrides applied, in group order.
fn group_slots_effective(conn: &Connection, type_id: &str) -> Result<Vec<EffectiveSlot>> {
    let sql = format!("{GROUP_SLOT_SQL} WHERE g.type_id = ?1 ORDER BY (g.system_key IS 'when') DESC, g.sort, g.id");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([type_id], group_slot_row)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

/// One group slot as the project sees it. `None` if the group has no such slot. Needs an attached group.
pub fn effective_group_slot(conn: &Connection, id: &str) -> Result<Option<EffectiveSlot>> {
    let sql = format!("{GROUP_SLOT_SQL} WHERE g.id = ?1");
    Ok(conn.query_row(&sql, [id], group_slot_row).optional()?)
}

/// A group type's group slots first, then the project's own slots on it.
pub fn list_effective_slots(conn: &Connection, type_id: &str) -> Result<Vec<EffectiveSlot>> {
    match get_effective_type(conn, type_id)?.source {
        TypeSource::Own => Ok(tag_slots(raw_slots(conn, "main", type_id)?, SlotOrigin::Own)),
        TypeSource::Group => {
            let mut out = group_slots_effective(conn, type_id)?;
            out.extend(tag_slots(
                list_project_slots(conn, type_id)?,
                SlotOrigin::Project,
            ));
            Ok(out)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::types::{SlotKind, create_slot, create_type, reorder_slots, reorder_types};
    use crate::db::{
        GroupStatus, create_group, create_project, list_types, meta_get, open_group, open_project,
        seed_builtin_types,
    };
    use std::path::{Path, PathBuf};

    /// Group with the five built-in types, reordered so sort differs from creation order.
    /// Returns `(path, group_id)`.
    fn seeded_group(dir: &Path) -> (PathBuf, String) {
        let path = dir.join("group.db");
        let g = create_group(&path, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        seed_builtin_types(&g).unwrap();
        let ids: Vec<String> = list_types(&g)
            .unwrap()
            .into_iter()
            .rev()
            .map(|t| t.id)
            .collect();
        reorder_types(&g, &ids).unwrap();
        (path, gid)
    }

    fn attached_project(dir: &Path, gid: &str, gpath: &Path) -> Connection {
        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", Some((gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        conn
    }

    fn plain_project(dir: &Path) -> Connection {
        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", None).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::None);
        conn
    }

    fn names(types: &[EffectiveType]) -> Vec<String> {
        types.iter().map(|t| t.entry_type.name.clone()).collect()
    }

    fn slot_names(slots: &[EffectiveSlot]) -> Vec<String> {
        slots.iter().map(|s| s.name.clone()).collect()
    }

    #[test]
    fn own_types_then_group_types_with_sources() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid) = seeded_group(dir.path());
        let conn = attached_project(dir.path(), &gid, &gpath);
        let a = create_type(&conn, "A", "entity-character", "circle").unwrap();
        let b = create_type(&conn, "B", "entity-character", "circle").unwrap();
        reorder_types(&conn, &[b.id.clone(), a.id.clone()]).unwrap();

        let listed = list_effective_types(&conn).unwrap();
        assert_eq!(
            names(&listed),
            ["B", "A", "事件", "勢力", "物品", "地點", "角色"]
        );
        let sources: Vec<TypeSource> = listed.iter().map(|t| t.source).collect();
        assert_eq!(sources[..2], [TypeSource::Own; 2]);
        assert_eq!(sources[2..], [TypeSource::Group; 5]);
    }

    #[test]
    fn project_without_group_sees_only_own_types() {
        let dir = tempfile::tempdir().unwrap();
        let conn = plain_project(dir.path());
        assert!(!group_available(&conn).unwrap());
        create_type(&conn, "我的", "entity-character", "circle").unwrap();
        let listed = list_effective_types(&conn).unwrap();
        assert_eq!(names(&listed), ["我的"]);
        assert_eq!(listed[0].source, TypeSource::Own);
    }

    #[test]
    fn get_effective_type_reports_source() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid) = seeded_group(dir.path());
        let conn = attached_project(dir.path(), &gid, &gpath);
        let own = create_type(&conn, "我的", "entity-character", "circle").unwrap();
        let group_id = list_types(&open_group(&gpath).unwrap()).unwrap()[0]
            .id
            .clone();

        let got = get_effective_type(&conn, &own.id).unwrap();
        assert_eq!((got.entry_type, got.source), (own, TypeSource::Own));
        let got = get_effective_type(&conn, &group_id).unwrap();
        assert_eq!(got.source, TypeSource::Group);
        assert_eq!(got.entry_type.name, "事件");
    }

    #[test]
    fn slots_come_from_the_owning_file() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid) = seeded_group(dir.path());
        let g = open_group(&gpath).unwrap();
        let gt = create_type(&g, "群型", "entity-character", "circle").unwrap().id;
        let a = create_slot(&g, &gt, "年齡", SlotKind::Number, false, false, None).unwrap();
        let b = create_slot(&g, &gt, "身高", SlotKind::Text, false, false, None).unwrap();
        reorder_slots(&g, &gt, &[b.id.clone(), a.id.clone()]).unwrap();
        drop(g);
        let conn = attached_project(dir.path(), &gid, &gpath);

        let slots = list_effective_slots(&conn, &gt).unwrap();
        assert_eq!(slot_names(&slots), ["身高", "年齡"]);
        assert_eq!(slots[1].kind, SlotKind::Number);

        let own = create_type(&conn, "我的", "entity-character", "circle").unwrap();
        let c = create_slot(&conn, &own.id, "甲", SlotKind::Tags, true, true, None).unwrap();
        let d = create_slot(&conn, &own.id, "乙", SlotKind::Date, false, false, None).unwrap();
        reorder_slots(&conn, &own.id, &[d.id.clone(), c.id.clone()]).unwrap();
        let slots = list_effective_slots(&conn, &own.id).unwrap();
        assert_eq!(slot_names(&slots), ["乙", "甲"]);
        assert!(slots[1].required && slots[1].show_in_list);
    }

    #[test]
    fn unknown_type_is_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid) = seeded_group(dir.path());
        let conn = attached_project(dir.path(), &gid, &gpath);
        assert!(matches!(
            get_effective_type(&conn, "nope"),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            list_effective_slots(&conn, "nope"),
            Err(DbError::NotFound(_))
        ));

        let plain_dir = tempfile::tempdir().unwrap();
        let plain = plain_project(plain_dir.path());
        assert!(matches!(
            list_effective_slots(&plain, "nope"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn missing_group_file_keeps_own_types() {
        let dir = tempfile::tempdir().unwrap();
        let gone = dir.path().join("gone.db");
        let ppath = dir.path().join("project.db");
        drop(create_project(&ppath, "P", Some(("gid", gone.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Unavailable);

        let own = create_type(&conn, "我的", "entity-character", "circle").unwrap();
        let listed = list_effective_types(&conn).unwrap();
        assert_eq!(names(&listed), ["事件", own.name.as_str()]);
        assert!(listed.iter().all(|t| t.source == TypeSource::Own));
        let system = find_system_type(&conn, "event").unwrap().unwrap();
        assert_eq!(system.source, TypeSource::Own);
        assert_eq!(system.entry_type.name, "事件");
        assert!(matches!(
            get_effective_type(&conn, "g-id"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn newer_group_schema_is_reported() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid) = seeded_group(dir.path());
        let g = Connection::open(&gpath).unwrap();
        g.execute_batch("PRAGMA user_version = 99").unwrap();
        drop(g);
        let conn = attached_project(dir.path(), &gid, &gpath);
        let own = create_type(&conn, "我的", "entity-character", "circle").unwrap();
        let supported = crate::db::schema::GROUP_MIGRATIONS.len() as i64;

        assert!(matches!(
            list_effective_types(&conn),
            Err(DbError::NewerSchema { found: 99, supported: s }) if s == supported
        ));
        assert!(list_effective_slots(&conn, &own.id).is_ok());
        assert!(matches!(
            get_effective_type(&conn, "missing"),
            Err(DbError::NewerSchema { .. })
        ));
    }

    #[test]
    fn system_type_and_slot_are_found_by_key_with_the_group_first() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid) = seeded_group(dir.path());
        let p = attached_project(dir.path(), &gid, &gpath);
        let own: String = p
            .query_row("SELECT id FROM main.entry_types WHERE system_key = 'event'", [], |r| r.get(0))
            .unwrap();
        let found = find_system_type(&p, "event").unwrap().unwrap();
        assert_eq!(found.source, TypeSource::Group);
        assert_ne!(found.entry_type.id, own);
        let when = find_system_slot(&p, &found.entry_type.id, "when").unwrap().unwrap();
        assert_eq!(when.kind, SlotKind::DateRange);
        assert!(when.system);
        assert_eq!(find_system_type(&p, "missing").unwrap(), None);
    }
}
