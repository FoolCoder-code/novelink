//! Write transactions. `BEGIN IMMEDIATE` takes the write lock up front.
//! A deferred transaction that reads then writes can fail with `SQLITE_BUSY_SNAPSHOT` in WAL.

use rusqlite::{Connection, Transaction, TransactionBehavior};

pub fn begin_write(conn: &Connection) -> rusqlite::Result<Transaction<'_>> {
    Transaction::new_unchecked(conn, TransactionBehavior::Immediate)
}
