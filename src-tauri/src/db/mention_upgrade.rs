//! One-time conversion of legacy literal mentions in stored LONG TEXT values into tokens.
//! A project converts its own file only. A group converts its own file only.

use std::collections::HashSet;

use rusqlite::{Connection, params};
use serde_json::Value;

use super::mention_ids::Resolver;
use super::open::{Result as DbResult, meta_get, meta_set};
use super::tx::begin_write;

pub const FLAG: &str = "mentions_by_id_v1";
const LONG_TEXT: &str = "LONG_TEXT";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct UpgradeReport {
    /// LONG TEXT string values examined.
    pub scanned: usize,
    pub converted: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Scope {
    /// `group` is true when the group is attached and its slots and entries resolve.
    Project {
        group: bool,
    },
    Group,
}

/// Runs once per file. `Ok(None)` when the flag is set, or when a project's group is not
/// attached yet. Nothing is written then, so the next open retries.
pub fn upgrade_literal_mentions(conn: &Connection) -> DbResult<Option<UpgradeReport>> {
    if meta_get(conn, FLAG)?.is_some() {
        return Ok(None);
    }
    let tx = begin_write(conn)?;
    if meta_get(&tx, FLAG)?.is_some() {
        return Ok(None);
    }
    let Some(scope) = scope_of(&tx)? else {
        return Ok(None);
    };
    let report = convert(&tx, scope)?;
    meta_set(&tx, FLAG, "1")?;
    tx.commit()?;
    Ok(Some(report))
}

fn scope_of(conn: &Connection) -> DbResult<Option<Scope>> {
    match meta_get(conn, "kind")?.as_deref() {
        Some("group") => Ok(Some(Scope::Group)),
        Some("project") => {
            if group_attached(conn)? {
                return Ok(Some(Scope::Project { group: true }));
            }
            let has_group = meta_get(conn, "group_id")?.is_some();
            if has_group || override_count(conn)? > 0 {
                return Ok(None);
            }
            Ok(Some(Scope::Project { group: false }))
        }
        _ => Ok(None),
    }
}

fn group_attached(conn: &Connection) -> DbResult<bool> {
    let count: i64 = conn.query_row(
        "SELECT count(*) FROM pragma_database_list WHERE name = 'grp'",
        [],
        |r| r.get(0),
    )?;
    Ok(count > 0)
}

fn override_count(conn: &Connection) -> DbResult<i64> {
    Ok(
        conn.query_row("SELECT count(*) FROM main.entry_value_overrides", [], |r| {
            r.get(0)
        })?,
    )
}

fn convert(conn: &Connection, scope: Scope) -> DbResult<UpgradeReport> {
    let resolver = Resolver::new(conn)?;
    let long_text = long_text_slots(conn, scope)?;
    let mut report = UpgradeReport::default();
    for (table, owner_col, slot_col) in tables(scope) {
        let rows = read_rows(conn, table, owner_col, slot_col)?;
        for (owner, slot, value_json) in rows {
            if !long_text.contains(&slot) {
                continue;
            }
            let Ok(Value::String(text)) = serde_json::from_str::<Value>(&value_json) else {
                continue;
            };
            report.scanned += 1;
            let converted = resolver.convert_text(conn, &text)?;
            if converted == text {
                continue;
            }
            let sql = format!(
                "UPDATE {table} SET value_json = ?1 WHERE {owner_col} = ?2 AND {slot_col} = ?3"
            );
            conn.execute(
                &sql,
                params![Value::String(converted).to_string(), owner, slot],
            )?;
            report.converted += 1;
        }
    }
    Ok(report)
}

/// `(table, owner column, slot column)` for the value tables this file owns.
fn tables(scope: Scope) -> &'static [(&'static str, &'static str, &'static str)] {
    match scope {
        Scope::Project { .. } => &[
            ("main.entry_values", "entry_id", "slot_id"),
            ("main.project_slot_values", "group_entry_id", "slot_id"),
            ("main.entry_value_overrides", "group_entry_id", "slot_id"),
        ],
        Scope::Group => &[("main.entry_values", "entry_id", "slot_id")],
    }
}

/// Ids of the LONG TEXT slots that can hold this file's values.
fn long_text_slots(conn: &Connection, scope: Scope) -> DbResult<HashSet<String>> {
    let mut sql = String::from("SELECT id, kind FROM main.slots");
    if let Scope::Project { group } = scope {
        sql.push_str(" UNION ALL SELECT id, kind FROM main.project_slots");
        if group {
            sql.push_str(" UNION ALL SELECT id, kind FROM grp.slots");
        }
    }
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    let mut ids = HashSet::new();
    for row in rows {
        let (id, kind) = row?;
        if kind == LONG_TEXT {
            ids.insert(id);
        }
    }
    Ok(ids)
}

