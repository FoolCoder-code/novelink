//! Moves an entry between a project and its group. Only from a project window whose group is attached.

use std::path::PathBuf;

use rusqlite::Connection;

use crate::db::effective_entries::{EffectiveEntry, get_effective_entry};
use crate::db::entry_move::{self, Direction, MovePreview};
use crate::db::{DbError, GroupStatus, meta_get};
use crate::ipc_error::IpcError;
use crate::session::{Session, Sessions};

const GROUP_WINDOW: &str = "移動條目只能在專案視窗進行 Entries move only from a project window";
const CONFIRM_CODE: &str = "confirmRequired";
const CONFIRM_MESSAGE: &str =
    "此移動會改動群組關係或事件 The move changes group relations or events";

/// The project's connection and its group file. Refuses group windows and projects without an available group.
fn project_context(session: &Session) -> Result<(&Connection, PathBuf), IpcError> {
    match session {
        Session::Project {
            conn,
            group_status: GroupStatus::Attached,
            ..
        } => {
            let path = meta_get(conn, "group_path")?
                .ok_or_else(|| DbError::Invalid(entry_move::NO_GROUP.into()))?;
            Ok((conn, PathBuf::from(path)))
        }
        Session::Project { .. } => Err(DbError::Invalid(entry_move::NO_GROUP.into()).into()),
        Session::Group { .. } => Err(DbError::Invalid(GROUP_WINDOW.into()).into()),
    }
}

/// Group relations and group events change, so the confirm dialog must be answered.
fn needs_confirm(preview: &MovePreview) -> bool {
    preview.affects_group_relations || preview.group_event_links > 0
}

pub fn entry_move_preview_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
) -> Result<MovePreview, IpcError> {
    sessions.with(label, |s| {
        let (conn, _) = project_context(s)?;
        Ok(entry_move::preview(conn, id)?)
    })
}

pub fn entry_move_to_group_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
) -> Result<EffectiveEntry, IpcError> {
    sessions.with(label, |s| {
        let (conn, group_path) = project_context(s)?;
        log::info!("entry move started direction=toGroup");
        let group = entry_move::open_group_for(conn, &group_path)?;
        entry_move::move_to_group(conn, &group, id)?;
        log::info!("entry move finished direction=toGroup");
        Ok(get_effective_entry(conn, id)?)
    })
}

pub fn entry_move_to_project_impl(
    sessions: &Sessions,
    label: &str,
    id: &str,
    confirm: bool,
) -> Result<EffectiveEntry, IpcError> {
    sessions.with(label, |s| {
        let (conn, group_path) = project_context(s)?;
        let preview = entry_move::preview(conn, id)?;
        if preview.direction != Direction::ToProject {
            return Err(DbError::Invalid(entry_move::NOT_GROUP.into()).into());
        }
        if let Some(reason) = preview.blocked_reason.clone() {
            return Err(DbError::Invalid(reason).into());
        }
        if needs_confirm(&preview) && !confirm {
            log::info!("entry move to project needs confirmation");
            return Err(IpcError {
                code: CONFIRM_CODE.into(),
                message: CONFIRM_MESSAGE.into(),
            });
        }
        log::info!("entry move started direction=toProject");
        let group = entry_move::open_group_for(conn, &group_path)?;
        entry_move::move_to_project(conn, &group, id)?;
        log::info!("entry move finished direction=toProject");
        Ok(get_effective_entry(conn, id)?)
    })
}

