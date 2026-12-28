//! Leaves the group: the group's data that the project sees becomes the project's own, with the
//! project's overrides folded in and every id kept, then the group link is cleared. One write
//! transaction on the project file; the group file is attached read-only and never written.

use rusqlite::Connection;

use super::open::{DbError, Result};

pub fn leave_group(_conn: &Connection) -> Result<()> {
    Err(DbError::Invalid("not built".into()))
}

#[cfg(test)]
mod tests;
