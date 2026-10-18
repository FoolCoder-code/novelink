//! Group settings as `meta` rows in the group file: name, description and shared rules.
//! Members come from the `members` table. A member whose file is gone reads as missing.

use std::path::Path;

use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};

use super::open::{DbError, Result, meta_get, meta_set};
use super::tx::begin_write;

const MAX_NAME: usize = 200;
const MAX_DESCRIPTION: usize = 2000;
const SCOPES: [&str; 2] = ["project", "group"];
const DEFAULT_SCOPE: &str = "project";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    pub project_id: String,
    pub path: String,
    pub name: Option<String>,
    pub missing: bool,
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
pub fn settings_read(conn: &Connection) -> Result<GroupSettings> {
    Ok(GroupSettings {
        name: meta_get(conn, "name")?.unwrap_or_default(),
        description: meta_get(conn, "description")?.unwrap_or_default(),
        default_entry_scope: scope_or_default(conn, "default_entry_scope")?,
        default_event_scope: scope_or_default(conn, "default_event_scope")?,
        members: members_read(conn)?,
    })
}

/// Overlays the named fields on the stored settings, checks the result, and writes in one transaction.
/// Nothing is written when a check fails. Returns the settings after the write.
pub fn settings_patch(conn: &Connection, patch: &GroupSettingsPatch) -> Result<GroupSettings> {
    let tx = begin_write(conn)?;
    let mut current = settings_read(&tx)?;
    apply(&mut current, patch);
    current.check()?;
    meta_set(&tx, "name", &current.name)?;
    meta_set(&tx, "description", &current.description)?;
    meta_set(&tx, "default_entry_scope", &current.default_entry_scope)?;
    meta_set(&tx, "default_event_scope", &current.default_event_scope)?;
    tx.commit()?;
    settings_read(conn)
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

fn members_read(conn: &Connection) -> Result<Vec<Member>> {
    let mut stmt = conn.prepare("SELECT project_id, path FROM members ORDER BY project_id")?;
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    let mut members = Vec::new();
    for row in rows {
        let (project_id, path) = row?;
        let present = Path::new(&path).is_file();
        let name = if present { member_name(Path::new(&path)) } else { None };
        members.push(Member {
            project_id,
            path,
            name,
            missing: !present,
        });
    }
    Ok(members)
}

/// Reads a member's name without writing to its file. Any failure reads as no name.
fn member_name(path: &Path) -> Option<String> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    meta_get(&conn, "name").ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{create_group, create_project, open_group};
    use std::path::PathBuf;

    fn fixture() -> (tempfile::TempDir, PathBuf, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        drop(create_group(&path, "Trilogy").unwrap());
        let conn = open_group(&path).unwrap();
        (dir, path, conn)
    }

    fn patch(json: &str) -> GroupSettingsPatch {
        serde_json::from_str(json).unwrap()
    }

    fn add_member(conn: &Connection, id: &str, path: &Path) {
        conn.execute(
            "INSERT INTO members (project_id, path) VALUES (?1, ?2)",
            rusqlite::params![id, path.to_string_lossy()],
        )
        .unwrap();
    }

    #[test]
    fn fresh_group_reads_empty_text_and_project_scopes() {
        let (_dir, _path, conn) = fixture();
        let settings = settings_read(&conn).unwrap();
        assert_eq!(settings.name, "Trilogy");
        assert_eq!(settings.description, "");
        assert_eq!(settings.default_entry_scope, "project");
        assert_eq!(settings.default_event_scope, "project");
        assert!(settings.members.is_empty());
    }

    #[test]
    fn patch_round_trips_and_keeps_unnamed_fields() {
        let (_dir, _path, conn) = fixture();
        let after = settings_patch(
            &conn,
            &patch(r#"{"name":"  Saga  ","description":"Notes","defaultEventScope":"group"}"#),
        )
        .unwrap();
        assert_eq!(after.name, "Saga");
        assert_eq!(after.description, "Notes");
        assert_eq!(after.default_event_scope, "group");
        assert_eq!(after.default_entry_scope, "project");
        assert_eq!(settings_read(&conn).unwrap(), after);
    }

    #[test]
    fn empty_or_overlong_name_is_refused() {
        let (_dir, _path, conn) = fixture();
        let blank = settings_patch(&conn, &patch(r#"{"name":"   "}"#));
        assert!(matches!(blank, Err(DbError::Invalid(_))));
        let long = "a".repeat(MAX_NAME + 1);
        let too_long = settings_patch(&conn, &patch(&format!(r#"{{"name":"{long}"}}"#)));
        assert!(matches!(too_long, Err(DbError::Invalid(_))));
        assert_eq!(settings_read(&conn).unwrap().name, "Trilogy");
    }

    #[test]
    fn overlong_description_is_refused() {
        let (_dir, _path, conn) = fixture();
        let long = "x".repeat(MAX_DESCRIPTION + 1);
        let result = settings_patch(&conn, &patch(&format!(r#"{{"description":"{long}"}}"#)));
        assert!(matches!(result, Err(DbError::Invalid(_))));
        assert_eq!(settings_read(&conn).unwrap().description, "");
    }

    #[test]
    fn scopes_must_be_project_or_group() {
        let (_dir, _path, conn) = fixture();
        let result = settings_patch(&conn, &patch(r#"{"defaultEntryScope":"world"}"#));
        assert!(matches!(result, Err(DbError::Invalid(_))));
        assert_eq!(settings_read(&conn).unwrap().default_entry_scope, "project");
    }

    #[test]
    fn a_failing_field_writes_nothing() {
        let (_dir, _path, conn) = fixture();
        let result = settings_patch(
            &conn,
            &patch(r#"{"description":"kept?","defaultEntryScope":"nowhere"}"#),
        );
        assert!(matches!(result, Err(DbError::Invalid(_))));
        assert_eq!(settings_read(&conn).unwrap().description, "");
    }

    #[test]
    fn unknown_and_members_fields_are_refused_by_the_patch() {
        assert!(serde_json::from_str::<GroupSettingsPatch>(r#"{"colors":{}}"#).is_err());
        assert!(serde_json::from_str::<GroupSettingsPatch>(r#"{"members":[]}"#).is_err());
    }

    #[test]
    fn members_mark_present_files_with_their_name_and_missing_ones() {
        let (dir, _path, conn) = fixture();
        let present = dir.path().join("ann.db");
        drop(create_project(&present, "Ann's Book", None).unwrap());
        add_member(&conn, "p-ann", &present);
        add_member(&conn, "p-gone", &dir.path().join("gone.db"));
        let settings = settings_read(&conn).unwrap();
        assert_eq!(settings.members.len(), 2);
        let ann = &settings.members[0];
        assert_eq!(ann.project_id, "p-ann");
        assert_eq!(ann.name.as_deref(), Some("Ann's Book"));
        assert!(!ann.missing);
        let gone = &settings.members[1];
        assert_eq!(gone.project_id, "p-gone");
        assert_eq!(gone.name, None);
        assert!(gone.missing);
    }
}
