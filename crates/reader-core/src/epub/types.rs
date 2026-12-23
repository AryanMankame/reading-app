//! The EPUB document model. Text offsets are UTF-16 units, like everywhere.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::layout::types::BlockKind;

/// Why a file cannot be opened. The message is shown to the reader.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EpubError {
    /// Not a readable zip, or the package is missing.
    Damaged(String),
    /// Copy-protected (DRM).
    Protected,
    /// Pages are fixed pictures (comics, some children's books).
    FixedLayout,
}

impl std::fmt::Display for EpubError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Damaged(why) => write!(f, "This EPUB is damaged: {why}."),
            Self::Protected => {
                f.write_str("This EPUB is copy-protected (DRM) and cannot be opened.")
            }
            Self::FixedLayout => {
                f.write_str("This EPUB has fixed-layout pages, which are not supported yet.")
            }
        }
    }
}
impl std::error::Error for EpubError {}

/// Inline style of a stretch of a block's text.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, rename_all = "camelCase")]
pub struct TextMark {
    pub start: u32,
    pub end: u32,
    pub bold: bool,
    pub italic: bool,
    pub code: bool,
    pub sup: bool,
    pub sub: bool,
    /// A place in this book (`chapter.xhtml#id`) or a web address.
    pub link: Option<String>,
}

/// An image. Inside text it stands at a U+FFFC character.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct EpubImage {
    /// Offset of its U+FFFC in the block's text.
    pub at: u32,
    /// Path inside the book; empty when the book does not contain the file.
    pub href: String,
    pub alt: String,
    /// Natural size in CSS pixels; 0 when unknown.
    pub width: u32,
    pub height: u32,
}

/// One table cell: a range of the block's text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct EpubCell {
    pub row: u32,
    pub col: u32,
    pub row_span: u32,
    pub col_span: u32,
    pub header: bool,
    pub start: u32,
    pub end: u32,
}

/// A block of a chapter, in reading order. It has no page or position until
/// it is laid out for a screen and text size.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct EpubBlock {
    /// Stable id (see layout/ids.rs), with the chapter in place of the page.
    pub id: String,
    pub chapter: u32,
    /// Position in the whole book.
    pub order: u32,
    pub kind: BlockKind,
    /// Heading level (1 = top); 0 for other blocks.
    pub level: u8,
    pub text: String,
    pub marks: Vec<TextMark>,
    pub images: Vec<EpubImage>,
    /// Only for tables.
    pub cells: Vec<EpubCell>,
    /// Nesting of lists and quotations around the block.
    pub indent: u8,
    pub quote: bool,
    pub centered: bool,
    /// "•" or "3." on the first block of a list item.
    pub marker: Option<String>,
    pub parent_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct EpubTocItem {
    pub title: String,
    /// The block it points at; null when the target does not exist.
    pub block_id: Option<String>,
    pub children: Vec<EpubTocItem>,
}

/// A parsed book.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct EpubBook {
    pub parser_version: u32,
    pub title: Option<String>,
    pub authors: Vec<String>,
    pub language: Option<String>,
    pub right_to_left: bool,
    /// Path of the cover image inside the book.
    pub cover: Option<String>,
    pub toc: Vec<EpubTocItem>,
    pub blocks: Vec<EpubBlock>,
    /// Link target (`chapter.xhtml#id`) -> block id.
    #[ts(type = "Record<string, string>")]
    pub anchors: std::collections::BTreeMap<String, String>,
    /// Problems that did not stop the book from opening.
    pub warnings: Vec<String>,
}
