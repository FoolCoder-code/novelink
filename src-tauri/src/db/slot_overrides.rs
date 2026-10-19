//! Project overrides of group slots. An override replaces the whole slot except its kind.
//! The group slot keeps its id, so group values and value overrides stay valid.

use rusqlite::{Connection, OptionalExtension, params};

use super::effective_entries::group_available;
use super::effective_types::{EffectiveSlot, effective_group_slot};
use super::open::{DbError, Result};
use super::project_slots::ensure_unique_name;
use super::tx::begin_write;
use super::types::{TIME_SLOT_FIXED, TIME_SYSTEM_KEY, check_options_json, clean_name};

/// Errors unless a group is attached and `group_slot_id` is one of its slots. Returns the slot's type id.
fn group_slot_type(conn: &Connection, group_slot_id: &str) -> Result<String> {
    if !group_available(conn)? {
        return Err(DbError::Invalid("no group is attached".into()));
    }
    conn.query_row(
        "SELECT type_id FROM grp.slots WHERE id = ?1",
        [group_slot_id],
        |r| r.get(0),
    )
    .optional()?
    .ok_or_else(|| DbError::NotFound(format!("group slot {group_slot_id}")))
}

fn effective_or_missing(conn: &Connection, group_slot_id: &str) -> Result<EffectiveSlot> {
    effective_group_slot(conn, group_slot_id)?
        .ok_or_else(|| DbError::NotFound(format!("group slot {group_slot_id}")))
}

/// Replaces the group slot's name, required, show-in-list and options for this project. Kind is not
/// a parameter. Options removed here are not refused: existing values keep them and show them as-is.
pub fn set_slot_override(
    conn: &Connection,
    group_slot_id: &str,
    name: &str,
    required: bool,
    show_in_list: bool,
    options_json: Option<&str>,
) -> Result<EffectiveSlot> {
    let name = clean_name(name)?;
    check_options_json(options_json)?;
    let tx = begin_write(conn)?;
    let group_type_id = group_slot_type(&tx, group_slot_id)?;
    let is_time: bool = tx.query_row(
        "SELECT system_key IS ?2 FROM grp.slots WHERE id = ?1",
        params![group_slot_id, TIME_SYSTEM_KEY],
        |r| r.get(0),
    )?;
    if is_time {
        return Err(DbError::Invalid(TIME_SLOT_FIXED.into()));
    }
    ensure_unique_name(&tx, &group_type_id, name, Some(group_slot_id))?;
    tx.execute(
        "INSERT INTO main.project_slot_overrides
         (group_slot_id, group_type_id, name, required, show_in_list, options_json)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(group_slot_id) DO UPDATE SET
           name = excluded.name, required = excluded.required,
           show_in_list = excluded.show_in_list, options_json = excluded.options_json",
        params![
            group_slot_id,
            group_type_id,
            name,
            required,
            show_in_list,
            options_json
        ],
    )?;
    let slot = effective_or_missing(&tx, group_slot_id)?;
    tx.commit()?;
    Ok(slot)
}

