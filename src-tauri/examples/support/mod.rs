//! What the test data builders share. Everything goes through the app's own db layer.

use std::collections::HashMap;
use std::error::Error;
use std::fs;
use std::path::Path;

use rusqlite::{Connection, params};
use serde_json::json;

use crate::db::manuscript::MentionInput;
use crate::db::types::{list_slots, list_types};
use crate::db::{create_project, meta_get, open_group, open_project};

pub type Res<T> = Result<T, Box<dyn Error>>;

pub fn path_str(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

pub fn fast(conn: &Connection) {
    let _ = conn.execute_batch("PRAGMA synchronous=OFF;");
}

pub fn finish(conn: &Connection) {
    let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
}

pub fn type_id(conn: &Connection, name: &str) -> Res<String> {
    list_types(conn)?.into_iter().find(|t| t.name == name).map(|t| t.id).ok_or_else(|| format!("missing type {name}").into())
}

pub fn slot_id(conn: &Connection, type_id: &str, name: &str) -> Res<String> {
    list_slots(conn, type_id)?.into_iter().find(|s| s.name == name).map(|s| s.id).ok_or_else(|| format!("missing slot {name}").into())
}

/// Each CJK character and each Latin or digit run counts as one word, like the editor.
pub fn count_words(text: &str) -> i64 {
    let cjk = |c: char| matches!(c as u32, 0x3040..=0x30ff | 0x3400..=0x4dbf | 0x4e00..=0x9fff | 0xf900..=0xfaff | 0xac00..=0xd7af);
    let mut words = 0;
    let mut in_run = false;
    for c in text.chars() {
        if cjk(c) {
            words += 1;
            in_run = false;
        } else if c.is_ascii_alphanumeric() {
            if !in_run {
                words += 1;
            }
            in_run = true;
        } else if matches!(c, '\'' | '’' | '-') && in_run {
            // joins the run
        } else {
            in_run = false;
        }
    }
    words
}

pub enum P<'a> {
    T(&'a str),
    /// A mention of an entry: the token in the stored text plus a mention row.
    M(&'a str),
    /// Stored text as is, with no mention row. For broken or malformed tokens.
    Raw(String),
}

pub struct Scene {
    pub body: String,
    pub words: i64,
    pub all: i64,
    pub mentions: Vec<MentionInput>,
}

pub fn compose(parts: &[P], names: &HashMap<String, String>) -> Scene {
    let mut stored = String::new();
    let mut visible = String::new();
    let mut offset = 0i64;
    let mut mentions = Vec::new();
    for part in parts {
        match part {
            P::T(t) => {
                stored.push_str(t);
                visible.push_str(t);
                offset += t.chars().count() as i64;
            }
            P::Raw(t) => {
                stored.push_str(t);
                offset += t.chars().count() as i64;
            }
            P::M(id) => {
                let token = format!("\u{E000}e:{id}\u{E001}");
                mentions.push(MentionInput { entry_id: id.to_string(), alias_id: None, position: offset });
                offset += token.chars().count() as i64;
                stored.push_str(&token);
                visible.push_str(names.get(*id).map(String::as_str).unwrap_or(""));
            }
        }
    }
    Scene {
        body: json!({ "v": 1, "text": stored }).to_string(),
        words: count_words(&visible),
        all: visible.chars().filter(|c| !c.is_whitespace()).count() as i64,
        mentions,
    }
}

/// A project folder. `group` is the group's id and file; `member` registers it in the group's member list.
pub fn new_project(dir: &Path, name: &str, group: Option<(&str, &Path)>, member: bool) -> Res<Connection> {
    fs::create_dir_all(dir.join("assets"))?;
    let file = dir.join("novelink.db");
    let group_path = group.map(|(_, p)| path_str(p));
    drop(create_project(&file, name, group.map(|(id, _)| id).zip(group_path.as_deref()))?);
    let (conn, _) = open_project(&file)?;
    fast(&conn);
    if let (true, Some((_, gfile))) = (member, group) {
        let pid = meta_get(&conn, "id")?.ok_or("project has no id")?;
        open_group(gfile)?.execute("INSERT INTO members (project_id, path) VALUES (?1, ?2)", params![pid, path_str(dir)])?;
    }
    Ok(conn)
}
