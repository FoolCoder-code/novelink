//! Project general settings: the name shown in the app, notes, and the backup switch and interval.
//! `use_scenes` off means that the writing page shows volumes and chapters only. The text still lives in scenes.
//! The name lives in the `name` key that `create_project` writes. The rest are `general.*` keys.
//! Backup values are stored only. No backup runs yet.

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use super::open::{DbError, Result, meta_get, meta_set};
use super::tx::begin_write;

const MAX_NAME: usize = 200;
const MAX_NOTES: usize = 5000;
const INTERVALS: [u32; 4] = [5, 15, 30, 60];
const DEFAULT_INTERVAL: u32 = 30;

const NAME_KEY: &str = "name";
const NOTES_KEY: &str = "general.notes";
const USE_SCENES_KEY: &str = "general.use_scenes";
const BACKUP_ENABLED_KEY: &str = "general.backup_enabled";
const BACKUP_INTERVAL_KEY: &str = "general.backup_interval_minutes";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectGeneral {
    pub name: String,
    pub notes: String,
    pub use_scenes: bool,
    pub backup_enabled: bool,
    pub backup_interval_minutes: u32,
}

/// Each field is optional. A missing or null field keeps its stored value.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectGeneralPatch {
    pub name: Option<String>,
    pub notes: Option<String>,
    pub use_scenes: Option<bool>,
    pub backup_enabled: Option<bool>,
    pub backup_interval_minutes: Option<u32>,
}

fn invalid(what: &str, reason: impl std::fmt::Display) -> DbError {
    DbError::Invalid(format!("project general {what}: {reason}"))
}

/// Reads every field. Absent keys take their defaults. A stored interval that does not parse is an error.
pub fn general_read(conn: &Connection) -> Result<ProjectGeneral> {
    let backup_enabled = meta_get(conn, BACKUP_ENABLED_KEY)?.is_some_and(|v| v == "true");
    let backup_interval_minutes = match meta_get(conn, BACKUP_INTERVAL_KEY)? {
        None => DEFAULT_INTERVAL,
        Some(value) => value
            .parse::<u32>()
            .map_err(|e| invalid("backup interval", e))?,
    };
    Ok(ProjectGeneral {
        name: meta_get(conn, NAME_KEY)?.unwrap_or_default(),
        notes: meta_get(conn, NOTES_KEY)?.unwrap_or_default(),
        use_scenes: meta_get(conn, USE_SCENES_KEY)?.is_none_or(|v| v != "false"),
        backup_enabled,
        backup_interval_minutes,
    })
}

/// Overlays the named fields on the stored settings, checks the result, and writes every key in one transaction.
/// Nothing is written when a check fails. Returns the settings after the write.
pub fn general_patch(conn: &Connection, patch: &ProjectGeneralPatch) -> Result<ProjectGeneral> {
    let tx = begin_write(conn)?;
    let mut general = general_read(&tx)?;
    apply(&mut general, patch);
    general.check()?;
    write_all(&tx, &general)?;
    tx.commit()?;
    Ok(general)
}

fn apply(general: &mut ProjectGeneral, patch: &ProjectGeneralPatch) {
    if let Some(name) = &patch.name {
        general.name = name.trim().to_string();
    }
    if let Some(notes) = &patch.notes {
        general.notes = notes.trim().to_string();
    }
    if let Some(use_scenes) = patch.use_scenes {
        general.use_scenes = use_scenes;
    }
    if let Some(enabled) = patch.backup_enabled {
        general.backup_enabled = enabled;
    }
    if let Some(minutes) = patch.backup_interval_minutes {
        general.backup_interval_minutes = minutes;
    }
}

impl ProjectGeneral {
    fn check(&self) -> Result<()> {
        let name_length = self.name.chars().count();
        if name_length == 0 {
            return Err(invalid("name", "required"));
        }
        if name_length > MAX_NAME {
            return Err(invalid("name", format!("longer than {MAX_NAME} characters")));
        }
        if self.notes.chars().count() > MAX_NOTES {
            return Err(invalid("notes", format!("longer than {MAX_NOTES} characters")));
        }
        if !INTERVALS.contains(&self.backup_interval_minutes) {
            return Err(invalid("backup interval", "must be 5, 15, 30 or 60 minutes"));
        }
        Ok(())
    }
}

