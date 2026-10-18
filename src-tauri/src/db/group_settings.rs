//! Group settings as `meta` rows in the group file: name, description and shared rules.
//! Members come from the `members` table. A member whose file is gone reads as missing.

use std::path::{Path, PathBuf};

use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};

use super::open::{DbError, Result, meta_get, meta_set};
use super::tx::begin_write;

const DB_FILE: &str = "novelink.db";
const MAX_NAME: usize = 200;
const MAX_DESCRIPTION: usize = 2000;
const SCOPES: [&str; 2] = ["project", "group"];
const DEFAULT_SCOPE: &str = "project";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MemberStatus {
    /// The folder and its `novelink.db` exist, and the name was read.
    Found,
    /// The database exists but its name could not be read (locked, busy, or not a database).
    Unreadable,
    /// Neither the stored folder nor the registry's folder holds a `novelink.db`.
    Missing,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    pub project_id: String,
    pub path: String,
    pub name: Option<String>,
    pub status: MemberStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupSettings {
    pub name: String,
    pub description: String,
    /// Where a new entry is created by default: `project` or `group`.
    pub default_entry_scope: String,
    /// Where a new event is created by default: `project` or `group`.
    pub default_event_scope: String,
    pub members: Vec<Member>,
}

/// Each field is optional. A missing or null field keeps its stored value. Members are never patched.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GroupSettingsPatch {
    pub name: Option<String>,
    pub description: Option<String>,
    pub default_entry_scope: Option<String>,
    pub default_event_scope: Option<String>,
}

fn invalid(what: &str, reason: impl std::fmt::Display) -> DbError {
    DbError::Invalid(format!("group settings {what}: {reason}"))
}

fn scope_or_default(conn: &Connection, key: &str) -> Result<String> {
    Ok(meta_get(conn, key)?.unwrap_or_else(|| DEFAULT_SCOPE.to_string()))
}

/// Reads every field and the members. Absent keys read as empty text or the default scope.
pub fn settings_read(conn: &Connection, registry: &Path) -> Result<GroupSettings> {
    Ok(GroupSettings {
        name: meta_get(conn, "name")?.unwrap_or_default(),
        description: meta_get(conn, "description")?.unwrap_or_default(),
        default_entry_scope: scope_or_default(conn, "default_entry_scope")?,
        default_event_scope: scope_or_default(conn, "default_event_scope")?,
        members: members_read(conn, registry)?,
    })
}

/// Overlays the named fields on the stored settings, checks the result, and writes in one transaction.
/// Nothing is written when a check fails. Returns the settings after the write.
pub fn settings_patch(
    conn: &Connection,
    patch: &GroupSettingsPatch,
    registry: &Path,
) -> Result<GroupSettings> {
    let tx = begin_write(conn)?;
    let mut current = settings_read(&tx, registry)?;
    apply(&mut current, patch);
    current.check()?;
    meta_set(&tx, "name", &current.name)?;
    meta_set(&tx, "description", &current.description)?;
    meta_set(&tx, "default_entry_scope", &current.default_entry_scope)?;
    meta_set(&tx, "default_event_scope", &current.default_event_scope)?;
    tx.commit()?;
    settings_read(conn, registry)
}

fn apply(current: &mut GroupSettings, patch: &GroupSettingsPatch) {
    if let Some(name) = &patch.name {
        current.name = name.trim().to_string();
    }
    if let Some(description) = &patch.description {
        current.description = description.trim().to_string();
    }
    if let Some(scope) = &patch.default_entry_scope {
        current.default_entry_scope = scope.clone();
    }
    if let Some(scope) = &patch.default_event_scope {
        current.default_event_scope = scope.clone();
    }
}

impl GroupSettings {
    fn check(&self) -> Result<()> {
        if self.name.is_empty() {
            return Err(invalid("name", "is required"));
        }
        if self.name.chars().count() > MAX_NAME {
            return Err(invalid("name", format!("longer than {MAX_NAME} characters")));
        }
        if self.description.chars().count() > MAX_DESCRIPTION {
            return Err(invalid(
                "description",
                format!("longer than {MAX_DESCRIPTION} characters"),
            ));
        }
        for (what, scope) in [
            ("defaultEntryScope", &self.default_entry_scope),
            ("defaultEventScope", &self.default_event_scope),
        ] {
            if !SCOPES.contains(&scope.as_str()) {
                return Err(invalid(what, "must be project or group"));
            }
        }
        Ok(())
    }
}

