//! Open, create, inspect and close the folder of this window.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::sync::mpsc::{self, SendError, Sender};
use std::time::Instant;

use rusqlite::{Connection, params};

use crate::db::entries::count_entries;
use crate::db::manuscript::{NodeKind, book_word_count, create_node};
use crate::db::entry_move::recover_entry_moves;
use crate::db::mention_upgrade::upgrade_literal_mentions;
use crate::db::orphans::prune_orphan_rows;
use crate::db::registry::{list_groups, open_registry, set_stats, upsert_group, upsert_project};
use crate::db::{
    DbError, GroupStatus, create_group, create_project, meta_get, meta_set, open_group,
    open_project, seed_builtin_types,
};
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

/// The database of an existing folder. Missing means `notFound`.
fn db_file(folder: &Path) -> Result<PathBuf, DbError> {
    let file = folder.join(DB_FILE);
    if file.exists() {
        Ok(file)
    } else {
        Err(DbError::NotFound(format!(
            "{DB_FILE} in {}",
            folder.display()
        )))
    }
}

/// The database path of a new folder. Refuses a folder that already holds one.
fn new_db_file(folder: &Path) -> Result<PathBuf, DbError> {
    let file = folder.join(DB_FILE);
    if file.exists() {
        Err(DbError::PathExists)
    } else {
        Ok(file)
    }
}

fn make_folder(folder: &Path) -> Result<(), DbError> {
    fs::create_dir_all(folder.join("assets"))
        .map_err(|e| DbError::Invalid(format!("create folder: {e}")))
}

/// Records the project in the group's `members` table, keyed by its id.
fn add_member(group_file: &Path, project_id: &str, folder: &Path) -> Result<(), DbError> {
    let conn = open_group(group_file)?;
    conn.execute(
        "INSERT INTO members (project_id, path) VALUES (?1, ?2)
         ON CONFLICT(project_id) DO UPDATE SET path = excluded.path WHERE members.path IS NOT excluded.path",
        params![project_id, folder.to_string_lossy()],
    )?;
    Ok(())
}

type RegistryJob = Box<dyn FnOnce() + Send>;

/// Registry writes run in order on one thread, off the open path. The registry caches the file's
/// state, so a write that lands a moment later is fine. Reads in this process flush the queue first.
fn registry_queue() -> &'static Sender<RegistryJob> {
    static QUEUE: OnceLock<Sender<RegistryJob>> = OnceLock::new();
    QUEUE.get_or_init(|| {
        let (tx, rx) = mpsc::channel::<RegistryJob>();
        let _ = std::thread::Builder::new()
            .name("registry-writes".into())
            .spawn(move || rx.into_iter().for_each(|job| job()));
        tx
    })
}

fn run_registry_job(job: impl FnOnce() + Send + 'static) {
    if let Err(SendError(job)) = registry_queue().send(Box::new(job)) {
        job();
    }
}

/// Waits until the registry writes queued so far have run.
pub(crate) fn flush_registry_writes() {
    let (done, wait) = mpsc::channel::<()>();
    if registry_queue()
        .send(Box::new(move || {
            let _ = done.send(());
        }))
        .is_ok()
    {
        let _ = wait.recv();
    }
}

/// Best effort: a registry failure is logged and never fails the command.
fn record_registry(
    registry: Option<&Path>,
    record: impl FnOnce(&Connection) -> Result<(), DbError> + Send + 'static,
) {
    let Some(path) = registry.map(Path::to_path_buf) else {
        return;
    };
    run_registry_job(move || {
        if let Err(e) = open_registry(&path).and_then(|reg| record(&reg)) {
            log::warn!("registry: {e}");
        }
    });
}

/// Reads the group row on the open path. Only the registry write is deferred.
fn record_group(registry: Option<&Path>, conn: &Connection, folder: &Path) {
    if registry.is_none() {
        return;
    }
    let row = (|| -> Result<(String, String), DbError> {
        let id = meta_get(conn, "id")?.unwrap_or_default();
        let name = meta_get(conn, "name")?.unwrap_or_default();
        Ok((id, name))
    })();
    match row {
        Ok((id, name)) => {
            let folder = folder.to_string_lossy().into_owned();
            record_registry(registry, move |reg| upsert_group(reg, &id, &folder, &name));
        }
        Err(e) => log::warn!("registry: {e}"),
    }
}

