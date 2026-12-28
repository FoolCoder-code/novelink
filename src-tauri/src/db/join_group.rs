//! Joins a group: a project on its own becomes a member that reads the group's data. The group file is attached
//! read-only and never written; the project keeps every own entry, with its ids.

use std::path::Path;

use rusqlite::Connection;

use super::open::{DbError, Result};

pub fn join_group(_conn: &Connection, _group_file: &Path, _group_id: &str) -> Result<()> {
    Err(DbError::Invalid("not built".into()))
}

#[cfg(test)]
mod tests;
