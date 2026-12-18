//! Step 4: what kind of block is this? Rules first (an ONNX layout model can
//! be added behind the `LayoutDetector` trait later; see detector.rs).
//!
//! Sizes are compared with the body text size: the most common size,
//! weighted by characters. Per page that is the page's median line; for the
//! whole book the document pass recomputes it over all pages.

use super::types::BlockKind;

pub struct Features<'a> {
    pub text: &'a str,
    /// Average font size (points).
    pub size: f32,
    /// Share of bold characters.
    pub bold: f32,
    /// Share of characters in math fonts.
    pub math: f32,
    pub lines: u32,
    /// Top and bottom of the block as fractions of the page height.
    pub top: f32,
    pub bottom: f32,
    pub figure: bool,
}

pub fn starts_list_item(s: &str) -> bool {
    let s = s.trim_start();
    let mut chars = s.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if "•◦▪▫‣∙·●○■□–—*-".contains(first) {
        return chars.next().is_some_and(|c| c.is_whitespace());
    }
    // "1." "12)" "(a)" "iv." "a)"
    let head: String = s.chars().take(6).collect();
    let mut it = head.chars().peekable();
    let paren = it.peek() == Some(&'(');
    if paren {
        it.next();
    }
    let mut n = 0;
    let mut digits = true;
    while let Some(&c) = it.peek() {
        if c.is_ascii_digit()
            || (n < 4 && "ivxlcIVXLC".contains(c))
            || (n == 0 && c.is_ascii_lowercase())
        {
            digits &= c.is_ascii_digit();
            n += 1;
            it.next();
        } else {
            break;
        }
    }
    if n == 0 || (digits && n > 2) {
        return false;
    }
    let close = it.next();
    let after = it.next();
    matches!(close, Some('.') | Some(')'))
        && after.is_some_and(char::is_whitespace)
        && (!paren || close == Some(')'))
}

pub fn starts_caption(s: &str) -> bool {
    let s = s.trim_start();
    let lower = s.to_lowercase();
    for label in [
        "figure",
        "fig.",
        "table",
        "tab.",
        "listing",
        "algorithm",
        "chart",
        "exhibit",
        "abbildung",
        "tabelle",
    ] {
        if let Some(rest) = lower.strip_prefix(label) {
            let rest = rest.trim_start();
            return rest
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_digit() || "ivxIVX".contains(c));
        }
    }
    false
}

pub fn is_references_heading(s: &str) -> bool {
    let t: String = s
        .trim()
        .trim_start_matches(|c: char| c.is_ascii_digit() || c == '.' || c.is_whitespace())
        .to_lowercase();
    matches!(
        t.as_str(),
        "references"
            | "bibliography"
            | "works cited"
            | "literature cited"
            | "literatur"
            | "literaturverzeichnis"
            | "literature"
            | "citations"
    )
}

fn looks_like_equation(f: &Features) -> bool {
    if f.lines > 4 || f.text.chars().count() > 300 {
        return false;
    }
    if f.math >= 0.4 {
        return true;
    }
    let symbols = f
        .text
        .chars()
        .filter(|c| "=∑∫≤≥∈∀∃→←↔≈≠±×÷∂∇√∞^∏".contains(*c))
        .count();
    let letters = f.text.chars().filter(|c| c.is_alphabetic()).count();
    symbols >= 2
        && letters < 3 * f.text.chars().filter(|c| !c.is_whitespace()).count() / 5
        && !f.text.trim_end().ends_with('.')
}

/// Page-level kind (the document pass refines headings, headers/footers and references).
pub fn kind_on_page(f: &Features, body_size: f32) -> BlockKind {
    if f.figure {
        return BlockKind::Figure;
    }
    let text = f.text.trim();
    let chars = text.chars().count();
    if chars == 0 {
        return BlockKind::Other;
    }
    if starts_caption(text) {
        return BlockKind::Caption;
    }
    if looks_like_equation(f) {
        return BlockKind::Equation;
    }
    if is_heading(f, body_size) {
        return BlockKind::Heading;
    }
    if text.starts_with('[') && text.chars().nth(1).is_some_and(|c| c.is_ascii_digit()) {
        return BlockKind::Reference;
    }
    if f.size <= body_size * 0.88 && f.top >= 0.72 && f.lines <= 6 {
        return BlockKind::Footnote;
    }
    if starts_list_item(text) {
        return BlockKind::ListItem;
    }
    if chars >= 20 || f.lines >= 2 {
        return BlockKind::Paragraph;
    }
    BlockKind::Other
}

pub fn is_heading(f: &Features, body_size: f32) -> bool {
    let text = f.text.trim();
    let chars = text.chars().count();
    if chars == 0 || chars > 200 || f.lines > 3 || !text.chars().any(char::is_alphabetic) {
        return false;
    }
    let bigger = f.size >= body_size * 1.12;
    let bold_short = f.bold >= 0.8 && f.size >= body_size * 0.95 && f.lines <= 2 && chars <= 120;
    let sentence = text.ends_with('.') && chars > 60;
    (bigger || bold_short) && !sentence
}

#[cfg(test)]
mod tests {
    use super::*;

    fn feat(text: &str, size: f32, bold: f32) -> Features<'_> {
        Features {
            text,
            size,
            bold,
            math: 0.0,
            lines: 1,
            top: 0.3,
            bottom: 0.32,
            figure: false,
        }
    }

    #[test]
    fn list_markers() {
        for yes in [
            "• item",
            "- item",
            "1. First",
            "12) Twelfth",
            "(a) option",
            "iv. roman",
        ] {
            assert!(starts_list_item(yes), "{yes}");
        }
        for no in [
            "1999. A year",
            "Hello",
            "3.14 is pi",
            "-5 degrees",
            "e.g. this",
        ] {
            assert!(!starts_list_item(no), "{no}");
        }
    }

    #[test]
    fn captions_and_references() {
        assert!(starts_caption("Figure 3. Minutes per pass"));
        assert!(starts_caption("Table IV: Results"));
        assert!(!starts_caption("Figures are often the clearest"));
        assert!(is_references_heading("References"));
        assert!(is_references_heading("7. Bibliography"));
    }

    #[test]
    fn kinds() {
        assert_eq!(
            kind_on_page(&feat("Introduction", 14.0, 1.0), 10.0),
            BlockKind::Heading
        );
        assert_eq!(
            kind_on_page(&feat("2.1 Method", 10.0, 1.0), 10.0),
            BlockKind::Heading
        );
        assert_eq!(
            kind_on_page(
                &feat(
                    "A plain sentence that is long enough to be a paragraph.",
                    10.0,
                    0.0
                ),
                10.0
            ),
            BlockKind::Paragraph
        );
        assert_eq!(
            kind_on_page(&feat("[12] A. Author. A paper. 2001.", 9.0, 0.0), 10.0),
            BlockKind::Reference
        );
        let mut foot = feat("1 A footnote at the bottom of the page.", 8.0, 0.0);
        foot.top = 0.9;
        assert_eq!(kind_on_page(&foot, 10.0), BlockKind::Footnote);
        let mut eq = feat("E = mc^2", 10.0, 0.0);
        eq.math = 0.6;
        assert_eq!(kind_on_page(&eq, 10.0), BlockKind::Equation);
    }
}
