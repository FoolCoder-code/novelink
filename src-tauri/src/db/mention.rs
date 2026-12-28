//! Text mentions. `{{ann}}` is the entry. `{{ann:friend:bob}}` is what Ann calls Bob: her shared alias for him, or his
//! name. `{{ann:friend:bob:1}}` is the first name Bob goes by on that relation, and `{{ann:friend:bob:#}}` the relation's
//! own name. A relation never comes without its other end. `{{ann.age}}` is the value of Ann's field `age`. The legacy
//! `@handle` and `@handle:head:other[:idx]` forms still parse; there an omitted idx means 1.

use rusqlite::Connection;
use serde::Serialize;

use super::effective_entries::{EffectiveEntry, list_effective_entries, list_effective_relations};
use super::handle::normalize_key;
use super::mention_ids::entry_slots;
use super::open::Result as DbResult;
use super::relations::{DerivedAlias, list_derived_aliases};
use super::shared_aliases::shared_alias;

/// Full-width colon counts as a separator, like the ASCII colon.
const SEPARATORS: [char; 2] = [':', '：'];
/// Starts a field name after a handle. Handles cannot hold either dot.
const SLOT_DOTS: [char; 2] = ['.', '．'];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mention {
    pub handle: String,
    pub alias: Option<AliasRef>,
    /// The name of one of the entry's fields. Never together with an alias.
    pub slot: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AliasRef {
    pub head: String,
    pub other: String,
    pub part: Part,
}

/// What a relation mention shows of the holder, the relation's other end.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Part {
    /// What the source calls the holder: its shared alias, or the holder's name.
    Address,
    /// One-based index into the names the holder goes by on the relation.
    Value(usize),
    /// The relation's own name.
    Kind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum MentionError {
    NoAt,
    EmptySegment,
    /// A relation without its other end, as `{{ann:friend}}`. A head never comes alone.
    IncompleteAlias,
    TooManySegments,
    BadIndex,
    /// A `{{` or `｛｛` literal without its closing pair.
    Unclosed,
}

/// Literal openers and closers. A brace literal may open with one width and close with the other.
pub const OPENERS: [&str; 2] = ["{{", "｛｛"];
pub const CLOSERS: [&str; 2] = ["}}", "｝｝"];

/// Reads `@holder:kind:other[:idx]` (legacy) or `{{other:kind:holder[:idx]}}`. The holder is always the handle.
pub fn parse_mention(text: &str) -> Result<Mention, MentionError> {
    if let Some(body) = text.strip_prefix('@') {
        return mention_of(&split_segments(body), false);
    }
    let open = OPENERS
        .iter()
        .find(|o| text.starts_with(**o))
        .ok_or(MentionError::NoAt)?;
    let closer = CLOSERS
        .iter()
        .find(|c| text.len() >= open.len() + c.len() && text.ends_with(**c))
        .ok_or(MentionError::Unclosed)?;
    let body = &text[open.len()..text.len() - closer.len()];
    slot_of(body).unwrap_or_else(|| mention_of(&split_segments(body), true))
}

/// `ann.age`: a dot before any colon ends the handle. The field name runs to the closer, dots and colons included.
fn slot_of(body: &str) -> Option<Result<Mention, MentionError>> {
    let dot = body.find(SLOT_DOTS)?;
    let handle = &body[..dot];
    if handle.contains(SEPARATORS) {
        return None;
    }
    let slot = body[dot..].chars().skip(1).collect::<String>();
    if handle.is_empty() || slot.is_empty() {
        return Some(Err(MentionError::EmptySegment));
    }
    Some(Ok(Mention { handle: handle.to_string(), alias: None, slot: Some(slot) }))
}

fn split_segments(body: &str) -> Vec<&str> {
    body.split(SEPARATORS).collect()
}

/// `braced` puts the relation source first and the holder last, the reverse of the legacy `@` order.
fn mention_of(parts: &[&str], braced: bool) -> Result<Mention, MentionError> {
    if parts.iter().any(|p| p.is_empty()) {
        return Err(MentionError::EmptySegment);
    }
    let (first, head, last, part) = match parts {
        [handle] => {
            return Ok(Mention {
                handle: handle.to_string(),
                alias: None,
                slot: None,
            });
        }
        [_, _] => return Err(MentionError::IncompleteAlias),
        [first, head, last] => (*first, *head, *last, if braced { Part::Address } else { Part::Value(1) }),
        [first, head, last, part] => (*first, *head, *last, parse_part(part, braced)?),
        _ => return Err(MentionError::TooManySegments),
    };
    let (handle, other) = if braced { (last, first) } else { (first, last) };
    Ok(Mention {
        handle: handle.to_string(),
        alias: Some(AliasRef {
            head: head.to_string(),
            other: other.to_string(),
            part,
        }),
        slot: None,
    })
}

/// `#` names the relation; otherwise an index from 1. A braced literal takes either width of both.
fn parse_part(s: &str, braced: bool) -> Result<Part, MentionError> {
    if braced && (s == "#" || s == "＃") {
        return Ok(Part::Kind);
    }
    let digit = |c: char| match c {
        '0'..='9' => Some(c as u32 - '0' as u32),
        '０'..='９' if braced => Some(c as u32 - '０' as u32),
        _ => None,
    };
    let digits: Option<Vec<u32>> = s.chars().map(digit).collect();
    let Some(digits) = digits.filter(|d| !d.is_empty()) else {
        return Err(MentionError::BadIndex);
    };
    // Huge values saturate and fail later as out of range.
    let n = digits.iter().fold(0usize, |n, d| n.saturating_mul(10).saturating_add(*d as usize));
    if n == 0 {
        return Err(MentionError::BadIndex);
    }
    Ok(Part::Value(n))
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Resolution {
    Resolved {
        entry_id: String,
        display: String,
        kind: MentionKind,
    },
    Unresolved {
        reason: UnresolvedReason,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum MentionKind {
    Name,
    AliasValue { key: String, idx: usize },
    /// The name of the entry at the other end of a relation.
    RelationTarget,
    /// The name of a relation.
    RelationKind,
    /// One of the entry's fields. `display` is the field's name.
    Slot { slot_id: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "code",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum UnresolvedReason {
    Malformed { error: MentionError },
    UnknownHandle,
    UnknownKey,
    IndexOutOfRange,
    /// The entry has no field of that name.
    UnknownSlot,
}

fn unresolved(reason: UnresolvedReason) -> Resolution {
    Resolution::Unresolved { reason }
}

/// Reads the project and its attached group. Malformed text, unknown handles, keys and
/// out-of-range indexes are `Unresolved`, not errors. Only database failures return `Err`.
pub fn resolve_mention(conn: &Connection, text: &str) -> DbResult<Resolution> {
    let entries = list_effective_entries(conn, None)?;
    resolve_in(conn, &entries, text)
}

/// Resolves many texts in order, reading the entries once. Each text gets its own result.
pub fn resolve_mentions(conn: &Connection, texts: &[String]) -> DbResult<Vec<Resolution>> {
    let entries = list_effective_entries(conn, None)?;
    texts
        .iter()
        .map(|text| resolve_in(conn, &entries, text))
        .collect()
}

fn resolve_in(conn: &Connection, entries: &[EffectiveEntry], text: &str) -> DbResult<Resolution> {
    let mention = match parse_mention(text) {
        Ok(m) => m,
        Err(error) => return Ok(unresolved(UnresolvedReason::Malformed { error })),
    };
    let wanted = normalize_key(&mention.handle);
    let Some(entry) = entries
        .iter()
        .find(|e| normalize_key(&e.handle) == wanted)
    else {
        return Ok(unresolved(UnresolvedReason::UnknownHandle));
    };
    if let Some(name) = &mention.slot {
        return Ok(match entry_slots(conn, entry)?.into_iter().find(|s| &s.name == name) {
            Some(slot) => Resolution::Resolved {
                entry_id: entry.id.clone(),
                display: slot.name.clone(),
                kind: MentionKind::Slot { slot_id: slot.id.clone() },
            },
            None => unresolved(UnresolvedReason::UnknownSlot),
        });
    }
    let Some(alias) = mention.alias else {
        return Ok(Resolution::Resolved {
            entry_id: entry.id.clone(),
            display: entry.name.clone(),
            kind: MentionKind::Name,
        });
    };
    let other = normalize_key(&alias.other);
    let derived = list_derived_aliases(conn, &entry.id)?;
    let Some(found) = derived
        .into_iter()
        .find(|a| a.head == alias.head && normalize_key(&a.other_handle) == other)
    else {
        return Ok(unresolved(UnresolvedReason::UnknownKey));
    };
    let resolved = |display: String, kind: MentionKind| Resolution::Resolved { entry_id: entry.id.clone(), display, kind };
    Ok(match alias.part {
        Part::Kind => resolved(found.head.clone(), MentionKind::RelationKind),
        Part::Value(idx) if found.aliases_enabled => match found.values.get(idx - 1) {
            Some(value) => resolved(value.text.clone(), MentionKind::AliasValue { key: found.key.clone(), idx }),
            None => unresolved(UnresolvedReason::IndexOutOfRange),
        },
        // With its names off, a relation falls back to what the source calls the holder.
        Part::Address | Part::Value(_) => resolved(address(conn, &found, entry)?, MentionKind::RelationTarget),
    })
}

/// What the relation's source calls the holder: the source's shared alias for it, or the holder's name.
pub(super) fn address(conn: &Connection, held: &DerivedAlias, holder: &EffectiveEntry) -> DbResult<String> {
    Ok(shared_alias(conn, &held.other_entry_id, &holder.id)?.unwrap_or_else(|| holder.name.clone()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::entries::{create_entry, set_handle};
    use crate::db::open::{create_group, create_project, meta_get, open_project};
    use crate::db::relations::{add_relation_alias_side, create_relation};
    use std::path::Path;

    /// Group: Ann (`ann`) 師徒 Bob (`bob`), target-side values 徒弟甲, 徒弟乙.
    /// Project: Hero (`hero`) 弟子 Ann (target-side value 弟子甲). Ann gets `弟子:hero`.
    fn fixture(dir: &Path) -> (Connection, String, String) {
        let gpath = dir.join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let ann = create_entry(&g, "t1", Some("Ann")).unwrap().id;
        set_handle(&g, &ann, "ann").unwrap();
        let bob = create_entry(&g, "t1", Some("Bob")).unwrap().id;
        set_handle(&g, &bob, "bob").unwrap();
        let rel = create_relation(&g, &ann, &bob, "師徒").unwrap();
        add_relation_alias_side(&g, &rel.id, "target", "徒弟甲").unwrap();
        add_relation_alias_side(&g, &rel.id, "target", "徒弟乙").unwrap();
        drop(g);

        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();
        let hero = create_entry(&conn, "t1", Some("Hero")).unwrap().id;
        set_handle(&conn, &hero, "hero").unwrap();
        let own = create_relation(&conn, &hero, &ann, "弟子").unwrap();
        add_relation_alias_side(&conn, &own.id, "target", "弟子甲").unwrap();
        (conn, hero, ann)
    }

    fn resolve(conn: &Connection, text: &str) -> Resolution {
        resolve_mention(conn, text).unwrap()
    }

    fn display(conn: &Connection, text: &str) -> String {
        match resolve(conn, text) {
            Resolution::Resolved { display, .. } => display,
            other => panic!("{text}: {other:?}"),
        }
    }

    #[test]
    fn name_mention_resolves_to_the_entry_name() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, hero, _ann) = fixture(dir.path());
        assert_eq!(
            resolve(&conn, "@hero"),
            Resolution::Resolved {
                entry_id: hero,
                display: "Hero".into(),
                kind: MentionKind::Name,
            }
        );
    }

    #[test]
    fn alias_value_resolves_with_index_one_and_two() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _hero, ann) = fixture(dir.path());
        assert_eq!(
            resolve(&conn, "@ann:弟子:hero:1"),
            Resolution::Resolved {
                entry_id: ann,
                display: "弟子甲".into(),
                kind: MentionKind::AliasValue {
                    key: "弟子:hero".into(),
                    idx: 1
                },
            }
        );
        assert_eq!(display(&conn, "@bob:師徒:ann:1"), "徒弟甲");
        assert_eq!(display(&conn, "@bob:師徒:ann:2"), "徒弟乙");
    }

    #[test]
    fn idx_omitted_means_one() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _hero, _ann) = fixture(dir.path());
        assert_eq!(display(&conn, "@bob:師徒:ann"), "徒弟甲");
    }

    #[test]
    fn a_relation_shows_what_its_source_calls_the_other_end_a_name_or_itself() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, hero, ann) = fixture(dir.path());
        assert_eq!(display(&conn, "{{hero}}"), "Hero");
        assert_eq!(display(&conn, "{{hero:弟子:ann}}"), "Ann");
        assert_eq!(display(&conn, "{{hero:弟子:ann:1}}"), "弟子甲");
        assert_eq!(display(&conn, "{{hero:弟子:ann:#}}"), "弟子");
        assert_eq!(display(&conn, "｛｛hero：弟子：ann：＃｝｝"), "弟子");
        assert_eq!(display(&conn, "{{hero:弟子:ann:１}}"), "弟子甲");
        assert_eq!(
            resolve(&conn, "{{hero:弟子:ann}}"),
            Resolution::Resolved { entry_id: ann.clone(), display: "Ann".into(), kind: MentionKind::RelationTarget }
        );
        // Hero's shared alias for Ann takes the place of her name.
        crate::db::shared_aliases::set_shared_alias(&conn, &hero, &ann, "小安").unwrap();
        assert_eq!(display(&conn, "{{hero:弟子:ann}}"), "小安");
        assert_eq!(display(&conn, "{{hero:弟子:ann:1}}"), "弟子甲");
        // The relation runs one way, so it does not lead from Ann; and it never comes without its other end.
        for text in ["{{ann:弟子:hero}}", "{{hero:敵:ann}}"] {
            assert_eq!(resolve(&conn, text), unresolved(UnresolvedReason::UnknownKey), "{text}");
        }
        assert_eq!(resolve(&conn, "{{hero:弟子}}"), unresolved(UnresolvedReason::Malformed { error: MentionError::IncompleteAlias }));
    }

    #[test]
    fn a_relation_with_its_names_off_shows_the_shared_alias_for_every_index() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, hero, ann) = fixture(dir.path());
        let rel: String = conn.query_row("SELECT id FROM main.relations WHERE kind = '弟子'", [], |r| r.get(0)).unwrap();
        crate::db::relation_overlay::set_aliases_enabled(&conn, &ann, &rel, false).unwrap();
        assert_eq!(display(&conn, "{{hero:弟子:ann:1}}"), "Ann");
        crate::db::shared_aliases::set_shared_alias(&conn, &hero, &ann, "小安").unwrap();
        assert_eq!(display(&conn, "{{hero:弟子:ann:1}}"), "小安");
        assert_eq!(display(&conn, "{{hero:弟子:ann:9}}"), "小安");
        assert_eq!(display(&conn, "{{hero:弟子:ann:#}}"), "弟子");
    }

    #[test]
    fn idx_zero_and_too_big_are_unresolved() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _hero, _ann) = fixture(dir.path());
        assert_eq!(
            resolve(&conn, "@bob:師徒:ann:0"),
            unresolved(UnresolvedReason::Malformed {
                error: MentionError::BadIndex
            })
        );
        assert_eq!(
            resolve(&conn, "@bob:師徒:ann:3"),
            unresolved(UnresolvedReason::IndexOutOfRange)
        );
        assert_eq!(
            resolve(&conn, "@bob:師徒:ann:99999999999999999999999"),
            unresolved(UnresolvedReason::IndexOutOfRange)
        );
    }

    #[test]
    fn unknown_handle_and_key_are_unresolved() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _hero, _ann) = fixture(dir.path());
        assert_eq!(
            resolve(&conn, "@nobody"),
            unresolved(UnresolvedReason::UnknownHandle)
        );
        assert_eq!(
            resolve(&conn, "@bob:師徒:nobody"),
            unresolved(UnresolvedReason::UnknownKey)
        );
        assert_eq!(
            resolve(&conn, "@bob:敵:ann"),
            unresolved(UnresolvedReason::UnknownKey)
        );
    }

    #[test]
    fn handle_compare_is_nfc_and_case_insensitive() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _hero, _ann) = fixture(dir.path());
        assert_eq!(display(&conn, "@HERO"), "Hero");
        assert_eq!(display(&conn, "@Ann:弟子:HERO"), "弟子甲");
    }

    #[test]
    fn decomposed_handle_matches_composed_handle() {
        let dir = tempfile::tempdir().unwrap();
        let gpath = dir.path().join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let cafe = create_entry(&g, "t1", Some("Cafe")).unwrap().id;
        set_handle(&g, &cafe, "caf\u{e9}").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        drop(g);
        let ppath = dir.path().join("project.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();
        assert_eq!(display(&conn, "@cafe\u{301}"), "Cafe");
    }

    #[test]
    fn full_width_colon_resolves_like_ascii() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _hero, _ann) = fixture(dir.path());
        assert_eq!(
            resolve(&conn, "@bob：師徒：ann：2"),
            resolve(&conn, "@bob:師徒:ann:2")
        );
    }

    #[test]
    fn batch_resolves_each_text_in_order() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, hero, _ann) = fixture(dir.path());
        let texts = vec!["@hero".to_string(), "@nobody".to_string(), "@hero:x".to_string()];
        let got = resolve_mentions(&conn, &texts).unwrap();
        assert_eq!(
            got,
            vec![
                Resolution::Resolved {
                    entry_id: hero,
                    display: "Hero".into(),
                    kind: MentionKind::Name,
                },
                unresolved(UnresolvedReason::UnknownHandle),
                unresolved(UnresolvedReason::Malformed {
                    error: MentionError::IncompleteAlias,
                }),
            ]
        );
    }

    #[test]
    fn batch_of_nothing_is_empty() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _hero, _ann) = fixture(dir.path());
        assert!(resolve_mentions(&conn, &[]).unwrap().is_empty());
    }

    #[test]
    fn group_entry_resolves_from_a_project() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _hero, _ann) = fixture(dir.path());
        assert_eq!(display(&conn, "@bob"), "Bob");
    }

    #[test]
    fn malformed_text_is_unresolved_not_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let (conn, _hero, _ann) = fixture(dir.path());
        for (text, error) in [
            ("hero", MentionError::NoAt),
            ("@", MentionError::EmptySegment),
            ("@bob:師徒:ann:1:2", MentionError::TooManySegments),
        ] {
            assert_eq!(
                resolve(&conn, text),
                unresolved(UnresolvedReason::Malformed { error }),
                "{text}"
            );
        }
    }

    fn name(handle: &str) -> Mention {
        Mention {
            handle: handle.into(),
            alias: None,
            slot: None,
        }
    }

    fn part(handle: &str, head: &str, other: &str, part: Part) -> Mention {
        Mention { handle: handle.into(), alias: Some(AliasRef { head: head.into(), other: other.into(), part }), slot: None }
    }

    fn alias(handle: &str, head: &str, other: &str, idx: usize) -> Mention {
        part(handle, head, other, Part::Value(idx))
    }

    #[test]
    fn name_mention() {
        assert_eq!(parse_mention("@hero"), Ok(name("hero")));
        assert_eq!(parse_mention("@HERO"), Ok(name("HERO")));
    }

    #[test]
    fn large_valid_index_is_kept() {
        assert_eq!(parse_mention("@a:b:c:99"), Ok(alias("a", "b", "c", 99)));
    }

    #[test]
    fn alias_value_with_and_without_index() {
        assert_eq!(
            parse_mention("@hero:弟子:ann:2"),
            Ok(alias("hero", "弟子", "ann", 2))
        );
        assert_eq!(
            parse_mention("@hero:弟子:ann:1"),
            Ok(alias("hero", "弟子", "ann", 1))
        );
        assert_eq!(
            parse_mention("@hero:弟子:ann"),
            Ok(alias("hero", "弟子", "ann", 1))
        );
    }

    #[test]
    fn zero_and_non_digit_index_are_bad() {
        for s in [
            "@a:b:c:0",
            "@a:b:c:00",
            "@a:b:c:x",
            "@a:b:c:-1",
            "@a:b:c:1a",
            "@a:b:c:１",
        ] {
            assert_eq!(parse_mention(s), Err(MentionError::BadIndex), "{s}");
        }
    }

    #[test]
    fn huge_index_parses_and_saturates() {
        let m = parse_mention("@a:b:c:99999999999999999999999999").unwrap();
        assert_eq!(m.alias.unwrap().part, Part::Value(usize::MAX));
    }

    #[test]
    fn full_width_colon_is_a_separator() {
        assert_eq!(
            parse_mention("@hero：弟子：ann：2"),
            Ok(alias("hero", "弟子", "ann", 2))
        );
        assert_eq!(
            parse_mention("@hero:弟子：ann"),
            Ok(alias("hero", "弟子", "ann", 1))
        );
    }

    #[test]
    fn head_without_other_is_incomplete() {
        assert_eq!(parse_mention("@a:b"), Err(MentionError::IncompleteAlias));
    }

    #[test]
    fn extra_segments_are_too_many() {
        assert_eq!(
            parse_mention("@a:b:c:1:2"),
            Err(MentionError::TooManySegments)
        );
        assert_eq!(
            parse_mention("@a:b:c:d:e:f"),
            Err(MentionError::TooManySegments)
        );
    }

    #[test]
    fn empty_segments_are_rejected() {
        for s in [
            "@", "@:b:c", "@a::c", "@a:b:", "@a:b:c:", "@a:b::1", "@a::", "@:", "@a:",
        ] {
            assert_eq!(parse_mention(s), Err(MentionError::EmptySegment), "{s}");
        }
    }

    const VECTORS: &str = include_str!("../../../shared/mention-literal-vectors.json");

    /// Shared with `src/db/mention.test.ts`. Each `parse` case is an error code or the expected mention.
    #[test]
    fn shared_parse_vectors() {
        let v: serde_json::Value = serde_json::from_str(VECTORS).unwrap();
        for case in v["parse"].as_array().unwrap() {
            let text = case["text"].as_str().unwrap();
            let got = parse_mention(text);
            if case["error"].is_string() {
                let err = got.expect_err(text);
                assert_eq!(serde_json::to_value(err).unwrap(), case["error"], "{text}");
                continue;
            }
            let m = got.expect(text);
            let alias = m.alias.map(|a| {
                let part = match a.part {
                    Part::Address => serde_json::json!("address"),
                    Part::Kind => serde_json::json!("kind"),
                    Part::Value(n) => serde_json::json!(n),
                };
                serde_json::json!({ "head": a.head, "other": a.other, "part": part })
            });
            let mut got = serde_json::json!({ "handle": m.handle, "alias": alias.unwrap_or(serde_json::Value::Null) });
            if let Some(slot) = m.slot {
                got["slot"] = serde_json::json!(slot);
            }
            assert_eq!(got, case["ok"], "{text}");
        }
    }

    #[test]
    fn braced_entry_and_alias_read_the_last_handle_as_holder() {
        assert_eq!(parse_mention("{{hero}}"), Ok(name("hero")));
        assert_eq!(parse_mention("｛｛hero｝｝"), Ok(name("hero")));
        assert_eq!(parse_mention("{{ann:師徒:bob:2}}"), Ok(alias("bob", "師徒", "ann", 2)));
        assert_eq!(parse_mention("{{ann:師徒:bob}}"), Ok(part("bob", "師徒", "ann", Part::Address)));
        assert_eq!(parse_mention("{{ann:師徒:bob:#}}"), Ok(part("bob", "師徒", "ann", Part::Kind)));
        assert_eq!(parse_mention("{{ann:師徒:bob:＃}}"), Ok(part("bob", "師徒", "ann", Part::Kind)));
        assert_eq!(parse_mention("{{ann:師徒:bob:２}}"), Ok(alias("bob", "師徒", "ann", 2)));
        assert_eq!(parse_mention("{{ann:師徒}}"), Err(MentionError::IncompleteAlias));
        assert_eq!(parse_mention("@bob:師徒:ann:#"), Err(MentionError::BadIndex));
        assert_eq!(parse_mention("｛｛ann：師徒：bob：2｝｝"), Ok(alias("bob", "師徒", "ann", 2)));
    }

    #[test]
    fn braced_zero_index_and_unclosed_are_bad() {
        assert_eq!(parse_mention("{{ann:師徒:bob:0}}"), Err(MentionError::BadIndex));
        assert_eq!(parse_mention("{{hero}"), Err(MentionError::Unclosed));
        assert_eq!(parse_mention("{{"), Err(MentionError::Unclosed));
    }

    #[test]
    fn legacy_at_forms_still_parse_with_holder_first() {
        assert_eq!(parse_mention("@bob:師徒:ann:2"), Ok(alias("bob", "師徒", "ann", 2)));
        assert_eq!(parse_mention("@bob:師徒:ann"), Ok(alias("bob", "師徒", "ann", 1)));
    }

    #[test]
    fn missing_at_is_rejected() {
        assert_eq!(parse_mention("hero"), Err(MentionError::NoAt));
        assert_eq!(parse_mention("hero:弟子:ann"), Err(MentionError::NoAt));
        assert_eq!(parse_mention(""), Err(MentionError::NoAt));
    }
}