/// Reads the project row and its stats on the open path. Only the registry write is deferred.
fn record_project(registry: Option<&Path>, conn: &Connection, folder: &Path) {
    if registry.is_none() {
        return;
    }
    let row = (|| -> Result<_, DbError> {
        let id = meta_get(conn, "id")?.unwrap_or_default();
        let name = meta_get(conn, "name")?.unwrap_or_default();
        let group_id = meta_get(conn, "group_id")?;
        Ok((id, name, group_id, book_word_count(conn)?.words, count_entries(conn)?))
    })();
    match row {
        Ok((id, name, group_id, words, entries)) => {
            let folder = folder.to_string_lossy().into_owned();
            record_registry(registry, move |reg| {
                upsert_project(reg, &id, &folder, &name, group_id.as_deref())?;
                set_stats(reg, &id, words, entries)
            });
        }
        Err(e) => log::warn!("registry: {e}"),
    }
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

/// Best effort: a failed recovery keeps its markers for the next open.
fn recover_moves(conn: &Connection, group_path: &Path) {
    if let Err(e) = recover_entry_moves(conn, group_path) {
        log::error!("entry move recovery: {e}");
    }
}

/// Best effort: a failed cleanup must not block opening the project.
fn prune_orphans(conn: &Connection) {
    match prune_orphan_rows(conn) {
        Ok(0) => {}
        Ok(count) => log::info!("orphan rows pruned count={count}"),
        Err(e) => log::error!("orphan cleanup: {e}"),
    }
}

/// Best effort: a failed upgrade is retried on the next open.
fn upgrade_mentions(conn: &Connection) {
    match upgrade_literal_mentions(conn) {
        Ok(None) => {}
        Ok(Some(report)) => log::info!(
            "mention upgrade scanned={} converted={}",
            report.scanned,
            report.converted
        ),
        Err(e) => log::error!("mention upgrade: {e}"),
    }
}

/// Opens a project. If its group is missing or mismatched, a registry copy of that group
/// at another folder heals `group_path` and the project re-attaches once.
fn open_project_healed(
    file: &Path,
    registry: Option<&Path>,
) -> Result<(Connection, GroupStatus), DbError> {
    let (conn, status) = open_project(file)?;
    if !matches!(status, GroupStatus::Unavailable | GroupStatus::IdMismatch) {
        return Ok((conn, status));
    }
    let Some(group_id) = meta_get(&conn, "group_id")? else {
        return Ok((conn, status));
    };
    let Some(group_file) = find_group_file(registry, &group_id) else {
        return Ok((conn, status));
    };
    meta_set(&conn, "group_path", &group_file.to_string_lossy())?;
    drop(conn);
    open_project(file)
}

/// The registry's group at a folder whose database still has this `meta.id`.
fn find_group_file(registry: Option<&Path>, group_id: &str) -> Option<PathBuf> {
    let path = registry?;
    flush_registry_writes();
    let reg = open_registry(path).ok()?;
    list_groups(&reg)
        .ok()?
        .into_iter()
        .filter(|g| g.id == group_id)
        .map(|g| Path::new(&g.path).join(DB_FILE))
        .find(|file| file.exists() && file_group_id(file).as_deref() == Some(group_id))
}

fn file_group_id(file: &Path) -> Option<String> {
    let conn = open_group(file).ok()?;
    meta_get(&conn, "id").ok().flatten()
}

#[derive(Clone, Copy)]
enum Template {
    Blank,
    Novel,
    Short,
}

impl Template {
    fn parse(name: &str) -> Result<Self, DbError> {
        match name {
            "blank" => Ok(Self::Blank),
            "novel" => Ok(Self::Novel),
            "short" => Ok(Self::Short),
            other => Err(DbError::Invalid(format!("unknown template {other}"))),
        }
    }
}

/// Builds the starter tree of a new project.
fn build_template(conn: &Connection, template: Template) -> Result<(), DbError> {
    let (volume, chapter, scene) = match template {
        Template::Blank => (None, "第 1 章", "場景 1"),
        Template::Novel => (Some("第 1 卷"), "第 1 章", "場景 1"),
        Template::Short => (None, "正文", "正文"),
    };
    let mut parent = None;
    if let Some(title) = volume {
        parent = Some(create_node(conn, None, NodeKind::Volume, title)?.id);
    }
    let chapter_id = create_node(conn, parent.as_deref(), NodeKind::Chapter, chapter)?.id;
    create_node(conn, Some(&chapter_id), NodeKind::Scene, scene)?;
    Ok(())
}

pub fn session_create_group_impl(
    sessions: &Sessions,
    label: &str,
    folder: &str,
    name: &str,
    open: bool,
    registry: Option<&Path>,
) -> Result<SessionInfo, IpcError> {
    let folder = Path::new(folder);
    let file = new_db_file(folder)?;
    make_folder(folder)?;
    let conn = create_group(&file, name)?;
    seed_builtin_types(&conn)?;
    record_group(registry, &conn, folder);
    let session = Session::Group {
        conn,
        path: folder.to_path_buf(),
    };
    if open {
        register(sessions, label, session, registry)
    } else {
        session.info(registry)
    }
}

pub fn session_create_project_impl(
    sessions: &Sessions,
    label: &str,
    folder: &str,
    name: &str,
    group_folder: Option<&str>,
    template: &str,
    open: bool,
    registry: Option<&Path>,
) -> Result<SessionInfo, IpcError> {
    let template = Template::parse(template)?;
    let folder = Path::new(folder);
    let file = new_db_file(folder)?;
    let group = match group_folder {
        Some(gf) => {
            let group_file = Path::new(gf).join(DB_FILE);
            let group_conn = open_group(&group_file)?;
            let id = meta_get(&group_conn, "id")?
                .ok_or_else(|| DbError::Invalid("group has no id".into()))?;
            Some((id, group_file.to_string_lossy().into_owned()))
        }
        None => None,
    };
    make_folder(folder)?;
    let attach = group.as_ref().map(|(id, gf)| (id.as_str(), gf.as_str()));
    let conn = create_project(&file, name, attach)?;
    if attach.is_none() {
        seed_builtin_types(&conn)?;
    }
    build_template(&conn, template)?;
    drop(conn);
    let (conn, group_status) = open_project(&file)?;
    if let Some((_, gf)) = &group {
        let id = meta_get(&conn, "id")?.unwrap_or_default();
        add_member(Path::new(gf), &id, folder)?;
    }
    record_project(registry, &conn, folder);
    let session = Session::Project {
        conn,
        group_status,
        path: folder.to_path_buf(),
    };
    if open {
        return register(sessions, label, session, registry);
    }
    let mut info = session.info(registry)?;
    info.group_id = group.as_ref().map(|(id, _)| id.clone());
    info.group_folder = group_folder.map(str::to_string);
    Ok(info)
}

pub fn session_open_group_impl(
    sessions: &Sessions,
    label: &str,
    folder: &str,
    registry: Option<&Path>,
) -> Result<SessionInfo, IpcError> {
    let folder = Path::new(folder);
    let mut lap = PhaseTimer::new("open_group");
    let conn = open_group(&db_file(folder)?)?;
    lap.phase("open");
    upgrade_mentions(&conn);
    record_group(registry, &conn, folder);
    lap.phase("registry");
    register(
        sessions,
        label,
        Session::Group {
            conn,
            path: folder.to_path_buf(),
        },
        registry,
    )
}

pub fn session_open_project_impl(
    sessions: &Sessions,
    label: &str,
    folder: &str,
    registry: Option<&Path>,
) -> Result<SessionInfo, IpcError> {
    let folder = Path::new(folder);
    let mut lap = PhaseTimer::new("open_project");
    let file = db_file(folder)?;
    let group_path = {
        let (conn, _) = open_project(&file)?;
        meta_get(&conn, "group_path")?
    };
    lap.phase("read_group_path");
    if let Some(gp) = group_path {
        // A missing or broken group is reported as `unavailable` by open_project.
        let _ = open_group(Path::new(&gp));
    }
    lap.phase("migrate_group");
    let (conn, group_status) = open_project_healed(&file, registry)?;
    lap.phase("open");
    if group_status == GroupStatus::Attached {
        if let Some(gp) = meta_get(&conn, "group_path")? {
            recover_moves(&conn, Path::new(&gp));
        }
        lap.phase("recover_moves");
        prune_orphans(&conn);
        lap.phase("prune_orphans");
        if let Some(gp) = meta_get(&conn, "group_path")? {
            let id = meta_get(&conn, "id")?.unwrap_or_default();
            let _ = add_member(Path::new(&gp), &id, folder);
        }
        lap.phase("add_member");
    }
    if matches!(group_status, GroupStatus::None | GroupStatus::Attached) {
        upgrade_mentions(&conn);
    }
    record_project(registry, &conn, folder);
    lap.phase("registry");
    register(
        sessions,
        label,
        Session::Project {
            conn,
            group_status,
            path: folder.to_path_buf(),
        },
        registry,
    )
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
    use crate::db::entries::create_entry;
    use crate::db::registry::{list_groups, list_projects, open_registry};
    use crate::db::{EntryType, list_types};

    /// The connection's own types only (no group types).
    fn entry_types_list_impl(sessions: &Sessions, label: &str) -> Result<Vec<EntryType>, IpcError> {
        sessions.with(label, |s| Ok(list_types(s.conn())?))
    }

    use super::*;
    use tempfile::TempDir;

    fn path_str(p: &Path) -> String {
        p.to_str().unwrap().to_string()
    }

    fn db_of(folder: &str) -> PathBuf {
        Path::new(folder).join(DB_FILE)
    }

    fn user_version(folder: &str) -> i64 {
        Connection::open(db_of(folder))
            .unwrap()
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap()
    }

    fn own_type_count(sessions: &Sessions, label: &str) -> i64 {
        sessions
            .with(label, |s| {
                Ok(s.conn()
                    .query_row("SELECT count(*) FROM main.entry_types", [], |r| r.get(0))
                    .unwrap())
            })
            .unwrap()
    }

    /// Node kinds and titles, volumes first, then chapters, then scenes.
    fn tree(sessions: &Sessions, label: &str) -> Vec<(String, String)> {
        sessions
            .with(label, |s| {
                let mut stmt = s
                    .conn()
                    .prepare(
                        "SELECT kind, title FROM manuscript_nodes
                         ORDER BY CASE kind WHEN 'volume' THEN 0 WHEN 'chapter' THEN 1 ELSE 2 END",
                    )
                    .unwrap();
                let rows = stmt
                    .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
                    .unwrap()
                    .map(|r| r.unwrap())
                    .collect();
                Ok(rows)
            })
            .unwrap()
    }

    fn pair(kind: &str, title: &str) -> (String, String) {
        (kind.to_string(), title.to_string())
    }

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
    fn create_lays_out_folder_with_database_and_assets() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        for folder in [&gpath, &ppath] {
            assert!(db_of(folder).is_file());
            assert!(Path::new(folder).join("assets").is_dir());
        }
    }

    #[test]
    fn create_into_folder_with_database_is_path_exists() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        session_create_group_impl(&sessions, "a", &gpath, "G", true, None).unwrap();
        let err =
            session_create_group_impl(&sessions, "b", &gpath, "Other", true, None).unwrap_err();
        assert_eq!(err.code, "pathExists");
        assert!(session_info_impl(&sessions, "b", None).is_err());
    }

    #[test]
    fn open_folder_without_database_is_not_found() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let empty = path_str(&dir.path().join("empty"));
        fs::create_dir_all(&empty).unwrap();
        let err = session_open_group_impl(&sessions, "g", &empty, None).unwrap_err();
        assert_eq!(err.code, "notFound");
        let err = session_open_project_impl(&sessions, "p", &empty, None).unwrap_err();
        assert_eq!(err.code, "notFound");
    }

    #[test]
    fn blank_template_builds_chapter_and_scene() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "blank", true, None)
            .unwrap();
        assert_eq!(
            tree(&sessions, "p"),
            [pair("chapter", "第 1 章"), pair("scene", "場景 1")]
        );
    }

    #[test]
    fn novel_template_builds_volume_chapter_and_scene() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "novel",
            true,
            None,
        )
        .unwrap();
        assert_eq!(
            tree(&sessions, "p"),
            [
                pair("volume", "第 1 卷"),
                pair("chapter", "第 1 章"),
                pair("scene", "場景 1"),
            ]
        );
    }

    #[test]
    fn short_template_builds_chapter_and_scene_named_text() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "short", true, None)
            .unwrap();
        assert_eq!(
            tree(&sessions, "p"),
            [pair("chapter", "正文"), pair("scene", "正文")]
        );
    }

    #[test]
    fn unknown_template_is_invalid_and_touches_nothing() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p"));
        let err =
            session_create_project_impl(&sessions, "p", &ppath, "P", None, "poem", true, None)
                .unwrap_err();
        assert_eq!(err.code, "invalid");
        assert!(!dir.path().join("p").exists());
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

    #[test]
    fn opening_project_migrates_its_group_before_attaching() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        sessions.remove("g");
        sessions.remove("p");

        // Version 1 has no unique indexes, so drop the v2 ones first.
        let raw = Connection::open(db_of(&gpath)).unwrap();
        raw.execute_batch(
            "DROP INDEX relations_unique_kind;
             DROP INDEX relation_aliases_unique_side_text;
             DROP INDEX entry_aliases_unique_text;
             PRAGMA user_version = 1;",
        )
        .unwrap();
        drop(raw);

        let info = session_open_project_impl(&sessions, "p", &ppath, None).unwrap();
        assert_eq!(info.group_status.as_deref(), Some("attached"));
        assert_eq!(user_version(&gpath), 2);
    }

    #[test]
    fn missing_group_file_opens_project_as_unavailable() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        sessions.remove("g");
        sessions.remove("p");
        fs::remove_file(db_of(&gpath)).unwrap();

        let info = session_open_project_impl(&sessions, "p", &ppath, None).unwrap();
        assert_eq!(info.kind, "project");
        assert_eq!(info.group_status.as_deref(), Some("unavailable"));
    }

    #[test]
    fn group_from_command_has_builtin_types() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        session_create_group_impl(
            &sessions,
            "g",
            &path_str(&dir.path().join("g")),
            "G",
            true,
            None,
        )
        .unwrap();
        let types = entry_types_list_impl(&sessions, "g").unwrap();
        assert_eq!(types.len(), 5);
        assert_eq!(types[0].name, "角色");
    }

    #[test]
    fn project_without_group_has_builtin_types() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        session_create_project_impl(
            &sessions,
            "p",
            &path_str(&dir.path().join("p")),
            "P",
            None,
            "blank",
            true,
            None,
        )
        .unwrap();
        assert_eq!(entry_types_list_impl(&sessions, "p").unwrap().len(), 5);
    }

    #[test]
    fn project_with_group_has_no_own_types() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &path_str(&dir.path().join("p")),
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        assert_eq!(own_type_count(&sessions, "p"), 0);
    }

    #[test]
    fn create_project_with_missing_group_fails() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gone = path_str(&dir.path().join("gone"));
        let err = session_create_project_impl(
            &sessions,
            "p",
            &path_str(&dir.path().join("p")),
            "P",
            Some(&gone),
            "blank",
            true,
            None,
        )
        .unwrap_err();
        assert_eq!(err.code, "sqlite");
    }

    /// The group file's `members` rows as `(project_id, path)`.
    fn members(gpath: &str) -> Vec<(String, String)> {
        let conn = Connection::open(db_of(gpath)).unwrap();
        let mut stmt = conn
            .prepare("SELECT project_id, path FROM members ORDER BY project_id")
            .unwrap();
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    #[test]
    fn member_row_is_written_on_create() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let p = session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        assert_eq!(members(&gpath), [(p.id, ppath)]);
    }

    #[test]
    fn member_row_is_written_on_open() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let p = session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        sessions.remove("p");
        Connection::open(db_of(&gpath))
            .unwrap()
            .execute("DELETE FROM members", [])
            .unwrap();

        session_open_project_impl(&sessions, "p", &ppath, None).unwrap();
        assert_eq!(members(&gpath), [(p.id, ppath)]);
    }

    #[test]
    fn member_row_is_kept_when_the_folder_is_unchanged() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let p = session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        for _ in 0..2 {
            sessions.remove("p");
            session_open_project_impl(&sessions, "p", &ppath, None).unwrap();
        }
        assert_eq!(members(&gpath), vec![(p.id, ppath)]);
    }

    #[test]
    fn member_path_follows_moved_project_folder() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        let qpath = path_str(&dir.path().join("q"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, None).unwrap();
        let p = session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            None,
        )
        .unwrap();
        sessions.remove("p");
        fs::rename(&ppath, &qpath).unwrap();

        session_open_project_impl(&sessions, "p", &qpath, None).unwrap();
        assert_eq!(members(&gpath), [(p.id, qpath)]);
    }

    #[test]
    fn moved_group_is_healed_from_registry() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let a = path_str(&dir.path().join("a"));
        let b = path_str(&dir.path().join("b"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &a, "G", true, Some(&reg)).unwrap();
        let p = session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&a),
            "blank",
            true,
            Some(&reg),
        )
        .unwrap();
        sessions.remove("g");
        sessions.remove("p");
        fs::rename(&a, &b).unwrap();
        session_open_group_impl(&sessions, "g", &b, Some(&reg)).unwrap();
        sessions.remove("g");

        let info = session_open_project_impl(&sessions, "p", &ppath, Some(&reg)).unwrap();
        assert_eq!(info.group_status.as_deref(), Some("attached"));
        let group_path: String = Connection::open(db_of(&ppath))
            .unwrap()
            .query_row("SELECT value FROM meta WHERE key = 'group_path'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(group_path, path_str(&db_of(&b)));
        assert_eq!(members(&b), [(p.id, ppath)]);
    }

    fn reg_db(dir: &TempDir) -> PathBuf {
        dir.path().join("app.db")
    }

    #[test]
    fn registry_rows_carry_id_name_and_group() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        let g = session_create_group_impl(&sessions, "g", &gpath, "G", true, Some(&reg)).unwrap();
        let p = session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            Some(&reg),
        )
        .unwrap();

        flush_registry_writes();
        let conn = open_registry(&reg).unwrap();
        let groups = list_groups(&conn).unwrap();
        assert_eq!(groups.len(), 1);
        assert_eq!(
            (groups[0].id.as_str(), groups[0].path.as_str()),
            (g.id.as_str(), gpath.as_str())
        );
        assert_eq!(groups[0].name, "G");
        let projects = list_projects(&conn).unwrap();
        assert_eq!(projects.len(), 1);
        assert_eq!(
            (projects[0].id.as_str(), projects[0].path.as_str()),
            (p.id.as_str(), ppath.as_str())
        );
        assert_eq!(projects[0].name, "P");
        assert_eq!(projects[0].group_id.as_deref(), Some(g.id.as_str()));
    }

    #[test]
    fn registry_stats_count_own_entries_on_reopen() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let ppath = path_str(&dir.path().join("p"));
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "novel", true, Some(&reg))
            .unwrap();
        let type_id = sessions
            .with("p", |s| Ok(list_types(s.conn())?[0].id.clone()))
            .unwrap();
        sessions
            .with("p", |s| {
                create_entry(s.conn(), &type_id, Some("甲"))?;
                Ok(())
            })
            .unwrap();
        sessions.remove("p");

        session_open_project_impl(&sessions, "p", &ppath, Some(&reg)).unwrap();
        flush_registry_writes();
        let rows = list_projects(&open_registry(&reg).unwrap()).unwrap();
        assert_eq!(rows[0].entry_count, Some(1));
        assert_eq!(rows[0].word_count, Some(0));
    }

    #[test]
    fn registry_failure_does_not_fail_the_command() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let blocker = dir.path().join("afile");
        fs::write(&blocker, b"").unwrap();
        let reg = blocker.join("app.db");
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "g", &gpath, "G", true, Some(&reg)).unwrap();
        session_create_project_impl(
            &sessions,
            "p",
            &ppath,
            "P",
            Some(&gpath),
            "blank",
            true,
            Some(&reg),
        )
        .unwrap();
        sessions.remove("p");
        session_open_project_impl(&sessions, "p", &ppath, Some(&reg)).unwrap();
    }

    #[test]
    fn create_project_without_open_keeps_window_session() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let gpath = path_str(&dir.path().join("g"));
        let first = path_str(&dir.path().join("first"));
        let ppath = path_str(&dir.path().join("p"));
        session_create_group_impl(&sessions, "w", &gpath, "G", true, Some(&reg)).unwrap();
        let first_info = session_create_project_impl(
            &sessions,
            "w",
            &first,
            "First",
            Some(&gpath),
            "blank",
            true,
            Some(&reg),
        )
        .unwrap();

        let info = session_create_project_impl(
            &sessions,
            "w",
            &ppath,
            "P",
            Some(&gpath),
            "novel",
            false,
            Some(&reg),
        )
        .unwrap();
        assert_eq!(
            (info.kind.as_str(), info.path.as_str()),
            ("project", ppath.as_str())
        );
        assert!(db_of(&ppath).is_file());
        assert!(Path::new(&ppath).join("assets").is_dir());
        assert!(members(&gpath).contains(&(info.id.clone(), ppath.clone())));
        assert_eq!(info.group_folder.as_deref(), Some(gpath.as_str()));
        flush_registry_writes();
        let projects = list_projects(&open_registry(&reg).unwrap()).unwrap();
        assert!(projects.iter().any(|p| p.id == info.id));
        assert_eq!(session_info_impl(&sessions, "w", None).unwrap(), first_info);
    }

    #[test]
    fn create_group_without_open_keeps_window_session() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let first = session_create_project_impl(
            &sessions,
            "w",
            &path_str(&dir.path().join("p")),
            "P",
            None,
            "blank",
            true,
            Some(&reg),
        )
        .unwrap();
        let gpath = path_str(&dir.path().join("g"));

        let info =
            session_create_group_impl(&sessions, "w", &gpath, "G", false, Some(&reg)).unwrap();
        assert_eq!(
            (info.kind.as_str(), info.path.as_str()),
            ("group", gpath.as_str())
        );
        assert!(db_of(&gpath).is_file());
        assert!(Path::new(&gpath).join("assets").is_dir());
        flush_registry_writes();
        let groups = list_groups(&open_registry(&reg).unwrap()).unwrap();
        assert!(groups.iter().any(|g| g.id == info.id));
        assert_eq!(session_info_impl(&sessions, "w", None).unwrap(), first);
    }

    #[test]
    fn create_without_open_and_no_session_stays_no_session() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        session_create_group_impl(&sessions, "w", &gpath, "G", false, None).unwrap();
        assert_eq!(
            session_info_impl(&sessions, "w", None).unwrap_err().code,
            "noSession"
        );
        let ppath = path_str(&dir.path().join("p"));
        session_create_project_impl(&sessions, "w", &ppath, "P", None, "blank", false, None)
            .unwrap();
        assert_eq!(
            session_info_impl(&sessions, "w", None).unwrap_err().code,
            "noSession"
        );
    }

    #[test]
    fn create_without_open_into_existing_database_is_path_exists() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let gpath = path_str(&dir.path().join("g"));
        session_create_group_impl(&sessions, "a", &gpath, "G", true, None).unwrap();
        let err =
            session_create_group_impl(&sessions, "b", &gpath, "Other", false, None).unwrap_err();
        assert_eq!(err.code, "pathExists");
        let err =
            session_create_project_impl(&sessions, "b", &gpath, "P", None, "blank", false, None)
                .unwrap_err();
        assert_eq!(err.code, "pathExists");
        assert_eq!(
            session_info_impl(&sessions, "b", None).unwrap_err().code,
            "noSession"
        );
    }

    #[test]
    fn create_without_open_with_unknown_template_leaves_nothing_behind() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let ppath = path_str(&dir.path().join("p"));
        let err =
            session_create_project_impl(&sessions, "p", &ppath, "P", None, "poem", false, None)
                .unwrap_err();
        assert_eq!(err.code, "invalid");
        assert!(!dir.path().join("p").exists());
        assert_eq!(
            session_info_impl(&sessions, "p", None).unwrap_err().code,
            "noSession"
        );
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

    /// A grouped project and its group in folders, with the given entry and relation counts.
    /// Returns the group folder and the project folder.
    fn seed_switch_fixture(dir: &Path, group_n: usize, project_n: usize, relations: usize) -> (PathBuf, PathBuf) {
        let gdir = dir.join("g");
        let pdir = dir.join("p");
        fs::create_dir_all(&gdir).unwrap();
        fs::create_dir_all(&pdir).unwrap();
        let gfile = gdir.join(DB_FILE);
        let g = create_group(&gfile, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let t = crate::db::types::create_type(&g, "人物", "entity-character", "circle").unwrap();
        let group_ids: Vec<String> = (0..group_n)
            .map(|i| create_entry(&g, &t.id, Some(&format!("G{i}"))).unwrap().id)
            .collect();
        drop(g);
        let pfile = pdir.join(DB_FILE);
        drop(create_project(&pfile, "P", Some((&gid, gfile.to_str().unwrap()))).unwrap());
        let (conn, _) = open_project(&pfile).unwrap();
        let project_ids: Vec<String> = (0..project_n)
            .map(|i| create_entry(&conn, &t.id, Some(&format!("P{i}"))).unwrap().id)
            .collect();
        let mut batch = String::from("BEGIN;");
        for i in 0..relations {
            batch += &format!(
                "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) \
                 VALUES ('r{i}', '{}', '{}', 'k', 0);",
                project_ids[i % project_n],
                group_ids[i % group_n]
            );
        }
        batch += "COMMIT;";
        conn.execute_batch(&batch).unwrap();
        (gdir, pdir)
    }

    /// Median of `runs` timings of `f`, printed as one `bench` line.
    fn bench_ms(label: &str, runs: usize, mut f: impl FnMut()) -> f64 {
        let mut ms: Vec<f64> = (0..runs)
            .map(|_| {
                let start = std::time::Instant::now();
                f();
                start.elapsed().as_secs_f64() * 1000.0
            })
            .collect();
        ms.sort_by(|a, b| a.total_cmp(b));
        let median = ms[runs / 2];
        eprintln!("bench {label:<28} median_ms={median:.2} min_ms={:.2} max_ms={:.2}", ms[0], ms[runs - 1]);
        median
    }

    /// Dev benchmark, not part of the suite: 300 group entries, 500 project entries, 800 relations.
    /// `cargo test bench_version_switch -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn bench_version_switch() {
        bench_switch_at(300, 500, 800);
    }

    /// Dev benchmark, not part of the suite: ten times the scale of `bench_version_switch`.
    #[test]
    #[ignore]
    fn bench_version_switch_large() {
        bench_switch_at(3000, 5000, 8000);
    }

    fn bench_switch_at(group_n: usize, project_n: usize, relations: usize) {
        use crate::db::effective_types::list_effective_types;
        use crate::db::summary::{entries_summary, type_counts};
        let dir = TempDir::new().unwrap();
        let (gdir, pdir) = seed_switch_fixture(dir.path(), group_n, project_n, relations);
        let gfile = gdir.join(DB_FILE);
        let pfile = pdir.join(DB_FILE);
        let (gp, pp) = (path_str(&gdir), path_str(&pdir));
        let sessions = Sessions::default();
        const RUNS: usize = 5;

        bench_ms("open_group (file)", RUNS, || {
            drop(open_group(&gfile).unwrap());
        });
        bench_ms("raw open + wal (file)", RUNS, || {
            let c = rusqlite::Connection::open(&pfile).unwrap();
            c.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;").unwrap();
        });
        bench_ms("open_project (file)", RUNS, || {
            drop(open_project(&pfile).unwrap());
        });
        let (conn, _) = open_project(&pfile).unwrap();
        bench_ms("prune_orphan_rows (clean)", RUNS, || {
            prune_orphan_rows(&conn).unwrap();
        });
        bench_ms("recover_entry_moves (none)", RUNS, || {
            recover_entry_moves(&conn, &gfile).unwrap();
        });
        bench_ms("list_effective_types", RUNS, || {
            list_effective_types(&conn).unwrap();
        });
        bench_ms("type_counts", RUNS, || {
            type_counts(&conn).unwrap();
        });
        bench_ms("entries_summary (all)", RUNS, || {
            entries_summary(&conn, None).unwrap();
        });
        drop(conn);
        bench_ms("session_open_group", RUNS, || {
            session_open_group_impl(&sessions, "w1", &gp, None).unwrap();
        });
        bench_ms("session_open_project", RUNS, || {
            session_open_project_impl(&sessions, "w2", &pp, None).unwrap();
        });
        let reg = dir.path().join("app.db");
        drop(open_registry(&reg).unwrap());
        bench_ms("session_open_project +reg", RUNS, || {
            session_open_project_impl(&sessions, "w2", &pp, Some(&reg)).unwrap();
        });
    }
    #[test]
    fn registry_writes_run_in_order_before_a_flush() {
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        for i in 0..3 {
            let seen = seen.clone();
            run_registry_job(move || seen.lock().unwrap().push(i));
        }
        flush_registry_writes();
        assert_eq!(*seen.lock().unwrap(), vec![0, 1, 2]);
    }
}
