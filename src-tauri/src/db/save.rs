//! Transactional batch saves for one entry and for one type's slots.

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use crate::db::types::{Slot, SlotKind, list_slots};
use crate::db::{DbError, Result, new_id};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotDraft {
    pub id: Option<String>,
    pub name: String,
    pub kind: SlotKind,
    pub required: bool,
    pub show_in_list: bool,
    pub options_json: Option<String>,
}

fn check_json(field: &str, json: Option<&str>) -> Result<()> {
    if let Some(json) = json {
        serde_json::from_str::<serde_json::Value>(json)
            .map_err(|e| DbError::Invalid(format!("{field}: {e}")))?;
    }
    Ok(())
}

/// Replaces the slots of a type with `slots`, in order. Deleted slots drop their values and overrides.
pub fn save_slots(conn: &Connection, type_id: &str, slots: &[SlotDraft]) -> Result<Vec<Slot>> {
    let type_exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM main.entry_types WHERE id = ?1)",
        [type_id],
        |r| r.get(0),
    )?;
    if !type_exists {
        return Err(DbError::NotFound(format!("entry type {type_id}")));
    }
    let existing: HashMap<String, String> = {
        let mut stmt = conn.prepare("SELECT id, kind FROM main.slots WHERE type_id = ?1")?;
        let rows = stmt.query_map([type_id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<rusqlite::Result<_>>()?
    };

    let mut seen_ids = HashSet::new();
    let mut seen_names = HashSet::new();
    for draft in slots {
        let name = draft.name.trim();
        if name.is_empty() {
            return Err(DbError::Invalid("name is empty".into()));
        }
        if !seen_names.insert(name) {
            return Err(DbError::Invalid(format!("duplicate slot name: {name}")));
        }
        check_json("options_json", draft.options_json.as_deref())?;
        if let Some(id) = &draft.id {
            if !seen_ids.insert(id.as_str()) {
                return Err(DbError::Invalid(format!("duplicate slot id: {id}")));
            }
            let kind = existing
                .get(id)
                .ok_or_else(|| DbError::NotFound(format!("slot {id}")))?;
            if kind != draft.kind.as_str() {
                return Err(DbError::Invalid("a slot's kind cannot change".into()));
            }
        }
    }

    let kept: HashSet<&str> = slots.iter().filter_map(|d| d.id.as_deref()).collect();
    let has_overrides: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'entry_value_overrides')",
        [],
        |r| r.get(0),
    )?;
    let tx = conn.unchecked_transaction()?;
    for id in existing.keys().filter(|id| !kept.contains(id.as_str())) {
        tx.execute("DELETE FROM main.entry_values WHERE slot_id = ?1", [id])?;
        if has_overrides {
            tx.execute(
                "DELETE FROM main.entry_value_overrides WHERE slot_id = ?1",
                [id],
            )?;
        }
        tx.execute("DELETE FROM main.slots WHERE id = ?1", [id])?;
    }
    for (index, draft) in slots.iter().enumerate() {
        let name = draft.name.trim();
        let sort = index as i64;
        match &draft.id {
            Some(id) => {
                tx.execute(
                    "UPDATE main.slots SET name = ?2, required = ?3, show_in_list = ?4,
                     options_json = ?5, sort = ?6 WHERE id = ?1",
                    params![
                        id,
                        name,
                        draft.required,
                        draft.show_in_list,
                        draft.options_json,
                        sort
                    ],
                )?;
            }
            None => {
                tx.execute(
                    "INSERT INTO main.slots
                     (id, type_id, name, kind, required, show_in_list, options_json, sort)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![
                        new_id(),
                        type_id,
                        name,
                        draft.kind.as_str(),
                        draft.required,
                        draft.show_in_list,
                        draft.options_json,
                        sort
                    ],
                )?;
            }
        }
    }
    tx.commit()?;
    list_slots(conn, type_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::{create_entry, set_value};
    use crate::db::types::{create_slot, create_type};
    use crate::db::{create_group, create_project, open_group};
    use std::path::Path;

    fn draft(id: Option<&str>, name: &str, kind: SlotKind) -> SlotDraft {
        SlotDraft {
            id: id.map(str::to_string),
            name: name.into(),
            kind,
            required: false,
            show_in_list: false,
            options_json: None,
        }
    }

    fn names(slots: &[Slot]) -> Vec<String> {
        slots.iter().map(|s| s.name.clone()).collect()
    }

    /// A group with type `T` and slots `a` (TEXT) and `b` (SELECT). Returns `(type_id, a, b)`.
    fn fixture(conn: &Connection) -> (String, String, String) {
        let t = create_type(conn, "T", "c", "s").unwrap();
        let a = create_slot(conn, &t.id, "a", SlotKind::Text, false, false, None).unwrap();
        let b = create_slot(conn, &t.id, "b", SlotKind::Select, false, false, Some("[]")).unwrap();
        (t.id, a.id, b.id)
    }

    fn group(dir: &Path) -> Connection {
        create_group(&dir.join("g.db"), "G").unwrap()
    }

    #[test]
    fn add_rename_reorder_and_update_options() {
        let dir = tempfile::tempdir().unwrap();
        let conn = group(dir.path());
        let (t, a, b) = fixture(&conn);
        let saved = save_slots(
            &conn,
            &t,
            &[
                SlotDraft {
                    id: Some(b.clone()),
                    name: "  B2 ".into(),
                    kind: SlotKind::Select,
                    required: true,
                    show_in_list: true,
                    options_json: Some("[\"x\"]".into()),
                },
                draft(Some(&a), "A", SlotKind::Text),
                draft(None, "C", SlotKind::Number),
            ],
        )
        .unwrap();
        assert_eq!(names(&saved), ["B2", "A", "C"]);
        assert_eq!(saved.iter().map(|s| s.sort).collect::<Vec<_>>(), [0, 1, 2]);
        assert_eq!(saved[0].id, b);
        assert!(saved[0].required && saved[0].show_in_list);
        assert_eq!(saved[0].options_json.as_deref(), Some("[\"x\"]"));
        assert_eq!(saved[2].kind, SlotKind::Number);
    }

    #[test]
    fn delete_drops_values_and_overrides_of_that_slot_only() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let conn = crate::db::open_project(&path).unwrap().0;
        let (t, a, b) = fixture(&conn);
        let e = create_entry(&conn, &t, None).unwrap();
        set_value(&conn, &e.id, &a, "\"gone\"").unwrap();
        set_value(&conn, &e.id, &b, "\"kept\"").unwrap();
        conn.execute(
            "INSERT INTO entry_value_overrides (group_entry_id, slot_id, value_json) VALUES (?1, ?2, '1')",
            [&e.id, &a],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO entry_value_overrides (group_entry_id, slot_id, value_json) VALUES (?1, ?2, '2')",
            [&e.id, &b],
        )
        .unwrap();

        let saved = save_slots(&conn, &t, &[draft(Some(&b), "b", SlotKind::Select)]).unwrap();
        assert_eq!(names(&saved), ["b"]);
        let count =
            |sql: &str, slot: &str| -> i64 { conn.query_row(sql, [slot], |r| r.get(0)).unwrap() };
        assert_eq!(
            count("SELECT count(*) FROM entry_values WHERE slot_id = ?1", &a),
            0
        );
        assert_eq!(
            count("SELECT count(*) FROM entry_values WHERE slot_id = ?1", &b),
            1
        );
        assert_eq!(
            count(
                "SELECT count(*) FROM entry_value_overrides WHERE slot_id = ?1",
                &a
            ),
            0
        );
        assert_eq!(
            count(
                "SELECT count(*) FROM entry_value_overrides WHERE slot_id = ?1",
                &b
            ),
            1
        );
    }

    #[test]
    fn group_file_deletes_slot_without_overrides_table() {
        let dir = tempfile::tempdir().unwrap();
        let conn = group(dir.path());
        let (t, a, _) = fixture(&conn);
        let e = create_entry(&conn, &t, None).unwrap();
        set_value(&conn, &e.id, &a, "1").unwrap();
        let saved = save_slots(&conn, &t, &[draft(None, "only", SlotKind::Text)]).unwrap();
        assert_eq!(names(&saved), ["only"]);
        let n: i64 = conn
            .query_row("SELECT count(*) FROM entry_values", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn group_type_from_project_is_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let (gt, _, _) = fixture(&g);
        let gid = crate::db::meta_get(&g, "id").unwrap().unwrap();
        drop(g);
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, _) = crate::db::open_project(&ppath).unwrap();
        assert!(matches!(
            save_slots(&conn, &gt, &[]),
            Err(DbError::NotFound(_))
        ));
        let slots_in_group: i64 = open_group(&gpath)
            .unwrap()
            .query_row("SELECT count(*) FROM slots", [], |r| r.get(0))
            .unwrap();
        assert_eq!(slots_in_group, 2);
    }

    #[test]
    fn invalid_input_writes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let conn = group(dir.path());
        let (t, a, b) = fixture(&conn);
        let before = list_slots(&conn, &t).unwrap();
        let ok = draft(Some(&a), "a", SlotKind::Text);
        let bad_cases: Vec<Vec<SlotDraft>> = vec![
            vec![SlotDraft {
                options_json: Some("{oops".into()),
                ..ok.clone()
            }],
            vec![draft(Some(&a), "   ", SlotKind::Text)],
            vec![
                draft(Some(&a), "x", SlotKind::Text),
                draft(None, " x ", SlotKind::Text),
            ],
            vec![draft(Some("nope"), "x", SlotKind::Text)],
            vec![draft(Some(&a), "a", SlotKind::Number)],
            vec![
                draft(Some(&b), "a", SlotKind::Select),
                draft(None, "a", SlotKind::Text),
            ],
            vec![
                draft(Some(&a), "a", SlotKind::Text),
                draft(Some(&a), "a2", SlotKind::Text),
            ],
        ];
        for case in &bad_cases {
            assert!(save_slots(&conn, &t, case).is_err(), "{case:?}");
            assert_eq!(list_slots(&conn, &t).unwrap(), before);
        }
        assert!(matches!(
            save_slots(&conn, "missing-type", &[]),
            Err(DbError::NotFound(_))
        ));
        let cased = save_slots(
            &conn,
            &t,
            &[
                draft(Some(&a), "a", SlotKind::Text),
                draft(None, "A", SlotKind::Text),
            ],
        )
        .unwrap();
        assert_eq!(names(&cased), ["a", "A"]);
    }

    #[test]
    fn failed_batch_rolls_back_every_write() {
        let dir = tempfile::tempdir().unwrap();
        let conn = group(dir.path());
        let (t, a, _) = fixture(&conn);
        let before = list_slots(&conn, &t).unwrap();
        conn.execute_batch(
            "CREATE TRIGGER boom BEFORE INSERT ON slots WHEN NEW.name = 'boom'
             BEGIN SELECT RAISE(ABORT, 'boom'); END;",
        )
        .unwrap();
        let r = save_slots(
            &conn,
            &t,
            &[
                draft(Some(&a), "renamed", SlotKind::Text),
                draft(None, "boom", SlotKind::Text),
            ],
        );
        assert!(r.is_err());
        assert_eq!(list_slots(&conn, &t).unwrap(), before);
    }
}
