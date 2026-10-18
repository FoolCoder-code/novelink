//! Book metadata for exports such as EPUB. Stored as `meta.*` rows in the project file, beside its identity keys.
//! Only a project has it. Empty fields read as empty strings and an empty list.

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use super::open::{DbError, Result, meta_get, meta_set};
use super::tx::begin_write;

const MAX_TEXT: usize = 200;
const MAX_SUBJECTS: usize = 50;
const MAX_SUBJECT: usize = 60;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectMeta {
    pub title: String,
    pub author: String,
    pub language: String,
    pub publisher: String,
    pub series: String,
    pub identifier: String,
    pub rights: String,
    pub subjects: Vec<String>,
}

/// Each field is optional. A missing or null field keeps its stored value.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectMetaPatch {
    pub title: Option<String>,
    pub author: Option<String>,
    pub language: Option<String>,
    pub publisher: Option<String>,
    pub series: Option<String>,
    pub identifier: Option<String>,
    pub rights: Option<String>,
    pub subjects: Option<Vec<String>>,
}

fn invalid(what: &str, reason: impl std::fmt::Display) -> DbError {
    DbError::Invalid(format!("project meta {what}: {reason}"))
}

fn key(name: &str) -> String {
    format!("meta.{name}")
}

/// Reads every field. Absent keys read as empty. A subjects value that does not parse is an error.
pub fn meta_read(conn: &Connection) -> Result<ProjectMeta> {
    let text = |name: &str| -> Result<String> {
        Ok(meta_get(conn, &key(name))?.unwrap_or_default())
    };
    let subjects = match meta_get(conn, &key("subjects"))? {
        None => Vec::new(),
        Some(json) => serde_json::from_str(&json).map_err(|e| invalid("subjects", e))?,
    };
    Ok(ProjectMeta {
        title: text("title")?,
        author: text("author")?,
        language: text("language")?,
        publisher: text("publisher")?,
        series: text("series")?,
        identifier: text("identifier")?,
        rights: text("rights")?,
        subjects,
    })
}

/// Overlays the named fields on the stored metadata, checks the result, and writes every key in one transaction.
/// Nothing is written when a check fails. Returns the metadata after the write.
pub fn meta_patch(conn: &Connection, patch: &ProjectMetaPatch) -> Result<ProjectMeta> {
    let tx = begin_write(conn)?;
    let mut meta = meta_read(&tx)?;
    apply(&mut meta, patch);
    meta.check()?;
    write_all(&tx, &meta)?;
    tx.commit()?;
    Ok(meta)
}

fn apply(meta: &mut ProjectMeta, patch: &ProjectMetaPatch) {
    let fields = [
        (&mut meta.title, &patch.title),
        (&mut meta.author, &patch.author),
        (&mut meta.language, &patch.language),
        (&mut meta.publisher, &patch.publisher),
        (&mut meta.series, &patch.series),
        (&mut meta.identifier, &patch.identifier),
        (&mut meta.rights, &patch.rights),
    ];
    for (current, next) in fields {
        if let Some(value) = next {
            *current = value.trim().to_string();
        }
    }
    if let Some(subjects) = &patch.subjects {
        meta.subjects = subjects.iter().map(|s| s.trim().to_string()).collect();
    }
}

impl ProjectMeta {
    fn check(&self) -> Result<()> {
        let texts = [
            ("title", &self.title),
            ("author", &self.author),
            ("publisher", &self.publisher),
            ("series", &self.series),
            ("identifier", &self.identifier),
            ("rights", &self.rights),
        ];
        for (name, value) in texts {
            if value.chars().count() > MAX_TEXT {
                return Err(invalid(name, format!("longer than {MAX_TEXT} characters")));
            }
        }
        if !self.language.is_empty() && !valid_language(&self.language) {
            return Err(invalid("language", "not a language code such as zh-Hant or en"));
        }
        if self.subjects.len() > MAX_SUBJECTS {
            return Err(invalid("subjects", format!("more than {MAX_SUBJECTS} items")));
        }
        for subject in &self.subjects {
            let length = subject.chars().count();
            if length == 0 || length > MAX_SUBJECT {
                return Err(invalid("subjects", format!("each subject needs 1 to {MAX_SUBJECT} characters")));
            }
        }
        Ok(())
    }
}

/// A simple BCP 47 shape: a 2-3 letter primary subtag, then 1-8 character alphanumeric subtags.
fn valid_language(code: &str) -> bool {
    let mut parts = code.split('-');
    let primary = parts
        .next()
        .is_some_and(|p| (2..=3).contains(&p.len()) && p.chars().all(|c| c.is_ascii_alphabetic()));
    primary
        && parts.all(|p| (1..=8).contains(&p.len()) && p.chars().all(|c| c.is_ascii_alphanumeric()))
}

