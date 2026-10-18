//! Lanes as a project sees them: its own lanes, then the group's, which are read-only here.

use rusqlite::Connection;

use super::effective_entries::group_available;
use super::events::{self, Lane, LaneOrigin};
use super::open::Result;

const GROUP_LANES: &str = "SELECT id, name, sort FROM grp.lanes ORDER BY sort, id";

pub fn list_effective_lanes(conn: &Connection) -> Result<Vec<Lane>> {
    let mut lanes = events::list_lanes(conn)?;
    if group_available(conn)? {
        let group = conn
            .prepare(GROUP_LANES)?
            .query_map([], |r| {
                Ok(Lane {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    sort: r.get(2)?,
                    origin: LaneOrigin::Group,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        lanes.extend(group);
    }
    Ok(lanes)
}
