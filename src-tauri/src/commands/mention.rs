//! Mention resolution command. Logic lives in `db::mention`; `*_impl` resolves the session.

use crate::db::mention::{Resolution, resolve_mention, resolve_mentions};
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
    fn mention_resolve_many_reports_no_session_when_none_open() {
        let sessions = Sessions::default();
        let texts = vec!["@hero".to_string()];
        assert!(mention_resolve_many_impl(&sessions, "w", &texts).is_err());
    }
}
