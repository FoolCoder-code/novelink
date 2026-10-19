//! Entry handles and alias keys: sanitizing, validation and key normalization. Pure functions.

use unicode_normalization::UnicodeNormalization;
use unicode_segmentation::UnicodeSegmentation;

use super::open::{DbError, Result};

pub const MAX_HANDLE_GRAPHEMES: usize = 40;
pub const MAX_KEY_GRAPHEMES: usize = 20;
pub const HANDLE_IN_USE: &str = "代號已被使用 Handle already in use";
pub const KEY_IN_USE: &str = "鍵已被使用 Key already in use";

/// Reserved for the future @ syntax. Half-width first, then the full-width forms.
const FORBIDDEN: &[char] = &[
    '@', '.', ':', '#', '[', ']', '(', ')', '/', '\\', ',', ';', '|', '<', '>', '"', '\'', '{', '}', '＠',
    '．', '：', '＃', '［', '］', '（', '）', '／', '＼', '，', '；', '｜', '＜', '＞', '＂', '＇', '｛', '｝',
];

/// True when the text holds a reserved or invisible character. Relation kinds use this check.
pub fn has_forbidden_char(s: &str) -> bool {
    s.chars().any(|c| FORBIDDEN.contains(&c) || is_invisible(c))
}

fn is_forbidden(c: char) -> bool {
    c.is_whitespace() || c.is_control() || FORBIDDEN.contains(&c)
}

/// Invisible format characters. ZWJ, ZWNJ and variation selectors are not listed: emoji and scripts need them.
fn is_invisible(c: char) -> bool {
    matches!(
        c,
        '\u{00AD}'
            | '\u{061C}'
            | '\u{180E}'
            | '\u{200B}'
            | '\u{200E}'
            | '\u{200F}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{2064}'
            | '\u{2066}'..='\u{2069}'
            | '\u{FEFF}'
            | '\u{FFF9}'..='\u{FFFB}'
    )
}

pub fn normalize_nfc(s: &str) -> String {
    s.nfc().collect()
}

/// NFC, then `str::to_lowercase`. Full-width and half-width letters stay distinct.
pub fn normalize_key(handle: &str) -> String {
    normalize_nfc(handle).to_lowercase()
}

fn grapheme_count(s: &str) -> usize {
    s.graphemes(true).count()
}

fn truncate_graphemes(s: &str, max: usize) -> &str {
    match s.grapheme_indices(true).nth(max) {
        Some((end, _)) => &s[..end],
        None => s,
    }
}

/// NFC. Invisible characters are dropped. Forbidden characters and whitespace runs become one `-`.
pub fn sanitize(input: &str, max: usize) -> String {
    let mut out = String::new();
    for c in normalize_nfc(input).chars().filter(|&c| !is_invisible(c)) {
        let c = if is_forbidden(c) { '-' } else { c };
        if !(c == '-' && out.ends_with('-')) {
            out.push(c);
        }
    }
    truncate_graphemes(out.trim_matches('-'), max).to_string()
}

fn validate(s: &str, max: usize, label: (&str, &str)) -> Result<()> {
    let (zh, en) = label;
    if s.trim().is_empty() {
        return Err(DbError::Invalid(format!("{zh}不可為空 {en} is empty")));
    }
    if s.chars().any(|c| "{}｛｝".contains(c)) {
        return Err(DbError::Invalid(format!(
            "{zh}不可含有 {{ }} ｛ ｝ {en} may not contain {{ }} ｛ ｝"
        )));
    }
    if s.chars().any(|c| is_forbidden(c) || is_invisible(c)) {
        return Err(DbError::Invalid(format!(
            "{zh}含有不允許的字元 {en} has a forbidden character"
        )));
    }
    if grapheme_count(s) > max {
        return Err(DbError::Invalid(format!("{zh}過長 {en} is too long")));
    }
    if normalize_nfc(s) != s {
        return Err(DbError::Invalid(format!(
            "{zh}必須是 NFC 格式 {en} must be NFC-normalized"
        )));
    }
    Ok(())
}

pub fn validate_handle(s: &str) -> Result<()> {
    validate(s, MAX_HANDLE_GRAPHEMES, ("代號", "Handle"))
}

pub fn validate_key(s: &str) -> Result<()> {
    validate(s, MAX_KEY_GRAPHEMES, ("鍵", "Key"))
}

/// Trims, NFC-normalizes and validates a handle typed by a user.
pub fn clean_handle(raw: &str) -> Result<String> {
    let handle = normalize_nfc(raw.trim());
    validate_handle(&handle)?;
    Ok(handle)
}

/// Trims, NFC-normalizes and validates an alias key typed by a user.
pub fn clean_key(raw: &str) -> Result<String> {
    let key = normalize_nfc(raw.trim());
    validate_key(&key)?;
    Ok(key)
}