fn members_read(conn: &Connection, registry: &Path) -> Result<Vec<Member>> {
    let mut stmt = conn.prepare("SELECT project_id, path FROM members ORDER BY project_id")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    let mut members = Vec::new();
    for row in rows {
        let (project_id, path) = row?;
        members.push(member(project_id, path, registry));
    }
    Ok(members)
}

/// Finds the member's folder: the stored one, else the registry's folder for the same id.
/// Only the folder's `novelink.db` decides presence. A failed name read never makes a member missing.
fn member(project_id: String, stored: String, registry: &Path) -> Member {
    let folder = if has_database(Path::new(&stored)) {
        PathBuf::from(&stored)
    } else {
        match registry_folder(registry, &project_id).filter(|folder| has_database(folder)) {
            Some(folder) => folder,
            None => {
                return Member {
                    project_id,
                    path: stored,
                    name: None,
                    status: MemberStatus::Missing,
                };
            }
        }
    };
    let path = folder.to_string_lossy().into_owned();
    match member_name(&folder.join(DB_FILE)) {
        Ok(name) => Member { project_id, path, name, status: MemberStatus::Found },
        Err(_) => Member { project_id, path, name: None, status: MemberStatus::Unreadable },
    }
}

fn has_database(folder: &Path) -> bool {
    folder.join(DB_FILE).is_file()
}

