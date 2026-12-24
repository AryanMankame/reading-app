//! The part of a paragraph worth showing under a result.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::rank::tightest;
use super::words::Token;

/// About two lines on a phone.
const WORDS: usize = 28;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Snippet {
    pub text: String,
    /// Ranges of `text` (UTF-16) to highlight.
    pub marks: Vec<(u32, u32)>,
}

pub fn make(text: &str, tokens: &[Token], found: &[(usize, u32)]) -> Snippet {
    // Around the place where the words stand closest, with a little before.
    let (a, b, _) = tightest(found).unwrap_or((0, 0, 0));
    let b = b.min(a + WORDS - 1);
    let lead = ((WORDS - (b - a + 1)) / 3).min(a);
    let mut first = a - lead;
    let last = (first + WORDS - 1).min(tokens.len() - 1);
    // Near the end of the paragraph, use the room for what comes before.
    first = first.min(last.saturating_sub(WORDS - 1));

    let units: Vec<u16> = text.encode_utf16().collect();
    let whole_end = last + 1 == tokens.len();
    let from = if first == 0 {
        0
    } else {
        tokens[first].start as usize
    };
    let to = if whole_end {
        units.len()
    } else {
        tokens[last].end as usize
    };

    let mut out: Vec<u16> = Vec::new();
    if first > 0 {
        out.extend("… ".encode_utf16());
    }
    // Copy with white space made single, noting where each unit went.
    let mut place = vec![0u32; to - from + 1];
    for i in from..to {
        place[i - from] = out.len() as u32;
        let c = char::from_u32(units[i] as u32);
        if c.is_some_and(|c| c.is_whitespace() || c == '\u{fffc}' || c.is_control()) {
            if !matches!(out.last(), None | Some(0x20)) {
                out.push(0x20);
            }
        } else {
            out.push(units[i]);
        }
    }
    while out.last() == Some(&0x20) {
        out.pop();
    }
    place[to - from] = out.len() as u32;
    let marks = found
        .iter()
        .filter(|(i, _)| (first..=last).contains(i))
        .map(|&(i, _)| {
            let t = &tokens[i];
            (
                place[t.start as usize - from],
                place[(t.end as usize - from).min(to - from)],
            )
        })
        .collect();
    if !whole_end {
        out.extend(" …".encode_utf16());
    }
    Snippet {
        text: String::from_utf16_lossy(&out),
        marks,
    }
}