/// Returns `base` when its key is free, else the first free `base-N`, re-truncating `base` to fit.
pub fn unique_handle(taken: &dyn Fn(&str) -> bool, base: &str) -> String {
    if !taken(&normalize_key(base)) {
        return base.to_string();
    }
    let mut n = 2;
    loop {
        let suffix = format!("-{n}");
        let room = MAX_HANDLE_GRAPHEMES - grapheme_count(&suffix);
        let head = truncate_graphemes(base, room).trim_end_matches('-');
        let candidate = format!("{head}{suffix}");
        if !taken(&normalize_key(&candidate)) {
            return candidate;
        }
        n += 1;
    }
}

/// `entry-` plus the first 8 characters of the id. Collisions are possible, so pass it through `unique_handle`.
pub fn fallback_handle(entry_id: &str) -> String {
    let short: String = entry_id.chars().take(8).collect();
    format!("entry-{short}")
}

#[cfg(test)]
mod tests {
    use super::*;

    const FAMILY: &str = "\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}";
    const FLAG_TW: &str = "\u{1F1F9}\u{1F1FC}";

    fn is_invalid(r: Result<()>) -> bool {
        matches!(r, Err(DbError::Invalid(_)))
    }

    #[test]
    fn every_forbidden_character_is_rejected_and_sanitized() {
        for &c in FORBIDDEN {
            let s = format!("a{c}b");
            assert!(is_invalid(validate_handle(&s)), "handle accepted {c:?}");
            assert!(is_invalid(validate_key(&s)), "key accepted {c:?}");
            assert_eq!(sanitize(&s, 40), "a-b", "sanitize kept {c:?}");
        }
        assert_eq!(FORBIDDEN.len(), 38);
    }

    #[test]
    fn mention_brackets_are_refused_with_a_named_message() {
        for c in ['{', '}', '｛', '｝'] {
            let s = format!("a{c}b");
            assert!(is_invalid(validate_handle(&s)), "handle accepted {c:?}");
            assert_eq!(sanitize(&s, 40), "a-b", "sanitize kept {c:?}");
        }
        match validate_handle("a{b") {
            Err(DbError::Invalid(msg)) => assert!(msg.contains("{ } ｛ ｝"), "{msg}"),
            other => panic!("unexpected {other:?}"),
        }
    }

    #[test]
    fn whitespace_and_control_variants_are_forbidden() {
        for s in ["a\tb", "a\u{a0}b", "a\u{3000}b", "a b", "a\u{7}b", "a\nb"] {
            assert!(is_invalid(validate_handle(s)), "accepted {s:?}");
            assert_eq!(sanitize(s, 40), "a-b", "sanitize of {s:?}");
        }
        assert_eq!(sanitize("a \t\u{3000} b", 40), "a-b");
    }

    #[test]
    fn format_characters_are_not_forbidden() {
        assert!(validate_handle("a\u{200D}b").is_ok());
    }

    #[test]
    fn every_invisible_character_is_rejected_and_stripped() {
        let listed = [
            '\u{AD}', '\u{61C}', '\u{180E}', '\u{200B}', '\u{200E}', '\u{200F}', '\u{2028}',
            '\u{2029}', '\u{202A}', '\u{202B}', '\u{202C}', '\u{202D}', '\u{202E}', '\u{2060}',
            '\u{2061}', '\u{2062}', '\u{2063}', '\u{2064}', '\u{2066}', '\u{2067}', '\u{2068}',
            '\u{2069}', '\u{FEFF}', '\u{FFF9}', '\u{FFFA}', '\u{FFFB}',
        ];
        for c in listed {
            let s = format!("a{c}b");
            assert!(is_invalid(validate_handle(&s)), "handle accepted {c:?}");
            assert!(is_invalid(validate_key(&s)), "key accepted {c:?}");
            assert_eq!(sanitize(&s, 40), "ab", "sanitize kept {c:?}");
        }
    }

    #[test]
    fn invisible_stripping_fixes_spoofed_twins() {
        assert_eq!(sanitize("Te\u{200B}st", 40), "Test");
        assert_eq!(sanitize("a\u{FEFF}\u{200E}b", 40), "ab");
        assert_ne!(normalize_key("Te\u{200B}st"), normalize_key("Test"));
        assert!(validate_handle("Te\u{200B}st").is_err());
    }

    #[test]
    fn joiners_and_selectors_stay_valid_and_countable() {
        let zwnj = "می\u{200C}خواهم";
        let heart = "\u{2764}\u{FE0F}";
        for s in [FAMILY, FLAG_TW, zwnj, heart] {
            assert!(validate_handle(s).is_ok(), "rejected {s:?}");
        }
        assert_eq!(grapheme_count(FAMILY), 1);
        assert_eq!(grapheme_count(FLAG_TW), 1);
        assert_eq!(grapheme_count(heart), 1);
        assert_eq!(grapheme_count(zwnj), zwnj.chars().count() - 1);
    }

