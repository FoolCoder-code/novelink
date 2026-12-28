//! Resolves stored mention tokens by id and converts legacy `@handle` literals into tokens.
//! Reads only. Visibility is the project plus its attached group, as in `db::mention`.

use std::collections::HashMap;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::effective_entries::{EffectiveEntry, effective_values, list_effective_entries};
use super::effective_types::{EffectiveSlot, list_effective_slots};
use super::handle::normalize_key;
use super::mention::{CLOSERS, OPENERS, Part, parse_mention};
use super::shared_aliases::shared_alias;
use super::mention_token::{CLOSE, OPEN, Segment, TokenRef, segments, strip_stray};
use super::open::{DbError, Result as DbResult};
use super::relations::{AliasSource, list_alias_sources};
use super::types::SlotKind;

/// Characters that end a handle. Mirrors `PUNCT` in `src/db/mention.ts`.
const PUNCT: &str = "@、，,。！!？?；;（）()[]{}\"“”'‘’<>「」";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum IdStatus {
    Ok,
    EntryMissing,
    AliasMissing,
    RelationMissing,
    /// The entry is there, but the field is gone from its type, or the type itself is.
    SlotMissing,
}

/// A stored reference: an entry, one alias value the entry holds, a part of a relation it holds, or one of its fields.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdRef {
    pub entry_id: String,
    pub alias_value_id: Option<String>,
    #[serde(default)]
    pub relation: Option<RelationRef>,
    #[serde(default)]
    pub slot_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationRef {
    pub id: String,
    pub part: RelationPart,
}

