//! Per-window open files. Each window label holds at most one session.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::db::registry::{list_groups, open_registry};
use crate::db::{GroupStatus, backup, meta_get, now_ms, undo};
use crate::ipc_error::IpcError;

pub enum Session {
    Project {
        conn: Connection,
        group_status: GroupStatus,
        path: PathBuf,
    },
    Group {
        conn: Connection,
        path: PathBuf,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub kind: String,
    pub path: String,
    pub id: String,
    pub name: String,
    pub group_status: Option<String>,
    pub group_id: Option<String>,
    pub group_folder: Option<String>,
}

impl Session {
    pub fn conn(&self) -> &Connection {
        match self {
            Session::Project { conn, .. } | Session::Group { conn, .. } => conn,
        }
    }

    pub fn kind(&self) -> crate::db::Kind {
        match self {
            Session::Project { .. } => crate::db::Kind::Project,
            Session::Group { .. } => crate::db::Kind::Group,
        }
    }

    pub fn conn_mut(&mut self) -> &mut Connection {
        match self {
            Session::Project { conn, .. } | Session::Group { conn, .. } => conn,
        }
    }

    /// Kind and `meta.id`, for logs.
    pub fn describe(&self) -> String {
        let kind = match self {
            Session::Project { .. } => "project",
            Session::Group { .. } => "group",
        };
        let id = meta_get(self.conn(), "id")
            .ok()
            .flatten()
            .unwrap_or_default();
        format!("kind={kind} id={id}")
    }

    /// The registry, when given, is preferred for a project's group folder.
    pub fn info(&self, registry: Option<&Path>) -> Result<SessionInfo, IpcError> {
        let (kind, path, group_status) = match self {
            Session::Project {
                group_status, path, ..
            } => (
                "project",
                path,
                Some(status_name(*group_status).to_string()),
            ),
            Session::Group { path, .. } => ("group", path, None),
        };
        let (group_id, group_folder) = match self {
            Session::Project { .. } => project_group(self.conn(), registry)?,
            Session::Group { .. } => (None, None),
        };
        Ok(SessionInfo {
            kind: kind.into(),
            path: path.to_string_lossy().into_owned(),
            id: meta_get(self.conn(), "id")?.unwrap_or_default(),
            name: meta_get(self.conn(), "name")?.unwrap_or_default(),
            group_status,
            group_id,
            group_folder,
        })
    }
}

/// The project's group id and folder. The registry's folder wins while it still holds the group.
fn project_group(
    conn: &Connection,
    registry: Option<&Path>,
) -> Result<(Option<String>, Option<String>), IpcError> {
    let Some(group_id) = meta_get(conn, "group_id")? else {
        return Ok((None, None));
    };
    let from_registry = registry
        .and_then(|path| open_registry(path).ok())
        .and_then(|reg| list_groups(&reg).ok())
        .and_then(|groups| {
            groups
                .into_iter()
                .find(|g| g.id == group_id && !g.missing)
                .map(|g| g.path)
        });
    let folder = from_registry.or_else(|| {
        let group_path = meta_get(conn, "group_path").ok().flatten()?;
        Path::new(&group_path)
            .parent()
            .filter(|d| !d.as_os_str().is_empty())
            .map(|d| d.to_string_lossy().into_owned())
    });
    Ok((Some(group_id), folder))
}

/// Backs the file up if it changed and backups are on, then logs the close. The file closes when the last handle drops.
fn close(slot: &Arc<Mutex<Session>>) {
    let session = slot.lock().unwrap_or_else(PoisonError::into_inner);
    backup::on_close(session.conn());
    log::info!("session closed {}", session.describe());
}

fn status_name(status: GroupStatus) -> &'static str {
    match status {
        GroupStatus::None => "none",
        GroupStatus::Attached => "attached",
        GroupStatus::Unavailable => "unavailable",
        GroupStatus::IdMismatch => "idMismatch",
    }
}

type Map = HashMap<String, Arc<Mutex<Session>>>;

#[derive(Default)]
pub struct Sessions(Mutex<Map>);

impl Sessions {
    /// Replaces any session of this label. The old one is closed as `remove` closes it.
    /// A project starts its undo history here.
    pub fn insert(&self, label: &str, session: Session) {
        if let Session::Project { conn, .. } = &session {
            if let Err(e) = undo::start(conn) {
                log::error!("undo history not started: {e}");
            }
        }
        let old = self.map().insert(label.to_string(), Arc::new(Mutex::new(session)));
        if let Some(slot) = old {
            close(&slot);
        }
    }

    /// Logs the close only when a session of this label was actually removed.
    pub fn remove(&self, label: &str) {
        // The map lock is released before the close, which may take a while to back up the file.
        let removed = self.map().remove(label);
        if let Some(slot) = removed {
            close(&slot);
        }
    }

    /// Runs `f` on every open session in turn, with its window label, without touching the undo history.
    pub fn for_each(&self, mut f: impl FnMut(&str, &Session)) {
        let slots: Vec<_> = self.map().iter().map(|(label, slot)| (label.clone(), slot.clone())).collect();
        for (label, slot) in slots {
            f(&label, &slot.lock().unwrap_or_else(PoisonError::into_inner));
        }
    }

    /// Runs one command on the session. What it changed in a project becomes one undo step.
    pub fn with<T>(
        &self,
        label: &str,
        f: impl FnOnce(&mut Session) -> Result<T, IpcError>,
    ) -> Result<T, IpcError> {
        // The map lock is released at the end of this statement, before the session lock.
        let slot = self
            .map()
            .get(label)
            .cloned()
            .ok_or_else(IpcError::no_session)?;
        let mut session = slot.lock().unwrap_or_else(PoisonError::into_inner);
        let began = now_ms();
        let result = f(&mut session);
        if let Session::Project { conn, .. } = &*session {
            if let Err(e) = undo::close_step(conn, began) {
                log::error!("undo step not closed: {e}");
            }
        }
        result
    }

    /// True when a window holds this group, or a project that belongs to it.
    pub fn group_in_use(&self, group_id: &str) -> bool {
        let slots: Vec<_> = self.map().values().cloned().collect();
        slots.iter().any(|slot| {
            let session = slot.lock().unwrap_or_else(PoisonError::into_inner);
            let key = match &*session {
                Session::Group { .. } => "id",
                Session::Project { .. } => "group_id",
            };
            meta_get(session.conn(), key).ok().flatten().as_deref() == Some(group_id)
        })
    }

    /// True when a window other than `label` has the project of this `meta.id` open.
    pub fn project_open_elsewhere(&self, project_id: &str, label: &str) -> bool {
        let slots: Vec<_> = self.map().iter().filter(|(l, _)| l.as_str() != label).map(|(_, s)| s.clone()).collect();
        slots.iter().any(|slot| {
            let session = slot.lock().unwrap_or_else(PoisonError::into_inner);
            matches!(&*session, Session::Project { .. })
                && meta_get(session.conn(), "id").ok().flatten().as_deref() == Some(project_id)
        })
    }

    fn map(&self) -> MutexGuard<'_, Map> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