    #[test]
    fn sanitize_collapses_and_trims_hyphens() {
        assert_eq!(sanitize("--a---b--", 40), "a-b");
        assert_eq!(sanitize("  @@@  ", 40), "");
        assert_eq!(sanitize("林 默 @x", 40), "林-默-x");
    }

    #[test]
    fn grapheme_counting_treats_clusters_as_one() {
        assert_eq!(grapheme_count(FAMILY), 1);
        assert_eq!(grapheme_count(FLAG_TW), 1);
        assert_eq!(grapheme_count("\u{e9}"), 1);
        assert_eq!(grapheme_count("e\u{301}"), 1);
        assert_eq!(grapheme_count("1\u{FE0F}\u{20E3}"), 1);
    }

    #[test]
    fn length_limit_counts_graphemes() {
        let forty_families = FAMILY.repeat(40);
        assert!(validate_handle(&forty_families).is_ok());
        assert!(is_invalid(validate_handle(&format!(
            "{forty_families}{FAMILY}"
        ))));
        let twenty_keys = "k".repeat(20);
        assert!(validate_key(&twenty_keys).is_ok());
        assert!(is_invalid(validate_key(&format!("{twenty_keys}k"))));
    }

    #[test]
    fn truncation_never_splits_a_cluster() {
        assert_eq!(
            sanitize(&format!("x{FAMILY}{FAMILY}"), 2),
            format!("x{FAMILY}")
        );
        assert_eq!(sanitize("a\u{b}\u{301}c", 2), "a-\u{301}");
        assert_eq!(sanitize("ab\u{301}c", 2), "ab\u{301}");
    }

    #[test]
    fn nfc_is_applied_and_nfd_is_rejected() {
        assert_eq!(sanitize("e\u{301}", 40), "\u{e9}");
        assert!(validate_handle("\u{e9}").is_ok());
        assert!(is_invalid(validate_handle("e\u{301}")));
        assert!(is_invalid(validate_key("e\u{301}")));
    }

    #[test]
    fn normalize_key_folds_case_and_composition() {
        assert_eq!(normalize_key("Test"), "test");
        assert_eq!(normalize_key("\u{c9}"), "\u{e9}");
        assert_eq!(normalize_key("E\u{301}"), normalize_key("\u{c9}"));
        assert_eq!(normalize_key("\u{3a3}"), "\u{3c3}");
        assert_eq!(normalize_key("\u{3a3}"), normalize_key("\u{3c3}"));
    }

    #[test]
    fn final_sigma_is_lowercased_by_str_to_lowercase() {
        // str::to_lowercase maps a word-final capital sigma to final sigma, so these keys differ.
        assert_eq!(
            normalize_key("\u{39f}\u{394}\u{39f}\u{3a3}"),
            "\u{3bf}\u{3b4}\u{3bf}\u{3c2}"
        );
        assert_ne!(
            normalize_key("\u{39f}\u{394}\u{39f}\u{3a3}"),
            "\u{3bf}\u{3b4}\u{3bf}\u{3c3}"
        );
    }

    #[test]
    fn full_width_and_half_width_stay_distinct() {
        assert_eq!(normalize_key("A"), "a");
        assert_eq!(normalize_key("\u{ff21}"), "\u{ff41}");
        assert_ne!(normalize_key("\u{ff21}"), normalize_key("A"));
    }

    #[test]
    fn unique_handle_suffixes_until_free() {
        let taken = |k: &str| k == "test";
        assert_eq!(unique_handle(&taken, "Test"), "Test-2");
        let taken = |k: &str| k == "test" || k == "test-2";
        assert_eq!(unique_handle(&taken, "Test"), "Test-3");
        let free = |_: &str| false;
        assert_eq!(unique_handle(&free, "新條目"), "新條目");
    }

    #[test]
    fn unique_handle_retruncates_to_fit() {
        let base = "a".repeat(40);
        let key = normalize_key(&base);
        let taken = |k: &str| k == key;
        let out = unique_handle(&taken, &base);
        assert_eq!(grapheme_count(&out), 40);
        assert_eq!(out, format!("{}-2", "a".repeat(38)));
        assert!(validate_handle(&out).is_ok());
    }

    #[test]
    fn fallback_handle_uses_eight_id_characters() {
        assert_eq!(
            fallback_handle("0190f3a2-7c4d-7e8f-9a01-b2c3d4e5f607"),
            "entry-0190f3a2"
        );
    }
}