fn read_rows(
    conn: &Connection,
    table: &str,
    owner_col: &str,
    slot_col: &str,
) -> DbResult<Vec<(String, String, String)>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {owner_col}, {slot_col}, value_json FROM {table}"
    ))?;
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
        ))
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::effective_entries::set_override;
    use crate::db::entries::{create_entry, set_handle, set_value};
    use crate::db::mention_token::{format_alias, format_entry};
    use crate::db::open::{create_group, create_project, open_group, open_project};
    use crate::db::project_slots::{create_project_slot, write_group_value};
    use crate::db::relations::{add_relation_alias_side, create_relation, list_alias_sources};
    use crate::db::types::{SlotKind, create_slot, create_type};
    use std::path::Path;

    struct Fixture {
        project: Connection,
        group_path: String,
        hero: String,
        ann: String,
        bob: String,
        kind: String,
        /// Group slot ids of 簡介 (LONG TEXT) and 全名 (TEXT) on the character type.
        long_slot: String,
        name_slot: String,
    }

    /// Group: Ann (`ann`) 師徒 Bob (`bob`), target-side values 徒弟甲, 徒弟乙. Ann's 簡介 is `@bob`.
    /// Project: Hero (`hero`), 簡介 `見 @ann`.
    fn fixture(dir: &Path) -> Fixture {
        let gpath = dir.join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let kind = create_type(&g, "角色", "#336699", "circle").unwrap().id;
        create_slot(&g, &kind, "全名", SlotKind::Text, false, true, None).unwrap();
        let long = create_slot(&g, &kind, "簡介", SlotKind::LongText, false, false, None).unwrap();
        let ann = create_entry(&g, &kind, Some("Ann")).unwrap().id;
        set_handle(&g, &ann, "ann").unwrap();
        let bob = create_entry(&g, &kind, Some("Bob")).unwrap().id;
        set_handle(&g, &bob, "bob").unwrap();
        let rel = create_relation(&g, &ann, &bob, "師徒").unwrap().id;
        add_relation_alias_side(&g, &rel, "target", "徒弟甲").unwrap();
        add_relation_alias_side(&g, &rel, "target", "徒弟乙").unwrap();
        let long_slot = long.id;
        let name_slot = slot_of(&g, &kind, "全名");
        set_value(&g, &ann, &long_slot, &json("@bob")).unwrap();
        drop(g);

        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (p, _) = open_project(&ppath).unwrap();
        let hero = create_entry(&p, &kind, Some("Hero")).unwrap().id;
        set_handle(&p, &hero, "hero").unwrap();
        set_value(&p, &hero, &long_slot, &json("見 @ann")).unwrap();
        Fixture {
            project: p,
            group_path: gpath.to_str().unwrap().to_string(),
            hero,
            ann,
            bob,
            kind,
            long_slot,
            name_slot,
        }
    }

    /// Id of the value with this text that `holder` derives.
    fn value_id(conn: &Connection, holder: &str, text: &str) -> String {
        list_alias_sources(conn, holder)
            .unwrap()
            .into_iter()
            .flat_map(|s| s.values)
            .find(|v| v.text == text)
            .unwrap()
            .id
    }

    fn slot_of(conn: &Connection, type_id: &str, name: &str) -> String {
        conn.query_row(
            "SELECT id FROM slots WHERE type_id = ?1 AND name = ?2",
            params![type_id, name],
            |r| r.get(0),
        )
        .unwrap()
    }

    fn json(text: &str) -> String {
        Value::String(text.into()).to_string()
    }

    fn unjson(stored: &str) -> String {
        serde_json::from_str(stored).unwrap()
    }

    fn stored(conn: &Connection, sql: &str) -> String {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn project_converts_own_values_and_sets_the_flag() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path());
        let report = upgrade_literal_mentions(&f.project).unwrap().unwrap();
        assert_eq!(
            report,
            UpgradeReport {
                scanned: 1,
                converted: 1
            }
        );
        let own = unjson(&stored(
            &f.project,
            &format!(
                "SELECT value_json FROM entry_values WHERE entry_id = '{}'",
                f.hero
            ),
        ));
        assert_eq!(own, format!("見 {}", format_entry(&f.ann)));
        assert_eq!(meta_get(&f.project, FLAG).unwrap().as_deref(), Some("1"));
    }

    #[test]
    fn second_run_is_a_cheap_no_op() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path());
        upgrade_literal_mentions(&f.project).unwrap();
        assert_eq!(upgrade_literal_mentions(&f.project).unwrap(), None);
    }

    #[test]
    fn legacy_alias_becomes_a_value_id_token() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path());
        set_value(&f.project, &f.hero, &f.long_slot, &json("@bob:師徒:ann:2")).unwrap();
        let second = value_id(&f.project, &f.bob, "徒弟乙");
        upgrade_literal_mentions(&f.project).unwrap();
        let got = unjson(&stored(
            &f.project,
            &format!(
                "SELECT value_json FROM entry_values WHERE entry_id = '{}'",
                f.hero
            ),
        ));
        assert_eq!(got, format_alias(&f.bob, &second));
    }

    #[test]
    fn legacy_alias_without_group_stays_literal() {
        let dir = tempfile::tempdir().unwrap();
        let ppath = dir.path().join("solo.db");
        drop(create_project(&ppath, "P", None).unwrap());
        let (p, _) = open_project(&ppath).unwrap();
        let kind = create_type(&p, "角色", "#336699", "circle").unwrap().id;
        let slot = create_slot(&p, &kind, "簡介", SlotKind::LongText, false, false, None)
            .unwrap()
            .id;
        let hero = create_entry(&p, &kind, Some("Hero")).unwrap().id;
        set_handle(&p, &hero, "hero").unwrap();
        set_value(&p, &hero, &slot, &json("@bob:師徒:ann:2")).unwrap();
        upgrade_literal_mentions(&p).unwrap().unwrap();
        assert_eq!(unjson(&value_of(&p, &hero, &slot)), "@bob:師徒:ann:2");
    }

    #[test]
    fn project_without_group_converts_own_entries_only() {
        let dir = tempfile::tempdir().unwrap();
        let ppath = dir.path().join("solo.db");
        drop(create_project(&ppath, "P", None).unwrap());
        let (p, _) = open_project(&ppath).unwrap();
        let kind = create_type(&p, "角色", "#336699", "circle").unwrap().id;
        let slot = create_slot(&p, &kind, "簡介", SlotKind::LongText, false, false, None)
            .unwrap()
            .id;
        let hero = create_entry(&p, &kind, Some("Hero")).unwrap().id;
        set_handle(&p, &hero, "hero").unwrap();
        set_value(&p, &hero, &slot, &json("@hero 與 @nobody")).unwrap();
        upgrade_literal_mentions(&p).unwrap().unwrap();
        assert_eq!(
            unjson(&value_of(&p, &hero, &slot)),
            format!("{} 與 @nobody", format_entry(&hero))
        );
        assert_eq!(meta_get(&p, FLAG).unwrap().as_deref(), Some("1"));
    }

    fn value_of(conn: &Connection, entry: &str, slot: &str) -> String {
        conn.query_row(
            "SELECT value_json FROM entry_values WHERE entry_id = ?1 AND slot_id = ?2",
            params![entry, slot],
            |r| r.get(0),
        )
        .unwrap()
    }

    #[test]
    fn unavailable_group_skips_and_leaves_the_flag_unset() {
        let dir = tempfile::tempdir().unwrap();
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some(("gid", "/no/such/group.db"))).unwrap());
        let (p, _) = open_project(&ppath).unwrap();
        assert_eq!(upgrade_literal_mentions(&p).unwrap(), None);
        assert_eq!(meta_get(&p, FLAG).unwrap(), None);
    }

    #[test]
    fn text_slots_are_not_touched() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path());
        set_value(&f.project, &f.hero, &f.name_slot, &json("@ann")).unwrap();
        upgrade_literal_mentions(&f.project).unwrap();
        assert_eq!(unjson(&value_of(&f.project, &f.hero, &f.name_slot)), "@ann");
    }

    #[test]
    fn group_values_in_project_slot_values_and_overrides_are_converted() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path());
        let slot = create_project_slot(
            &f.project,
            &f.kind,
            "注記",
            SlotKind::LongText,
            false,
            false,
            None,
        )
        .unwrap();
        write_group_value(&f.project, &f.ann, &slot.id, Some(&json("@hero"))).unwrap();
        set_override(&f.project, &f.bob, &f.long_slot, &json("@hero")).unwrap();
        upgrade_literal_mentions(&f.project).unwrap();
        assert_eq!(
            unjson(&stored(
                &f.project,
                &format!(
                    "SELECT value_json FROM project_slot_values WHERE group_entry_id = '{}'",
                    f.ann
                ),
            )),
            format_entry(&f.hero)
        );
        assert_eq!(
            unjson(&stored(
                &f.project,
                &format!(
                    "SELECT value_json FROM entry_value_overrides WHERE group_entry_id = '{}'",
                    f.bob
                ),
            )),
            format_entry(&f.hero)
        );
    }

    #[test]
    fn group_file_is_not_converted_from_a_project_window() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path());
        upgrade_literal_mentions(&f.project).unwrap();
        let g = open_group(Path::new(&f.group_path)).unwrap();
        let slot = f.long_slot.clone();
        assert_eq!(unjson(&value_of(&g, &f.ann, &slot)), "@bob");
        assert_eq!(meta_get(&g, FLAG).unwrap(), None);
    }

    #[test]
    fn group_window_converts_its_own_values_against_the_group_only() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path());
        let g = open_group(Path::new(&f.group_path)).unwrap();
        let slot = f.long_slot.clone();
        set_value(&g, &f.ann, &slot, &json("@bob 與 @hero")).unwrap();
        let report = upgrade_literal_mentions(&g).unwrap().unwrap();
        assert_eq!(report.converted, 1);
        assert_eq!(
            unjson(&value_of(&g, &f.ann, &slot)),
            format!("{} 與 @hero", format_entry(&f.bob))
        );
        assert_eq!(meta_get(&g, FLAG).unwrap().as_deref(), Some("1"));
    }
}
