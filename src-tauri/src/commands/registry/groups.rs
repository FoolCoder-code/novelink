use std::path::Path;

use crate::commands::session::flush_registry_writes;
use crate::db::registry::{self, GroupRecord};
use crate::ipc_error::IpcError;

#[tauri::command(async)]
pub fn registry_groups(app: tauri::AppHandle) -> Result<Vec<GroupRecord>, IpcError> {
    registry_groups_impl(&crate::commands::registry_path(&app)?)
}

pub fn registry_groups_impl(registry: &Path) -> Result<Vec<GroupRecord>, IpcError> {
    flush_registry_writes();
    Ok(registry::list_groups(&registry::open_registry(registry)?)?)
}

#[tauri::command(async)]
pub fn registry_forget_group(app: tauri::AppHandle, id: String) -> Result<(), IpcError> {
    registry_forget_group_impl(&crate::commands::registry_path(&app)?, &id)
}

pub fn registry_forget_group_impl(registry: &Path, id: &str) -> Result<(), IpcError> {
    Ok(registry::forget_group(
        &registry::open_registry(registry)?,
        id,
    )?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::registry::registry_projects_impl;
    use crate::commands::registry::test_support::*;

    #[test]
    fn forget_group_detaches_projects_and_keeps_folder() {
        let dir = tempfile::tempdir().unwrap();
        let reg = registry_at(dir.path());
        let gdir = folder(dir.path(), "g", true);
        let conn = registry::open_registry(&reg).unwrap();
        registry::upsert_group(&conn, "g1", &gdir, "G").unwrap();
        registry::upsert_project(&conn, "p1", "/p1", "P1", Some("g1")).unwrap();
        drop(conn);

        registry_forget_group_impl(&reg, "g1").unwrap();
        assert!(registry_groups_impl(&reg).unwrap().is_empty());
        let projects = registry_projects_impl(&reg).unwrap();
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].group_id, None);
        assert!(Path::new(&gdir).join("novelink.db").exists());
    }
}
