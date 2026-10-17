//! Text mentions: `@handle` (the entry's name) and `@handle:head:other[:idx]` (a derived alias value).

use serde::Serialize;

/// Full-width colon counts as a separator, like the ASCII colon.
const SEPARATORS: [char; 2] = [':', '：'];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mention {
    pub handle: String,
    pub alias: Option<AliasRef>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AliasRef {
    pub head: String,
    pub other: String,
    /// One-based index into the alias values. Omitted means 1.
    pub idx: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum MentionError {
    NoAt,
    EmptySegment,
    TooManySegments,
    BadIndex,
}

pub fn parse_mention(text: &str) -> Result<Mention, MentionError> {
    let body = text.strip_prefix('@').ok_or(MentionError::NoAt)?;
    let parts: Vec<&str> = body.split(SEPARATORS).collect();
    if parts.iter().any(|p| p.is_empty()) {
        return Err(MentionError::EmptySegment);
    }
    match parts.as_slice() {
        [handle] => Ok(Mention {
            handle: handle.to_string(),
            alias: None,
        }),
        [handle, head, other] => Ok(alias_mention(handle, head, other, 1)),
        [handle, head, other, idx] => Ok(alias_mention(handle, head, other, parse_idx(idx)?)),
        _ => Err(MentionError::TooManySegments),
    }
}

fn alias_mention(handle: &str, head: &str, other: &str, idx: usize) -> Mention {
    Mention {
        handle: handle.to_string(),
        alias: Some(AliasRef {
            head: head.to_string(),
            other: other.to_string(),
            idx,
        }),
    }
}

/// ASCII digits only, at least 1. Huge values saturate and fail later as out of range.
fn parse_idx(s: &str) -> Result<usize, MentionError> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return Err(MentionError::BadIndex);
    }
    let n = s.bytes().fold(0usize, |n, b| {
        n.saturating_mul(10).saturating_add((b - b'0') as usize)
    });
    if n == 0 {
        return Err(MentionError::BadIndex);
    }
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn name(handle: &str) -> Mention {
        Mention {
            handle: handle.into(),
            alias: None,
        }
    }

    fn alias(handle: &str, head: &str, other: &str, idx: usize) -> Mention {
        alias_mention(handle, head, other, idx)
    }

    #[test]
    fn name_mention() {
        assert_eq!(parse_mention("@hero"), Ok(name("hero")));
    }

    #[test]
    fn alias_value_with_and_without_index() {
        assert_eq!(parse_mention("@hero:弟子:ann:2"), Ok(alias("hero", "弟子", "ann", 2)));
        assert_eq!(parse_mention("@hero:弟子:ann:1"), Ok(alias("hero", "弟子", "ann", 1)));
        assert_eq!(parse_mention("@hero:弟子:ann"), Ok(alias("hero", "弟子", "ann", 1)));
    }

    #[test]
    fn zero_and_non_digit_index_are_bad() {
        for s in ["@a:b:c:0", "@a:b:c:00", "@a:b:c:x", "@a:b:c:-1", "@a:b:c:1a", "@a:b:c:１"] {
            assert_eq!(parse_mention(s), Err(MentionError::BadIndex), "{s}");
        }
    }

    #[test]
    fn huge_index_parses_and_saturates() {
        let m = parse_mention("@a:b:c:99999999999999999999999999").unwrap();
        assert_eq!(m.alias.unwrap().idx, usize::MAX);
    }

    #[test]
    fn full_width_colon_is_a_separator() {
        assert_eq!(parse_mention("@hero：弟子：ann：2"), Ok(alias("hero", "弟子", "ann", 2)));
        assert_eq!(parse_mention("@hero:弟子：ann"), Ok(alias("hero", "弟子", "ann", 1)));
    }

    #[test]
    fn extra_segments_are_too_many() {
        assert_eq!(parse_mention("@a:b:c:1:2"), Err(MentionError::TooManySegments));
        assert_eq!(parse_mention("@a:b:c:d:e:f"), Err(MentionError::TooManySegments));
    }

    #[test]
    fn empty_segments_are_rejected() {
        for s in ["@", "@:b:c", "@a::c", "@a:b:", "@a:b:c:", "@a:b::1", "@a::", "@:", "@a:"] {
            assert_eq!(parse_mention(s), Err(MentionError::EmptySegment), "{s}");
        }
    }

    #[test]
    fn missing_at_is_rejected() {
        assert_eq!(parse_mention("hero"), Err(MentionError::NoAt));
        assert_eq!(parse_mention("hero:弟子:ann"), Err(MentionError::NoAt));
        assert_eq!(parse_mention(""), Err(MentionError::NoAt));
    }
}
