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
}

/// Result of the M0 hello call.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename_all = "camelCase")]
pub struct Greeting {
    pub message: String,
    pub core_version: String,
}
