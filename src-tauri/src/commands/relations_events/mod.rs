//! Relation, alias, timeline event, lane and inheritance commands. Logic lives in the `*_impl` functions.

mod aliases;
mod events;
mod inherit;
mod lanes;
mod relations;
#[cfg(test)]
mod test_support;

pub use aliases::*;
pub use events::*;
pub use inherit::*;
pub use lanes::*;
pub use relations::*;

use crate::db::GroupStatus;
use crate::session::Session;

/// True when the window's project reads through its attached group.
fn reads_group(s: &Session) -> bool {
    matches!(
        s,
        Session::Project {
            group_status: GroupStatus::Attached,
            ..
        }
    )
}
