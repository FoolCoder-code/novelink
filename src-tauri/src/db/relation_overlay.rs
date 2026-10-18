//! Inherited group entries. An inherited entry lets the project edit the group relations and
//! relation aliases it holds. Overlay rows are keyed by group ids and live in the project file.
//! The group file is never written.

use rusqlite::{Connection, OptionalExtension, params};

use super::effective_entries::{group_available, list_effective_relations};
use super::ids;
use super::open::{DbError, Result};
use super::relations::{
    ONE_WAY_SOURCE, Relation, RelationAlias, RelationOrigin, add_editable_relation_alias,
    check_side, clean, clean_kind, delete_editable_relation_alias, delete_relation,
    ensure_holds_aliases, relation_from_row, rename_editable_relation_alias,
    set_relation_aliases_enabled, set_relation_bidirectional, update_relation_kind,
};
use super::tx::begin_write;

const PROJECT_ONLY: &str =
    "需要已連結群組的專案 (project only: the project needs an attached group)";
const NOT_INHERITED: &str = "請先繼承此條目 (inherit an end first)";
const DUPLICATE_ALIAS: &str = "別名已存在 (alias already exists)";
const DUPLICATE_RELATION: &str = "此關係已存在 (this relation already exists)";

/// Group relations as the project sees them: kind and direction overrides applied, tombstones
/// dropped. Columns follow `RELATION_COLUMNS`. Callers add their own `WHERE` with `AND`.
pub(crate) const GROUP_RELATION_VIEW: &str = "SELECT r.id, r.source_entry_id, r.target_entry_id,
    COALESCE(o.kind, r.kind) AS kind, r.created_at,
    COALESCE(o.bidirectional, r.bidirectional) AS bidirectional,
    COALESCE(o.alias_disabled, r.alias_disabled) AS alias_disabled
  FROM grp.relations r LEFT JOIN main.relation_overrides o ON o.group_relation_id = r.id
  WHERE COALESCE(o.deleted, 0) = 0";

/// Refuses unless the project has an attached group. Group windows and plain projects land here.
fn ensure_project_with_group(conn: &Connection) -> Result<()> {
    if group_available(conn)? {
        return Ok(());
    }
    Err(DbError::Invalid(PROJECT_ONLY.into()))
}

fn ensure_group_entry(conn: &Connection, entry_id: &str) -> Result<()> {
    ensure_project_with_group(conn)?;
    let found: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM grp.entries WHERE id = ?1)",
        [entry_id],
        |r| r.get(0),
    )?;
    if found {
        return Ok(());
    }
    Err(DbError::NotFound(format!("group entry {entry_id}")))
}

/// True when the entry is inherited in this project. Always false without an attached group.
pub fn is_inherited(conn: &Connection, entry_id: &str) -> Result<bool> {
    if !group_available(conn)? {
        return Ok(false);
    }
    Ok(conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM main.inherited_entries WHERE group_entry_id = ?1)",
        [entry_id],
        |r| r.get(0),
    )?)
}

/// Marks a group entry inherited, so its group relations and aliases become editable. Idempotent.
pub fn inherit(conn: &Connection, entry_id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    ensure_group_entry(&tx, entry_id)?;
    tx.execute(
        "INSERT OR IGNORE INTO main.inherited_entries (group_entry_id) VALUES (?1)",
        [entry_id],
    )?;
    tx.commit()?;
    Ok(())
}

/// Project relations that touch the entry. A restore removes them along with the overlay.
fn own_relation_ids_touching(conn: &Connection, entry_id: &str) -> Result<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT id FROM main.relations WHERE source_entry_id = ?1 OR target_entry_id = ?1",
    )?;
    let rows = stmt.query_map([entry_id], |r| r.get(0))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// How many project relations a restore of the entry would remove.
pub fn restore_preview(conn: &Connection, entry_id: &str) -> Result<usize> {
    ensure_group_entry(conn, entry_id)?;
    Ok(own_relation_ids_touching(conn, entry_id)?.len())
}

