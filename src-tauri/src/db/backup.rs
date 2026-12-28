//! Backups of an open project or group file in `backups/auto/`, made with `VACUUM INTO`, and restoring one in place.
//! Pre-upgrade copies in `backups/` and backups made before a group change count apart; the latter are never pruned.
//! `assets/` is not copied.

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};

use super::open::{DbError, Kind, Result, meta_get, meta_set};
use super::tx::begin_write;
use super::{new_id, now_ms, schema};

/// Automatic backups kept per file; the oldest go when a new one is made.
pub const KEPT: usize = 20;
pub const INTERVALS: [u32; 4] = [5, 15, 30, 60];
const DEFAULT_INTERVAL: u32 = 30;

const ENABLED_KEY: &str = "general.backup_enabled";
const INTERVAL_KEY: &str = "general.backup_interval_minutes";
const PREFIX: &str = "novelink-";
/// Backups made before the project joins, leaves or changes its group. The author removes them by hand.
const KEEP_PREFIX: &str = "novelink-group-change-";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSettings {
    pub enabled: bool,
    pub interval_minutes: u32,
}

/// Each field is optional. A missing field keeps its stored value.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BackupPatch {
    pub enabled: Option<bool>,
    pub interval_minutes: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    pub name: String,
    pub created_ms: i64,
    pub size: u64,
    /// Made before a group change, and never pruned.
    pub kept: bool,
}

fn invalid(reason: impl std::fmt::Display) -> DbError {
    DbError::Invalid(format!("backup: {reason}"))
}

pub fn settings_read(conn: &Connection) -> Result<BackupSettings> {
    let interval_minutes = match meta_get(conn, INTERVAL_KEY)? {
        None => DEFAULT_INTERVAL,
        Some(value) => value.parse::<u32>().map_err(|e| invalid(format!("interval {e}")))?,
    };
    Ok(BackupSettings { enabled: meta_get(conn, ENABLED_KEY)?.is_some_and(|v| v == "true"), interval_minutes })
}

pub fn settings_patch(conn: &Connection, patch: &BackupPatch) -> Result<BackupSettings> {
    let tx = begin_write(conn)?;
    let mut settings = settings_read(&tx)?;
    if let Some(enabled) = patch.enabled {
        settings.enabled = enabled;
    }
    if let Some(minutes) = patch.interval_minutes {
        if !INTERVALS.contains(&minutes) {
            return Err(invalid("interval must be 5, 15, 30 or 60 minutes"));
        }
        settings.interval_minutes = minutes;
    }
    meta_set(&tx, ENABLED_KEY, if settings.enabled { "true" } else { "false" })?;
    meta_set(&tx, INTERVAL_KEY, &settings.interval_minutes.to_string())?;
    tx.commit()?;
    Ok(settings)
}

/// The open file, when it is on disk.
fn file_of(conn: &Connection) -> Option<PathBuf> {
    conn.path().filter(|p| !p.is_empty()).map(PathBuf::from)
}

fn folder_of(file: &Path) -> Option<PathBuf> {
    file.parent().map(|dir| dir.join("backups").join("auto"))
}

/// `novelink-<created ms>-<id>.db`, or the same with the kept prefix, gives its time; anything else is not a backup.
fn created_of(name: &str) -> Option<i64> {
    let rest = name.strip_prefix(KEEP_PREFIX).or_else(|| name.strip_prefix(PREFIX))?;
    rest.strip_suffix(".db")?.split('-').next()?.parse().ok()
}

/// The automatic backups of the open file, newest first.
pub fn list(conn: &Connection) -> Result<Vec<BackupFile>> {
    let Some(dir) = file_of(conn).as_deref().and_then(folder_of) else {
        return Ok(Vec::new());
    };
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Ok(Vec::new());
    };
    let mut files: Vec<BackupFile> = entries
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let created_ms = created_of(&name)?;
            Some(BackupFile { size: e.metadata().ok()?.len(), kept: name.starts_with(KEEP_PREFIX), name, created_ms })
        })
        .collect();
    files.sort_by(|a, b| b.created_ms.cmp(&a.created_ms).then(b.name.cmp(&a.name)));
    Ok(files)
}

