//! What a font's name says about its style.

use super::types::FontInfo;

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct FontStyle {
    pub bold: bool,
    pub italic: bool,
    pub math: bool,
    pub mono: bool,
}

/// Style from a PostScript font name such as "ABCDEF+Times-BoldItalic",
/// "NimbusRomNo9L-Medi" or "CMMI10" (Computer Modern math italic).
pub fn style_of(font: &FontInfo) -> FontStyle {
    // Drop the subset prefix "ABCDEF+".
    let name = font
        .name
        .split('+')
        .next_back()
        .unwrap_or("")
        .to_ascii_lowercase();
    let has = |needles: &[&str]| needles.iter().any(|n| name.contains(n));
    let bold = has(&[
        "bold", "black", "heavy", "semibold", "demi", "-medi", "medium", ",bold", "-b", "cmbx",
        "-sb",
    ]) && !has(&["-book", "-bk"]);
    let italic = has(&[
        "italic", "oblique", "-it", "-ital", "-slanted", "cmti", "cmsl",
    ]);
    let math = has(&[
        "cmmi", "cmsy", "cmex", "msam", "msbm", "math", "symbol", "stix", "esint", "rsfs",
        "mt extra", "mtpro", "euler", "eufm",
    ]);
    let mono = font.family == "monospace" || has(&["mono", "courier", "cmtt", "consola", "menlo"]);
    FontStyle {
        bold,
        italic,
        math,
        mono,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn st(name: &str) -> FontStyle {
        style_of(&FontInfo {
            name: name.into(),
            family: "serif".into(),
        })
    }

    #[test]
    fn reads_style_from_font_names() {
        assert!(st("TACTGM+NimbusRomNo9L-Medi").bold);
        assert!(st("Times-BoldItalic").bold && st("Times-BoldItalic").italic);
        assert!(!st("Times-Roman").bold);
        assert!(st("CMMI10").math);
        assert!(st("CMBX12").bold);
        assert!(st("Courier").mono);
        assert!(!st("Helvetica-Book").bold);
    }
}
