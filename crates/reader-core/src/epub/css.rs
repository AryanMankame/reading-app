//! The little CSS we honour. Many books write `<span class="i">` where they
//! mean `<em>`, so we read simple class and element rules for a handful of
//! properties and ignore everything else: fonts, colours and sizes are the
//! reader's choice, not the publisher's.

use std::collections::HashMap;

use super::xml::Element;

/// What a rule says; `None` = nothing.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Style {
    pub bold: Option<bool>,
    pub italic: Option<bool>,
    pub mono: Option<bool>,
    pub centered: Option<bool>,
    pub pre: Option<bool>,
    pub hidden: Option<bool>,
    /// Some(1) superscript, Some(-1) subscript, Some(0) neither.
    pub shift: Option<i8>,
}

impl Style {
    fn declare(&mut self, body: &str) {
        for d in body.split(';') {
            let Some((prop, value)) = d.split_once(':') else {
                continue;
            };
            let v = value
                .trim()
                .trim_end_matches("!important")
                .trim()
                .to_lowercase();
            match prop.trim().to_lowercase().as_str() {
                "font-weight" => {
                    let heavy = v
                        .parse::<u32>()
                        .map_or(v == "bold" || v == "bolder", |n| n >= 600);
                    self.bold = Some(heavy);
                }
                "font-style" => self.italic = Some(v == "italic" || v == "oblique"),
                "font-family" => self.mono = Some(v.contains("mono") || v.contains("courier")),
                "text-align" => self.centered = Some(v == "center"),
                "white-space" => self.pre = Some(v.starts_with("pre") && v != "pre-line"),
                "display" => self.hidden = Some(v == "none"),
                "vertical-align" => {
                    self.shift = Some(match v.as_str() {
                        "super" => 1,
                        "sub" => -1,
                        _ => 0,
                    });
                }
                _ => {}
            }
        }
    }

    fn over(self, base: Style) -> Style {
        Style {
            bold: self.bold.or(base.bold),
            italic: self.italic.or(base.italic),
            mono: self.mono.or(base.mono),
            centered: self.centered.or(base.centered),
            pre: self.pre.or(base.pre),
            hidden: self.hidden.or(base.hidden),
            shift: self.shift.or(base.shift),
        }
    }
}

/// Rules for `tag`, `.class` and `tag.class`, keyed exactly like that.
#[derive(Debug, Clone, Default)]
pub struct Sheet {
    rules: HashMap<String, Style>,
}

impl Sheet {
    pub fn add(&mut self, css: &str) {
        let mut text = String::with_capacity(css.len());
        let mut rest = css;
        while let Some(i) = rest.find("/*") {
            text.push_str(&rest[..i]);
            rest = rest[i..].find("*/").map_or("", |j| &rest[i + j + 2..]);
        }
        text.push_str(rest);
        // `@media` and friends: their braces nest, and we skip them whole.
        let mut depth = 0;
        let mut skipping = false;
        let (mut selector, mut body) = (String::new(), String::new());
        for c in text.chars() {
            match c {
                '{' => {
                    if depth == 0 {
                        skipping = selector.trim_start().starts_with('@');
                    }
                    depth += 1;
                }
                '}' => {
                    depth = (depth - 1).max(0);
                    if depth == 0 {
                        if !skipping {
                            self.rule(&selector, &body);
                        }
                        selector.clear();
                        body.clear();
                    }
                }
                // `@import ...;` and `@charset ...;` have no braces.
                ';' if depth == 0 => selector.clear(),
                _ if depth == 0 => selector.push(c),
                _ => body.push(c),
            }
        }
    }

    fn rule(&mut self, selectors: &str, body: &str) {
        let mut style = Style::default();
        style.declare(body);
        if style == Style::default() {
            return;
        }
        for s in selectors.split(',').map(str::trim) {
            let simple = !s.is_empty()
                && s.matches('.').count() <= 1
                && s.chars().all(|c| c.is_alphanumeric() || "-_.".contains(c));
            if simple {
                // Later rules win, as in CSS.
                let old = self.rules.get(s).copied().unwrap_or_default();
                self.rules.insert(s.to_string(), style.over(old));
            }
        }
    }

    /// The style of one element (not counting what it inherits).
    pub fn style(&self, e: &Element) -> Style {
        let mut out = self.rules.get(&e.name).copied().unwrap_or_default();
        for class in e.attr("class").unwrap_or("").split_whitespace() {
            for key in [format!(".{class}"), format!("{}.{class}", e.name)] {
                if let Some(s) = self.rules.get(&key) {
                    out = s.over(out);
                }
            }
        }
        if let Some(inline) = e.attr("style") {
            let mut s = Style::default();
            s.declare(inline);
            out = s.over(out);
        }
        out
    }
}
