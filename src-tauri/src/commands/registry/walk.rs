use std::ffi::OsStr;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

use rusqlite::{Connection, OpenFlags, OptionalExtension};

pub(super) const DB_FILE: &str = "novelink.db";
const MAX_DEPTH: usize = 8;
const MAX_DIRS: usize = 20_000;
const MAX_ITEMS: usize = 1_000;
pub(super) const LIMITS: Limits = Limits {
    max_depth: MAX_DEPTH,
    max_dirs: MAX_DIRS,
    max_items: MAX_ITEMS,
};

#[derive(Debug, Clone, Copy)]
pub(super) struct Limits {
    pub(super) max_depth: usize,
    pub(super) max_dirs: usize,
    pub(super) max_items: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub(super) struct Found {
    pub(super) is_group: bool,
    pub(super) id: String,
    pub(super) name: String,
    pub(super) path: String,
    pub(super) group_id: Option<String>,
    pub(super) mtime_ms: i64,
}

#[derive(Debug, Default)]
pub(super) struct Walk {
    pub(super) found: Vec<Found>,
    pub(super) skipped: u32,
    pub(super) errors: u32,
    pub(super) truncated: bool,
}

/// Iterative walk. Never follows symlinks and never descends into a found folder.
/// Reaching `max_depth` stops descent there and sets `truncated` only if a deeper directory exists.
pub(super) fn walk(root: &Path, limits: Limits) -> Walk {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::registry::test_support::*;
    use std::io;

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
}
