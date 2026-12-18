//! Finding a quoted passage in a page's text: the heart of highlights that
//! never get lost.
//!
//! A highlight stores several "selectors" (W3C Web Annotation model): where
//! it was (page + character offsets, later block id + offsets), what it said
//! (the exact quote plus ~32 characters before and after), and where it was
//! drawn (rectangles). When the text moves (a new parser version, a new
//! edition of the file), the offsets go stale but the quote survives. This
//! module re-finds the quote:
//!
//! 1. **Exact match with context.** Find every place the exact quote occurs.
//!    If there are several (a short quote like "the model"), score each by
//!    how well the text before and after it matches the stored prefix and
//!    suffix, and by how close it is to where the highlight used to be.
//! 2. **Same words, different spacing.** A new parser may join two pieces
//!    with a space where the old one had a line break, or put a space inside
//!    a formula ("x0" vs "x 0"). Both texts are compared with all whitespace
//!    removed, and the match is mapped back to the original offsets.
//! 3. **Fuzzy match.** If the exact quote is gone (a typo was fixed, a
//!    hyphenation changed), search for the closest approximate match with
//!    the Bitap algorithm (below) and accept it if few enough characters
//!    differ.
//! 4. Otherwise the highlight is **orphaned**: kept, shown in the notes list,
//!    but not drawn.
//!
//! Text is handled as UTF-16 code units so that offsets mean exactly what
//! JavaScript string indices mean on the other side of the bridge.
//!
//! ## Bitap in one paragraph
//! Bitap ("shift-or") matches a pattern of up to 64 characters against a
//! text using one machine word as a row of 64 little state machines: bit i
//! is set when the last i+1 text characters match the first i+1 pattern
//! characters. Each text character updates the whole word with one shift and
//! one AND. For approximate matching (Wu-Manber) we keep k+1 such words, one
//! per number of allowed errors; word d also lets a character be inserted,
//! deleted or substituted, using word d-1 from the previous step. When the
//! top bit of word d is set, the pattern ends here with at most d errors.
//! Longer quotes are matched by their first and last 64 characters.

use serde::Serialize;
use ts_rs::TS;

/// Where a quote was found.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct QuoteMatch {
    /// Start offset (UTF-16 code units) in the searched text.
    pub start: u32,
    /// End offset (exclusive).
    pub end: u32,
    /// 0..1; 1 is an exact match with matching context.
    pub score: f32,
    /// True when the quote occurs exactly; false for a fuzzy match.
    pub exact: bool,
}

/// Longest pattern Bitap handles in one machine word.
const WORD: usize = 64;

/// Find `quote` in `text`. `prefix`/`suffix` are the stored context and
/// `hint` the old start offset (if any); both only break ties between
/// several exact occurrences. Returns None when nothing close enough exists.
pub fn find_quote(
    text: &[u16],
    quote: &[u16],
    prefix: &[u16],
    suffix: &[u16],
    hint: Option<u32>,
) -> Option<QuoteMatch> {
    if quote.is_empty() || quote.len() > text.len() + quote.len() / 4 {
        return None;
    }

    // 1. Exact occurrences, scored by context and distance to the hint.
    let mut best: Option<QuoteMatch> = None;
    for start in occurrences(text, quote) {
        let end = start + quote.len();
        let before = common_suffix(&text[..start], prefix) as f32 / prefix.len().max(1) as f32;
        let after = common_prefix(&text[end..], suffix) as f32 / suffix.len().max(1) as f32;
        let context = if prefix.is_empty() && suffix.is_empty() {
            1.0
        } else {
            (before + after) / 2.0
        };
        let near = match hint {
            Some(h) => 1.0 - ((start as f32 - h as f32).abs() / text.len().max(1) as f32).min(1.0),
            None => 1.0,
        };
        let score = 0.75 + 0.2 * context + 0.05 * near;
        if best.as_ref().is_none_or(|b| score > b.score) {
            best = Some(QuoteMatch {
                start: start as u32,
                end: end as u32,
                score,
                exact: true,
            });
        }
    }
    if best.is_some() {
        return best;
    }

    // 2-3. Same characters ignoring whitespace, then fuzzy, on folded text.
    let (ftext, map) = fold_ws(text);
    let (fquote, _) = fold_ws(quote);
    let fquote = &fquote[..];
    if fquote.is_empty() || ftext.is_empty() {
        return None;
    }
    let back = |m: QuoteMatch, exact: bool, score: f32| QuoteMatch {
        start: map[m.start as usize] as u32,
        end: (map[(m.end as usize).saturating_sub(1).min(map.len() - 1)] + 1) as u32,
        score,
        exact,
    };
    if let Some(start) = occurrences(&ftext, fquote)
        .into_iter()
        .min_by_key(|&s| hint.map_or(0, |h| (map[s] as i64 - h as i64).unsigned_abs()))
    {
        let m = QuoteMatch {
            start: start as u32,
            end: (start + fquote.len()) as u32,
            score: 0.74,
            exact: true,
        };
        return Some(back(m, true, 0.74));
    }
    fuzzy(&ftext, fquote).map(|m| {
        let score = m.score;
        back(m, false, score)
    })
}

