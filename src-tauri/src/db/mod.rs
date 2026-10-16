//! SQLite storage: one file per project and one per group.
#![allow(dead_code, unused_imports)]

mod effective_entries;
mod effective_events;
mod effective_types;
mod entries;
mod events;
mod ids;
mod manuscript;
mod open;
mod relations;
mod schema;
mod types;

pub use ids::{new_id, now_ms};
pub use open::{
    DbError, GroupStatus, Kind, Result, create_group, create_project, meta_get, meta_set,
    open_group, open_project,
};
pub use schema::migrate;
pub use types::{EntryType, Slot, SlotKind, list_types, seed_builtin_types};
