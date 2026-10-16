//! Write transactions. `BEGIN IMMEDIATE` takes the write lock up front.
//! A deferred transaction that reads then writes can fail with `SQLITE_BUSY_SNAPSHOT` in WAL.

use rusqlite::{Connection, Transaction, TransactionBehavior};

pub fn begin_write(conn: &Connection) -> rusqlite::Result<Transaction<'_>> {
    Transaction::new_unchecked(conn, TransactionBehavior::Immediate)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::create_entry;
    use crate::db::{create_group, open_group};

    fn count(conn: &Connection) -> i64 {
        conn.query_row("SELECT count(*) FROM entries", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn write_succeeds_while_another_connection_holds_a_read_snapshot() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        drop(create_group(&path, "G").unwrap());
        let reader = open_group(&path).unwrap();
        let writer = open_group(&path).unwrap();
        let snapshot = reader.unchecked_transaction().unwrap();
        assert_eq!(count(&snapshot), 0);
        create_entry(&writer, "t1", Some("Ann")).unwrap();
        assert_eq!(count(&snapshot), 0);
        snapshot.commit().unwrap();
        assert_eq!(count(&reader), 1);
    }
}
