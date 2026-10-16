//! Relation and timeline event commands.
#![allow(dead_code)]

use crate::db::GroupStatus;
use crate::db::effective_entries::{
    AliasKind, AliasOption, alias_options as effective_alias_options, list_effective_relations,
};
use crate::db::entries::list_aliases;
use crate::db::relations::{
    Relation, RelationAlias, add_relation_alias, create_relation, delete_relation,
    delete_relation_alias, list_alias_options_for_entry, list_relation_aliases,
    list_relations_for_entry, rename_relation_alias, update_relation_kind,
};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

/// True when the window's project reads through its attached group.
fn reads_group(s: &Session) -> bool {
    matches!(
        s,
        Session::Project {
            group_status: GroupStatus::Attached,
            ..
        }
    )
}

fn own_alias_options(
    conn: &rusqlite::Connection,
    entry_id: &str,
) -> Result<Vec<AliasOption>, IpcError> {
    let mut out: Vec<AliasOption> = list_aliases(conn, entry_id)?
        .into_iter()
        .map(|a| AliasOption {
            id: a.id,
            text: a.text,
            kind: AliasKind::Entry,
        })
        .collect();
    out.extend(
        list_alias_options_for_entry(conn, entry_id)?
            .into_iter()
            .map(|a| AliasOption {
                id: a.id,
                text: a.text,
                kind: AliasKind::Relation,
            }),
    );
    Ok(out)
}

pub fn relations_for_entry_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<Relation>, IpcError> {
    sessions.with(label, |s| {
        let rels = if reads_group(s) {
            list_effective_relations(s.conn(), entry_id)?
        } else {
            list_relations_for_entry(s.conn(), entry_id)?
        };
        Ok(rels)
    })
}

pub fn relation_create_impl(
    sessions: &Sessions,
    label: &str,
    source_entry_id: &str,
    target_entry_id: &str,
    kind: &str,
) -> Result<Relation, IpcError> {
    sessions.with(label, |s| {
        Ok(create_relation(
            s.conn(),
            source_entry_id,
            target_entry_id,
            kind,
        )?)
    })
}

pub fn relation_update_kind_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    kind: &str,
) -> Result<Relation, IpcError> {
    sessions.with(label, |s| Ok(update_relation_kind(s.conn(), id, kind)?))
}

pub fn relation_delete_impl(sessions: &Sessions, label: &str, id: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(delete_relation(s.conn(), id)?))
}

pub fn relation_alias_add_impl(
    sessions: &Sessions,
    label: &str,
    relation_id: &str,
    text: &str,
) -> Result<RelationAlias, IpcError> {
    sessions.with(label, |s| {
        Ok(add_relation_alias(s.conn(), relation_id, text)?)
    })
}

pub fn relation_alias_rename_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    text: &str,
) -> Result<RelationAlias, IpcError> {
    sessions.with(label, |s| Ok(rename_relation_alias(s.conn(), id, text)?))
}

pub fn relation_alias_delete_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(delete_relation_alias(s.conn(), id)?))
}

pub fn relation_aliases_list_impl(
    sessions: &Sessions,
    label: &str,
    relation_id: &str,
) -> Result<Vec<RelationAlias>, IpcError> {
    sessions.with(label, |s| Ok(list_relation_aliases(s.conn(), relation_id)?))
}

pub fn alias_options_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<AliasOption>, IpcError> {
    sessions.with(label, |s| {
        if reads_group(s) {
            Ok(effective_alias_options(s.conn(), entry_id)?)
        } else {
            own_alias_options(s.conn(), entry_id)
        }
    })
}

#[tauri::command]
pub fn relations_for_entry(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<Relation>, IpcError> {
    relations_for_entry_impl(&state, window.label(), &entry_id)
}

#[tauri::command]
pub fn relation_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    source_entry_id: String,
    target_entry_id: String,
    kind: String,
) -> Result<Relation, IpcError> {
    relation_create_impl(
        &state,
        window.label(),
        &source_entry_id,
        &target_entry_id,
        &kind,
    )
}

#[tauri::command]
pub fn relation_update_kind(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    kind: String,
) -> Result<Relation, IpcError> {
    relation_update_kind_impl(&state, window.label(), &id, &kind)
}

#[tauri::command]
pub fn relation_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    relation_delete_impl(&state, window.label(), &id)
}

#[tauri::command]
pub fn relation_alias_add(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    relation_id: String,
    text: String,
) -> Result<RelationAlias, IpcError> {
    relation_alias_add_impl(&state, window.label(), &relation_id, &text)
}

#[tauri::command]
pub fn relation_alias_rename(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    text: String,
) -> Result<RelationAlias, IpcError> {
    relation_alias_rename_impl(&state, window.label(), &id, &text)
}

#[tauri::command]
pub fn relation_alias_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    relation_alias_delete_impl(&state, window.label(), &id)
}

