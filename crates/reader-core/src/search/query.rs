//! What the reader typed -> terms, and the FTS5 query that finds candidates.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::stem::stem;
use super::words::tokenize;

/// Words so common that they say nothing about what is looked for.
const STOP: [&str; 38] = [
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from", "had", "has", "have",
    "he", "his", "i", "in", "is", "it", "its", "not", "of", "on", "or", "she", "that", "the",
    "their", "they", "this", "to", "was", "were", "which", "with", "you", "your",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct QueryTerm {
    pub term: String,
    /// The word is still being typed: it also matches as a beginning.
    pub prefix: Option<String>,
    /// Terms the word may become when finished ("connecti" -> "connect").
    pub also: Vec<String>,
    /// FTS5 query for this term alone.
    pub fts: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ParsedQuery {
    pub terms: Vec<QueryTerm>,
    /// Groups of term numbers that must stand next to each other ("in quotes").
    pub phrases: Vec<Vec<u32>>,
    /// FTS5 query for paragraphs with every word, and with any of them.
    pub all: String,
    pub any: String,
}

/// Endings that stemming removes, to finish a half-typed word with.
const ENDINGS: [&str; 25] = [
    "ing", "ings", "ed", "ion", "ions", "ation", "ations", "ational", "ization", "ness", "ment",
    "ments", "able", "ive", "ity", "ally", "ence", "ences", "ance", "ances", "ency", "ancy",
    "ical", "ism", "ly",
];

/// The index holds "connect", not "connection", so the beginning "connecti"
/// matches nothing by itself. Finish it with every ending it may be in the
/// middle of, and keep the stems that come out.
fn finished(word: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    if !word.is_ascii() {
        return out;
    }
    for e in ENDINGS {
        for k in 1..e.len() {
            if word.len() > k + 2 && word.ends_with(&e[..k]) {
                let s = stem(&format!("{word}{}", &e[k..]));
                if s.len() < word.len() && s.len() > 2 && word.starts_with(&s) && !out.contains(&s)
                {
                    out.push(s);
                }
            }
        }
    }
    out
}

/// Terms hold only letters and digits, so they are safe inside quotes.
fn fts(term: &str, prefix: Option<&String>, also: &[String]) -> String {
    let mut any: Vec<String> = Vec::new();
    if prefix.is_none_or(|p| p != term) {
        any.push(format!("\"{term}\""));
    }
    any.extend(prefix.map(|p| format!("\"{p}\"*")));
    let others = also.iter().filter(|a| *a != term);
    any.extend(others.map(|a| format!("\"{a}\"")));
    if any.len() == 1 {
        any.remove(0)
    } else {
        format!("({})", any.join(" OR "))
    }
}

pub fn parse_query(input: &str) -> ParsedQuery {
    let input = input.replace(['“', '”', '„'], "\"");
    let mut terms: Vec<QueryTerm> = Vec::new();
    let mut phrases: Vec<Vec<u32>> = Vec::new();
    let mut stopped: Vec<QueryTerm> = Vec::new();
    let parts: Vec<&str> = input.split('"').collect();
    for (i, part) in parts.iter().enumerate() {
        // Odd parts are inside quotes; an unclosed quote is still being typed.
        let quoted = i % 2 == 1 && i + 1 < parts.len();
        let open_end = i + 1 == parts.len() && !part.ends_with(char::is_whitespace);
        let tokens = tokenize(part);
        let mut phrase = Vec::new();
        let last = tokens.len().wrapping_sub(1);
        for (k, t) in tokens.into_iter().enumerate() {
            // One letter would match nearly everything as a beginning.
            let typing = open_end && k == last && t.word.chars().count() >= 2;
            let prefix = typing.then(|| t.word.clone());
            let also = prefix.as_deref().map(finished).unwrap_or_default();
            let term = QueryTerm {
                fts: fts(&t.term, prefix.as_ref(), &also),
                term: t.term,
                prefix,
                also,
            };
            if quoted {
                phrase.push(terms.len() as u32);
                terms.push(term);
            } else if STOP.contains(&t.word.as_str()) {
                stopped.push(term);
            } else if let Some(same) = terms.iter_mut().find(|x| x.term == term.term) {
                if term.prefix.is_some() {
                    *same = term;
                }
            } else {
                terms.push(term);
            }
        }
        if phrase.len() > 1 {
            phrases.push(phrase);
        }
    }
    // "to be or not to be": common words are all there is.
    if terms.is_empty() {
        terms = stopped;
        terms.dedup();
    }
    terms.truncate(12);
    phrases.retain(|p| p.iter().all(|&i| i < 12));

    let mut each: Vec<String> = Vec::new();
    for (i, t) in terms.iter().enumerate() {
        match phrases.iter().find(|p| p.contains(&(i as u32))) {
            Some(p) if p[0] == i as u32 => {
                let words: Vec<&str> = p.iter().map(|&k| terms[k as usize].term.as_str()).collect();
                each.push(format!("\"{}\"", words.join(" ")));
            }
            Some(_) => {}
            None => each.push(t.fts.clone()),
        }
    }
    ParsedQuery {
        all: each.join(" AND "),
        any: each.join(" OR "),
        terms,
        phrases,
    }
}