/// Copies the open file into `backups/auto/` and drops the oldest copies past `KEPT`. None for an in-memory file.
pub fn make(conn: &Connection) -> Result<Option<BackupFile>> {
    let made = copy(conn, PREFIX)?;
    prune(conn)?;
    Ok(made)
}

/// Copies the open file into `backups/auto/` as a backup that no automatic backup pushes out.
pub fn make_kept(conn: &Connection) -> Result<Option<BackupFile>> {
    copy(conn, KEEP_PREFIX)
}

/// The group id a backup of the open file links to, so a restore can tell whether the group link would change.
pub fn group_of(conn: &Connection, name: &str) -> Result<Option<String>> {
    let dir = file_of(conn).as_deref().and_then(folder_of).ok_or_else(|| invalid("no folder"))?;
    if !list(conn)?.iter().any(|b| b.name == name) {
        return Err(DbError::NotFound(format!("backup {name}")));
    }
    let backup = Connection::open_with_flags(dir.join(name), OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    meta_get(&backup, "group_id")
}

/// Deletes one backup of the open file, such as a kept one made for a change that did not happen.
pub fn discard(conn: &Connection, name: &str) -> Result<()> {
    if !list(conn)?.iter().any(|b| b.name == name) {
        return Err(DbError::NotFound(format!("backup {name}")));
    }
    let dir = file_of(conn).as_deref().and_then(folder_of).ok_or_else(|| invalid("no folder"))?;
    std::fs::remove_file(dir.join(name)).map_err(|e| invalid(format!("remove {e}")))
}

fn prune(conn: &Connection) -> Result<()> {
    let Some(dir) = file_of(conn).as_deref().and_then(folder_of) else { return Ok(()) };
    for old in list(conn)?.iter().filter(|b| !b.name.starts_with(KEEP_PREFIX)).skip(KEPT) {
        let _ = std::fs::remove_file(dir.join(&old.name));
    }
    Ok(())
}

fn copy(conn: &Connection, prefix: &str) -> Result<Option<BackupFile>> {
    let Some(file) = file_of(conn) else { return Ok(None) };
    let Some(dir) = folder_of(&file) else { return Ok(None) };
    std::fs::create_dir_all(&dir).map_err(|e| invalid(format!("folder {e}")))?;
    let created_ms = now_ms();
    let name = format!("{prefix}{created_ms}-{}.db", new_id());
    let target = dir.join(&name);
    // Written under another name first, so a copy cut short never shows up as a backup.
    let partial = dir.join(format!("{name}.part"));
    conn.execute("VACUUM main INTO ?1", [partial.to_string_lossy()])?;
    std::fs::rename(&partial, &target).map_err(|e| invalid(format!("rename {e}")))?;
    log::info!("backup made: {}", target.display());
    let size = std::fs::metadata(&target).map(|m| m.len()).unwrap_or(0);
    Ok(Some(BackupFile { kept: prefix == KEEP_PREFIX, name, created_ms, size }))
}

fn modified_ms(path: &Path) -> Option<i64> {
    let at = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(at.duration_since(UNIX_EPOCH).ok()?.as_millis() as i64)
}

/// Whether the file was written after the given time. A write lands in the `-wal` file first.
fn written_after(file: &Path, after_ms: i64) -> bool {
    let wal = PathBuf::from(format!("{}-wal", file.display()));
    [file, wal.as_path()].iter().filter_map(|p| modified_ms(p)).any(|at| at > after_ms)
}

/// With backups on, the time of the newest backup if the file changed after it, `Some(None)` if there is none yet,
/// or None when no backup is wanted.
fn wanted(conn: &Connection) -> Result<Option<Option<(i64, BackupSettings)>>> {
    let Some(file) = file_of(conn) else { return Ok(None) };
    let settings = settings_read(conn)?;
    if !settings.enabled {
        return Ok(None);
    }
    Ok(match list(conn)?.first() {
        None => Some(None),
        Some(newest) if written_after(&file, newest.created_ms) => Some(Some((newest.created_ms, settings))),
        Some(_) => None,
    })
}

/// True when backups are on, the interval has passed since the newest backup, and the file changed since then.
pub fn due(conn: &Connection, now: i64) -> Result<bool> {
    Ok(match wanted(conn)? {
        None => false,
        Some(None) => true,
        Some(Some((newest, settings))) => now - newest >= i64::from(settings.interval_minutes) * 60_000,
    })
}

/// When a file closes, backs it up if backups are on and it changed since the newest backup. Failures are logged:
/// the window is gone, so there is nowhere to say so.
pub fn on_close(conn: &Connection) {
    if let Err(e) = wanted(conn).and_then(|w| if w.is_some() { make(conn).map(|_| ()) } else { Ok(()) }) {
        log::error!("backup on close failed: {e}");
    }
}

/// Replaces the open file's content with a backup, in place: the connection stays open and keeps its `meta.id`.
/// The current content is backed up first. A backup from an older version is upgraded after it is restored.
/// The caller resets anything built on the old content, such as the undo history and the group link.
pub fn restore(conn: &mut Connection, kind: Kind, name: &str) -> Result<()> {
    let file = file_of(conn).ok_or_else(|| invalid("the file is not on disk"))?;
    let dir = folder_of(&file).ok_or_else(|| invalid("no folder"))?;
    if !list(conn)?.iter().any(|b| b.name == name) {
        return Err(DbError::NotFound(format!("backup {name}")));
    }
    let source = dir.join(name);
    let backup = Connection::open_with_flags(&source, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let read = |key: &str| backup.query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get::<_, String>(0)).ok();
    // A backup from a newer build would be swapped in before `migrate` could refuse it.
    let version: i64 = backup.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let supported = schema::supported(kind);
    if version > supported {
        return Err(DbError::NewerSchema { found: version, supported });
    }
    if read("id") != meta_get(conn, "id")? {
        return Err(invalid("the backup belongs to another file"));
    }
    drop(backup);
    // Pruned only after the restore, so the copy of the current content never pushes out the one being restored.
    copy(conn, PREFIX)?;
    // The backup API copies whole pages under its own lock, so this write needs no `begin_write` transaction.
    conn.restore(rusqlite::MAIN_DB, &source, None::<fn(rusqlite::backup::Progress)>)?;
    schema::migrate(conn, kind)?;
    prune(conn)?;
    log::info!("backup restored: {}", source.display());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::create_entry;
    use crate::db::{create_group, create_project, open_project};

    fn project() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("novelink.db"), "P", None).unwrap();
        (dir, conn)
    }

    fn entries(conn: &Connection) -> i64 {
        conn.query_row("SELECT count(*) FROM main.entries", [], |r| r.get(0)).unwrap()
    }

    fn a_type(conn: &Connection) -> String {
        crate::db::types::create_type(conn, &format!("T{}", new_id()), "entity-item", "circle").unwrap().id
    }

    #[test]
    fn backups_are_off_by_default_and_the_switch_and_interval_persist() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("novelink.db");
        let conn = create_project(&path, "P", None).unwrap();
        assert_eq!(settings_read(&conn).unwrap(), BackupSettings { enabled: false, interval_minutes: 30 });
        let patch = BackupPatch { enabled: Some(true), interval_minutes: Some(5) };
        settings_patch(&conn, &patch).unwrap();
        drop(conn);
        let (reopened, _) = open_project(&path).unwrap();
        assert_eq!(settings_read(&reopened).unwrap(), BackupSettings { enabled: true, interval_minutes: 5 });
        let bad = BackupPatch { interval_minutes: Some(7), ..Default::default() };
        assert!(matches!(settings_patch(&reopened, &bad), Err(DbError::Invalid(_))));
        assert_eq!(settings_read(&reopened).unwrap().interval_minutes, 5);
    }

    #[test]
    fn a_backup_made_while_the_file_is_open_and_written_restores_to_that_content() {
        let (_dir, mut conn) = project();
        let kind = a_type(&conn);
        create_entry(&conn, &kind, Some("Ann")).unwrap();
        let backup = make(&conn).unwrap().unwrap();
        create_entry(&conn, &kind, Some("Ben")).unwrap();
        assert_eq!(entries(&conn), 2);
        let id = meta_get(&conn, "id").unwrap();
        restore(&mut conn, Kind::Project, &backup.name).unwrap();
        assert_eq!(entries(&conn), 1);
        assert_eq!(meta_get(&conn, "id").unwrap(), id, "the file keeps its identity");
        // The content before the restore was backed up too, so the restore can be undone by restoring it.
        let newest = list(&conn).unwrap();
        assert_eq!(newest.len(), 2);
        restore(&mut conn, Kind::Project, &newest[0].name).unwrap();
        assert_eq!(entries(&conn), 2);
    }

    #[test]
    fn automatic_backups_keep_their_own_count_apart_from_the_pre_upgrade_copies() {
        let (dir, conn) = project();
        let upgrades = dir.path().join("backups");
        std::fs::create_dir_all(&upgrades).unwrap();
        for i in 0..5 {
            std::fs::write(upgrades.join(format!("novelink-v1-{i}-x.db")), b"").unwrap();
        }
        for _ in 0..KEPT + 3 {
            make(&conn).unwrap();
        }
        assert_eq!(list(&conn).unwrap().len(), KEPT);
        let pre_upgrade = std::fs::read_dir(&upgrades).unwrap().filter(|e| e.as_ref().unwrap().path().is_file()).count();
        assert_eq!(pre_upgrade, 5, "pre-upgrade copies are untouched");
    }

    #[test]
    fn a_kept_backup_counts_apart_and_no_automatic_backup_pushes_it_out() {
        let (_dir, mut conn) = project();
        let kept = make_kept(&conn).unwrap().unwrap();
        create_entry(&conn, &a_type(&conn), Some("Ann")).unwrap();
        for _ in 0..KEPT + 3 {
            make(&conn).unwrap();
        }
        let names: Vec<String> = list(&conn).unwrap().into_iter().map(|b| b.name).collect();
        assert_eq!(names.len(), KEPT + 1);
        assert!(names.contains(&kept.name), "the kept backup is listed and restorable");
        let flags: Vec<bool> = list(&conn).unwrap().into_iter().map(|b| b.kept).collect();
        assert_eq!(flags.iter().filter(|k| **k).count(), 1, "only the kept backup is marked");
        restore(&mut conn, Kind::Project, &kept.name).unwrap();
        assert_eq!(entries(&conn), 0);
    }

    #[test]
    fn restoring_the_oldest_of_a_full_set_keeps_it_until_it_is_restored() {
        let (_dir, mut conn) = project();
        let oldest = make(&conn).unwrap().unwrap();
        create_entry(&conn, &a_type(&conn), Some("Ann")).unwrap();
        for _ in 1..KEPT {
            make(&conn).unwrap();
        }
        restore(&mut conn, Kind::Project, &oldest.name).unwrap();
        assert_eq!(entries(&conn), 0);
        assert_eq!(list(&conn).unwrap().len(), KEPT);
    }

    #[test]
    fn a_backup_taken_while_another_connection_writes_holds_only_committed_content() {
        let (dir, conn) = project();
        create_entry(&conn, &a_type(&conn), Some("Ann")).unwrap();
        let (writer, _) = open_project(&dir.path().join("novelink.db")).unwrap();
        let tx = crate::db::tx::begin_write(&writer).unwrap();
        tx.execute("INSERT INTO meta (key, value) VALUES ('probe', 'open')", []).unwrap();
        let backup = make(&conn).unwrap().unwrap();
        tx.commit().unwrap();
        let copy = Connection::open(dir.path().join("backups/auto").join(&backup.name)).unwrap();
        assert_eq!(entries(&copy), 1, "the committed entry is in the backup");
        assert_eq!(meta_get(&copy, "probe").unwrap(), None, "the write still open is not");
        assert_eq!(meta_get(&conn, "probe").unwrap().as_deref(), Some("open"));
    }

    #[test]
    fn a_backup_tells_the_group_link_it_was_made_with() {
        let (_dir, conn) = project();
        meta_set(&conn, "group_id", "g1").unwrap();
        let backup = make(&conn).unwrap().unwrap();
        assert_eq!(group_of(&conn, &backup.name).unwrap().as_deref(), Some("g1"));
    }

    #[test]
    fn a_backup_brings_back_the_group_link_it_was_made_with() {
        let (_dir, mut conn) = project();
        let backup = make(&conn).unwrap().unwrap();
        meta_set(&conn, "group_id", "another").unwrap();
        restore(&mut conn, Kind::Project, &backup.name).unwrap();
        assert_eq!(meta_get(&conn, "group_id").unwrap(), None);
    }

    #[test]
    fn a_backup_from_a_newer_build_is_refused_before_anything_changes() {
        let (dir, mut conn) = project();
        let backup = make(&conn).unwrap().unwrap();
        let path = dir.path().join("backups/auto").join(&backup.name);
        Connection::open(&path).unwrap().execute_batch(&format!("PRAGMA user_version = {}", schema::supported(Kind::Project) + 1)).unwrap();
        assert!(matches!(restore(&mut conn, Kind::Project, &backup.name), Err(DbError::NewerSchema { .. })));
        assert_eq!(list(&conn).unwrap().len(), 1, "no copy of the current content was needed");
    }

    #[test]
    fn a_group_backs_up_and_restores_too() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = create_group(&dir.path().join("novelink.db"), "G").unwrap();
        let kind = a_type(&conn);
        let backup = make(&conn).unwrap().unwrap();
        create_entry(&conn, &kind, Some("Ann")).unwrap();
        restore(&mut conn, Kind::Group, &backup.name).unwrap();
        assert_eq!(entries(&conn), 0);
    }

    #[test]
    fn a_backup_of_another_file_or_an_unknown_name_is_refused() {
        let (dir, mut conn) = project();
        std::fs::create_dir_all(dir.path().join("other")).unwrap();
        let other = create_project(&dir.path().join("other").join("novelink.db"), "O", None).unwrap();
        let foreign = make(&other).unwrap().unwrap();
        let auto = dir.path().join("backups").join("auto");
        std::fs::create_dir_all(&auto).unwrap();
        std::fs::copy(dir.path().join("other/backups/auto").join(&foreign.name), auto.join(&foreign.name)).unwrap();
        assert!(matches!(restore(&mut conn, Kind::Project, &foreign.name), Err(DbError::Invalid(_))));
        assert!(matches!(restore(&mut conn, Kind::Project, "../novelink.db"), Err(DbError::NotFound(_))));
        assert_eq!(meta_get(&conn, "name").unwrap().as_deref(), Some("P"));
    }

    #[test]
    fn a_backup_is_due_only_when_on_after_the_interval_and_after_a_change() {
        let (_dir, conn) = project();
        let now = now_ms();
        assert!(!due(&conn, now).unwrap(), "off by default");
        settings_patch(&conn, &BackupPatch { enabled: Some(true), interval_minutes: Some(5) }).unwrap();
        assert!(due(&conn, now).unwrap(), "the first backup is due at once");
        let newest = make(&conn).unwrap().unwrap();
        let later = newest.created_ms + 5 * 60_000;
        assert!(!due(&conn, newest.created_ms + 60_000).unwrap(), "before the interval");
        assert!(!due(&conn, later).unwrap(), "nothing changed since the backup");
        std::thread::sleep(std::time::Duration::from_millis(20));
        create_entry(&conn, &a_type(&conn), Some("Ann")).unwrap();
        assert!(due(&conn, later).unwrap());
    }

    #[test]
    fn closing_backs_up_only_a_changed_file_with_backups_on() {
        let (_dir, conn) = project();
        on_close(&conn);
        assert!(list(&conn).unwrap().is_empty(), "backups are off");
        settings_patch(&conn, &BackupPatch { enabled: Some(true), ..Default::default() }).unwrap();
        on_close(&conn);
        assert_eq!(list(&conn).unwrap().len(), 1);
        on_close(&conn);
        assert_eq!(list(&conn).unwrap().len(), 1, "unchanged since the last backup");
    }
}
