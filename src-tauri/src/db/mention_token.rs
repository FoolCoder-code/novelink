//! Stored mention tokens: `U+E000` + body + `U+E001`, where body is `e:<entryId>` or
//! `a:<holderId>:<relationId>:<idx>`. Ids are UUIDs, so bodies need no escaping.

pub const OPEN: char = '\u{E000}';
pub const CLOSE: char = '\u{E001}';

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TokenRef {
    Entry {
        entry_id: String,
    },
    Alias {
        holder_id: String,
        relation_id: String,
        /// One-based index among the holder's values on the relation.
        idx: usize,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Segment {
    Text(String),
    Token(TokenRef),
}

impl TokenRef {
    pub fn body(&self) -> String {
        match self {
            TokenRef::Entry { entry_id } => format!("e:{entry_id}"),
            TokenRef::Alias {
                holder_id,
                relation_id,
                idx,
            } => format!("a:{holder_id}:{relation_id}:{idx}"),
        }
    }

    pub fn format(&self) -> String {
        format!("{OPEN}{}{CLOSE}", self.body())
    }
}

#[cfg(test)]
pub fn format_entry(entry_id: &str) -> String {
    TokenRef::Entry {
        entry_id: entry_id.to_string(),
    }
    .format()
}

#[cfg(test)]
pub fn format_alias(holder_id: &str, relation_id: &str, idx: usize) -> String {
    TokenRef::Alias {
        holder_id: holder_id.to_string(),
        relation_id: relation_id.to_string(),
        idx,
    }
    .format()
}

/// Strict: the body must be exactly one of the two canonical forms.
pub fn parse_body(body: &str) -> Option<TokenRef> {
    let parts: Vec<&str> = body.split(':').collect();
    match parts.as_slice() {
        ["e", entry_id] if valid_id(entry_id) => Some(TokenRef::Entry {
            entry_id: entry_id.to_string(),
        }),
        ["a", holder_id, relation_id, idx] if valid_id(holder_id) && valid_id(relation_id) => {
            Some(TokenRef::Alias {
                holder_id: holder_id.to_string(),
                relation_id: relation_id.to_string(),
                idx: parse_idx(idx)?,
            })
        }
        _ => None,
    }
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// Canonical decimal: ASCII digits, no leading zero, at least 1, and at most `u32::MAX`
/// so that the TypeScript twin reads the same values.
fn parse_idx(s: &str) -> Option<usize> {
    if s.is_empty() || s.starts_with('0') || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse::<u32>().ok().map(|n| n as usize)
}

/// Splits text into runs and valid tokens. A marker that does not start a valid token stays
/// in its text run.
pub fn segments(text: &str) -> Vec<Segment> {
    let mut out = Vec::new();
    let mut run_start = 0;
    let mut search_from = 0;
    while let Some(rel) = text[search_from..].find(OPEN) {
        let open = search_from + rel;
        match token_at(text, open) {
            Some((token, end)) => {
                push_text(&mut out, &text[run_start..open]);
                out.push(Segment::Token(token));
                run_start = end;
                search_from = end;
            }
            None => search_from = open + OPEN.len_utf8(),
        }
    }
    push_text(&mut out, &text[run_start..]);
    out
}

fn token_at(text: &str, open: usize) -> Option<(TokenRef, usize)> {
    let body_start = open + OPEN.len_utf8();
    let rest = &text[body_start..];
    let close_rel = rest.find(CLOSE)?;
    let body = &rest[..close_rel];
    if body.contains(OPEN) {
        return None;
    }
    let token = parse_body(body)?;
    Some((token, body_start + close_rel + CLOSE.len_utf8()))
}

fn push_text(out: &mut Vec<Segment>, text: &str) {
    if text.is_empty() {
        return;
    }
    if let Some(Segment::Text(prev)) = out.last_mut() {
        prev.push_str(text);
    } else {
        out.push(Segment::Text(text.to_string()));
    }
}

/// Stored form of user text: stray markers are removed, valid tokens are kept.
pub fn strip_stray(text: &str) -> String {
    segments(text)
        .into_iter()
        .map(|segment| match segment {
            Segment::Text(t) => t.chars().filter(|c| *c != OPEN && *c != CLOSE).collect(),
            Segment::Token(token) => token.format(),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    const VECTORS: &str = include_str!("../../../shared/mention-token-vectors.json");

    fn vectors() -> Value {
        serde_json::from_str(VECTORS).unwrap()
    }

    fn cases<'a>(v: &'a Value, key: &str) -> &'a Vec<Value> {
        v[key].as_array().unwrap()
    }

    fn expected_token(ok: &Value) -> TokenRef {
        if ok["kind"] == "entry" {
            TokenRef::Entry {
                entry_id: ok["entryId"].as_str().unwrap().into(),
            }
        } else {
            TokenRef::Alias {
                holder_id: ok["holderId"].as_str().unwrap().into(),
                relation_id: ok["relationId"].as_str().unwrap().into(),
                idx: ok["idx"].as_u64().unwrap() as usize,
            }
        }
    }

    #[test]
    fn shared_body_vectors_parse_and_round_trip() {
        let v = vectors();
        for case in cases(&v, "parseBody") {
            let body = case["body"].as_str().unwrap();
            match &case["ok"] {
                Value::Null => assert_eq!(parse_body(body), None, "{body:?}"),
                ok => {
                    let token = parse_body(body).expect(body);
                    assert_eq!(token, expected_token(ok), "{body:?}");
                    assert_eq!(token.body(), body);
                }
            }
        }
    }

    #[test]
    fn shared_segment_vectors() {
        let v = vectors();
        for case in cases(&v, "segments") {
            let text = case["text"].as_str().unwrap();
            let expected: Vec<Segment> = case["segments"]
                .as_array()
                .unwrap()
                .iter()
                .map(|item| match item {
                    Value::String(s) => Segment::Text(s.clone()),
                    body => Segment::Token(parse_body(body["body"].as_str().unwrap()).unwrap()),
                })
                .collect();
            assert_eq!(segments(text), expected, "{text:?}");
        }
    }

    #[test]
    fn shared_strip_vectors_and_idempotence() {
        let v = vectors();
        for case in cases(&v, "strip") {
            let input = case["input"].as_str().unwrap();
            let output = case["output"].as_str().unwrap();
            assert_eq!(strip_stray(input), output, "{input:?}");
            assert_eq!(strip_stray(output), output, "{input:?}");
        }
    }

    #[test]
    fn format_helpers_match_the_canonical_body() {
        assert_eq!(format_entry("e1"), "\u{E000}e:e1\u{E001}");
        assert_eq!(format_alias("h", "r", 3), "\u{E000}a:h:r:3\u{E001}");
    }

    #[test]
    fn idx_must_be_canonical_and_positive() {
        assert_eq!(parse_idx("1"), Some(1));
        assert_eq!(parse_idx("10"), Some(10));
        assert_eq!(parse_idx("4294967295"), Some(u32::MAX as usize));
        assert_eq!(parse_idx("4294967296"), None);
        for s in ["", "0", "00", "01", "-1", "+1", "1.0", "１"] {
            assert_eq!(parse_idx(s), None, "{s:?}");
        }
    }

    #[test]
    fn ids_with_colons_or_markers_are_not_tokens() {
        assert_eq!(parse_body("e:a:b"), None);
        assert_eq!(parse_body("a:h:r\u{E001}:1"), None);
        assert!(!valid_id("a\u{E000}"));
    }

    #[test]
    fn nested_markers_keep_the_inner_token() {
        let text = format!("{OPEN}x{OPEN}e:1{CLOSE}{CLOSE}");
        assert_eq!(
            segments(&text),
            vec![
                Segment::Text(format!("{OPEN}x")),
                Segment::Token(TokenRef::Entry {
                    entry_id: "1".into()
                }),
                Segment::Text(CLOSE.to_string()),
            ]
        );
    }

    #[test]
    fn unicode_around_tokens_is_kept() {
        let token = format_entry("e9");
        let text = format!("師{token}徒{token}");
        let got = segments(&text);
        assert_eq!(got.len(), 4);
        assert_eq!(strip_stray(&text), text);
    }

    #[test]
    fn stripping_removes_only_stray_markers() {
        let token = format_alias("h", "r", 2);
        let text = format!("a{CLOSE}b{token}{OPEN}c");
        assert_eq!(strip_stray(&text), format!("ab{token}c"));
    }
}
