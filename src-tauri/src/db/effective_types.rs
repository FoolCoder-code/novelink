//! Effective reads of entry types and slots (project files with a group; group types are read-only).

use rusqlite::{Connection, OptionalExtension, Row, types::Type};
use serde::{Deserialize, Serialize};

use super::effective_entries::group_available;
use super::open::{DbError, Result};
use super::types::{EntryType, Slot, SlotKind};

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

fn type_row(r: &Row) -> rusqlite::Result<EntryType> {
    Ok(EntryType {
        id: r.get(0)?,
        name: r.get(1)?,
        color: r.get(2)?,
        shape: r.get(3)?,
        sort: r.get(4)?,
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
    })
}

/// `schema` is only ever `"main"` or `"grp"`, never user input.
fn raw_types(conn: &Connection, schema: &str) -> Result<Vec<EntryType>> {
    let sql =
        format!("SELECT id, name, color, shape, sort FROM {schema}.entry_types ORDER BY sort, id");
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

pub fn list_effective_types(conn: &Connection) -> Result<Vec<EffectiveType>> {
    let mut out = tag(raw_types(conn, "main")?, TypeSource::Own);
    if group_available(conn)? {
        out.extend(tag(raw_types(conn, "grp")?, TypeSource::Group));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::types::{create_slot, create_type, reorder_types};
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

    #[test]
    fn own_types_then_group_types_with_sources() {
        let dir = tempfile::tempdir().unwrap();
        let (gpath, gid) = seeded_group(dir.path());
        let conn = attached_project(dir.path(), &gid, &gpath);
        let a = create_type(&conn, "A", "c", "s").unwrap();
        let b = create_type(&conn, "B", "c", "s").unwrap();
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
        create_type(&conn, "我的", "c", "s").unwrap();
        let listed = list_effective_types(&conn).unwrap();
        assert_eq!(names(&listed), ["我的"]);
        assert_eq!(listed[0].source, TypeSource::Own);
    }
}
