use std::path::Path;
use std::sync::OnceLock;
use std::sync::mpsc::{self, SendError, Sender};

use rusqlite::{Connection, params};

use crate::db::entries::count_entries;
use crate::db::manuscript::book_word_count;
use crate::db::registry::{open_registry, set_stats, upsert_group, upsert_project};
use crate::db::{DbError, meta_get, open_group};

/// Records the project in the group's `members` table, keyed by its id.
pub(crate) fn add_member(group_file: &Path, project_id: &str, folder: &Path) -> Result<(), DbError> {
    let conn = open_group(group_file)?;
    conn.execute(
        "INSERT INTO members (project_id, path) VALUES (?1, ?2)
         ON CONFLICT(project_id) DO UPDATE SET path = excluded.path WHERE members.path IS NOT excluded.path",
        params![project_id, folder.to_string_lossy()],
    )?;
    Ok(())
}

/// Takes the project off the group's `members` table.
pub(crate) fn remove_member(group_file: &Path, project_id: &str) -> Result<(), DbError> {
    open_group(group_file)?.execute("DELETE FROM members WHERE project_id = ?1", [project_id])?;
    Ok(())
}

/// After the project's group link changed from `from` to `to` (group files), moves its row between the two member
/// lists. Best effort, as when a project opens: the link itself is in the project file.
pub(crate) fn move_member(from: Option<&Path>, to: Option<&Path>, project_id: &str, folder: &Path) {
    if from == to {
        return;
    }
    if let Some(old) = from {
        if let Err(e) = remove_member(old, project_id) {
            log::warn!("member not removed from the old group: {e}");
        }
    }
    if let Some(new) = to {
        if let Err(e) = add_member(new, project_id, folder) {
            log::warn!("member not recorded in the group: {e}");
        }
    }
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
pub(crate) fn record_group(registry: Option<&Path>, conn: &Connection, folder: &Path) {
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
pub(crate) fn record_project(registry: Option<&Path>, conn: &Connection, folder: &Path) {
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

#[cfg(test)]
mod tests {
    use crate::commands::session::*;
    use std::fs;
    use crate::db::entries::create_entry;
    use crate::db::registry::{list_groups, list_projects, open_registry};
    use crate::db::list_types;
    use super::*;
    use tempfile::TempDir;
    use crate::commands::session::test_support::*;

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
    fn registry_writes_run_in_order_before_a_flush() {
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        for i in 0..3 {
            let seen = seen.clone();
            run_registry_job(move || seen.lock().unwrap().push(i));
        }
        flush_registry_writes();
        assert_eq!(*seen.lock().unwrap(), vec![0, 1, 2]);
    }

    #[test]
    fn registry_lists_see_creates_still_queued() {
        let dir = TempDir::new().unwrap();
        let sessions = Sessions::default();
        let reg = reg_db(&dir);
        let gpath = path_str(&dir.path().join("g"));
        let ppath = path_str(&dir.path().join("p"));
        let (release, gate) = std::sync::mpsc::channel::<()>();
        run_registry_job(move || {
            let _ = gate.recv();
        });
        session_create_group_impl(&sessions, "g", &gpath, "G", false, Some(&reg)).unwrap();
        session_create_project_impl(&sessions, "p", &ppath, "P", None, "blank", false, Some(&reg))
            .unwrap();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(50));
            let _ = release.send(());
        });

        let groups = crate::commands::registry::registry_groups_impl(&reg).unwrap();
        let projects = crate::commands::registry::registry_projects_impl(&reg).unwrap();
        assert_eq!(groups.len(), 1);
        assert_eq!(projects.len(), 1);
    }
}
