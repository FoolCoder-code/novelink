//! SQLite storage: one file per project and one per group.
#![allow(dead_code, unused_imports)]

pub mod effective_entries;
pub mod effective_events;
pub mod event_entries;
pub mod event_links;
pub mod effective_types;
pub mod entry_move;
pub mod backup;
pub mod calendar;
pub mod date_range;
pub mod entries;
pub mod export;
pub mod event_placements;
pub mod events;
pub mod graph;
pub mod graph_settings;
pub mod group_settings;
pub mod handle;
pub mod join_group;
pub mod leave_group;
mod ids;
pub mod manuscript;
pub mod mention;
pub mod mention_ids;
pub mod mention_token;
pub mod mention_upgrade;
mod open;
pub mod orphans;
#[cfg(test)]
mod read_parity;
pub mod registry;
pub mod project_general;
pub mod project_meta;
pub mod project_slots;
pub mod relation_overlay;
pub mod relations;
pub mod save;
pub mod shared_aliases;
pub mod snapshots;
mod schema;
pub mod slot_overrides;
pub use schema::{GROUP_MIGRATIONS, PROJECT_MIGRATIONS};
pub mod summary;
mod tx;
pub mod type_health;
pub mod types;
pub mod undo;
pub(crate) mod visible;

pub use ids::{new_id, now_ms};
pub use open::{
    DbError, GroupStatus, Kind, Result, create_group, create_project, meta_get, meta_set,
    open_group, open_project,
};
pub use schema::migrate;
pub use types::{EntryType, Slot, SlotKind, list_types, seed_builtin_types};