/// Drops every overlay row tied to the entry. Relation rows are those touching it. Alias rows are
/// those whose holding side is its end. Project-added aliases on those sides go, so their tokens
/// render as missing and their mentions are unlinked. Project relations touching the entry go with
/// their aliases, and their mentions are unlinked. Group values are not touched.
pub fn restore(conn: &Connection, entry_id: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    ensure_group_entry(&tx, entry_id)?;
    for id in own_relation_ids_touching(&tx, entry_id)? {
        tx.execute(
            "UPDATE mentions SET alias_id = NULL WHERE alias_id IN (
               SELECT id FROM main.relation_aliases WHERE relation_id = ?1)",
            [&id],
        )?;
        tx.execute("DELETE FROM main.relation_aliases WHERE relation_id = ?1", [&id])?;
        tx.execute("DELETE FROM main.relations WHERE id = ?1", [&id])?;
    }
    let held = "(a.side = 'target' AND r.target_entry_id = ?1) OR (a.side = 'source' AND r.source_entry_id = ?1)";
    let added: Vec<String> = {
        let mut stmt = tx.prepare(&format!(
            "SELECT a.id FROM main.relation_alias_additions a
             JOIN grp.relations r ON r.id = a.group_relation_id WHERE {held}"
        ))?;
        let rows = stmt.query_map([entry_id], |r| r.get(0))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    for id in &added {
        tx.execute(
            "UPDATE mentions SET alias_id = NULL WHERE alias_id = ?1",
            [id],
        )?;
        tx.execute(
            "DELETE FROM main.relation_alias_additions WHERE id = ?1",
            [id],
        )?;
    }
    tx.execute(
        &format!(
            "DELETE FROM main.relation_alias_overrides WHERE group_alias_id IN (
               SELECT a.id FROM grp.relation_aliases a JOIN grp.relations r ON r.id = a.relation_id
               WHERE {held})"
        ),
        [entry_id],
    )?;
    tx.execute(
        "DELETE FROM main.relation_overrides WHERE group_relation_id IN (
           SELECT id FROM grp.relations WHERE source_entry_id = ?1 OR target_entry_id = ?1)",
        [entry_id],
    )?;
    tx.execute(
        "DELETE FROM main.inherited_entries WHERE group_entry_id = ?1",
        [entry_id],
    )?;
    tx.commit()?;
    Ok(())
}

