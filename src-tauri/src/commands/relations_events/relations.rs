//! Relation commands: create, update, delete, ends and kinds.

use crate::db::effective_entries::list_effective_relations;
use crate::db::relation_overlay;
use crate::db::relations::{
    Relation, RelationEnds, create_relation_with, list_relation_kinds, list_relations_for_entry,
    relation_ends,
};
use crate::ipc_error::IpcError;
use crate::session::Sessions;

use super::reads_group;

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
    bidirectional: bool,
) -> Result<Relation, IpcError> {
    sessions.with(label, |s| {
        Ok(create_relation_with(
            s.conn(),
            source_entry_id,
            target_entry_id,
            kind,
            bidirectional,
        )?)
    })
}

pub fn relation_set_bidirectional_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    bidirectional: bool,
) -> Result<Relation, IpcError> {
    sessions.with(label, |s| {
        Ok(relation_overlay::set_bidirectional(
            s.conn(),
            id,
            bidirectional,
        )?)
    })
}

pub fn relation_update_kind_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    kind: &str,
) -> Result<Relation, IpcError> {
    sessions.with(label, |s| {
        Ok(relation_overlay::update_kind(s.conn(), id, kind)?)
    })
}

pub fn relation_set_aliases_enabled_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
    id: &str,
    enabled: bool,
) -> Result<Relation, IpcError> {
    sessions.with(label, |s| {
        Ok(relation_overlay::set_aliases_enabled(s.conn(), entry_id, id, enabled)?)
    })
}

pub fn relation_delete_impl(sessions: &Sessions, label: &str, id: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(relation_overlay::delete(s.conn(), id)?))
}

pub fn relation_ends_for_entry_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<Vec<RelationEnds>, IpcError> {
    let relations = relations_for_entry_impl(sessions, label, entry_id)?;
    sessions.with(label, |s| {
        let entry_inherited = relation_overlay::is_inherited(s.conn(), entry_id)?;
        let mut ends = Vec::with_capacity(relations.len());
        for relation in &relations {
            let editable = relation_overlay::is_inherited(s.conn(), &relation.source_entry_id)?
                || relation_overlay::is_inherited(s.conn(), &relation.target_entry_id)?;
            ends.push(relation_ends(relation, entry_id, entry_inherited, editable));
        }
        Ok(ends)
    })
}

pub fn relation_kinds_list_impl(sessions: &Sessions, label: &str) -> Result<Vec<String>, IpcError> {
    sessions.with(label, |s| {
        Ok(list_relation_kinds(s.conn(), reads_group(s))?)
    })
}

