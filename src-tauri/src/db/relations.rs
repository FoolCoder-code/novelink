//! Relations and relation aliases.

use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use super::ids;
use super::open::{DbError, Result};
use super::tx::begin_write;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Relation {
    pub id: String,
    pub source_entry_id: String,
    pub target_entry_id: String,
    pub kind: String,
    pub created_at: i64,
    /// A two-way relation joins its entries in both directions. The pair counts as unordered.
    pub bidirectional: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationAlias {
    pub id: String,
    pub relation_id: String,
    pub text: String,
    pub sort: i64,
    /// `source` names the source end. `target` names the target end of a two-way relation.
    pub side: String,
}

pub(super) const RELATION_COLUMNS: &str =
    "id, source_entry_id, target_entry_id, kind, created_at, bidirectional";
const ALIAS_COLUMNS: &str = "id, relation_id, text, sort, side";
const DUPLICATE: &str = "此關係已存在 (this relation already exists)";

pub(super) fn relation_from_row(row: &Row) -> rusqlite::Result<Relation> {
    Ok(Relation {
        id: row.get(0)?,
        source_entry_id: row.get(1)?,
        target_entry_id: row.get(2)?,
        kind: row.get(3)?,
        created_at: row.get(4)?,
        bidirectional: row.get(5)?,
    })
}

fn alias_from_row(row: &Row) -> rusqlite::Result<RelationAlias> {
    Ok(RelationAlias {
        id: row.get(0)?,
        relation_id: row.get(1)?,
        text: row.get(2)?,
        sort: row.get(3)?,
        side: row.get(4)?,
    })
}

fn clean(value: &str, what: &str) -> Result<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(DbError::Invalid(format!("{what} must not be empty")));
    }
    Ok(trimmed.to_string())
}

/// True when a relation of `kind` already joins the two entries in the same direction, or in the
/// reverse direction while either side is two-way. `except_id` skips the relation being changed.
fn pair_taken(
    conn: &Connection,
    source: &str,
    target: &str,
    kind: &str,
    bidirectional: bool,
    except_id: Option<&str>,
) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS (
           SELECT 1 FROM relations
           WHERE id IS NOT ?5 AND kind = ?3 AND (
             (source_entry_id = ?1 AND target_entry_id = ?2)
             OR (source_entry_id = ?2 AND target_entry_id = ?1 AND (bidirectional = 1 OR ?4 = 1))
           )
         )",
        params![source, target, kind, bidirectional, except_id],
        |r| r.get(0),
    )?)
}

pub fn create_relation(
    conn: &Connection,
    source_entry_id: &str,
    target_entry_id: &str,
    kind: &str,
) -> Result<Relation> {
    create_relation_with(conn, source_entry_id, target_entry_id, kind, false)
}

pub fn create_relation_with(
    conn: &Connection,
    source_entry_id: &str,
    target_entry_id: &str,
    kind: &str,
    bidirectional: bool,
) -> Result<Relation> {
    let kind = clean(kind, "kind")?;
    if source_entry_id == target_entry_id {
        return Err(DbError::Invalid(
            "a relation must connect two different entries".into(),
        ));
    }
    let tx = begin_write(conn)?;
    if pair_taken(
        &tx,
        source_entry_id,
        target_entry_id,
        &kind,
        bidirectional,
        None,
    )? {
        return Err(DbError::Invalid(DUPLICATE.into()));
    }
    let relation = Relation {
        id: ids::new_id(),
        source_entry_id: source_entry_id.to_string(),
        target_entry_id: target_entry_id.to_string(),
        kind,
        created_at: ids::now_ms(),
        bidirectional,
    };
    tx.execute(
        "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at, bidirectional)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            relation.id,
            relation.source_entry_id,
            relation.target_entry_id,
            relation.kind,
            relation.created_at,
            relation.bidirectional
        ],
    )?;
    tx.commit()?;
    Ok(relation)
}

/// Switches a relation between directed and two-way. Its aliases are kept either way.
pub fn set_relation_bidirectional(
    conn: &Connection,
    id: &str,
    bidirectional: bool,
) -> Result<Relation> {
    let tx = begin_write(conn)?;
    let current = get_relation(&tx, id)?;
    if bidirectional
        && pair_taken(
            &tx,
            &current.source_entry_id,
            &current.target_entry_id,
            &current.kind,
            true,
            Some(id),
        )?
    {
        return Err(DbError::Invalid(DUPLICATE.into()));
    }
    tx.execute(
        "UPDATE relations SET bidirectional = ?2 WHERE id = ?1",
        params![id, bidirectional],
    )?;
    let updated = get_relation(&tx, id)?;
    tx.commit()?;
    Ok(updated)
}

