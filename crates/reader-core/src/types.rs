//! Types shared with the UI.
//!
//! Every struct that crosses the core boundary derives `ts_rs::TS`. Running
//! `cargo test` regenerates the matching TypeScript files in
//! `apps/app/src/core-bridge/generated/`, so the UI and the core can never
//! silently drift apart (CI fails if the committed files are out of date).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Static facts about the core.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct CoreInfo {
    pub core_version: String,
    pub parser_version: u32,
    pub search_version: u32,
}

/// Result of the M0 hello call.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct Greeting {
    pub message: String,
    pub core_version: String,
}

/// File format of a book.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, rename_all = "lowercase")]
pub enum BookFormat {
    Pdf,
    Epub,
}

/// A book in the library. Times are Unix milliseconds.
///
/// Every row carries a UUID v7 `id` and `updated_at` so sync can be added
/// later without changing the schema (docs/adr/0006).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct Book {
    pub id: String,
    /// SHA-256 of the file, lowercase hex. Re-importing the same file finds this book.
    pub content_hash: String,
    pub format: BookFormat,
    pub title: String,
    pub authors: Vec<String>,
    pub page_count: u32,
    pub file_name: String,
    #[ts(type = "number")]
    pub file_size: u64,
    pub parser_version: u32,
    #[ts(type = "number")]
    pub added_at: i64,
    #[ts(type = "number | null")]
    pub last_opened_at: Option<i64>,
    /// 0..1, how far through the book the reader is.
    pub progress: f64,
    #[ts(type = "number")]
    pub updated_at: i64,
}

/// A bookmark on a page (and, once the parser exists, a block).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct Bookmark {
    pub id: String,
    pub book_id: String,
    pub block_id: Option<String>,
    /// Zero-based page index (PDF) or chapter (EPUB, whose pages depend on
    /// the screen and text size).
    pub page: u32,
    /// EPUB: characters (UTF-16) into the chapter's text. 0 for PDFs.
    pub offset: u32,
    pub label: String,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
}

/// Where the reader is in a book. `block_id` is filled in once the parser
/// (M4) gives every block a stable id; until then the page is the position.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct ReadingPos {
    pub book_id: String,
    pub block_id: Option<String>,
    /// Page (PDF) or chapter (EPUB), as in `Bookmark`.
    pub page: u32,
    pub offset: u32,
    #[ts(type = "number")]
    pub updated_at: i64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn book_serialises_in_camel_case_with_lowercase_format() {
        let book = Book {
            id: "01".into(),
            content_hash: "ab".into(),
            format: BookFormat::Pdf,
            title: "T".into(),
            authors: vec!["A".into()],
            page_count: 3,
            file_name: "t.pdf".into(),
            file_size: 10,
            parser_version: 0,
            added_at: 1,
            last_opened_at: None,
            progress: 0.5,
            updated_at: 1,
        };
        let json = serde_json::to_value(&book).unwrap();
        assert_eq!(json["format"], "pdf");
        assert_eq!(json["contentHash"], "ab");
        assert!(json["lastOpenedAt"].is_null());
    }
}

/// How an annotation is drawn.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, rename_all = "lowercase")]
pub enum HighlightStyle {
    Highlight,
    Underline,
    Strike,
}

/// The five annotation colours.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, rename_all = "lowercase")]
pub enum HighlightColor {
    Yellow,
    Green,
    Blue,
    Pink,
    Purple,
}

/// A rectangle on a page, as fractions of the page width and height (0..1),
/// so it is independent of zoom and screen size.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PageRect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// The part of a highlight on one page: character offsets into that page's
/// text (UTF-16 units), the exact text there, and where it is drawn.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct PagePiece {
    /// Zero-based page index.
    pub page: u32,
    pub start: u32,
    pub end: u32,
    pub exact: String,
    pub rects: Vec<PageRect>,
}

/// Every way of finding a highlight again (W3C Web Annotation selectors):
/// the block it is in (from the parser, M4), the quote with its context,
/// and per-page positions and rectangles.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct HighlightSelectors {
    pub block_id: Option<String>,
    pub block_start: Option<u32>,
    pub block_end: Option<u32>,
    pub quote: String,
    /// About 32 characters before the quote.
    pub prefix: String,
    /// About 32 characters after the quote.
    pub suffix: String,
    pub pieces: Vec<PagePiece>,
}

/// A highlight, underline or strike-through, with an optional note.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct Highlight {
    pub id: String,
    pub book_id: String,
    pub style: HighlightStyle,
    pub color: HighlightColor,
    pub note: Option<String>,
    /// First page (for sorting and grouping).
    pub page: u32,
    pub selectors: HighlightSelectors,
    /// Could not be found in the text any more; kept, but not drawn.
    pub orphaned: bool,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
}
