//! Test fixtures for the relation, alias, event and lane command tests.

use crate::db::entries::create_entry;
use crate::db::list_types;
use crate::session::Sessions;

pub(super) fn path_str(p: &std::path::Path) -> String {
    p.to_str().unwrap().to_string()
}

pub(super) fn new_entry(sessions: &Sessions, label: &str, name: &str) -> String {
    sessions
        .with(label, |s| {
            let type_id = list_types(s.conn())?[0].id.clone();
            Ok(create_entry(s.conn(), &type_id, Some(name))?.id)
        })
        .unwrap()
}
