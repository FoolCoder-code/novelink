//! Commands for the registry, global settings and the folder dialog. Logic lives in the `*_impl` functions.
// Temporary: `registry_scan_folder` is not registered in lib.rs yet. Remove once the lead registers it.
use std::collections::HashSet;
use std::ffi::OsStr;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};

use super::session::flush_registry_writes;
use crate::db::registry::{self, GroupRecord, ProjectRecord};
use crate::ipc_error::IpcError;

#[tauri::command(async)]
pub fn registry_projects(app: tauri::AppHandle) -> Result<Vec<ProjectRecord>, IpcError> {
    registry_projects_impl(&super::registry_path(&app)?)
}

pub fn registry_projects_impl(registry: &Path) -> Result<Vec<ProjectRecord>, IpcError> {
    flush_registry_writes();
    Ok(registry::list_projects(&registry::open_registry(
        registry,
    )?)?)
}

#[tauri::command(async)]
pub fn registry_groups(app: tauri::AppHandle) -> Result<Vec<GroupRecord>, IpcError> {
    registry_groups_impl(&super::registry_path(&app)?)
}

pub fn registry_groups_impl(registry: &Path) -> Result<Vec<GroupRecord>, IpcError> {
    flush_registry_writes();
    Ok(registry::list_groups(&registry::open_registry(registry)?)?)
}

#[tauri::command(async)]
pub fn registry_archive(app: tauri::AppHandle, id: String, archived: bool) -> Result<(), IpcError> {
    registry_archive_impl(&super::registry_path(&app)?, &id, archived)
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
    registry_forget_project_impl(&super::registry_path(&app)?, &id)
}

pub fn registry_forget_project_impl(registry: &Path, id: &str) -> Result<(), IpcError> {
    Ok(registry::forget_project(
        &registry::open_registry(registry)?,
        id,
    )?)
}

#[tauri::command(async)]
pub fn registry_forget_group(app: tauri::AppHandle, id: String) -> Result<(), IpcError> {
    registry_forget_group_impl(&super::registry_path(&app)?, &id)
}