#[tauri::command(async)]
pub fn entry_move_preview(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<MovePreview, IpcError> {
    entry_move_preview_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn entry_move_to_group(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
) -> Result<EffectiveEntry, IpcError> {
    entry_move_to_group_impl(&state, window.label(), &id)
}

#[tauri::command(async)]
pub fn entry_move_to_project(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    id: String,
    confirm: bool,
) -> Result<EffectiveEntry, IpcError> {
    entry_move_to_project_impl(&state, window.label(), &id, confirm)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::session::{session_create_group_impl, session_create_project_impl};
    use crate::db::effective_entries::EntrySource;
    use crate::db::entries::create_entry;
    use tempfile::TempDir;

    /// Group `g` with type `tm1` and two entries joined by a group relation, and project `p` attached to it.
    fn grouped(sessions: &Sessions, dir: &TempDir) -> (String, String) {
        let gpath = dir.path().join("g").to_string_lossy().into_owned();
        let ppath = dir.path().join("p").to_string_lossy().into_owned();
        session_create_group_impl(sessions, "g", &gpath, "G", true, None).unwrap();
        session_create_project_impl(
            sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        sessions
            .with("g", |s| {
                s.conn().execute_batch(
                    "INSERT INTO entry_types (id, name, color, shape, sort) VALUES ('tm1', 'T', '#fff', 'circle', 0);",
                )
                .map_err(DbError::from)?;
                let ann = create_entry(s.conn(), "tm1", Some("Ann"))?.id;
                let bob = create_entry(s.conn(), "tm1", Some("Bob"))?.id;
                s.conn().execute(
                    "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at, bidirectional)
                     VALUES ('r1', ?1, ?2, 'friend', 0, 0)",
                    [&ann, &bob],
                ).map_err(DbError::from)?;
                Ok::<_, IpcError>((ann, bob))
            })
            .unwrap()
    }

    #[test]
    fn group_window_is_refused_with_one_message() {
        let sessions = Sessions::default();
        let dir = TempDir::new().unwrap();
        let (ann, _) = grouped(&sessions, &dir);
        let err = entry_move_preview_impl(&sessions, "g", &ann).unwrap_err();
        assert_eq!(err.code, "invalid");
        assert!(err.message.ends_with(GROUP_WINDOW), "{}", err.message);
    }

    #[test]
    fn project_without_group_is_refused() {
        let sessions = Sessions::default();
        let dir = TempDir::new().unwrap();
        let ppath = dir.path().join("solo").to_string_lossy().into_owned();
        session_create_project_impl(&sessions, "solo", &ppath, "P", None, "blank", true, None)
            .unwrap();
        let err = entry_move_preview_impl(&sessions, "solo", "x").unwrap_err();
        assert!(
            err.message.ends_with(entry_move::NO_GROUP),
            "{}",
            err.message
        );
    }

    #[test]
    fn group_entry_with_group_relation_needs_confirm_before_moving_to_project() {
        let sessions = Sessions::default();
        let dir = TempDir::new().unwrap();
        let (ann, _) = grouped(&sessions, &dir);
        let err = entry_move_to_project_impl(&sessions, "p", &ann, false).unwrap_err();
        assert_eq!(err.code, CONFIRM_CODE);
        let still = sessions
            .with("p", |s| Ok(get_effective_entry(s.conn(), &ann)?))
            .unwrap();
        assert_eq!(still.source, EntrySource::Group);

        let moved = entry_move_to_project_impl(&sessions, "p", &ann, true).unwrap();
        assert_eq!(moved.source, EntrySource::Own);
    }

    #[test]
    fn project_entry_moves_to_group_without_confirm() {
        let sessions = Sessions::default();
        let dir = TempDir::new().unwrap();
        grouped(&sessions, &dir);
        let own = sessions
            .with("p", |s| Ok(create_entry(s.conn(), "tm1", Some("Dee"))?.id))
            .unwrap();
        let moved = entry_move_to_group_impl(&sessions, "p", &own).unwrap();
        assert_eq!(moved.source, EntrySource::Group);
    }

    #[test]
    fn blocked_move_is_refused_even_with_confirm() {
        let sessions = Sessions::default();
        let dir = TempDir::new().unwrap();
        grouped(&sessions, &dir);
        let own = sessions
            .with("p", |s| {
                s.conn().execute(
                    "INSERT INTO main.entry_types (id, name, color, shape, sort) VALUES ('ot', 'O', '#000', 'square', 0)",
                    [],
                ).map_err(DbError::from)?;
                Ok(create_entry(s.conn(), "ot", Some("Own"))?.id)
            })
            .unwrap();
        let err = entry_move_to_group_impl(&sessions, "p", &own).unwrap_err();
        assert!(
            err.message.ends_with(entry_move::TYPE_ONLY_IN_PROJECT),
            "{}",
            err.message
        );
        let err = entry_move_to_project_impl(&sessions, "p", &own, true).unwrap_err();
        assert!(
            err.message.ends_with(entry_move::NOT_GROUP),
            "{}",
            err.message
        );
    }

    #[test]
    fn preview_serializes_the_fields_the_dialog_reads() {
        let sessions = Sessions::default();
        let dir = TempDir::new().unwrap();
        let (ann, _) = grouped(&sessions, &dir);
        let preview = entry_move_preview_impl(&sessions, "p", &ann).unwrap();
        let json = serde_json::to_value(&preview).unwrap();
        assert_eq!(json["direction"], "toProject");
        assert_eq!(json["affectsGroupRelations"], true);
        assert_eq!(json["relationsMoved"], 1);
        assert!(json["blockedReason"].is_null());
    }

    #[test]
    fn opening_the_project_finishes_a_move_left_in_progress() {
        let sessions = Sessions::default();
        let dir = TempDir::new().unwrap();
        let (_, _) = grouped(&sessions, &dir);
        sessions
            .with("p", |s| {
                s.conn().execute(
                    "INSERT INTO main.entry_moves (entry_id, direction, started_at) VALUES ('ghost', 'to_group', 0)",
                    [],
                ).map_err(DbError::from)?;
                Ok(())
            })
            .unwrap();
        sessions.remove("p");
        let ppath = dir.path().join("p").to_string_lossy().into_owned();
        crate::commands::session::session_open_project_impl(&sessions, "p", &ppath, None).unwrap();
        let left = sessions
            .with("p", |s| {
                Ok(s.conn()
                    .query_row("SELECT count(*) FROM main.entry_moves", [], |r| {
                        r.get::<_, i64>(0)
                    })
                    .map_err(DbError::from)?)
            })
            .unwrap();
        assert_eq!(left, 0);
    }
}
