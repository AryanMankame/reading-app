//! Input and output types of the layout pipeline (TypeScript types are
//! generated from these with ts-rs).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::types::PageRect;

/// A rectangle in page points (1/72 inch), origin top-left, y down.
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

impl Rect {
    pub fn x1(&self) -> f32 {
        self.x + self.w
    }
    pub fn y1(&self) -> f32 {
        self.y + self.h
    }
    pub fn union(&self, o: &Rect) -> Rect {
        let x = self.x.min(o.x);
        let y = self.y.min(o.y);
        Rect {
            x,
            y,
            w: self.x1().max(o.x1()) - x,
            h: self.y1().max(o.y1()) - y,
        }
    }
    pub fn area(&self) -> f32 {
        self.w.max(0.0) * self.h.max(0.0)
    }
    pub fn intersection_area(&self, o: &Rect) -> f32 {
        let w = self.x1().min(o.x1()) - self.x.max(o.x);
        let h = self.y1().min(o.y1()) - self.y.max(o.y);
        if w <= 0.0 || h <= 0.0 { 0.0 } else { w * h }
    }
    pub fn center(&self) -> (f32, f32) {
        (self.x + self.w / 2.0, self.y + self.h / 2.0)
    }
    pub fn contains_point(&self, x: f32, y: f32) -> bool {
        x >= self.x && x <= self.x1() && y >= self.y && y <= self.y1()
    }
    /// As fractions of a page.
    pub fn to_page(&self, width: f32, height: f32) -> PageRect {
        PageRect {
            x: self.x / width,
            y: self.y / height,
            w: self.w / width,
            h: self.h / height,
        }
    }
}

/// A font used on a page, as PDF.js reports it.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct FontInfo {
    /// PostScript name, e.g. "TACTGM+NimbusRomNo9L-Medi".
    pub name: String,
    /// Generic family from PDF.js ("serif", "sans-serif", "monospace").
    pub family: String,
}

/// A run of text drawn with one font at one position (a PDF.js text item).
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TextRun {
    pub text: String,
    /// Left edge of the run.
    pub x: f32,
    /// Baseline, measured from the top of the page.
    pub baseline: f32,
    pub width: f32,
    /// Font size in points.
    pub size: f32,
    /// Index into `PageInput::fonts`.
    pub font: u32,
    /// Not horizontal (rotated or vertical text).
    #[serde(default)]
    pub rotated: bool,
    /// Relative glyph widths per UTF-16 unit, for placing characters within
    /// the run (measured by the platform). Equal widths when missing.
    #[serde(default)]
    #[ts(optional)]
    pub weights: Option<Vec<f32>>,
}

/// Everything the layout pipeline needs about one page.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PageInput {
    /// Zero-based page index.
    pub index: u32,
    pub width: f32,
    pub height: f32,
    pub fonts: Vec<FontInfo>,
    pub runs: Vec<TextRun>,
    /// Bounding boxes of images and vector drawings (for figure detection).
    #[serde(default)]
    pub graphics: Vec<Rect>,
}

/// What a block of the page is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename_all = "snake_case")]
pub enum BlockKind {
    Heading,
    Paragraph,
    ListItem,
    Caption,
    Footnote,
    Reference,
    Figure,
    Equation,
    /// Tables and code: only EPUBs mark them, so far.
    Table,
    Code,
    /// Running header or footer (including page numbers): not part of the text flow.
    Header,
    Footer,
    Other,
}

/// A block on a laid-out page: a range of the page text plus its features.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct LayoutBlock {
    /// Range in the page text, UTF-16 units.
    pub start: u32,
    pub end: u32,
    pub bbox: PageRect,
    pub kind: BlockKind,
    /// Dominant font size (points).
    pub size: f32,
    /// Share of characters in a bold font (0..1).
    pub bold: f32,
    /// Share of characters in a math font (0..1).
    pub math: f32,
    pub lines: u32,
}

/// A page laid out in reading order.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct PageLayout {
    pub page: u32,
    /// The page's text in reading order. Lines end with '\n'.
    pub text: String,
    /// x, y, w, h per UTF-16 unit of `text`, as fractions of the page.
    pub boxes: Vec<f32>,
    pub blocks: Vec<LayoutBlock>,
}

/// A block of the document model (the core data model of the app).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct Block {
    /// Stable id: survives re-parsing the same file (see ids.rs).
    pub id: String,
    pub page: u32,
    /// Position in the whole book's reading order.
    pub order: u32,
    pub kind: BlockKind,
    /// Heading level (1 = top); 0 for other blocks.
    pub level: u8,
    pub text: String,
    pub bbox: PageRect,
    /// The heading this block belongs under.
    pub parent_id: Option<String>,
    /// Range of this block in its page's text (UTF-16 units).
    pub start: u32,
    pub end: u32,
}

/// The parsed book.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct DocumentModel {
    pub parser_version: u32,
    pub page_count: u32,
    /// Body text size (points): the most common size, weighted by characters.
    pub body_size: f32,
    /// All blocks in reading order, headers and footers excluded.
    pub blocks: Vec<Block>,
}

/// Tunable thresholds of the pipeline (in ems of the local font size unless
/// noted). The defaults are what the app uses; the benchmark varies them to
/// test that highlights survive a changed parser.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LayoutConfig {
    /// A horizontal gap wider than this ends a line (column gutters, table cells).
    pub line_gap: f32,
    /// Narrowest vertical band accepted as a column gutter.
    pub column_gap: f32,
    /// Each side of a column cut must be at least this share of the region width.
    pub column_min_share: f32,
    /// Narrowest horizontal band the XY-cut splits at.
    pub row_gap: f32,
    /// Extra vertical space (beyond the page's usual line spacing) that starts a paragraph.
    pub paragraph_gap: f32,
}

impl Default for LayoutConfig {
    fn default() -> Self {
        Self {
            line_gap: 0.7,
            column_gap: 0.8,
            column_min_share: 0.125,
            row_gap: 0.35,
            paragraph_gap: 0.35,
        }
    }
}
