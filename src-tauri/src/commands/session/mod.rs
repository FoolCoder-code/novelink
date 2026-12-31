//! Open, create, inspect and close the folder of this window.

mod create;
mod open;
mod registry;
#[cfg(test)]
mod test_support;

pub use create::{session_create_group_impl, session_create_project_impl};
pub use open::{session_open_group_impl, session_open_project_impl};
pub(crate) use registry::{flush_registry_writes, move_member, record_group, record_project};
#[cfg(test)]
pub(crate) use registry::add_member;

use std::path::Path;
use std::time::Instant;

use crate::ipc_error::IpcError;
use crate::session::{Session, SessionInfo, Sessions};

const DB_FILE: &str = "novelink.db";

fn register(
    sessions: &Sessions,
    label: &str,
    session: Session,
    registry: Option<&Path>,
) -> Result<SessionInfo, IpcError> {
    let info = session.info(registry)?;
    let group_status = info.group_status.as_deref().unwrap_or("-");
    log::info!(
        "session opened kind={} id={} group_status={group_status}",
        info.kind,
        info.id
    );
    sessions.insert(label, session);
    Ok(info)
}

/// Logs the time of each phase, as `session_<kind> phase=... ms=...`.
struct PhaseTimer {
    kind: &'static str,
    at: Instant,
}

impl PhaseTimer {
    fn new(kind: &'static str) -> Self {
        Self { kind, at: Instant::now() }
    }

    fn phase(&mut self, name: &str) {
        let ms = self.at.elapsed().as_secs_f64() * 1000.0;
        log::info!("session_{} phase={name} ms={ms:.2}", self.kind);
        self.at = Instant::now();
    }
}

pub fn session_info_impl(
    sessions: &Sessions,
    label: &str,
    registry: Option<&Path>,
) -> Result<SessionInfo, IpcError> {
    flush_registry_writes();
    sessions.with(label, |s| s.info(registry))
}

pub fn session_close_impl(sessions: &Sessions, label: &str) {
    let mut lap = PhaseTimer::new("close");
    sessions.remove(label);
    lap.phase("drop");
}

#[tauri::command(async)]
pub fn session_create_group(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
    folder: String,
    name: String,
    open: bool,
) -> Result<SessionInfo, IpcError> {
    let registry = super::registry_path(&app).ok();
    session_create_group_impl(
        &state,
        window.label(),
        &folder,
        &name,
        open,
        registry.as_deref(),
    )
}

#[tauri::command(async)]
pub fn session_create_project(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
    folder: String,
    name: String,
    group_folder: Option<String>,
    template: String,
    open: bool,
) -> Result<SessionInfo, IpcError> {
    let registry = super::registry_path(&app).ok();
    session_create_project_impl(
        &state,
        window.label(),
        &folder,
        &name,
        group_folder.as_deref(),
        &template,
        open,
        registry.as_deref(),
    )
}

#[tauri::command(async)]
pub fn session_open_group(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
    folder: String,
) -> Result<SessionInfo, IpcError> {
    let registry = super::registry_path(&app).ok();
    session_open_group_impl(&state, window.label(), &folder, registry.as_deref())
}

#[tauri::command(async)]
pub fn session_open_project(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
    folder: String,
) -> Result<SessionInfo, IpcError> {
    let registry = super::registry_path(&app).ok();
    session_open_project_impl(&state, window.label(), &folder, registry.as_deref())
}

#[tauri::command(async)]
pub fn session_info(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
    app: tauri::AppHandle,
) -> Result<SessionInfo, IpcError> {
    let registry = super::registry_path(&app).ok();
    session_info_impl(&state, window.label(), registry.as_deref())
}

#[tauri::command(async)]
pub fn session_close(
    window: tauri::Window,
    state: tauri::State<'_, Sessions>,
) -> Result<(), IpcError> {
    session_close_impl(&state, window.label());
    Ok(())
}

#[cfg(test)]
mod tests {
    use crate::commands::session::*;
    use std::fs;
    use tempfile::TempDir;
    use crate::commands::session::test_support::*;