/// What a mention shows of a relation: the entry at its other end, or its own name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RelationPart {
    Target,
    Kind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IdResolution {
    pub status: IdStatus,
    pub display_text: Option<String>,
    pub handle: Option<String>,
    pub name: Option<String>,
    pub type_id: Option<String>,
    pub entry_id: String,
    /// The text that names a relation or field reference in the editor. Null for the other references.
    pub literal: Option<String>,
    /// The field of a field reference, with its effective value. The frontend formats it.
    pub slot: Option<SlotValue>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotValue {
    pub name: String,
    pub kind: SlotKind,
    pub options_json: Option<String>,
    /// Null when the entry has no value for the field.
    pub value_json: Option<String>,
}

/// Visible entries indexed by id and by normalized handle, read once per call.
pub struct Resolver {
    by_id: HashMap<String, EffectiveEntry>,
    by_handle: HashMap<String, String>,
}

impl Resolver {
    pub fn new(conn: &Connection) -> DbResult<Self> {
        let entries = list_effective_entries(conn, None)?;
        let by_handle = entries
            .iter()
            .map(|e| (normalize_key(&e.handle), e.id.clone()))
            .collect();
        let by_id = entries.into_iter().map(|e| (e.id.clone(), e)).collect();
        Ok(Self { by_id, by_handle })
    }

    pub fn resolve_ref(&self, conn: &Connection, reference: &IdRef) -> DbResult<IdResolution> {
        let Some(entry) = self.by_id.get(&reference.entry_id) else {
            return Ok(missing(IdStatus::EntryMissing, &reference.entry_id));
        };
        if let Some(relation) = &reference.relation {
            let name = Some(entry.name.clone());
            return Ok(match (held_relation(conn, &entry.id, &relation.id)?, relation.part) {
                (Some(held), RelationPart::Target) => IdResolution {
                    literal: Some(format!("{{{{{}:{}:{}}}}}", held.other_handle, held.head, entry.handle)),
                    ..found(entry, Some(address(conn, &held, entry)?))
                },
                (Some(held), RelationPart::Kind) => IdResolution {
                    literal: Some(format!("{{{{{}:{}:{}:#}}}}", held.other_handle, held.head, entry.handle)),
                    ..found(entry, Some(held.head))
                },
                // The entry is still there, so its name stays readable.
                (None, part) => IdResolution {
                    status: IdStatus::RelationMissing,
                    ..found(entry, name.filter(|_| part == RelationPart::Target))
                },
            });
        }
        if let Some(slot_id) = &reference.slot_id {
            let Some((slot, value_json)) = entry_field(conn, entry, slot_id)? else {
                return Ok(IdResolution { status: IdStatus::SlotMissing, ..found(entry, None) });
            };
            return Ok(IdResolution {
                literal: Some(format!("{{{{{}.{}}}}}", entry.handle, slot.name)),
                slot: Some(SlotValue {
                    value_json,
                    name: slot.name.clone(),
                    kind: slot.kind,
                    options_json: slot.options_json.clone(),
                }),
                ..found(entry, None)
            });
        }
        let Some(value_id) = &reference.alias_value_id else {
            return Ok(found(entry, Some(entry.name.clone())));
        };
        Ok(match held_value(conn, entry, value_id)? {
            Some(text) => found(entry, Some(text)),
            None => IdResolution {
                status: IdStatus::AliasMissing,
                ..found(entry, None)
            },
        })
    }

    /// Display text of a stored token, or `None` when the target is missing.
    pub fn token_text(&self, conn: &Connection, token: &TokenRef) -> DbResult<Option<String>> {
        match token {
            TokenRef::Entry { entry_id } => Ok(self.by_id.get(entry_id).map(|e| e.name.clone())),
            TokenRef::Alias {
                holder_id,
                alias_value_id,
            } => {
                let Some(holder) = self.by_id.get(holder_id) else {
                    return Ok(None);
                };
                held_value(conn, holder, alias_value_id)
            }
            TokenRef::RelationTarget { holder_id, relation_id } => {
                let Some(holder) = self.by_id.get(holder_id) else {
                    return Ok(None);
                };
                // A relation that is gone still leaves the holder's name readable.
                match held_relation(conn, holder_id, relation_id)? {
                    Some(held) => address(conn, &held, holder).map(Some),
                    None => Ok(Some(holder.name.clone())),
                }
            }
            TokenRef::RelationKind { holder_id, relation_id } => {
                Ok(held_relation(conn, holder_id, relation_id)?.map(|held| held.head))
            }
            TokenRef::Slot { entry_id, slot_id } => {
                let Some(entry) = self.by_id.get(entry_id) else {
                    return Ok(None);
                };
                let Some((slot, value_json)) = entry_field(conn, entry, slot_id)? else {
                    return Ok(None);
                };
                Ok(list_text(&slot, value_json.as_deref()))
            }
        }
    }

    /// Plain text for display: tokens become their display text, markers are removed.
    pub fn render(&self, conn: &Connection, text: &str) -> DbResult<String> {
        let mut out = String::new();
        for segment in segments(text) {
            match segment {
                Segment::Text(t) => out.extend(t.chars().filter(|c| *c != OPEN && *c != CLOSE)),
                Segment::Token(token) => {
                    out.push_str(&self.token_text(conn, &token)?.unwrap_or_default())
                }
            }
        }
        Ok(out)
    }

    /// The token a literal resolves to, if any. A one-based index counts the holder's values for `head:other` in
    /// derived order.
    fn literal_token(&self, conn: &Connection, literal: &str) -> DbResult<Option<TokenRef>> {
        let Ok(mention) = parse_mention(literal) else {
            return Ok(None);
        };
        let Some(holder_id) = self.by_handle.get(&normalize_key(&mention.handle)) else {
            return Ok(None);
        };
        if let Some(name) = &mention.slot {
            let Some(entry) = self.by_id.get(holder_id) else {
                return Ok(None);
            };
            let slot = entry_slots(conn, entry)?.into_iter().find(|s| &s.name == name);
            return Ok(slot.map(|s| TokenRef::Slot { entry_id: holder_id.clone(), slot_id: s.slot.id }));
        }
        let Some(alias) = mention.alias else {
            return Ok(Some(TokenRef::Entry {
                entry_id: holder_id.clone(),
            }));
        };
        let other = normalize_key(&alias.other);
        let Part::Value(mut remaining) = alias.part else {
            let held = list_alias_sources(conn, holder_id)?
                .into_iter()
                .find(|s| s.head == alias.head && normalize_key(&s.other_handle) == other);
            return Ok(held.map(|s| {
                let (holder_id, relation_id) = (holder_id.clone(), s.relation_id);
                if alias.part == Part::Kind {
                    TokenRef::RelationKind { holder_id, relation_id }
                } else {
                    TokenRef::RelationTarget { holder_id, relation_id }
                }
            }));
        };
        for source in list_alias_sources(conn, holder_id)? {
            if source.head != alias.head || normalize_key(&source.other_handle) != other {
                continue;
            }
            if let Some(value) = remaining.checked_sub(1).and_then(|i| source.values.get(i)) {
                return Ok(Some(TokenRef::Alias {
                    holder_id: holder_id.clone(),
                    alias_value_id: value.id.clone(),
                }));
            }
            remaining = remaining.saturating_sub(source.values.len());
        }
        Ok(None)
    }

    /// Stored form of a text: resolvable literals become tokens, the rest stays as written.
    pub fn convert_text(&self, conn: &Connection, text: &str) -> DbResult<String> {
        let mut out = String::new();
        let mut last = 0;
        for (start, end) in literal_spans(text) {
            out.push_str(&text[last..start]);
            let literal = &text[start..end];
            match self.literal_token(conn, literal)? {
                Some(token) => out.push_str(&token.format()),
                None => out.push_str(literal),
            }
            last = end;
        }
        out.push_str(&text[last..]);
        Ok(strip_stray(&out))
    }
}

fn found(entry: &EffectiveEntry, display_text: Option<String>) -> IdResolution {
    IdResolution {
        status: IdStatus::Ok,
        display_text,
        handle: Some(entry.handle.clone()),
        name: Some(entry.name.clone()),
        type_id: Some(entry.type_id.clone()),
        entry_id: entry.id.clone(),
        literal: None,
        slot: None,
    }
}

fn missing(status: IdStatus, entry_id: &str) -> IdResolution {
    IdResolution {
        status,
        display_text: None,
        handle: None,
        name: None,
        type_id: None,
        entry_id: entry_id.to_string(),
        literal: None,
        slot: None,
    }
}

/// The fields of the entry's type. An entry whose type is gone has none, so its field links are missing, not errors.
pub(super) fn entry_slots(conn: &Connection, entry: &EffectiveEntry) -> DbResult<Vec<EffectiveSlot>> {
    match list_effective_slots(conn, &entry.type_id) {
        Err(DbError::NotFound(_)) => Ok(Vec::new()),
        other => other,
    }
}

/// One of the entry's fields with its value, the project's override applied. `None` when the field is gone.
fn entry_field(conn: &Connection, entry: &EffectiveEntry, slot_id: &str) -> DbResult<Option<(EffectiveSlot, Option<String>)>> {
    let Some(slot) = entry_slots(conn, entry)?.into_iter().find(|s| s.id == slot_id) else {
        return Ok(None);
    };
    let value = effective_values(conn, &entry.id)?.into_iter().find(|v| v.slot_id == slot_id).map(|v| v.value_json);
    Ok(Some((slot, value)))
}

/// A field's value as the entry list shows it, mirroring `summarizeValue` in `src/db/slots.ts`. An empty value shows the
/// field's name; a kind that field links do not cover shows nothing, like a broken mention.
fn list_text(slot: &EffectiveSlot, value_json: Option<&str>) -> Option<String> {
    if !matches!(slot.kind, SlotKind::Text | SlotKind::Number | SlotKind::Select | SlotKind::Date) {
        return None;
    }
    let value: Value = value_json.and_then(|v| serde_json::from_str(v).ok()).unwrap_or(Value::Null);
    let options: Value = slot.options_json.as_deref().and_then(|o| serde_json::from_str(o).ok()).unwrap_or(Value::Null);
    let text = match (slot.kind, &value) {
        (SlotKind::Text, Value::String(s)) => s.lines().map(str::trim).find(|l| !l.is_empty()).map(String::from),
        (SlotKind::Number, Value::Number(n)) => Some(match options["unit"].as_str().map(str::trim).filter(|u| !u.is_empty()) {
            Some(unit) => format!("{n} {unit}"),
            None => n.to_string(),
        }),
        (SlotKind::Select, Value::String(id)) => options["choices"]
            .as_array()
            .and_then(|choices| choices.iter().find(|c| c["id"] == *id))
            .and_then(|c| c["label"].as_str())
            .map(String::from),
        (SlotKind::Date, Value::Object(date)) => date.get("year").and_then(Value::as_i64).map(|year| {
            let part = |key: &str| date.get(key).and_then(Value::as_i64).map_or(String::new(), |n| format!("-{n}"));
            format!("Y{year}{}{}", part("month"), part("day"))
        }),
        _ => None,
    };
    Some(text.unwrap_or_else(|| slot.name.clone()))
}

/// The relation as the holder's end of it sees it. `None` when it is gone or no longer leads to the holder.
fn held_relation(conn: &Connection, holder_id: &str, relation_id: &str) -> DbResult<Option<AliasSource>> {
    Ok(list_alias_sources(conn, holder_id)?.into_iter().find(|s| s.relation_id == relation_id))
}

/// Current text of an alias value the holder still holds; with the relation's names off, what its source calls the
/// holder. Hidden values (deleted, relation removed, or direction changed so the holder lost the side) give `None`.
fn held_value(conn: &Connection, holder: &EffectiveEntry, value_id: &str) -> DbResult<Option<String>> {
    for source in list_alias_sources(conn, &holder.id)? {
        let Some(value) = source.values.iter().find(|v| v.id == value_id) else {
            continue;
        };
        if source.aliases_enabled {
            return Ok(Some(value.text.clone()));
        }
        return address(conn, &source, holder).map(Some);
    }
    Ok(None)
}

/// What the relation's source calls the holder: the source's shared alias for it, or the holder's name.
fn address(conn: &Connection, held: &AliasSource, holder: &EffectiveEntry) -> DbResult<String> {
    Ok(shared_alias(conn, &held.other_entry_id, &holder.id)?.unwrap_or_else(|| holder.name.clone()))
}

/// Resolves stored references in order. Each gets its own result.
pub fn resolve_ids(conn: &Connection, refs: &[IdRef]) -> DbResult<Vec<IdResolution>> {
    let resolver = Resolver::new(conn)?;
    refs.iter().map(|r| resolver.resolve_ref(conn, r)).collect()
}

/// Converts each text's resolvable legacy literals to tokens, in order.
pub fn convert_literal_texts(conn: &Connection, texts: &[String]) -> DbResult<Vec<String>> {
    let resolver = Resolver::new(conn)?;
    texts
        .iter()
        .map(|t| resolver.convert_text(conn, t))
        .collect()
}

/// Renders a stored JSON string for display. Other JSON, and strings without markers, pass through.
/// The resolver is built on first use, so callers can share one across many values.
pub fn render_value_json(
    conn: &Connection,
    resolver: &mut Option<Resolver>,
    value_json: &str,
) -> DbResult<String> {
    if !value_json.contains([OPEN, CLOSE]) {
        return Ok(value_json.to_string());
    }
    let Ok(Value::String(text)) = serde_json::from_str::<Value>(value_json) else {
        return Ok(value_json.to_string());
    };
    if resolver.is_none() {
        *resolver = Some(Resolver::new(conn)?);
    }
    let text = match resolver.as_ref() {
        Some(r) => r.render(conn, &text)?,
        None => text,
    };
    Ok(Value::String(text).to_string())
}

fn is_segment_char(c: char) -> bool {
    !c.is_whitespace() && !PUNCT.contains(c) && !matches!(c, ':' | '：' | OPEN | CLOSE)
}

fn is_separator(c: char) -> bool {
    matches!(c, ':' | '：')
}

/// Byte ranges of `@...` and `{{...}}` literals, with the same boundaries as `findMentions` in the frontend.
fn literal_spans(text: &str) -> Vec<(usize, usize)> {
    let mut spans = Vec::new();
    let mut search = 0;
    while let Some(rel) = text[search..].find(|c| c == '@' || c == '{' || c == '｛') {
        let at = search + rel;
        match literal_at(text, at) {
            Some(end) => {
                spans.push((at, end));
                search = end;
            }
            None => search = at + text[at..].chars().next().map_or(1, char::len_utf8),
        }
    }
    spans
}

fn literal_at(text: &str, at: usize) -> Option<usize> {
    let rest = &text[at..];
    if rest.starts_with('@') {
        let after_word = text[..at]
            .chars()
            .next_back()
            .is_some_and(|c| c.is_alphanumeric() || c == '_');
        return (!after_word).then(|| literal_end(text, at)).flatten();
    }
    let open = OPENERS.iter().find(|o| rest.starts_with(**o))?;
    braced_end(text, at + open.len())
}

/// End of a brace literal whose body starts at `start`. The body has no brace or marker, and ends at a closer.
/// shortcut: any closer pair ends the body, no nesting, so a body that holds a brace is unresolved, upgrade if nesting is needed.
fn braced_end(text: &str, start: usize) -> Option<usize> {
    let rest = &text[start..];
    let i = rest.find(|c: char| matches!(c, '{' | '}' | '｛' | '｝' | OPEN | CLOSE))?;
    let tail = &rest[i..];
    let closer = CLOSERS.iter().find(|c| tail.starts_with(**c))?;
    Some(start + i + closer.len())
}

/// End of the literal that starts at `at`. Separators count only between non-empty segments.
fn literal_end(text: &str, at: usize) -> Option<usize> {
    let mut end = None;
    let mut pos = at + 1;
    loop {
        let seg_len: usize = text[pos..]
            .chars()
            .take_while(|&c| is_segment_char(c))
            .map(char::len_utf8)
            .sum();
        if seg_len == 0 {
            break;
        }
        pos += seg_len;
        end = Some(pos);
        match text[pos..].chars().next() {
            Some(c) if is_separator(c) => pos += c.len_utf8(),
            _ => break,
        }
    }
    end
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn literal_spans_follow_the_frontend_boundaries() {
        assert_eq!(literal_spans("@hero!"), vec![(0, 5)]);
        assert_eq!(literal_spans("a@hero"), vec![]);
        assert_eq!(literal_spans("x @bob:師徒:ann:2 y"), vec![(2, 19)]);
        assert_eq!(literal_spans("@hero: next"), vec![(0, 5)]);
        assert_eq!(literal_spans("@"), vec![]);
        assert_eq!(literal_spans("@@hero"), vec![(1, 6)]);
    }

    #[test]
    fn literal_spans_stop_at_private_use_markers() {
        let text = format!("@hero{OPEN}e:1{CLOSE}");
        assert_eq!(literal_spans(&text), vec![(0, 5)]);
    }

    #[test]
    fn literal_spans_accept_full_width_colons() {
        assert_eq!(
            literal_spans("@bob：師徒：ann：2"),
            vec![(0, "@bob：師徒：ann：2".len())]
        );
    }

    const VECTORS: &str = include_str!("../../../shared/mention-literal-vectors.json");

    /// Shared with `src/db/mention.test.ts`: the matched literal text, in order.
    #[test]
    fn shared_literal_vectors_find_the_frontend_literals() {
        let v: serde_json::Value = serde_json::from_str(VECTORS).unwrap();
        for case in v["literals"].as_array().unwrap() {
            let text = case["text"].as_str().unwrap();
            let found: Vec<&str> = literal_spans(text)
                .into_iter()
                .map(|(s, e)| &text[s..e])
                .collect();
            let want: Vec<&str> = case["found"]
                .as_array()
                .unwrap()
                .iter()
                .map(|s| s.as_str().unwrap())
                .collect();
            assert_eq!(found, want, "{text:?}");
        }
    }

    #[test]
    fn braced_literal_stops_at_a_brace_that_is_not_its_closer() {
        assert_eq!(literal_spans("{{a{b}}"), vec![]);
        assert_eq!(literal_spans("{{a}}{{b}}"), vec![(0, 5), (5, 10)]);
    }

    use crate::db::entries::{create_entry, set_entry_name, set_handle, set_handle_sync};
    use crate::db::mention_token::{format_alias, format_entry};
    use crate::db::open::{create_group, create_project, meta_get, open_group, open_project};
    use crate::db::relations::{
        add_relation_alias, add_relation_alias_side, create_relation, create_relation_with,
        delete_relation, list_alias_sources, rename_relation_alias, set_relation_bidirectional,
    };
    use std::path::{Path, PathBuf};

    /// Group: Ann (`ann`) 師徒 Bob (`bob`), Bob's target-side values 徒弟甲, 徒弟乙.
    /// Project attached to it: Hero (`hero`) with a 弟子 relation to Ann, value 弟子甲 on Ann.
    struct Fx {
        conn: Connection,
        group_path: PathBuf,
        hero: String,
        ann: String,
        bob: String,
        own_rel: String,
    }

    fn fixture(dir: &Path, with_group: bool) -> Fx {
        let gpath = dir.join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let ann = create_entry(&g, "t1", Some("Ann")).unwrap().id;
        set_handle(&g, &ann, "ann").unwrap();
        let bob = create_entry(&g, "t1", Some("Bob")).unwrap().id;
        set_handle(&g, &bob, "bob").unwrap();
        let group_rel = create_relation(&g, &ann, &bob, "師徒").unwrap().id;
        add_relation_alias_side(&g, &group_rel, "target", "徒弟甲").unwrap();
        add_relation_alias_side(&g, &group_rel, "target", "徒弟乙").unwrap();
        drop(g);

        let ppath = dir.join("project.db");
        let group = with_group.then(|| (gid.as_str(), gpath.to_str().unwrap()));
        drop(create_project(&ppath, "P", group).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();
        let hero = create_entry(&conn, "t1", Some("Hero")).unwrap().id;
        set_handle(&conn, &hero, "hero").unwrap();
        let own_rel = if with_group {
            let rel = create_relation(&conn, &hero, &ann, "弟子").unwrap().id;
            add_relation_alias_side(&conn, &rel, "target", "弟子甲").unwrap();
            rel
        } else {
            String::new()
        };
        Fx {
            conn,
            group_path: gpath,
            hero,
            ann,
            bob,
            own_rel,
        }
    }

    /// Id of the value with this text that `holder` currently derives.
    fn value(conn: &Connection, holder: &str, text: &str) -> String {
        list_alias_sources(conn, holder)
            .unwrap()
            .into_iter()
            .flat_map(|s| s.values)
            .find(|v| v.text == text)
            .unwrap()
            .id
    }

    fn one(conn: &Connection, r: IdRef) -> IdResolution {
        resolve_ids(conn, &[r]).unwrap().remove(0)
    }

    fn id_ref(entry: &str, value: Option<&str>) -> IdRef {
        IdRef {
            entry_id: entry.into(),
            alias_value_id: value.map(String::from),
            relation: None,
            slot_id: None,
        }
    }

    fn convert(conn: &Connection, text: &str) -> String {
        convert_literal_texts(conn, &[text.to_string()])
            .unwrap()
            .remove(0)
    }

    fn render(conn: &Connection, text: &str) -> String {
        Resolver::new(conn).unwrap().render(conn, text).unwrap()
    }

    #[test]
    fn entry_ref_resolves_to_name_and_visible_group_entries() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let got = one(&f.conn, id_ref(&f.ann, None));
        assert_eq!(got.status, IdStatus::Ok);
        assert_eq!(got.display_text.as_deref(), Some("Ann"));
        assert_eq!(got.handle.as_deref(), Some("ann"));
        assert_eq!(got.entry_id, f.ann);
    }

    #[test]
    fn missing_entry_and_missing_value_are_reported() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let gone = one(&f.conn, id_ref("nope", None));
        assert_eq!(gone.status, IdStatus::EntryMissing);
        assert_eq!(gone.display_text, None);
        assert_eq!(
            one(&f.conn, id_ref(&f.ann, Some("nope"))).status,
            IdStatus::AliasMissing
        );
        assert_eq!(
            one(&f.conn, id_ref(&f.bob, Some("nope"))).status,
            IdStatus::AliasMissing
        );
    }

    #[test]
    fn disabled_relation_values_show_what_the_source_calls_the_holder() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let id = value(&f.conn, &f.ann, "弟子甲");
        crate::db::relations::set_relation_aliases_enabled(&f.conn, &f.ann, &f.own_rel, false).unwrap();
        let derived = crate::db::relations::list_derived_aliases(&f.conn, &f.ann).unwrap();
        assert!(!derived.is_empty() && derived.iter().all(|a| !a.aliases_enabled));
        let got = one(&f.conn, id_ref(&f.ann, Some(&id)));
        assert_eq!(got.status, IdStatus::Ok);
        assert_eq!(got.display_text.as_deref(), Some("Ann"));
        crate::db::shared_aliases::set_shared_alias(&f.conn, &f.hero, &f.ann, "小安").unwrap();
        assert_eq!(one(&f.conn, id_ref(&f.ann, Some(&id))).display_text.as_deref(), Some("小安"));
        assert_eq!(render(&f.conn, &format_alias(&f.ann, &id)), "小安");
    }

    #[test]
    fn group_value_resolves_only_from_the_holding_end() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let second = value(&f.conn, &f.bob, "徒弟乙");
        let got = one(&f.conn, id_ref(&f.bob, Some(&second)));
        assert_eq!(got.status, IdStatus::Ok);
        assert_eq!(got.display_text.as_deref(), Some("徒弟乙"));
        assert_eq!(got.entry_id, f.bob);
        assert_eq!(
            one(&f.conn, id_ref(&f.ann, Some(&second))).status,
            IdStatus::AliasMissing
        );
    }

    #[test]
    fn project_relation_value_resolves_from_the_holder() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let own = value(&f.conn, &f.ann, "弟子甲");
        let got = one(&f.conn, id_ref(&f.ann, Some(&own)));
        assert_eq!(got.display_text.as_deref(), Some("弟子甲"));
        assert_eq!(
            one(&f.conn, id_ref(&f.hero, Some(&own))).status,
            IdStatus::AliasMissing
        );
    }

    #[test]
    fn legacy_literals_convert_to_value_id_tokens_with_group() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let second = value(&f.conn, &f.bob, "徒弟乙");
        assert_eq!(
            convert(&f.conn, "見 @ann 與 @bob:師徒:ann:2 與 @hero"),
            format!(
                "見 {} 與 {} 與 {}",
                format_entry(&f.ann),
                format_alias(&f.bob, &second),
                format_entry(&f.hero)
            )
        );
    }

    #[test]
    fn legacy_index_counts_values_in_derived_order() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let first = value(&f.conn, &f.bob, "徒弟甲");
        assert_eq!(
            convert(&f.conn, "@bob:師徒:ann"),
            format_alias(&f.bob, &first)
        );
        assert_eq!(
            convert(&f.conn, "@bob:師徒:ann:1"),
            format_alias(&f.bob, &first)
        );
    }

    #[test]
    fn braced_literals_convert_like_legacy_ones() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let second = value(&f.conn, &f.bob, "徒弟乙");
        assert_eq!(
            convert(&f.conn, "見 {{ann}} 與 {{ann:師徒:bob:2}} 與 {{hero}}"),
            format!(
                "見 {} 與 {} 與 {}",
                format_entry(&f.ann),
                format_alias(&f.bob, &second),
                format_entry(&f.hero)
            )
        );
    }

    #[test]
    fn relation_literals_store_the_relation_and_follow_it() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let text = convert(&f.conn, "我們是{{hero:弟子:ann:#}}。嘿！{{hero:弟子:ann}}。{{hero:弟子}}");
        assert_eq!(render(&f.conn, &text), "我們是弟子。嘿！Ann。{{hero:弟子}}");
        let part = |part| one(&f.conn, IdRef { relation: Some(RelationRef { id: f.own_rel.clone(), part }), ..id_ref(&f.ann, None) });
        assert_eq!(part(RelationPart::Kind).literal.as_deref(), Some("{{hero:弟子:ann:#}}"));
        assert_eq!(part(RelationPart::Target).literal.as_deref(), Some("{{hero:弟子:ann}}"));
        crate::db::relations::update_relation_kind(&f.conn, &f.own_rel, "徒兒").unwrap();
        assert_eq!(render(&f.conn, &text), "我們是徒兒。嘿！Ann。{{hero:弟子}}");
        crate::db::shared_aliases::set_shared_alias(&f.conn, &f.hero, &f.ann, "小安").unwrap();
        assert_eq!(render(&f.conn, &text), "我們是徒兒。嘿！小安。{{hero:弟子}}");
        assert_eq!(part(RelationPart::Target).display_text.as_deref(), Some("小安"));
        // Turning its aliases off hides those names only.
        crate::db::relations::set_relation_aliases_enabled(&f.conn, &f.ann, &f.own_rel, false).unwrap();
        assert_eq!(part(RelationPart::Kind).display_text.as_deref(), Some("徒兒"));
        delete_relation(&f.conn, &f.own_rel).unwrap();
        let (kind, target) = (part(RelationPart::Kind), part(RelationPart::Target));
        assert_eq!((kind.status, kind.display_text), (IdStatus::RelationMissing, None));
        assert_eq!((target.status, target.display_text.as_deref()), (IdStatus::RelationMissing, Some("Ann")));
        assert_eq!(render(&f.conn, &text), "我們是。嘿！Ann。{{hero:弟子}}");
    }

    #[test]
    fn unresolvable_braced_literals_stay_as_written() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        for text in [
            "{{nobody}}",
            "{{ann:師徒:bob:3}}",
            "{{ann:敵:bob}}",
            "{{bob:師徒}}",
            "{{bob:師徒:ann}}",
            "{{hero}",
        ] {
            assert_eq!(convert(&f.conn, text), text, "{text}");
        }
    }

    #[test]
    fn convert_is_idempotent() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let once = convert(&f.conn, "@ann @bob:師徒:ann:2 @nobody");
        assert_eq!(convert(&f.conn, &once), once);
    }

    #[test]
    fn unresolvable_literals_stay_as_written() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        for text in [
            "@nobody",
            "@bob:師徒:ann:3",
            "@bob:敵:ann",
            "@bob:師徒",
            "@ann:弟子:hero:9",
        ] {
            assert_eq!(convert(&f.conn, text), text, "{text}");
        }
    }

    #[test]
    fn group_literals_stay_literal_without_the_group_attached() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), false);
        assert_eq!(
            convert(&f.conn, "@ann and @hero"),
            format!("@ann and {}", format_entry(&f.hero))
        );
        assert_eq!(convert(&f.conn, "@bob:師徒:ann:2"), "@bob:師徒:ann:2");
    }

    #[test]
    fn stray_markers_are_removed_on_convert() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        assert_eq!(
            convert(&f.conn, "a\u{E001}@hero"),
            format!("a{}", format_entry(&f.hero))
        );
    }

    #[test]
    fn rename_of_handle_and_name_keeps_tokens_resolving() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let token = format_entry(&f.hero);
        set_handle_sync(&f.conn, &f.hero, false).unwrap();
        set_handle(&f.conn, &f.hero, "hero2").unwrap();
        set_entry_name(&f.conn, &f.hero, "Hero Renamed").unwrap();
        assert_eq!(render(&f.conn, &format!("見 {token}")), "見 Hero Renamed");
        assert_eq!(
            one(&f.conn, id_ref(&f.hero, None)).handle.as_deref(),
            Some("hero2")
        );
    }

    #[test]
    fn editing_a_value_text_changes_the_display() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let own = value(&f.conn, &f.ann, "弟子甲");
        let token = format_alias(&f.ann, &own);
        assert_eq!(render(&f.conn, &token), "弟子甲");
        rename_relation_alias(&f.conn, &own, "弟子甲改").unwrap();
        assert_eq!(render(&f.conn, &token), "弟子甲改");
        assert_eq!(
            one(&f.conn, id_ref(&f.ann, Some(&own)))
                .display_text
                .as_deref(),
            Some("弟子甲改")
        );
    }

    #[test]
    fn reordering_values_keeps_each_token_on_its_own_value() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let first = value(&f.conn, &f.bob, "徒弟甲");
        let second = value(&f.conn, &f.bob, "徒弟乙");
        let (t1, t2) = (format_alias(&f.bob, &first), format_alias(&f.bob, &second));
        let g = open_group(&f.group_path).unwrap();
        g.execute(
            "UPDATE relation_aliases SET sort = -1 WHERE id = ?1",
            [&second],
        )
        .unwrap();
        drop(g);
        assert_eq!(
            list_alias_sources(&f.conn, &f.bob).unwrap()[0].values[0].text,
            "徒弟乙"
        );
        assert_eq!(render(&f.conn, &t1), "徒弟甲");
        assert_eq!(render(&f.conn, &t2), "徒弟乙");
    }

    #[test]
    fn deleting_an_earlier_value_keeps_later_tokens_on_their_value() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let first = value(&f.conn, &f.bob, "徒弟甲");
        let second = value(&f.conn, &f.bob, "徒弟乙");
        let t2 = format_alias(&f.bob, &second);
        let g = open_group(&f.group_path).unwrap();
        g.execute("DELETE FROM relation_aliases WHERE id = ?1", [&first])
            .unwrap();
        drop(g);
        assert_eq!(render(&f.conn, &t2), "徒弟乙");
        assert_eq!(
            one(&f.conn, id_ref(&f.bob, Some(&first))).status,
            IdStatus::AliasMissing
        );
        assert_eq!(
            one(&f.conn, id_ref(&f.bob, Some(&second))).status,
            IdStatus::Ok
        );
    }

    #[test]
    fn deleted_value_gives_alias_missing_and_placeholder_text() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let own = value(&f.conn, &f.ann, "弟子甲");
        let token = format_alias(&f.ann, &own);
        crate::db::relations::delete_relation_alias(&f.conn, &own).unwrap();
        let got = one(&f.conn, id_ref(&f.ann, Some(&own)));
        assert_eq!(got.status, IdStatus::AliasMissing);
        assert_eq!(got.display_text, None);
        assert_eq!(render(&f.conn, &token), "");
    }

    #[test]
    fn removed_relation_hides_its_values() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let own = value(&f.conn, &f.ann, "弟子甲");
        delete_relation(&f.conn, &f.own_rel).unwrap();
        assert_eq!(
            one(&f.conn, id_ref(&f.ann, Some(&own))).status,
            IdStatus::AliasMissing
        );
    }

    #[test]
    fn direction_change_hides_the_source_side_value() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let rel = create_relation_with(&f.conn, &f.hero, &f.bob, "友人", true)
            .unwrap()
            .id;
        add_relation_alias(&f.conn, &rel, "老友").unwrap();
        let mine = value(&f.conn, &f.hero, "老友");
        assert_eq!(
            one(&f.conn, id_ref(&f.hero, Some(&mine))).status,
            IdStatus::Ok
        );
        set_relation_bidirectional(&f.conn, &rel, false).unwrap();
        assert_eq!(
            one(&f.conn, id_ref(&f.hero, Some(&mine))).status,
            IdStatus::AliasMissing
        );
    }

    #[test]
    fn resolves_each_ref_in_order() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let own = value(&f.conn, &f.ann, "弟子甲");
        let got =
            resolve_ids(&f.conn, &[id_ref(&f.ann, Some(&own)), id_ref("nope", None)]).unwrap();
        assert_eq!(got[0].display_text.as_deref(), Some("弟子甲"));
        assert_eq!(got[1].status, IdStatus::EntryMissing);
    }

    #[test]
    fn render_strips_markers_and_blanks_missing_targets() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let text = format!(
            "A{}B{}C\u{E001}",
            format_entry(&f.ann),
            format_entry("gone")
        );
        assert_eq!(render(&f.conn, &text), "AAnnBC");
    }

    #[test]
    fn render_value_json_passes_plain_values_through() {
        let dir = tempfile::tempdir().unwrap();
        let f = fixture(dir.path(), true);
        let mut cache = None;
        assert_eq!(
            render_value_json(&f.conn, &mut cache, "\"x\"").unwrap(),
            "\"x\""
        );
        assert!(cache.is_none());
        let token = format!("\"見{}\"", format_entry(&f.ann));
        assert_eq!(
            render_value_json(&f.conn, &mut cache, &token).unwrap(),
            "\"見Ann\""
        );
        assert!(cache.is_some());
        assert_eq!(render_value_json(&f.conn, &mut cache, "5").unwrap(), "5");
    }

    #[test]
    fn id_ref_deserializes_from_camel_case_json() {
        let r: IdRef = serde_json::from_str(r#"{"entryId":"e1","aliasValueId":"v1"}"#).unwrap();
        assert_eq!(r.alias_value_id.as_deref(), Some("v1"));
        let plain: IdRef = serde_json::from_str(r#"{"entryId":"e1"}"#).unwrap();
        assert_eq!(plain.alias_value_id, None);
    }

    /// Group type 人物 with one field of each kind used below. Ann holds values in the group; the project overrides her
    /// 稱號. Hero is a project entry whose type is in neither file.
    struct SlotFx {
        conn: Connection,
        ann: String,
        hero: String,
        slots: std::collections::HashMap<&'static str, String>,
    }

    fn slot_fixture(dir: &Path) -> SlotFx {
        use crate::db::effective_entries::set_override;
        use crate::db::entries::set_value;
        use crate::db::types::{SlotKind, create_slot, create_type};
        let gpath = dir.join("group.db");
        let g = create_group(&gpath, "G").unwrap();
        let gid = meta_get(&g, "id").unwrap().unwrap();
        let person = create_type(&g, "人物", "#336699", "circle").unwrap().id;
        let mut slots = std::collections::HashMap::new();
        for (name, kind, options) in [
            ("稱號", SlotKind::Text, None),
            ("年齡", SlotKind::Number, Some(r#"{"integer":true,"min":null,"max":null,"unit":"歲"}"#)),
            ("陣營", SlotKind::Select, Some(r#"{"choices":[{"id":"c1","label":"正派"}]}"#)),
            ("生日", SlotKind::Date, None),
            ("簡介", SlotKind::LongText, None),
            ("備註", SlotKind::Text, None),
        ] {
            slots.insert(name, create_slot(&g, &person, name, kind, false, false, options).unwrap().id);
        }
        let ann = create_entry(&g, &person, Some("Ann")).unwrap().id;
        set_handle(&g, &ann, "ann").unwrap();
        set_value(&g, &ann, &slots["稱號"], r#""劍客""#).unwrap();
        set_value(&g, &ann, &slots["年齡"], "17").unwrap();
        set_value(&g, &ann, &slots["陣營"], r#""c1""#).unwrap();
        set_value(&g, &ann, &slots["生日"], r#"{"year":417,"month":3,"day":5}"#).unwrap();
        set_value(&g, &ann, &slots["簡介"], r#""第一行""#).unwrap();
        drop(g);
        let ppath = dir.join("project.db");
        drop(create_project(&ppath, "P", Some((&gid, gpath.to_str().unwrap()))).unwrap());
        let (conn, _) = open_project(&ppath).unwrap();
        set_override(&conn, &ann, &slots["稱號"], r#""劍聖""#).unwrap();
        let hero = create_entry(&conn, "t1", Some("Hero")).unwrap().id;
        set_handle(&conn, &hero, "hero").unwrap();
        SlotFx { conn, ann, hero, slots }
    }

    fn slot_ref(entry: &str, slot: &str) -> IdRef {
        IdRef { slot_id: Some(slot.into()), ..id_ref(entry, None) }
    }

    #[test]
    fn slot_ref_gives_the_field_and_its_effective_value() {
        let dir = tempfile::tempdir().unwrap();
        let f = slot_fixture(dir.path());
        let got = one(&f.conn, slot_ref(&f.ann, &f.slots["稱號"]));
        assert_eq!(got.status, IdStatus::Ok);
        assert_eq!(got.handle.as_deref(), Some("ann"));
        assert_eq!(got.literal.as_deref(), Some("{{ann.稱號}}"));
        let slot = got.slot.unwrap();
        assert_eq!((slot.name.as_str(), slot.kind), ("稱號", crate::db::types::SlotKind::Text));
        assert_eq!(slot.value_json.as_deref(), Some(r#""劍聖""#));
        let number = one(&f.conn, slot_ref(&f.ann, &f.slots["年齡"])).slot.unwrap();
        assert!(number.options_json.unwrap().contains("歲"));
        assert_eq!(one(&f.conn, slot_ref(&f.ann, &f.slots["備註"])).slot.unwrap().value_json, None);
    }

    #[test]
    fn a_gone_field_or_type_is_slot_missing_and_a_gone_entry_is_entry_missing() {
        let dir = tempfile::tempdir().unwrap();
        let f = slot_fixture(dir.path());
        let refs = [slot_ref(&f.ann, "nope"), slot_ref(&f.hero, &f.slots["稱號"]), slot_ref("nope", &f.slots["稱號"])];
        let got = resolve_ids(&f.conn, &refs).unwrap();
        assert_eq!(got.iter().map(|r| r.status).collect::<Vec<_>>(), [IdStatus::SlotMissing, IdStatus::SlotMissing, IdStatus::EntryMissing]);
        assert!(got.iter().all(|r| r.slot.is_none()));
    }

    #[test]
    fn slot_literals_convert_to_slot_tokens_by_the_field_name() {
        let dir = tempfile::tempdir().unwrap();
        let f = slot_fixture(dir.path());
        let token = TokenRef::Slot { entry_id: f.ann.clone(), slot_id: f.slots["年齡"].clone() }.format();
        assert_eq!(convert(&f.conn, "她{{ann.年齡}}了"), format!("她{token}了"));
        assert_eq!(convert(&f.conn, "｛｛ANN．年齡｝｝"), token);
        assert_eq!(convert(&f.conn, "{{ann.身高}}"), "{{ann.身高}}");
        assert_eq!(convert(&f.conn, "{{hero.年齡}}"), "{{hero.年齡}}");
    }

    #[test]
    fn a_slot_literal_resolves_by_text_to_its_field() {
        use crate::db::mention::{MentionKind, Resolution, UnresolvedReason, resolve_mention};
        let dir = tempfile::tempdir().unwrap();
        let f = slot_fixture(dir.path());
        assert_eq!(
            resolve_mention(&f.conn, "{{ann.稱號}}").unwrap(),
            Resolution::Resolved {
                entry_id: f.ann.clone(),
                display: "稱號".into(),
                kind: MentionKind::Slot { slot_id: f.slots["稱號"].clone() },
            }
        );
        assert_eq!(
            resolve_mention(&f.conn, "{{ann.身高}}").unwrap(),
            Resolution::Unresolved { reason: UnresolvedReason::UnknownSlot }
        );
        assert_eq!(
            resolve_mention(&f.conn, "{{hero.稱號}}").unwrap(),
            Resolution::Unresolved { reason: UnresolvedReason::UnknownSlot }
        );
    }

    #[test]
    fn rendered_slot_tokens_show_the_value_as_the_entry_list_does() {
        let dir = tempfile::tempdir().unwrap();
        let f = slot_fixture(dir.path());
        let token = |name: &str| TokenRef::Slot { entry_id: f.ann.clone(), slot_id: f.slots[name].clone() }.format();
        let text = ["稱號", "年齡", "陣營", "生日", "備註", "簡介"].map(token).join("/");
        assert_eq!(render(&f.conn, &text), "劍聖/17 歲/正派/Y417-3-5/備註/");
        let gone = TokenRef::Slot { entry_id: f.ann.clone(), slot_id: "nope".into() }.format();
        assert_eq!(render(&f.conn, &format!("a{gone}b")), "ab");
    }
}
