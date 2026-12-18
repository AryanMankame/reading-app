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
