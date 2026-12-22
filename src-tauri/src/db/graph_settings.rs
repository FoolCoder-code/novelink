//! Graph view settings, one row per group (`filters`, `display`, `forces`) in each file.
//! Settings never inherit between files. A missing row reads as the defaults.

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Map, Value};

use super::open::{DbError, Result};
use super::tx::begin_write;

const MAX_LIST: usize = 1000;
const MAX_TEXT: usize = 200;
const MAX_RARE: i64 = 10_000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Filters {
    pub show_orphans: bool,
    pub type_ids: Vec<String>,
    pub relation_kinds: Vec<String>,
    pub search: String,
    #[serde(default, deserialize_with = "bool_or_false")]
    pub show_alias_off: bool,
    /// Shows only entries of this type, and what the selected entry is related to.
    #[serde(default)]
    pub main_type_id: Option<String>,
    /// Hides relation kinds that are used less often than a minimum.
    #[serde(default)]
    pub rare_kinds: RareKinds,
    /// The minimum of `RareKinds::Fixed`.
    #[serde(default = "default_rare_min")]
    pub rare_min: i64,
    /// Percent of the kinds, the most used first, that `RareKinds::Top` shows.
    #[serde(default = "default_rare_top")]
    pub rare_top: i64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RareKinds {
    #[default]
    Off,
    /// The minimum follows from how the relations are spread over their kinds.
    Auto,
    Fixed,
    Top,
}

fn default_rare_min() -> i64 {
    3
}

fn default_rare_top() -> i64 {
    50
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Display {
    pub arrows: bool,
    pub edge_labels: bool,
    pub label_fade_threshold: f64,
    pub node_size: f64,
    pub link_width: f64,
    pub show_images: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Forces {
    pub center_strength: f64,
    pub repel_strength: f64,
    pub link_strength: f64,
    pub link_distance: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphSettings {
    pub filters: Filters,
    pub display: Display,
    pub forces: Forces,
}

/// A partial update. Each group takes only the fields it names.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GraphSettingsPatch {
    pub filters: Option<Map<String, Value>>,
    pub display: Option<Map<String, Value>>,
    pub forces: Option<Map<String, Value>>,
}

impl Default for Filters {
    fn default() -> Self {
        Self {
            show_orphans: true,
            type_ids: Vec::new(),
            relation_kinds: Vec::new(),
            search: String::new(),
            show_alias_off: false,
            main_type_id: None,
            rare_kinds: RareKinds::Off,
            rare_min: default_rare_min(),
            rare_top: default_rare_top(),
        }
    }
}

impl Default for Display {
    fn default() -> Self {
        Self {
            arrows: true,
            edge_labels: true,
            label_fade_threshold: 0.5,
            node_size: 1.0,
            link_width: 1.0,
            show_images: false,
        }
    }
}

impl Default for Forces {
    fn default() -> Self {
        Self {
            center_strength: 0.52,
            repel_strength: 10.0,
            link_strength: 1.0,
            link_distance: 250.0,
        }
    }
}

impl Default for GraphSettings {
    fn default() -> Self {
        Self {
            filters: Filters::default(),
            display: Display::default(),
            forces: Forces::default(),
        }
    }
}

/// A stored non-boolean reads as false, so one bad flag does not drop the other filters.
fn bool_or_false<'de, D: serde::Deserializer<'de>>(de: D) -> std::result::Result<bool, D::Error> {
    Ok(Value::deserialize(de)?.as_bool().unwrap_or(false))
}

fn invalid(what: &str, reason: impl std::fmt::Display) -> DbError {
    DbError::Invalid(format!("graph {what}: {reason}"))
}

fn in_range(what: &str, value: f64, min: f64, max: f64) -> Result<()> {
    if (min..=max).contains(&value) {
        Ok(())
    } else {
        Err(invalid(what, format!("{value} is outside {min}..={max}")))
    }
}

impl Filters {
    fn check(&self) -> Result<()> {
        let lists = [
            ("typeIds", &self.type_ids),
            ("relationKinds", &self.relation_kinds),
        ];
        for (name, items) in lists {
            if items.len() > MAX_LIST || items.iter().any(|s| s.chars().count() > MAX_TEXT) {
                return Err(invalid(name, "too many or too long entries"));
            }
        }
        if self.search.len() > MAX_TEXT {
            return Err(invalid("search", "too long"));
        }
        if self.main_type_id.as_ref().is_some_and(|id| id.len() > MAX_TEXT) {
            return Err(invalid("mainTypeId", "too long"));
        }
        if !(1..=MAX_RARE).contains(&self.rare_min) {
            return Err(invalid("rareMin", format!("{} is outside 1..={MAX_RARE}", self.rare_min)));
        }
        if !(1..=100).contains(&self.rare_top) {
            return Err(invalid("rareTop", format!("{} is outside 1..=100", self.rare_top)));
        }
        Ok(())
    }
}

impl Display {
    fn check(&self) -> Result<()> {
        in_range("labelFadeThreshold", self.label_fade_threshold, 0.0, 1.0)?;
        in_range("nodeSize", self.node_size, 0.25, 4.0)?;
        in_range("linkWidth", self.link_width, 0.25, 4.0)
    }
}

impl Forces {
    fn check(&self) -> Result<()> {
        in_range("centerStrength", self.center_strength, 0.0, 1.0)?;
        in_range("repelStrength", self.repel_strength, 0.0, 100.0)?;
        in_range("linkStrength", self.link_strength, 0.0, 10.0)?;
        in_range("linkDistance", self.link_distance, 10.0, 1000.0)
    }
}

/// Reads one group. A stored value that does not parse is an error, not a silent default.
fn read_group<T: DeserializeOwned + Default>(stored: &Option<String>, key: &str) -> Result<T> {
    match stored {
        None => Ok(T::default()),
        Some(json) => serde_json::from_str(json).map_err(|e| invalid(key, e)),
    }
}

pub fn settings_get(conn: &Connection) -> Result<GraphSettings> {
    let stored = |key: &str| -> Result<Option<String>> {
        let found = conn.query_row(
            "SELECT value FROM graph_settings WHERE key = ?1",
            [key],
            |r| r.get(0),
        );
        match found {
            Ok(v) => Ok(Some(v)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.into()),
        }
    };
    Ok(GraphSettings {
        filters: read_group(&stored("filters")?, "filters")?,
        display: read_group(&stored("display")?, "display")?,
        forces: read_group(&stored("forces")?, "forces")?,
    })
}

/// Merges `patch` into the stored groups, checks ranges, and writes in one transaction.
/// Nothing is written when any group fails. Returns the settings after the write.
pub fn settings_patch(conn: &Connection, patch: &GraphSettingsPatch) -> Result<GraphSettings> {
    let tx = begin_write(conn)?;
    let mut settings = settings_get(&tx)?;
    if let Some(p) = &patch.filters {
        settings.filters = merge(&settings.filters, p)?;
        settings.filters.check()?;
        store(&tx, "filters", &settings.filters)?;
    }
    if let Some(p) = &patch.display {
        settings.display = merge(&settings.display, p)?;
        settings.display.check()?;
        store(&tx, "display", &settings.display)?;
    }
    if let Some(p) = &patch.forces {
        settings.forces = merge(&settings.forces, p)?;
        settings.forces.check()?;
        store(&tx, "forces", &settings.forces)?;
    }
    tx.commit()?;
    Ok(settings)
}

/// Overlays the patch fields on the current group, then checks the result has known fields only.
fn merge<T: Serialize + DeserializeOwned>(current: &T, patch: &Map<String, Value>) -> Result<T> {
    let mut value = serde_json::to_value(current).map_err(|e| invalid("merge", e))?;
    if let Some(fields) = value.as_object_mut() {
        for (name, field) in patch {
            fields.insert(name.clone(), field.clone());
        }
    }
    serde_json::from_value(value).map_err(|e| invalid("patch", e))
}

fn store<T: Serialize>(tx: &Connection, key: &str, value: &T) -> Result<()> {
    let json = serde_json::to_string(value).map_err(|e| invalid(key, e))?;
    tx.execute(
        "INSERT INTO graph_settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, json],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{create_project, open_project};

    fn fixture() -> (tempfile::TempDir, Connection) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.db");
        drop(create_project(&path, "P", None).unwrap());
        (dir, open_project(&path).unwrap().0)
    }

    fn patch(json: &str) -> GraphSettingsPatch {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn fresh_file_reads_the_defaults() {
        let (_dir, conn) = fixture();
        let settings = settings_get(&conn).unwrap();
        assert_eq!(settings, GraphSettings::default());
        assert!(settings.filters.show_orphans);
        assert_eq!(settings.display.label_fade_threshold, 0.5);
        assert_eq!(settings.forces.center_strength, 0.52);
        assert_eq!(settings.forces.link_distance, 250.0);
        assert!(!settings.filters.show_alias_off);
    }

    #[test]
    fn show_alias_off_round_trips() {
        let (_dir, conn) = fixture();
        settings_patch(&conn, &patch(r#"{"filters":{"showAliasOff":true}}"#)).unwrap();
        let reopened = settings_get(&conn).unwrap();
        assert!(reopened.filters.show_alias_off);
        settings_patch(&conn, &patch(r#"{"filters":{"showAliasOff":false}}"#)).unwrap();
        assert!(!settings_get(&conn).unwrap().filters.show_alias_off);
    }

    #[test]
    fn filters_saved_before_the_flag_read_it_as_false() {
        let (_dir, conn) = fixture();
        let old = r#"{"showOrphans":false,"typeIds":["t1"],"relationKinds":[],"search":"ann"}"#;
        store_raw(&conn, "filters", old);
        let filters = settings_get(&conn).unwrap().filters;
        assert!(!filters.show_alias_off);
        assert!(!filters.show_orphans);
        assert_eq!(filters.search, "ann");
    }

    #[test]
    fn filters_saved_before_the_main_type_and_the_rare_kinds_read_the_defaults() {
        let (_dir, conn) = fixture();
        store_raw(&conn, "filters", r#"{"showOrphans":true,"typeIds":[],"relationKinds":["仇敵"],"search":"","showAliasOff":true}"#);
        let filters = settings_get(&conn).unwrap().filters;
        assert_eq!((filters.main_type_id, filters.rare_kinds, filters.rare_min), (None, RareKinds::Off, 3));
        assert_eq!(filters.relation_kinds, ["仇敵"]);
    }

    #[test]
    fn the_main_type_and_the_rare_kinds_round_trip_and_null_clears_the_type() {
        let (_dir, conn) = fixture();
        settings_patch(&conn, &patch(r#"{"filters":{"mainTypeId":"t1","rareKinds":"fixed","rareMin":5}}"#)).unwrap();
        let filters = settings_get(&conn).unwrap().filters;
        assert_eq!((filters.main_type_id.as_deref(), filters.rare_kinds, filters.rare_min), (Some("t1"), RareKinds::Fixed, 5));
        settings_patch(&conn, &patch(r#"{"filters":{"mainTypeId":null,"rareKinds":"auto"}}"#)).unwrap();
        let filters = settings_get(&conn).unwrap().filters;
        assert_eq!((filters.main_type_id, filters.rare_kinds, filters.rare_min), (None, RareKinds::Auto, 5));
        settings_patch(&conn, &patch(r#"{"filters":{"rareKinds":"top","rareTop":30}}"#)).unwrap();
        let filters = settings_get(&conn).unwrap().filters;
        assert_eq!((filters.rare_kinds, filters.rare_top), (RareKinds::Top, 30));
        for bad in [r#"{"filters":{"rareMin":0}}"#, r#"{"filters":{"rareTop":0}}"#, r#"{"filters":{"rareTop":101}}"#, r#"{"filters":{"rareKinds":"some"}}"#] {
            assert!(matches!(settings_patch(&conn, &patch(bad)), Err(DbError::Invalid(_))), "{bad}");
        }
    }

    #[test]
    fn the_longest_relation_kind_can_be_hidden() {
        let (_dir, conn) = fixture();
        let hidden = serde_json::json!({ "filters": { "relationKinds": ["很".repeat(200)] } });
        settings_patch(&conn, &serde_json::from_value(hidden).unwrap()).unwrap();
    }

    #[test]
    fn a_non_boolean_flag_reads_as_false_and_keeps_the_other_filters() {
        let (_dir, conn) = fixture();
        let bad = r#"{"showOrphans":true,"typeIds":[],"relationKinds":["隸屬"],"search":"","showAliasOff":"yes"}"#;
        store_raw(&conn, "filters", bad);
        let filters = settings_get(&conn).unwrap().filters;
        assert!(!filters.show_alias_off);
        assert_eq!(filters.relation_kinds, ["隸屬"]);
    }

    #[test]
    fn patch_merges_only_the_named_fields() {
        let (_dir, conn) = fixture();
        settings_patch(&conn, &patch(r#"{"display":{"nodeSize":2.0}}"#)).unwrap();
        let after = settings_patch(&conn, &patch(r#"{"filters":{"search":"ann"}}"#)).unwrap();
        assert_eq!(after.display.node_size, 2.0);
        assert!(after.display.arrows);
        assert_eq!(after.filters.search, "ann");
        assert!(after.filters.show_orphans);
        assert_eq!(settings_get(&conn).unwrap(), after);
    }

    #[test]
    fn patch_accepts_lists_and_booleans() {
        let (_dir, conn) = fixture();
        let after = settings_patch(
            &conn,
            &patch(
                r#"{"filters":{"showOrphans":false,"typeIds":["t1"],"relationKinds":["friend"]}}"#,
            ),
        )
        .unwrap();
        assert!(!after.filters.show_orphans);
        assert_eq!(after.filters.type_ids, ["t1"]);
        assert_eq!(after.filters.relation_kinds, ["friend"]);
    }

    #[test]
    fn unknown_fields_and_groups_are_rejected() {
        let (_dir, conn) = fixture();
        let unknown_field = settings_patch(&conn, &patch(r#"{"forces":{"gravity":1}}"#));
        assert!(matches!(unknown_field, Err(DbError::Invalid(_))));
        assert!(serde_json::from_str::<GraphSettingsPatch>(r#"{"colors":{}}"#).is_err());
        assert_eq!(settings_get(&conn).unwrap(), GraphSettings::default());
    }

    #[test]
    fn out_of_range_values_are_rejected() {
        let (_dir, conn) = fixture();
        let cases = [
            r#"{"display":{"nodeSize":0}}"#,
            r#"{"display":{"labelFadeThreshold":1.5}}"#,
            r#"{"forces":{"repelStrength":1000}}"#,
            r#"{"forces":{"centerStrength":-0.1}}"#,
            r#"{"forces":{"linkDistance":5}}"#,
            r#"{"filters":{"search":"x"}}"#,
        ];
        for (i, json) in cases.iter().enumerate() {
            let result = settings_patch(&conn, &patch(json));
            if i == cases.len() - 1 {
                assert!(result.is_ok());
            } else {
                assert!(matches!(result, Err(DbError::Invalid(_))), "{json}");
            }
        }
    }

    #[test]
    fn a_failing_group_writes_nothing() {
        let (_dir, conn) = fixture();
        let result = settings_patch(
            &conn,
            &patch(r#"{"display":{"nodeSize":2.0},"forces":{"linkStrength":99}}"#),
        );
        assert!(matches!(result, Err(DbError::Invalid(_))));
        assert_eq!(settings_get(&conn).unwrap(), GraphSettings::default());
    }

    #[test]
    fn overlong_search_and_too_many_hidden_types_are_rejected() {
        let (_dir, conn) = fixture();
        let long = "a".repeat(MAX_TEXT + 1);
        let search = format!(r#"{{"filters":{{"search":"{long}"}}}}"#);
        assert!(matches!(
            settings_patch(&conn, &patch(&search)),
            Err(DbError::Invalid(_))
        ));
        let many: Vec<String> = (0..=MAX_LIST).map(|i| i.to_string()).collect();
        let hidden = serde_json::json!({ "filters": { "typeIds": many } });
        let parsed: GraphSettingsPatch = serde_json::from_value(hidden).unwrap();
        assert!(matches!(
            settings_patch(&conn, &parsed),
            Err(DbError::Invalid(_))
        ));
    }

    fn store_raw(conn: &Connection, key: &str, json: &str) {
        conn.execute(
            "INSERT INTO graph_settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, json],
        )
        .unwrap();
    }

    #[test]
    fn a_corrupt_stored_value_is_an_error() {
        let (_dir, conn) = fixture();
        store_raw(&conn, "forces", "not json");
        assert!(matches!(settings_get(&conn), Err(DbError::Invalid(_))));
    }
}
