//! Registry commands for `app.db`, project and group folders, settings and folder scans. Logic lives in the `*_impl` functions.

mod check;
mod groups;
mod projects;
mod scan;
mod settings;
#[cfg(test)]
mod test_support;
mod walk;

pub use check::*;
pub use groups::*;
pub use projects::*;
pub use scan::*;
pub use settings::*;
