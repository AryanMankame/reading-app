//! # reader-core
//!
//! All document logic for the reader app lives here: the document model,
//! PDF layout analysis, the EPUB parser, highlight anchoring and search
//! ranking. This crate must never depend on React, Tauri, the browser or any
//! other platform. Platform wrappers (`reader-wasm` today, Tauri commands
//! later) translate between their world and the plain functions below.
//!
//! M0 only contains the plumbing needed to prove the bridge works end to end:
//! a version string, a hello call and UUID v7 generation.

pub mod anchor;
pub mod epub;
pub mod id;
pub mod layout;
pub mod search;
pub mod types;

pub use anchor::{QuoteMatch, find_quote};
pub use id::{IdError, uuid_v7};
pub use types::{
    Book, BookFormat, Bookmark, CoreInfo, Greeting, Highlight, HighlightColor, HighlightSelectors,
    HighlightStyle, PagePiece, PageRect, ReadingPos,
};

/// Version of this crate, baked in at compile time.
pub const CORE_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Version of the document parser. Stored on every book so that a later
/// parser change can trigger a re-parse and a re-anchor of highlights.
/// Bumped whenever parser output (blocks, ids, reading order) can change.
pub const PARSER_VERSION: u32 = 2;

/// Static facts about the core, shown in the UI and debug overlay.
pub fn core_info() -> CoreInfo {
    CoreInfo {
        core_version: CORE_VERSION.to_string(),
        parser_version: PARSER_VERSION,
        search_version: search::SEARCH_VERSION,
    }
}

/// The M0 "hello world" call. It proves that a string can go from the UI into
/// Rust and a typed struct can come back out.
pub fn hello(name: &str) -> Greeting {
    let name = name.trim();
    let name = if name.is_empty() { "reader" } else { name };
    Greeting {
        message: format!("Hello, {name}, from reader-core {CORE_VERSION}"),
        core_version: CORE_VERSION.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hello_includes_name_and_version() {
        let g = hello("Ada");
        assert!(g.message.contains("Ada"));
        assert!(g.message.contains(CORE_VERSION));
        assert_eq!(g.core_version, CORE_VERSION);
    }

    #[test]
    fn hello_with_blank_name_uses_default() {
        assert!(hello("   ").message.starts_with("Hello, reader,"));
    }

    #[test]
    fn core_info_reports_versions() {
        let info = core_info();
        assert_eq!(info.core_version, CORE_VERSION);
        assert_eq!(info.parser_version, PARSER_VERSION);
    }
}
