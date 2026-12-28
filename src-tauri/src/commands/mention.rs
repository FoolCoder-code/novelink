//! Mention resolution command. Logic lives in `db::mention`; `*_impl` resolves the session.

use crate::db::mention::{Resolution, resolve_mention, resolve_mentions};
use crate::db::mention_ids::{IdRef, IdResolution, convert_literal_texts, resolve_ids};
use crate::ipc_error::IpcError;
use crate::session::Sessions;

pub fn mention_resolve_impl(
    sessions: &Sessions,
    label: &str,
    text: &str,
) -> Result<Resolution, IpcError> {
    sessions.with(label, |s| Ok(resolve_mention(s.conn(), text)?))
}

pub fn mention_resolve_many_impl(
    sessions: &Sessions,
    label: &str,
    texts: &[String],
) -> Result<Vec<Resolution>, IpcError> {
    sessions.with(label, |s| Ok(resolve_mentions(s.conn(), texts)?))
}

pub fn mention_resolve_ids_impl(
    sessions: &Sessions,
    label: &str,
    refs: &[IdRef],
) -> Result<Vec<IdResolution>, IpcError> {
    sessions.with(label, |s| Ok(resolve_ids(s.conn(), refs)?))
}

pub fn mention_convert_literals_impl(
    sessions: &Sessions,
    label: &str,
    texts: &[String],
) -> Result<Vec<String>, IpcError> {
    sessions.with(label, |s| Ok(convert_literal_texts(s.conn(), texts)?))
}

#[tauri::command(async)]
pub fn mention_resolve_ids(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    refs: Vec<IdRef>,
) -> Result<Vec<IdResolution>, IpcError> {
    mention_resolve_ids_impl(&state, window.label(), &refs)
}

#[tauri::command(async)]
pub fn mention_convert_literals(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    texts: Vec<String>,
) -> Result<Vec<String>, IpcError> {
    mention_convert_literals_impl(&state, window.label(), &texts)
}

#[tauri::command(async)]
pub fn mention_resolve(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    text: String,
) -> Result<Resolution, IpcError> {
    mention_resolve_impl(&state, window.label(), &text)
}

#[tauri::command(async)]
pub fn mention_resolve_many(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    texts: Vec<String>,
) -> Result<Vec<Resolution>, IpcError> {
    mention_resolve_many_impl(&state, window.label(), &texts)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mention_resolve_reports_no_session_when_none_open() {
        let sessions = Sessions::default();
        assert!(mention_resolve_impl(&sessions, "w", "@hero").is_err());
    }

    #[test]
    fn mention_ids_commands_report_no_session_when_none_open() {
        let sessions = Sessions::default();
        let refs = vec![IdRef {
            entry_id: "e".into(),
            alias_value_id: None,
            relation: None,
            slot_id: None,
        }];
        assert!(mention_resolve_ids_impl(&sessions, "w", &refs).is_err());
        assert!(mention_convert_literals_impl(&sessions, "w", &["@x".to_string()]).is_err());
    }

    #[test]
    fn mention_resolve_many_reports_no_session_when_none_open() {
        let sessions = Sessions::default();
        let texts = vec!["@hero".to_string()];
        assert!(mention_resolve_many_impl(&sessions, "w", &texts).is_err());
    }
}
