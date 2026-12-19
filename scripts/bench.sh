#!/usr/bin/env bash
# Run the parser benchmark: download the PDFs (checked by SHA-256), extract
# them with the app's extractor in Node, time the WebAssembly parser, then
# report accuracy, speed and re-anchoring (bench/results/latest.md).
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build -p reader-wasm --target wasm32-unknown-unknown --release
wasm-bindgen --target nodejs --out-dir bench/.wasm target/wasm32-unknown-unknown/release/reader_wasm.wasm
mv bench/.wasm/reader_wasm.js bench/.wasm/reader_wasm.cjs
node bench/fetch.ts
node bench/extract.ts
cargo run -p reader-bench --release
