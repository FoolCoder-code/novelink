//! The user's own background picture: one copy beside `app.db`, so the original may move or go.

use std::path::Path;

use tauri::ipc::Response;

use crate::db::DbError;
use crate::ipc_error::IpcError;

use super::registry_path;

const FILE_NAME: &str = "background";
/// Large enough for a photo or an 8K wallpaper.
const MAX_BYTES: u64 = 40 * 1024 * 1024;

fn failed(e: std::io::Error) -> IpcError {
    DbError::Invalid(format!("背景圖片：{e}")).into()
}

/// PNG, JPEG or WebP, told by the first bytes and not by the file name.
fn is_picture(bytes: &[u8]) -> bool {
    bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        || bytes.starts_with(b"\xff\xd8\xff")
        || (bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"))
}

pub fn background_set_impl(dir: &Path, source: &Path) -> Result<(), IpcError> {
    if std::fs::metadata(source).map_err(failed)?.len() > MAX_BYTES {
        return Err(DbError::Invalid("背景圖片超過 40 MB".into()).into());
    }
    let bytes = std::fs::read(source).map_err(failed)?;
    if !is_picture(&bytes) {
        return Err(DbError::Invalid("背景圖片只支援 PNG、JPEG 與 WebP".into()).into());
    }
    std::fs::create_dir_all(dir).map_err(failed)?;
    // The old picture stays until the new one is complete.
    let part = dir.join(format!("{FILE_NAME}.part"));
    std::fs::write(&part, bytes).map_err(failed)?;
    std::fs::rename(&part, dir.join(FILE_NAME)).map_err(failed)
}

/// The bytes of the picture. Empty when none is set.
pub fn background_get_impl(dir: &Path) -> Result<Vec<u8>, IpcError> {
    match std::fs::read(dir.join(FILE_NAME)) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        read => read.map_err(failed),
    }
}

pub fn background_clear_impl(dir: &Path) -> Result<(), IpcError> {
    match std::fs::remove_file(dir.join(FILE_NAME)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(failed(e)),
        _ => Ok(()),
    }
}

fn folder(app: &tauri::AppHandle) -> Result<std::path::PathBuf, IpcError> {
    Ok(registry_path(app)?.with_file_name(""))
}

#[tauri::command(async)]
pub fn background_set(app: tauri::AppHandle, path: String) -> Result<(), IpcError> {
    background_set_impl(&folder(&app)?, Path::new(&path))
}

#[tauri::command(async)]
pub fn background_get(app: tauri::AppHandle) -> Result<Response, IpcError> {
    Ok(Response::new(background_get_impl(&folder(&app)?)?))
}

#[tauri::command(async)]
pub fn background_clear(app: tauri::AppHandle) -> Result<(), IpcError> {
    background_clear_impl(&folder(&app)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

    #[test]
    fn keeps_a_copy_that_outlives_the_original_and_can_be_replaced_and_removed() {
        let dir = TempDir::new().unwrap();
        let config = dir.path().join("config");
        assert!(background_get_impl(&config).unwrap().is_empty());

        let source = dir.path().join("a.png");
        std::fs::write(&source, PNG).unwrap();
        background_set_impl(&config, &source).unwrap();
        std::fs::remove_file(&source).unwrap();
        assert_eq!(background_get_impl(&config).unwrap(), PNG);

        std::fs::write(&source, b"\xff\xd8\xffjpeg").unwrap();
        background_set_impl(&config, &source).unwrap();
        assert_eq!(background_get_impl(&config).unwrap(), b"\xff\xd8\xffjpeg");

        background_clear_impl(&config).unwrap();
        background_clear_impl(&config).unwrap();
        assert!(background_get_impl(&config).unwrap().is_empty());
    }

    #[test]
    fn refuses_what_is_no_picture_and_keeps_the_old_one() {
        let dir = TempDir::new().unwrap();
        let source = dir.path().join("a.png");
        std::fs::write(&source, PNG).unwrap();
        background_set_impl(dir.path(), &source).unwrap();
        std::fs::write(&source, b"<svg onload=alert(1)>").unwrap();
        assert_eq!(background_set_impl(dir.path(), &source).unwrap_err().code, "invalid");
        assert!(background_set_impl(dir.path(), &dir.path().join("gone.png")).is_err());
        assert_eq!(background_get_impl(dir.path()).unwrap(), PNG);
    }

    #[test]
    fn refuses_a_file_that_is_too_large() {
        let dir = TempDir::new().unwrap();
        let source = dir.path().join("a.png");
        std::fs::File::create(&source).unwrap().set_len(MAX_BYTES + 1).unwrap();
        assert!(background_set_impl(dir.path(), &source).unwrap_err().message.contains("40 MB"));
    }
}
