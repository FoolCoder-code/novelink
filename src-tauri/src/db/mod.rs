//! SQLite storage: one file per project and one per group.
#![allow(dead_code, unused_imports)]

mod ids;
mod open;
mod schema;

pub use ids::new_id;
pub use open::{
    DbError, GroupStatus, Kind, Result, create_group, create_project, meta_get, meta_set,
    open_group, open_project,
};
pub use schema::migrate;