/// Reverts the group slot to the group's definition. Values are kept. Clearing without an override is fine.
pub fn clear_slot_override(conn: &Connection, group_slot_id: &str) -> Result<EffectiveSlot> {
    let tx = begin_write(conn)?;
    group_slot_type(&tx, group_slot_id)?;
    tx.execute(
        "DELETE FROM main.project_slot_overrides WHERE group_slot_id = ?1",
        [group_slot_id],
    )?;
    let slot = effective_or_missing(&tx, group_slot_id)?;
    tx.commit()?;
    Ok(slot)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::effective_entries::{ValueSource, effective_values, set_override};
    use crate::db::effective_types::{SlotOrigin, list_effective_slots};
    use crate::db::entries::create_entry;
    use crate::db::orphans::prune_orphan_rows;
    use crate::db::project_slots::create_project_slot;
    use crate::db::summary::entries_summary;
    use crate::db::types::{SlotKind, create_slot, create_type, delete_slot, delete_type, list_slots};
    use crate::db::{
        GroupStatus, create_group, create_project, list_types, meta_get, open_group, open_project,
        seed_builtin_types,
    };
    use std::path::{Path, PathBuf};

    const AGE_OPTIONS: &str = r#"{"integer":true,"min":0,"max":null,"unit":"歲"}"#;

    /// Group type `人物` with group slots `年齡` (NUMBER) and `暱稱` (TEXT) and entry `Ann`.
    /// Returns the project, the group path, the type id, the age slot id, the nickname slot id and
    /// the entry id.
    fn fixture(dir: &Path) -> (Connection, PathBuf, String, String, String, String) {
        let gpath = dir.join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let t = create_type(&g, "人物", "entity-character", "circle").unwrap();
        let age = create_slot(&g, &t.id, "年齡", SlotKind::Number, false, false, None).unwrap();
        let nick = create_slot(&g, &t.id, "暱稱", SlotKind::Text, false, false, None).unwrap();
        let ann = create_entry(&g, &t.id, Some("Ann")).unwrap();
        drop(g);
        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, status) = open_project(&ppath).unwrap();
        assert_eq!(status, GroupStatus::Attached);
        (conn, gpath, t.id, age.id, nick.id, ann.id)
    }

    fn names(conn: &Connection, type_id: &str) -> Vec<(String, SlotOrigin)> {
        list_effective_slots(conn, type_id)
            .unwrap()
            .into_iter()
            .map(|s| (s.name.clone(), s.origin))
            .collect()
    }

    #[test]
    fn override_replaces_properties_and_keeps_kind_and_id() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, t, age, _, _) = fixture(dir.path());
        let slot = set_slot_override(&conn, &age, "歲數", true, true, Some(AGE_OPTIONS)).unwrap();
        assert_eq!(slot.id, age);
        assert_eq!(slot.type_id, t);
        assert_eq!(slot.kind, SlotKind::Number);
        assert_eq!(
            (slot.name.as_str(), slot.required, slot.show_in_list),
            ("歲數", true, true)
        );
        assert_eq!(slot.options_json.as_deref(), Some(AGE_OPTIONS));
        assert_eq!(slot.origin, SlotOrigin::Overridden);

        let listed = list_effective_slots(&conn, &t).unwrap();
        assert_eq!(listed[0].id, age);
        assert_eq!(
            (listed[0].name.as_str(), listed[0].origin),
            ("歲數", SlotOrigin::Overridden)
        );
        assert_eq!(listed[1].origin, SlotOrigin::Group);
    }

    #[test]
    fn set_again_updates_the_same_row() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, t, age, _, _) = fixture(dir.path());
        set_slot_override(&conn, &age, "歲數", false, false, None).unwrap();
        set_slot_override(&conn, &age, "年紀", true, false, Some(AGE_OPTIONS)).unwrap();
        let count: i64 = conn
            .query_row(
                "SELECT count(*) FROM main.project_slot_overrides",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
        assert_eq!(
            names(&conn, &t),
            [
                ("年紀".to_string(), SlotOrigin::Overridden),
                ("暱稱".to_string(), SlotOrigin::Group)
            ]
        );
    }

    #[test]
    fn clear_reverts_to_the_group_definition() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, t, age, _, _) = fixture(dir.path());
        set_slot_override(&conn, &age, "歲數", true, true, Some(AGE_OPTIONS)).unwrap();
        let back = clear_slot_override(&conn, &age).unwrap();
        assert_eq!(back.origin, SlotOrigin::Group);
        assert_eq!(
            (
                back.name.as_str(),
                back.kind,
                back.required,
                back.show_in_list,
                back.options_json.clone()
            ),
            ("年齡", SlotKind::Number, false, false, None)
        );
        assert_eq!(names(&conn, &t)[0], ("年齡".to_string(), SlotOrigin::Group));
        assert_eq!(
            clear_slot_override(&conn, &age).unwrap().origin,
            SlotOrigin::Group
        );
    }

    #[test]
    fn overriding_name_frees_the_group_name_and_collisions_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, t, age, nick, _) = fixture(dir.path());
        assert!(matches!(
            set_slot_override(&conn, &age, "暱稱", false, false, None),
            Err(DbError::Invalid(_))
        ));
        set_slot_override(&conn, &age, "歲數", false, false, None).unwrap();
        assert!(matches!(
            set_slot_override(&conn, &nick, "歲數", false, false, None),
            Err(DbError::Invalid(_))
        ));
        assert!(matches!(
            create_project_slot(&conn, &t, "歲數", SlotKind::Text, false, false, None),
            Err(DbError::Invalid(_))
        ));
        create_project_slot(&conn, &t, "年齡", SlotKind::Text, false, false, None).unwrap();
        assert_eq!(
            set_slot_override(&conn, &age, "歲數", true, false, None)
                .unwrap()
                .name,
            "歲數"
        );
    }

    #[test]
    fn non_group_slots_are_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, t, _, _, _) = fixture(dir.path());
        let project_slot =
            create_project_slot(&conn, &t, "身高", SlotKind::Text, false, false, None).unwrap();
        assert!(matches!(
            set_slot_override(&conn, &project_slot.id, "x", false, false, None),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            clear_slot_override(&conn, "nope"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn bad_options_and_empty_names_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _, age, _, _) = fixture(dir.path());
        assert!(matches!(
            set_slot_override(&conn, &age, "  ", false, false, None),
            Err(DbError::Invalid(_))
        ));
        assert!(matches!(
            set_slot_override(&conn, &age, "歲數", false, false, Some("{")),
            Err(DbError::Invalid(_))
        ));
    }

    #[test]
    fn values_survive_set_and_clear() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, _, age, _, ann) = fixture(dir.path());
        set_override(&conn, &ann, &age, "170").unwrap();
        let value = |conn: &Connection| {
            effective_values(conn, &ann)
                .unwrap()
                .into_iter()
                .find(|v| v.slot_id == age)
                .map(|v| (v.value_json, v.source))
        };
        assert_eq!(value(&conn), Some(("170".into(), ValueSource::Override)));
        set_slot_override(&conn, &age, "歲數", true, true, Some(AGE_OPTIONS)).unwrap();
        assert_eq!(value(&conn), Some(("170".into(), ValueSource::Override)));
        clear_slot_override(&conn, &age).unwrap();
        assert_eq!(value(&conn), Some(("170".into(), ValueSource::Override)));
    }

    #[test]
    fn show_in_list_follows_the_override() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _, t, age, _, ann) = fixture(dir.path());
        set_override(&conn, &ann, &age, "170").unwrap();
        let shown = |conn: &Connection| {
            entries_summary(conn, Some(&t))
                .unwrap()
                .into_iter()
                .find(|e| e.id == ann)
                .unwrap()
                .list_values
                .len()
        };
        assert_eq!(shown(&conn), 0);
        set_slot_override(&conn, &age, "歲數", false, true, None).unwrap();
        assert_eq!(shown(&conn), 1);
        clear_slot_override(&conn, &age).unwrap();
        assert_eq!(shown(&conn), 0);
    }

    #[test]
    fn group_file_schema_is_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, gpath, _, age, _, _) = fixture(dir.path());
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
        set_slot_override(&conn, &age, "歲數", true, true, None).unwrap();
        clear_slot_override(&conn, &age).unwrap();
        assert_eq!(schema(&gpath), before);
        assert!(!before.iter().any(|(name, _)| name.contains("override")));
    }

    #[test]
    fn orphaned_overrides_are_pruned_with_their_group_slot_or_type() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, gpath, _, age, nick, _) = fixture(dir.path());
        set_slot_override(&conn, &age, "歲數", false, false, None).unwrap();
        set_slot_override(&conn, &nick, "綽號", false, false, None).unwrap();
        let g = open_group(&gpath).unwrap();
        delete_slot(&g, &age).unwrap();
        drop(g);

        assert_eq!(prune_orphan_rows(&conn).unwrap(), 1);
        let left: Vec<String> = conn
            .prepare("SELECT group_slot_id FROM main.project_slot_overrides")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(left, [nick.clone()]);

        let g = open_group(&gpath).unwrap();
        let place = create_type(&g, "地點", "entity-location", "diamond").unwrap();
        let area =
            create_slot(&g, &place.id, "面積", SlotKind::Number, false, false, None).unwrap();
        drop(g);
        set_slot_override(&conn, &area.id, "大小", false, false, None).unwrap();
        let g = open_group(&gpath).unwrap();
        delete_type(&g, &place.id).unwrap();
        drop(g);

        assert_eq!(prune_orphan_rows(&conn).unwrap(), 1);
        assert_eq!(prune_orphan_rows(&conn).unwrap(), 0);
        let left: Vec<String> = conn
            .prepare("SELECT group_slot_id FROM main.project_slot_overrides")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(left, [nick]);
    }

    #[test]
    fn time_slot_cannot_be_overridden() {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        seed_builtin_types(&g).unwrap();
        let event = list_types(&g).unwrap().into_iter().find(|t| t.name == "事件").unwrap();
        let when = list_slots(&g, &event.id).unwrap()[0].id.clone();
        drop(g);
        let ppath = dir.path().join("project.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();
        let err = set_slot_override(&conn, &when, "何時", false, false, None).unwrap_err();
        assert!(matches!(err, DbError::Invalid(_)), "{err:?}");
        assert_eq!(list_effective_slots(&conn, &event.id).unwrap()[0].origin, SlotOrigin::Group);
    }
}