pub fn get_relation(conn: &Connection, id: &str) -> Result<Relation> {
    conn.query_row(
        &format!("SELECT {RELATION_COLUMNS} FROM relations WHERE id = ?1"),
        [id],
        relation_from_row,
    )
    .optional()?
    .ok_or_else(|| DbError::NotFound(format!("relation {id}")))
}

/// Relations where the entry is either the source or the target, oldest first.
pub fn list_relations_for_entry(conn: &Connection, entry_id: &str) -> Result<Vec<Relation>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {RELATION_COLUMNS} FROM relations
         WHERE source_entry_id = ?1 OR target_entry_id = ?1
         ORDER BY created_at, id"
    ))?;
    let rows = stmt.query_map([entry_id], relation_from_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub fn update_relation_kind(conn: &Connection, id: &str, kind: &str) -> Result<Relation> {
    let kind = clean(kind, "kind")?;
    let tx = begin_write(conn)?;
    let current = get_relation(&tx, id)?;
    if pair_taken(
        &tx,
        &current.source_entry_id,
        &current.target_entry_id,
        &kind,
        current.bidirectional,
        Some(id),
    )? {
        return Err(DbError::Invalid(DUPLICATE.into()));
    }
    tx.execute(
        "UPDATE relations SET kind = ?2 WHERE id = ?1",
        params![id, kind],
    )?;
    let updated = get_relation(&tx, id)?;
    tx.commit()?;
    Ok(updated)
}

/// Deletes the relation; its aliases go with it.
pub fn delete_relation(conn: &Connection, id: &str) -> Result<()> {
    if conn.execute("DELETE FROM relations WHERE id = ?1", [id])? == 0 {
        return Err(DbError::NotFound(format!("relation {id}")));
    }
    Ok(())
}

/// Appends an alias to a relation. The text must be unique within that relation.
pub fn add_relation_alias(
    conn: &Connection,
    relation_id: &str,
    text: &str,
) -> Result<RelationAlias> {
    let text = clean(text, "alias")?;
    get_relation(conn, relation_id)?;
    ensure_alias_text_free(conn, relation_id, &text, None)?;
    let alias = RelationAlias {
        id: ids::new_id(),
        relation_id: relation_id.to_string(),
        text,
        sort: conn.query_row(
            "SELECT COALESCE(MAX(sort) + 1, 0) FROM relation_aliases WHERE relation_id = ?1",
            [relation_id],
            |r| r.get(0),
        )?,
        side: "source".into(),
    };
    conn.execute(
        "INSERT INTO relation_aliases (id, relation_id, text, sort, side) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![alias.id, alias.relation_id, alias.text, alias.sort, alias.side],
    )?;
    Ok(alias)
}

pub fn list_relation_aliases(conn: &Connection, relation_id: &str) -> Result<Vec<RelationAlias>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {ALIAS_COLUMNS} FROM relation_aliases WHERE relation_id = ?1 ORDER BY sort, id"
    ))?;
    let rows = stmt.query_map([relation_id], alias_from_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub fn rename_relation_alias(conn: &Connection, id: &str, text: &str) -> Result<RelationAlias> {
    let text = clean(text, "alias")?;
    let current = get_relation_alias(conn, id)?;
    ensure_alias_text_free(conn, &current.relation_id, &text, Some(id))?;
    conn.execute(
        "UPDATE relation_aliases SET text = ?2 WHERE id = ?1",
        params![id, text],
    )?;
    get_relation_alias(conn, id)
}

pub fn delete_relation_alias(conn: &Connection, id: &str) -> Result<()> {
    if conn.execute("DELETE FROM relation_aliases WHERE id = ?1", [id])? == 0 {
        return Err(DbError::NotFound(format!("relation alias {id}")));
    }
    Ok(())
}

/// Every alias of a relation where `entry_id` is the source. Used by the alias picker.
pub fn list_alias_options_for_entry(
    conn: &Connection,
    entry_id: &str,
) -> Result<Vec<RelationAlias>> {
    let mut stmt = conn.prepare(
        "SELECT a.id, a.relation_id, a.text, a.sort, a.side
         FROM relation_aliases a
         JOIN relations r ON r.id = a.relation_id
         WHERE r.source_entry_id = ?1
         ORDER BY r.created_at, r.id, a.sort, a.id",
    )?;
    let rows = stmt.query_map([entry_id], alias_from_row)?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn get_relation_alias(conn: &Connection, id: &str) -> Result<RelationAlias> {
    conn.query_row(
        &format!("SELECT {ALIAS_COLUMNS} FROM relation_aliases WHERE id = ?1"),
        [id],
        alias_from_row,
    )
    .optional()?
    .ok_or_else(|| DbError::NotFound(format!("relation alias {id}")))
}

fn ensure_alias_text_free(
    conn: &Connection,
    relation_id: &str,
    text: &str,
    except_id: Option<&str>,
) -> Result<()> {
    let taken: bool = conn.query_row(
        "SELECT EXISTS (
           SELECT 1 FROM relation_aliases
           WHERE relation_id = ?1 AND text = ?2 AND id IS NOT ?3
         )",
        params![relation_id, text, except_id],
        |r| r.get(0),
    )?;
    if taken {
        return Err(DbError::Invalid(format!("alias \"{text}\" already exists")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open::{create_group, create_project, open_project};

    fn group() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        (dir, conn)
    }

    fn is_invalid<T: std::fmt::Debug>(r: Result<T>) -> bool {
        matches!(r, Err(DbError::Invalid(_)))
    }

    #[test]
    fn create_get_list_update_delete() {
        let (_dir, conn) = group();
        let r = create_relation(&conn, "a", "b", "  師徒  ").unwrap();
        assert_eq!(r.kind, "師徒");
        assert_eq!(get_relation(&conn, &r.id).unwrap(), r);

        let updated = update_relation_kind(&conn, &r.id, "師父").unwrap();
        assert_eq!(updated.kind, "師父");
        assert_eq!(updated.id, r.id);
        assert_eq!(
            list_relations_for_entry(&conn, "a").unwrap(),
            vec![updated.clone()]
        );

        delete_relation(&conn, &r.id).unwrap();
        assert!(matches!(
            get_relation(&conn, &r.id),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            delete_relation(&conn, &r.id),
            Err(DbError::NotFound(_))
        ));
        assert!(matches!(
            update_relation_kind(&conn, &r.id, "x"),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn invalid_input_is_rejected() {
        let (_dir, conn) = group();
        assert!(is_invalid(create_relation(&conn, "a", "a", "x")));
        assert!(is_invalid(create_relation(&conn, "a", "b", "   ")));
        let r = create_relation(&conn, "a", "b", "x").unwrap();
        assert!(is_invalid(update_relation_kind(&conn, &r.id, "")));
    }

    #[test]
    fn duplicate_triple_is_invalid() {
        let (_dir, conn) = group();
        create_relation(&conn, "a", "b", "x").unwrap();
        assert!(is_invalid(create_relation(&conn, "a", "b", " x ")));
        create_relation(&conn, "b", "a", "x").unwrap();
        create_relation(&conn, "a", "b", "y").unwrap();

        let other = create_relation(&conn, "a", "b", "z").unwrap();
        assert!(is_invalid(update_relation_kind(&conn, &other.id, "x")));
        assert_eq!(get_relation(&conn, &other.id).unwrap().kind, "z");
        update_relation_kind(&conn, &other.id, "w").unwrap();
    }

    #[test]
    fn listing_returns_both_directions() {
        let (_dir, conn) = group();
        let out = create_relation(&conn, "e", "t1", "x").unwrap();
        let inc = create_relation(&conn, "s1", "e", "y").unwrap();
        create_relation(&conn, "s1", "t1", "z").unwrap();
        assert_eq!(
            list_relations_for_entry(&conn, "e").unwrap(),
            vec![out, inc]
        );
    }

    #[test]
    fn deleting_relation_removes_its_aliases() {
        let (_dir, conn) = group();
        let r = create_relation(&conn, "a", "b", "x").unwrap();
        add_relation_alias(&conn, &r.id, "師父").unwrap();
        delete_relation(&conn, &r.id).unwrap();
        let n: i64 = conn
            .query_row("SELECT count(*) FROM relation_aliases", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn alias_add_rename_delete_and_order() {
        let (_dir, conn) = group();
        let r = create_relation(&conn, "a", "b", "x").unwrap();
        let first = add_relation_alias(&conn, &r.id, " 師父 ").unwrap();
        let second = add_relation_alias(&conn, &r.id, "老師").unwrap();
        assert_eq!(first.text, "師父");
        assert!(second.sort > first.sort);
        assert!(is_invalid(add_relation_alias(&conn, &r.id, "師父")));
        assert!(is_invalid(add_relation_alias(&conn, &r.id, "  ")));
        assert!(matches!(
            add_relation_alias(&conn, "missing", "x"),
            Err(DbError::NotFound(_))
        ));

        let renamed = rename_relation_alias(&conn, &first.id, "恩師").unwrap();
        assert_eq!(renamed.text, "恩師");
        rename_relation_alias(&conn, &first.id, "恩師").unwrap();
        assert!(is_invalid(rename_relation_alias(&conn, &second.id, "恩師")));

        assert_eq!(
            list_relation_aliases(&conn, &r.id)
                .unwrap()
                .iter()
                .map(|a| a.text.as_str())
                .collect::<Vec<_>>(),
            vec!["恩師", "老師"]
        );

        delete_relation_alias(&conn, &first.id).unwrap();
        assert!(matches!(
            delete_relation_alias(&conn, &first.id),
            Err(DbError::NotFound(_))
        ));
        assert_eq!(list_relation_aliases(&conn, &r.id).unwrap(), vec![second]);
    }

    #[test]
    fn alias_options_only_come_from_relations_sourced_at_entry() {
        let (_dir, conn) = group();
        let as_source = create_relation(&conn, "a", "b", "x").unwrap();
        let as_target = create_relation(&conn, "c", "a", "y").unwrap();
        add_relation_alias(&conn, &as_source.id, "師父").unwrap();
        add_relation_alias(&conn, &as_target.id, "徒弟").unwrap();

        let options = list_alias_options_for_entry(&conn, "a").unwrap();
        assert_eq!(options.len(), 1);
        assert_eq!(options[0].text, "師父");
        assert_eq!(options[0].relation_id, as_source.id);
        assert!(list_alias_options_for_entry(&conn, "b").unwrap().is_empty());
    }

    #[test]
    fn two_way_duplicates_are_unordered() {
        let (_dir, conn) = group();
        create_relation_with(&conn, "a", "b", "x", true).unwrap();
        assert!(is_invalid(create_relation_with(&conn, "b", "a", "x", true)));
        assert!(is_invalid(create_relation_with(
            &conn, "b", "a", "x", false
        )));
        create_relation_with(&conn, "a", "b", "y", true).unwrap();
        create_relation(&conn, "c", "d", "x").unwrap();
        create_relation(&conn, "d", "c", "x").unwrap();
    }

    #[test]
    fn directed_then_two_way_reverse_is_invalid() {
        let (_dir, conn) = group();
        create_relation(&conn, "a", "b", "x").unwrap();
        assert!(is_invalid(create_relation_with(&conn, "b", "a", "x", true)));
        let reverse = create_relation(&conn, "b", "a", "x");
        assert!(reverse.is_ok());
        assert!(is_invalid(create_relation_with(&conn, "a", "b", "x", true)));
    }

    #[test]
    fn switching_to_two_way_checks_both_directions() {
        let (_dir, conn) = group();
        let ab = create_relation(&conn, "a", "b", "x").unwrap();
        create_relation(&conn, "b", "a", "x").unwrap();
        assert!(is_invalid(set_relation_bidirectional(&conn, &ab.id, true)));
        assert!(!get_relation(&conn, &ab.id).unwrap().bidirectional);

        let only = create_relation(&conn, "a", "c", "x").unwrap();
        let on = set_relation_bidirectional(&conn, &only.id, true).unwrap();
        assert!(on.bidirectional);
        assert!(is_invalid(create_relation(&conn, "c", "a", "x")));
        let off = set_relation_bidirectional(&conn, &only.id, false).unwrap();
        assert!(!off.bidirectional);
        assert!(matches!(
            set_relation_bidirectional(&conn, "missing", true),
            Err(DbError::NotFound(_))
        ));
    }

    #[test]
    fn kind_change_respects_two_way_pairs() {
        let (_dir, conn) = group();
        create_relation_with(&conn, "a", "b", "x", true).unwrap();
        let other = create_relation(&conn, "b", "a", "y").unwrap();
        assert!(is_invalid(update_relation_kind(&conn, &other.id, "x")));
        assert_eq!(get_relation(&conn, &other.id).unwrap().kind, "y");
    }

    #[test]
    fn concurrent_reverse_pairs_one_wins() {
        for round in 0..10 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("race{round}.db"));
            drop(create_project(&path, "P", None).unwrap());
            let barrier = std::sync::Barrier::new(2);
            let (a, b) = std::thread::scope(|s| {
                let a = s.spawn(|| {
                    let conn = open_project(&path).unwrap().0;
                    barrier.wait();
                    create_relation_with(&conn, "a", "b", "x", true).map(|_| ())
                });
                let b = s.spawn(|| {
                    let conn = open_project(&path).unwrap().0;
                    barrier.wait();
                    create_relation_with(&conn, "b", "a", "x", true).map(|_| ())
                });
                (a.join().unwrap(), b.join().unwrap())
            });
            let results = [a, b];
            assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
            assert!(
                results
                    .iter()
                    .any(|r| matches!(r, Err(DbError::Invalid(_))))
            );
        }
    }

    #[test]
    fn works_on_project_file() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let r = create_relation(&conn, "a", "b", "x").unwrap();
        add_relation_alias(&conn, &r.id, "師父").unwrap();
        assert_eq!(list_alias_options_for_entry(&conn, "a").unwrap().len(), 1);
        delete_relation(&conn, &r.id).unwrap();
        assert!(list_relations_for_entry(&conn, "a").unwrap().is_empty());
    }
}