/// Remove all whitespace. Returns the folded text and, for each of its
/// units, the offset of that unit in the original.
fn fold_ws(text: &[u16]) -> (Vec<u16>, Vec<usize>) {
    let is_ws = |c: u16| matches!(c, 0x20 | 0x09 | 0x0a | 0x0d | 0xa0);
    let mut out = Vec::with_capacity(text.len());
    let mut map = Vec::with_capacity(text.len());
    for (i, &c) in text.iter().enumerate() {
        if !is_ws(c) {
            out.push(c);
            map.push(i);
        }
    }
    (out, map)
}

/// All start offsets where `needle` occurs exactly.
fn occurrences(hay: &[u16], needle: &[u16]) -> Vec<usize> {
    if needle.len() > hay.len() {
        return Vec::new();
    }
    let first = needle[0];
    (0..=hay.len() - needle.len())
        .filter(|&i| hay[i] == first && &hay[i..i + needle.len()] == needle)
        .collect()
}

fn common_suffix(a: &[u16], b: &[u16]) -> usize {
    a.iter()
        .rev()
        .zip(b.iter().rev())
        .take_while(|(x, y)| fold(**x) == fold(**y))
        .count()
}

fn common_prefix(a: &[u16], b: &[u16]) -> usize {
    a.iter()
        .zip(b.iter())
        .take_while(|(x, y)| fold(**x) == fold(**y))
        .count()
}

/// Case- and whitespace-insensitive comparison for ASCII (enough for context).
fn fold(c: u16) -> u16 {
    match c {
        0x41..=0x5a => c + 32,
        0x09 | 0x0a | 0x0d => 0x20,
        _ => c,
    }
}

/// Allowed edits for a pattern: about one in eight characters, at least one.
fn max_errors(len: usize) -> usize {
    (len / 8).clamp(1, 12)
}

fn fuzzy(text: &[u16], quote: &[u16]) -> Option<QuoteMatch> {
    if quote.len() <= WORD {
        let k = max_errors(quote.len());
        let (end, errors) = bitap(text, quote, k)?;
        let start = match_start(text, quote, end, k);
        return Some(QuoteMatch {
            start: start as u32,
            end: (end + 1) as u32,
            score: 0.7 * (1.0 - errors as f32 / quote.len() as f32),
            exact: false,
        });
    }
    // Long quote: anchor its head and its tail separately; accept when the
    // tail lands after the head at about the right distance.
    let head = &quote[..WORD];
    let tail = &quote[quote.len() - WORD..];
    let k = max_errors(WORD);
    let (head_end, head_err) = bitap(text, head, k)?;
    let head_start = match_start(text, head, head_end, k);
    let from = head_start + quote.len() / 2;
    if from >= text.len() {
        return None;
    }
    let (tail_end_rel, tail_err) = bitap(&text[from..], tail, k)?;
    let end = from + tail_end_rel + 1;
    let span = end - head_start;
    let expected = quote.len();
    if span.abs_diff(expected) > expected / 4 {
        return None;
    }
    let errors = head_err + tail_err;
    Some(QuoteMatch {
        start: head_start as u32,
        end: end as u32,
        score: 0.7 * (1.0 - errors as f32 / (2 * WORD) as f32),
        exact: false,
    })
}

/// Where an approximate match that ends at `end` starts. Insertions and
/// deletions change its length, so run the matcher backwards: reverse the
/// text before `end` and the pattern, and the reversed match's end is our start.
fn match_start(text: &[u16], pattern: &[u16], end: usize, k: usize) -> usize {
    let from = (end + 1).saturating_sub(pattern.len() + k);
    let window: Vec<u16> = text[from..=end].iter().rev().copied().collect();
    let reversed: Vec<u16> = pattern.iter().rev().copied().collect();
    match bitap(&window, &reversed, k) {
        Some((rev_end, _)) => end - rev_end,
        None => (end + 1).saturating_sub(pattern.len()),
    }
}

