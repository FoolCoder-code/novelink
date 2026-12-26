//! Undo and redo of project data. Triggers write the reverse SQL of every change into `undo_log`, and a
//! step is all the changes one command made. See `docs/adr/0003-undo-with-triggers.md`.
//!
//! The log and its triggers are TEMP objects of the open connection, built from the tables' current
//! columns. So the history ends with the session, the user's file keeps its schema, and a later
//! schema step needs no change here.
//!
//! Scene text is not in the log: the editor undoes it. Only deleting a scene logs its text, so the
//! scene comes back whole. Mentions follow the text, so they are rebuilt instead of logged.

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use super::ids::now_ms;
use super::manuscript::{mention_rows, write_mentions};
use super::open::{DbError, Result};
use super::tx::begin_write;

/// Commands that follow each other this closely are one action of the user.
const JOIN_MS: i64 = 150;
const MAX_STEPS: i64 = 300;

struct Tracked {
    table: &'static str,
    /// SQL for a name to show, with `ROW` standing for `new` or `old`.
    name: &'static str,
    /// Columns that an update may change without being logged.
    silent: &'static [&'static str],
    /// Extra condition on a logged delete. Set for rows that only matter when their scene or entry goes.
    delete_only_when: Option<&'static str>,
}

const fn tracked(table: &'static str, name: &'static str) -> Tracked {
    Tracked { table, name, silent: &[], delete_only_when: None }
}

const ENTRY_NAME: &str = "(SELECT name FROM main.entries WHERE id = ROW.entry_id)";

/// The tables a step can change. The first one a step touches names the step.
const TRACKED: &[Tracked] = &[
    tracked("entry_types", "ROW.name"),
    Tracked { silent: &["updated_at"], ..tracked("entries", "ROW.name") },
    Tracked { silent: &["body_json", "word_count", "word_count_all"], ..tracked("manuscript_nodes", "ROW.title") },
    tracked("calendar_rulesets", "ROW.name"),
    tracked("lanes", "ROW.name"),
    tracked("relations", "ROW.kind"),
    tracked("slots", "ROW.name"),
    tracked("project_slots", "ROW.name"),
    tracked("project_slot_overrides", "ROW.name"),
    tracked("event_links", "NULL"),
    tracked("relation_overrides", "ROW.kind"),
    tracked("relation_aliases", "ROW.text"),
    tracked("relation_alias_additions", "ROW.text"),
    tracked("relation_alias_overrides", "ROW.text"),
    tracked("shared_aliases", "ROW.text"),
    tracked("inherited_entries", "NULL"),
    tracked("entry_name_overrides", "ROW.name"),
    tracked("entry_value_overrides", "NULL"),
    tracked("project_slot_values", "NULL"),
    tracked("event_placement_overrides", "NULL"),
    tracked("event_placements", ENTRY_NAME),
    tracked("entry_values", ENTRY_NAME),
    tracked("entry_aliases", "ROW.text"),
    tracked("calendar_months", "ROW.name"),
    Tracked {
        delete_only_when: Some("NOT EXISTS (SELECT 1 FROM main.manuscript_nodes WHERE id = old.scene_id)"),
        ..tracked("scene_snapshots", "NULL")
    },
    // Dragging nodes is not an action to undo, but an entry that returns keeps its place in the graph.
    Tracked {
        delete_only_when: Some(
            "EXISTS (SELECT 1 FROM undo_log WHERE step IS NULL AND tbl = 'entries' AND op = 'delete' AND id = old.entry_id)",
        ),
        ..tracked("graph_positions", "NULL")
    },
];

/// What an undo or redo did, for the message and the page to show.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Undone {
    /// The page the action was made on.
    pub page: String,
    pub table: String,
    /// The action itself: `insert`, `update` or `delete`.
    pub op: String,
    pub id: String,
    pub name: Option<String>,
}

