//! Entry type, slot, entry and alias commands. Logic lives in the `*_impl` functions.

mod entries;
mod types;
#[cfg(test)]
mod test_support;

pub use entries::*;
pub use types::*;

use crate::db::effective_entries::GROUP_ONLY;
use crate::ipc_error::IpcError;

fn invalid(message: &str) -> IpcError {
    IpcError {
        code: "invalid".into(),
        message: message.into(),
    }
}

const PROJECT_SLOTS_ONLY: &str = "project slots can only be changed from a project";
const NAME_OVERRIDE_PROJECT_ONLY: &str = "name overrides are set in a project 名稱覆寫只能在專案中設定";

fn group_only() -> IpcError {
    invalid(GROUP_ONLY)
}
