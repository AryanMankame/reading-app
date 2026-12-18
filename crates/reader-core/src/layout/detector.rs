//! Where a learned layout model can plug in later.
//!
//! The rule-based pipeline finds regions itself (figure regions from
//! graphics, columns from whitespace). A small ONNX layout model (trained on
//! e.g. DocLayNet) could do better on hard pages. It would implement this
//! trait, be compiled in behind the `onnx` cargo feature, and its regions
//! would override the rules' figure regions and block kinds. Phase 1 does
//! not include one; the benchmark decides whether the rules fall short.

use super::types::{BlockKind, PageInput, Rect};

#[derive(Debug, Clone, PartialEq)]
pub struct DetectedRegion {
    pub bbox: Rect,
    pub kind: BlockKind,
    pub confidence: f32,
}

pub trait LayoutDetector {
    /// Regions on the page in page points; an empty list means "no opinion".
    fn detect(&self, page: &PageInput) -> Vec<DetectedRegion>;
}

/// The default: no model, rules only.
pub struct RulesOnly;

impl LayoutDetector for RulesOnly {
    fn detect(&self, _page: &PageInput) -> Vec<DetectedRegion> {
        Vec::new()
    }
}