pub fn registry_forget_group_impl(registry: &Path, id: &str) -> Result<(), IpcError> {
    Ok(registry::forget_group(
        &registry::open_registry(registry)?,
        id,
    )?)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingEntry {
    pub key: String,
    pub value_json: String,
}

#[tauri::command(async)]
pub fn settings_list(app: tauri::AppHandle) -> Result<Vec<SettingEntry>, IpcError> {
    settings_list_impl(&super::registry_path(&app)?)
}

pub fn settings_list_impl(registry: &Path) -> Result<Vec<SettingEntry>, IpcError> {
    let rows = registry::list_settings(&registry::open_registry(registry)?)?;
    Ok(rows
        .into_iter()
        .map(|(key, value_json)| SettingEntry { key, value_json })
        .collect())
}

#[tauri::command(async)]
pub fn setting_get(app: tauri::AppHandle, key: String) -> Result<Option<String>, IpcError> {
    setting_get_impl(&super::registry_path(&app)?, &key)
}

pub fn setting_get_impl(registry: &Path, key: &str) -> Result<Option<String>, IpcError> {
    Ok(registry::get_setting(
        &registry::open_registry(registry)?,
        key,
    )?)
}

#[tauri::command(async)]
pub fn setting_set(app: tauri::AppHandle, key: String, value_json: String) -> Result<(), IpcError> {
    setting_set_impl(&super::registry_path(&app)?, &key, &value_json)
}

pub fn setting_set_impl(registry: &Path, key: &str, value_json: &str) -> Result<(), IpcError> {
    Ok(registry::set_setting(
        &registry::open_registry(registry)?,
        key,
        value_json,
    )?)
}

#[tauri::command(async)]
pub fn setting_delete(app: tauri::AppHandle, key: String) -> Result<(), IpcError> {
    setting_delete_impl(&super::registry_path(&app)?, &key)
}

pub fn setting_delete_impl(registry: &Path, key: &str) -> Result<(), IpcError> {
    Ok(registry::delete_setting(
        &registry::open_registry(registry)?,
        key,
    )?)
}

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

const DB_FILE: &str = "novelink.db";
const MAX_DEPTH: usize = 8;
const MAX_DIRS: usize = 20_000;
const MAX_ITEMS: usize = 1_000;
const LIMITS: Limits = Limits {
    max_depth: MAX_DEPTH,
    max_dirs: MAX_DIRS,
    max_items: MAX_ITEMS,
};

#[derive(Debug, Clone, Copy)]
struct Limits {
    max_depth: usize,
    max_dirs: usize,
    max_items: usize,
}

#[derive(Debug, Clone, PartialEq)]
struct Found {
    is_group: bool,
    id: String,
    name: String,
    path: String,
    group_id: Option<String>,
    mtime_ms: i64,
}

#[derive(Debug, Default)]
struct Walk {
    found: Vec<Found>,
    skipped: u32,
    errors: u32,
    truncated: bool,
}

/// Iterative walk. Never follows symlinks and never descends into a found folder.
/// Reaching `max_depth` stops descent there and sets `truncated` only if a deeper directory exists.
fn walk(root: &Path, limits: Limits) -> Walk {
    let mut out = Walk::default();
    let mut stack = vec![(root.to_path_buf(), 0usize)];
    let mut visited = 0usize;
    while let Some((dir, depth)) = stack.pop() {
        if visited >= limits.max_dirs {
            out.truncated = true;
            break;
        }
        visited += 1;
        if dir.join(DB_FILE).exists() {
            match read_found(&dir) {
                Some(_) if out.found.len() >= limits.max_items => {
                    out.truncated = true;
                    break;
                }
                Some(item) => out.found.push(item),
                None => out.errors += 1,
            }
            continue;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            out.skipped += 1;
            continue;
        };
        for entry in entries {
            let Ok(entry) = entry else {
                out.skipped += 1;
                continue;
            };
            let path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                out.skipped += 1;
                continue;
            };
            if file_type.is_symlink() {
                if path.is_dir() {
                    out.skipped += 1;
                }
                continue;
            }
            if !file_type.is_dir() || skipped_name(&entry.file_name()) {
                continue;
            }
            if depth + 1 > limits.max_depth {
                out.truncated = true;
                continue;
            }
            stack.push((path, depth + 1));
        }
    }
    out
}

fn skipped_name(name: &OsStr) -> bool {
    let name = name.to_string_lossy();
    name.starts_with('.') || ["assets", "node_modules", "target"].contains(&&*name)
}

/// Reads `meta` read-only. Any failure, or a `kind` other than project/group, gives `None`.
fn read_found(dir: &Path) -> Option<Found> {
    let db = dir.join(DB_FILE);
    let conn = Connection::open_with_flags(&db, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    let meta = |key: &str| -> Option<String> {
        conn.query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0))
            .optional()
            .ok()
            .flatten()
    };
    let is_group = match meta("kind")?.as_str() {
        "project" => false,
        "group" => true,
        _ => return None,
    };
    let id = meta("id").filter(|s| !s.is_empty())?;
    Some(Found {
        is_group,
        id,
        name: meta("name")?,
        path: dir.to_str()?.to_string(),
        group_id: if is_group { None } else { meta("group_id") },
        mtime_ms: mtime_ms(&db),
    })
}