#[tauri::command(async)]
pub fn relation_kinds_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<String>, IpcError> {
    relation_kinds_list_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn relation_ends_for_entry(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<RelationEnds>, IpcError> {
    relation_ends_for_entry_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn relations_for_entry(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<Vec<Relation>, IpcError> {
    relations_for_entry_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn relation_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    source_entry_id: String,
    target_entry_id: String,
    kind: String,
    bidirectional: Option<bool>,
) -> Result<Relation, IpcError> {
    relation_create_impl(
        &state,
        window.label(),
        &source_entry_id,
        &target_entry_id,
        &kind,
        bidirectional.unwrap_or(false),
    )
}

#[tauri::command(async)]
pub fn relation_set_bidirectional(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    bidirectional: bool,
) -> Result<Relation, IpcError> {
    relation_set_bidirectional_impl(&state, window.label(), &id, bidirectional)
}

#[tauri::command(async)]
pub fn relation_set_aliases_enabled(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
    relation_id: String,
    enabled: bool,
) -> Result<Relation, IpcError> {
    relation_set_aliases_enabled_impl(&state, window.label(), &entry_id, &relation_id, enabled)
}

#[tauri::command(async)]
pub fn relation_update_kind(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    kind: String,
) -> Result<Relation, IpcError> {
    relation_update_kind_impl(&state, window.label(), &id, &kind)
}

#[tauri::command(async)]
pub fn relation_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    relation_delete_impl(&state, window.label(), &id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::relations_events::test_support::{new_entry, path_str};
    use crate::commands::relations_events::*;
    use crate::commands::session::{session_create_group_impl, session_create_project_impl};
    use crate::db::effective_entries::{AliasKind, AliasOption};
    use crate::db::relations::RelationOrigin;
    use tempfile::TempDir;

    #[test]
    fn group_relation_and_alias_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");

        let rel = relation_create_impl(&sessions, "g", &a, &b, "友人", true).unwrap();
        assert_eq!(
            relations_for_entry_impl(&sessions, "g", &b).unwrap(),
            vec![rel.clone()]
        );
        let rel = relation_update_kind_impl(&sessions, "g", &rel.id, "敵人").unwrap();
        assert_eq!(rel.kind, "敵人");

        let alias = relation_alias_add_impl(&sessions, "g", &rel.id, "老友", "source").unwrap();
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
    fn project_with_group_reads_own_and_group_relations() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人", false).unwrap();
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

        let own = relation_create_impl(
            &sessions,
            "p",
            &a,
            &new_entry(&sessions, "g", "丙"),
            "師徒",
            false,
        )
        .unwrap();
        let rels = relations_for_entry_impl(&sessions, "p", &a).unwrap();
        assert_eq!(rels.len(), 2);
        assert!(rels.contains(&own));
        assert!(rels.contains(&Relation {
            origin: RelationOrigin::Group,
            ..group_rel
        }));
    }

    #[test]
    fn alias_switch_round_trip_through_sessions() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let rel = relation_create_impl(&sessions, "g", &a, &b, "師徒", false).unwrap();
        let refused = relation_set_aliases_enabled_impl(&sessions, "g", &a, &rel.id, false);
        assert_eq!(refused.unwrap_err().code, "invalid");
        let off = relation_set_aliases_enabled_impl(&sessions, "g", &b, &rel.id, false).unwrap();
        assert!(!off.aliases_enabled);
        assert!(relation_set_aliases_enabled_impl(&sessions, "g", &b, "nope", false).is_err());
    }

    #[test]
    fn relation_origins_through_sessions() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let c = new_entry(&sessions, "g", "丙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人", false).unwrap();
        assert_eq!(group_rel.origin, RelationOrigin::Own);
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

        let own = relation_create_impl(&sessions, "p", &a, &c, "師徒", false).unwrap();
        assert_eq!(own.origin, RelationOrigin::Own);
        let own = relation_update_kind_impl(&sessions, "p", &own.id, "師父").unwrap();
        assert_eq!(own.origin, RelationOrigin::Own);
        let own = relation_set_bidirectional_impl(&sessions, "p", &own.id, true).unwrap();
        assert_eq!(own.origin, RelationOrigin::Own);

        let rels = relations_for_entry_impl(&sessions, "p", &a).unwrap();
        assert_eq!(rels.len(), 2);
        let origin_of = |id: &str| rels.iter().find(|r| r.id == id).unwrap().origin;
        assert_eq!(origin_of(&group_rel.id), RelationOrigin::Group);
        assert_eq!(origin_of(&own.id), RelationOrigin::Own);

        let group_rels = relations_for_entry_impl(&sessions, "g", &a).unwrap();
        assert_eq!(group_rels.len(), 1);
        assert_eq!(group_rels[0].origin, RelationOrigin::Own);
    }

    #[test]
    fn two_way_relation_and_target_alias_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let rel = relation_create_impl(&sessions, "g", &a, &b, "友人", true).unwrap();
        assert!(rel.bidirectional);
        let dup = relation_create_impl(&sessions, "g", &b, &a, "友人", false).unwrap_err();
        assert_eq!(dup.code, "invalid");
        let alias = relation_alias_add_impl(&sessions, "g", &rel.id, "舊友", "target").unwrap();
        assert_eq!(alias.side, "target");
        let opts: Vec<AliasOption> = alias_options_impl(&sessions, "g", &b)
            .unwrap()
            .into_iter()
            .filter(|o| o.kind == AliasKind::Relation)
            .collect();
        assert_eq!(opts.len(), 1);
        assert_eq!(opts[0].text, "舊友");
        let rel = relation_set_bidirectional_impl(&sessions, "g", &rel.id, false).unwrap();
        assert!(!rel.bidirectional);
        let kept: Vec<AliasOption> = alias_options_impl(&sessions, "g", &b)
            .unwrap()
            .into_iter()
            .filter(|o| o.kind == AliasKind::Relation)
            .collect();
        assert_eq!(kept.len(), 1);
        let one_way = relation_alias_add_impl(&sessions, "g", &rel.id, "x", "target").unwrap();
        assert_eq!(one_way.side, "target");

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
        let err = relation_set_bidirectional_impl(&sessions, "p", &rel.id, true).unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn project_with_group_rejects_writes_to_group_relation() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let group_rel = relation_create_impl(&sessions, "g", &a, &b, "友人", false).unwrap();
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

        let err = relation_update_kind_impl(&sessions, "p", &group_rel.id, "敵人").unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = relation_delete_impl(&sessions, "p", &group_rel.id).unwrap_err();
        assert_eq!(err.code, "notFound");
        let err =
            relation_alias_add_impl(&sessions, "p", &group_rel.id, "老友", "source").unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn relation_kinds_union_project_and_attached_group() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        relation_create_impl(&sessions, "g", &a, &b, "友人", false).unwrap();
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
        relation_create_impl(&sessions, "p", &a, &b, "師徒", false).unwrap();

        assert_eq!(
            relation_kinds_list_impl(&sessions, "p").unwrap(),
            vec!["友人", "師徒"]
        );
        assert_eq!(
            relation_kinds_list_impl(&sessions, "g").unwrap(),
            vec!["友人"]
        );
    }

    #[test]
    fn relation_kinds_are_project_only_without_group() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "blank", true, None)
            .unwrap();
        assert!(relation_kinds_list_impl(&sessions, "p").unwrap().is_empty());
        relation_create_impl(&sessions, "p", "a", "b", "師徒", false).unwrap();
        assert_eq!(
            relation_kinds_list_impl(&sessions, "p").unwrap(),
            vec!["師徒"]
        );
    }

    #[test]
    fn relation_ends_show_each_entry_its_side() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "blank", true, None)
            .unwrap();
        let rel = relation_create_impl(&sessions, "p", "a", "b", "師徒", false).unwrap();

        let from_a = relation_ends_for_entry_impl(&sessions, "p", "a").unwrap();
        assert_eq!(from_a[0].own_side, None);
        assert_eq!(from_a[0].other_side.as_deref(), Some("target"));
        let from_b = relation_ends_for_entry_impl(&sessions, "p", "b").unwrap();
        assert_eq!(from_b[0].own_side.as_deref(), Some("target"));
        assert_eq!(from_b[0].relation, rel);

        relation_set_bidirectional_impl(&sessions, "p", &rel.id, true).unwrap();
        let from_a = relation_ends_for_entry_impl(&sessions, "p", "a").unwrap();
        assert_eq!(from_a[0].own_side.as_deref(), Some("source"));
    }

    #[test]
    fn missing_session_is_no_session() {
        let sessions = Sessions::default();
        let err = relations_for_entry_impl(&sessions, "nobody", "x").unwrap_err();
        assert_eq!(err.code, "noSession");
    }
}
