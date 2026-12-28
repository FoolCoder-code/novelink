//! Error type returned to the frontend.

use serde::Serialize;

use crate::db::DbError;
use crate::logging;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IpcError {
    pub code: String,
    pub message: String,
}

impl IpcError {
    /// Every error sent to the frontend is logged here, at error level.
    fn logged(code: &str, message: String) -> Self {
        log::error!("{}", logging::ipc_error_line(code, &message));
        Self {
            code: code.into(),
            message,
        }
    }

    pub fn no_session() -> Self {
        Self::logged("noSession", "no file is open in this window".into())
    }
}

impl From<DbError> for IpcError {
    fn from(e: DbError) -> Self {
        let code = match e {
            DbError::NotFound(_) => "notFound",
            DbError::Invalid(_) => "invalid",
            DbError::NewerSchema { .. } => "newerSchema",
            DbError::PathExists => "pathExists",
            DbError::WrongKind { .. } => "wrongKind",
            DbError::Sqlite(_) => "sqlite",
            DbError::HandlesInUse(ref handles) => {
                let named: Vec<String> = handles.iter().map(|h| format!("@{h}")).collect();
                return Self::logged("handleClash", named.join("、"));
            }
            DbError::Refused(code) => return Self::logged(code, String::new()),
            DbError::CalendarsInUse(ref names) => return Self::logged("calendarClash", names.join("、")),
        };
        Self::logged(code, e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_db_error_serializes_to_code_and_message() {
        let cases = [
            (DbError::Sqlite(rusqlite::Error::InvalidQuery), "sqlite"),
            (
                DbError::NewerSchema {
                    found: 3,
                    supported: 2,
                },
                "newerSchema",
            ),
            (
                DbError::WrongKind {
                    expected: "group",
                    found: Some("project".into()),
                },
                "wrongKind",
            ),
            (DbError::PathExists, "pathExists"),
            (DbError::NotFound("entry type x".into()), "notFound"),
            (DbError::Invalid("name is empty".into()), "invalid"),
            (DbError::HandlesInUse(vec!["Hero".into()]), "handleClash"),
            (DbError::Refused("holdsGroupData"), "holdsGroupData"),
            (DbError::CalendarsInUse(vec!["星曆".into()]), "calendarClash"),
        ];
        for (err, code) in cases {
            let v = serde_json::to_value(IpcError::from(err)).unwrap();
            assert_eq!(v.as_object().unwrap().len(), 2);
            assert_eq!(v["code"], code);
            assert!(v["message"].is_string());
        }
    }

    #[test]
    fn shared_handles_reach_the_frontend_as_a_list_of_handles() {
        let err = IpcError::from(DbError::HandlesInUse(vec!["Hero".into(), "林".into()]));
        assert_eq!((err.code.as_str(), err.message.as_str()), ("handleClash", "@Hero、@林"));
    }

    #[test]
    fn sqlite_message_is_display_only() {
        let err = IpcError::from(DbError::Sqlite(rusqlite::Error::InvalidQuery));
        assert_eq!(err.message, "sqlite: Query is not read-only");
    }

    #[test]
    fn no_session_shape() {
        let v = serde_json::to_value(IpcError::no_session()).unwrap();
        assert_eq!(v["code"], "noSession");
        assert_eq!(v["message"], "no file is open in this window");
    }
}