/// The folder the registry (`app.db`, a cache keyed by `meta.id`) has for this project. Opened read-only.
fn registry_folder(registry: &Path, project_id: &str) -> Option<PathBuf> {
    let conn = Connection::open_with_flags(registry, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    let path: Option<String> = conn
        .query_row("SELECT path FROM projects WHERE id = ?1", [project_id], |r| r.get(0))
        .optional()
        .ok()?;
    path.map(PathBuf::from)
}

/// Reads `meta.name` from the member file without writing to it.
fn member_name(db: &Path) -> Result<Option<String>> {
    let conn = Connection::open_with_flags(db, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    meta_get(&conn, "name")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::registry::{open_registry, upsert_project};
    use crate::db::{create_group, create_project, open_group, open_project};
    use std::fs;
    use std::path::PathBuf;

    fn fixture() -> (tempfile::TempDir, PathBuf, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        drop(create_group(&path, "Trilogy").unwrap());
        let conn = open_group(&path).unwrap();
        (dir, path, conn)
    }

    fn registry(dir: &tempfile::TempDir) -> PathBuf {
        dir.path().join("app.db")
    }

    fn patch(json: &str) -> GroupSettingsPatch {
        serde_json::from_str(json).unwrap()
    }

    /// A project folder laid out as the app does: `<parent>/<name>/novelink.db`.
    fn project_folder(parent: &Path, name: &str, title: &str) -> PathBuf {
        let folder = parent.join(name);
        fs::create_dir_all(&folder).unwrap();
        drop(create_project(&folder.join(DB_FILE), title, None).unwrap());
        folder
    }

    /// Records a folder the way the app does: the folder path, not the file path.
    fn add_member(conn: &Connection, id: &str, folder: &Path) {
        conn.execute(
            "INSERT INTO members (project_id, path) VALUES (?1, ?2)",
            rusqlite::params![id, folder.to_string_lossy()],
        )
        .unwrap();
    }

    #[test]
    fn fresh_group_reads_empty_text_and_project_scopes() {
        let (dir, _path, conn) = fixture();
        let settings = settings_read(&conn, &registry(&dir)).unwrap();
        assert_eq!(settings.name, "Trilogy");
        assert_eq!(settings.description, "");
        assert_eq!(settings.default_entry_scope, "project");
        assert_eq!(settings.default_event_scope, "project");
        assert!(settings.members.is_empty());
    }

    #[test]
    fn patch_round_trips_and_keeps_unnamed_fields() {
        let (dir, _path, conn) = fixture();
        let reg = registry(&dir);
        let after = settings_patch(
            &conn,
            &patch(r#"{"name":"  Saga  ","description":"Notes","defaultEventScope":"group"}"#),
            &reg,
        )
        .unwrap();
        assert_eq!(after.name, "Saga");
        assert_eq!(after.description, "Notes");
        assert_eq!(after.default_event_scope, "group");
        assert_eq!(after.default_entry_scope, "project");
        assert_eq!(settings_read(&conn, &reg).unwrap(), after);
    }

    #[test]
    fn empty_or_overlong_name_is_refused() {
        let (dir, _path, conn) = fixture();
        let reg = registry(&dir);
        let blank = settings_patch(&conn, &patch(r#"{"name":"   "}"#), &reg);
        assert!(matches!(blank, Err(DbError::Invalid(_))));
        let long = "a".repeat(MAX_NAME + 1);
        let too_long = settings_patch(&conn, &patch(&format!(r#"{{"name":"{long}"}}"#)), &reg);
        assert!(matches!(too_long, Err(DbError::Invalid(_))));
        assert_eq!(settings_read(&conn, &reg).unwrap().name, "Trilogy");
    }

    #[test]
    fn overlong_description_is_refused() {
        let (dir, _path, conn) = fixture();
        let reg = registry(&dir);
        let long = "x".repeat(MAX_DESCRIPTION + 1);
        let result = settings_patch(&conn, &patch(&format!(r#"{{"description":"{long}"}}"#)), &reg);
        assert!(matches!(result, Err(DbError::Invalid(_))));
        assert_eq!(settings_read(&conn, &reg).unwrap().description, "");
    }

    #[test]
    fn scopes_must_be_project_or_group() {
        let (dir, _path, conn) = fixture();
        let reg = registry(&dir);
        let result = settings_patch(&conn, &patch(r#"{"defaultEntryScope":"world"}"#), &reg);
        assert!(matches!(result, Err(DbError::Invalid(_))));
        assert_eq!(settings_read(&conn, &reg).unwrap().default_entry_scope, "project");
    }

    #[test]
    fn a_failing_field_writes_nothing() {
        let (dir, _path, conn) = fixture();
        let reg = registry(&dir);
        let result = settings_patch(
            &conn,
            &patch(r#"{"description":"kept?","defaultEntryScope":"nowhere"}"#),
            &reg,
        );
        assert!(matches!(result, Err(DbError::Invalid(_))));
        assert_eq!(settings_read(&conn, &reg).unwrap().description, "");
    }

    #[test]
    fn unknown_and_members_fields_are_refused_by_the_patch() {
        assert!(serde_json::from_str::<GroupSettingsPatch>(r#"{"colors":{}}"#).is_err());
        assert!(serde_json::from_str::<GroupSettingsPatch>(r#"{"members":[]}"#).is_err());
    }

    #[test]
    fn member_folder_with_a_database_is_found_with_its_name() {
        let (dir, _path, conn) = fixture();
        let ann = project_folder(dir.path(), "ann", "Ann's Book");
        add_member(&conn, "p-ann", &ann);
        let settings = settings_read(&conn, &registry(&dir)).unwrap();
        assert_eq!(settings.members.len(), 1);
        let member = &settings.members[0];
        assert_eq!(member.project_id, "p-ann");
        assert_eq!(member.path, ann.to_string_lossy());
        assert_eq!(member.name.as_deref(), Some("Ann's Book"));
        assert_eq!(member.status, MemberStatus::Found);
    }

    #[test]
    fn member_stays_found_while_another_connection_holds_a_write() {
        let (dir, _path, conn) = fixture();
        let ann = project_folder(dir.path(), "ann", "Ann's Book");
        add_member(&conn, "p-ann", &ann);
        let (writer, _) = open_project(&ann.join(DB_FILE)).unwrap();
        writer
            .execute_batch("BEGIN IMMEDIATE; UPDATE meta SET value = 'Draft' WHERE key = 'name';")
            .unwrap();
        let settings = settings_read(&conn, &registry(&dir)).unwrap();
        writer.execute_batch("COMMIT").unwrap();
        let member = &settings.members[0];
        assert_eq!(member.status, MemberStatus::Found);
        assert_eq!(member.name.as_deref(), Some("Ann's Book"));
    }

    #[test]
    fn database_that_cannot_be_read_is_unreadable_not_missing() {
        let (dir, _path, conn) = fixture();
        let ann = project_folder(dir.path(), "ann", "Ann's Book");
        fs::write(ann.join(DB_FILE), b"these bytes are not a sqlite database").unwrap();
        add_member(&conn, "p-ann", &ann);
        let member = settings_read(&conn, &registry(&dir)).unwrap().members.remove(0);
        assert_eq!(member.status, MemberStatus::Unreadable);
        assert_eq!(member.name, None);
        assert_eq!(member.path, ann.to_string_lossy());
    }

    #[test]
    fn folder_without_a_database_is_missing() {
        let (dir, _path, conn) = fixture();
        let bare = dir.path().join("bare");
        fs::create_dir_all(&bare).unwrap();
        add_member(&conn, "p-bare", &bare);
        let member = settings_read(&conn, &registry(&dir)).unwrap().members.remove(0);
        assert_eq!(member.status, MemberStatus::Missing);
        assert_eq!(member.name, None);
    }

    #[test]
    fn deleted_folder_is_missing() {
        let (dir, _path, conn) = fixture();
        let gone = project_folder(dir.path(), "gone", "Gone");
        add_member(&conn, "p-gone", &gone);
        fs::remove_dir_all(&gone).unwrap();
        let member = settings_read(&conn, &registry(&dir)).unwrap().members.remove(0);
        assert_eq!(member.status, MemberStatus::Missing);
    }

    #[test]
    fn stored_path_with_a_trailing_slash_is_found() {
        let (dir, _path, conn) = fixture();
        let ann = project_folder(dir.path(), "ann", "Ann's Book");
        add_member(&conn, "p-ann", Path::new(&format!("{}/", ann.display())));
        let member = settings_read(&conn, &registry(&dir)).unwrap().members.remove(0);
        assert_eq!(member.status, MemberStatus::Found);
        assert_eq!(member.name.as_deref(), Some("Ann's Book"));
    }

    #[cfg(unix)]
    #[test]
    fn stored_path_through_a_symlink_is_found() {
        let (dir, _path, conn) = fixture();
        let ann = project_folder(dir.path(), "ann", "Ann's Book");
        let link = dir.path().join("link");
        std::os::unix::fs::symlink(&ann, &link).unwrap();
        add_member(&conn, "p-ann", &link);
        let member = settings_read(&conn, &registry(&dir)).unwrap().members.remove(0);
        assert_eq!(member.status, MemberStatus::Found);
        assert_eq!(member.name.as_deref(), Some("Ann's Book"));
    }

    #[test]
    fn renamed_folder_is_found_through_the_registry() {
        let (dir, _path, conn) = fixture();
        let old = project_folder(dir.path(), "old", "Ann's Book");
        add_member(&conn, "p-ann", &old);
        let new = dir.path().join("new");
        fs::rename(&old, &new).unwrap();
        let reg = registry(&dir);
        let app = open_registry(&reg).unwrap();
        upsert_project(&app, "p-ann", &new.to_string_lossy(), "Ann's Book", None).unwrap();
        drop(app);
        let member = settings_read(&conn, &reg).unwrap().members.remove(0);
        assert_eq!(member.status, MemberStatus::Found);
        assert_eq!(member.path, new.to_string_lossy());
        assert_eq!(member.name.as_deref(), Some("Ann's Book"));
        assert!(!old.exists(), "reading members must not recreate the old folder");
    }

    #[test]
    fn registry_folder_without_a_database_is_missing() {
        let (dir, _path, conn) = fixture();
        let old = project_folder(dir.path(), "old", "Ann's Book");
        add_member(&conn, "p-ann", &old);
        fs::remove_dir_all(&old).unwrap();
        let reg = registry(&dir);
        let app = open_registry(&reg).unwrap();
        upsert_project(&app, "p-ann", &dir.path().join("nowhere").to_string_lossy(), "Ann", None).unwrap();
        drop(app);
        let member = settings_read(&conn, &reg).unwrap().members.remove(0);
        assert_eq!(member.status, MemberStatus::Missing);
    }
}
