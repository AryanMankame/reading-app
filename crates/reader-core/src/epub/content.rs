//! One chapter's XHTML -> blocks.
//!
//! A walk over the tree collects text into the current block and closes the
//! block at every block-level element. White space collapses as in a
//! browser, except in preformatted text.

use super::css::{Sheet, Style};
use super::types::{EpubCell, EpubImage, TextMark};
use super::xml::{Element, Node};
use crate::layout::types::BlockKind;

/// Stands for an image inside text.
pub const OBJECT: char = '\u{fffc}';

/// A block before it gets its id and place in the book.
#[derive(Debug, Default)]
pub struct RawBlock {
    pub kind: Option<BlockKind>,
    pub level: u8,
    pub text: String,
    pub marks: Vec<TextMark>,
    pub images: Vec<EpubImage>,
    pub cells: Vec<EpubCell>,
    pub indent: u8,
    pub quote: bool,
    pub centered: bool,
    pub marker: Option<String>,
    /// `id`s of elements that start at this block (link targets).
    pub anchors: Vec<String>,
}

#[derive(Debug, Clone, Default)]
struct Context {
    kind: Option<BlockKind>,
    level: u8,
    mark: TextMark,
    indent: u8,
    quote: bool,
    centered: bool,
    pre: bool,
}

pub struct Walker<'a> {
    sheet: &'a Sheet,
    /// Book path of a relative reference, or None if it leaves the book.
    resolve: &'a dyn Fn(&str) -> Option<String>,
    blocks: Vec<RawBlock>,
    current: RawBlock,
    /// UTF-16 length of `current.text`.
    len: u32,
    /// How much of it came from MathML.
    math: u32,
    marker: Option<String>,
    anchors: Vec<String>,
}

const BLOCK_TAGS: &[&str] = &[
    "address",
    "article",
    "aside",
    "blockquote",
    "body",
    "caption",
    "center",
    "dd",
    "details",
    "div",
    "dl",
    "dt",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "html",
    "legend",
    "li",
    "main",
    "nav",
    "ol",
    "p",
    "pre",
    "section",
    "summary",
    "table",
    "tbody",
    "td",
    "tfoot",
    "th",
    "thead",
    "tr",
    "ul",
];
const SKIP_TAGS: &[&str] = &[
    "audio", "button", "canvas", "embed", "head", "iframe", "input", "object", "rp", "rt",
    "script", "select", "style", "template", "textarea", "video",
];

pub fn blocks(
    body: &Element,
    sheet: &Sheet,
    resolve: &dyn Fn(&str) -> Option<String>,
) -> Vec<RawBlock> {
    let mut w = Walker {
        sheet,
        resolve,
        blocks: Vec::new(),
        current: RawBlock::default(),
        len: 0,
        math: 0,
        marker: None,
        anchors: Vec::new(),
    };
    let cx = Context::default();
    w.element(body, &cx);
    w.flush(&cx);
    // Targets after the last text point at the last block.
    if let Some(last) = w.blocks.last_mut() {
        last.anchors.append(&mut w.anchors);
    }
    w.blocks
}

fn typed(e: &Element, word: &str) -> bool {
    e.has_word("epub:type", word) || e.has_word("role", &format!("doc-{word}"))
}

