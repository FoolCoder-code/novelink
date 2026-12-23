//! Relation alias, alias option and derived alias commands.

use crate::db::effective_entries::{
    AliasOption, alias_options as effective_alias_options, list_effective_relation_aliases,
};
use crate::db::relation_overlay;
use crate::db::shared_aliases::{SharedAlias, list_shared_aliases, set_shared_alias};
use crate::db::relations::{
    DerivedAlias, RelationAlias, list_derived_aliases,
};
use crate::ipc_error::IpcError;
use crate::session::Sessions;

pub fn relation_alias_add_impl(
    sessions: &Sessions,
    label: &str,
    relation_id: &str,
    text: &str,
    side: &str,
) -> Result<RelationAlias, IpcError> {
    sessions.with(label, |s| {
        Ok(relation_overlay::add_alias(
            s.conn(),
            relation_id,
            side,
            text,
        )?)
    })
}

pub fn relation_alias_rename_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    text: &str,
) -> Result<RelationAlias, IpcError> {
    sessions.with(label, |s| {
        Ok(relation_overlay::rename_alias(s.conn(), id, text)?)
    })
}

pub fn relation_alias_delete_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(relation_overlay::delete_alias(s.conn(), id)?))
}

pub fn relation_aliases_list_impl(
    sessions: &Sessions,
    label: &str,
    relation_id: &str,
) -> Result<Vec<RelationAlias>, IpcError> {
    sessions.with(label, |s| {
        Ok(list_effective_relation_aliases(s.conn(), relation_id)?)
    })
}

pub fn alias_options_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<AliasOption>, IpcError> {
    sessions.with(label, |s| {
        Ok(effective_alias_options(s.conn(), entry_id)?)
    })
}

/// Derived aliases read the group through the attached file, so one read serves both modes.
pub fn entry_derived_aliases_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<DerivedAlias>, IpcError> {
    sessions.with(label, |s| Ok(list_derived_aliases(s.conn(), entry_id)?))
}

#[tauri::command(async)]
pub fn entry_derived_aliases(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<DerivedAlias>, IpcError> {
    entry_derived_aliases_impl(&state, window.label(), &entry_id)
}

pub fn shared_aliases_list_impl(sessions: &Sessions, label: &str, entry_id: &str) -> Result<Vec<SharedAlias>, IpcError> {
    sessions.with(label, |s| Ok(list_shared_aliases(s.conn(), entry_id)?))
}

pub fn shared_alias_set_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
    other_entry_id: &str,
    text: &str,
) -> Result<Option<String>, IpcError> {
    sessions.with(label, |s| Ok(set_shared_alias(s.conn(), entry_id, other_entry_id, text)?))
}

#[tauri::command(async)]
pub fn shared_aliases_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<SharedAlias>, IpcError> {
    shared_aliases_list_impl(&state, window.label(), &entry_id)
}

/// Blank text removes this file's value; the result is the value now in effect.
#[tauri::command(async)]
pub fn shared_alias_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
    other_entry_id: String,
    text: String,
) -> Result<Option<String>, IpcError> {
    shared_alias_set_impl(&state, window.label(), &entry_id, &other_entry_id, &text)
}

#[tauri::command(async)]
pub fn relation_alias_add(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    relation_id: String,
    text: String,
    side: Option<String>,
) -> Result<RelationAlias, IpcError> {
    relation_alias_add_impl(
        &state,
        window.label(),
        &relation_id,
        &text,
        side.as_deref().unwrap_or("source"),
    )
}

#[tauri::command(async)]
pub fn relation_alias_rename(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    text: String,
) -> Result<RelationAlias, IpcError> {
    relation_alias_rename_impl(&state, window.label(), &id, &text)
}

#[tauri::command(async)]
pub fn relation_alias_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    relation_alias_delete_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn relation_aliases_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    relation_id: String,
) -> Result<Vec<RelationAlias>, IpcError> {
    relation_aliases_list_impl(&state, window.label(), &relation_id)
}

#[tauri::command(async)]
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
    use crate::commands::relations_events::test_support::{new_entry, path_str};
    use crate::commands::relations_events::*;
    use crate::commands::session::{session_create_group_impl, session_create_project_impl};
    use crate::db::effective_entries::AliasKind;
    use tempfile::TempDir;

    #[test]
    fn alias_options_lists_entry_aliases_before_relation_aliases() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let rel = relation_create_impl(&sessions, "g", &a, &b, "友人", true).unwrap();
        relation_alias_add_impl(&sessions, "g", &rel.id, "老友", "source").unwrap();

        let opts = alias_options_impl(&sessions, "g", &a).unwrap();
        let kinds: Vec<AliasKind> = opts.iter().map(|o| o.kind).collect();
        assert_eq!(kinds, vec![AliasKind::Entry, AliasKind::Relation]);
        assert_eq!(opts[1].text, "老友");
    }

    #[test]
    fn project_with_group_alias_options_merge_entry_and_relation_aliases() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人", true).unwrap();
        relation_alias_add_impl(&sessions, "g", &group_rel.id, "老友", "source").unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        let own_rel = relation_create_impl(&sessions, "p", &a, &b, "師徒", true).unwrap();
        relation_alias_add_impl(&sessions, "p", &own_rel.id, "恩師", "source").unwrap();

        let texts: Vec<String> = alias_options_impl(&sessions, "p", &a)
            .unwrap()
            .into_iter()
            .map(|o| o.text)
            .collect();
        assert!(texts.contains(&"老友".to_string()));
        assert!(texts.contains(&"恩師".to_string()));
    }

    #[test]
    fn project_with_group_lists_group_relation_aliases() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人", true).unwrap();
        relation_alias_add_impl(&sessions, "g", &group_rel.id, "老友", "source").unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();

        let texts: Vec<String> = relation_aliases_list_impl(&sessions, "p", &group_rel.id)
            .unwrap()
            .into_iter()
            .map(|a| a.text)
            .collect();
        assert_eq!(texts, vec!["老友"]);
    }

    #[test]
    fn one_way_source_alias_is_refused_through_commands() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "blank", true, None)
            .unwrap();
        let rel = relation_create_impl(&sessions, "p", "a", "b", "師徒", false).unwrap();
        let err = relation_alias_add_impl(&sessions, "p", &rel.id, "老師", "source").unwrap_err();
        assert_eq!(err.code, "invalid");
        let target = relation_alias_add_impl(&sessions, "p", &rel.id, "師父", "target").unwrap();
        assert!(relation_alias_rename_impl(&sessions, "p", &target.id, "恩師").is_ok());
        relation_alias_delete_impl(&sessions, "p", &target.id).unwrap();
    }
}
