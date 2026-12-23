//! EPUB parser: a zip of XHTML in, our own blocks out.
//!
//! 1. `zip`      reads the container (central directory, inflate, size limits)
//! 2. `package`  finds the package file, then metadata, spine, contents, cover
//! 3. `xml`      a small forgiving tree for XHTML as it occurs in real books
//! 4. `css`      the few publisher rules we honour (bold, italic, hidden, ...)
//! 5. `content`  turns each chapter into blocks with inline styles
//!
//! Nothing in a book is ever executed or fetched: scripts are skipped, and
//! only files inside the container can be referenced.

mod content;
mod css;
mod image;
mod package;
pub mod types;
mod xml;
mod zip;

pub use package::Epub;
pub use types::*;

#[cfg(test)]
mod tests;
