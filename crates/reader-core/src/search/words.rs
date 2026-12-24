//! Text -> terms, with where each came from (UTF-16 offsets).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::stem::stem;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Token {
    pub term: String,
    /// The word before stemming, folded to lower case without accents.
    pub word: String,
    pub start: u32,
    pub end: u32,
}

/// What the index stores for a text: its terms, separated by spaces.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct IndexedText {
    pub terms: String,
    /// How many: the "document length" of BM25.
    pub count: u32,
}

/// Lower case without accents; ligatures from PDFs taken apart.
fn fold(c: char, out: &mut String) {
    match c {
        'ﬀ' => out.push_str("ff"),
        'ﬁ' => out.push_str("fi"),
        'ﬂ' => out.push_str("fl"),
        'ﬃ' => out.push_str("ffi"),
        'ﬄ' => out.push_str("ffl"),
        'ß' => out.push_str("ss"),
        'Æ' | 'æ' => out.push_str("ae"),
        'Œ' | 'œ' => out.push_str("oe"),
        _ => {
            for l in c.to_lowercase() {
                out.push(match l {
                    'à'..='å' | 'ā' | 'ă' | 'ą' => 'a',
                    'ç' | 'ć' | 'ĉ' | 'ċ' | 'č' => 'c',
                    'ď' | 'đ' => 'd',
                    'è'..='ë' | 'ē' | 'ĕ' | 'ė' | 'ę' | 'ě' => 'e',
                    'ĝ' | 'ğ' | 'ġ' | 'ģ' => 'g',
                    'ì'..='ï' | 'ĩ' | 'ī' | 'ĭ' | 'į' | 'ı' => 'i',
                    'ĺ' | 'ļ' | 'ľ' | 'ł' => 'l',
                    'ñ' | 'ń' | 'ņ' | 'ň' => 'n',
                    'ò'..='ö' | 'ø' | 'ō' | 'ŏ' | 'ő' => 'o',
                    'ŕ' | 'ŗ' | 'ř' => 'r',
                    'ś' | 'ŝ' | 'ş' | 'š' => 's',
                    'ţ' | 'ť' => 't',
                    'ù'..='ü' | 'ũ' | 'ū' | 'ŭ' | 'ů' | 'ű' | 'ų' => 'u',
                    'ý' | 'ÿ' => 'y',
                    'ź' | 'ż' | 'ž' => 'z',
                    // Combining accents, as in decomposed text.
                    '\u{300}'..='\u{36f}' => continue,
                    l => l,
                });
            }
        }
    }
}

fn is_cjk(c: char) -> bool {
    matches!(c, '\u{3040}'..='\u{30ff}' | '\u{3400}'..='\u{9fff}' | '\u{f900}'..='\u{faff}' | '\u{ac00}'..='\u{d7af}')
}

fn is_mark(c: char) -> bool {
    matches!(c, '\u{300}'..='\u{36f}' | '\u{ad}')
}

pub fn tokenize(text: &str) -> Vec<Token> {
    // Characters with their UTF-16 offsets.
    let mut at = 0u32;
    let chars: Vec<(char, u32)> = text
        .chars()
        .map(|c| {
            let here = at;
            at += c.len_utf16() as u32;
            (c, here)
        })
        .collect();
    let offset = |i: usize| chars.get(i).map_or(at, |c| c.1);
    let get = |i: usize| chars.get(i).map_or(' ', |c| c.0);

    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i].0;
        if is_cjk(c) {
            // No spaces between words: index overlapping pairs.
            let next = get(i + 1);
            let alone = !is_cjk(next) && (i == 0 || !is_cjk(chars[i - 1].0));
            if is_cjk(next) || alone {
                let n = if alone { 1 } else { 2 };
                let term: String = chars[i..i + n].iter().map(|c| c.0).collect();
                out.push(Token {
                    word: term.clone(),
                    term,
                    start: offset(i),
                    end: offset(i + n),
                });
            }
            i += 1;
            continue;
        }
        if !c.is_alphanumeric() {
            i += 1;
            continue;
        }
        let start = i;
        let mut word = String::new();
        while i < chars.len() {
            let c = chars[i].0;
            if c.is_alphanumeric() && !is_cjk(c) {
                fold(c, &mut word);
                i += 1;
            } else if is_mark(c) {
                i += 1;
            } else if matches!(c, '\'' | '’') && get(i + 1).is_alphabetic() {
                // "don't" is one word; the 's of "author's" is not part of it.
                let s = matches!(get(i + 1), 's' | 'S') && !get(i + 2).is_alphanumeric();
                if s {
                    break;
                }
                i += 1;
            } else if c == '-' && get(i + 1) == '\n' && get(i + 2).is_lowercase() {
                // A word the printer hyphenated at the end of a line.
                i += 2;
            } else {
                break;
            }
        }
        let mut end = i;
        // Names that are nothing without their signs.
        if word.len() == 1 && get(i) == '+' && get(i + 1) == '+' {
            word.push_str("plusplus");
            end = i + 2;
        } else if matches!(word.as_str(), "c" | "f") && get(i) == '#' {
            word.push_str("sharp");
            end = i + 1;
        }
        if matches!(get(i), '\'' | '’') && end == i {
            i += 2; // the 's
        }
        i = i.max(end);
        if !word.is_empty() {
            out.push(Token {
                term: stem(&word),
                word,
                start: offset(start),
                end: offset(end),
            });
        }
    }
    out
}

pub fn index_text(text: &str) -> IndexedText {
    let tokens = tokenize(text);
    let mut terms = String::with_capacity(text.len());
    for t in &tokens {
        if !terms.is_empty() {
            terms.push(' ');
        }
        terms.push_str(&t.term);
    }
    IndexedText {
        terms,
        count: tokens.len() as u32,
    }
}
