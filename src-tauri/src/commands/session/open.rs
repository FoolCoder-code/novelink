use std::path::{Path, PathBuf};

use rusqlite::Connection;

use crate::db::entry_move::recover_entry_moves;
use crate::db::mention_upgrade::upgrade_literal_mentions;
use crate::db::orphans::prune_orphan_rows;
use crate::db::registry::{list_groups, open_registry};
use crate::db::{DbError, GroupStatus, meta_get, meta_set, open_group, open_project};
use crate::ipc_error::IpcError;
use crate::session::{Session, SessionInfo, Sessions};

use super::registry::{add_member, flush_registry_writes, record_group, record_project};
use super::{DB_FILE, PhaseTimer, register};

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

#[cfg(test)]
mod tests {
    use crate::commands::session::*;
    use crate::db::{create_group, create_project};
    use std::fs;
    use crate::db::entries::create_entry;
    use super::*;
    use tempfile::TempDir;
    use crate::commands::session::test_support::*;

    fn user_version(folder: &str) -> i64 {
        Connection::open(db_of(folder))
            .unwrap()
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap()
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
}