/// Group relations touching the entry, with the overlay applied, oldest first.
pub fn group_relations_touching(conn: &Connection, entry_id: &str) -> Result<Vec<Relation>> {
    if !group_available(conn)? {
        return Ok(Vec::new());
    }
    let mut stmt = conn.prepare(&format!(
        "{GROUP_RELATION_VIEW} AND (r.source_entry_id = ?1 OR r.target_entry_id = ?1)
         ORDER BY r.created_at, r.id"
    ))?;
    let rows = stmt.query_map([entry_id], |r| {
        Ok(Relation {
            origin: RelationOrigin::Group,
            ..relation_from_row(r)?
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// One group relation with the overlay applied. `None` when it is absent or tombstoned.
pub fn group_relation(conn: &Connection, id: &str) -> Result<Option<Relation>> {
    if !group_available(conn)? {
        return Ok(None);
    }
    let found = conn
        .query_row(
            &format!("{GROUP_RELATION_VIEW} AND r.id = ?1"),
            [id],
            relation_from_row,
        )
        .optional()?;
    Ok(found.map(|r| Relation {
        origin: RelationOrigin::Group,
        ..r
    }))
}

/// Alias values of one side of a group relation: renamed group values, then project additions.
/// Tombstoned values are dropped. Ordered by sort, then id.
pub fn group_alias_values(
    conn: &Connection,
    relation_id: &str,
    side: &str,
) -> Result<Vec<RelationAlias>> {
    Ok(group_alias_rows(conn, relation_id)?
        .into_iter()
        .filter(|a| a.side == side)
        .collect())
}

/// Every alias value of a group relation, both sides, with the overlay applied.
pub fn group_alias_rows(conn: &Connection, relation_id: &str) -> Result<Vec<RelationAlias>> {
    let mut stmt = conn.prepare(
        "SELECT a.id, a.relation_id, COALESCE(o.text, a.text), a.sort, a.side
         FROM grp.relation_aliases a
         LEFT JOIN main.relation_alias_overrides o ON o.group_alias_id = a.id
         WHERE a.relation_id = ?1 AND COALESCE(o.deleted, 0) = 0
         UNION ALL
         SELECT id, group_relation_id, text, sort, side
         FROM main.relation_alias_additions WHERE group_relation_id = ?1
         ORDER BY 5, 4, 1",
    )?;
    let rows = stmt.query_map([relation_id], |r| {
        Ok(RelationAlias {
            id: r.get(0)?,
            relation_id: r.get(1)?,
            text: r.get(2)?,
            sort: r.get(3)?,
            side: r.get(4)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// Where a relation alias lives. Own rows are the project's, additions sit on a group relation,
/// and group rows are the group's.
enum AliasSite {
    Own,
    Addition(RelationAlias),
    Group(RelationAlias),
}

fn locate_alias(conn: &Connection, id: &str) -> Result<AliasSite> {
    let own: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM main.relation_aliases WHERE id = ?1)",
        [id],
        |r| r.get(0),
    )?;
    if own {
        return Ok(AliasSite::Own);
    }
    let row = |sql: &str| {
        conn.query_row(sql, [id], |r| {
            Ok(RelationAlias {
                id: r.get(0)?,
                relation_id: r.get(1)?,
                text: r.get(2)?,
                sort: r.get(3)?,
                side: r.get(4)?,
            })
        })
        .optional()
    };
    if let Some(added) = row(
        "SELECT id, group_relation_id, text, sort, side FROM main.relation_alias_additions WHERE id = ?1",
    )? {
        return Ok(AliasSite::Addition(added));
    }
    if let Some(group) =
        row("SELECT id, relation_id, text, sort, side FROM grp.relation_aliases WHERE id = ?1")?
    {
        return Ok(AliasSite::Group(group));
    }
    Err(DbError::NotFound(format!("relation alias {id}")))
}

/// The entry that holds a side's values: the target for `target`, the source for `source`.
fn holder_of<'a>(relation: &'a Relation, side: &str) -> &'a str {
    if side == "target" {
        &relation.target_entry_id
    } else {
        &relation.source_entry_id
    }
}

/// A group relation is read-only until one of its ends is inherited. It then reads as not found
/// to writers, as it did before inheritance existed.
fn ensure_relation_editable(conn: &Connection, relation: &Relation) -> Result<()> {
    if is_inherited(conn, &relation.source_entry_id)?
        || is_inherited(conn, &relation.target_entry_id)?
    {
        return Ok(());
    }
    Err(DbError::NotFound(format!(
        "{NOT_INHERITED}: relation {}",
        relation.id
    )))
}

fn ensure_side_editable(conn: &Connection, relation: &Relation, side: &str) -> Result<()> {
    if side == "source" && !relation.bidirectional {
        return Err(DbError::Invalid(ONE_WAY_SOURCE.into()));
    }
    if is_inherited(conn, holder_of(relation, side))? {
        return Ok(());
    }
    Err(DbError::NotFound(format!(
        "{NOT_INHERITED}: relation alias side {side}"
    )))
}

fn ensure_value_text_free(
    conn: &Connection,
    relation_id: &str,
    side: &str,
    text: &str,
    except_id: Option<&str>,
) -> Result<()> {
    let taken = group_alias_values(conn, relation_id, side)?
        .iter()
        .any(|a| a.text == text && Some(a.id.as_str()) != except_id);
    if taken {
        return Err(DbError::Invalid(format!("{DUPLICATE_ALIAS}: 「{text}」")));
    }
    Ok(())
}

/// Refuses a pair the effective data already holds, the way `relations` refuses own pairs.
fn ensure_pair_free(
    conn: &Connection,
    relation: &Relation,
    kind: &str,
    bidirectional: bool,
) -> Result<()> {
    let taken = list_effective_relations(conn, &relation.source_entry_id)?
        .iter()
        .any(|r| {
            r.id != relation.id
                && r.kind == kind
                && ((r.source_entry_id == relation.source_entry_id
                    && r.target_entry_id == relation.target_entry_id)
                    || (r.source_entry_id == relation.target_entry_id
                        && r.target_entry_id == relation.source_entry_id
                        && (r.bidirectional || bidirectional)))
        });
    if taken {
        return Err(DbError::Invalid(DUPLICATE_RELATION.into()));
    }
    Ok(())
}

fn own_relation(conn: &Connection, id: &str) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM main.relations WHERE id = ?1)",
        [id],
        |r| r.get(0),
    )?)
}

/// The effective group relation a write targets, or `NotFound`.
fn editable_group_relation(conn: &Connection, id: &str) -> Result<Relation> {
    ensure_project_with_group(conn)?;
    let relation =
        group_relation(conn, id)?.ok_or_else(|| DbError::NotFound(format!("relation {id}")))?;
    ensure_relation_editable(conn, &relation)?;
    Ok(relation)
}

/// Changes a relation's kind. Own relations go to the project's table, group relations to the overlay.
pub fn update_kind(conn: &Connection, id: &str, kind: &str) -> Result<Relation> {
    if own_relation(conn, id)? {
        return update_relation_kind(conn, id, kind);
    }
    let kind = clean_kind(kind)?;
    let tx = begin_write(conn)?;
    let current = editable_group_relation(&tx, id)?;
    ensure_pair_free(&tx, &current, &kind, current.bidirectional)?;
    tx.execute(
        "INSERT INTO main.relation_overrides (group_relation_id, kind) VALUES (?1, ?2)
         ON CONFLICT(group_relation_id) DO UPDATE SET kind = excluded.kind",
        params![id, kind],
    )?;
    let updated =
        group_relation(&tx, id)?.ok_or_else(|| DbError::NotFound(format!("relation {id}")))?;
    tx.commit()?;
    Ok(updated)
}

/// Switches a relation between directed and two-way. Group relations use the overlay.
pub fn set_bidirectional(conn: &Connection, id: &str, bidirectional: bool) -> Result<Relation> {
    if own_relation(conn, id)? {
        return set_relation_bidirectional(conn, id, bidirectional);
    }
    let tx = begin_write(conn)?;
    let current = editable_group_relation(&tx, id)?;
    if bidirectional {
        ensure_pair_free(&tx, &current, &current.kind, true)?;
    }
    tx.execute(
        "INSERT INTO main.relation_overrides (group_relation_id, bidirectional) VALUES (?1, ?2)
         ON CONFLICT(group_relation_id) DO UPDATE SET bidirectional = excluded.bidirectional",
        params![id, bidirectional],
    )?;
    let updated =
        group_relation(&tx, id)?.ok_or_else(|| DbError::NotFound(format!("relation {id}")))?;
    tx.commit()?;
    Ok(updated)
}

/// Shows or hides a relation's alias values. Only the end that holds them may switch them. Own
/// relations change their row. A group relation gets an overlay value, so the group file keeps its own.
pub fn set_aliases_enabled(
    conn: &Connection,
    entry_id: &str,
    id: &str,
    enabled: bool,
) -> Result<Relation> {
    if own_relation(conn, id)? {
        return set_relation_aliases_enabled(conn, entry_id, id, enabled);
    }
    let tx = begin_write(conn)?;
    ensure_holds_aliases(&editable_group_relation(&tx, id)?, entry_id)?;
    tx.execute(
        "INSERT INTO main.relation_overrides (group_relation_id, alias_disabled) VALUES (?1, ?2)
         ON CONFLICT(group_relation_id) DO UPDATE SET alias_disabled = excluded.alias_disabled",
        params![id, !enabled],
    )?;
    let updated =
        group_relation(&tx, id)?.ok_or_else(|| DbError::NotFound(format!("relation {id}")))?;
    tx.commit()?;
    Ok(updated)
}

/// Deletes a relation. A group relation is tombstoned in the overlay, so it disappears from both ends.
pub fn delete(conn: &Connection, id: &str) -> Result<()> {
    if own_relation(conn, id)? {
        return delete_relation(conn, id);
    }
    let tx = begin_write(conn)?;
    editable_group_relation(&tx, id)?;
    tx.execute(
        "INSERT INTO main.relation_overrides (group_relation_id, deleted) VALUES (?1, 1)
         ON CONFLICT(group_relation_id) DO UPDATE SET deleted = 1",
        [id],
    )?;
    tx.commit()?;
    Ok(())
}

/// Appends a value to one side of a relation. Group relations get a project addition with its own id.
pub fn add_alias(
    conn: &Connection,
    relation_id: &str,
    side: &str,
    text: &str,
) -> Result<RelationAlias> {
    if own_relation(conn, relation_id)? {
        return add_editable_relation_alias(conn, relation_id, side, text);
    }
    check_side(side)?;
    let text = clean(text, "alias")?;
    let tx = begin_write(conn)?;
    let relation = editable_group_relation(&tx, relation_id)?;
    ensure_side_editable(&tx, &relation, side)?;
    ensure_value_text_free(&tx, relation_id, side, &text, None)?;
    let sort = group_alias_values(&tx, relation_id, side)?
        .iter()
        .map(|a| a.sort + 1)
        .max()
        .unwrap_or(0);
    let alias = RelationAlias {
        id: ids::new_id(),
        relation_id: relation_id.to_string(),
        text,
        sort,
        side: side.to_string(),
    };
    tx.execute(
        "INSERT INTO main.relation_alias_additions (id, group_relation_id, side, text, sort)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            alias.id,
            alias.relation_id,
            alias.side,
            alias.text,
            alias.sort
        ],
    )?;
    tx.commit()?;
    Ok(alias)
}

/// Renames a value. Own values and additions keep their rows; group values get an overlay text.
pub fn rename_alias(conn: &Connection, id: &str, text: &str) -> Result<RelationAlias> {
    match locate_alias(conn, id)? {
        AliasSite::Own => rename_editable_relation_alias(conn, id, text),
        AliasSite::Addition(added) => {
            let text = clean(text, "alias")?;
            let tx = begin_write(conn)?;
            let relation = editable_group_relation(&tx, &added.relation_id)?;
            ensure_side_editable(&tx, &relation, &added.side)?;
            ensure_value_text_free(&tx, &added.relation_id, &added.side, &text, Some(id))?;
            tx.execute(
                "UPDATE main.relation_alias_additions SET text = ?2 WHERE id = ?1",
                params![id, text],
            )?;
            tx.commit()?;
            Ok(RelationAlias { text, ..added })
        }
        AliasSite::Group(group) => {
            let text = clean(text, "alias")?;
            let tx = begin_write(conn)?;
            let relation = editable_group_relation(&tx, &group.relation_id)?;
            ensure_side_editable(&tx, &relation, &group.side)?;
            ensure_value_text_free(&tx, &group.relation_id, &group.side, &text, Some(id))?;
            tx.execute(
                "INSERT INTO main.relation_alias_overrides (group_alias_id, text) VALUES (?1, ?2)
                 ON CONFLICT(group_alias_id) DO UPDATE SET text = excluded.text",
                params![id, text],
            )?;
            tx.commit()?;
            Ok(RelationAlias { text, ..group })
        }
    }
}

/// Deletes a value. Group values are tombstoned, additions are removed.
pub fn delete_alias(conn: &Connection, id: &str) -> Result<()> {
    match locate_alias(conn, id)? {
        AliasSite::Own => delete_editable_relation_alias(conn, id),
        AliasSite::Addition(added) => {
            let tx = begin_write(conn)?;
            let relation = editable_group_relation(&tx, &added.relation_id)?;
            ensure_side_editable(&tx, &relation, &added.side)?;
            tx.execute(
                "DELETE FROM main.relation_alias_additions WHERE id = ?1",
                [id],
            )?;
            tx.commit()?;
            Ok(())
        }
        AliasSite::Group(group) => {
            let tx = begin_write(conn)?;
            let relation = editable_group_relation(&tx, &group.relation_id)?;
            ensure_side_editable(&tx, &relation, &group.side)?;
            tx.execute(
                "INSERT INTO main.relation_alias_overrides (group_alias_id, deleted) VALUES (?1, 1)
                 ON CONFLICT(group_alias_id) DO UPDATE SET deleted = 1",
                [id],
            )?;
            tx.commit()?;
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::effective_entries::{alias_options, list_effective_relation_aliases};
    use crate::db::entries::create_entry;
    use crate::db::open::{create_group, create_project, meta_get, open_group, open_project};
    use crate::db::relations::{
        add_relation_alias_side, create_relation, create_relation_with, list_alias_sources,
        list_relation_kinds,
    };
    use std::path::{Path, PathBuf};

    /// Group: Ann, Bob, Carol. Ann→Bob 師徒 with target alias 徒弟甲. Bob–Carol two-way 友 with 舊友.
    fn seeded_group(dir: &Path) -> (PathBuf, String, String, String) {
        let path = dir.join("g.db");
        let g = create_group(&path, "G").unwrap();
        g.execute_batch("INSERT INTO entry_types (id, name, color, shape, sort) VALUES ('person', 'Person', '#fff', 'circle', 0);")
            .unwrap();
        let ann = create_entry(&g, "person", Some("Ann")).unwrap().id;
        let bob = create_entry(&g, "person", Some("Bob")).unwrap().id;
        let carol = create_entry(&g, "person", Some("Carol")).unwrap().id;
        let master = create_relation(&g, &ann, &bob, "師徒").unwrap();
        add_relation_alias_side(&g, &master.id, "target", "徒弟甲").unwrap();
        let friend = create_relation_with(&g, &bob, &carol, "友", true).unwrap();
        add_relation_alias_side(&g, &friend.id, "target", "舊友").unwrap();
        drop(g);
        (path, ann, bob, carol)
    }

    fn attached(dir: &Path, gpath: &Path) -> Connection {
        let gid = meta_get(&open_group(gpath).unwrap(), "id")
            .unwrap()
            .unwrap();
        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", Some((gid.as_str(), gpath.to_str().unwrap()))).unwrap());
        open_project(&ppath).unwrap().0
    }

    fn group_relation_id(conn: &Connection, kind: &str) -> String {
        conn.query_row(
            "SELECT id FROM grp.relations WHERE kind = ?1",
            [kind],
            |r| r.get(0),
        )
        .unwrap()
    }

    fn group_alias_id(conn: &Connection, text: &str) -> String {
        conn.query_row(
            "SELECT id FROM grp.relation_aliases WHERE text = ?1",
            [text],
            |r| r.get(0),
        )
        .unwrap()
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    fn texts(conn: &Connection, entry: &str) -> Vec<String> {
        list_alias_sources(conn, entry)
            .unwrap()
            .into_iter()
            .flat_map(|s| s.values.into_iter().map(|v| v.text))
            .collect()
    }

    #[test]
    fn inherit_is_idempotent_and_marks_the_entry() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, ann, _, _) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        assert!(!is_inherited(&conn, &ann).unwrap());
        inherit(&conn, &ann).unwrap();
        inherit(&conn, &ann).unwrap();
        assert!(is_inherited(&conn, &ann).unwrap());
        assert_eq!(
            count(&conn, "SELECT count(*) FROM main.inherited_entries"),
            1
        );
    }

    #[test]
    fn refusals_for_non_group_entries_and_plain_projects() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, _, _, _) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        assert!(inherit(&conn, "nobody").is_err());
        assert!(restore(&conn, "nobody").is_err());
        let plain = create_project(&dir.path().join("plain.db"), "X", None).unwrap();
        assert!(matches!(inherit(&plain, "x"), Err(DbError::Invalid(_))));
        assert!(!is_inherited(&plain, "x").unwrap());
        let group = open_group(&gpath).unwrap();
        let ann: String = group
            .query_row("SELECT id FROM entries LIMIT 1", [], |r| r.get(0))
            .unwrap();
        assert!(matches!(inherit(&group, &ann), Err(DbError::Invalid(_))));
        assert!(matches!(restore(&group, &ann), Err(DbError::Invalid(_))));
    }

    #[test]
    fn edits_need_an_inherited_endpoint_and_show_everywhere() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, ann, _, _) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        let master = group_relation_id(&conn, "師徒");
        assert!(matches!(
            update_kind(&conn, &master, "弟子"),
            Err(DbError::NotFound(_))
        ));
        inherit(&conn, &ann).unwrap();
        update_kind(&conn, &master, "弟子").unwrap();
        assert_eq!(
            list_effective_relations(&conn, &ann).unwrap()[0].kind,
            "弟子"
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM grp.relations WHERE kind = '弟子'"
            ),
            0
        );
        let kinds = list_relation_kinds(&conn, true).unwrap();
        assert!(kinds.contains(&"弟子".to_string()));
        assert!(!kinds.contains(&"師徒".to_string()));
    }

    #[test]
    fn direction_flip_is_refused_when_the_reverse_pair_exists() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, ann, bob, _) = seeded_group(dir.path());
        {
            let g = open_group(&gpath).unwrap();
            create_relation(&g, &bob, &ann, "師徒").unwrap();
        }
        let conn = attached(dir.path(), &gpath);
        inherit(&conn, &bob).unwrap();
        let forward: String = conn
            .query_row(
                "SELECT id FROM grp.relations WHERE source_entry_id = ?1 AND kind = '師徒'",
                [&ann],
                |r| r.get(0),
            )
            .unwrap();
        assert!(matches!(
            set_bidirectional(&conn, &forward, true),
            Err(DbError::Invalid(_))
        ));
        assert!(set_bidirectional(&conn, &group_relation_id(&conn, "友"), false).is_ok());
    }

    #[test]
    fn group_alias_rename_delete_and_add_follow_the_holder() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, _, bob, _) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        let apprentice = group_alias_id(&conn, "徒弟甲");
        assert!(rename_alias(&conn, &apprentice, "徒弟").is_err());
        inherit(&conn, &bob).unwrap();
        rename_alias(&conn, &apprentice, "徒弟改").unwrap();
        assert_eq!(texts(&conn, &bob), ["徒弟改"]);
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM grp.relation_aliases WHERE text = '徒弟甲'"
            ),
            1
        );
        let master = group_relation_id(&conn, "師徒");
        let added = add_alias(&conn, &master, "target", "門人").unwrap();
        assert_eq!(texts(&conn, &bob), ["徒弟改", "門人"]);
        assert!(add_alias(&conn, &master, "target", "徒弟改").is_err());
        assert!(add_alias(&conn, &master, "source", "師父").is_err());
        delete_alias(&conn, &apprentice).unwrap();
        delete_alias(&conn, &added.id).unwrap();
        assert!(texts(&conn, &bob).is_empty());
        assert!(
            list_effective_relation_aliases(&conn, &master)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn overlay_values_reach_alias_options() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, _, _, carol) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        inherit(&conn, &carol).unwrap();
        let texts_of = |conn: &Connection| -> Vec<String> {
            alias_options(conn, &carol)
                .unwrap()
                .into_iter()
                .map(|a| a.text)
                .collect()
        };
        assert!(texts_of(&conn).contains(&"舊友".to_string()));
        rename_alias(&conn, &group_alias_id(&conn, "舊友"), "老友甲").unwrap();
        let after = texts_of(&conn);
        assert!(after.contains(&"老友甲".to_string()));
        assert!(!after.contains(&"舊友".to_string()));
    }

    #[test]
    fn deleting_an_inherited_relation_hides_it_from_both_ends() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, ann, bob, _) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        inherit(&conn, &ann).unwrap();
        delete(&conn, &group_relation_id(&conn, "師徒")).unwrap();
        assert!(list_effective_relations(&conn, &ann).unwrap().is_empty());
        assert!(
            list_effective_relations(&conn, &bob)
                .unwrap()
                .iter()
                .all(|r| r.kind != "師徒")
        );
        assert_eq!(count(&conn, "SELECT count(*) FROM grp.relations"), 2);
    }

    #[test]
    fn restore_drops_overlay_unlinks_additions_and_keeps_group_values() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, _, bob, _) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        inherit(&conn, &bob).unwrap();
        let master = group_relation_id(&conn, "師徒");
        let added = add_alias(&conn, &master, "target", "門人").unwrap();
        let apprentice = group_alias_id(&conn, "徒弟甲");
        rename_alias(&conn, &apprentice, "徒弟改").unwrap();
        conn.execute_batch(&format!(
            "INSERT INTO manuscript_nodes (id, kind, title) VALUES ('sc1', 'scene', 'S');
             INSERT INTO mentions (id, scene_id, entry_id, alias_id, position)
               VALUES ('m1', 'sc1', '{bob}', '{}', 0), ('m2', 'sc1', '{bob}', '{apprentice}', 1);",
            added.id
        ))
        .unwrap();
        restore(&conn, &bob).unwrap();
        assert!(!is_inherited(&conn, &bob).unwrap());
        assert_eq!(texts(&conn, &bob), ["徒弟甲"]);
        assert_eq!(
            count(&conn, "SELECT count(*) FROM main.relation_alias_additions"),
            0
        );
        assert_eq!(
            count(&conn, "SELECT count(*) FROM main.relation_alias_overrides"),
            0
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM main.mentions WHERE alias_id IS NULL"
            ),
            1
        );
        assert_eq!(
            count(
                &conn,
                "SELECT count(*) FROM main.mentions WHERE alias_id IS NOT NULL"
            ),
            1
        );
        restore(&conn, &bob).unwrap();
    }

    #[test]
    fn group_relation_writes_never_touch_the_group_file() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, ann, _, _) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        inherit(&conn, &ann).unwrap();
        let rel = group_relation_id(&conn, "師徒");
        update_kind(&conn, &rel, "弟子").unwrap();
        delete(&conn, &rel).unwrap();
        let g = open_group(&gpath).unwrap();
        assert_eq!(
            count(&g, "SELECT count(*) FROM relations WHERE kind = '師徒'"),
            1
        );
    }

    #[test]
    fn moving_an_inherited_entry_to_the_project_folds_the_overlay() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, _, bob, _) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        inherit(&conn, &bob).unwrap();
        let apprentice = group_alias_id(&conn, "徒弟甲");
        rename_alias(&conn, &apprentice, "徒弟改").unwrap();
        let added = add_alias(&conn, &group_relation_id(&conn, "師徒"), "target", "門人").unwrap();
        let group = open_group(&gpath).unwrap();
        crate::db::entry_move::move_to_project(&conn, &group, &bob).unwrap();
        assert!(!is_inherited(&conn, &bob).unwrap());
        assert_eq!(
            count(
                &conn,
                &format!(
                    "SELECT count(*) FROM main.relation_aliases WHERE id = '{apprentice}' AND text = '徒弟改'"
                )
            ),
            1
        );
        assert_eq!(
            count(
                &conn,
                &format!(
                    "SELECT count(*) FROM main.relation_aliases WHERE id = '{}' AND text = '門人'",
                    added.id
                )
            ),
            1
        );
        assert_eq!(
            count(&conn, "SELECT count(*) FROM main.relation_alias_overrides"),
            0
        );
        assert_eq!(
            count(&conn, "SELECT count(*) FROM main.relation_alias_additions"),
            0
        );
    }
    #[test]
    fn alias_switch_needs_an_inherited_end_and_leaves_the_group_file() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, ann, bob, _) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        let id = group_relation_id(&conn, "師徒");
        assert!(matches!(
            set_aliases_enabled(&conn, &bob, &id, false),
            Err(DbError::NotFound(m)) if m.contains("請先繼承此條目")
        ));
        inherit(&conn, &ann).unwrap();
        assert!(!set_aliases_enabled(&conn, &bob, &id, false).unwrap().aliases_enabled);
        assert!(set_aliases_enabled(&conn, &bob, &id, true).unwrap().aliases_enabled);
        assert_eq!(
            count(&conn, "SELECT count(*) FROM grp.relations WHERE alias_disabled = 1"),
            0
        );
    }

    #[test]
    fn alias_switch_is_refused_from_the_end_that_holds_no_aliases() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, ann, bob, carol) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        inherit(&conn, &ann).unwrap();
        inherit(&conn, &bob).unwrap();
        let master = group_relation_id(&conn, "師徒");
        assert!(matches!(
            set_aliases_enabled(&conn, &ann, &master, false),
            Err(DbError::Invalid(_))
        ));
        assert!(!set_aliases_enabled(&conn, &bob, &master, false).unwrap().aliases_enabled);
        let friend = group_relation_id(&conn, "友");
        assert!(!set_aliases_enabled(&conn, &carol, &friend, false).unwrap().aliases_enabled);
        let own = create_relation(&conn, &bob, &carol, "同事").unwrap();
        assert!(matches!(
            set_aliases_enabled(&conn, &bob, &own.id, false),
            Err(DbError::Invalid(_))
        ));
        assert!(!set_aliases_enabled(&conn, &carol, &own.id, false).unwrap().aliases_enabled);
        assert!(matches!(
            set_aliases_enabled(&conn, &ann, "nope", false),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn restore_removes_own_relations_that_touch_the_entry() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, ann, bob, carol) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        inherit(&conn, &bob).unwrap();
        let own = create_relation(&conn, &bob, &carol, "同事").unwrap();
        let alias = add_relation_alias_side(&conn, &own.id, "target", "同僚").unwrap();
        let other = create_relation(&conn, &ann, &carol, "同門").unwrap();
        conn.execute_batch(&format!(
            "INSERT INTO manuscript_nodes (id, kind, title) VALUES ('sc1', 'scene', 'S');
             INSERT INTO mentions (id, scene_id, entry_id, alias_id, position)
               VALUES ('m1', 'sc1', '{bob}', '{}', 0);",
            alias.id
        ))
        .unwrap();
        assert_eq!(restore_preview(&conn, &bob).unwrap(), 1);
        restore(&conn, &bob).unwrap();
        assert_eq!(
            count(&conn, &format!("SELECT count(*) FROM main.relations WHERE id = '{}'", own.id)),
            0
        );
        assert_eq!(
            count(&conn, &format!("SELECT count(*) FROM main.relation_aliases WHERE relation_id = '{}'", own.id)),
            0
        );
        assert_eq!(
            count(&conn, &format!("SELECT count(*) FROM main.relations WHERE id = '{}'", other.id)),
            1
        );
        assert_eq!(count(&conn, "SELECT count(*) FROM main.mentions WHERE alias_id IS NULL"), 1);
        assert_eq!(count(&conn, "SELECT count(*) FROM grp.relations"), 2);
        assert_eq!(restore_preview(&conn, &bob).unwrap(), 0);
    }

    #[test]
    fn restore_preview_counts_own_relations_and_needs_a_group_entry() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, _, bob, carol) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        inherit(&conn, &bob).unwrap();
        assert_eq!(restore_preview(&conn, &bob).unwrap(), 0);
        create_relation(&conn, &bob, &carol, "同事").unwrap();
        create_relation(&conn, &carol, &bob, "同學").unwrap();
        assert_eq!(restore_preview(&conn, &bob).unwrap(), 2);
        assert!(matches!(restore_preview(&conn, "nobody"), Err(DbError::NotFound(_))));
    }

    #[test]
    fn disabled_group_relation_leaves_alias_options_but_stays_derived() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, ann, bob, _) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        inherit(&conn, &bob).unwrap();
        let id = group_relation_id(&conn, "師徒");
        assert!(alias_options(&conn, &bob).unwrap().iter().any(|o| o.text == "徒弟甲"));
        set_aliases_enabled(&conn, &bob, &id, false).unwrap();
        assert!(!alias_options(&conn, &bob).unwrap().iter().any(|o| o.text == "徒弟甲"));
        let derived = crate::db::relations::list_derived_aliases(&conn, &bob).unwrap();
        let held: Vec<_> = derived
            .iter()
            .filter(|a| a.values.iter().any(|v| v.text == "徒弟甲"))
            .collect();
        assert_eq!(held.len(), 1);
        assert!(!held[0].aliases_enabled);
        assert!(texts(&conn, &bob).contains(&"徒弟甲".to_string()));
        assert!(texts(&conn, &ann).is_empty());
    }

    #[test]
    fn alias_switch_reads_the_group_value_until_the_project_overrides_it() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, ann, _, _) = seeded_group(dir.path());
        open_group(&gpath)
            .unwrap()
            .execute_batch("UPDATE relations SET alias_disabled = 1 WHERE kind = '師徒'")
            .unwrap();
        let conn = attached(dir.path(), &gpath);
        inherit(&conn, &ann).unwrap();
        let id = group_relation_id(&conn, "師徒");
        assert!(!group_relation(&conn, &id).unwrap().unwrap().aliases_enabled);
        conn.execute(
            "INSERT INTO main.relation_overrides (group_relation_id, alias_disabled) VALUES (?1, 0)",
            [&id],
        )
        .unwrap();
        assert!(group_relation(&conn, &id).unwrap().unwrap().aliases_enabled);
    }

    #[test]
    fn move_preview_skips_tombstoned_relations() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, ann, _, _) = seeded_group(dir.path());
        let conn = attached(dir.path(), &gpath);
        assert_eq!(
            crate::db::entry_move::preview(&conn, &ann)
                .unwrap()
                .relations_moved,
            1
        );
        inherit(&conn, &ann).unwrap();
        delete(&conn, &group_relation_id(&conn, "師徒")).unwrap();
        assert_eq!(
            crate::db::entry_move::preview(&conn, &ann)
                .unwrap()
                .relations_moved,
            0
        );
    }
}
