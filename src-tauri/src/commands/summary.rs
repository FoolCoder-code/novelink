//! Entry list read-model commands. Logic lives in `db::summary`; `*_impl` resolves the session.
#![allow(dead_code)] // until the lead registers these commands in lib.rs

use crate::db::summary::{self, EntryName, EntrySummary, TypeCount};
use crate::ipc_error::IpcError;
use crate::session::Sessions;

pub fn entries_summary_impl(
    sessions: &Sessions,
    label: &str,
    type_id: Option<&str>,
) -> Result<Vec<EntrySummary>, IpcError> {
    sessions.with(label, |s| Ok(summary::entries_summary(s.conn(), type_id)?))
}

pub fn type_counts_impl(sessions: &Sessions, label: &str) -> Result<Vec<TypeCount>, IpcError> {
    sessions.with(label, |s| Ok(summary::type_counts(s.conn())?))
}

pub fn entry_names_impl(
    sessions: &Sessions,
    label: &str,
    ids: &[String],
) -> Result<Vec<EntryName>, IpcError> {
    sessions.with(label, |s| Ok(summary::entry_names(s.conn(), ids)?))
}

#[tauri::command]
pub fn entries_summary(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    type_id: Option<String>,
) -> Result<Vec<EntrySummary>, IpcError> {
    entries_summary_impl(&state, window.label(), type_id.as_deref())
}

#[tauri::command]
pub fn type_counts(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<TypeCount>, IpcError> {
    type_counts_impl(&state, window.label())
}

#[tauri::command]
pub fn entry_names(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    ids: Vec<String>,
) -> Result<Vec<EntryName>, IpcError> {
    entry_names_impl(&state, window.label(), &ids)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::types::create_type;
    use crate::db::{create_group, entries};
    use crate::session::Session;
    use tempfile::TempDir;

    #[test]
    fn every_command_reports_no_session_when_none_open() {
        let sessions = Sessions::default();
        let ids = vec!["x".to_string()];
        assert_eq!(
            entries_summary_impl(&sessions, "w", None).unwrap_err().code,
            "noSession"
        );
        assert_eq!(
            type_counts_impl(&sessions, "w").unwrap_err().code,
            "noSession"
        );
        assert_eq!(
            entry_names_impl(&sessions, "w", &ids).unwrap_err().code,
            "noSession"
        );
    }

    #[test]
    fn group_session_reads_and_serializes_camel_case() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("g.db");
        let g = create_group(&path, "G").unwrap();
        let t = create_type(&g, "角色", "c", "circle").unwrap().id;
        let id = entries::create_entry(&g, &t, Some("Gray")).unwrap().id;
        let sessions = Sessions::default();
        sessions.insert("g", Session::Group { conn: g, path });

        let list = entries_summary_impl(&sessions, "g", None).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].mention_count, 0);
        let v = serde_json::to_value(&list[0]).unwrap();
        assert_eq!(v["typeId"], t.as_str());
        assert_eq!(v["source"], "own");
        assert_eq!(v["mentionCount"], 0);

        let counts = type_counts_impl(&sessions, "g").unwrap();
        assert_eq!(counts[0].count, 1);
        let names = entry_names_impl(&sessions, "g", std::slice::from_ref(&id)).unwrap();
        assert_eq!(names[0].name, "Gray");
    }
}
