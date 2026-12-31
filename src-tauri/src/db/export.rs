//! CSV export of a project's entries and the aliases they get from relations.

use rusqlite::Connection;
use serde::Deserialize;

use super::Result;
use super::effective_entries::{EntrySource, list_effective_entries};
use super::effective_types::list_effective_types;
use super::relations::list_derived_aliases;

/// Column titles and source words, in the interface language the window uses.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvLabels {
    pub handle: String,
    pub name: String,
    pub entry_type: String,
    pub source: String,
    pub alias_key: String,
    pub alias: String,
    pub own: String,
    pub group: String,
}

/// One row per alias value, and one row with empty alias columns for an entry with none. A relation with
/// its aliases turned off gives none, as everywhere else.
/// Entries come in type order, then as the database lists them. Inherited entries say `group`.
/// UTF-8 with a byte order mark and CRLF line ends, so spreadsheet programs read it as UTF-8.
pub fn entries_csv(conn: &Connection, labels: &CsvLabels) -> Result<String> {
    let mut out = String::from("\u{feff}");
    push_row(
        &mut out,
        [&labels.handle, &labels.name, &labels.entry_type, &labels.source, &labels.alias_key, &labels.alias],
    );
    let types = list_effective_types(conn)?;
    let mut entries = list_effective_entries(conn, None)?;
    let order = |type_id: &str| types.iter().position(|t| t.entry_type.id == type_id).unwrap_or(usize::MAX);
    entries.sort_by_key(|e| order(&e.type_id));
    for entry in &entries {
        let type_name = types
            .iter()
            .find(|t| t.entry_type.id == entry.type_id)
            .map_or("", |t| t.entry_type.name.as_str());
        let source = if entry.source == EntrySource::Own { &labels.own } else { &labels.group };
        let head = [entry.handle.as_str(), entry.name.as_str(), type_name, source.as_str()];
        let mut wrote = false;
        for alias in list_derived_aliases(conn, &entry.id)?.into_iter().filter(|a| a.aliases_enabled) {
            for value in &alias.values {
                push_row(&mut out, [head[0], head[1], head[2], head[3], &alias.key, &value.text]);
                wrote = true;
            }
        }
        if !wrote {
            push_row(&mut out, [head[0], head[1], head[2], head[3], "", ""]);
        }
    }
    Ok(out)
}

fn push_row<const N: usize>(out: &mut String, fields: [&str; N]) {
    let cells: Vec<String> = fields.iter().map(|f| cell(f)).collect();
    out.push_str(&cells.join(","));
    out.push_str("\r\n");
}

/// RFC 4180: a field with a comma, a quote or a line break is quoted, its quotes doubled. A field that a spreadsheet
/// would read as a formula gets a leading `'` first, so it opens as the text it is (CSV injection).
fn cell(field: &str) -> String {
    let field = if field.starts_with(['=', '+', '-', '@', '\t', '\r']) { format!("'{field}") } else { field.to_string() };
    if field.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", field.replace('"', "\"\""))
    } else {
        field
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::create_entry;
    use crate::db::relations::{add_relation_alias_side, create_relation, set_relation_aliases_enabled};
    use crate::db::types::create_type;
    use crate::db::{create_group, create_project, meta_get, open_project};

    fn labels() -> CsvLabels {
        CsvLabels {
            handle: "代號".into(),
            name: "名稱".into(),
            entry_type: "類型".into(),
            source: "來源".into(),
            alias_key: "別名鍵".into(),
            alias: "別名".into(),
            own: "本專案".into(),
            group: "群組".into(),
        }
    }

    fn lines(csv: &str) -> Vec<&str> {
        csv.strip_prefix('\u{feff}').unwrap().split("\r\n").filter(|l| !l.is_empty()).collect()
    }

    #[test]
    fn lists_each_alias_value_on_its_own_row_and_entries_without_aliases_once() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let person = create_type(&conn, "角色", "entity-character", "circle").unwrap();
        let ann = create_entry(&conn, &person.id, Some("林默")).unwrap();
        let bob = create_entry(&conn, &person.id, Some("沈舟")).unwrap();
        let rel = create_relation(&conn, &ann.id, &bob.id, "師徒").unwrap();
        add_relation_alias_side(&conn, &rel.id, "target", "師父").unwrap();
        add_relation_alias_side(&conn, &rel.id, "target", "老師").unwrap();

        let csv = entries_csv(&conn, &labels()).unwrap();
        let rows = lines(&csv);
        assert_eq!(rows[0], "代號,名稱,類型,來源,別名鍵,別名");
        assert!(rows.contains(&format!("{},林默,角色,本專案,,", ann.handle).as_str()));
        let bob_rows: Vec<_> = rows.iter().filter(|r| r.starts_with(&format!("{},", bob.handle))).collect();
        assert_eq!(bob_rows.len(), 2, "{rows:?}");
        assert!(bob_rows.iter().all(|r| r.contains(&format!("師徒:{}", ann.handle))));
        assert!(bob_rows.iter().any(|r| r.ends_with(",師父")) && bob_rows.iter().any(|r| r.ends_with(",老師")));

        set_relation_aliases_enabled(&conn, &bob.id, &rel.id, false).unwrap();
        let rows_off = entries_csv(&conn, &labels()).unwrap();
        assert!(lines(&rows_off).contains(&format!("{},沈舟,角色,本專案,,", bob.handle).as_str()), "{rows_off}");
    }

    #[test]
    fn quotes_fields_with_commas_quotes_or_line_breaks() {
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let kind = create_type(&conn, "物品", "entity-item", "triangle").unwrap();
        create_entry(&conn, &kind.id, Some("刀,\"雪\"")).unwrap();
        let csv = entries_csv(&conn, &labels()).unwrap();
        assert!(lines(&csv)[1].contains(",\"刀,\"\"雪\"\"\",物品,"), "{csv}");
    }

    #[test]
    fn prefixes_cells_a_spreadsheet_would_read_as_formulas() {
        for (field, want) in [("=1+1", "'=1+1"), ("+886", "'+886"), ("-負號", "'-負號"), ("@at", "'@at"), ("\tx", "'\tx"), ("=a,b", "\"'=a,b\"")] {
            assert_eq!(cell(field), want, "{field:?}");
        }
        assert_eq!(cell("a=1"), "a=1");
        let dir = tempfile::tempdir().unwrap();
        let conn = create_project(&dir.path().join("p.db"), "P", None).unwrap();
        let kind = create_type(&conn, "物品", "entity-item", "triangle").unwrap();
        create_entry(&conn, &kind.id, Some("=HYPERLINK(\"x\")")).unwrap();
        let csv = entries_csv(&conn, &labels()).unwrap();
        assert!(lines(&csv)[1].contains(",\"'=HYPERLINK(\"\"x\"\")\",物品,"), "{csv}");
    }

    #[test]
    fn marks_entries_inherited_from_the_group() {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("g.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let place = create_type(&g, "地點", "entity-item", "triangle").unwrap();
        create_entry(&g, &place.id, Some("灰港")).unwrap();
        drop(g);
        let ppath = dir.path().join("p.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();

        let csv = entries_csv(&conn, &labels()).unwrap();
        assert!(lines(&csv).iter().any(|r| r.contains(",灰港,地點,群組,")), "{csv}");
    }
}