fn write_all(conn: &Connection, general: &ProjectGeneral) -> Result<()> {
    meta_set(conn, NAME_KEY, &general.name)?;
    meta_set(conn, NOTES_KEY, &general.notes)?;
    let use_scenes = if general.use_scenes { "true" } else { "false" };
    meta_set(conn, USE_SCENES_KEY, use_scenes)?;
    let enabled = if general.backup_enabled { "true" } else { "false" };
    meta_set(conn, BACKUP_ENABLED_KEY, enabled)?;
    meta_set(conn, BACKUP_INTERVAL_KEY, &general.backup_interval_minutes.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{create_project, open_project};

    fn fixture() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "灰港之夜", None).unwrap();
        (dir, conn)
    }

    fn patch(json: &str) -> ProjectGeneralPatch {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn fresh_project_reads_its_name_and_defaults() {
        let (_dir, conn) = fixture();
        let general = general_read(&conn).unwrap();
        assert_eq!(general.name, "灰港之夜");
        assert_eq!(general.notes, "");
        assert!(!general.backup_enabled);
        assert_eq!(general.backup_interval_minutes, 30);
        assert!(general.use_scenes);
    }

    #[test]
    fn the_scene_level_can_be_turned_off_and_on() {
        let (_dir, conn) = fixture();
        assert!(!general_patch(&conn, &patch(r#"{"useScenes":false}"#)).unwrap().use_scenes);
        assert!(!general_patch(&conn, &patch(r#"{"notes":"x"}"#)).unwrap().use_scenes);
        assert!(general_patch(&conn, &patch(r#"{"useScenes":true}"#)).unwrap().use_scenes);
    }

    #[test]
    fn patch_persists_across_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let (conn, _) = open_project(&path).unwrap();
        general_patch(&conn, &patch(r#"{"notes":"北方潮汐","backupEnabled":true,"backupIntervalMinutes":60}"#)).unwrap();
        drop(conn);
        let (reopened, _) = open_project(&path).unwrap();
        let general = general_read(&reopened).unwrap();
        assert_eq!(general.notes, "北方潮汐");
        assert!(general.backup_enabled);
        assert_eq!(general.backup_interval_minutes, 60);
    }

    #[test]
    fn patch_keeps_fields_it_does_not_name_and_trims_values() {
        let (_dir, conn) = fixture();
        general_patch(&conn, &patch(r#"{"notes":"舊備註"}"#)).unwrap();
        let general = general_patch(&conn, &patch(r#"{"name":"  新名稱  ","backupEnabled":null}"#)).unwrap();
        assert_eq!(general.name, "新名稱");
        assert_eq!(general.notes, "舊備註");
    }

    #[test]
    fn name_is_required_and_nothing_is_written_when_it_is_blank() {
        let (_dir, conn) = fixture();
        general_patch(&conn, &patch(r#"{"notes":"keep"}"#)).unwrap();
        let err = general_patch(&conn, &patch(r#"{"name":"   ","notes":"changed"}"#)).unwrap_err();
        assert!(err.to_string().contains("name"));
        let general = general_read(&conn).unwrap();
        assert_eq!(general.name, "灰港之夜");
        assert_eq!(general.notes, "keep");
    }

    #[test]
    fn name_accepts_the_limit_and_refuses_one_more() {
        let (_dir, conn) = fixture();
        let at_limit = "字".repeat(MAX_NAME);
        assert!(general_patch(&conn, &patch(&format!(r#"{{"name":"{at_limit}"}}"#))).is_ok());
        let over = "字".repeat(MAX_NAME + 1);
        assert!(general_patch(&conn, &patch(&format!(r#"{{"name":"{over}"}}"#))).is_err());
    }

    #[test]
    fn notes_accept_the_limit_and_refuse_one_more() {
        let (_dir, conn) = fixture();
        let at_limit = "字".repeat(MAX_NOTES);
        assert!(general_patch(&conn, &patch(&format!(r#"{{"notes":"{at_limit}"}}"#))).is_ok());
        let over = "字".repeat(MAX_NOTES + 1);
        assert!(general_patch(&conn, &patch(&format!(r#"{{"notes":"{over}"}}"#))).is_err());
    }

    #[test]
    fn interval_accepts_only_the_four_choices() {
        let (_dir, conn) = fixture();
        for minutes in INTERVALS {
            assert!(general_patch(&conn, &patch(&format!(r#"{{"backupIntervalMinutes":{minutes}}}"#))).is_ok());
        }
        for minutes in [0, 10, 45, 120] {
            assert!(general_patch(&conn, &patch(&format!(r#"{{"backupIntervalMinutes":{minutes}}}"#))).is_err());
        }
    }

    #[test]
    fn a_refused_patch_leaves_every_stored_value_as_it_was() {
        let (_dir, conn) = fixture();
        general_patch(&conn, &patch(r#"{"notes":"before","backupIntervalMinutes":15}"#)).unwrap();
        assert!(general_patch(&conn, &patch(r#"{"notes":"after","backupIntervalMinutes":45}"#)).is_err());
        let general = general_read(&conn).unwrap();
        assert_eq!(general.notes, "before");
        assert_eq!(general.backup_interval_minutes, 15);
    }

    #[test]
    fn unknown_patch_fields_are_rejected_by_the_parser() {
        assert!(serde_json::from_str::<ProjectGeneralPatch>(r#"{"location":"x"}"#).is_err());
    }

    #[test]
    fn fields_live_under_their_own_keys_and_leave_meta_alone() {
        let (_dir, conn) = fixture();
        let id = meta_get(&conn, "id").unwrap();
        general_patch(&conn, &patch(r#"{"notes":"n","backupEnabled":true}"#)).unwrap();
        assert_eq!(meta_get(&conn, "general.notes").unwrap().as_deref(), Some("n"));
        assert_eq!(meta_get(&conn, "general.backup_enabled").unwrap().as_deref(), Some("true"));
        assert_eq!(meta_get(&conn, "meta.title").unwrap(), None);
        assert_eq!(meta_get(&conn, "id").unwrap(), id);
    }

    #[test]
    fn a_corrupt_stored_interval_is_an_error() {
        let (_dir, conn) = fixture();
        meta_set(&conn, BACKUP_INTERVAL_KEY, "soon").unwrap();
        assert!(general_read(&conn).is_err());
    }
}