fn table_columns(conn: &Connection, table: &str) -> Result<Vec<(String, bool)>> {
    let mut stmt = conn.prepare("SELECT name, pk > 0 FROM pragma_table_info(?1, 'main') ORDER BY cid")?;
    let rows = stmt.query_map([table], |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// `'text' || quote(row.a) || 'text'`: an SQL expression that builds a statement for the given row.
fn pairs(row: &str, columns: &[&str], glue: &str) -> String {
    columns
        .iter()
        .map(|c| format!("'\"{c}\"=' || quote({row}.\"{c}\")"))
        .collect::<Vec<_>>()
        .join(&format!(" || '{glue}' || "))
}

fn trigger_sql(conn: &Connection, t: &Tracked) -> Result<String> {
    let table = t.table;
    let columns = table_columns(conn, table)?;
    let all: Vec<&str> = columns.iter().map(|(name, _)| name.as_str()).collect();
    let key: Vec<&str> = columns.iter().filter(|(_, pk)| *pk).map(|(name, _)| name.as_str()).collect();
    let id = key[0];
    let log = |row: &str, op: &str, sql: &str| {
        let name = t.name.replace("ROW", row);
        format!("INSERT INTO undo_log (tbl, op, id, name, sql) VALUES ('{table}', '{op}', {row}.\"{id}\", {name}, {sql});")
    };
    let mut out = String::new();
    if t.delete_only_when.is_none() {
        let undo_insert = format!("'DELETE FROM main.{table} WHERE ' || {}", pairs("new", &key, " AND "));
        out.push_str(&format!(
            "CREATE TEMP TRIGGER undo_{table}_i AFTER INSERT ON main.{table} BEGIN {} END;\n",
            log("new", "insert", &undo_insert)
        ));
        let kept: Vec<&str> = all.iter().copied().filter(|c| !t.silent.contains(c)).collect();
        let differs = kept.iter().map(|c| format!("old.\"{c}\" IS NOT new.\"{c}\"")).collect::<Vec<_>>().join(" OR ");
        let undo_update = format!(
            "'UPDATE main.{table} SET ' || {} || ' WHERE ' || {}",
            pairs("old", &kept, ", "),
            pairs("new", &key, " AND ")
        );
        out.push_str(&format!(
            "CREATE TEMP TRIGGER undo_{table}_u AFTER UPDATE ON main.{table} WHEN {differs} BEGIN {} END;\n",
            log("new", "update", &undo_update)
        ));
    }
    let names = all.iter().map(|c| format!("\"{c}\"")).collect::<Vec<_>>().join(", ");
    let values = all.iter().map(|c| format!("quote(old.\"{c}\")")).collect::<Vec<_>>().join(" || ',' || ");
    let when = t.delete_only_when.map(|w| format!("WHEN {w} ")).unwrap_or_default();
    out.push_str(&format!(
        "CREATE TEMP TRIGGER undo_{table}_d AFTER DELETE ON main.{table} {when}BEGIN {} END;\n",
        log("old", "delete", &format!("'INSERT INTO main.{table} ({names}) VALUES (' || {values} || ')'"))
    ));
    Ok(out)
}

/// Starts the history of a freshly opened project.
pub fn start(conn: &Connection) -> Result<()> {
    let mut sql = String::from(
        "CREATE TEMP TABLE undo_log (
           seq INTEGER PRIMARY KEY,
           step INTEGER,
           tbl TEXT NOT NULL,
           op TEXT NOT NULL,
           id TEXT NOT NULL,
           name TEXT,
           sql TEXT NOT NULL
         );
         CREATE INDEX temp.undo_log_step ON undo_log(step);
         CREATE TEMP TABLE undo_steps (id INTEGER PRIMARY KEY, redo INTEGER NOT NULL, page TEXT NOT NULL);
         CREATE TEMP TABLE undo_state (page TEXT NOT NULL, ended_at INTEGER NOT NULL, moved INTEGER NOT NULL);
         INSERT INTO undo_state VALUES ('', 0, 0);
         CREATE TEMP TRIGGER undo_moved AFTER INSERT ON main.entry_moves
           BEGIN UPDATE undo_state SET moved = 1; END;\n",
    );
    for t in TRACKED {
        sql.push_str(&trigger_sql(conn, t)?);
    }
    conn.execute_batch(&sql)?;
    Ok(())
}

/// Drops the history and its triggers, for content about to be replaced; `start` builds them again.
pub fn stop(conn: &Connection) -> Result<()> {
    let objects: Vec<(String, String)> = conn
        .prepare("SELECT type, name FROM temp.sqlite_master WHERE type IN ('trigger', 'table') AND name LIKE 'undo%' ORDER BY type = 'table'")?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    for (kind, name) in objects {
        conn.execute_batch(&format!("DROP {} IF EXISTS temp.\"{name}\";", kind.to_uppercase()))?;
    }
    Ok(())
}

fn started(conn: &Connection) -> Result<bool> {
    Ok(conn.query_row("SELECT EXISTS(SELECT 1 FROM temp.sqlite_master WHERE name = 'undo_state')", [], |r| r.get(0))?)
}

/// The page the user is on. The next steps belong to it.
pub fn set_page(conn: &Connection, page: &str) -> Result<()> {
    if started(conn)? {
        conn.execute("UPDATE undo_state SET page = ?1", [page])?;
    }
    Ok(())
}

fn clear(conn: &Connection) -> Result<()> {
    conn.execute_batch("DELETE FROM undo_log; DELETE FROM undo_steps; UPDATE undo_state SET moved = 0, ended_at = 0;")?;
    Ok(())
}

/// Turns the changes a command just made into one step. `began` is when the command began.
pub fn close_step(conn: &Connection, began: i64) -> Result<()> {
    if !started(conn)? {
        return Ok(());
    }
    let (page, ended_at, moved): (String, i64, bool) =
        conn.query_row("SELECT page, ended_at, moved FROM undo_state", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    // A move writes the group file too, which this log cannot reverse. Undoing past it would leave
    // the entry in both files.
    if moved {
        return clear(conn);
    }
    let open: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM undo_log WHERE step IS NULL)", [], |r| r.get(0))?;
    if !open {
        return Ok(());
    }
    let tx = conn.unchecked_transaction()?;
    tx.execute("DELETE FROM undo_log WHERE step IN (SELECT id FROM undo_steps WHERE redo = 1)", [])?;
    tx.execute("DELETE FROM undo_steps WHERE redo = 1", [])?;
    let last: Option<(i64, String)> = tx
        .query_row("SELECT id, page FROM undo_steps ORDER BY id DESC LIMIT 1", [], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()?;
    let step = match last {
        Some((id, last_page)) if last_page == page && began - ended_at < JOIN_MS => id,
        _ => add_step(&tx, false, &page)?,
    };
    tx.execute("UPDATE undo_log SET step = ?1 WHERE step IS NULL", [step])?;
    tx.execute("UPDATE undo_state SET ended_at = ?1", [now_ms()])?;
    tx.execute("DELETE FROM undo_log WHERE step <= ?1", [step - MAX_STEPS])?;
    tx.execute("DELETE FROM undo_steps WHERE id <= ?1", [step - MAX_STEPS])?;
    tx.commit()?;
    Ok(())
}

fn add_step(conn: &Connection, redo: bool, page: &str) -> Result<i64> {
    conn.execute("INSERT INTO undo_steps (redo, page) VALUES (?1, ?2)", params![redo, page])?;
    Ok(conn.last_insert_rowid())
}

struct Row {
    table: String,
    op: String,
    id: String,
    name: Option<String>,
    sql: String,
}

fn forget_step(conn: &Connection, step: i64) -> Result<()> {
    conn.execute("DELETE FROM undo_log WHERE step = ?1", [step])?;
    conn.execute("DELETE FROM undo_steps WHERE id = ?1", [step])?;
    Ok(())
}

fn blocked(redo: bool, reason: &str) -> DbError {
    let (zh, en) = if redo { ("重做", "redo") } else { ("復原", "undo") };
    DbError::Invalid(format!("無法{zh}這一步，已略過：{reason} Cannot {en} this step, skipped"))
}

/// Undoes the last step, or redoes the last undone one. `None` when there is none.
/// A step that cannot run is dropped and reported, so it does not block the ones before it.
pub fn run(conn: &Connection, redo: bool) -> Result<Option<Undone>> {
    if !started(conn)? {
        return Ok(None);
    }
    let found: Option<(i64, String)> = conn
        .query_row("SELECT id, page FROM undo_steps WHERE redo = ?1 ORDER BY id DESC LIMIT 1", [redo], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?;
    let Some((step, page)) = found else {
        return Ok(None);
    };
    let rows = step_rows(conn, step)?;
    if !redo && drops_text(conn, &rows)? {
        forget_step(conn, step)?;
        return Err(blocked(redo, "這個場景建立後已經寫了內容，請直接刪除它"));
    }
    if let Err(error) = replay(conn, step, &rows, redo, &page) {
        log::warn!("undo step dropped redo={redo}: {error}");
        forget_step(conn, step)?;
        return Err(blocked(redo, "相關資料之後又改過"));
    }
    Ok(Some(describe(&rows, redo, &page)))
}

/// Newest first: the order that takes the changes back.
fn step_rows(conn: &Connection, step: i64) -> Result<Vec<Row>> {
    let mut stmt = conn.prepare("SELECT tbl, op, id, name, sql FROM undo_log WHERE step = ?1 ORDER BY seq DESC")?;
    let rows = stmt.query_map([step], |r| {
        Ok(Row { table: r.get(0)?, op: r.get(1)?, id: r.get(2)?, name: r.get(3)?, sql: r.get(4)? })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn replay(conn: &Connection, step: i64, rows: &[Row], redo: bool, page: &str) -> Result<()> {
    let tx = begin_write(conn)?;
    // Rows go back one by one, so a child may return before its parent. Checked at commit.
    tx.execute_batch("PRAGMA defer_foreign_keys = ON;")?;
    forget_step(&tx, step)?;
    for row in rows {
        tx.execute_batch(&row.sql)?;
    }
    rebuild_mentions(&tx, rows)?;
    let reverse = add_step(&tx, !redo, page)?;
    tx.execute("UPDATE undo_log SET step = ?1 WHERE step IS NULL", [reverse])?;
    // The next action starts its own step, however soon it comes.
    tx.execute("UPDATE undo_state SET ended_at = 0", [])?;
    tx.commit()?;
    Ok(())
}

/// Undoing "new scene" deletes the scene. The text typed since is not in the log, so it must not go with it.
fn drops_text(conn: &Connection, rows: &[Row]) -> Result<bool> {
    for row in rows.iter().filter(|r| r.table == "manuscript_nodes" && r.op == "insert") {
        let has_text: bool = conn.query_row(
            "WITH RECURSIVE below(id) AS (
               SELECT ?1 UNION ALL SELECT n.id FROM main.manuscript_nodes n JOIN below ON n.parent_id = below.id)
             SELECT EXISTS(SELECT 1 FROM main.manuscript_nodes WHERE id IN (SELECT id FROM below) AND word_count_all > 0)
                 OR EXISTS(SELECT 1 FROM main.scene_snapshots WHERE scene_id IN (SELECT id FROM below))",
            [&row.id],
            |r| r.get(0),
        )?;
        if has_text {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Mentions are read from the text. Rebuilds them in the scenes that came back, and in the scenes
/// that name an entry or alias this step brought back or took away.
fn rebuild_mentions(conn: &Connection, rows: &[Row]) -> Result<()> {
    let mut scenes: Vec<(String, String)> = Vec::new();
    for row in rows.iter().filter(|r| r.op != "update") {
        let filter = match row.table.as_str() {
            "manuscript_nodes" => "id = ?1",
            "entries" | "relation_aliases" | "relation_alias_additions" | "relation_alias_overrides" => "instr(body_json, ?1) > 0",
            _ => continue,
        };
        let mut stmt = conn.prepare_cached(&format!(
            "SELECT id, body_json FROM main.manuscript_nodes WHERE kind = 'scene' AND body_json IS NOT NULL AND {filter}"
        ))?;
        let found = stmt.query_map([&row.id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        scenes.extend(found.collect::<rusqlite::Result<Vec<_>>>()?);
    }
    scenes.sort();
    scenes.dedup();
    for (scene, body) in &scenes {
        let text = serde_json::from_str::<serde_json::Value>(body)
            .ok()
            .and_then(|v| v["text"].as_str().map(str::to_owned))
            .unwrap_or_default();
        write_mentions(conn, scene, &mention_rows(&text))?;
    }
    // Deleting an entry or alias clears its mentions, so an undone creation must too.
    for row in rows.iter().filter(|r| r.op == "insert") {
        match row.table.as_str() {
            "entries" => conn.execute("DELETE FROM main.mentions WHERE entry_id = ?1", [&row.id])?,
            "relation_aliases" | "relation_alias_additions" => {
                conn.execute("UPDATE main.mentions SET alias_id = NULL WHERE alias_id = ?1", [&row.id])?
            }
            _ => 0,
        };
    }
    Ok(())
}

/// Names the step after its most telling row: the first table in `TRACKED`, a new or removed row first.
fn describe(rows: &[Row], redo: bool, page: &str) -> Undone {
    let rank = |row: &&Row| {
        let table = TRACKED.iter().position(|t| t.table == row.table).unwrap_or(TRACKED.len());
        (table, row.op == "update")
    };
    // Rows run newest first; `min_by_key` keeps the first of equals, so look from the oldest.
    let row = rows.iter().rev().min_by_key(rank);
    let op = row.map(|r| r.op.as_str()).unwrap_or("update");
    // A redo step holds the undo's own changes, which are the action reversed.
    let op = match (redo, op) {
        (true, "insert") => "delete",
        (true, "delete") => "insert",
        (_, op) => op,
    };
    Undone {
        page: page.to_string(),
        table: row.map(|r| r.table.clone()).unwrap_or_default(),
        op: op.to_string(),
        id: row.map(|r| r.id.clone()).unwrap_or_default(),
        name: row.and_then(|r| r.name.clone()).filter(|n| !n.is_empty()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::calendar::{Month, RulesetInput, create_ruleset, delete_ruleset, update_ruleset};
    use crate::db::effective_entries::{set_name_override, set_override};
    use crate::db::entries::{create_entry, delete_entry, set_entry_name, set_value};
    use crate::db::event_entries::{EventInput, create_event, delete_event, update_event};
    use crate::db::event_links::{Side, create_link};
    use crate::db::events::{EventDate, Precision, create_lane, delete_lane, reorder_lanes};
    use crate::db::manuscript::{NodeKind, create_node, delete_node, move_node, rename_node, set_body};
    use crate::db::project_slots::create_project_slot;
    use crate::db::relations::{add_relation_alias_side, create_relation, delete_relation, set_relation_bidirectional};
    use crate::db::snapshots::Policy;
    use crate::db::types::{SlotKind, create_slot, create_type, delete_type, list_slots, list_types, reorder_types, seed_builtin_types, update_type};
    use crate::db::{create_group, create_project, entry_move, meta_get, open_project};
    use tempfile::TempDir;

    type Op = Box<dyn Fn(&Connection)>;

    struct World {
        dir: TempDir,
        conn: Connection,
        group_entry: String,
        group_type: String,
        group_slot: String,
    }

    /// A project attached to a group, with its history started.
    fn world() -> World {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        seed_builtin_types(&g).unwrap();
        let group_type = list_types(&g).unwrap()[0].id.clone();
        let group_slot = list_slots(&g, &group_type).unwrap()[0].id.clone();
        let group_entry = create_entry(&g, &group_type, Some("群組人物")).unwrap().id;
        let gid = meta_get(&g, "id").unwrap().unwrap();
        drop(g);
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();
        start(&conn).unwrap();
        World { dir, conn, group_entry, group_type, group_slot }
    }

    /// One command: what it changes becomes one step of its own.
    fn act<T>(conn: &Connection, f: impl FnOnce(&Connection) -> T) -> T {
        conn.execute("UPDATE undo_state SET ended_at = 0", []).unwrap();
        let out = f(conn);
        close_step(conn, now_ms()).unwrap();
        out
    }

    /// Every tracked row as text, without the columns undo leaves alone. Mentions compare without their ids.
    fn dump(conn: &Connection) -> Vec<String> {
        let mut out = Vec::new();
        let mut read = |table: &str, columns: Vec<String>| {
            let list = columns.iter().map(|c| format!("quote(\"{c}\")")).collect::<Vec<_>>().join(" || ',' || ");
            let mut stmt = conn.prepare(&format!("SELECT '{table}:' || {list} FROM main.{table} ORDER BY 1")).unwrap();
            let rows = stmt.query_map([], |r| r.get::<_, String>(0)).unwrap();
            out.extend(rows.map(|r| r.unwrap()));
        };
        for t in TRACKED {
            let columns = table_columns(conn, t.table).unwrap().into_iter().map(|(c, _)| c).filter(|c| c != "updated_at").collect();
            read(t.table, columns);
        }
        read("mentions", ["scene_id", "entry_id", "alias_id", "position"].map(String::from).to_vec());
        out
    }

    fn undo(conn: &Connection) -> Undone {
        run(conn, false).unwrap().expect("a step to undo")
    }

    fn redo(conn: &Connection) -> Undone {
        run(conn, true).unwrap().expect("a step to redo")
    }

    fn day(day: i64) -> EventDate {
        EventDate { year: 1921, month: Some(10), day: Some(day), hour: Some(0) }
    }

    fn event(title: &str, lane: Option<&str>, from: i64, to: i64) -> EventInput {
        EventInput {
            title: title.into(),
            lane_id: lane.map(String::from),
            ruleset_id: Some("gregorian".into()),
            start: Some(day(from)),
            end: Some(day(to)),
            precision: Some(Precision::Hour),
            scene_id: None,
            image: None,
        }
    }

    fn write_scene(conn: &Connection, scene: &str, text: &str) {
        let body = serde_json::json!({ "v": 1, "text": text }).to_string();
        let count = text.chars().count() as i64;
        set_body(conn, scene, Some(&body), count, count, Policy::default(), now_ms()).unwrap();
        write_mentions(conn, scene, &mention_rows(text)).unwrap();
    }

    fn ruleset(name: &str, months: i64) -> RulesetInput {
        RulesetInput {
            name: name.into(),
            hours_per_day: 28,
            minutes_per_hour: 50,
            months: (0..months).map(|i| Month { name: format!("月{i}"), days: 30 }).collect(),
            offset_hours: 5,
        }
    }

    /// Runs `ops` as one step each, then walks the whole history back and forth twice.
    fn walk(conn: &Connection, ops: Vec<(&str, Op)>) {
        let mut states = vec![dump(conn)];
        let mut names = Vec::new();
        for (name, op) in ops {
            act(conn, |c| op(c));
            let now = dump(conn);
            assert_ne!(&now, states.last().unwrap(), "{name} changed nothing");
            states.push(now);
            names.push(name);
        }
        for _ in 0..2 {
            for i in (0..names.len()).rev() {
                undo(conn);
                assert_eq!(dump(conn), states[i], "undo {}", names[i]);
            }
            assert_eq!(run(conn, false).unwrap(), None);
            for i in 0..names.len() {
                redo(conn);
                assert_eq!(dump(conn), states[i + 1], "redo {}", names[i]);
            }
            assert_eq!(run(conn, true).unwrap(), None);
        }
    }

    fn id_of(conn: &Connection, sql: &str) -> String {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn library_actions_go_back_and_forth() {
        let w = world();
        let (ge, gt, gs) = (w.group_entry.clone(), w.group_type.clone(), w.group_slot.clone());
        let (ge2, gt2) = (ge.clone(), gt.clone());
        let entry = |name: &str| format!("SELECT id FROM entries WHERE name = '{name}'");
        let (ann, bob) = (entry("安"), entry("波"));
        let (a1, a2, a3, a4, a5) = (ann.clone(), ann.clone(), ann.clone(), ann.clone(), ann.clone());
        let (b1, b2) = (bob.clone(), bob.clone());
        walk(
            &w.conn,
            vec![
                ("new type", Box::new(|c| drop(create_type(c, "專案類型", "#aa3377", "circle").unwrap()))),
                ("new slot", Box::new(|c| {
                    let t = id_of(c, "SELECT id FROM entry_types WHERE name = '專案類型'");
                    create_slot(c, &t, "關聯", SlotKind::Relation, false, true, Some(r#"{"multiple":true}"#)).unwrap();
                })),
                ("rename type", Box::new(|c| {
                    let t = id_of(c, "SELECT id FROM entry_types WHERE name = '專案類型'");
                    update_type(c, &t, "改名類型", "#aa3377", "hexagon").unwrap();
                })),
                ("new entry", Box::new(|c| {
                    let t = id_of(c, "SELECT id FROM entry_types WHERE name = '改名類型'");
                    create_entry(c, &t, Some("安")).unwrap();
                })),
                ("second entry", Box::new(move |c| drop(create_entry(c, &gt2, Some("波")).unwrap()))),
                ("value", Box::new(move |c| {
                    let slot = id_of(c, "SELECT id FROM slots WHERE name = '關聯'");
                    let held = serde_json::json!([id_of(c, &b1), "x"]).to_string();
                    set_value(c, &id_of(c, &a1), &slot, &held).unwrap();
                })),
                ("rename entry", Box::new(move |c| drop(set_entry_name(c, &id_of(c, &b2), "波（新）").unwrap()))),
                ("relation", Box::new(move |c| {
                    let other = id_of(c, "SELECT id FROM entries WHERE name = '波（新）'");
                    create_relation(c, &id_of(c, &a2), &other, "同伴").unwrap();
                })),
                ("alias", Box::new(|c| {
                    let r = id_of(c, "SELECT id FROM relations");
                    add_relation_alias_side(c, &r, "target", "老'波").unwrap();
                })),
                ("two-way", Box::new(move |c| {
                    let r = id_of(c, "SELECT id FROM relations");
                    let _ = &a3;
                    set_relation_bidirectional(c, &r, true).unwrap();
                })),
                ("name override", Box::new(move |c| drop(set_name_override(c, &ge, "覆寫名").unwrap()))),
                ("value override", Box::new(move |c| set_override(c, &ge2, &gs, "\"覆寫值\"").unwrap())),
                ("project slot", Box::new(move |c| drop(create_project_slot(c, &gt, "專案欄位", SlotKind::Text, false, false, None).unwrap()))),
                ("delete relation", Box::new(|c| delete_relation(c, &id_of(c, "SELECT id FROM relations")).unwrap())),
                ("delete held entry", Box::new(|c| delete_entry(c, &id_of(c, "SELECT id FROM entries WHERE name = '波（新）'")).unwrap())),
                ("delete entry", Box::new(move |c| { let _ = &a5; delete_entry(c, &id_of(c, &a4)).unwrap() })),
                ("delete type", Box::new(|c| delete_type(c, &id_of(c, "SELECT id FROM entry_types WHERE name = '改名類型'")).unwrap())),
            ],
        );
    }

    #[test]
    fn timeline_actions_go_back_and_forth() {
        let w = world();
        let lane = "SELECT id FROM lanes WHERE name = '主線'";
        let first = "SELECT id FROM entries WHERE name LIKE '到港%'";
        walk(
            &w.conn,
            vec![
                ("lane", Box::new(move |c| drop(create_lane(c, "主線", "circle", None, "gregorian").unwrap()))),
                ("lane 2", Box::new(|c| drop(create_lane(c, "支線", "diamond", Some("#112233"), "gregorian").unwrap()))),
                ("reorder lanes", Box::new(move |c| {
                    let (a, b) = (id_of(c, lane), id_of(c, "SELECT id FROM lanes WHERE name = '支線'"));
                    reorder_lanes(c, &[&b, &a]).unwrap();
                })),
                ("event", Box::new(move |c| drop(create_event(c, &event("到港", Some(&id_of(c, lane)), 1, 2)).unwrap()))),
                ("event 2", Box::new(move |c| drop(create_event(c, &event("離港", None, 2, 3)).unwrap()))),
                ("link", Box::new(move |c| {
                    let b = id_of(c, "SELECT id FROM entries WHERE name = '離港'");
                    create_link(c, &id_of(c, first), Side::End, &b, Side::Start).unwrap();
                })),
                ("move event and what it pulls", Box::new(move |c| {
                    let lane = id_of(c, lane);
                    let moved = update_event(c, &id_of(c, first), &event("到港（改）", Some(&lane), 11, 12)).unwrap();
                    assert_eq!(moved.moved.len(), 1);
                })),
                ("calendar", Box::new(|c| drop(create_ruleset(c, &ruleset("灰港曆", 10)).unwrap()))),
                ("calendar edit", Box::new(|c| {
                    let id = id_of(c, "SELECT id FROM calendar_rulesets");
                    update_ruleset(c, &id, &ruleset("灰港曆", 13)).unwrap();
                })),
                ("calendar delete", Box::new(|c| delete_ruleset(c, &id_of(c, "SELECT id FROM calendar_rulesets")).unwrap())),
                ("delete event", Box::new(move |c| delete_event(c, &id_of(c, first)).unwrap())),
                ("delete lane", Box::new(|c| delete_lane(c, &id_of(c, "SELECT id FROM lanes WHERE name = '支線'")).unwrap())),
            ],
        );
    }

    /// Volume > chapter > two scenes with text, mentions and snapshots. Returns (volume, chapter, scene).
    fn book(w: &World) -> (String, String, String, String) {
        let c = &w.conn;
        let who = act(c, |c| create_entry(c, &w.group_type, Some("林默")).unwrap()).id;
        let volume = act(c, |c| create_node(c, None, NodeKind::Volume, "卷").unwrap()).id;
        let chapter = act(c, |c| create_node(c, Some(&volume), NodeKind::Chapter, "章").unwrap()).id;
        let scene = act(c, |c| create_node(c, Some(&chapter), NodeKind::Scene, "場").unwrap()).id;
        act(c, |c| write_scene(c, &scene, &format!("開頭\u{E000}e:{who}\u{E001}結尾")));
        (volume, chapter, scene, who)
    }

    #[test]
    fn deleting_a_volume_brings_back_its_text_mentions_and_snapshots() {
        let w = world();
        let (volume, chapter, scene, _) = book(&w);
        let before = dump(&w.conn);
        assert!(before.iter().any(|l| l.starts_with("mentions:")) && before.iter().any(|l| l.starts_with("scene_snapshots:")));
        act(&w.conn, |c| delete_node(c, &volume).unwrap());
        let gone = dump(&w.conn);
        let done = undo(&w.conn);
        assert_eq!((done.table.as_str(), done.op.as_str()), ("manuscript_nodes", "delete"));
        assert_eq!(dump(&w.conn), before);
        redo(&w.conn);
        assert_eq!(dump(&w.conn), gone);
        undo(&w.conn);
        act(&w.conn, |c| rename_node(c, &chapter, "新章名").unwrap());
        let second = act(&w.conn, |c| create_node(c, Some(&volume), NodeKind::Chapter, "章二").unwrap()).id;
        let renamed = dump(&w.conn);
        act(&w.conn, |c| move_node(c, &scene, Some(&second), 0).unwrap());
        undo(&w.conn);
        assert_eq!(dump(&w.conn), renamed);
    }

    #[test]
    fn typing_is_not_a_step_and_undo_never_touches_text() {
        let w = world();
        let (_, _, scene, _) = book(&w);
        act(&w.conn, |c| rename_node(c, &scene, "改名").unwrap());
        act(&w.conn, |c| write_scene(c, &scene, "後來打的字"));
        let done = undo(&w.conn);
        assert_eq!((done.table.as_str(), done.op.as_str(), done.name.as_deref()), ("manuscript_nodes", "update", Some("改名")));
        let (title, body): (String, String) = w
            .conn
            .query_row("SELECT title, body_json FROM manuscript_nodes WHERE id = ?1", [&scene], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!(title, "場");
        assert!(body.contains("後來打的字"));
    }

    #[test]
    fn undoing_a_new_scene_is_refused_once_it_has_text_and_older_steps_still_work() {
        let w = world();
        let (_, _, scene, who) = book(&w);
        let blocked = |r: Result<Option<Undone>>| matches!(r, Err(DbError::Invalid(m)) if m.contains("請直接刪除"));
        // The scene, then the chapter and the volume that hold it.
        for _ in 0..3 {
            assert!(blocked(run(&w.conn, false)));
        }
        let body: String = w.conn.query_row("SELECT body_json FROM manuscript_nodes WHERE id = ?1", [&scene], |r| r.get(0)).unwrap();
        assert!(body.contains("開頭"));
        assert_eq!(undo(&w.conn).table, "entries");
        assert_eq!(id_of(&w.conn, &format!("SELECT count(*) || '' FROM entries WHERE id = '{who}'")), "0");
        assert_eq!(run(&w.conn, false).unwrap(), None);
    }

    #[test]
    fn an_empty_new_scene_can_be_undone() {
        let w = world();
        let chapter = act(&w.conn, |c| create_node(c, None, NodeKind::Chapter, "章").unwrap()).id;
        let before = dump(&w.conn);
        act(&w.conn, |c| create_node(c, Some(&chapter), NodeKind::Scene, "場").unwrap());
        let done = undo(&w.conn);
        assert_eq!((done.op.as_str(), done.name.as_deref()), ("insert", Some("場")));
        assert_eq!(dump(&w.conn), before);
        assert_eq!(redo(&w.conn).op, "insert");
    }

    #[test]
    fn mentions_follow_an_entry_that_goes_and_returns_even_after_more_typing() {
        let w = world();
        let (_, _, scene, who) = book(&w);
        let mentions = |c: &Connection| -> i64 {
            c.query_row("SELECT count(*) FROM mentions WHERE entry_id = ?1", [&who], |r| r.get(0)).unwrap()
        };
        act(&w.conn, |c| delete_entry(c, &who).unwrap());
        assert_eq!(mentions(&w.conn), 0);
        act(&w.conn, |c| write_scene(c, &scene, &format!("前面多打了字\u{E000}e:{who}\u{E001}")));
        undo(&w.conn);
        assert_eq!(mentions(&w.conn), 1);
        let position: i64 = w.conn.query_row("SELECT position FROM mentions", [], |r| r.get(0)).unwrap();
        assert_eq!(position, 6);
        redo(&w.conn);
        assert_eq!(mentions(&w.conn), 0);
    }

    #[test]
    fn an_entry_returns_to_its_place_in_the_graph_and_dragging_is_no_step() {
        use crate::db::graph::{GraphPosition, positions_all, positions_clear, positions_set};
        let w = world();
        let c = &w.conn;
        let e = act(c, |c| create_entry(c, &w.group_type, Some("安")).unwrap()).id;
        let place = |id: &str| GraphPosition { entry_id: id.into(), x: 12.5, y: -3.0, pinned: false };
        act(c, |c| positions_set(c, &[place(&e), place(&w.group_entry)]).unwrap());
        let before = positions_all(c).unwrap();
        for _ in 0..2 {
            act(c, |c| delete_entry(c, &e).unwrap());
            assert_eq!(positions_all(c).unwrap().len(), 1);
            assert_eq!(undo(c).table, "entries");
            assert_eq!(positions_all(c).unwrap(), before);
            redo(c);
            undo(c);
            assert_eq!(positions_all(c).unwrap(), before);
        }
        act(c, |c| positions_clear(c).unwrap());
        assert_eq!(undo(c).op, "insert");
        assert_eq!(run(c, false).unwrap(), None);
    }

    #[test]
    fn a_new_action_drops_the_redo_steps_but_typing_does_not() {
        let w = world();
        let (_, _, scene, _) = book(&w);
        act(&w.conn, |c| rename_node(c, &scene, "一").unwrap());
        undo(&w.conn);
        act(&w.conn, |c| write_scene(c, &scene, "打字"));
        assert_eq!(redo(&w.conn).name.as_deref(), Some("場"));
        undo(&w.conn);
        act(&w.conn, |c| rename_node(c, &scene, "二").unwrap());
        assert_eq!(run(&w.conn, true).unwrap(), None);
    }

    #[test]
    fn commands_in_quick_succession_on_one_page_are_one_step() {
        let w = world();
        let c = &w.conn;
        let quick = |name: &str| {
            create_lane(c, name, "circle", None, "gregorian").unwrap();
            close_step(c, now_ms()).unwrap();
        };
        set_page(c, "/timeline").unwrap();
        quick("甲");
        quick("乙");
        set_page(c, "/db").unwrap();
        quick("丙");
        assert_eq!(undo(c).page, "/db");
        assert_eq!(undo(c).page, "/timeline");
        assert_eq!(id_of(c, "SELECT count(*) || '' FROM lanes"), "0");
        assert_eq!(run(c, false).unwrap(), None);
        // The step after an undo stands alone, however soon it comes.
        redo(c);
        set_page(c, "/timeline").unwrap();
        quick("丁");
        undo(c);
        assert_eq!(id_of(c, "SELECT count(*) || '' FROM lanes"), "2");
    }

    #[test]
    fn a_step_that_no_longer_fits_is_dropped_and_changes_nothing() {
        let w = world();
        let c = &w.conn;
        let e = act(c, |c| create_entry(c, &w.group_type, Some("安")).unwrap());
        act(c, |c| delete_entry(c, &e.id).unwrap());
        // Something outside the history takes the id.
        c.execute_batch("DROP TRIGGER undo_entries_i").unwrap();
        c.execute(
            "INSERT INTO entries (id, type_id, created_at, updated_at, handle, handle_key) VALUES (?1, 't', 0, 0, 'x', 'x')",
            [&e.id],
        )
        .unwrap();
        let before = dump(c);
        let refused = run(c, false).unwrap_err().to_string();
        assert!(refused.contains("已略過"), "{refused}");
        assert_eq!(dump(c), before);
        assert_eq!(id_of(c, "SELECT count(*) || '' FROM undo_steps"), "1");
    }

    #[test]
    fn moving_an_entry_ends_the_history_and_moving_it_back_does_not_restore_it() {
        let w = world();
        let c = &w.conn;
        let e = act(c, |c| create_entry(c, &w.group_type, Some("安")).unwrap());
        act(c, |c| {
            let group = entry_move::open_group_for(c, &w.dir.path().join("g.db")).unwrap();
            entry_move::move_to_group(c, &group, &e.id).unwrap();
        });
        assert_eq!(run(c, false).unwrap(), None);
        act(c, |c| {
            let group = entry_move::open_group_for(c, &w.dir.path().join("g.db")).unwrap();
            entry_move::move_to_project(c, &group, &e.id).unwrap();
        });
        assert_eq!(run(c, false).unwrap(), None);
        act(c, |c| create_entry(c, &w.group_type, Some("波")).unwrap());
        assert_eq!(undo(c).name.as_deref(), Some("波"));
    }

    #[test]
    fn the_history_is_capped_and_leaves_nothing_in_the_file() {
        let w = world();
        let lane = act(&w.conn, |c| create_lane(c, "軌", "circle", None, "gregorian").unwrap()).id;
        for i in 0..(MAX_STEPS + 20) {
            act(&w.conn, |c| c.execute("UPDATE lanes SET name = ?1 WHERE id = ?2", params![format!("軌{i}"), lane]).unwrap());
        }
        assert_eq!(w.conn.query_row("SELECT count(*) FROM undo_steps", [], |r| r.get::<_, i64>(0)).unwrap(), MAX_STEPS);
        let path = w.dir.path().join("p.db");
        drop(w.conn);
        let (conn, _) = open_project(&path).unwrap();
        let left: i64 = conn.query_row("SELECT count(*) FROM main.sqlite_master WHERE name LIKE 'undo_%'", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0);
        assert_eq!(run(&conn, false).unwrap(), None);
    }

    /// A table added later must be tracked or listed here on purpose.
    #[test]
    fn every_project_table_is_tracked_or_left_out_on_purpose() {
        const LEFT_OUT: [&str; 5] = ["meta", "mentions", "graph_settings", "entry_moves", "undo"];
        let w = world();
        let mut stmt = w.conn.prepare("SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").unwrap();
        for name in stmt.query_map([], |r| r.get::<_, String>(0)).unwrap().map(|r| r.unwrap()) {
            let known = TRACKED.iter().any(|t| t.table == name) || LEFT_OUT.contains(&name.as_str());
            assert!(known, "decide whether undo covers the table {name}");
        }
    }
}
