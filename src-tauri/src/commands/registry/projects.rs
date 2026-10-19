use std::path::Path;

use crate::commands::session::flush_registry_writes;
use crate::db::registry::{self, ProjectRecord};
use crate::ipc_error::IpcError;

#[tauri::command(async)]
pub fn registry_projects(app: tauri::AppHandle) -> Result<Vec<ProjectRecord>, IpcError> {
    registry_projects_impl(&crate::commands::registry_path(&app)?)
}

pub fn registry_projects_impl(registry: &Path) -> Result<Vec<ProjectRecord>, IpcError> {
    flush_registry_writes();
    Ok(registry::list_projects(&registry::open_registry(
        registry,
    )?)?)
}

#[tauri::command(async)]
pub fn registry_archive(app: tauri::AppHandle, id: String, archived: bool) -> Result<(), IpcError> {
    registry_archive_impl(&crate::commands::registry_path(&app)?, &id, archived)
}

pub fn registry_archive_impl(registry: &Path, id: &str, archived: bool) -> Result<(), IpcError> {
    Ok(registry::set_archived(
        &registry::open_registry(registry)?,
        id,
        archived,
    )?)
}

#[tauri::command(async)]
pub fn registry_forget_project(app: tauri::AppHandle, id: String) -> Result<(), IpcError> {
    registry_forget_project_impl(&crate::commands::registry_path(&app)?, &id)
}

pub fn registry_forget_project_impl(registry: &Path, id: &str) -> Result<(), IpcError> {
    Ok(registry::forget_project(
        &registry::open_registry(registry)?,
        id,
    )?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::registry::registry_groups_impl;
    use crate::commands::registry::test_support::*;

    #[test]
    fn empty_registry_lists_empty() {
        let dir = tempfile::tempdir().unwrap();
        let reg = registry_at(dir.path());
        assert!(registry_projects_impl(&reg).unwrap().is_empty());
        assert!(registry_groups_impl(&reg).unwrap().is_empty());
    }

    #[test]
    fn registry_file_is_created_on_first_use_with_missing_parent() {
        let dir = tempfile::tempdir().unwrap();
        let reg = dir.path().join("a").join("b").join("app.db");
        assert!(!reg.exists());
        registry_projects_impl(&reg).unwrap();
        assert!(reg.exists());
    }

    #[test]
    fn lists_report_missing_flags() {
        let dir = tempfile::tempdir().unwrap();
        let reg = registry_at(dir.path());
        let conn = registry::open_registry(&reg).unwrap();
        let p_ok = folder(dir.path(), "p-ok", true);
        let p_gone = folder(dir.path(), "p-gone", false);
        let g_gone = folder(dir.path(), "g-gone", false);
        registry::upsert_project(&conn, "p1", &p_ok, "Ok", None).unwrap();
        registry::upsert_project(&conn, "p2", &p_gone, "Gone", None).unwrap();
        registry::upsert_group(&conn, "g1", &g_gone, "G").unwrap();
        drop(conn);

        let projects = registry_projects_impl(&reg).unwrap();
        let missing: Vec<(&str, bool)> = projects
            .iter()
            .map(|p| (p.id.as_str(), p.missing))
            .collect();
        assert_eq!(missing.len(), 2);
        assert!(missing.contains(&("p1", false)));
        assert!(missing.contains(&("p2", true)));
        let groups = registry_groups_impl(&reg).unwrap();
        assert_eq!(groups.len(), 1);
        assert!(groups[0].missing);
    }

    #[test]
    fn archive_toggles_and_unknown_id_is_not_found() {
        let dir = tempfile::tempdir().unwrap();
        let reg = registry_at(dir.path());
        let conn = registry::open_registry(&reg).unwrap();
        registry::upsert_project(&conn, "p1", "/a", "P", None).unwrap();
        drop(conn);

        registry_archive_impl(&reg, "p1", true).unwrap();
        assert!(registry_projects_impl(&reg).unwrap()[0].archived);
        registry_archive_impl(&reg, "p1", false).unwrap();
        assert!(!registry_projects_impl(&reg).unwrap()[0].archived);
        assert_eq!(
            registry_archive_impl(&reg, "nope", true).unwrap_err().code,
            "notFound"
        );
    }

    #[test]
    fn forget_project_removes_row_but_not_folder() {
        let dir = tempfile::tempdir().unwrap();
        let reg = registry_at(dir.path());
        let pdir = folder(dir.path(), "p", true);
        let conn = registry::open_registry(&reg).unwrap();
        registry::upsert_project(&conn, "p1", &pdir, "P", None).unwrap();
        drop(conn);

        registry_forget_project_impl(&reg, "p1").unwrap();
        assert!(registry_projects_impl(&reg).unwrap().is_empty());
        assert!(Path::new(&pdir).join("novelink.db").exists());
        assert_eq!(
            registry_forget_project_impl(&reg, "p1").unwrap_err().code,
            "notFound"
        );
    }
}
