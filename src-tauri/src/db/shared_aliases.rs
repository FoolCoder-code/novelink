//! Shared aliases (共同別名): the one name an entry calls another by, whatever relation joins them. `{{A:kind:B}}`
//! shows A's shared alias for B. A project row wins over the group's row for the same pair.

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use super::effective_entries::{get_effective_entry, group_available};
use super::open::{DbError, Result};
use super::relations::list_alias_sources;
use super::tx::begin_write;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedAlias {
    pub other_entry_id: String,
    pub text: String,
    /// `group` when the value comes from the group file and this project has none of its own.
    pub origin: &'static str,
}

pub(super) const NOT_POINTING: &str = "這個條目沒有指向對方的關係 (the entry has no relation that leads to the other)";

/// A's shared alias for B, or `None` when neither the project nor its group sets one.
pub fn shared_alias(conn: &Connection, entry_id: &str, other_id: &str) -> Result<Option<String>> {
    let own = conn
        .query_row(
            "SELECT text FROM main.shared_aliases WHERE entry_id = ?1 AND other_entry_id = ?2",
            params![entry_id, other_id],
            |r| r.get(0),
        )
        .optional()?;
    if own.is_some() || !group_available(conn)? {
        return Ok(own);
    }
    Ok(conn
        .query_row(
            "SELECT text FROM grp.shared_aliases WHERE entry_id = ?1 AND other_entry_id = ?2",
            params![entry_id, other_id],
            |r| r.get(0),
        )
        .optional()?)
}

/// Every shared alias the entry sets, by the entry it names.
pub fn list_shared_aliases(conn: &Connection, entry_id: &str) -> Result<Vec<SharedAlias>> {
    let mut out = rows(conn, "main", entry_id, "own")?;
    if group_available(conn)? {
        for alias in rows(conn, "grp", entry_id, "group")? {
            if !out.iter().any(|a| a.other_entry_id == alias.other_entry_id) {
                out.push(alias);
            }
        }
    }
    out.sort_by(|a, b| a.other_entry_id.cmp(&b.other_entry_id));
    Ok(out)
}

fn rows(conn: &Connection, schema: &str, entry_id: &str, origin: &'static str) -> Result<Vec<SharedAlias>> {
    let mut stmt = conn.prepare(&format!("SELECT other_entry_id, text FROM {schema}.shared_aliases WHERE entry_id = ?1"))?;
    let found = stmt.query_map([entry_id], |r| Ok(SharedAlias { other_entry_id: r.get(0)?, text: r.get(1)?, origin }))?;
    Ok(found.collect::<rusqlite::Result<_>>()?)
}

/// Sets A's shared alias for B in this file. Blank text removes this file's value. A must have a relation whose
/// other end B holds names, which is what lets A call B anything.
pub fn set_shared_alias(conn: &Connection, entry_id: &str, other_id: &str, text: &str) -> Result<Option<String>> {
    let tx = begin_write(conn)?;
    get_effective_entry(&tx, entry_id)?;
    get_effective_entry(&tx, other_id)?;
    if !list_alias_sources(&tx, other_id)?.iter().any(|s| s.other_entry_id == entry_id) {
        return Err(DbError::Invalid(NOT_POINTING.into()));
    }
    let text = text.trim();
    if text.is_empty() {
        tx.execute("DELETE FROM main.shared_aliases WHERE entry_id = ?1 AND other_entry_id = ?2", params![entry_id, other_id])?;
    } else {
        tx.execute(
            "INSERT INTO main.shared_aliases (entry_id, other_entry_id, text) VALUES (?1, ?2, ?3)
             ON CONFLICT (entry_id, other_entry_id) DO UPDATE SET text = excluded.text",
            params![entry_id, other_id, text],
        )?;
    }
    tx.commit()?;
    shared_alias(conn, entry_id, other_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::{create_entry, delete_entry};
    use crate::db::open::{create_group, create_project, meta_get, open_project};
    use crate::db::relations::create_relation;
    use std::path::Path;

    fn fixture(dir: &Path) -> (Connection, String, String, String) {
        let path = dir.join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let (conn, _) = open_project(&path).unwrap();
        let ann = create_entry(&conn, "t1", Some("Ann")).unwrap().id;
        let bob = create_entry(&conn, "t1", Some("Bob")).unwrap().id;
        let cid = create_entry(&conn, "t1", Some("Cid")).unwrap().id;
        create_relation(&conn, &ann, &bob, "friend").unwrap();
        (conn, ann, bob, cid)
    }

    #[test]
    fn a_pair_has_one_value_that_blank_text_removes() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, ann, bob, _) = fixture(dir.path());
        assert_eq!(shared_alias(&conn, &ann, &bob).unwrap(), None);
        assert_eq!(set_shared_alias(&conn, &ann, &bob, " 阿博 ").unwrap().as_deref(), Some("阿博"));
        assert_eq!(set_shared_alias(&conn, &ann, &bob, "小博").unwrap().as_deref(), Some("小博"));
        assert_eq!(list_shared_aliases(&conn, &ann).unwrap(), vec![SharedAlias { other_entry_id: bob.clone(), text: "小博".into(), origin: "own" }]);
        assert_eq!(set_shared_alias(&conn, &ann, &bob, "  ").unwrap(), None);
        assert!(list_shared_aliases(&conn, &ann).unwrap().is_empty());
    }

    #[test]
    fn only_the_start_of_a_relation_calls_the_other_end() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, ann, bob, cid) = fixture(dir.path());
        // The relation runs from Ann to Bob one way, and none joins Ann and Cid.
        assert!(set_shared_alias(&conn, &bob, &ann, "安").is_err());
        assert!(set_shared_alias(&conn, &ann, &cid, "希").is_err());
    }

    #[test]
    fn deleting_either_entry_takes_the_value_away() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, ann, bob, _) = fixture(dir.path());
        set_shared_alias(&conn, &ann, &bob, "阿博").unwrap();
        delete_entry(&conn, &bob).unwrap();
        let left: i64 = conn.query_row("SELECT count(*) FROM shared_aliases", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn a_project_reads_the_group_value_until_it_sets_its_own() {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let ann = create_entry(&g, "t1", Some("Ann")).unwrap().id;
        let bob = create_entry(&g, "t1", Some("Bob")).unwrap().id;
        create_relation(&g, &ann, &bob, "friend").unwrap();
        set_shared_alias(&g, &ann, &bob, "阿博").unwrap();
        drop(g);
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();
        assert_eq!(shared_alias(&conn, &ann, &bob).unwrap().as_deref(), Some("阿博"));
        assert_eq!(list_shared_aliases(&conn, &ann).unwrap()[0].origin, "group");
        set_shared_alias(&conn, &ann, &bob, "博哥").unwrap();
        assert_eq!(shared_alias(&conn, &ann, &bob).unwrap().as_deref(), Some("博哥"));
        assert_eq!(list_shared_aliases(&conn, &ann).unwrap()[0].origin, "own");
        set_shared_alias(&conn, &ann, &bob, "").unwrap();
        assert_eq!(shared_alias(&conn, &ann, &bob).unwrap().as_deref(), Some("阿博"));
    }
}
