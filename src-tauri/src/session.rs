//! Per-window open files. Each window label holds at most one session.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::db::{GroupStatus, meta_get};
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
}

impl Session {
    pub fn conn(&self) -> &Connection {
        match self {
            Session::Project { conn, .. } | Session::Group { conn, .. } => conn,
        }
    }

    pub fn info(&self) -> Result<SessionInfo, IpcError> {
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
        Ok(SessionInfo {
            kind: kind.into(),
            path: path.to_string_lossy().into_owned(),
            id: meta_get(self.conn(), "id")?.unwrap_or_default(),
            name: meta_get(self.conn(), "name")?.unwrap_or_default(),
            group_status,
        })
    }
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
    /// Replaces any session of this label. The old one is dropped, which closes its file.
    pub fn insert(&self, label: &str, session: Session) {
        let _ = self
            .map()
            .insert(label.to_string(), Arc::new(Mutex::new(session)));
    }

    pub fn remove(&self, label: &str) {
        let _ = self.map().remove(label);
    }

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
        f(&mut session)
    }

    fn map(&self) -> MutexGuard<'_, Map> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
