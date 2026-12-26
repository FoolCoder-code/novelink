//! Schema DDL and migrations. Ids are TEXT (UUIDv7).
//! No cross-file FK: columns that point into the other file have no FK.

use std::collections::HashSet;

use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};

use super::handle::{
    MAX_HANDLE_GRAPHEMES, fallback_handle, normalize_key, sanitize, unique_handle,
};
use super::open::{DbError, Kind, Result};
use super::types::{ensure_event_type_v19, upgrade_event_type};

macro_rules! common_ddl {
    () => {
        "
CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) STRICT;

CREATE TABLE entry_types (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  shape TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE slots (
  id TEXT PRIMARY KEY NOT NULL,
  type_id TEXT NOT NULL REFERENCES entry_types(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('TEXT','LONG_TEXT','NUMBER','DATE','SELECT','MULTI_SELECT','TAGS','RELATION','LIST','TABLE','IMAGE')),
  required INTEGER NOT NULL DEFAULT 0,
  show_in_list INTEGER NOT NULL DEFAULT 0,
  options_json TEXT,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX slots_type ON slots(type_id);

CREATE TABLE entries (
  id TEXT PRIMARY KEY NOT NULL,
  type_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE entry_values (
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  slot_id TEXT NOT NULL,
  value_json TEXT NOT NULL,
  PRIMARY KEY (entry_id, slot_id)
) STRICT;

CREATE TABLE entry_aliases (
  id TEXT PRIMARY KEY NOT NULL,
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX entry_aliases_entry ON entry_aliases(entry_id);
CREATE UNIQUE INDEX entry_aliases_one_primary ON entry_aliases(entry_id) WHERE is_primary = 1;

CREATE TABLE relations (
  id TEXT PRIMARY KEY NOT NULL,
  source_entry_id TEXT NOT NULL,
  target_entry_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX relations_source ON relations(source_entry_id);
CREATE INDEX relations_target ON relations(target_entry_id);

CREATE TABLE relation_aliases (
  id TEXT PRIMARY KEY NOT NULL,
  relation_id TEXT NOT NULL REFERENCES relations(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX relation_aliases_relation ON relation_aliases(relation_id);

CREATE TABLE lanes (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE events (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  lane_id TEXT,
  start_year INTEGER,
  start_month INTEGER,
  start_day INTEGER,
  start_hour INTEGER,
  end_year INTEGER,
  end_month INTEGER,
  end_day INTEGER,
  end_hour INTEGER,
  precision TEXT CHECK (precision IN ('year','month','day','hour')),
  location_entry_id TEXT,
  scene_id TEXT,
  description TEXT,
  image TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE event_participants (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL,
  PRIMARY KEY (event_id, entry_id)
) STRICT;
"
    };
}

macro_rules! project_ddl {
    () => {
        "
CREATE TABLE manuscript_nodes (
  id TEXT PRIMARY KEY NOT NULL,
  parent_id TEXT REFERENCES manuscript_nodes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('volume','chapter','scene')),
  title TEXT NOT NULL,
  body_json TEXT,
  word_count INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX manuscript_nodes_parent ON manuscript_nodes(parent_id);

CREATE TABLE mentions (
  id TEXT PRIMARY KEY NOT NULL,
  scene_id TEXT NOT NULL REFERENCES manuscript_nodes(id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL,
  alias_id TEXT,
  position INTEGER NOT NULL
) STRICT;
CREATE INDEX mentions_scene ON mentions(scene_id);
CREATE INDEX mentions_entry ON mentions(entry_id);

CREATE TABLE entry_value_overrides (
  group_entry_id TEXT NOT NULL,
  slot_id TEXT NOT NULL,
  value_json TEXT NOT NULL,
  PRIMARY KEY (group_entry_id, slot_id)
) STRICT;

CREATE TABLE entry_alias_additions (
  id TEXT PRIMARY KEY NOT NULL,
  group_entry_id TEXT NOT NULL,
  text TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE event_overrides (
  group_event_id TEXT NOT NULL,
  field TEXT NOT NULL,
  value_json TEXT NOT NULL,
  PRIMARY KEY (group_event_id, field)
) STRICT;
"
    };
}

macro_rules! group_ddl {
    () => {
        "
CREATE TABLE members (
  project_id TEXT PRIMARY KEY NOT NULL,
  path TEXT NOT NULL
) STRICT;
"
    };
}

macro_rules! shared_v2_ddl {
    () => {
        "
CREATE UNIQUE INDEX relations_unique_kind ON relations(source_entry_id, target_entry_id, kind);
CREATE UNIQUE INDEX relation_aliases_unique_text ON relation_aliases(relation_id, text);
CREATE UNIQUE INDEX entry_aliases_unique_text ON entry_aliases(entry_id, text);
"
    };
}

macro_rules! project_v2_ddl {
    () => {
        "
CREATE UNIQUE INDEX entry_alias_additions_unique_text ON entry_alias_additions(group_entry_id, text);
"
    };
}

/// One migration step. Each version is one step, run in one transaction.
pub enum Step {
    Sql(&'static str),
    Rust(fn(&Transaction) -> Result<()>),
}

const V3_COLUMNS: &str = "
ALTER TABLE entries ADD COLUMN handle TEXT;
ALTER TABLE entries ADD COLUMN handle_key TEXT;
ALTER TABLE entry_aliases ADD COLUMN key TEXT;
";
const V3_PROJECT_COLUMNS: &str = "ALTER TABLE entry_alias_additions ADD COLUMN key TEXT;";
const V3_INDEXES: &str = "
CREATE UNIQUE INDEX entries_handle_key ON entries(handle_key);
CREATE UNIQUE INDEX entry_aliases_key ON entry_aliases(entry_id, key) WHERE key IS NOT NULL;
";
const V3_PROJECT_INDEXES: &str = "CREATE UNIQUE INDEX entry_alias_additions_key ON entry_alias_additions(group_entry_id, key) WHERE key IS NOT NULL;";

/// Version 4: two-way relations and the side of each relation alias.
const V4: &str = "
ALTER TABLE relations ADD COLUMN bidirectional INTEGER NOT NULL DEFAULT 0 CHECK (bidirectional IN (0, 1));
ALTER TABLE relation_aliases ADD COLUMN side TEXT NOT NULL DEFAULT 'source' CHECK (side IN ('source', 'target'));
DROP INDEX relation_aliases_unique_text;
CREATE UNIQUE INDEX relation_aliases_unique_side_text ON relation_aliases(relation_id, side, text);
";

/// Version 5: the entry name column, backfilled from the primary alias, and the handle-sync flag.
const V5: &str = "
ALTER TABLE entries ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE entries ADD COLUMN handle_sync INTEGER NOT NULL DEFAULT 0 CHECK (handle_sync IN (0, 1));
UPDATE entries SET name = COALESCE(
  (SELECT a.text FROM entry_aliases a WHERE a.entry_id = entries.id AND a.is_primary = 1), ''
);
";

/// Version 3: columns, then handles for existing entries, then unique indexes. One transaction.
fn upgrade_v3(tx: &Transaction, columns: &str, indexes: &str) -> Result<()> {
    tx.execute_batch(V3_COLUMNS)?;
    tx.execute_batch(columns)?;
    backfill_handles(tx)?;
    tx.execute_batch(V3_INDEXES)?;
    tx.execute_batch(indexes)?;
    Ok(())
}

fn upgrade_v3_project(tx: &Transaction) -> Result<()> {
    upgrade_v3(tx, V3_PROJECT_COLUMNS, V3_PROJECT_INDEXES)
}

fn upgrade_v3_group(tx: &Transaction) -> Result<()> {
    upgrade_v3(tx, "", "")
}

/// Gives every entry a unique handle, in `created_at, id` order. The primary alias (or the
/// lowest-sort one) is the base. Entries of one file only; cross-file conflicts are read-time.
fn backfill_handles(tx: &Transaction) -> Result<()> {
    let ids: Vec<String> = {
        let mut stmt = tx.prepare("SELECT id FROM entries ORDER BY created_at, id")?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    let mut assigned: HashSet<String> = HashSet::new();
    for id in ids {
        let text: Option<String> = tx
            .query_row(
                "SELECT text FROM entry_aliases WHERE entry_id = ?1
                 ORDER BY is_primary DESC, sort, id LIMIT 1",
                [&id],
                |r| r.get(0),
            )
            .optional()?;
        let base = sanitize(&text.unwrap_or_default(), MAX_HANDLE_GRAPHEMES);
        let base = if base.is_empty() {
            fallback_handle(&id)
        } else {
            base
        };
        let handle = unique_handle(&|k| assigned.contains(k), &base);
        let key = normalize_key(&handle);
        tx.execute(
            "UPDATE entries SET handle = ?2, handle_key = ?3 WHERE id = ?1",
            params![id, handle, key],
        )?;
        assigned.insert(key);
    }
    Ok(())
}

/// Version 1 = shared DDL plus the project-only tables. Version 2 = unique indexes.
/// Version 3 = handles and alias keys. Version 4 = two-way relations and alias sides.
/// Version 5 = entry name and handle-sync flag.
/// Version 6: project-owned slots on group types, and their values on group entries.
/// Group slot ids are not in this file, so `group_type_id` has no FK.
const V6_PROJECT: &str = "
CREATE TABLE project_slots (
  id TEXT PRIMARY KEY NOT NULL,
  group_type_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('TEXT','LONG_TEXT','NUMBER','DATE','SELECT','MULTI_SELECT','TAGS','RELATION','LIST','TABLE','IMAGE')),
  required INTEGER NOT NULL DEFAULT 0,
  show_in_list INTEGER NOT NULL DEFAULT 0,
  options_json TEXT,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX project_slots_type ON project_slots(group_type_id);

CREATE TABLE project_slot_values (
  group_entry_id TEXT NOT NULL,
  slot_id TEXT NOT NULL REFERENCES project_slots(id) ON DELETE CASCADE,
  value_json TEXT NOT NULL,
  PRIMARY KEY (group_entry_id, slot_id)
) STRICT;
";

/// Version 7 (project only): markers for an entry move in progress, cleared when it finishes.
const V7_PROJECT: &str = "
CREATE TABLE entry_moves (
  entry_id TEXT PRIMARY KEY NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('to_group', 'to_project')),
  started_at INTEGER NOT NULL
) STRICT;
";

/// Project version 8, group version 6: calendar rulesets and their months, ordered by `ordinal`.
const CALENDAR: &str = "
CREATE TABLE calendar_rulesets (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  hours_per_day INTEGER NOT NULL CHECK (hours_per_day BETWEEN 1 AND 999),
  minutes_per_hour INTEGER NOT NULL CHECK (minutes_per_hour BETWEEN 1 AND 999),
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE calendar_months (
  ruleset_id TEXT NOT NULL REFERENCES calendar_rulesets(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  name TEXT NOT NULL,
  days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 999),
  PRIMARY KEY (ruleset_id, ordinal)
) STRICT;
";

/// Graph node positions and graph view settings. Each file keeps its own; no cross-file rows.
const GRAPH: &str = "
CREATE TABLE graph_positions (
  entry_id TEXT PRIMARY KEY NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1))
) STRICT;

CREATE TABLE graph_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
) STRICT;
";

/// Project version 10: whole-slot overrides of group slots. `group_slot_id` has no FK (group file).
/// Kind is never overridden. Name, required, show-in-list and options are the project's.
const V10_PROJECT: &str = "
CREATE TABLE project_slot_overrides (
  group_slot_id TEXT PRIMARY KEY NOT NULL,
  group_type_id TEXT NOT NULL,
  name TEXT NOT NULL,
  required INTEGER NOT NULL DEFAULT 0,
  show_in_list INTEGER NOT NULL DEFAULT 0,
  options_json TEXT
) STRICT;
";

/// Project version 11: alias additions are dropped, and so are non-primary aliases. Mentions that
/// pointed at a dropped alias lose the pointer. Group aliases are not visible here: see group v8.
const V11_PROJECT: &str = "
UPDATE mentions SET alias_id = NULL
  WHERE alias_id IN (SELECT id FROM entry_aliases WHERE is_primary = 0)
     OR alias_id IN (SELECT id FROM entry_alias_additions);
DELETE FROM entry_aliases WHERE is_primary = 0;
DROP TABLE entry_alias_additions;
";

/// Group version 8: non-primary aliases are dropped. The group has no additions table.
const V8_GROUP: &str = "DELETE FROM entry_aliases WHERE is_primary = 0;";

/// Project version 12: a count with punctuation. `word_count` stays the count without it. Old
/// scenes were counted by the old caller, so their count is copied to both columns.
const V12_PROJECT: &str = "
ALTER TABLE manuscript_nodes ADD COLUMN word_count_all INTEGER NOT NULL DEFAULT 0;
UPDATE manuscript_nodes SET word_count_all = word_count;
";

/// Project version 13: a project-side name for a group entry. The handle stays the group's.
const V13_PROJECT: &str = "
CREATE TABLE entry_name_overrides (
  group_entry_id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL
) STRICT;
";

/// Project version 14: inherited group entries and their relation overlay. Group ids have no FK.
/// A relation or alias overlay is keyed by the group's id; project-added aliases keep their own ids.
const V14_PROJECT: &str = "
CREATE TABLE inherited_entries (
  group_entry_id TEXT PRIMARY KEY NOT NULL
) STRICT;

CREATE TABLE relation_overrides (
  group_relation_id TEXT PRIMARY KEY NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  kind TEXT,
  bidirectional INTEGER CHECK (bidirectional IN (0, 1))
) STRICT;

CREATE TABLE relation_alias_overrides (
  group_alias_id TEXT PRIMARY KEY NOT NULL,
  text TEXT,
  deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1))
) STRICT;

CREATE TABLE relation_alias_additions (
  id TEXT PRIMARY KEY NOT NULL,
  group_relation_id TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('source', 'target')),
  text TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX relation_alias_additions_relation ON relation_alias_additions(group_relation_id);
CREATE UNIQUE INDEX relation_alias_additions_unique_text ON relation_alias_additions(group_relation_id, side, text);
";

/// Project version 15, group version 9: type flags and system keys, the DATE_RANGE slot kind, and
/// event placements. The slot table is rebuilt, because SQLite cannot change a CHECK constraint.
/// Nothing references `slots`, so the rebuild needs no foreign-key switch.
const V15_SHARED: &str = "
ALTER TABLE entry_types ADD COLUMN system_key TEXT;
ALTER TABLE entry_types ADD COLUMN undeletable INTEGER NOT NULL DEFAULT 0 CHECK (undeletable IN (0, 1));
CREATE UNIQUE INDEX entry_types_system_key ON entry_types(system_key) WHERE system_key IS NOT NULL;

CREATE TABLE slots_v15 (
  id TEXT PRIMARY KEY NOT NULL,
  type_id TEXT NOT NULL REFERENCES entry_types(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('TEXT','LONG_TEXT','NUMBER','DATE','SELECT','MULTI_SELECT','TAGS','RELATION','LIST','TABLE','IMAGE','DATE_RANGE')),
  required INTEGER NOT NULL DEFAULT 0,
  show_in_list INTEGER NOT NULL DEFAULT 0,
  options_json TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  system_key TEXT,
  system INTEGER NOT NULL DEFAULT 0 CHECK (system IN (0, 1))
) STRICT;
INSERT INTO slots_v15 (id, type_id, name, kind, required, show_in_list, options_json, sort)
  SELECT id, type_id, name, kind, required, show_in_list, options_json, sort FROM slots;
DROP TABLE slots;
ALTER TABLE slots_v15 RENAME TO slots;
CREATE INDEX slots_type ON slots(type_id);
CREATE UNIQUE INDEX slots_system_key ON slots(type_id, system_key) WHERE system_key IS NOT NULL;

CREATE TABLE event_placements (
  entry_id TEXT PRIMARY KEY NOT NULL,
  lane_id TEXT NOT NULL
) STRICT;
";

/// Project version 15: a project's lane for a group event, where NULL means no lane.
const V15_PROJECT: &str = "
CREATE TABLE event_placement_overrides (
  group_entry_id TEXT PRIMARY KEY NOT NULL,
  lane_id TEXT
) STRICT;
";

/// Project version 16, group version 10: timeline events are entries now. The old event tables go, with
/// their rows. Child tables are dropped first.
const V16_PROJECT: &str = "
DROP TABLE IF EXISTS event_participants;
DROP TABLE IF EXISTS event_overrides;
DROP TABLE IF EXISTS events;
";

const V10_GROUP: &str = "
DROP TABLE IF EXISTS event_participants;
DROP TABLE IF EXISTS events;
";

/// Project version 17: a relation can hide its alias values. NULL in `relation_overrides` means the
/// group's value holds.
const V17_PROJECT: &str = "
ALTER TABLE relations ADD COLUMN alias_disabled INTEGER NOT NULL DEFAULT 0 CHECK (alias_disabled IN (0, 1));
ALTER TABLE relation_overrides ADD COLUMN alias_disabled INTEGER CHECK (alias_disabled IN (0, 1));
";

/// Group version 11: a relation can hide its alias values.
const V11_GROUP: &str = "ALTER TABLE relations ADD COLUMN alias_disabled INTEGER NOT NULL DEFAULT 0 CHECK (alias_disabled IN (0, 1));";

/// Project version 18, group version 12: event links. An endpoint is (entry, side), and a link is
/// undirected, so the pair index is over the sorted endpoints.
const EVENT_LINKS: &str = "
CREATE TABLE event_links (
  id TEXT PRIMARY KEY NOT NULL,
  a_entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  a_side TEXT NOT NULL CHECK (a_side IN ('start', 'end')),
  b_entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  b_side TEXT NOT NULL CHECK (b_side IN ('start', 'end')),
  CHECK (a_entry_id <> b_entry_id)
) STRICT;
CREATE UNIQUE INDEX event_links_pair ON event_links (
  min(a_entry_id || ':' || a_side, b_entry_id || ':' || b_side),
  max(a_entry_id || ':' || a_side, b_entry_id || ':' || b_side)
);
CREATE INDEX event_links_a ON event_links (a_entry_id, a_side);
CREATE INDEX event_links_b ON event_links (b_entry_id, b_side);
";

/// An attached project has no types of its own: the group's event type is the system one.
fn upgrade_v15_project(tx: &Transaction) -> Result<()> {
    tx.execute_batch(V15_SHARED)?;
    tx.execute_batch(V15_PROJECT)?;
    let attached: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM meta WHERE key = 'group_id')",
        [],
        |r| r.get(0),
    )?;
    if !attached {
        upgrade_event_type(tx)?;
    }
    Ok(())
}

/// Project version 20, group version 13: a lane's shape, and a color where NULL is the neutral mark.
const LANE_APPEARANCE: &str = "
ALTER TABLE lanes ADD COLUMN shape TEXT NOT NULL DEFAULT 'circle';
ALTER TABLE lanes ADD COLUMN color TEXT;
";

/// Project version 22: scene snapshots, the version history of each scene's body.
const SCENE_SNAPSHOTS: &str = "
CREATE TABLE scene_snapshots (
  id TEXT PRIMARY KEY NOT NULL,
  scene_id TEXT NOT NULL REFERENCES manuscript_nodes(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  body TEXT NOT NULL,
  word_count INTEGER NOT NULL,
  word_count_all INTEGER NOT NULL,
  merged INTEGER NOT NULL DEFAULT 0 CHECK (merged IN (0, 1)),
  manual INTEGER NOT NULL DEFAULT 0 CHECK (manual IN (0, 1))
) STRICT;
CREATE INDEX scene_snapshots_scene_time ON scene_snapshots(scene_id, created_at);
";

/// Project version 23, group version 15: the one name an entry calls another by across every relation between
/// them (共同別名). No foreign keys: either entry may live in the group file. A project row wins over the group's.
const SHARED_ALIASES: &str = "
CREATE TABLE shared_aliases (
  entry_id TEXT NOT NULL,
  other_entry_id TEXT NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (entry_id, other_entry_id)
) STRICT;
";

/// Project version 21, group version 14: the calendar of each lane (old lanes read as Gregorian), and each
/// calendar's offset in hours from the Gregorian origin.
const LANE_CALENDAR: &str = "
ALTER TABLE lanes ADD COLUMN ruleset_id TEXT NOT NULL DEFAULT 'gregorian';
ALTER TABLE calendar_rulesets ADD COLUMN offset_hours INTEGER NOT NULL DEFAULT 0;
";

/// Project version 19: the project's own event type. An attached project has none otherwise, and
/// needs one while its group is unavailable. A new file has no meta id: `create_project` and
/// `seed_builtin_types` add its types.
fn upgrade_v19_project(tx: &Transaction) -> Result<()> {
    let existing: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM meta WHERE key = 'id')",
        [],
        |r| r.get(0),
    )?;
    if !existing {
        return Ok(());
    }
    ensure_event_type_v19(tx)
}

/// Project version 24, group version 16: the event type keeps only its time as a system slot. Its
/// participants, place and description become ordinary slots, with their values, which the author may
/// rename, retarget or delete like any other.
const EVENT_FIELDS_ORDINARY: &str = "
UPDATE slots SET system = 0, system_key = NULL
WHERE system_key IN ('participants', 'place', 'description')
  AND type_id IN (SELECT id FROM entry_types WHERE system_key = 'event');
";

fn upgrade_v9_group(tx: &Transaction) -> Result<()> {
    tx.execute_batch(V15_SHARED)?;
    upgrade_event_type(tx)
}

pub const PROJECT_MIGRATIONS: &[Step] = &[
    Step::Sql(concat!(common_ddl!(), project_ddl!())),
    Step::Sql(concat!(shared_v2_ddl!(), project_v2_ddl!())),
    Step::Rust(upgrade_v3_project),
    Step::Sql(V4),
    Step::Sql(V5),
    Step::Sql(V6_PROJECT),
    Step::Sql(V7_PROJECT),
    Step::Sql(CALENDAR),
    Step::Sql(GRAPH),
    Step::Sql(V10_PROJECT),
    Step::Sql(V11_PROJECT),
    Step::Sql(V12_PROJECT),
    Step::Sql(V13_PROJECT),
    Step::Sql(V14_PROJECT),
    Step::Rust(upgrade_v15_project),
    Step::Sql(V16_PROJECT),
    Step::Sql(V17_PROJECT),
    Step::Sql(EVENT_LINKS),
    Step::Rust(upgrade_v19_project),
    Step::Sql(LANE_APPEARANCE),
    Step::Sql(LANE_CALENDAR),
    Step::Sql(SCENE_SNAPSHOTS),
    Step::Sql(SHARED_ALIASES),
    Step::Sql(EVENT_FIELDS_ORDINARY),
];

/// Version 1 = shared DDL plus the group-only tables. Version 2 = unique indexes.
/// Version 3 = handles and alias keys. Version 4 = two-way relations and alias sides.
/// Version 5 = entry name and handle-sync flag. Version 6 (project only) = project slots.
/// Version 7 (project only) = entry moves. Version 6 (group) and 8 (project) = calendar rulesets.
/// Version 7 (group) and 9 (project) = graph positions and settings.
/// Version 10 (project) = slot overrides. Version 11 (project) and 8 (group) = no non-primary aliases.
/// Version 12 (project) = scene word counts with punctuation.
/// Version 13 (project) = entry name overrides of group entries.
/// Version 14 (project) = inherited group entries and their relation overlay.
/// Version 15 (project) and 9 (group) = type flags, system keys, DATE_RANGE slots, event placements.
/// Version 17 (project) and 11 (group) = relation alias switch.
/// Version 18 (project) and 12 (group) = event links.
/// Version 19 (project) = the project's own event type.
/// Version 20 (project) and 13 (group) = lane shape and color.
/// Version 21 (project) and 14 (group) = lane calendar and ruleset offset.
/// Version 22 (project) = scene snapshots.
/// Version 23 (project) and 15 (group) = shared aliases.
/// Version 24 (project) and 16 (group) = event fields other than the time become ordinary slots.
pub const GROUP_MIGRATIONS: &[Step] = &[
    Step::Sql(concat!(common_ddl!(), group_ddl!())),
    Step::Sql(shared_v2_ddl!()),
    Step::Rust(upgrade_v3_group),
    Step::Sql(V4),
    Step::Sql(V5),
    Step::Sql(CALENDAR),
    Step::Sql(GRAPH),
    Step::Sql(V8_GROUP),
    Step::Rust(upgrade_v9_group),
    Step::Sql(V10_GROUP),
    Step::Sql(V11_GROUP),
    Step::Sql(EVENT_LINKS),
    Step::Sql(LANE_APPEARANCE),
    Step::Sql(LANE_CALENDAR),
    Step::Sql(SHARED_ALIASES),
    Step::Sql(EVENT_FIELDS_ORDINARY),
];

/// The newest `user_version` this build knows for a kind of file.
pub fn supported(kind: Kind) -> i64 {
    steps_of(kind).len() as i64
}

fn steps_of(kind: Kind) -> &'static [Step] {
    match kind {
        Kind::Project => PROJECT_MIGRATIONS,
        Kind::Group => GROUP_MIGRATIONS,
    }
}

/// Applies pending steps, one transaction each, bumping `user_version`.
/// Errors with `NewerSchema` if the file is newer than this build. Never downgrades.
pub fn migrate(conn: &mut Connection, kind: Kind) -> Result<()> {
    let steps = steps_of(kind);
    let supported = steps.len() as i64;
    let current: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if current > supported {
        return Err(DbError::NewerSchema {
            found: current,
            supported,
        });
    }
    if current > 0 && current < supported {
        backup_before_upgrade(conn, current)?;
    }
    for (index, step) in steps.iter().enumerate().skip(current as usize) {
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let applied: i64 = tx.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if applied > supported {
            return Err(DbError::NewerSchema {
                found: applied,
                supported,
            });
        }
        if applied > index as i64 {
            continue;
        }
        match step {
            Step::Sql(sql) => tx.execute_batch(sql)?,
            Step::Rust(run) => run(&tx)?,
        }
        tx.execute_batch(&format!("PRAGMA user_version = {}", index + 1))?;
        tx.commit()?;
    }
    if current < supported {
        log::info!("schema migrated kind={kind:?} from={current} to={supported}");
    }
    Ok(())
}

/// Backups kept in a folder's `backups`; older ones go when a new one is made.
const BACKUPS_KEPT: usize = 5;

/// Copies the file to `backups/novelink-v<version>-<time>.db` beside it before an upgrade, since an older app cannot
/// open the upgraded file. No backup, no upgrade. In-memory files have no folder and are skipped.
fn backup_before_upgrade(conn: &Connection, version: i64) -> Result<()> {
    let Some(file) = conn.path().filter(|p| !p.is_empty()).map(std::path::Path::new) else {
        return Ok(());
    };
    let Some(folder) = file.parent() else {
        return Ok(());
    };
    let dir = folder.join("backups");
    std::fs::create_dir_all(&dir).map_err(|e| DbError::Invalid(format!("backup folder: {e}")))?;
    let target = dir.join(format!("novelink-v{version}-{}-{}.db", super::now_ms(), super::new_id()));
    conn.execute("VACUUM INTO ?1", [target.to_string_lossy()])?;
    log::info!("schema backup before upgrade: {}", target.display());
    let mut old: Vec<_> = std::fs::read_dir(&dir)
        .map_err(|e| DbError::Invalid(format!("backup folder: {e}")))?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("novelink-v") && n.ends_with(".db")))
        .collect();
    old.sort_by_key(|p| std::fs::metadata(p).and_then(|m| m.modified()).ok());
    for path in old.iter().take(old.len().saturating_sub(BACKUPS_KEPT)) {
        let _ = std::fs::remove_file(path);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::handle::{normalize_key, validate_handle};
    use crate::db::open::{create_group, create_project, meta_set, open_group, open_project};
    use rusqlite::params;
    use std::collections::{BTreeSet, HashSet};
    use std::path::Path;
    use std::sync::Barrier;
    use std::thread;

    fn table_names(conn: &Connection) -> BTreeSet<String> {
        let mut stmt = conn
            .prepare(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
            )
            .unwrap();
        stmt.query_map([], |r| r.get::<_, String>(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    fn set(names: &[&str]) -> BTreeSet<String> {
        names.iter().map(|s| s.to_string()).collect()
    }

    const SHARED: &[&str] = &[
        "meta",
        "entry_types",
        "slots",
        "entries",
        "event_links",
        "entry_values",
        "entry_aliases",
        "relations",
        "relation_aliases",
        "lanes",
        "event_placements",
        "calendar_rulesets",
        "calendar_months",
        "graph_positions",
        "graph_settings",
        "shared_aliases",
    ];
    const PROJECT_ONLY: &[&str] = &[
        "manuscript_nodes",
        "mentions",
        "entry_value_overrides",
        "project_slots",
        "project_slot_values",
        "entry_moves",
        "project_slot_overrides",
        "entry_name_overrides",
        "inherited_entries",
        "relation_overrides",
        "relation_alias_overrides",
        "relation_alias_additions",
        "event_placement_overrides",
        "scene_snapshots",
    ];
    const GROUP_ONLY: &[&str] = &["members"];

    /// The version a fresh file of `kind` reaches.
    fn current(kind: Kind) -> i64 {
        match kind {
            Kind::Project => PROJECT_MIGRATIONS.len() as i64,
            Kind::Group => GROUP_MIGRATIONS.len() as i64,
        }
    }

    fn version(conn: &Connection) -> i64 {
        conn.query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap()
    }

    #[test]
    fn project_tables_are_exact() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let mut expected = set(SHARED);
        expected.extend(set(PROJECT_ONLY));
        assert_eq!(table_names(&conn), expected);
    }

    #[test]
    fn group_tables_are_exact() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_group(&dir.path().join("g.db"), "G").unwrap();
        let mut expected = set(SHARED);
        expected.extend(set(GROUP_ONLY));
        assert_eq!(table_names(&conn), expected);
    }

    fn run_sql(conn: &Connection, step: &Step) {
        match step {
            Step::Sql(sql) => conn.execute_batch(sql).unwrap(),
            Step::Rust(_) => panic!("expected a SQL step"),
        }
    }

    #[test]
    fn fresh_files_reach_current_version_and_migrate_is_noop() {
        let dir = tempfile::tempdir().unwrap();
        let mut g = create_group(&dir.path().join("g.db"), "G").unwrap();
        assert_eq!(version(&g), 16);
        migrate(&mut g, Kind::Group).unwrap();
        assert_eq!(version(&g), 16);
        let mut p = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        assert_eq!(version(&p), 24);
        migrate(&mut p, Kind::Project).unwrap();
        assert_eq!(version(&p), 24);
    }

    #[test]
    fn version_one_file_upgrades_and_keeps_data() {
        let cases = [
            (Kind::Project, PROJECT_MIGRATIONS),
            (Kind::Group, GROUP_MIGRATIONS),
        ];
        for (kind, steps) in cases {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("v1.db");
            let mut conn = Connection::open(&path).unwrap();
            run_sql(&conn, &steps[0]);
            conn.execute_batch("PRAGMA user_version = 1").unwrap();
            insert_entry(&conn, "e1");
            conn.execute(
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('a1', 'e1', 'Name', 1, 0)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('a0', 'e1', 'Old', 0, 1)",
                [],
            )
            .unwrap();

            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), steps.len() as i64);
            let kept: Vec<String> = conn
                .prepare("SELECT text FROM entry_aliases")
                .unwrap()
                .query_map([], |r| r.get(0))
                .unwrap()
                .map(|r| r.unwrap())
                .collect();
            assert_eq!(kept, vec!["Name".to_string()]);
            let dup = conn.execute(
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('a2', 'e1', 'Name', 0, 1)",
                [],
            );
            assert!(dup.is_err());
        }
    }

    const FAMILY: &str = "\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}";
    type Aliases = Vec<(String, bool, i64)>;

    /// Entries (id, aliases as (text, is_primary, sort)) in `created_at` order. Ids share a prefix,
    /// so fallback handles collide.
    fn fixture() -> Vec<(String, Aliases)> {
        let primary = |t: &str| vec![(t.to_string(), true, 0)];
        let id = |n: usize| format!("0190f3a2-{n:04}");
        vec![
            (id(1), primary("Test")),
            (id(2), primary("Test")),
            (id(3), primary("Test")),
            (id(4), primary("新條目")),
            (id(5), primary("😀")),
            (id(6), primary(FAMILY)),
            (id(7), primary("e\u{301}")),
            (id(8), primary("\u{e9}")),
            (id(9), primary("test")),
            (id(10), vec![]),
            (id(11), primary("林 默 @x")),
            (id(12), primary(&"a".repeat(60))),
            (id(13), primary("@@@")),
            (id(14), vec![]),
            (
                id(15),
                vec![("Second".into(), false, 1), ("First".into(), false, 0)],
            ),
        ]
    }

    /// A version-2 file: the first two steps run by hand, `rows` inserted, `user_version` = 2.
    fn v2_file(path: &Path, kind: Kind, rows: &[(String, Aliases)]) -> Connection {
        let (steps, name) = match kind {
            Kind::Project => (PROJECT_MIGRATIONS, "project"),
            Kind::Group => (GROUP_MIGRATIONS, "group"),
        };
        let conn = Connection::open(path).unwrap();
        run_sql(&conn, &steps[0]);
        run_sql(&conn, &steps[1]);
        conn.execute_batch("PRAGMA user_version = 2; PRAGMA journal_mode = WAL")
            .unwrap();
        meta_set(&conn, "id", "v2").unwrap();
        meta_set(&conn, "kind", name).unwrap();
        for (n, (id, aliases)) in rows.iter().enumerate() {
            conn.execute(
                "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES (?1, 't', ?2, 0)",
                params![id, n as i64],
            )
            .unwrap();
            for (text, primary, sort) in aliases {
                conn.execute(
                    "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![format!("{id}/{sort}"), id, text, primary, sort],
                )
                .unwrap();
            }
        }
        conn
    }

    /// `(id, handle, handle_key)` of every entry, ordered by id.
    fn handles(conn: &Connection) -> Vec<(String, String, String)> {
        let mut stmt = conn
            .prepare("SELECT id, handle, handle_key FROM entries ORDER BY id")
            .unwrap();
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    #[test]
    fn version_two_backfill_gives_valid_unique_handles() {
        for kind in [Kind::Project, Kind::Group] {
            let dir = tempfile::tempdir().unwrap();
            let mut conn = v2_file(&dir.path().join("v2.db"), kind, &fixture());
            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), current(kind));

            let rows = handles(&conn);
            assert_eq!(rows.len(), fixture().len());
            let mut keys = HashSet::new();
            for (_, handle, key) in &rows {
                validate_handle(handle).unwrap();
                assert_eq!(key, &normalize_key(handle));
                assert!(keys.insert(key.clone()), "duplicate key {key}");
            }
            let names: Vec<&str> = rows.iter().map(|r| r.1.as_str()).collect();
            assert_eq!(
                names,
                vec![
                    "Test",
                    "Test-2",
                    "Test-3",
                    "新條目",
                    "😀",
                    FAMILY,
                    "\u{e9}",
                    "\u{e9}-2",
                    "test-4",
                    "entry-0190f3a2",
                    "林-默-x",
                    &"a".repeat(40),
                    "entry-0190f3a2-2",
                    "entry-0190f3a2-3",
                    "First",
                ]
            );
            let aliased: i64 = conn
                .query_row(
                    "SELECT count(*) FROM entry_aliases WHERE key IS NOT NULL",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(aliased, 0);
        }
    }

    #[test]
    fn invisible_characters_in_names_do_not_make_twin_handles() {
        let dir = tempfile::tempdir().unwrap();
        let rows = vec![
            (
                "0190f3a2-0001".to_string(),
                vec![("Test".to_string(), true, 0)],
            ),
            (
                "0190f3a2-0002".to_string(),
                vec![("Te\u{200B}st".to_string(), true, 0)],
            ),
        ];
        let mut conn = v2_file(&dir.path().join("inv.db"), Kind::Project, &rows);
        migrate(&mut conn, Kind::Project).unwrap();
        let names: Vec<String> = handles(&conn).into_iter().map(|r| r.1).collect();
        assert_eq!(names, vec!["Test".to_string(), "Test-2".to_string()]);
        for name in &names {
            validate_handle(name).unwrap();
        }
    }

    #[test]
    fn backfill_is_deterministic() {
        let dir = tempfile::tempdir().unwrap();
        let mut a = v2_file(&dir.path().join("a.db"), Kind::Project, &fixture());
        let mut b = v2_file(&dir.path().join("b.db"), Kind::Project, &fixture());
        migrate(&mut a, Kind::Project).unwrap();
        migrate(&mut b, Kind::Project).unwrap();
        assert_eq!(handles(&a), handles(&b));
    }

    #[test]
    fn version_three_adds_the_key_column_and_indexes() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = v2_file(&dir.path().join("p.db"), Kind::Project, &[]);
        migrate(&mut conn, Kind::Project).unwrap();
        let index_exists = |name: &str| -> i64 {
            conn.query_row(
                "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = ?1",
                [name],
                |r| r.get(0),
            )
            .unwrap()
        };
        for name in ["entries_handle_key", "entry_aliases_key"] {
            assert_eq!(index_exists(name), 1, "{name}");
        }
    }

    #[test]
    fn concurrent_opens_of_version_two_file_both_succeed() {
        for round in 0..10 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("race{round}.db"));
            drop(v2_file(&path, Kind::Project, &fixture()));

            let barrier = Barrier::new(2);
            let (a, b) = thread::scope(|s| {
                let a = s.spawn(|| {
                    barrier.wait();
                    open_project(&path).map(|(c, _)| c)
                });
                let b = s.spawn(|| {
                    barrier.wait();
                    open_project(&path).map(|(c, _)| c)
                });
                (a.join().unwrap(), b.join().unwrap())
            });
            let (a, b) = (a.unwrap(), b.unwrap());
            assert_eq!(version(&a), 24);
            assert_eq!(version(&b), 24);
            assert_eq!(handles(&a), handles(&b));
        }
    }

    /// A version-3 file: steps 1-3 run by hand, `user_version` = 3.
    fn v3_file(path: &Path, kind: Kind) -> Connection {
        let steps = match kind {
            Kind::Project => PROJECT_MIGRATIONS,
            Kind::Group => GROUP_MIGRATIONS,
        };
        let mut conn = v2_file(path, kind, &[]);
        let Step::Rust(run) = &steps[2] else {
            panic!("expected the v3 Rust step");
        };
        let tx = conn.transaction().unwrap();
        run(&tx).unwrap();
        tx.commit().unwrap();
        conn.execute_batch("PRAGMA user_version = 3").unwrap();
        conn
    }

    fn seed_v3_relation(conn: &Connection) {
        conn.execute(
            "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r1', 'e1', 'e2', '友人', 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO relation_aliases (id, relation_id, text, sort) VALUES ('ra1', 'r1', '老友', 0), ('ra2', 'r1', '舊友', 1)",
            [],
        )
        .unwrap();
    }

    #[test]
    fn version_four_adds_defaults_and_side_index() {
        for kind in [Kind::Project, Kind::Group] {
            let dir = tempfile::tempdir().unwrap();
            let mut conn = v3_file(&dir.path().join("v3.db"), kind);
            seed_v3_relation(&conn);
            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), current(kind));

            let (bidi, side): (i64, String) = conn
                .query_row(
                    "SELECT r.bidirectional, a.side FROM relations r
                     JOIN relation_aliases a ON a.relation_id = r.id WHERE a.id = 'ra1'",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .unwrap();
            assert_eq!((bidi, side.as_str()), (0, "source"));
            let kept: i64 = conn
                .query_row("SELECT count(*) FROM relation_aliases", [], |r| r.get(0))
                .unwrap();
            assert_eq!(kept, 2);

            let index_exists = |name: &str| -> i64 {
                conn.query_row(
                    "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = ?1",
                    [name],
                    |r| r.get(0),
                )
                .unwrap()
            };
            assert_eq!(index_exists("relation_aliases_unique_text"), 0);
            assert_eq!(index_exists("relation_aliases_unique_side_text"), 1);

            conn.execute(
                "INSERT INTO relation_aliases (id, relation_id, text, sort, side) VALUES ('ra3', 'r1', '老友', 2, 'target')",
                [],
            )
            .unwrap();
            let dup = conn.execute(
                "INSERT INTO relation_aliases (id, relation_id, text, sort) VALUES ('ra4', 'r1', '老友', 3)",
                [],
            );
            assert!(dup.is_err());
            let bad_side = conn.execute(
                "INSERT INTO relation_aliases (id, relation_id, text, sort, side) VALUES ('ra5', 'r1', '甲', 4, 'both')",
                [],
            );
            assert!(bad_side.is_err());
        }
    }

    #[test]
    fn concurrent_opens_of_version_three_file_both_succeed() {
        for round in 0..10 {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(format!("race{round}.db"));
            drop(v3_file(&path, Kind::Project));

            let barrier = Barrier::new(2);
            let (a, b) = thread::scope(|s| {
                let a = s.spawn(|| {
                    barrier.wait();
                    open_project(&path).map(|(c, _)| c)
                });
                let b = s.spawn(|| {
                    barrier.wait();
                    open_project(&path).map(|(c, _)| c)
                });
                (a.join().unwrap(), b.join().unwrap())
            });
            assert_eq!(version(&a.unwrap()), 24);
            assert_eq!(version(&b.unwrap()), 24);
        }
    }

    fn insert_entry(conn: &Connection, id: &str) {
        conn.execute(
            "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES (?1, 't', 0, 0)",
            [id],
        )
        .unwrap();
    }

    /// Opens two connections to one file, seeded with entries `e1`, `e2` and relation `r1`.
    fn two_connections(dir: &std::path::Path, project: bool) -> (Connection, Connection) {
        let path = dir.join("f.db");
        let writer = if project {
            create_project(&path, "P", None).unwrap()
        } else {
            create_group(&path, "G").unwrap()
        };
        let other = if project {
            open_project(&path).unwrap().0
        } else {
            open_group(&path).unwrap()
        };
        insert_entry(&writer, "e1");
        insert_entry(&writer, "e2");
        writer
            .execute(
                "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r1', 'e1', 'e2', 'k', 0)",
                [],
            )
            .unwrap();
        (writer, other)
    }

    /// Writes `first` on one connection, then expects `dup` on the other to fail as `Invalid`.
    fn assert_duplicate_rejected(writer: &Connection, other: &Connection, first: &str, dup: &str) {
        writer.execute(first, []).unwrap();
        let err = DbError::from(other.execute(dup, []).unwrap_err());
        assert!(matches!(err, DbError::Invalid(_)), "got {err:?}");
    }

    #[test]
    fn shared_unique_indexes_reject_duplicates_across_connections() {
        for project in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let (writer, other) = two_connections(dir.path(), project);
            assert_duplicate_rejected(
                &writer,
                &other,
                "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r2', 'e1', 'e2', 'k2', 0)",
                "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r3', 'e1', 'e2', 'k2', 0)",
            );
            assert_duplicate_rejected(
                &writer,
                &other,
                "INSERT INTO relation_aliases (id, relation_id, text, sort) VALUES ('ra1', 'r1', 'x', 0)",
                "INSERT INTO relation_aliases (id, relation_id, text, sort) VALUES ('ra2', 'r1', 'x', 1)",
            );
            assert_duplicate_rejected(
                &writer,
                &other,
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('ea1', 'e1', 'Name', 0, 0)",
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('ea2', 'e1', 'Name', 0, 1)",
            );
        }
    }

    /// The version-10 additions table, for tests that rebuild an older project by hand.
    const ADDITIONS_DDL: &str = "CREATE TABLE entry_alias_additions (
       id TEXT PRIMARY KEY NOT NULL,
       group_entry_id TEXT NOT NULL,
       text TEXT NOT NULL,
       sort INTEGER NOT NULL DEFAULT 0,
       key TEXT
     ) STRICT;
     CREATE UNIQUE INDEX entry_alias_additions_unique_text ON entry_alias_additions(group_entry_id, text);
     CREATE UNIQUE INDEX entry_alias_additions_key ON entry_alias_additions(group_entry_id, key) WHERE key IS NOT NULL;";

    /// A version-10 project: the additions table rebuilt by hand, with the rows the step must handle.
    fn v10_project_with_additions(path: &Path) -> Connection {
        drop(create_project(path, "P", None).unwrap());
        let conn = open_project(path).unwrap().0;
        conn.execute_batch(&format!(
            "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('e1', 't', 0, 0);
             {ADDITIONS_DDL}
             INSERT INTO manuscript_nodes (id, kind, title) VALUES ('sc1', 'scene', 'S');
             INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('a0', 'e1', 'Name', 1, 0);
             INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('a1', 'e1', 'Old', 0, 1);
             INSERT INTO entry_alias_additions (id, group_entry_id, text, sort) VALUES ('ad1', 'e1', 'Nick', 0);
             INSERT INTO mentions (id, scene_id, entry_id, alias_id, position) VALUES ('m1', 'sc1', 'e1', 'ad1', 0);
             INSERT INTO mentions (id, scene_id, entry_id, alias_id, position) VALUES ('m2', 'sc1', 'e1', 'a1', 1);
             INSERT INTO mentions (id, scene_id, entry_id, alias_id, position) VALUES ('m3', 'sc1', 'e1', 'a0', 2);
             INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r1', 'e1', 'e1', 'k', 0);
             INSERT INTO relation_aliases (id, relation_id, text, sort, side) VALUES ('ra1', 'r1', 'Rel', 0, 'source');
             INSERT INTO project_slots (id, group_type_id, name, kind, sort) VALUES ('ps1', 'gt', 'Mood', 'TEXT', 0);
             INSERT INTO project_slot_values (group_entry_id, slot_id, value_json) VALUES ('e1', 'ps1', '\"x\"');
             INSERT INTO entry_values (entry_id, slot_id, value_json) VALUES ('e1', 's1', '\"v\"');
             ALTER TABLE manuscript_nodes DROP COLUMN word_count_all;
             DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; DROP TABLE IF EXISTS event_links; DROP INDEX IF EXISTS entry_types_system_key; ALTER TABLE entry_types DROP COLUMN system_key; ALTER TABLE entry_types DROP COLUMN undeletable; DROP INDEX IF EXISTS slots_system_key; ALTER TABLE slots DROP COLUMN system_key; ALTER TABLE slots DROP COLUMN system; ALTER TABLE relations DROP COLUMN alias_disabled; DROP TABLE IF EXISTS event_placements; DROP TABLE IF EXISTS event_placement_overrides; DROP TABLE IF EXISTS inherited_entries; DROP TABLE IF EXISTS relation_overrides; DROP TABLE IF EXISTS relation_alias_overrides; DROP TABLE IF EXISTS relation_alias_additions; DROP TABLE IF EXISTS entry_name_overrides; DROP TABLE IF EXISTS event_links; PRAGMA user_version = 10;",
        ))
        .unwrap();
        conn
    }

    #[test]
    fn version_eleven_drops_additions_and_non_primary_aliases_only() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        let mut conn = v10_project_with_additions(&path);
        migrate(&mut conn, Kind::Project).unwrap();
        assert!(!table_names(&conn).contains("entry_alias_additions"));
        assert_eq!(version(&conn), 24);
        let index_exists: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name LIKE 'entry_alias_additions%'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(index_exists, 0);
        let aliases: Vec<(String, i64)> = conn
            .prepare("SELECT text, is_primary FROM entry_aliases ORDER BY id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(aliases, vec![("Name".to_string(), 1)]);
        let mentions: Vec<(String, Option<String>, i64)> = conn
            .prepare("SELECT id, alias_id, position FROM mentions ORDER BY id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(
            mentions,
            vec![
                ("m1".to_string(), None, 0),
                ("m2".to_string(), None, 1),
                ("m3".to_string(), Some("a0".to_string()), 2),
            ]
        );
        let count = |sql: &str| -> i64 { conn.query_row(sql, [], |r| r.get(0)).unwrap() };
        assert_eq!(count("SELECT count(*) FROM relation_aliases WHERE id = 'ra1' AND text = 'Rel'"), 1);
        assert_eq!(count("SELECT count(*) FROM project_slot_values WHERE value_json = '\"x\"'"), 1);
        assert_eq!(count("SELECT count(*) FROM entry_values WHERE value_json = '\"v\"'"), 1);
        conn.execute("DELETE FROM entries WHERE id = 'e1'", []).unwrap();
        assert_eq!(
            conn.query_row("SELECT count(*) FROM entry_aliases", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            0
        );
    }

    #[test]
    fn version_eleven_is_idempotent_on_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        let mut conn = v10_project_with_additions(&path);
        migrate(&mut conn, Kind::Project).unwrap();
        drop(conn);
        let (conn, _) = open_project(&path).unwrap();
        assert_eq!(version(&conn), 24);
        assert_eq!(
            conn.query_row("SELECT count(*) FROM entry_aliases", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            1
        );
    }

    #[test]
    fn version_eight_group_drops_non_primary_aliases_and_keeps_primary() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        let mut conn = create_group(&path, "G").unwrap();
        insert_entry(&conn, "e1");
        conn.execute_batch(
            "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('a0', 'e1', 'Name', 1, 0);
             INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('a1', 'e1', 'Old', 0, 1);
             DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; DROP TABLE IF EXISTS event_links; DROP INDEX IF EXISTS entry_types_system_key; ALTER TABLE entry_types DROP COLUMN system_key; ALTER TABLE entry_types DROP COLUMN undeletable; DROP INDEX IF EXISTS slots_system_key; ALTER TABLE slots DROP COLUMN system_key; ALTER TABLE slots DROP COLUMN system; ALTER TABLE relations DROP COLUMN alias_disabled; DROP TABLE IF EXISTS event_placements; DROP TABLE IF EXISTS event_placement_overrides; DROP TABLE IF EXISTS inherited_entries; DROP TABLE IF EXISTS relation_overrides; DROP TABLE IF EXISTS relation_alias_overrides; DROP TABLE IF EXISTS relation_alias_additions; DROP TABLE IF EXISTS entry_name_overrides; PRAGMA user_version = 7;",
        )
        .unwrap();
        migrate(&mut conn, Kind::Group).unwrap();
        assert_eq!(version(&conn), 16);
        let texts: Vec<String> = conn
            .prepare("SELECT text FROM entry_aliases")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(texts, vec!["Name".to_string()]);
        migrate(&mut conn, Kind::Group).unwrap();
        assert_eq!(version(&conn), 16);
    }

    #[test]
    fn version_twenty_and_thirteen_add_lane_appearance_and_keep_lanes() {
        for kind in [Kind::Project, Kind::Group] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("f.db");
            let mut conn = match kind {
                Kind::Project => {
                    drop(create_project(&path, "P", None).unwrap());
                    open_project(&path).unwrap().0
                }
                Kind::Group => {
                    drop(create_group(&path, "G").unwrap());
                    open_group(&path).unwrap()
                }
            };
            conn.execute_batch(&format!(
                "DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color;
                 PRAGMA user_version = {};
                 INSERT INTO lanes (id, name, sort) VALUES ('l1', '主線', 0);",
                if kind == Kind::Project { 19 } else { 12 }
            ))
            .unwrap();
            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), current(kind));
            let (shape, color): (String, Option<String>) = conn
                .query_row("SELECT shape, color FROM lanes WHERE id = 'l1'", [], |r| Ok((r.get(0)?, r.get(1)?)))
                .unwrap();
            assert_eq!((shape.as_str(), color.as_deref()), ("circle", None));
            let ruleset: String = conn
                .query_row("SELECT ruleset_id FROM lanes WHERE id = 'l1'", [], |r| r.get(0))
                .unwrap();
            assert_eq!(ruleset, "gregorian");
            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), current(kind));
        }
    }

    #[test]
    fn same_alias_text_on_different_owners_is_allowed() {
        let dir = tempfile::tempdir().unwrap();
        let (writer, other) = two_connections(dir.path(), true);
        writer
            .execute(
                "INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r2', 'e1', 'e2', 'other', 0)",
                [],
            )
            .unwrap();
        other
            .execute(
                "INSERT INTO relation_aliases (id, relation_id, text, sort) VALUES ('ra1', 'r1', 'x', 0)",
                [],
            )
            .unwrap();
        other
            .execute(
                "INSERT INTO relation_aliases (id, relation_id, text, sort) VALUES ('ra2', 'r2', 'x', 0)",
                [],
            )
            .unwrap();
        other
            .execute(
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('ea1', 'e1', 'Name', 0, 0)",
                [],
            )
            .unwrap();
        other
            .execute(
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES ('ea2', 'e2', 'Name', 0, 0)",
                [],
            )
            .unwrap();
    }

    /// Drops what version 15 (project) and 9 (group) added, so a file can be rebuilt as an older one.
    const REWIND_V15: &str = "ALTER TABLE relations DROP COLUMN alias_disabled; DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; DROP TABLE IF EXISTS event_links; DROP INDEX IF EXISTS entry_types_system_key; ALTER TABLE entry_types DROP COLUMN system_key;
        ALTER TABLE entry_types DROP COLUMN undeletable; DROP INDEX IF EXISTS slots_system_key;
        ALTER TABLE slots DROP COLUMN system_key; ALTER TABLE slots DROP COLUMN system;
        DROP TABLE IF EXISTS event_placements; DROP TABLE IF EXISTS event_placement_overrides;";

    fn index_names(conn: &Connection, table: &str) -> BTreeSet<String> {
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ?1")
            .unwrap();
        stmt.query_map([table], |r| r.get::<_, String>(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    #[test]
    fn version_fifteen_and_nine_rebuild_slots_and_keep_them() {
        for kind in [Kind::Project, Kind::Group] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("f.db");
            let mut conn = match kind {
                Kind::Project => {
                    drop(create_project(&path, "P", None).unwrap());
                    open_project(&path).unwrap().0
                }
                Kind::Group => {
                    drop(create_group(&path, "G").unwrap());
                    open_group(&path).unwrap()
                }
            };
            let old = before_v15(kind);
            conn.execute_batch(REWIND_V15).unwrap();
        if kind == Kind::Project {
            conn.execute_batch("ALTER TABLE relation_overrides DROP COLUMN alias_disabled;").unwrap();
        }
            conn.execute_batch(&format!(
                "PRAGMA user_version = {old};
                 INSERT INTO entry_types (id, name, color, shape, sort) VALUES ('t', '角色', 'entity-character', 'circle', 0);
                 INSERT INTO slots (id, type_id, name, kind, required, show_in_list, options_json, sort)
                   VALUES ('s1', 't', '全名', 'TEXT', 1, 1, NULL, 0), ('s2', 't', '年齡', 'NUMBER', 0, 0, '{{}}', 1);"
            ))
            .unwrap();
            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), current(kind));
            let kept: Vec<(String, String, bool, i64)> = conn
                .prepare("SELECT id, name, required, sort FROM slots WHERE type_id = 't' ORDER BY sort")
                .unwrap()
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
                .unwrap()
                .map(|r| r.unwrap())
                .collect();
            assert_eq!(kept.len(), 2);
            let event: i64 = conn
                .query_row("SELECT count(*) FROM entry_types WHERE system_key = 'event' AND undeletable = 1", [], |r| r.get(0))
                .unwrap();
            assert_eq!(event, 1);
            assert_eq!(kept[0], ("s1".into(), "全名".into(), true, 0));
            assert_eq!(kept[1], ("s2".into(), "年齡".into(), false, 1));
            let indexes = index_names(&conn, "slots");
            assert!(indexes.contains("slots_type") && indexes.contains("slots_system_key"));
            assert!(index_names(&conn, "entry_types").contains("entry_types_system_key"));
            let range = conn.execute(
                "INSERT INTO slots (id, type_id, name, kind, sort) VALUES ('r', 't', '時間', 'DATE_RANGE', 2)",
                [],
            );
            assert!(range.is_ok(), "{range:?}");
            assert!(table_names(&conn).contains("event_placements"));
            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), current(kind));
        }
    }

    /// The version before the v15 step (project) or the v9 step (group), where the event type is upgraded.
    fn before_v15(kind: Kind) -> i64 {
        match kind {
            Kind::Project => 14,
            Kind::Group => 8,
        }
    }

    /// A file rewound to before the event-type upgrade: created, rewound, and `user_version` set back.
    fn previous_version_file(path: &Path, kind: Kind) -> Connection {
        let conn = match kind {
            Kind::Project => {
                drop(create_project(path, "P", None).unwrap());
                open_project(path).unwrap().0
            }
            Kind::Group => {
                drop(create_group(path, "G").unwrap());
                open_group(path).unwrap()
            }
        };
        conn.execute_batch(REWIND_V15).unwrap();
        if kind == Kind::Project {
            conn.execute_batch("ALTER TABLE relation_overrides DROP COLUMN alias_disabled;").unwrap();
        }
        conn.execute_batch(&format!("PRAGMA user_version = {}", before_v15(kind)))
            .unwrap();
        conn
    }

    fn type_id_named(conn: &Connection, name: &str) -> Option<String> {
        conn.query_row(
            "SELECT id FROM entry_types WHERE name = ?1",
            [name],
            |r| r.get(0),
        )
        .optional()
        .unwrap()
    }

    fn slot_names(conn: &Connection, type_id: &str) -> Vec<(String, Option<String>)> {
        conn.prepare("SELECT name, system_key FROM slots WHERE type_id = ?1 ORDER BY sort, id")
            .unwrap()
            .query_map([type_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    /// The event slots an upgrade from before version 15 leaves: version 15 adds four system slots and
    /// version 24 (16 in a group) keeps only the time as one.
    fn upgraded_event_slots() -> Vec<(String, Option<String>)> {
        vec![("時間".into(), Some("when".into())), ("參與者".into(), None), ("地點".into(), None), ("簡介".into(), None)]
    }

    #[test]
    fn event_upgrade_adds_keys_backs_up_clashing_slots_and_keeps_values() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        let mut conn = previous_version_file(&path, Kind::Group);
        conn.execute_batch(
            "INSERT INTO entry_types (id, name, color, shape, sort) VALUES
               ('e1', '事件', 'entity-event', 'rounded-square', 0),
               ('c1', '角色', 'entity-character', 'circle', 1);
             INSERT INTO slots (id, type_id, name, kind, sort) VALUES
               ('s1', 'e1', '簡介', 'LONG_TEXT', 0), ('s2', 'e1', '時間', 'TEXT', 1);
             INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('en1', 'e1', 0, 0);
             INSERT INTO entry_values (entry_id, slot_id, value_json) VALUES ('en1', 's1', '\"舊\"');",
        )
        .unwrap();
        migrate(&mut conn, Kind::Group).unwrap();
        assert_eq!(version(&conn), 16);
        let (key, undeletable): (Option<String>, i64) = conn
            .query_row("SELECT system_key, undeletable FROM entry_types WHERE id = 'e1'", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!((key.as_deref(), undeletable), (Some("event"), 1));
        let slots = slot_names(&conn, "e1");
        assert!(slots.contains(&("簡介 (備份)".into(), None)));
        assert!(slots.contains(&("時間 (備份)".into(), None)));
        let system: Vec<_> = slots.iter().filter(|(_, k)| k.is_some()).cloned().collect();
        assert_eq!(system, [("時間".to_string(), Some("when".to_string()))]);
        for name in ["參與者", "地點", "簡介"] {
            assert!(slots.contains(&(name.into(), None)), "{name} is not an ordinary slot in {slots:?}");
        }
        let kept: String = conn
            .query_row("SELECT value_json FROM entry_values WHERE slot_id = 's1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(kept, "\"舊\"");
        assert!(type_id_named(&conn, "角色").is_some());
        assert_eq!(
            conn.query_row("SELECT count(*) FROM entry_types", [], |r| r.get::<_, i64>(0)).unwrap(),
            2
        );
        migrate(&mut conn, Kind::Group).unwrap();
        assert_eq!(slot_names(&conn, "e1").len(), 6);
    }

    #[test]
    fn event_upgrade_finds_a_renamed_type_by_shape_and_color() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        let mut conn = previous_version_file(&path, Kind::Group);
        conn.execute_batch(
            "INSERT INTO entry_types (id, name, color, shape, sort) VALUES
               ('x1', 'Lore', 'entity-event', 'rounded-square', 0);",
        )
        .unwrap();
        migrate(&mut conn, Kind::Group).unwrap();
        let key: Option<String> = conn
            .query_row("SELECT system_key FROM entry_types WHERE id = 'x1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(key.as_deref(), Some("event"));
        assert_eq!(
            conn.query_row("SELECT count(*) FROM entry_types", [], |r| r.get::<_, i64>(0)).unwrap(),
            1
        );
    }

    #[test]
    fn event_upgrade_adds_a_builtin_event_type_when_none_is_found() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        let mut conn = previous_version_file(&path, Kind::Group);
        conn.execute_batch(
            "INSERT INTO entry_types (id, name, color, shape, sort) VALUES
               ('c1', '角色', 'entity-character', 'circle', 0);",
        )
        .unwrap();
        migrate(&mut conn, Kind::Group).unwrap();
        let id = type_id_named(&conn, "事件").expect("event type added");
        let (key, undeletable, color, shape): (Option<String>, i64, String, String) = conn
            .query_row(
                "SELECT system_key, undeletable, color, shape FROM entry_types WHERE id = ?1",
                [&id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!((key.as_deref(), undeletable), (Some("event"), 1));
        assert_eq!((color.as_str(), shape.as_str()), ("entity-event", "rounded-square"));
        assert_eq!(slot_names(&conn, &id), upgraded_event_slots());
    }

    #[test]
    fn event_upgrade_adds_the_event_type_to_an_empty_existing_file_and_skips_attached_projects() {
        let dir = tempfile::tempdir().unwrap();
        let mut empty = previous_version_file(&dir.path().join("g.db"), Kind::Group);
        migrate(&mut empty, Kind::Group).unwrap();
        let id = type_id_named(&empty, "事件").expect("event type added to an empty file");
        assert_eq!(slot_names(&empty, &id), upgraded_event_slots());

        let path = dir.path().join("p.db");
        let mut attached = previous_version_file(&path, Kind::Project);
        attached
            .execute_batch(
                "INSERT INTO entry_types (id, name, color, shape, sort) VALUES ('c1', '角色', 'entity-character', 'circle', 0);
                 INSERT INTO meta (key, value) VALUES ('group_id', 'gid');",
            )
            .unwrap();
        migrate(&mut attached, Kind::Project).unwrap();
        assert!(type_id_named(&attached, "事件").is_some());
        assert_eq!(
            attached.query_row("SELECT count(*) FROM entry_types WHERE system_key IS NOT NULL", [], |r| r.get::<_, i64>(0)).unwrap(),
            1
        );
    }

    /// A project at version 18 with no system event type, attached to `gid` (the group is not opened).
    fn attached_v18_without_event_type(path: &Path) -> Connection {
        drop(create_project(path, "P", Some(("gid", "/missing/g.db"))).unwrap());
        let conn = open_project(path).unwrap().0;
        conn.execute_batch(
            "DELETE FROM slots WHERE system_key IS NOT NULL;
             DELETE FROM entry_types WHERE system_key IS NOT NULL;
             DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color;
             PRAGMA user_version = 18;",
        )
        .unwrap();
        conn
    }

    #[test]
    fn version_nineteen_seeds_the_project_event_type_of_an_attached_project() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = attached_v18_without_event_type(&dir.path().join("p.db"));
        migrate(&mut conn, Kind::Project).unwrap();
        assert_eq!(version(&conn), 24);
        let id = type_id_named(&conn, "事件").expect("event type seeded");
        let (key, undeletable): (Option<String>, i64) = conn
            .query_row(
                "SELECT system_key, undeletable FROM entry_types WHERE id = ?1",
                [&id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((key.as_deref(), undeletable), (Some("event"), 1));
        assert_eq!(slot_names(&conn, &id), upgraded_event_slots());
        conn.execute_batch("DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; PRAGMA user_version = 18").unwrap();
        migrate(&mut conn, Kind::Project).unwrap();
        assert_eq!(type_id_named(&conn, "事件").as_deref(), Some(id.as_str()));
        assert_eq!(slot_names(&conn, &id), upgraded_event_slots());
        assert_eq!(
            conn.query_row("SELECT count(*) FROM entry_types WHERE system_key IS NOT NULL", [], |r| r.get::<_, i64>(0)).unwrap(),
            1
        );
    }

    #[test]
    fn version_nineteen_keeps_the_event_type_of_a_project_without_a_group() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        crate::db::types::seed_builtin_types(&conn).unwrap();
        let id = type_id_named(&conn, "事件").expect("event type seeded");
        conn.execute_batch("DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; PRAGMA user_version = 18").unwrap();
        migrate(&mut conn, Kind::Project).unwrap();
        assert_eq!(type_id_named(&conn, "事件").as_deref(), Some(id.as_str()));
        assert_eq!(slot_names(&conn, &id), [("時間".to_string(), Some("when".to_string())), ("簡介".to_string(), None)]);
        assert_eq!(list_types_count(&conn), 5);
    }

    #[test]
    fn version_nineteen_keeps_a_user_type_named_event_and_adds_its_own() {
        let dir = tempfile::tempdir().unwrap();
        let mut conn = attached_v18_without_event_type(&dir.path().join("p.db"));
        conn.execute_batch(
            "INSERT INTO entry_types (id, name, color, shape, sort) VALUES ('u1', '事件', 'entity-event', 'rounded-square', 0);",
        )
        .unwrap();
        migrate(&mut conn, Kind::Project).unwrap();
        let (key, undeletable): (Option<String>, i64) = conn
            .query_row("SELECT system_key, undeletable FROM entry_types WHERE id = 'u1'", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!((key, undeletable), (None, 0));
        let seeded = conn
            .query_row("SELECT id FROM entry_types WHERE system_key = 'event'", [], |r| r.get::<_, String>(0))
            .unwrap();
        assert_ne!(seeded, "u1");
    }

    #[test]
    fn new_project_files_leave_the_event_type_to_their_creator() {
        let dir = tempfile::tempdir().unwrap();
        let plain = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        assert_eq!(list_types_count(&plain), 0);
        let attached = create_project(&dir.path().join("a.db"), "P", Some(("gid", "/missing/g.db"))).unwrap();
        assert_eq!(list_types_count(&attached), 1);
    }

    fn list_types_count(conn: &Connection) -> i64 {
        conn.query_row("SELECT count(*) FROM entry_types", [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn newer_schema_is_rejected_without_downgrade() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        drop(create_group(&path, "G").unwrap());
        let mut conn = open_group(&path).unwrap();
        conn.execute_batch("PRAGMA user_version = 99").unwrap();
        let err = migrate(&mut conn, Kind::Group).unwrap_err();
        assert!(matches!(
            err,
            DbError::NewerSchema {
                found: 99,
                supported: 16
            }
        ));
        assert_eq!(version(&conn), 99);
    }

    #[test]
    fn version_five_project_gains_slot_tables_and_keeps_data() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let conn = open_project(&path).unwrap().0;
        conn.execute_batch(ADDITIONS_DDL).unwrap();
        conn.execute_batch(
            "DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; DROP TABLE IF EXISTS event_links; DROP INDEX IF EXISTS entry_types_system_key; ALTER TABLE entry_types DROP COLUMN system_key; ALTER TABLE entry_types DROP COLUMN undeletable; DROP INDEX IF EXISTS slots_system_key; ALTER TABLE slots DROP COLUMN system_key; ALTER TABLE slots DROP COLUMN system; ALTER TABLE relations DROP COLUMN alias_disabled; DROP TABLE IF EXISTS event_placements; DROP TABLE IF EXISTS event_placement_overrides; DROP TABLE IF EXISTS inherited_entries; DROP TABLE IF EXISTS relation_overrides; DROP TABLE IF EXISTS relation_alias_overrides; DROP TABLE IF EXISTS relation_alias_additions; DROP TABLE calendar_months; DROP TABLE calendar_rulesets; DROP TABLE entry_moves; DROP TABLE project_slot_values; DROP TABLE project_slots; DROP TABLE project_slot_overrides; DROP TABLE graph_positions; DROP TABLE graph_settings; ALTER TABLE manuscript_nodes DROP COLUMN word_count_all; DROP TABLE IF EXISTS entry_name_overrides; PRAGMA user_version = 5",
        )
        .unwrap();
        insert_entry(&conn, "e1");
        drop(conn);

        let (conn, _) = open_project(&path).unwrap();
        assert_eq!(version(&conn), 24);
        let tables = table_names(&conn);
        assert!(tables.contains("project_slots") && tables.contains("project_slot_values"));
        let kept: i64 = conn
            .query_row("SELECT count(*) FROM entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(kept, 1);
    }

    #[test]
    fn version_nine_project_gains_slot_overrides_and_keeps_data() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let conn = open_project(&path).unwrap().0;
        conn.execute_batch(ADDITIONS_DDL).unwrap();
        conn.execute_batch("DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; DROP TABLE IF EXISTS event_links; DROP INDEX IF EXISTS entry_types_system_key; ALTER TABLE entry_types DROP COLUMN system_key; ALTER TABLE entry_types DROP COLUMN undeletable; DROP INDEX IF EXISTS slots_system_key; ALTER TABLE slots DROP COLUMN system_key; ALTER TABLE slots DROP COLUMN system; ALTER TABLE relations DROP COLUMN alias_disabled; DROP TABLE IF EXISTS event_placements; DROP TABLE IF EXISTS event_placement_overrides; DROP TABLE IF EXISTS inherited_entries; DROP TABLE IF EXISTS relation_overrides; DROP TABLE IF EXISTS relation_alias_overrides; DROP TABLE IF EXISTS relation_alias_additions; DROP TABLE IF EXISTS inherited_entries; DROP TABLE IF EXISTS relation_overrides; DROP TABLE IF EXISTS relation_alias_overrides; DROP TABLE IF EXISTS relation_alias_additions; DROP TABLE project_slot_overrides; ALTER TABLE manuscript_nodes DROP COLUMN word_count_all; DROP TABLE IF EXISTS entry_name_overrides; PRAGMA user_version = 9")
            .unwrap();
        insert_entry(&conn, "e1");
        drop(conn);

        let (conn, _) = open_project(&path).unwrap();
        assert_eq!(version(&conn), 24);
        assert!(table_names(&conn).contains("project_slot_overrides"));
        let kept: i64 = conn
            .query_row("SELECT count(*) FROM entries", [], |r| r.get(0))
            .unwrap();
        assert_eq!(kept, 1);
    }

    /// A version-11 project: steps 1-11 run by hand, `user_version` = 11.
    fn v11_file(path: &Path) -> Connection {
        let mut conn = v3_file(path, Kind::Project);
        let tx = conn.transaction().unwrap();
        for step in &PROJECT_MIGRATIONS[3..11] {
            run_sql(&tx, step);
        }
        tx.commit().unwrap();
        conn.execute_batch("PRAGMA user_version = 11").unwrap();
        conn
    }

    #[test]
    fn version_twelve_copies_word_counts_into_word_count_all() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        let mut conn = v11_file(&path);
        conn.execute_batch(
            "INSERT INTO manuscript_nodes (id, kind, title, word_count) VALUES ('sc1', 'scene', 'S', 42);
             INSERT INTO manuscript_nodes (id, kind, title) VALUES ('ch1', 'chapter', 'C');",
        )
        .unwrap();
        migrate(&mut conn, Kind::Project).unwrap();
        assert_eq!(version(&conn), 24);
        let rows: Vec<(String, i64, i64)> = conn
            .prepare("SELECT id, word_count, word_count_all FROM manuscript_nodes ORDER BY id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(
            rows,
            vec![("ch1".to_string(), 0, 0), ("sc1".to_string(), 42, 42)]
        );
    }

    #[test]
    fn version_thirteen_adds_name_overrides_and_keeps_data() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let conn = open_project(&path).unwrap().0;
        conn.execute_batch("DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; DROP TABLE IF EXISTS event_links; DROP INDEX IF EXISTS entry_types_system_key; ALTER TABLE entry_types DROP COLUMN system_key; ALTER TABLE entry_types DROP COLUMN undeletable; DROP INDEX IF EXISTS slots_system_key; ALTER TABLE slots DROP COLUMN system_key; ALTER TABLE slots DROP COLUMN system; ALTER TABLE relations DROP COLUMN alias_disabled; DROP TABLE IF EXISTS event_placements; DROP TABLE IF EXISTS event_placement_overrides; DROP TABLE IF EXISTS inherited_entries; DROP TABLE IF EXISTS relation_overrides; DROP TABLE IF EXISTS relation_alias_overrides; DROP TABLE IF EXISTS relation_alias_additions; DROP TABLE IF EXISTS inherited_entries; DROP TABLE IF EXISTS relation_overrides; DROP TABLE IF EXISTS relation_alias_overrides; DROP TABLE IF EXISTS relation_alias_additions; DROP TABLE entry_name_overrides; PRAGMA user_version = 12")
            .unwrap();
        drop(conn);
        let (conn, _) = open_project(&path).unwrap();
        assert_eq!(version(&conn), 24);
        assert!(table_names(&conn).contains("entry_name_overrides"));
    }

    #[test]
    fn version_sixteen_and_ten_drop_the_old_event_tables() {
        for kind in [Kind::Project, Kind::Group] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("f.db");
            let mut conn = previous_version_file(&path, kind);
            conn.execute_batch(
                "CREATE TABLE events (id TEXT PRIMARY KEY NOT NULL) STRICT;
                 CREATE TABLE event_participants (event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                   entry_id TEXT NOT NULL, PRIMARY KEY (event_id, entry_id)) STRICT;
                 INSERT INTO events (id) VALUES ('ev1');",
            )
            .unwrap();
            if kind == Kind::Project {
                conn.execute_batch(
                    "CREATE TABLE event_overrides (group_event_id TEXT NOT NULL, field TEXT NOT NULL,
                       value_json TEXT NOT NULL, PRIMARY KEY (group_event_id, field)) STRICT;",
                )
                .unwrap();
            }
            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), current(kind));
            let tables = table_names(&conn);
            assert!(!tables.contains("events") && !tables.contains("event_participants"));
            assert!(!tables.contains("event_overrides"));
        }
    }

    #[test]
    fn version_newer_than_supported_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let mut conn = open_project(&path).unwrap().0;
        conn.execute_batch("PRAGMA user_version = 25").unwrap();
        let err = migrate(&mut conn, Kind::Project).unwrap_err();
        assert!(matches!(
            err,
            DbError::NewerSchema {
                found: 25,
                supported: 24
            }
        ));
        assert_eq!(version(&conn), 25);
    }

    #[test]
    fn an_upgrade_backs_the_file_up_first_and_keeps_the_last_five() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("novelink.db");
        drop(create_project(&path, "P", None).unwrap());
        let backups = || {
            let mut names: Vec<String> = std::fs::read_dir(dir.path().join("backups"))
                .map(|d| d.filter_map(|e| e.ok()?.file_name().into_string().ok()).collect())
                .unwrap_or_default();
            names.sort();
            names
        };
        assert!(backups().is_empty(), "a fresh file needs no backup");
        for round in 0..7 {
            let mut conn = open_project(&path).unwrap().0;
            conn.execute_batch(&format!("DROP TABLE shared_aliases; INSERT INTO meta (key, value) VALUES ('r{round}', 'x'); PRAGMA user_version = 22;")).unwrap();
            migrate(&mut conn, Kind::Project).unwrap();
            let found = backups();
            assert_eq!(found.len(), (round + 1).min(5));
            assert!(found.iter().all(|n| n.starts_with("novelink-v22-")));
        }
        let newest = dir.path().join("backups").join(backups().last().unwrap());
        let copy = Connection::open(newest).unwrap();
        let version: i64 = copy.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        let kept: i64 = copy.query_row("SELECT count(*) FROM meta WHERE key = 'r6'", [], |r| r.get(0)).unwrap();
        assert_eq!((version, kept), (22, 1));
    }

    #[test]
    fn version_twenty_four_and_sixteen_make_event_fields_ordinary_and_keep_their_values() {
        let dir = tempfile::tempdir().unwrap();
        for kind in [Kind::Project, Kind::Group] {
            let path = dir.path().join(format!("{kind:?}.db"));
            let mut conn = match kind {
                Kind::Project => create_project(&path, "P", None).unwrap(),
                Kind::Group => create_group(&path, "G").unwrap(),
            };
            crate::db::types::seed_builtin_types(&conn).unwrap();
            let event = type_id_named(&conn, "事件").unwrap();
            // The event type as the step before left it: four system slots, with values.
            conn.execute_batch(&format!(
                "UPDATE slots SET system_key = 'description', system = 1 WHERE type_id = '{event}' AND name = '簡介';
                 INSERT INTO slots (id, type_id, name, kind, options_json, sort, system_key, system) VALUES
                   ('sp', '{event}', '參與者', 'RELATION', '{{\"targetTypeId\":null,\"multiple\":true}}', 5, 'participants', 1),
                   ('sl', '{event}', '地點', 'RELATION', '{{\"targetTypeId\":null,\"multiple\":false}}', 6, 'place', 1);
                 INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('ev', '{event}', 0, 0), ('ann', 'x', 0, 0);
                 INSERT INTO entry_values (entry_id, slot_id, value_json) VALUES ('ev', 'sp', '[\"ann\"]'), ('ev', 'sl', '\"ann\"');
                 PRAGMA user_version = {};",
                current(kind) - 1
            ))
            .unwrap();
            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), current(kind));
            let slots = slot_names(&conn, &event);
            assert_eq!(slots.iter().filter(|(_, key)| key.is_some()).count(), 1, "{slots:?}");
            for name in ["參與者", "地點", "簡介"] {
                assert!(slots.contains(&(name.into(), None)), "{name} is not an ordinary slot in {slots:?}");
            }
            let system: i64 = conn.query_row("SELECT count(*) FROM slots WHERE id IN ('sp', 'sl') AND system = 1", [], |r| r.get(0)).unwrap();
            assert_eq!(system, 0);
            let kept: Vec<String> = conn
                .prepare("SELECT value_json FROM entry_values WHERE entry_id = 'ev' AND slot_id IN ('sp', 'sl') ORDER BY slot_id")
                .unwrap()
                .query_map([], |r| r.get(0))
                .unwrap()
                .map(|r| r.unwrap())
                .collect();
            assert_eq!(kept, ["\"ann\"", "[\"ann\"]"]);
            // An ordinary slot can now be deleted like any other.
            crate::db::types::delete_slot(&conn, "sl").unwrap();
        }
    }

    #[test]
    fn version_twenty_three_and_fifteen_add_shared_aliases_and_keep_entries() {
        let dir = tempfile::tempdir().unwrap();
        for kind in [Kind::Project, Kind::Group] {
            let path = dir.path().join(format!("{kind:?}.db"));
            let mut conn = match kind {
                Kind::Project => create_project(&path, "P", None).unwrap(),
                Kind::Group => create_group(&path, "G").unwrap(),
            };
            // Two below the current version: the file before the shared aliases' step.
            let before = current(kind) - 2;
            conn.execute_batch(&format!(
                "DROP TABLE shared_aliases;
                 INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('e1', 't1', 0, 0);
                 PRAGMA user_version = {before};"
            ))
            .unwrap();
            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), current(kind));
            assert!(table_names(&conn).contains("shared_aliases"));
            let kept: i64 = conn.query_row("SELECT count(*) FROM entries WHERE id = 'e1'", [], |r| r.get(0)).unwrap();
            assert_eq!(kept, 1);
        }
    }

    #[test]
    fn version_twenty_two_adds_scene_snapshots_and_keeps_scenes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let mut conn = open_project(&path).unwrap().0;
        conn.execute_batch(
            "DROP TABLE shared_aliases; DROP TABLE scene_snapshots;
             INSERT INTO manuscript_nodes (id, parent_id, kind, title, body_json, word_count, word_count_all, sort)
             VALUES ('s1', NULL, 'scene', 'S', '{\"v\":1,\"text\":\"hi\"}', 1, 1, 0);
             PRAGMA user_version = 21;",
        )
        .unwrap();
        migrate(&mut conn, Kind::Project).unwrap();
        assert_eq!(version(&conn), 24);
        assert!(table_names(&conn).contains("scene_snapshots"));
        let body: String = conn
            .query_row("SELECT body_json FROM manuscript_nodes WHERE id = 's1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(body, r#"{"v":1,"text":"hi"}"#);
    }

    #[test]
    fn event_links_check_sides_pairs_and_cascade() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        conn.execute("INSERT INTO entry_types (id, name, color, shape) VALUES ('t', 'T', '#000', 'circle')", []).unwrap();
        let type_id = "t";
        let a = crate::db::entries::create_entry(&conn, type_id, Some("A")).unwrap().id;
        let b = crate::db::entries::create_entry(&conn, type_id, Some("B")).unwrap().id;
        let link = |from: &str, from_side: &str, to: &str, to_side: &str| {
            conn.execute(
                "INSERT INTO event_links (id, a_entry_id, a_side, b_entry_id, b_side) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![crate::db::ids::new_id(), from, from_side, to, to_side],
            )
            .is_ok()
        };
        assert!(link(&a, "start", &b, "start"));
        assert!(!link(&b, "start", &a, "start"), "the unordered pair is unique");
        assert!(link(&b, "start", &a, "end"));
        assert!(!link(&a, "middle", &b, "start"));
        assert!(!link(&a, "start", &a, "end"), "no self link");
        conn.execute("DELETE FROM entries WHERE id = ?1", [&a]).unwrap();
        let left: i64 = conn
            .query_row("SELECT count(*) FROM event_links", [], |r| r.get(0))
            .unwrap();
        assert_eq!(left, 0);
    }

    /// A version-4 file: steps 1-4 run by hand, `user_version` = 4.
    fn v4_file(path: &Path, kind: Kind) -> Connection {
        let steps = match kind {
            Kind::Project => PROJECT_MIGRATIONS,
            Kind::Group => GROUP_MIGRATIONS,
        };
        let mut conn = v3_file(path, kind);
        let tx = conn.transaction().unwrap();
        run_sql(&tx, &steps[3]);
        tx.commit().unwrap();
        conn.execute_batch("PRAGMA user_version = 4").unwrap();
        conn
    }

    /// `(id, name, handle_sync)` of every entry, ordered by id.
    fn names(conn: &Connection) -> Vec<(String, String, i64)> {
        let mut stmt = conn
            .prepare("SELECT id, name, handle_sync FROM entries ORDER BY id")
            .unwrap();
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    #[test]
    fn version_five_backfills_names_from_primary_alias() {
        for kind in [Kind::Project, Kind::Group] {
            let dir = tempfile::tempdir().unwrap();
            let mut conn = v4_file(&dir.path().join("v4.db"), kind);
            insert_entry(&conn, "e1");
            insert_entry(&conn, "e2");
            insert_entry(&conn, "e3");
            conn.execute_batch(
                "INSERT INTO entry_aliases (id, entry_id, text, is_primary, sort) VALUES
                   ('a1', 'e1', 'Ann', 1, 0),
                   ('a2', 'e1', 'Annie', 0, 1),
                   ('a3', 'e2', 'Second', 0, 0),
                   ('a4', 'e2', 'Primary', 1, 1);",
            )
            .unwrap();

            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), current(kind));
            let expected = vec![
                ("e1".to_string(), "Ann".to_string(), 0),
                ("e2".to_string(), "Primary".to_string(), 0),
                ("e3".to_string(), String::new(), 0),
            ];
            assert_eq!(names(&conn), expected);
            let kept: i64 = conn
                .query_row("SELECT count(*) FROM entry_aliases", [], |r| r.get(0))
                .unwrap();
            assert_eq!(kept, 2);

            migrate(&mut conn, kind).unwrap();
            assert_eq!(version(&conn), current(kind));
            assert_eq!(names(&conn), expected);
        }
    }

    #[test]
    fn concurrent_opens_of_version_one_file_apply_each_step_once() {
        let cases = [
            (Kind::Project, "project", PROJECT_MIGRATIONS, PROJECT_ONLY),
            (Kind::Group, "group", GROUP_MIGRATIONS, GROUP_ONLY),
        ];
        for (kind, kind_name, steps, only) in cases {
            let mut expected = set(SHARED);
            expected.extend(set(only));
            let open = |p: &std::path::Path| match kind {
                Kind::Project => open_project(p).map(|(c, _)| c),
                Kind::Group => open_group(p),
            };
            for round in 0..10 {
                let dir = tempfile::tempdir().unwrap();
                let path = dir.path().join(format!("race{round}.db"));
                let seed = Connection::open(&path).unwrap();
                run_sql(&seed, &steps[0]);
                seed.execute_batch("PRAGMA user_version = 1; PRAGMA journal_mode = WAL")
                    .unwrap();
                meta_set(&seed, "id", "race").unwrap();
                meta_set(&seed, "kind", kind_name).unwrap();
                drop(seed);

                let barrier = Barrier::new(2);
                let (a, b) = thread::scope(|s| {
                    let a = s.spawn(|| {
                        barrier.wait();
                        open(&path)
                    });
                    let b = s.spawn(|| {
                        barrier.wait();
                        open(&path)
                    });
                    (a.join().unwrap(), b.join().unwrap())
                });
                let (a, b) = (a.unwrap(), b.unwrap());
                assert_eq!(version(&a), steps.len() as i64);
                assert_eq!(version(&b), steps.len() as i64);
                assert_eq!(table_names(&a), expected);
                assert_eq!(table_names(&b), expected);
            }
        }
    }

    #[test]
    fn version_fourteen_adds_the_relation_overlay_and_keeps_relations() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        {
            let conn = open_project(&path).unwrap().0;
            conn.execute_batch(
                "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('a', 't', 0, 0), ('b', 't', 0, 0);
                 INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r1', 'a', 'b', 'k', 0);
                 DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; DROP TABLE IF EXISTS event_links; DROP INDEX IF EXISTS entry_types_system_key; ALTER TABLE entry_types DROP COLUMN system_key; ALTER TABLE entry_types DROP COLUMN undeletable; DROP INDEX IF EXISTS slots_system_key; ALTER TABLE slots DROP COLUMN system_key; ALTER TABLE slots DROP COLUMN system; ALTER TABLE relations DROP COLUMN alias_disabled; DROP TABLE IF EXISTS event_placements; DROP TABLE IF EXISTS event_placement_overrides; DROP TABLE inherited_entries; DROP TABLE relation_overrides;
                 DROP TABLE relation_alias_overrides; DROP TABLE relation_alias_additions;
                 PRAGMA user_version = 13;",
            )
            .unwrap();
        }
        let (conn, _) = open_project(&path).unwrap();
        assert_eq!(version(&conn), 24);
        let tables = table_names(&conn);
        for name in ["inherited_entries", "relation_overrides", "relation_alias_overrides", "relation_alias_additions"] {
            assert!(tables.contains(name), "{name}");
        }
        assert_eq!(
            conn.query_row("SELECT count(*) FROM relations WHERE id = 'r1'", [], |r| r.get::<_, i64>(0)).unwrap(),
            1
        );
    }

    /// Drops what version 17 (project) and 11 (group) added, and sets the version back to 16 and 10.
    const REWIND_ALIAS_SWITCH: &str = "ALTER TABLE relations DROP COLUMN alias_disabled;
        ALTER TABLE relation_overrides DROP COLUMN alias_disabled;";

    #[test]
    fn version_seventeen_project_keeps_relations_and_defaults_alias_switch_on() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        let mut conn = open_project(&path).unwrap().0;
        conn.execute_batch(REWIND_ALIAS_SWITCH).unwrap();
        conn.execute_batch(
            "INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('e1', 't', 0, 0);
             INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('e2', 't', 0, 0);
             INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r1', 'e1', 'e2', 'k', 0);
             INSERT INTO relation_overrides (group_relation_id, kind) VALUES ('g1', 'rival');
             DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; DROP TABLE IF EXISTS event_links; PRAGMA user_version = 16;",
        )
        .unwrap();
        migrate(&mut conn, Kind::Project).unwrap();
        assert_eq!(version(&conn), 24);
        let disabled: i64 = conn
            .query_row("SELECT alias_disabled FROM relations WHERE id = 'r1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(disabled, 0);
        let (kind, switch): (String, Option<i64>) = conn
            .query_row(
                "SELECT kind, alias_disabled FROM relation_overrides WHERE group_relation_id = 'g1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!((kind.as_str(), switch), ("rival", None));
        drop(conn);
        let (conn, _) = open_project(&path).unwrap();
        assert_eq!(version(&conn), 24);
    }

    #[test]
    fn version_eleven_group_keeps_relations_and_defaults_alias_switch_on() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("g.db");
        drop(create_group(&path, "G").unwrap());
        let mut conn = open_group(&path).unwrap();
        conn.execute_batch(
            "ALTER TABLE relations DROP COLUMN alias_disabled;
             INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('e1', 't', 0, 0);
             INSERT INTO entries (id, type_id, created_at, updated_at) VALUES ('e2', 't', 0, 0);
             INSERT INTO relations (id, source_entry_id, target_entry_id, kind, created_at) VALUES ('r1', 'e1', 'e2', 'k', 0);
             DROP TABLE IF EXISTS shared_aliases; DROP TABLE IF EXISTS scene_snapshots; ALTER TABLE lanes DROP COLUMN ruleset_id; ALTER TABLE calendar_rulesets DROP COLUMN offset_hours; ALTER TABLE lanes DROP COLUMN shape; ALTER TABLE lanes DROP COLUMN color; DROP TABLE IF EXISTS event_links; PRAGMA user_version = 10;",
        )
        .unwrap();
        migrate(&mut conn, Kind::Group).unwrap();
        assert_eq!(version(&conn), 16);
        let disabled: i64 = conn
            .query_row("SELECT alias_disabled FROM relations WHERE id = 'r1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(disabled, 0);
        let kind: String = conn
            .query_row("SELECT kind FROM relations WHERE id = 'r1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(kind, "k");
        migrate(&mut conn, Kind::Group).unwrap();
        assert_eq!(version(&conn), 16);
    }

}