fn mtime_ms(db: &Path) -> i64 {
    fs::metadata(db)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as i64)
}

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
    scan_folder_impl(&super::registry_path(&app)?, Path::new(&folder))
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
    use crate::db::{create_group, create_project, meta_get, open_project};
    use std::fs::File;
    use std::io;
    use std::path::PathBuf;
    use std::time::{Duration, UNIX_EPOCH};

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

    #[test]
    fn settings_round_trip_list_and_delete() {
        let dir = tempfile::tempdir().unwrap();
        let reg = registry_at(dir.path());
        setting_set_impl(&reg, "theme", "\"dark\"").unwrap();
        setting_set_impl(&reg, "theme", "{\"v\":2}").unwrap();
        setting_set_impl(&reg, "a", "1").unwrap();
        assert_eq!(
            setting_get_impl(&reg, "theme").unwrap().as_deref(),
            Some("{\"v\":2}")
        );
        let entries = settings_list_impl(&reg).unwrap();
        assert_eq!(
            entries,
            [
                SettingEntry {
                    key: "a".into(),
                    value_json: "1".into()
                },
                SettingEntry {
                    key: "theme".into(),
                    value_json: "{\"v\":2}".into()
                },
            ]
        );
        setting_delete_impl(&reg, "theme").unwrap();
        assert_eq!(setting_get_impl(&reg, "theme").unwrap(), None);
        assert_eq!(
            setting_delete_impl(&reg, "theme").unwrap_err().code,
            "notFound"
        );
    }

    #[test]
    fn setting_rejects_invalid_json_and_unknown_key_is_none() {
        let dir = tempfile::tempdir().unwrap();
        let reg = registry_at(dir.path());
        assert_eq!(
            setting_set_impl(&reg, "k", "{oops").unwrap_err().code,
            "invalid"
        );
        assert_eq!(setting_get_impl(&reg, "k").unwrap(), None);
        assert_eq!(setting_get_impl(&reg, "unknown").unwrap(), None);
    }

    fn registry_at(dir: &Path) -> PathBuf {
        dir.join("app.db")
    }

    /// Creates `<dir>/<name>`, with an empty `novelink.db` when `with_db`.
    fn folder(dir: &Path, name: &str, with_db: bool) -> String {
        let folder = dir.join(name);
        fs::create_dir_all(&folder).unwrap();
        if with_db {
            fs::write(folder.join("novelink.db"), b"").unwrap();
        }
        folder.to_str().unwrap().to_string()
    }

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

    /// Creates `root/rel` with a project `novelink.db`. Returns the project id.
    fn project_at(root: &Path, rel: &str, group: Option<(&str, &str)>) -> String {
        let dir = root.join(rel);
        fs::create_dir_all(&dir).unwrap();
        let conn = create_project(&dir.join(DB_FILE), rel, group).unwrap();
        meta_get(&conn, "id").unwrap().unwrap()
    }

    /// Creates `root/rel` with a group `novelink.db`. Returns the group id.
    fn group_at(root: &Path, rel: &str) -> String {
        let dir = root.join(rel);
        fs::create_dir_all(&dir).unwrap();
        let conn = create_group(&dir.join(DB_FILE), rel).unwrap();
        meta_get(&conn, "id").unwrap().unwrap()
    }

    /// Sorted last path components of the found folders.
    fn names(w: &Walk) -> Vec<String> {
        let mut v: Vec<String> = w
            .found
            .iter()
            .map(|f| {
                Path::new(&f.path)
                    .file_name()
                    .unwrap()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect();
        v.sort();
        v
    }

    #[test]
    fn walk_finds_nested_groups_and_projects_with_group_link() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        project_at(root, "novel-a", None);
        let ser = group_at(root, "series/ser-g");
        let book2 = project_at(root, "series/book-2", Some((&ser, "x")));
        project_at(root, "other/deep/er/book-3", None);
        group_at(root, "g-two");
        let w = walk(root, LIMITS);
        assert!(!w.truncated);
        assert_eq!(w.errors, 0);
        assert_eq!(names(&w), ["book-2", "book-3", "g-two", "novel-a", "ser-g"]);
        assert_eq!(w.found.iter().filter(|f| f.is_group).count(), 2);
        let b2 = w.found.iter().find(|f| f.id == book2).unwrap();
        assert_eq!(b2.group_id.as_deref(), Some(ser.as_str()));
        assert!(b2.mtime_ms > 0);
    }

    #[test]
    fn walk_skips_hidden_and_named_directories() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for rel in [
            ".hidden/p1",
            "assets/p2",
            "node_modules/p3",
            "target/p4",
            "x/.h/p5",
        ] {
            project_at(root, rel, None);
        }
        project_at(root, "ok", None);
        let w = walk(root, LIMITS);
        assert_eq!(names(&w), ["ok"]);
        assert_eq!(w.skipped, 0);
    }

    #[test]
    fn walk_does_not_descend_into_found_folder() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        project_at(root, "outer", None);
        project_at(root, "outer/inner", None);
        assert_eq!(names(&walk(root, LIMITS)), ["outer"]);
    }

    #[test]
    fn walk_counts_bad_database_files_and_continues() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for rel in ["bad-text", "bad-empty", "bad-shape", "bad-kind"] {
            fs::create_dir_all(root.join(rel)).unwrap();
        }
        fs::write(root.join("bad-text").join(DB_FILE), b"plain text").unwrap();
        fs::write(root.join("bad-empty").join(DB_FILE), b"").unwrap();
        drop(Connection::open(root.join("bad-shape").join(DB_FILE)).unwrap());
        let kind = Connection::open(root.join("bad-kind").join(DB_FILE)).unwrap();
        kind.execute_batch(
            "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
             INSERT INTO meta VALUES ('kind', 'widget'), ('id', 'z'), ('name', 'Z');",
        )
        .unwrap();
        drop(kind);
        project_at(root, "good", None);
        let w = walk(root, LIMITS);
        assert_eq!(w.errors, 4);
        assert_eq!(names(&w), ["good"]);
    }

    #[cfg(unix)]
    fn symlink_dir(target: &Path, link: &Path) -> io::Result<()> {
        std::os::unix::fs::symlink(target, link)
    }

    #[cfg(windows)]
    fn symlink_dir(target: &Path, link: &Path) -> io::Result<()> {
        std::os::windows::fs::symlink_dir(target, link)
    }

    #[test]
    fn walk_does_not_follow_symlink_loop() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        project_at(root, "p", None);
        if let Err(e) = symlink_dir(root, &root.join("loop")) {
            eprintln!("skipping symlink test: cannot create symlink ({e})");
            return;
        }
        let w = walk(root, LIMITS);
        assert_eq!(w.skipped, 1);
        assert_eq!(names(&w), ["p"]);
    }

    #[test]
    fn walk_depth_limit_stops_at_eight_and_flags_deeper_directories() {
        let rel = |depth: usize| {
            (1..=depth)
                .map(|i| format!("d{i}"))
                .collect::<Vec<_>>()
                .join("/")
        };
        let dir = tempfile::tempdir().unwrap();
        project_at(dir.path(), &rel(8), None);
        let w = walk(dir.path(), LIMITS);
        assert_eq!(w.found.len(), 1);
        assert!(!w.truncated);

        let deep = tempfile::tempdir().unwrap();
        project_at(deep.path(), &rel(9), None);
        let w = walk(deep.path(), LIMITS);
        assert!(w.found.is_empty());
        assert!(w.truncated);
    }

    #[test]
    fn walk_item_cap_and_directory_cap_set_truncated() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for rel in ["a", "b", "c"] {
            project_at(root, rel, None);
        }
        let w = walk(
            root,
            Limits {
                max_items: 2,
                ..LIMITS
            },
        );
        assert_eq!(w.found.len(), 2);
        assert!(w.truncated);
        let w = walk(
            root,
            Limits {
                max_items: 3,
                ..LIMITS
            },
        );
        assert_eq!(w.found.len(), 3);
        assert!(!w.truncated);
        let w = walk(
            root,
            Limits {
                max_dirs: 2,
                ..LIMITS
            },
        );
        assert!(w.truncated);
    }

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
