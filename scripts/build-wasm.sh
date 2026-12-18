#!/usr/bin/env bash
# Build reader-wasm and generate the JS glue the web worker imports.
# Usage: scripts/build-wasm.sh [--dev]
set -euo pipefail
cd "$(dirname "$0")/.."

PROFILE=release
CARGO_FLAGS=(--release)
if [[ "${1:-}" == "--dev" ]]; then
  PROFILE=debug
  CARGO_FLAGS=()
fi

EXPECTED=$(grep -E '^wasm-bindgen = ' Cargo.toml | sed -E 's/.*"=?([0-9.]+)".*/\1/')
ACTUAL=$(wasm-bindgen --version 2>/dev/null | awk '{print $2}' || true)
if [[ "$ACTUAL" != "$EXPECTED" ]]; then
  echo "wasm-bindgen-cli $EXPECTED is required (found: ${ACTUAL:-none})." >&2
  echo "Install it with: cargo install wasm-bindgen-cli --version $EXPECTED --locked" >&2
  exit 1
fi

cargo build -p reader-wasm --target wasm32-unknown-unknown "${CARGO_FLAGS[@]}"
wasm-bindgen \
  --target web \
  --out-dir apps/app/src/core-bridge/wasm-pkg \
  "target/wasm32-unknown-unknown/$PROFILE/reader_wasm.wasm"

ls -l apps/app/src/core-bridge/wasm-pkg/reader_wasm_bg.wasm
