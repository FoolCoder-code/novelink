//! Editor commands that reach the web view itself.

use crate::ipc_error::IpcError;

/// A BCP 47 tag such as `en-US` as the dictionary name enchant uses, `en_US`.
fn dictionary_name(tag: &str) -> String {
    tag.replace('-', "_")
}

/// The dictionary of the system locale, from `LANG` such as `zh_TW.UTF-8`; `en_US` without one.
fn system_dictionary(lang: Option<&str>) -> String {
    match lang.map(|l| l.split(['.', '@']).next().unwrap_or_default()) {
        Some(name) if !name.is_empty() && name != "C" && name != "POSIX" => name.to_string(),
        _ => "en_US".to_string(),
    }
}

/// Turns spell checking on or off for the window's web view, in `language` or the system's.
/// WebKitGTK starts with it off for the whole view, so the `spellcheck` attribute alone does nothing on
/// Linux. Elsewhere the attribute is enough and this does nothing.
#[tauri::command(async)]
pub fn editor_spellcheck_set(
    webview: tauri::Webview,
    enabled: bool,
    language: Option<String>,
) -> Result<(), IpcError> {
    // A language that is not set falls back to the system's, so an earlier choice does not linger.
    let dictionary = language
        .as_deref()
        .map(dictionary_name)
        .unwrap_or_else(|| system_dictionary(std::env::var("LANG").ok().as_deref()));
    #[cfg(target_os = "linux")]
    webview
        .with_webview(move |platform| {
            use webkit2gtk::{WebContextExt, WebViewExt};
            if let Some(context) = platform.inner().context() {
                context.set_spell_checking_enabled(enabled);
                context.set_spell_checking_languages(&[dictionary.as_str()]);
            }
        })
        .map_err(|e| IpcError { code: "invalid".into(), message: format!("spell check: {e}") })?;
    #[cfg(not(target_os = "linux"))]
    let _ = (webview, enabled, dictionary);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_language_tag_becomes_a_dictionary_name() {
        assert_eq!(dictionary_name("en-US"), "en_US");
        assert_eq!(dictionary_name("zh-TW"), "zh_TW");
        assert_eq!(dictionary_name("en"), "en");
    }

    #[test]
    fn without_a_language_the_system_locale_gives_the_dictionary() {
        assert_eq!(system_dictionary(Some("zh_TW.UTF-8")), "zh_TW");
        assert_eq!(system_dictionary(Some("de_DE@euro")), "de_DE");
        assert_eq!(system_dictionary(Some("C")), "en_US");
        assert_eq!(system_dictionary(None), "en_US");
    }
}
