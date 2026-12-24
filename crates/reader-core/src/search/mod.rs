//! Search: words, ranking and snippets.
//!
//! SQLite's FTS5 stores the index and finds the paragraphs that contain the
//! query's words. Everything that decides *how good* a result is lives here:
//!
//! 1. `words` splits text into terms ("Vectors" -> "vector"). The index is
//!    fed these terms, so index and query can never disagree.
//! 2. `query` turns what the reader typed into terms and an FTS5 query.
//! 3. `rank` scores candidates with BM25 (docs/adr/0020).
//! 4. `snippet` picks the part of the paragraph worth showing.

mod query;
mod rank;
mod snippet;
mod stem;
mod words;

pub use query::{ParsedQuery, QueryTerm, parse_query};
pub use rank::{Candidate, IndexStats, RankedHit, rank};
pub use words::{IndexedText, Token, index_text, tokenize};

/// Bumped when terms come out differently, so that books are indexed again.
pub const SEARCH_VERSION: u32 = 1;

#[cfg(test)]
mod tests;
