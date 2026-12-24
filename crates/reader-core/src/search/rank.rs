//! BM25, and what we add to it.
//!
//! For each query term, a paragraph earns
//!
//! ```text
//!              tf · (k1 + 1)
//! idf · ─────────────────────────────    idf = ln(1 + (N − df + ½) / (df + ½))
//!       tf + k1 · (1 − b + b · len/avg)
//! ```
//!
//! * **idf**: a rare word tells more than a common one. `df` of `N`
//!   paragraphs contain it.
//! * **tf** counts the word here, but with diminishing returns: the tenth
//!   mention adds little (`k1`).
//! * **len/avg**: a mention in a long paragraph means less (`b`).
//!
//! The sum is multiplied by the kind of block (a heading that contains the
//! words is probably where the book explains them) and by how close together
//! the words stand.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::query::ParsedQuery;
use super::snippet::{self, Snippet};
use super::words::{Token, tokenize};
use crate::layout::types::BlockKind;

const K1: f64 = 1.2;
/// Paragraphs differ less in length than whole documents (where 0.75 is
/// usual), and very short ones are rarely the best answer.
const B: f64 = 0.4;
/// Up to this much extra when all words stand side by side.
const NEARNESS: f64 = 0.6;

fn kind_weight(kind: BlockKind) -> f64 {
    match kind {
        BlockKind::Caption => 1.1,
        // Headings: see `heading_weight`.
        BlockKind::Reference => 0.6,
        BlockKind::Footnote => 0.85,
        BlockKind::Header | BlockKind::Footer => 0.2,
        _ => 1.0,
    }
}

/// A heading counts for more, the more of it was asked for: "Linear
/// Independence" is about it, "Injective Transformations and Linear
/// Independence" also about something else.
fn heading_weight(matching: usize, words: usize) -> f64 {
    1.3 + 1.2 * matching as f64 / words.max(1) as f64
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Candidate {
    pub text: String,
    pub kind: BlockKind,
}

/// Numbers about the whole index.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct IndexStats {
    /// Paragraphs, and their average number of terms.
    pub blocks: f64,
    pub average: f64,
    /// For each query term, how many paragraphs contain it.
    pub df: Vec<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct RankedHit {
    /// Which candidate.
    pub index: u32,
    pub score: f64,
    pub snippet: Snippet,
    /// The words that matched best, as a range of the block's text.
    pub start: u32,
    pub end: u32,
}

/// Tokens that match, by number, each with the query terms it matches (a bit set).
pub(super) type Found = Vec<(usize, u32)>;

/// Which query terms each token matches (as a bit set).
pub(super) fn matches(tokens: &[Token], q: &ParsedQuery) -> Vec<(usize, u32)> {
    let mut out = Vec::new();
    for (i, t) in tokens.iter().enumerate() {
        let mut bits = 0;
        for (k, term) in q.terms.iter().enumerate() {
            let begins =
                |p: &String| t.term.starts_with(p.as_str()) || t.word.starts_with(p.as_str());
            if t.term == term.term
                || term.also.contains(&t.term)
                || term.prefix.as_ref().is_some_and(begins)
            {
                bits |= 1 << k;
            }
        }
        if bits != 0 {
            out.push((i, bits));
        }
    }
    out
}

/// The shortest run of tokens containing as many different terms as possible:
/// (first, last, bits).
pub(super) fn tightest(found: &[(usize, u32)]) -> Option<(usize, usize, u32)> {
    let all = found.iter().fold(0, |a, f| a | f.1);
    let mut best: Option<(usize, usize, u32)> = None;
    let mut count = [0u32; 32];
    let mut have = 0u32;
    let mut lo = 0;
    for &(end, bits) in found {
        for (k, c) in count.iter_mut().enumerate() {
            *c += bits >> k & 1;
        }
        have |= bits;
        while have == all {
            let (start, first) = found[lo];
            if best.is_none_or(|(a, b, _)| end - start < b - a) {
                best = Some((start, end, all));
            }
            for (k, c) in count.iter_mut().enumerate() {
                *c -= first >> k & 1;
                if *c == 0 {
                    have &= !(1 << k);
                }
            }
            lo += 1;
        }
    }
    best
}

fn has_phrases(tokens: &[Token], q: &ParsedQuery) -> bool {
    q.phrases.iter().all(|p| {
        let words: Vec<&str> = p
            .iter()
            .map(|&i| q.terms[i as usize].term.as_str())
            .collect();
        tokens
            .windows(words.len())
            .any(|w| w.iter().zip(&words).all(|(t, x)| t.term == *x))
    })
}

pub fn rank(
    q: &ParsedQuery,
    stats: &IndexStats,
    candidates: &[Candidate],
    limit: usize,
) -> Vec<RankedHit> {
    let idf: Vec<f64> = (0..q.terms.len())
        .map(|k| {
            let df = stats
                .df
                .get(k)
                .copied()
                .unwrap_or(0.0)
                .clamp(0.0, stats.blocks);
            (1.0 + (stats.blocks - df + 0.5) / (df + 0.5)).ln()
        })
        .collect();
    let mut hits: Vec<(f64, usize, Vec<Token>, Found)> = Vec::new();
    for (index, c) in candidates.iter().enumerate() {
        let tokens = tokenize(&c.text);
        let found = matches(&tokens, q);
        if found.is_empty() || !has_phrases(&tokens, q) {
            continue;
        }
        let len = tokens.len() as f64 / stats.average.max(1.0);
        let mut score = 0.0;
        for (k, idf) in idf.iter().enumerate() {
            let tf = found.iter().filter(|f| f.1 >> k & 1 == 1).count() as f64;
            score += idf * tf * (K1 + 1.0) / (tf + K1 * (1.0 - B + B * len));
        }
        let Some((a, b, bits)) = tightest(&found) else {
            continue;
        };
        let words = bits.count_ones() as f64;
        if words > 1.0 {
            // 1 when side by side, falling as other words come between.
            let spread = ((b - a + 1) as f64 / words).max(1.0);
            let share = words / q.terms.len() as f64;
            score *= 1.0 + NEARNESS * share / spread;
        }
        score *= if c.kind == BlockKind::Heading {
            heading_weight(found.len(), tokens.len())
        } else {
            kind_weight(c.kind)
        };
        hits.push((score, index, tokens, found));
    }
    // Equal scores keep the order they came in, so results do not flicker.
    hits.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
    hits.truncate(limit);
    hits.into_iter()
        .map(|(score, index, tokens, found)| {
            let (a, b, _) = tightest(&found).unwrap_or((0, 0, 0));
            // Far apart: show the first of them rather than half a page.
            let b = if b - a > 12 { a } else { b };
            RankedHit {
                index: index as u32,
                score,
                snippet: snippet::make(&candidates[index].text, &tokens, &found),
                start: tokens[a].start,
                end: tokens[b].end,
            }
        })
        .collect()
}
