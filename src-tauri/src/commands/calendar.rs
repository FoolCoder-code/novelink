//! Calendar ruleset commands. Logic lives in `db::calendar`; `*_impl` resolves the session and its origin.

use crate::db::calendar::{
    DateTimeParts, EffectiveRuleset, Origin, RulesetInput, Violation, create_ruleset,
    delete_ruleset, get_ruleset, list_rulesets, reorder_rulesets, update_ruleset, validate_datetime,
};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

/// A project's own rulesets are project-owned. A group's own rulesets are group-owned.
fn own_origin(session: &Session) -> Origin {
    match session {
        Session::Project { .. } => Origin::Project,
        Session::Group { .. } => Origin::Group,
    }
}

pub fn calendar_rulesets_list_impl(
    sessions: &Sessions,
    label: &str,
) -> Result<Vec<EffectiveRuleset>, IpcError> {
    sessions.with(label, |s| Ok(list_rulesets(s.conn(), own_origin(s))?))
}

pub fn calendar_ruleset_create_impl(
    sessions: &Sessions,
    label: &str,
    input: &RulesetInput,
) -> Result<EffectiveRuleset, IpcError> {
    sessions.with(label, |s| Ok(EffectiveRuleset::new(create_ruleset(s.conn(), input)?, own_origin(s))))
}

pub fn calendar_ruleset_update_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    input: &RulesetInput,
) -> Result<EffectiveRuleset, IpcError> {
    sessions.with(label, |s| Ok(EffectiveRuleset::new(update_ruleset(s.conn(), id, input)?, own_origin(s))))
}

pub fn calendar_ruleset_delete_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(delete_ruleset(s.conn(), id)?))
}

pub fn calendar_rulesets_reorder_impl(
    sessions: &Sessions,
    label: &str,
    ids: &[String],
) -> Result<(), IpcError> {
    sessions.with(label, |s| Ok(reorder_rulesets(s.conn(), ids)?))
}

pub fn calendar_validate_impl(
    sessions: &Sessions,
    label: &str,
    ruleset_id: &str,
    parts: &DateTimeParts,
) -> Result<Vec<Violation>, IpcError> {
    sessions.with(label, |s| {
        let found = get_ruleset(s.conn(), ruleset_id, own_origin(s))?;
        Ok(validate_datetime(&found.ruleset, parts))
    })
}

#[tauri::command(async)]
pub fn calendar_rulesets_list(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<Vec<EffectiveRuleset>, IpcError> {
    calendar_rulesets_list_impl(&state, window.label())
}

#[tauri::command(async)]
pub fn calendar_ruleset_create(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    input: RulesetInput,
) -> Result<EffectiveRuleset, IpcError> {
    calendar_ruleset_create_impl(&state, window.label(), &input)
}

#[tauri::command(async)]
pub fn calendar_ruleset_update(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    input: RulesetInput,
) -> Result<EffectiveRuleset, IpcError> {
    calendar_ruleset_update_impl(&state, window.label(), &id, &input)
}

#[tauri::command(async)]
pub fn calendar_ruleset_delete(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<(), IpcError> {
    calendar_ruleset_delete_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn calendar_rulesets_reorder(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    ids: Vec<String>,
) -> Result<(), IpcError> {
    calendar_rulesets_reorder_impl(&state, window.label(), &ids)
}

#[tauri::command(async)]
pub fn calendar_validate(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    ruleset_id: String,
    parts: DateTimeParts,
) -> Result<Vec<Violation>, IpcError> {
    calendar_validate_impl(&state, window.label(), &ruleset_id, &parts)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calendar_list_reports_no_session_when_none_open() {
        let sessions = Sessions::default();
        assert!(calendar_rulesets_list_impl(&sessions, "w").is_err());
    }

    #[test]
    fn calendar_validate_reports_no_session_when_none_open() {
        let sessions = Sessions::default();
        let parts = DateTimeParts::default();
        assert!(calendar_validate_impl(&sessions, "w", "gregorian", &parts).is_err());
    }
}
