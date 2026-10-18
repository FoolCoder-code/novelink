//! Project-owned slots on a group type. They follow the group's slots and only this project edits them.
//! Their values on group entries live in `project_slot_values`; on own entries they are `entry_values`.

use rusqlite::{Connection, OptionalExtension, params};

use super::effective_entries::group_available;
use super::ids::new_id;
use super::open::{DbError, Result};
use super::tx::begin_write;
use super::types::{Slot, SlotKind, check_options_json, clean_name, slot_from_row};

pub const GROUP_SLOT_READ_ONLY: &str = "group slots are read-only in a project";

/// Errors unless a group is attached and `group_type_id` is one of its types.
fn ensure_group_type(conn: &Connection, group_type_id: &str) -> Result<()> {
    if !group_available(conn)? {
        return Err(DbError::Invalid("no group is attached".into()));
    }
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM grp.entry_types WHERE id = ?1)",
        [group_type_id],
        |r| r.get(0),
    )?;
    if exists {
        Ok(())
    } else {
        Err(DbError::NotFound(format!("group type {group_type_id}")))
    }
}

/// The error for an id that is not a project slot: group slots are refused, others are missing.
fn missing_project_slot(conn: &Connection, id: &str) -> Result<DbError> {
    let in_group: bool = group_available(conn)?
        && conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM grp.slots WHERE id = ?1)",
            [id],
            |r| r.get(0),
        )?;
    Ok(if in_group {
        DbError::Invalid(GROUP_SLOT_READ_ONLY.into())
    } else {
        DbError::NotFound(format!("slot {id}"))
    })
}

/// Effective slots of one group type share one name space: group slots (under their override's
/// name when overridden) and project slots. `except_id` is the slot being renamed, group or project.
pub(super) fn ensure_unique_name(
    conn: &Connection,
    group_type_id: &str,
    name: &str,
    except_id: Option<&str>,
) -> Result<()> {
    let taken: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM grp.slots g
                       LEFT JOIN main.project_slot_overrides o ON o.group_slot_id = g.id
                       WHERE g.type_id = ?1 AND g.id IS NOT ?3
                         AND (CASE WHEN o.group_slot_id IS NULL THEN g.name ELSE o.name END) = ?2)
         OR EXISTS(SELECT 1 FROM main.project_slots
                   WHERE group_type_id = ?1 AND name = ?2 AND id IS NOT ?3)",
        params![group_type_id, name, except_id],
        |r| r.get(0),
    )?;
    if taken {
        return Err(DbError::Invalid(format!("duplicate slot name: {name}")));
    }
    Ok(())
}

fn project_slot_owner(conn: &Connection, id: &str) -> Result<String> {
    let owner: Option<String> = conn
        .query_row(
            "SELECT group_type_id FROM main.project_slots WHERE id = ?1",
            [id],
            |r| r.get(0),
        )
        .optional()?;
    match owner {
        Some(group_type_id) => Ok(group_type_id),
        None => Err(missing_project_slot(conn, id)?),
    }
}

pub fn is_project_slot(conn: &Connection, slot_id: &str) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM main.project_slots WHERE id = ?1)",
        [slot_id],
        |r| r.get(0),
    )?)
}

fn get_project_slot(conn: &Connection, id: &str) -> Result<Slot> {
    conn.query_row(
        "SELECT id, group_type_id, name, kind, required, show_in_list, options_json, sort, NULL, 0
         FROM main.project_slots WHERE id = ?1",
        [id],
        slot_from_row,
    )
    .optional()?
    .ok_or_else(|| DbError::NotFound(format!("slot {id}")))
}

/// Project slots of one group type, in order.
pub fn list_project_slots(conn: &Connection, group_type_id: &str) -> Result<Vec<Slot>> {
    let mut stmt = conn.prepare(
        "SELECT id, group_type_id, name, kind, required, show_in_list, options_json, sort, NULL, 0
         FROM main.project_slots WHERE group_type_id = ?1 ORDER BY sort, id",
    )?;
    let rows = stmt.query_map([group_type_id], slot_from_row)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn create_project_slot(
    conn: &Connection,
    group_type_id: &str,
    name: &str,
    kind: SlotKind,
    required: bool,
    show_in_list: bool,
    options_json: Option<&str>,
) -> Result<Slot> {
    let name = clean_name(name)?;
    check_options_json(options_json)?;
    let tx = begin_write(conn)?;
    ensure_group_type(&tx, group_type_id)?;
    ensure_unique_name(&tx, group_type_id, name, None)?;
    let id = new_id();
    tx.execute(
        "INSERT INTO main.project_slots
         (id, group_type_id, name, kind, required, show_in_list, options_json, sort)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7,
                 (SELECT COALESCE(MAX(sort), -1) + 1 FROM main.project_slots WHERE group_type_id = ?2))",
        params![
            id,
            group_type_id,
            name,
            kind.as_str(),
            required,
            show_in_list,
            options_json
        ],
    )?;
    let slot = get_project_slot(&tx, &id)?;
    tx.commit()?;
    Ok(slot)
}