    #[test]
    fn group_then_project_round_trip() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));

        let g = session_create_group_impl(&sessions, "w1", &gpath, "G", true, None).unwrap();
        assert_eq!((g.kind.as_str(), g.name.as_str()), ("group", "G"));
        assert_eq!(g.path, gpath);
        assert_eq!(g.group_status, None);
        assert!(!g.id.is_empty());

        let p = session_create_project_impl(
            &sessions,
            "w2",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        assert_eq!((p.kind.as_str(), p.name.as_str()), ("project", "P"));
        assert_eq!(p.path, ppath);
        assert_eq!(p.group_status.as_deref(), Some("attached"));

        let g2 = session_open_group_impl(&sessions, "w1", &gpath, None).unwrap();
        assert_eq!(g2.id, g.id);
        let p2 = session_open_project_impl(&sessions, "w2", &ppath, None).unwrap();
        assert_eq!(p2.id, p.id);
        assert_eq!(p2.group_status.as_deref(), Some("attached"));
        assert_eq!(session_info_impl(&sessions, "w2", None).unwrap(), p2);
    }

    #[test]
    fn two_windows_hold_two_files_and_close_is_per_window() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let a = session_create_group_impl(
            &sessions,
            "a",
            &path_str(&dir.path().join("a")),
            "A",
            true,
            None,
        )
        .unwrap();
        let b = session_create_group_impl(
            &sessions,
            "b",
            &path_str(&dir.path().join("b")),
            "B",
            true,
            None,
        )
        .unwrap();
        assert_ne!(a.id, b.id);

        assert_eq!(session_info_impl(&sessions, "a", None).unwrap(), a);
        session_close_impl(&sessions, "a");
        assert_eq!(session_info_impl(&sessions, "b", None).unwrap(), b);
        let err = session_info_impl(&sessions, "a", None).unwrap_err();
        assert_eq!(err.code, "noSession");
    }

    #[test]
    fn with_on_unknown_label_is_no_session() {
        let sessions = Sessions::default();
        let err = sessions.with("nobody", |_| Ok(())).unwrap_err();
        assert_eq!(err.code, "noSession");
    }

    /// A project in a group, both created in the registry at `reg`. Returns the group id.
    fn grouped_project(sessions: &Sessions, dir: &TempDir, reg: &Path) -> (String, String, String) {
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        let g = session_create_group_impl(sessions, "g", &gpath, "G", true, Some(reg)).unwrap();
        session_create_project_impl(
            sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            Some(reg),
        )
        .unwrap();
        (g.id, gpath, ppath)
    }

    #[test]
    fn project_info_reports_group_id_and_folder() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let (gid, gpath, _) = grouped_project(&sessions, &dir, &reg);
        let info = session_info_impl(&sessions, "p", Some(&reg)).unwrap();
        assert_eq!(info.group_id.as_deref(), Some(gid.as_str()));
        assert_eq!(info.group_folder.as_deref(), Some(gpath.as_str()));
    }

    #[test]
    fn project_info_falls_back_to_group_path_without_registry() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let (gid, gpath, _) = grouped_project(&sessions, &dir, &reg);
        let info = session_info_impl(&sessions, "p", None).unwrap();
        assert_eq!(info.group_id.as_deref(), Some(gid.as_str()));
        assert_eq!(info.group_folder.as_deref(), Some(gpath.as_str()));

        let blocker = dir.path().join("afile");
        fs::write(&blocker, b"").unwrap();
        let broken = blocker.join("app.db");
        let info = session_info_impl(&sessions, "p", Some(&broken)).unwrap();
        assert_eq!(info.group_folder.as_deref(), Some(gpath.as_str()));
    }

    #[test]
    fn project_info_prefers_registry_folder_after_group_moved() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let (_, gpath, _) = grouped_project(&sessions, &dir, &reg);
        let moved = path_str(&dir.path().join("moved"));
        fs::rename(&gpath, &moved).unwrap();
        session_open_group_impl(&sessions, "g", &moved, Some(&reg)).unwrap();

        let info = session_info_impl(&sessions, "p", Some(&reg)).unwrap();
        assert_eq!(info.group_folder.as_deref(), Some(moved.as_str()));
        let info = session_info_impl(&sessions, "p", None).unwrap();
        assert_eq!(info.group_folder.as_deref(), Some(gpath.as_str()));
    }

    #[test]
    fn plain_project_and_group_have_no_group_fields() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let ppath = path_str(&dir.path().join("p"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "blank", true, Some(&reg))
            .unwrap();
        let info = session_info_impl(&sessions, "p", Some(&reg)).unwrap();
        assert_eq!((info.group_id, info.group_folder), (None, None));

        let gpath = path_str(&dir.path().join("g"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, Some(&reg)).unwrap();
        let info = session_info_impl(&sessions, "g", Some(&reg)).unwrap();
        assert_eq!((info.group_id, info.group_folder), (None, None));
    }

    #[test]
    fn session_info_json_uses_camel_case_group_fields() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let (gid, gpath, _) = grouped_project(&sessions, &dir, &reg);
        let info = session_info_impl(&sessions, "p", Some(&reg)).unwrap();
        let json = serde_json::to_value(&info).unwrap();
        assert_eq!(json["groupId"], gid);
        assert_eq!(json["groupFolder"], gpath);
    }
}
