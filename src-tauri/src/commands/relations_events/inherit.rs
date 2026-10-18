//! Entry relation inheritance commands: inherit, restore and inspect.

use crate::db::relation_overlay;
use crate::ipc_error::IpcError;
use crate::session::Sessions;

/// Marks the entry inherited and returns `true`. Refused outside a project with an attached group.
pub fn entry_relations_inherit_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<bool, IpcError> {
    sessions.with(label, |s| {
        relation_overlay::inherit(s.conn(), entry_id)?;
        Ok(true)
    })
}

/// Drops the entry's overlay and returns `false`. Refused outside a project with an attached group.
pub fn entry_relations_restore_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<bool, IpcError> {
    sessions.with(label, |s| {
        relation_overlay::restore(s.conn(), entry_id)?;
        Ok(false)
    })
}

pub fn entry_relations_inherited_impl(
    sessions: &Sessions,
    label: &str,
    entry_id: &str,
) -> Result<bool, IpcError> {
    sessions.with(label, |s| {
        Ok(relation_overlay::is_inherited(s.conn(), entry_id)?)
    })
}

#[tauri::command(async)]
pub fn entry_relations_inherit(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<bool, IpcError> {
    entry_relations_inherit_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn entry_relations_restore(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<bool, IpcError> {
    entry_relations_restore_impl(&state, window.label(), &entry_id)
}

#[tauri::command(async)]
pub fn entry_relations_inherited(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    entry_id: String,
) -> Result<bool, IpcError> {
    entry_relations_inherited_impl(&state, window.label(), &entry_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::relations_events::test_support::{new_entry, path_str};
    use crate::commands::relations_events::*;
    use crate::commands::session::{session_create_group_impl, session_create_project_impl};
    use tempfile::TempDir;

    #[test]
    fn inherit_commands_refuse_group_windows_and_unknown_entries() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g.db"));
        let ppath = path_str(&dir.path().join("p.db"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let a = new_entry(&sessions, "g", "甲");
        let b = new_entry(&sessions, "g", "乙");
        let rel = relation_create_impl(&sessions, "g", &a, &b, "友人", false).unwrap();
        let err = entry_relations_inherit_impl(&sessions, "g", &a).unwrap_err();
        assert_eq!(err.code, "invalid");
        assert!(!entry_relations_inherited_impl(&sessions, "g", &a).unwrap());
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
        assert!(!entry_relations_inherited_impl(&sessions, "p", &a).unwrap());
        assert_eq!(
            entry_relations_inherit_impl(&sessions, "p", "nobody")
                .unwrap_err()
                .code,
            "notFound"
        );
        assert!(entry_relations_inherit_impl(&sessions, "p", &a).unwrap());
        assert!(entry_relations_inherit_impl(&sessions, "p", &a).unwrap());
        assert!(entry_relations_inherit_impl(&sessions, "p", &b).unwrap());
        let ends = relation_ends_for_entry_impl(&sessions, "p", &a).unwrap();
        assert!(ends[0].editable);
        assert_eq!(ends[0].own_side, None);
        relation_update_kind_impl(&sessions, "p", &rel.id, "敵人").unwrap();
        relation_alias_add_impl(&sessions, "p", &rel.id, "老友", "target").unwrap();
        assert!(!entry_relations_restore_impl(&sessions, "p", &a).unwrap());
        assert!(!entry_relations_inherited_impl(&sessions, "p", &a).unwrap());
        assert!(entry_relations_inherited_impl(&sessions, "p", &b).unwrap());
        assert!(relation_update_kind_impl(&sessions, "p", &rel.id, "仇人").is_ok());
    }
}