fn write_all(conn: &Connection, meta: &ProjectMeta) -> Result<()> {
    let fields = [
        ("title", &meta.title),
        ("author", &meta.author),
        ("language", &meta.language),
        ("publisher", &meta.publisher),
        ("series", &meta.series),
        ("identifier", &meta.identifier),
        ("rights", &meta.rights),
    ];
    for (name, value) in fields {
        meta_set(conn, &key(name), value)?;
    }
    let subjects = serde_json::to_string(&meta.subjects).map_err(|e| invalid("subjects", e))?;
    meta_set(conn, &key("subjects"), &subjects)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{create_project, open_project};

    fn fixture() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        (dir, conn)
    }

    fn patch(json: &str) -> ProjectMetaPatch {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn fresh_project_reads_empty_metadata() {
        let (_dir, conn) = fixture();
        assert_eq!(meta_read(&conn).unwrap(), ProjectMeta::default());
    }

    #[test]
    fn patch_persists_across_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let (conn, _) = open_project(&path).unwrap();
        meta_patch(&conn, &patch(r#"{"title":"灰港之夜","subjects":["奇幻","港口"]}"#)).unwrap();
        drop(conn);
        let (reopened, _) = open_project(&path).unwrap();
        let meta = meta_read(&reopened).unwrap();
        assert_eq!(meta.title, "灰港之夜");
        assert_eq!(meta.subjects, vec!["奇幻", "港口"]);
    }

    #[test]
    fn patch_keeps_fields_it_does_not_name_and_trims_values() {
        let (_dir, conn) = fixture();
        meta_patch(&conn, &patch(r#"{"author":"Pac","rights":"© 2026"}"#)).unwrap();
        let meta = meta_patch(&conn, &patch(r#"{"title":"  灰港  ","subjects":null}"#)).unwrap();
        assert_eq!(meta.title, "灰港");
        assert_eq!(meta.author, "Pac");
        assert_eq!(meta.rights, "© 2026");
    }

    #[test]
    fn unknown_patch_fields_are_rejected_by_the_parser() {
        assert!(serde_json::from_str::<ProjectMetaPatch>(r#"{"nope":"x"}"#).is_err());
    }

    #[test]
    fn overlong_text_is_rejected_and_nothing_is_written() {
        let (_dir, conn) = fixture();
        meta_patch(&conn, &patch(r#"{"author":"Pac"}"#)).unwrap();
        let long = "字".repeat(MAX_TEXT + 1);
        let err = meta_patch(&conn, &patch(&format!(r#"{{"title":"ok","series":"{long}"}}"#))).unwrap_err();
        assert!(err.to_string().contains("series"));
        let meta = meta_read(&conn).unwrap();
        assert_eq!(meta.title, "");
        assert_eq!(meta.author, "Pac");
    }

    #[test]
    fn text_at_the_limit_is_accepted() {
        let (_dir, conn) = fixture();
        let at_limit = "字".repeat(MAX_TEXT);
        assert!(meta_patch(&conn, &patch(&format!(r#"{{"title":"{at_limit}"}}"#))).is_ok());
    }

    #[test]
    fn language_accepts_common_codes_and_rejects_malformed_ones() {
        let (_dir, conn) = fixture();
        for code in ["zh-Hant", "zh-Hans", "en", "ja", "ko", "en-GB", ""] {
            meta_patch(&conn, &patch(&format!(r#"{{"language":"{code}"}}"#))).unwrap();
        }
        for code in ["e", "english!", "zh-", "-en", "en--GB", "toolongprimary"] {
            assert!(
                meta_patch(&conn, &patch(&format!(r#"{{"language":"{code}"}}"#))).is_err(),
                "{code} should be refused"
            );
        }
    }

    #[test]
    fn subjects_check_count_and_item_length() {
        let (_dir, conn) = fixture();
        let full: Vec<String> = (0..MAX_SUBJECTS).map(|i| format!("s{i}")).collect();
        let ok = serde_json::json!({ "subjects": full });
        assert!(meta_patch(&conn, &serde_json::from_value(ok).unwrap()).is_ok());

        let too_many: Vec<String> = (0..=MAX_SUBJECTS).map(|i| format!("s{i}")).collect();
        let many = serde_json::json!({ "subjects": too_many });
        assert!(meta_patch(&conn, &serde_json::from_value(many).unwrap()).is_err());

        let long = serde_json::json!({ "subjects": ["字".repeat(MAX_SUBJECT + 1)] });
        assert!(meta_patch(&conn, &serde_json::from_value(long).unwrap()).is_err());

        let blank = serde_json::json!({ "subjects": ["   "] });
        assert!(meta_patch(&conn, &serde_json::from_value(blank).unwrap()).is_err());
    }

    #[test]
    fn fields_live_under_meta_keys_and_leave_identity_alone() {
        let (_dir, conn) = fixture();
        let id = meta_get(&conn, "id").unwrap();
        let name = meta_get(&conn, "name").unwrap();
        meta_patch(&conn, &patch(r#"{"title":"書","identifier":"urn:x"}"#)).unwrap();
        assert_eq!(meta_get(&conn, "meta.title").unwrap().as_deref(), Some("書"));
        assert_eq!(meta_get(&conn, "meta.identifier").unwrap().as_deref(), Some("urn:x"));
        assert_eq!(meta_get(&conn, "id").unwrap(), id);
        assert_eq!(meta_get(&conn, "name").unwrap(), name);
        assert_eq!(meta_get(&conn, "kind").unwrap().as_deref(), Some("project"));
    }

    #[test]
    fn a_corrupt_stored_subjects_value_is_an_error() {
        let (_dir, conn) = fixture();
        meta_set(&conn, "meta.subjects", "not json").unwrap();
        assert!(meta_read(&conn).is_err());
    }
}
