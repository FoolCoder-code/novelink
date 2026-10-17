//! Graph commands. Logic lives in `db::graph` and `db::graph_settings`; `*_impl` resolves the session.

use crate::db::graph::{self, GraphData, GraphPosition};
use crate::db::graph_settings::{GraphSettings, GraphSettingsPatch, settings_get, settings_patch};
use crate::ipc_error::IpcError;
use crate::session::Sessions;

pub fn graph_data_impl(sessions: &Sessions, label: &str) -> Result<GraphData, IpcError> {
    sessions.with(label, |s| Ok(graph::graph_data(s.conn())?))
}

pub fn graph_positions_get_impl(
    sessions: &Sessions,
    label: &str,
) -> Result<Vec<GraphPosition>, IpcError> {
    sessions.with(label, |s| Ok(graph::positions_all(s.conn())?))
}

pub fn graph_positions_set_impl(
    sessions: &Sessions,
    label: &str,
    positions: &[GraphPosition],
) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(graph::positions_set(s.conn(), positions)?))
}

pub fn graph_positions_clear_impl(sessions: &Sessions, label: &str) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(graph::positions_clear(s.conn())?))
}

pub fn graph_settings_get_impl(
    sessions: &Sessions,
    label: &str,
) -> Result<GraphSettings, IpcError> {
    sessions.with(label, |s| Ok(settings_get(s.conn())?))
}

pub fn graph_settings_set_impl(
    sessions: &Sessions,
    label: &str,
    patch: &GraphSettingsPatch,
) -> Result<GraphSettings, IpcError> {
    sessions.with(label, |s| Ok(settings_patch(s.conn(), patch)?))
}

#[tauri::command(async)]
pub fn graph_data(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<GraphData, IpcError> {
    graph_data_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn graph_positions_get(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<GraphPosition>, IpcError> {
    graph_positions_get_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn graph_positions_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    positions: Vec<GraphPosition>,
) -> Result<(), IpcError> {
    graph_positions_set_impl(&state, window.label(), &positions)
}

#[tauri::command(async)]
pub fn graph_positions_clear(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<(), IpcError> {
    graph_positions_clear_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn graph_settings_get(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<GraphSettings, IpcError> {
    graph_settings_get_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn graph_settings_set(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    patch: GraphSettingsPatch,
) -> Result<GraphSettings, IpcError> {
    graph_settings_set_impl(&state, window.label(), &patch)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn graph_commands_report_no_session_when_none_open() {
        let sessions = Sessions::default();
        let patch = GraphSettingsPatch::default();
        assert!(graph_data_impl(&sessions, "w").is_err());
        assert!(graph_positions_get_impl(&sessions, "w").is_err());
        assert!(graph_positions_set_impl(&sessions, "w", &[]).is_err());
        assert!(graph_positions_clear_impl(&sessions, "w").is_err());
        assert!(graph_settings_get_impl(&sessions, "w").is_err());
        assert!(graph_settings_set_impl(&sessions, "w", &patch).is_err());
    }
}