impl Walker<'_> {
    fn element(&mut self, e: &Element, outer: &Context) {
        let name = e.name.as_str();
        let style = self.sheet.style(e);
        if SKIP_TAGS.contains(&name)
            || style.hidden == Some(true)
            || e.attr("hidden").is_some()
            || typed(e, "pagebreak")
        {
            return;
        }
        let is_block = BLOCK_TAGS.contains(&name);
        if is_block {
            self.flush(outer);
        }
        if let Some(id) = e
            .attr("id")
            .or_else(|| e.attr("name").filter(|_| name == "a"))
        {
            self.anchors.push(id.to_string());
        }
        let cx = self.context(e, outer, style);
        match name {
            "br" => self.push_char('\n', &cx),
            "wbr" => {}
            "hr" => {
                self.flush(outer);
                self.push_text("* * *", &cx);
                self.current.centered = true;
                self.finish(BlockKind::Other, &cx);
            }
            "img" | "image" => self.image(e, &cx),
            "svg" => {
                // A drawing: only pictures inside it can be shown.
                for i in e.descendants().iter().filter(|x| x.name == "image") {
                    self.image(i, &cx);
                }
            }
            "math" => self.math(e, &cx),
            "table" if is_data_table(e) => self.table(e, &cx),
            "ol" | "ul" => self.list(e, &cx),
            _ => self.children(e, &cx),
        }
        if is_block {
            self.flush(&cx);
        }
    }

    fn children(&mut self, e: &Element, cx: &Context) {
        for n in &e.children {
            match n {
                Node::Text(t) => self.push_text(t, cx),
                Node::Element(c) => self.element(c, cx),
            }
        }
    }

    /// The context inside `e`: what it inherits, its meaning, then its CSS.
    fn context(&self, e: &Element, outer: &Context, style: Style) -> Context {
        let mut cx = outer.clone();
        let in_heading = outer.kind == Some(BlockKind::Heading);
        match e.name.as_str() {
            h @ ("h1" | "h2" | "h3" | "h4" | "h5" | "h6") => {
                cx.kind = Some(BlockKind::Heading);
                cx.level = h.as_bytes()[1] - b'0';
            }
            "b" | "strong" | "dt" if !in_heading => cx.mark.bold = true,
            "i" | "em" | "cite" | "dfn" | "var" => cx.mark.italic = true,
            "code" | "kbd" | "samp" | "tt" => cx.mark.code = true,
            "sup" => cx.mark.sup = true,
            "sub" => cx.mark.sub = true,
            "pre" => {
                cx.kind = Some(BlockKind::Code);
                cx.pre = true;
            }
            "blockquote" => {
                cx.quote = true;
                cx.indent = cx.indent.saturating_add(1);
            }
            "dd" => cx.indent = cx.indent.saturating_add(1),
            "li" => cx.kind = Some(BlockKind::ListItem),
            "figcaption" | "caption" => cx.kind = Some(BlockKind::Caption),
            "center" => cx.centered = true,
            "a" => {
                if let Some(href) = e.attr("href") {
                    let web = ["http://", "https://", "mailto:"];
                    cx.mark.link = if web.iter().any(|p| href.starts_with(p)) {
                        Some(href.to_string())
                    } else {
                        (self.resolve)(href)
                    };
                }
            }
            _ => {}
        }
        if ["footnote", "endnote", "rearnote"]
            .iter()
            .any(|t| typed(e, t))
        {
            cx.kind = Some(BlockKind::Footnote);
        } else if typed(e, "biblioentry") {
            cx.kind = Some(BlockKind::Reference);
        }
        // Headings are set bold as a whole; their weight is not a mark.
        if !in_heading && cx.kind != Some(BlockKind::Heading) {
            cx.mark.bold = style.bold.unwrap_or(cx.mark.bold);
        }
        cx.mark.italic = style.italic.unwrap_or(cx.mark.italic);
        cx.mark.code |= style.mono == Some(true);
        if let Some(shift) = style.shift {
            cx.mark.sup = shift == 1 || (shift == 0 && e.name == "sup");
            cx.mark.sub = shift == -1 || (shift == 0 && e.name == "sub");
        }
        cx.centered = style.centered.unwrap_or(cx.centered);
        cx.pre = style.pre.unwrap_or(cx.pre);
        cx
    }

    fn list(&mut self, list: &Element, cx: &Context) {
        let mut cx = cx.clone();
        cx.indent = cx.indent.saturating_add(1);
        let mut n: i64 = list.attr("start").and_then(|s| s.parse().ok()).unwrap_or(1);
        for c in &list.children {
            let Node::Element(e) = c else { continue };
            if e.name == "li" {
                if let Some(v) = e.attr("value").and_then(|s| s.parse().ok()) {
                    n = v;
                }
                self.marker = Some(if list.name == "ol" {
                    number(n, list.attr("type").unwrap_or("1"))
                } else {
                    "•".into()
                });
                n += 1;
            }
            self.element(e, &cx);
            self.marker = None;
        }
    }

    fn image(&mut self, e: &Element, cx: &Context) {
        let href = e
            .attr("src")
            .or_else(|| e.attr("href"))
            .and_then(|s| (self.resolve)(s));
        let alt = e.attr("alt").unwrap_or("").trim().to_string();
        if href.is_none() && alt.is_empty() {
            return;
        }
        let at = self.len;
        self.push_char(OBJECT, cx);
        self.current.images.push(EpubImage {
            at,
            href: href.unwrap_or_default(),
            alt,
            width: 0,
            height: 0,
        });
    }

    fn math(&mut self, e: &Element, cx: &Context) {
        let text = math_text(e);
        if e.attr("display") == Some("block") {
            self.flush(cx);
            self.push_text(&text, cx);
            self.finish(BlockKind::Equation, cx);
        } else {
            let start = self.len;
            self.push_text(&text, cx);
            self.math += self.len - start;
        }
    }

    /// A table becomes one block: cells separated by tabs, rows by newlines.
    fn table(&mut self, table: &Element, cx: &Context) {
        if let Some(c) = table.child("caption") {
            self.element(c, cx);
        }
        let mut cell_cx = cx.clone();
        cell_cx.pre = false;
        // Columns still covered by a cell from a row above: (col, rows left).
        let mut covered: Vec<u32> = Vec::new();
        for (row, tr) in (0u32..).zip(rows(table)) {
            if row > 0 {
                self.push_raw("\n");
            }
            let mut col = 0usize;
            let mut first = true;
            for td in tr.elements().filter(|x| x.name == "td" || x.name == "th") {
                while covered.get(col).is_some_and(|&n| n > 0) {
                    col += 1;
                }
                if !std::mem::take(&mut first) {
                    self.push_raw("\t");
                }
                let span = |a| {
                    td.attr(a)
                        .and_then(|s| s.parse().ok())
                        .unwrap_or(1)
                        .clamp(1, 100)
                };
                let (col_span, row_span): (u32, u32) = (span("colspan"), span("rowspan"));
                let start = self.len;
                let style = self.sheet.style(td);
                let inner = self.context(td, &cell_cx, style);
                self.cell_text(td, &inner);
                self.trim_end(start);
                self.current.cells.push(EpubCell {
                    row,
                    col: col as u32,
                    row_span,
                    col_span,
                    header: td.name == "th",
                    start,
                    end: self.len,
                });
                let to = col + col_span as usize;
                if covered.len() < to {
                    covered.resize(to, 0);
                }
                covered[col..to].fill(row_span);
                col = to;
            }
            for n in &mut covered {
                *n = n.saturating_sub(1);
            }
        }
        self.finish(BlockKind::Table, cx);
    }

    /// Text of a cell: blocks inside it become lines, not blocks.
    fn cell_text(&mut self, e: &Element, cx: &Context) {
        let start = self.len;
        for n in &e.children {
            match n {
                Node::Text(t) => self.push_text(t, cx),
                Node::Element(c) => {
                    let style = self.sheet.style(c);
                    let name = c.name.as_str();
                    if SKIP_TAGS.contains(&name) || style.hidden == Some(true) {
                        continue;
                    }
                    if BLOCK_TAGS.contains(&name) && self.len > start {
                        self.trim_end(start);
                        self.push_raw("\n");
                    }
                    let inner = self.context(c, cx, style);
                    match name {
                        "br" => self.push_raw("\n"),
                        "img" | "image" => self.image(c, &inner),
                        "math" => {
                            let t = math_text(c);
                            self.push_text(&t, &inner);
                        }
                        _ => self.cell_text(c, &inner),
                    }
                }
            }
        }
    }

    // ------------------------------------------------------------ text

    fn push_raw(&mut self, s: &str) {
        self.current.text.push_str(s);
        self.len += s.encode_utf16().count() as u32;
    }

    fn push_char(&mut self, c: char, cx: &Context) {
        if c == '\n' {
            self.trim_end(0);
        }
        self.push_marked(c.encode_utf8(&mut [0; 4]), cx);
    }

    fn push_text(&mut self, t: &str, cx: &Context) {
        if cx.pre {
            // A newline straight after <pre> is not part of the text.
            let t = if self.len == 0 {
                t.strip_prefix('\n').unwrap_or(t)
            } else {
                t
            };
            self.push_marked(&t.replace("\r\n", "\n").replace('\t', "    "), cx);
            return;
        }
        let mut out = String::with_capacity(t.len());
        let mut last = self.current.text.chars().next_back();
        for c in t.chars() {
            // Soft hyphens and zero-width joins would break search and quotes.
            if matches!(c, '\u{ad}' | '\u{feff}' | '\u{200b}' | '\u{2060}') {
                continue;
            }
            // Only ASCII space collapses; a no-break space is kept.
            let space = c.is_ascii_whitespace();
            if space && matches!(last, None | Some(' ' | '\n' | '\t')) {
                continue;
            }
            let c = if space { ' ' } else { c };
            out.push(c);
            last = Some(c);
        }
        self.push_marked(&out, cx);
    }

    fn push_marked(&mut self, s: &str, cx: &Context) {
        if s.is_empty() {
            return;
        }
        let start = self.len;
        self.push_raw(s);
        if cx.mark == TextMark::default() {
            return;
        }
        let mark = TextMark {
            start,
            end: self.len,
            ..cx.mark.clone()
        };
        // Join with the mark before when only the range differs.
        if let Some(prev) = self.current.marks.last_mut() {
            let same = TextMark {
                start: prev.start,
                end: prev.end,
                ..mark.clone()
            } == *prev;
            if same && prev.end == start {
                prev.end = self.len;
                return;
            }
        }
        self.current.marks.push(mark);
    }

    fn trim_end(&mut self, floor: u32) {
        while self.len > floor && self.current.text.ends_with([' ', '\n']) {
            self.current.text.pop();
            self.len -= 1;
        }
        let len = self.len;
        for m in &mut self.current.marks {
            m.end = m.end.min(len);
        }
        self.current.marks.retain(|m| m.start < m.end);
    }

    // ------------------------------------------------------------ blocks

    fn flush(&mut self, cx: &Context) {
        self.finish(cx.kind.unwrap_or(BlockKind::Paragraph), cx);
    }

    fn finish(&mut self, kind: BlockKind, cx: &Context) {
        if kind != BlockKind::Table {
            self.trim_end(0);
        }
        let mut b = std::mem::take(&mut self.current);
        let len = std::mem::take(&mut self.len);
        // A paragraph that is only a formula (give or take a full stop).
        let formula = std::mem::take(&mut self.math) + 2 >= len && len > 2;
        if b.text.trim().is_empty() {
            return;
        }
        let only_images = b.text.chars().all(|c| c == OBJECT || c.is_whitespace());
        b.kind = Some(if only_images && kind != BlockKind::Table {
            BlockKind::Figure
        } else if formula && kind == BlockKind::Paragraph {
            BlockKind::Equation
        } else {
            kind
        });
        b.level = if b.kind == Some(BlockKind::Heading) {
            cx.level
        } else {
            0
        };
        b.indent = cx.indent;
        b.quote = cx.quote;
        b.centered |= cx.centered;
        b.marker = self.marker.take();
        b.anchors = std::mem::take(&mut self.anchors);
        self.blocks.push(b);
    }
}

