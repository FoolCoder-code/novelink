use std::collections::HashSet;
use std::fs;
use std::path::Path;

use serde::Serialize;

use super::walk::{Found, LIMITS, Limits, walk};
use crate::db::registry;
use crate::ipc_error::IpcError;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanItem {
    pub id: String,
    pub name: String,
    pub path: String,
    pub is_new: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanReport {
    pub projects: Vec<ScanItem>,
    pub groups: Vec<ScanItem>,
    pub skipped: u32,
    pub errors: u32,
    pub truncated: bool,
}

/// Scans `folder` read-only and registers each project and group found. Only `app.db` is written.
#[tauri::command(async)]
pub fn registry_scan_folder(app: tauri::AppHandle, folder: String) -> Result<ScanReport, IpcError> {
    scan_folder_impl(&crate::commands::registry_path(&app)?, Path::new(&folder))
}

pub fn scan_folder_impl(registry: &Path, root: &Path) -> Result<ScanReport, IpcError> {
    scan_folder_limited(registry, root, LIMITS)
}

/// Groups are registered before projects, so a project's `group_id` can point at a known group.
fn scan_folder_limited(
    registry: &Path,
    root: &Path,
    limits: Limits,
) -> Result<ScanReport, IpcError> {
    if !fs::metadata(root).is_ok_and(|m| m.is_dir()) {
        return Err(IpcError {
            code: "invalid".into(),
            message: "找不到這個資料夾 Folder not found".into(),
        });
    }
    let w = walk(root, limits);
    let conn = registry::open_registry(registry)?;
    let known_groups: HashSet<String> = registry::list_groups(&conn)?
        .into_iter()
        .map(|g| g.id)
        .collect();
    let known_projects: HashSet<String> = registry::list_projects(&conn)?
        .into_iter()
        .map(|p| p.id)
        .collect();
    let mut report = ScanReport {
        projects: Vec::new(),
        groups: Vec::new(),
        skipped: w.skipped,
        errors: w.errors,
        truncated: w.truncated,
    };
    let (groups, projects): (Vec<Found>, Vec<Found>) =
        w.found.into_iter().partition(|f| f.is_group);
    for g in groups {
        let is_new = !known_groups.contains(&g.id);
        match registry::register_scanned_group(&conn, &g.id, &g.path, &g.name, g.mtime_ms) {
            Ok(()) => report.groups.push(ScanItem {
                id: g.id,
                name: g.name,
                path: g.path,
                is_new,
            }),
            Err(_) => report.errors += 1,
        }
    }
    for p in projects {
        let is_new = !known_projects.contains(&p.id);
        let registered = registry::register_scanned_project(
            &conn,
            &p.id,
            &p.path,
            &p.name,
            p.group_id.as_deref(),
            p.mtime_ms,
        );
        match registered {
            Ok(()) => report.projects.push(ScanItem {
                id: p.id,
                name: p.name,
                path: p.path,
                is_new,
            }),
            Err(_) => report.errors += 1,
        }
    }
    report.groups.sort_by(|a, b| a.path.cmp(&b.path));
    report.projects.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::registry::test_support::*;
    use crate::commands::registry::walk::DB_FILE;
    use crate::db::registry::{GroupRecord, ProjectRecord};
    use crate::db::{create_group, create_project};
    use std::fs::File;
    use std::time::{Duration, UNIX_EPOCH};

    fn scan(root: &Path, reg: &Path) -> ScanReport {
        scan_folder_impl(reg, root).unwrap()
    }

    fn registry_rows(reg: &Path) -> (Vec<ProjectRecord>, Vec<GroupRecord>) {
        let conn = registry::open_registry(reg).unwrap();
        (
            registry::list_projects(&conn).unwrap(),
            registry::list_groups(&conn).unwrap(),
        )
    }

    fn build_tree(root: &Path) -> (String, String) {
        project_at(root, "novel-a", None);
        let ser = group_at(root, "series/ser-g");
        let book2 = project_at(root, "series/book-2", Some((&ser, "x")));
        project_at(root, "other/deep/er/book-3", None);
        group_at(root, "g-two");
        (ser, book2)
    }

    #[test]
    fn scan_registers_nested_tree_and_flags_new_items() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("lib");
        let reg = dir.path().join("app.db");
        let (ser, book2) = build_tree(&root);
        let first = scan(&root, &reg);
        assert_eq!(first.projects.len(), 3);
        assert_eq!(first.groups.len(), 2);
        assert!(first.projects.iter().chain(&first.groups).all(|i| i.is_new));
        assert_eq!(
            (first.skipped, first.errors, first.truncated),
            (0, 0, false)
        );
        let (projects, groups) = registry_rows(&reg);
        assert_eq!(projects.len(), 3);
        assert_eq!(groups.len(), 2);
        let b2 = projects.iter().find(|p| p.id == book2).unwrap();
        assert_eq!(b2.group_id.as_deref(), Some(ser.as_str()));

        let second = scan(&root, &reg);
        assert_eq!(second.projects.len(), 3);
        assert!(
            second
                .projects
                .iter()
                .chain(&second.groups)
                .all(|i| !i.is_new)
        );
    }

    #[test]
    fn rescan_keeps_last_opened_and_new_item_takes_file_mtime() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("lib");
        let reg = dir.path().join("app.db");
        project_at(&root, "old", None);
        scan(&root, &reg);
        {
            let conn = registry::open_registry(&reg).unwrap();
            conn.execute("UPDATE projects SET last_opened = 42", [])
                .unwrap();
        }
        project_at(&root, "late", None);
        File::options()
            .write(true)
            .open(root.join("late").join(DB_FILE))
            .unwrap()
            .set_modified(UNIX_EPOCH + Duration::from_secs(1_000_000))
            .unwrap();
        let report = scan(&root, &reg);
        assert_eq!(report.projects.len(), 2);
        let (projects, _) = registry_rows(&reg);
        let last = |name: &str| {
            projects
                .iter()
                .find(|p| p.name == name)
                .unwrap()
                .last_opened
        };
        assert_eq!(last("old"), 42);
        assert_eq!(last("late"), 1_000_000_000);
        let late = report.projects.iter().find(|p| p.name == "late").unwrap();
        assert!(late.is_new);
    }

    #[test]
    fn scan_never_modifies_found_database() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("lib");
        let reg = dir.path().join("app.db");
        project_at(&root, "p", None);
        let db = root.join("p").join(DB_FILE);
        File::options()
            .write(true)
            .open(&db)
            .unwrap()
            .set_modified(UNIX_EPOCH + Duration::from_secs(2_000_000))
            .unwrap();
        let bytes_before = fs::read(&db).unwrap();
        let mtime_before = fs::metadata(&db).unwrap().modified().unwrap();
        assert_eq!(scan(&root, &reg).projects.len(), 1);
        assert_eq!(fs::read(&db).unwrap(), bytes_before);
        assert_eq!(fs::metadata(&db).unwrap().modified().unwrap(), mtime_before);
    }

    #[test]
    fn scan_registers_root_that_is_itself_a_folder() {
        let dir = tempfile::tempdir().unwrap();
        let reg = dir.path().join("app.db");
        let proj = dir.path().join("proj");
        fs::create_dir_all(&proj).unwrap();
        drop(create_project(&proj.join(DB_FILE), "Root", None).unwrap());
        let report = scan(&proj, &reg);
        assert_eq!(report.projects.len(), 1);
        assert!(report.groups.is_empty());
        assert_eq!(report.projects[0].path, proj.to_str().unwrap());

        let grp = dir.path().join("grp");
        fs::create_dir_all(&grp).unwrap();
        drop(create_group(&grp.join(DB_FILE), "Series").unwrap());
        let report = scan(&grp, &reg);
        assert_eq!(report.groups.len(), 1);
        assert!(report.projects.is_empty());
    }

    #[test]
    fn scan_rejects_missing_root_and_file_root() {
        let dir = tempfile::tempdir().unwrap();
        let reg = dir.path().join("app.db");
        let file = dir.path().join("f.txt");
        fs::write(&file, b"x").unwrap();
        for root in [dir.path().join("nope"), file] {
            let err = scan_folder_impl(&reg, &root).unwrap_err();
            assert_eq!(err.code, "invalid");
            assert_eq!(err.message, "找不到這個資料夾 Folder not found");
        }
    }

    #[test]
    fn scan_does_not_register_inside_a_found_folder() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("lib");
        let reg = dir.path().join("app.db");
        project_at(&root, "outer", None);
        project_at(&root, "outer/inner", None);
        let report = scan(&root, &reg);
        assert_eq!(report.projects.len(), 1);
        assert!(report.projects[0].path.ends_with("outer"));
    }

    #[test]
    fn scan_item_cap_sets_truncated() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("lib");
        let reg = dir.path().join("app.db");
        for rel in ["a", "b", "c"] {
            project_at(&root, rel, None);
        }
        let limits = Limits {
            max_items: 2,
            ..LIMITS
        };
        let report = scan_folder_limited(&reg, &root, limits).unwrap();
        assert_eq!(report.projects.len(), 2);
        assert!(report.truncated);
    }

    #[test]
    fn scan_handles_cjk_space_and_emoji_names() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("資料 夾 🚀");
        let reg = dir.path().join("app.db");
        let proj = root.join("第一本書 🌟");
        fs::create_dir_all(&proj).unwrap();
        drop(create_project(&proj.join(DB_FILE), "第一本書 🌟 Book", None).unwrap());
        let report = scan(&root, &reg);
        assert_eq!(report.projects.len(), 1);
        assert_eq!(report.projects[0].name, "第一本書 🌟 Book");
        assert_eq!(report.projects[0].path, proj.to_str().unwrap());
        let (projects, _) = registry_rows(&reg);
        assert_eq!(projects[0].name, "第一本書 🌟 Book");
    }
}
