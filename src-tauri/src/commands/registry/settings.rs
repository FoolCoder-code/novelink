use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::db::registry;
use crate::ipc_error::IpcError;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingEntry {
    pub key: String,
    pub value_json: String,
}

#[tauri::command(async)]
pub fn settings_list(app: tauri::AppHandle) -> Result<Vec<SettingEntry>, IpcError> {
    settings_list_impl(&crate::commands::registry_path(&app)?)
}

pub fn settings_list_impl(registry: &Path) -> Result<Vec<SettingEntry>, IpcError> {
    let rows = registry::list_settings(&registry::open_registry(registry)?)?;
    Ok(rows
        .into_iter()
        .map(|(key, value_json)| SettingEntry { key, value_json })
        .collect())
}

#[tauri::command(async)]
pub fn setting_get(app: tauri::AppHandle, key: String) -> Result<Option<String>, IpcError> {
    setting_get_impl(&crate::commands::registry_path(&app)?, &key)
}

pub fn setting_get_impl(registry: &Path, key: &str) -> Result<Option<String>, IpcError> {
    Ok(registry::get_setting(
        &registry::open_registry(registry)?,
        key,
    )?)
}

#[tauri::command(async)]
pub fn setting_set(app: tauri::AppHandle, key: String, value_json: String) -> Result<(), IpcError> {
    setting_set_impl(&crate::commands::registry_path(&app)?, &key, &value_json)
}

pub fn setting_set_impl(registry: &Path, key: &str, value_json: &str) -> Result<(), IpcError> {
    Ok(registry::set_setting(
        &registry::open_registry(registry)?,
        key,
        value_json,
    )?)
}

#[tauri::command(async)]
pub fn setting_delete(app: tauri::AppHandle, key: String) -> Result<(), IpcError> {
    setting_delete_impl(&crate::commands::registry_path(&app)?, &key)
}

pub fn setting_delete_impl(registry: &Path, key: &str) -> Result<(), IpcError> {
    Ok(registry::delete_setting(
        &registry::open_registry(registry)?,
        key,
    )?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::registry::test_support::*;

    #[test]
    fn settings_round_trip_list_and_delete() {
        let dir = tempfile::tempdir().unwrap();
        let reg = registry_at(dir.path());
        setting_set_impl(&reg, "theme", "\"dark\"").unwrap();
        setting_set_impl(&reg, "theme", "{\"v\":2}").unwrap();
        setting_set_impl(&reg, "a", "1").unwrap();
        assert_eq!(
            setting_get_impl(&reg, "theme").unwrap().as_deref(),
            Some("{\"v\":2}")
        );
        let entries = settings_list_impl(&reg).unwrap();
        assert_eq!(
            entries,
            [
                SettingEntry {
                    key: "a".into(),
                    value_json: "1".into()
                },
                SettingEntry {
                    key: "theme".into(),
                    value_json: "{\"v\":2}".into()
                },
            ]
        );
        setting_delete_impl(&reg, "theme").unwrap();
        assert_eq!(setting_get_impl(&reg, "theme").unwrap(), None);
        assert_eq!(
            setting_delete_impl(&reg, "theme").unwrap_err().code,
            "notFound"
        );
    }

    #[test]
    fn setting_rejects_invalid_json_and_unknown_key_is_none() {
        let dir = tempfile::tempdir().unwrap();
        let reg = registry_at(dir.path());
        assert_eq!(
            setting_set_impl(&reg, "k", "{oops").unwrap_err().code,
            "invalid"
        );
        assert_eq!(setting_get_impl(&reg, "k").unwrap(), None);
        assert_eq!(setting_get_impl(&reg, "unknown").unwrap(), None);
    }
}
