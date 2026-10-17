//! Entry list read-model commands. Logic lives in `db::summary`; `*_impl` resolves the session.

use crate::db::summary::{self, EntryName, EntrySummary, OverviewAttention, TypeCount};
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

pub fn relation_count_impl(sessions: &Sessions, label: &str) -> Result<i64, IpcError> {
    sessions.with(label, |s| Ok(summary::relation_count(s.conn())?))
}

pub fn overview_attention_impl(
    sessions: &Sessions,
    label: &str,
) -> Result<OverviewAttention, IpcError> {
    sessions.with(label, |s| Ok(summary::overview_attention(s.conn())?))
}

#[tauri::command(async)]
pub fn entries_summary(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    type_id: Option<String>,
) -> Result<Vec<EntrySummary>, IpcError> {
    entries_summary_impl(&state, window.label(), type_id.as_deref())
}

#[tauri::command(async)]
pub fn type_counts(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<TypeCount>, IpcError> {
    type_counts_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn entry_names(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    ids: Vec<String>,
) -> Result<Vec<EntryName>, IpcError> {
    entry_names_impl(&state, window.label(), &ids)
}

#[tauri::command(async)]
pub fn relation_count(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<i64, IpcError> {
    relation_count_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn overview_attention(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<OverviewAttention, IpcError> {
    overview_attention_impl(&state, window.label())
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
        assert_eq!(
            relation_count_impl(&sessions, "w").unwrap_err().code,
            "noSession"
        );
        assert_eq!(
            overview_attention_impl(&sessions, "w").unwrap_err().code,
            "noSession"
        );
    }

    #[test]
    fn group_session_reads_and_serializes_camel_case() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("g.db");
        let g = create_group(&path, "G").unwrap();
        let t = create_type(&g, "角色", "entity-character", "circle").unwrap().id;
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

    #[test]
    fn overview_reads_count_relations_and_attention_on_group_session() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("g.db");
        let g = create_group(&path, "G").unwrap();
        let t = create_type(&g, "角色", "entity-character", "circle").unwrap().id;
        let a = entries::create_entry(&g, &t, Some("Gray")).unwrap().id;
        let b = entries::create_entry(&g, &t, Some("Hal")).unwrap().id;
        crate::db::relations::create_relation(&g, &a, &b, "師徒").unwrap();
        let sessions = Sessions::default();
        sessions.insert("g", Session::Group { conn: g, path });

        assert_eq!(relation_count_impl(&sessions, "g").unwrap(), 1);
        let attention = overview_attention_impl(&sessions, "g").unwrap();
        assert!(attention.isolated_entries.is_empty());
        let mut unplaced: Vec<&str> = attention
            .characters_outside_events
            .iter()
            .map(|e| e.name.as_str())
            .collect();
        unplaced.sort();
        assert_eq!(unplaced, vec!["Gray", "Hal"]);
        let v = serde_json::to_value(&attention).unwrap();
        assert!(v["charactersOutsideEvents"].is_array());
    }
}
