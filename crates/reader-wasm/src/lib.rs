//! Thin wasm-bindgen wrapper around `reader-core` for the web build.
//!
//! Rules for this crate:
//! * No logic. Every function forwards to `reader-core`.
//! * Structs cross the boundary as JSON strings. The worker parses them into
//!   the TypeScript types that ts-rs generated from the same Rust structs.
//!   JSON keeps the wrapper tiny and dependency-free; if profiling ever shows
//!   it matters for large payloads (the document model in M3), we can switch
//!   individual calls to typed arrays.

use wasm_bindgen::prelude::*;

fn to_json<T: serde::Serialize>(value: &T) -> Result<String, JsError> {
    serde_json::to_string(value).map_err(|e| JsError::new(&e.to_string()))
}

/// JSON-encoded `CoreInfo`.
#[wasm_bindgen(js_name = coreInfo)]
pub fn core_info() -> Result<String, JsError> {
    to_json(&reader_core::core_info())
}

/// JSON-encoded `Greeting`.
#[wasm_bindgen]
pub fn hello(name: &str) -> Result<String, JsError> {
    to_json(&reader_core::hello(name))
}

/// UUID v7 from a millisecond timestamp and 10 random bytes supplied by JS.
#[wasm_bindgen(js_name = uuidV7)]
pub fn uuid_v7(unix_ms: f64, random: &[u8]) -> Result<String, JsError> {
    if !(unix_ms.is_finite() && unix_ms >= 0.0) {
        return Err(JsError::new("unix_ms must be a non-negative finite number"));
    }
    reader_core::uuid_v7(unix_ms as u64, random).map_err(|e| JsError::new(&e.to_string()))
}

/// JSON-encoded `QuoteMatch | null`. Texts are UTF-16 (Uint16Array), so the
/// offsets are JavaScript string indices.
#[wasm_bindgen(js_name = findQuote)]
pub fn find_quote(
    text: &[u16],
    quote: &[u16],
    prefix: &[u16],
    suffix: &[u16],
    hint: Option<u32>,
) -> Result<String, JsError> {
    to_json(&reader_core::find_quote(text, quote, prefix, suffix, hint))
}

/// Lay out one page (JSON `PageInput` in, JSON `PageLayout` out): lines,
/// reading order (XY-cut), blocks and the page text with character boxes.
#[wasm_bindgen(js_name = layoutPage)]
pub fn layout_page(input: &str) -> Result<String, JsError> {
    let page: reader_core::layout::PageInput =
        serde_json::from_str(input).map_err(|e| JsError::new(&e.to_string()))?;
    to_json(&reader_core::layout::layout_page(&page))
}

/// Parses a whole book page by page, then builds the document model.
#[wasm_bindgen]
pub struct Analyzer {
    inner: reader_core::layout::Analyzer,
}

#[wasm_bindgen]
impl Analyzer {
    #[wasm_bindgen(constructor)]
    #[allow(clippy::new_without_default)]
    pub fn new() -> Analyzer {
        Analyzer {
            inner: reader_core::layout::Analyzer::new(),
        }
    }

    /// Add a page (JSON `PageInput`); returns its JSON `PageLayout`.
    #[wasm_bindgen(js_name = addPage)]
    pub fn add_page(&mut self, input: &str) -> Result<String, JsError> {
        let page: reader_core::layout::PageInput =
            serde_json::from_str(input).map_err(|e| JsError::new(&e.to_string()))?;
        to_json(self.inner.add_page(&page))
    }

    /// JSON `DocumentModel` of all pages added so far.
    pub fn finish(&mut self) -> Result<String, JsError> {
        to_json(&self.inner.finish())
    }
}

/// An open EPUB: its text once as JSON, its images on demand.
#[wasm_bindgen]
pub struct EpubFile {
    inner: reader_core::epub::Epub,
}

#[wasm_bindgen]
impl EpubFile {
    /// Throws with a message for the reader when the file cannot be opened.
    #[wasm_bindgen(constructor)]
    pub fn new(data: Vec<u8>) -> Result<EpubFile, JsError> {
        let inner =
            reader_core::epub::Epub::open(data).map_err(|e| JsError::new(&e.to_string()))?;
        Ok(EpubFile { inner })
    }

    /// JSON `EpubBook`.
    pub fn book(&self) -> Result<String, JsError> {
        to_json(
            &self
                .inner
                .book()
                .map_err(|e| JsError::new(&e.to_string()))?,
        )
    }

    /// A file inside the book (an image), if it exists.
    pub fn resource(&self, path: &str) -> Option<Vec<u8>> {
        self.inner.resource(path)
    }
}

fn from_json<T: serde::de::DeserializeOwned>(json: &str) -> Result<T, JsError> {
    serde_json::from_str(json).map_err(|e| JsError::new(&e.to_string()))
}

/// JSON `string[]` in, JSON `IndexedText[]` out: what the search index stores.
#[wasm_bindgen(js_name = indexTexts)]
pub fn index_texts(texts: &str) -> Result<String, JsError> {
    let texts: Vec<String> = from_json(texts)?;
    let out: Vec<_> = texts
        .iter()
        .map(|t| reader_core::search::index_text(t))
        .collect();
    to_json(&out)
}

/// JSON `ParsedQuery` of what the reader typed.
#[wasm_bindgen(js_name = parseQuery)]
pub fn parse_query(input: &str) -> Result<String, JsError> {
    to_json(&reader_core::search::parse_query(input))
}

/// JSON `RankedHit[]`, best first.
#[wasm_bindgen(js_name = rankHits)]
pub fn rank_hits(
    query: &str,
    stats: &str,
    candidates: &str,
    limit: usize,
) -> Result<String, JsError> {
    let candidates: Vec<reader_core::search::Candidate> = from_json(candidates)?;
    to_json(&reader_core::search::rank(
        &from_json(query)?,
        &from_json(stats)?,
        &candidates,
        limit,
    ))
}