/// Equations written as MathML: their plain-text form for now. TeX and other
/// annotations are left out, as they repeat the formula.
fn math_text(e: &Element) -> String {
    fn collect(e: &Element, out: &mut String) {
        for n in &e.children {
            match n {
                Node::Text(t) => out.push_str(t.trim()),
                Node::Element(c) if c.name.starts_with("annotation") => {}
                Node::Element(c) => {
                    collect(c, out);
                    if matches!(c.name.as_str(), "mtr" | "mtd") {
                        out.push(' ');
                    }
                }
            }
        }
    }
    match e.attr("alttext") {
        // Converters leave placeholders such as "Alternative text not available".
        Some(t) if !t.trim().is_empty() && !t.to_lowercase().contains("not available") => {
            t.to_string()
        }
        _ => {
            let mut s = String::new();
            collect(e, &mut s);
            s
        }
    }
}

/// Rows of this table, not of tables inside its cells.
fn rows(table: &Element) -> Vec<&Element> {
    let mut out = Vec::new();
    for e in table.elements() {
        match e.name.as_str() {
            "tr" => out.push(e),
            "thead" | "tbody" | "tfoot" => out.extend(e.elements().filter(|x| x.name == "tr")),
            _ => {}
        }
    }
    out
}

/// Tables with one column, or with tables inside, only arrange the page.
fn is_data_table(table: &Element) -> bool {
    let columns = |tr: &Element| {
        tr.elements()
            .filter(|x| x.name == "td" || x.name == "th")
            .count()
    };
    rows(table).into_iter().map(columns).max().unwrap_or(0) > 1 && table.find("table").is_none()
}

fn number(n: i64, style: &str) -> String {
    let letters = |base: u8| {
        let mut n = n;
        let mut s = Vec::new();
        while n > 0 {
            s.push((base + ((n - 1) % 26) as u8) as char);
            n = (n - 1) / 26;
        }
        s.iter().rev().collect::<String>()
    };
    let roman = || {
        let mut n = n;
        let mut s = String::new();
        for (v, r) in [
            (1000, "m"),
            (900, "cm"),
            (500, "d"),
            (400, "cd"),
            (100, "c"),
            (90, "xc"),
            (50, "l"),
            (40, "xl"),
            (10, "x"),
            (9, "ix"),
            (5, "v"),
            (4, "iv"),
            (1, "i"),
        ] {
            while n >= v {
                s.push_str(r);
                n -= v;
            }
        }
        s
    };
    let s = match style {
        _ if !(1..4000).contains(&n) => n.to_string(),
        "a" => letters(b'a'),
        "A" => letters(b'A'),
        "i" => roman(),
        "I" => roman().to_uppercase(),
        _ => n.to_string(),
    };
    s + "."
}
