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

/// One row per alias value, and one row with empty alias columns for an entry with none.
/// Entries come in type order, then as the database lists them. Inherited entries say `group`.
/// UTF-8 with a byte order mark and CRLF line ends, so spreadsheet programs read it as UTF-8.
pub fn entries_csv(conn: &Connection, labels: &CsvLabels) -> Result<String> {
    Ok(String::new())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::create_entry;
    use crate::db::relations::{add_relation_alias, create_relation};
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
        add_relation_alias(&conn, &rel.id, "師父").unwrap();
        add_relation_alias(&conn, &rel.id, "老師").unwrap();

        let csv = entries_csv(&conn, &labels()).unwrap();
        let rows = lines(&csv);
        assert_eq!(rows[0], "代號,名稱,類型,來源,別名鍵,別名");
        assert!(rows.contains(&format!("{},林默,角色,本專案,,", ann.handle).as_str()));
        let bob_rows: Vec<_> = rows.iter().filter(|r| r.starts_with(&format!("{},", bob.handle))).collect();
        assert_eq!(bob_rows.len(), 2, "{rows:?}");
        assert!(bob_rows.iter().all(|r| r.contains(&format!("師徒:{}", ann.handle))));
        assert!(bob_rows.iter().any(|r| r.ends_with(",師父")) && bob_rows.iter().any(|r| r.ends_with(",老師")));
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