/// `kind` is not changeable and has no parameter here.
pub fn update_project_slot(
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
    let group_type_id = project_slot_owner(&tx, id)?;
    ensure_group_type(&tx, &group_type_id)?;
    ensure_unique_name(&tx, &group_type_id, name, Some(id))?;
    tx.execute(
        "UPDATE main.project_slots SET name = ?2, required = ?3, show_in_list = ?4, options_json = ?5
         WHERE id = ?1",
        params![id, name, required, show_in_list, options_json],
    )?;
    let slot = get_project_slot(&tx, id)?;
    tx.commit()?;
    Ok(slot)
}

/// Deletes the slot with its values on own entries and on group entries.
pub fn delete_project_slot(conn: &Connection, id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    project_slot_owner(&tx, id)?;
    tx.execute("DELETE FROM main.entry_values WHERE slot_id = ?1", [id])?;
    tx.execute("DELETE FROM main.project_slot_values WHERE slot_id = ?1", [id])?;
    tx.execute("DELETE FROM main.project_slots WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

/// Sets `sort` for the project slots of one group type, in one transaction.
pub fn reorder_project_slots(conn: &Connection, group_type_id: &str, ids: &[String]) -> Result<()> {
    let tx = begin_write(conn)?;
    ensure_group_type(&tx, group_type_id)?;
    for (index, id) in ids.iter().enumerate() {
        let changed = tx.execute(
            "UPDATE main.project_slots SET sort = ?1 WHERE id = ?2 AND group_type_id = ?3",
            params![index as i64, id, group_type_id],
        )?;
        if changed == 0 {
            return Err(missing_project_slot(&tx, id)?);
        }
    }
    tx.commit()?;
    Ok(())
}

/// Writes or clears a project slot's value on a group entry. `None` clears it.
/// The caller holds the write transaction. The slot must belong to the entry's group type.
pub fn write_group_value(
    conn: &Connection,
    group_entry_id: &str,
    slot_id: &str,
    value_json: Option<&str>,
) -> Result<()> {
    let Some(json) = value_json else {
        conn.execute(
            "DELETE FROM main.project_slot_values WHERE group_entry_id = ?1 AND slot_id = ?2",
            params![group_entry_id, slot_id],
        )?;
        return Ok(());
    };
    serde_json::from_str::<serde_json::Value>(json)
        .map_err(|e| DbError::Invalid(format!("value_json: {e}")))?;
    let entry_type: String = conn
        .query_row(
            "SELECT type_id FROM grp.entries WHERE id = ?1",
            [group_entry_id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or_else(|| DbError::NotFound(format!("group entry {group_entry_id}")))?;
    if project_slot_owner(conn, slot_id)? != entry_type {
        return Err(DbError::Invalid("slot does not belong to this entry's type".into()));
    }
    conn.execute(
        "INSERT INTO main.project_slot_values (group_entry_id, slot_id, value_json)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(group_entry_id, slot_id) DO UPDATE SET value_json = excluded.value_json",
        params![group_entry_id, slot_id, json],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::effective_entries::{ValueSource, effective_values, revert_override, set_override};
    use crate::db::effective_types::{SlotOrigin, list_effective_slots};
    use crate::db::entries::{create_entry, set_value};
    use crate::db::schema::GROUP_MIGRATIONS;
    use crate::db::types::{create_slot, create_type};
    use crate::db::{
        GroupStatus, create_group, create_project, meta_get, open_group, open_project,
    };
    use std::path::{Path, PathBuf};

    /// Group type `人物` with group slot `年齡` and group entry `Ann`. Returns the project,
    /// the group path, the type id, the group slot id and the group entry id.
    fn fixture(dir: &Path) -> (Connection, PathBuf, String, String, String) {
        let gpath = dir.join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let t = create_type(&g, "人物", "entity-character", "circle").unwrap();
        let age = create_slot(&g, &t.id, "年齡", SlotKind::Number, false, false, None).unwrap();
        let ann = create_entry(&g, &t.id, Some("Ann")).unwrap();
        drop(g);
        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        (conn, gpath, t.id, age.id, ann.id)
    }

    fn add(conn: &Connection, type_id: &str, name: &str) -> Result<Slot> {
        create_project_slot(conn, type_id, name, SlotKind::Text, false, false, None)
    }

    #[test]
    fn project_slots_follow_group_slots_with_origin() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, t, _, _) = fixture(dir.path());
        let slot = add(&conn, &t, "身高").unwrap();
        assert_eq!(slot.type_id, t);
        let listed = list_effective_slots(&conn, &t).unwrap();
        let shape: Vec<(&str, SlotOrigin)> =
            listed.iter().map(|s| (s.name.as_str(), s.origin)).collect();
        assert_eq!(
            shape,
            [("年齡", SlotOrigin::Group), ("身高", SlotOrigin::Project)]
        );
    }

    #[test]
    fn update_keeps_kind_and_delete_removes_the_slot() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, t, _, _) = fixture(dir.path());
        let slot = add(&conn, &t, "身高").unwrap();
        let updated = update_project_slot(&conn, &slot.id, "身長", true, true, Some("[]")).unwrap();
        assert_eq!(
            (updated.name.as_str(), updated.kind, updated.required, updated.show_in_list),
            ("身長", SlotKind::Text, true, true)
        );
        delete_project_slot(&conn, &slot.id).unwrap();
        assert_eq!(list_project_slots(&conn, &t).unwrap(), Vec::<Slot>::new());
        assert!(matches!(
            delete_project_slot(&conn, &slot.id),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn names_are_unique_across_group_and_project_slots() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, t, _, _) = fixture(dir.path());
        assert!(matches!(add(&conn, &t, "年齡"), Err(DbError::Invalid(_))));
        let a = add(&conn, &t, "甲").unwrap();
        let b = add(&conn, &t, "乙").unwrap();
        assert!(matches!(
            update_project_slot(&conn, &b.id, "甲", false, false, None),
            Err(DbError::Invalid(_))
        ));
        assert_eq!(
            update_project_slot(&conn, &a.id, "甲", true, false, None).unwrap().name,
            "甲"
        );
    }

    #[test]
    fn group_slots_are_refused_and_unknown_slots_are_missing() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, t, age, _) = fixture(dir.path());
        let refused = |r: Result<()>| match r {
            Err(DbError::Invalid(m)) => m == GROUP_SLOT_READ_ONLY,
            _ => false,
        };
        assert!(refused(
            update_project_slot(&conn, &age, "x", false, false, None).map(|_| ())
        ));
        assert!(refused(delete_project_slot(&conn, &age)));
        assert!(refused(reorder_project_slots(&conn, &t, std::slice::from_ref(&age))));
        assert!(matches!(
            delete_project_slot(&conn, "nope"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn own_types_and_unknown_group_types_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _, _, _) = fixture(dir.path());
        let own = create_type(&conn, "我的", "entity-character", "circle").unwrap();
        assert!(matches!(add(&conn, &own.id, "甲"), Err(DbError::NotFound(_))));
        assert!(matches!(add(&conn, "nope", "甲"), Err(DbError::NotFound(_))));
    }

    #[test]
    fn group_entry_values_round_trip_and_follow_the_slot() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, t, _, ann) = fixture(dir.path());
        let slot = add(&conn, &t, "身高").unwrap();
        set_override(&conn, &ann, &slot.id, "\"170\"").unwrap();
        let values = effective_values(&conn, &ann).unwrap();
        let mine = values.iter().find(|v| v.slot_id == slot.id).unwrap();
        assert_eq!((mine.value_json.as_str(), mine.source), ("\"170\"", ValueSource::Project));

        revert_override(&conn, &ann, &slot.id).unwrap();
        assert!(effective_values(&conn, &ann).unwrap().iter().all(|v| v.slot_id != slot.id));

        set_override(&conn, &ann, &slot.id, "\"171\"").unwrap();
        delete_project_slot(&conn, &slot.id).unwrap();
        let count: i64 = conn
            .query_row(
                "SELECT count(*) FROM main.project_slot_values WHERE group_entry_id = ?1",
                [&ann],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn value_must_belong_to_the_entry_type() {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let person = create_type(&g, "人物", "entity-character", "circle").unwrap();
        let place = create_type(&g, "地點", "entity-character", "circle").unwrap();
        let ann = create_entry(&g, &person.id, Some("Ann")).unwrap();
        drop(g);
        let ppath = dir.path().join("project.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();
        let slot = add(&conn, &place.id, "甲").unwrap();
        let ann = ann.id;
        assert!(matches!(
            set_override(&conn, &ann, &slot.id, "\"1\""),
            Err(DbError::Invalid(_))
        ));
    }

    #[test]
    fn own_entries_of_a_group_type_store_values_in_entry_values() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, t, _, _) = fixture(dir.path());
        let slot = add(&conn, &t, "身高").unwrap();
        let bo = create_entry(&conn, &t, Some("Bo")).unwrap();
        set_value(&conn, &bo.id, &slot.id, "\"180\"").unwrap();
        let values = effective_values(&conn, &bo.id).unwrap();
        assert_eq!(values.len(), 1);
        assert_eq!(values[0].source, ValueSource::Own);
    }

    #[test]
    fn group_file_schema_is_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, gpath, t, _, _) = fixture(dir.path());
        let schema = |path: &Path| -> Vec<(String, String)> {
            let g = open_group(path).unwrap();
            let mut stmt = g
                .prepare("SELECT name, COALESCE(sql, '') FROM sqlite_master ORDER BY name")
                .unwrap();
            stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
                .unwrap()
                .map(|r| r.unwrap())
                .collect()
        };
        let before = schema(&gpath);
        add(&conn, &t, "身高").unwrap();
        assert_eq!(schema(&gpath), before);
        drop(conn);
        let g = open_group(&gpath).unwrap();
        let version: i64 = g.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(version, GROUP_MIGRATIONS.len() as i64);
        assert!(!before.iter().any(|(name, _)| name.starts_with("project_")));
    }
}