#[tauri::command]
pub fn relation_aliases_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    relation_id: String,
) -> Result<Vec<RelationAlias>, IpcError> {
    relation_aliases_list_impl(&state, window.label(), &relation_id)
}

#[tauri::command]
pub fn alias_options(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<AliasOption>, IpcError> {
    alias_options_impl(&state, window.label(), &entry_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::session::{session_create_group_impl, session_create_project_impl};
    use crate::db::entries::create_entry;
    use crate::db::list_types;
    use tempfile::TempDir;

    fn path_str(p: &std::path::Path) -> String {
        p.to_str().unwrap().to_string()
    }

    fn new_entry(sessions: &Sessions, label: &str, name: &str) -> String {
        sessions
            .with(label, |s| {
                let type_id = list_types(s.conn())?[0].id.clone();
                Ok(create_entry(s.conn(), &type_id, Some(name))?.id)
            })
            .unwrap()
    }

    #[test]
    fn group_relation_and_alias_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G").unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");

        let rel = relation_create_impl(&sessions, "g", &a, &b, "友人").unwrap();
        assert_eq!(
            relations_for_entry_impl(&sessions, "g", &b).unwrap(),
            vec![rel.clone()]
        );
        let rel = relation_update_kind_impl(&sessions, "g", &rel.id, "敵人").unwrap();
        assert_eq!(rel.kind, "敵人");

        let alias = relation_alias_add_impl(&sessions, "g", &rel.id, "老友").unwrap();
        assert_eq!(
            relation_aliases_list_impl(&sessions, "g", &rel.id).unwrap(),
            vec![alias.clone()]
        );
        let alias = relation_alias_rename_impl(&sessions, "g", &alias.id, "舊友").unwrap();
        let opts = alias_options_impl(&sessions, "g", &a).unwrap();
        assert_eq!(opts.len(), 2);
        assert_eq!(opts[1].text, "舊友");
        assert_eq!(opts[1].kind, AliasKind::Relation);

        relation_alias_delete_impl(&sessions, "g", &alias.id).unwrap();
        assert!(
            relation_aliases_list_impl(&sessions, "g", &rel.id)
                .unwrap()
                .is_empty()
        );
        relation_delete_impl(&sessions, "g", &rel.id).unwrap();
        assert!(
            relations_for_entry_impl(&sessions, "g", &a)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn alias_options_lists_entry_aliases_before_relation_aliases() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G").unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let rel = relation_create_impl(&sessions, "g", &a, &b, "友人").unwrap();
        relation_alias_add_impl(&sessions, "g", &rel.id, "老友").unwrap();

        let opts = alias_options_impl(&sessions, "g", &a).unwrap();
        let kinds: Vec<AliasKind> = opts.iter().map(|o| o.kind).collect();
        assert_eq!(kinds, vec![AliasKind::Entry, AliasKind::Relation]);
        assert_eq!(opts[1].text, "老友");
    }

    #[test]
    fn project_with_group_reads_own_and_group_relations() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G").unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人").unwrap();
        session_create_project_impl(&sessions, "p", &ppath, "P", Some(&gpath)).unwrap();

        let own =
            relation_create_impl(&sessions, "p", &a, &new_entry(&sessions, "g", "丙"), "師徒")
                .unwrap();
        let rels = relations_for_entry_impl(&sessions, "p", &a).unwrap();
        assert_eq!(rels.len(), 2);
        assert!(rels.contains(&own));
        assert!(rels.contains(&group_rel));
    }

    #[test]
    fn project_with_group_alias_options_merge_entry_and_relation_aliases() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G").unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人").unwrap();
        relation_alias_add_impl(&sessions, "g", &group_rel.id, "老友").unwrap();
        session_create_project_impl(&sessions, "p", &ppath, "P", Some(&gpath)).unwrap();
        let own_rel = relation_create_impl(&sessions, "p", &a, &b, "師徒").unwrap();
        relation_alias_add_impl(&sessions, "p", &own_rel.id, "恩師").unwrap();

        let texts: Vec<String> = alias_options_impl(&sessions, "p", &a)
            .unwrap()
            .into_iter()
            .map(|o| o.text)
            .collect();
        assert!(texts.contains(&"老友".to_string()));
        assert!(texts.contains(&"恩師".to_string()));
    }

    #[test]
    fn project_with_group_rejects_writes_to_group_relation() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G").unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人").unwrap();
        session_create_project_impl(&sessions, "p", &ppath, "P", Some(&gpath)).unwrap();

        let err = relation_update_kind_impl(&sessions, "p", &group_rel.id, "敵人").unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = relation_delete_impl(&sessions, "p", &group_rel.id).unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = relation_alias_add_impl(&sessions, "p", &group_rel.id, "老友").unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn missing_session_is_no_session() {
        let sessions = Sessions::default();
        let err = relations_for_entry_impl(&sessions, "nobody", "x").unwrap_err();
        assert_eq!(err.code, "noSession");
    }
}