/// Wu-Manber approximate Bitap. Returns the end offset (inclusive) of the
/// best match and its number of errors, preferring fewer errors, then the
/// earliest position.
fn bitap(text: &[u16], pattern: &[u16], k: usize) -> Option<(usize, usize)> {
    let m = pattern.len();
    if m == 0 || m > WORD {
        return None;
    }
    // Mask of positions where each character occurs in the pattern.
    // (Bit i set = pattern[i] matches.) Characters are folded for case.
    let mask_for = |c: u16| -> u64 {
        let c = fold(c);
        let mut mask = 0u64;
        for (i, &p) in pattern.iter().enumerate() {
            if fold(p) == c {
                mask |= 1 << i;
            }
        }
        mask
    };
    let accept = 1u64 << (m - 1);
    // r[d]: bit i set = pattern[..=i] matches a suffix of the text read so
    // far with at most d errors.
    let mut r: Vec<u64> = (0..=k)
        .map(|d| if d == 0 { 0 } else { (1u64 << d) - 1 })
        .collect();
    let mut best: Option<(usize, usize)> = None;
    for (pos, &c) in text.iter().enumerate() {
        let mask = mask_for(c);
        let mut prev_old = r[0];
        r[0] = ((r[0] << 1) | 1) & mask;
        for d in 1..=k {
            let old = r[d];
            // match | substitution | insertion (skip a text char) | deletion (skip a pattern char)
            r[d] = (((old << 1) | 1) & mask)
                | ((prev_old << 1) | 1)
                | prev_old
                | ((r[d - 1] << 1) | 1);
            prev_old = old;
        }
        for (d, row) in r.iter().enumerate() {
            if row & accept != 0 {
                if best.is_none_or(|(_, e)| d < e) {
                    best = Some((pos, d));
                }
                break;
            }
        }
        if let Some((_, 0)) = best {
            break;
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;

    fn u(s: &str) -> Vec<u16> {
        s.encode_utf16().collect()
    }

    fn find(
        text: &str,
        quote: &str,
        prefix: &str,
        suffix: &str,
        hint: Option<u32>,
    ) -> Option<QuoteMatch> {
        find_quote(&u(text), &u(quote), &u(prefix), &u(suffix), hint)
    }

    fn slice(text: &str, m: &QuoteMatch) -> String {
        String::from_utf16(&u(text)[m.start as usize..m.end as usize]).unwrap()
    }

    #[test]
    fn finds_an_exact_quote() {
        let t = "Figures are often the clearest statement of a result.";
        let m = find(t, "clearest statement", "", "", None).unwrap();
        assert!(m.exact);
        assert_eq!(slice(t, &m), "clearest statement");
    }

    #[test]
    fn uses_context_to_choose_between_repeats() {
        let t = "the model is simple. later, the model is extended with noise.";
        let second = find(t, "the model", "later, ", " is extended", None).unwrap();
        assert_eq!(second.start, 28);
        let first = find(t, "the model", "", " is simple", None).unwrap();
        assert_eq!(first.start, 0);
    }

    #[test]
    fn uses_the_old_position_when_context_ties() {
        let t = "abc xyz abc xyz abc";
        assert_eq!(find(t, "abc", "", "", Some(15)).unwrap().start, 16);
        assert_eq!(find(t, "abc", "", "", Some(1)).unwrap().start, 0);
    }

    #[test]
    fn finds_a_quote_with_small_changes() {
        let t = "A highlight should answer one question: why will future you care about this line?";
        // A typo fixed in a new edition: "anwser" -> "answer".
        let m = find(t, "should anwser one question", "", "", None).unwrap();
        assert!(!m.exact);
        assert!(
            slice(t, &m).contains("answer one question"),
            "{}",
            slice(t, &m)
        );
    }

    #[test]
    fn finds_a_long_quote_whose_middle_changed() {
        let original = "Short sessions with full attention beat long sessions spent rereading the same paragraph, and a note in your own words beats a copied page.";
        let edited = format!(
            "Intro text. {} More text.",
            original.replace("rereading", "re-reading")
        );
        let m = find(&edited, original, "", "", None).unwrap();
        assert!(!m.exact);
        let found = slice(&edited, &m);
        assert!(found.starts_with("Short sessions"), "{found}");
        assert!(found.ends_with("copied page."), "{found}");
    }

    #[test]
    fn matches_across_different_whitespace() {
        // Highlighted when the line broke after "the"; now joined with a space.
        let t = "Figures are often the clearest  statement of a result.";
        let m = find(t, "the\nclearest statement", "", "", None).unwrap();
        assert!(m.exact);
        assert_eq!(slice(t, &m), "the clearest  statement");
        // And the other way round.
        let t2 = "often the\nclearest statement";
        let m2 = find(t2, "the clearest statement", "", "", None).unwrap();
        assert_eq!(slice(t2, &m2), "the\nclearest statement");
        // A space that appeared inside a formula.
        let t3 = "Sei x 0 ∈ R ein Punkt";
        assert_eq!(
            slice(t3, &find(t3, "x0 ∈ R", "", "", None).unwrap()),
            "x 0 ∈ R"
        );
    }

    #[test]
    fn gives_up_when_the_text_is_gone() {
        let t = "Completely different words about something else entirely.";
        assert!(find(t, "spaced repetition schedules reviews", "", "", None).is_none());
    }

    #[test]
    fn offsets_are_utf16_code_units() {
        // "é" is one code unit, the emoji two.
        let t = "café 🙂 notes are useful";
        let m = find(t, "notes", "", "", None).unwrap();
        assert_eq!(m.start, 8);
        assert_eq!(slice(t, &m), "notes");
    }

    #[test]
    fn ignores_case_in_fuzzy_matching() {
        let t = "THE INDEX IS A MAP OF WHAT THE AUTHOR THOUGHT MATTERED";
        let m = find(t, "the index is a map", "", "", None).unwrap();
        assert_eq!(m.start, 0);
    }
}
