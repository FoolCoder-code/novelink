use std::path::Path;

use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::Serialize;

use crate::ipc_error::IpcError;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderCheck {
    pub has_database: bool,
    pub kind: Option<String>,
    pub id: Option<String>,
    pub name: Option<String>,
}

#[tauri::command(async)]
pub fn registry_check_folder(folder: String) -> Result<FolderCheck, IpcError> {
    check_folder_impl(Path::new(&folder))
}

/// Reads `meta` without migrating. A file that is not a Novelink database is `invalid`.
pub fn check_folder_impl(folder: &Path) -> Result<FolderCheck, IpcError> {
    let db = folder.join("novelink.db");
    if !db.exists() {
        return Ok(FolderCheck {
            has_database: false,
            kind: None,
            id: None,
            name: None,
        });
    }
    let conn =
        Connection::open_with_flags(&db, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(not_novelink)?;
    let meta = |key: &str| -> Result<Option<String>, IpcError> {
        conn.query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0))
            .optional()
            .map_err(not_novelink)
    };
    Ok(FolderCheck {
        has_database: true,
        kind: meta("kind")?,
        id: meta("id")?,
        name: meta("name")?,
    })
}

fn not_novelink(e: rusqlite::Error) -> IpcError {
    IpcError {
        code: "invalid".into(),
        message: format!("not a Novelink file: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::registry::test_support::*;
    use crate::db::{create_group, create_project, meta_get, open_project};
    use std::fs;

    #[test]
    fn check_folder_without_database_reports_none() {
        let dir = tempfile::tempdir().unwrap();
        let missing = check_folder_impl(&dir.path().join("nope")).unwrap();
        assert_eq!(
            missing,
            FolderCheck {
                has_database: false,
                kind: None,
                id: None,
                name: None
            }
        );
        let empty = folder(dir.path(), "empty", false);
        assert!(!check_folder_impl(Path::new(&empty)).unwrap().has_database);
    }

    #[test]
    fn check_folder_reads_project_meta() {
        let dir = tempfile::tempdir().unwrap();
        let pdir = dir.path().join("p");
        fs::create_dir_all(&pdir).unwrap();
        drop(create_project(&pdir.join("novelink.db"), "Book", None).unwrap());
        let expected_id = {
            let (conn, _) = open_project(&pdir.join("novelink.db")).unwrap();
            meta_get(&conn, "id").unwrap().unwrap()
        };
        let check = check_folder_impl(&pdir).unwrap();
        assert!(check.has_database);
        assert_eq!(check.kind.as_deref(), Some("project"));
        assert_eq!(check.id, Some(expected_id));
        assert_eq!(check.name.as_deref(), Some("Book"));
    }

    #[test]
    fn check_folder_reads_group_meta() {
        let dir = tempfile::tempdir().unwrap();
        let gdir = dir.path().join("g");
        fs::create_dir_all(&gdir).unwrap();
        drop(create_group(&gdir.join("novelink.db"), "Series").unwrap());
        let check = check_folder_impl(&gdir).unwrap();
        assert_eq!(check.kind.as_deref(), Some("group"));
        assert!(check.id.is_some());
        assert_eq!(check.name.as_deref(), Some("Series"));
    }

    #[test]
    fn check_folder_rejects_non_database_file() {
        let dir = tempfile::tempdir().unwrap();
        let fdir = folder(dir.path(), "junk", false);
        fs::write(
            Path::new(&fdir).join("novelink.db"),
            b"this is plain text, not sqlite",
        )
        .unwrap();
        assert_eq!(
            check_folder_impl(Path::new(&fdir)).unwrap_err().code,
            "invalid"
        );
    }
}
