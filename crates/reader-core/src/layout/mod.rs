//! The document parsing pipeline: from PDF text runs to a `DocumentModel`
//! of blocks in reading order with stable ids.
//!
//! ```text
//! runs --lines.rs--> lines --xycut.rs--> reading order --page.rs--> blocks + page text
//!      (graphics.rs: figure regions join the XY-cut as boxes)
//! pages --document.rs--> headers/footers removed, headings + levels, references, ids, parents
//! ```
//!
//! docs/adr/0015-parsing-pipeline.md explains the choices.

pub mod classify;
pub mod detector;
pub mod document;
pub mod fonts;
pub mod graphics;
pub mod ids;
pub mod lines;
pub mod page;
pub mod types;
pub mod xycut;

pub use document::Analyzer;
pub use page::{layout_page, layout_page_with};
pub use types::*;
