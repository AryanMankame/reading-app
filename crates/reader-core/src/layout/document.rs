//! Step 5: the whole book. Pages are added one by one (so parsing can run in
//! the background and report progress); `finish` then does what needs every
//! page at once:
//!
//! * the **body text size** over the whole book,
//! * **running headers and footers**: text in the top or bottom band of the
//!   page that repeats on many pages (digits ignored, so "Chapter 3 · 41"
//!   and "Chapter 3 · 42" match), or whose part before or after a separator
//!   does ("Book Title • Chapter Two" on every page of a book whose chapter
//!   changes), and lone page numbers;
//! * **headings and their levels**: bigger fonts are higher levels;
//! * **references**: blocks after a "References" heading;
//! * **stable ids** and each block's **parent** heading.

use std::collections::HashMap;

use super::classify::{self, Features};
use super::ids::{block_id, normalise};
use super::page::layout_page_with;
use super::types::{Block, BlockKind, DocumentModel, LayoutConfig, PageInput, PageLayout};
use crate::PARSER_VERSION;

/// Top and bottom bands (fractions of the page height) where running headers live.
const BAND: f32 = 0.09;

#[derive(Default)]
pub struct Analyzer {
    pages: Vec<PageLayout>,
    config: LayoutConfig,
}

/// Header/footer key: lowercase, digits replaced, spaces collapsed.
fn running_key(text: &str) -> String {
    let mut out = String::new();
    for c in text.chars().flat_map(char::to_lowercase) {
        let c = if c.is_ascii_digit() { '#' } else { c };
        if c.is_whitespace() {
            if !out.ends_with(' ') {
                out.push(' ');
            }
        } else if !(c == '#' && out.ends_with('#')) {
            out.push(c);
        }
    }
    out.trim().to_string()
}

/// Parts of a running header split at separators ("Book • Chapter" gives
/// "book" and "chapter"). Only for keys with a separator; short parts are
/// dropped so a stray "Ch." does not match everything.
fn running_parts(key: &str) -> Vec<String> {
    let parts: Vec<String> = key
        .split(['•', '·', '|', '—', '–'])
        .map(|p| p.trim().to_string())
        .filter(|p| p.chars().count() >= 8)
        .collect();
    if key.contains(['•', '·', '|', '—', '–']) {
        parts
    } else {
        Vec::new()
    }
}

fn is_page_number(text: &str) -> bool {
    let t = text.trim();
    let core = t.trim_matches(|c: char| c == '-' || c == '–' || c == '—' || c.is_whitespace());
    let lower = core.to_lowercase();
    let lower = lower.strip_prefix("page ").unwrap_or(&lower);
    let lower = lower.split(" of ").next().unwrap_or(lower);
    !lower.is_empty()
        && lower.len() <= 8
        && (lower.chars().all(|c| c.is_ascii_digit())
            || lower.chars().all(|c| "ivxlcdm".contains(c)))
}

fn slice(text: &str, start: u32, end: u32) -> String {
    let units: Vec<u16> = text.encode_utf16().collect();
    String::from_utf16_lossy(&units[start as usize..end as usize])
}

impl Analyzer {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_config(config: LayoutConfig) -> Self {
        Self {
            pages: Vec::new(),
            config,
        }
    }

    /// Lay out one page (in reading order) and remember it for `finish`.
    pub fn add_page(&mut self, page: &PageInput) -> &PageLayout {
        self.pages.push(layout_page_with(page, &self.config));
        self.pages.last().unwrap()
    }

    pub fn add_layout(&mut self, layout: PageLayout) {
        self.pages.push(layout);
    }

    pub fn pages(&self) -> &[PageLayout] {
        &self.pages
    }

    pub fn finish(&mut self) -> DocumentModel {
        self.pages.sort_by_key(|p| p.page);
        let pages = &mut self.pages;

        // Body size: most common block size, weighted by characters.
        let mut hist: HashMap<i32, usize> = HashMap::new();
        for p in pages.iter() {
            for b in &p.blocks {
                if b.kind != BlockKind::Figure && b.size > 0.0 {
                    *hist.entry((b.size * 2.0).round() as i32).or_default() +=
                        (b.end - b.start) as usize;
                }
            }
        }
        let body = hist
            .into_iter()
            .max_by_key(|(_, n)| *n)
            .map(|(s, _)| s as f32 / 2.0)
            .unwrap_or(10.0);

        // Running headers and footers.
        let text_pages = pages.iter().filter(|p| !p.blocks.is_empty()).count();
        let mut seen: HashMap<(bool, String), usize> = HashMap::new();
        for p in pages.iter() {
            let mut keys: Vec<(bool, String)> = Vec::new();
            for b in &p.blocks {
                let top = b.bbox.y + b.bbox.h <= BAND * 1.6 && b.bbox.y < BAND;
                let bottom = b.bbox.y >= 1.0 - BAND * 1.6 && b.bbox.y + b.bbox.h > 1.0 - BAND;
                if top || bottom {
                    let key = running_key(&slice(&p.text, b.start, b.end));
                    for part in running_parts(&key) {
                        keys.push((top, format!("part:{part}")));
                    }
                    keys.push((top, key));
                }
            }
            keys.sort();
            keys.dedup();
            for k in keys {
                *seen.entry(k).or_default() += 1;
            }
        }
        let min_repeats = 3.max((text_pages as f32 * 0.3).ceil() as usize);
        for p in pages.iter_mut() {
            let text = p.text.clone();
            for b in &mut p.blocks {
                let t = slice(&text, b.start, b.end);
                let top = b.bbox.y + b.bbox.h <= BAND * 1.6 && b.bbox.y < BAND;
                let bottom = b.bbox.y >= 1.0 - BAND * 1.6 && b.bbox.y + b.bbox.h > 1.0 - BAND;
                if !(top || bottom) {
                    continue;
                }
                let key = running_key(&t);
                let count = |k: String| seen.get(&(top, k)).copied().unwrap_or(0);
                let repeated = count(key.clone()) >= min_repeats
                    || running_parts(&key)
                        .into_iter()
                        .any(|part| count(format!("part:{part}")) >= min_repeats);
                if repeated || (is_page_number(&t) && b.lines == 1) {
                    b.kind = if top {
                        BlockKind::Header
                    } else {
                        BlockKind::Footer
                    };
                }
            }
        }

        // Re-classify with the book's body size, then heading levels.
        for p in pages.iter_mut() {
            let text = p.text.clone();
            for b in &mut p.blocks {
                if matches!(
                    b.kind,
                    BlockKind::Header | BlockKind::Footer | BlockKind::Figure
                ) {
                    continue;
                }
                let t = slice(&text, b.start, b.end);
                let f = Features {
                    text: &t,
                    size: b.size,
                    bold: b.bold,
                    math: b.math,
                    lines: b.lines,
                    top: b.bbox.y,
                    bottom: b.bbox.y + b.bbox.h,
                    figure: false,
                };
                if b.kind != BlockKind::Other || classify::is_heading(&f, body) {
                    b.kind = classify::kind_on_page(&f, body);
                }
            }
        }
        let mut sizes: Vec<i32> = pages
            .iter()
            .flat_map(|p| p.blocks.iter())
            .filter(|b| b.kind == BlockKind::Heading)
            .map(|b| (b.size * 2.0).round() as i32)
            .collect();
        sizes.sort_unstable_by(|a, b| b.cmp(a));
        sizes.dedup();
        let level_of = |size: f32| -> u8 {
            let s = (size * 2.0).round() as i32;
            (sizes.iter().position(|&x| x == s).unwrap_or(sizes.len()) + 1).min(6) as u8
        };

        // Blocks in reading order: ids, references, parents.
        let mut blocks = Vec::new();
        let mut order = 0u32;
        let mut in_references: Option<u8> = None;
        // Heading stack: (level, id).
        let mut stack: Vec<(u8, String)> = Vec::new();
        for p in pages.iter() {
            let mut occurrences: HashMap<String, u32> = HashMap::new();
            for b in &p.blocks {
                if matches!(b.kind, BlockKind::Header | BlockKind::Footer) {
                    continue;
                }
                let text = slice(&p.text, b.start, b.end);
                let key = if b.kind == BlockKind::Figure && normalise(&text).is_empty() {
                    format!("figure@{:.2},{:.2}", b.bbox.x, b.bbox.y)
                } else {
                    normalise(&text)
                };
                let occ = occurrences.entry(key.clone()).or_default();
                let id = block_id(p.page, &key, *occ);
                *occ += 1;

                let mut kind = b.kind;
                let mut level = 0u8;
                if kind == BlockKind::Heading {
                    level = level_of(b.size);
                    in_references = if classify::is_references_heading(&text) {
                        Some(level)
                    } else if in_references.is_some_and(|l| level <= l) {
                        None
                    } else {
                        in_references
                    };
                    while stack.last().is_some_and(|(l, _)| *l >= level) {
                        stack.pop();
                    }
                } else if in_references.is_some()
                    && matches!(
                        kind,
                        BlockKind::Paragraph | BlockKind::ListItem | BlockKind::Other
                    )
                {
                    kind = BlockKind::Reference;
                }
                let parent_id = stack.last().map(|(_, id)| id.clone());
                if kind == BlockKind::Heading {
                    stack.push((level, id.clone()));
                }
                blocks.push(Block {
                    id,
                    page: p.page,
                    order,
                    kind,
                    level,
                    text,
                    bbox: b.bbox,
                    parent_id,
                    start: b.start,
                    end: b.end,
                });
                order += 1;
            }
        }

        DocumentModel {
            parser_version: PARSER_VERSION,
            page_count: pages.len() as u32,
            body_size: body,
            blocks,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::types::{FontInfo, TextRun};

    fn run(text: &str, x: f32, baseline: f32, size: f32, font: u32) -> TextRun {
        TextRun {
            text: text.into(),
            x,
            baseline,
            width: text.chars().count() as f32 * size * 0.45,
            size,
            font,
            ..Default::default()
        }
    }

    fn page(index: u32, body: &[&str], heading: Option<&str>) -> PageInput {
        let mut runs = vec![
            run(
                &format!("Running Title of the Book  {}", index + 10),
                60.0,
                30.0,
                8.0,
                0,
            ),
            run(&format!("{}", index + 1), 300.0, 770.0, 8.0, 0),
        ];
        let mut y = 100.0;
        if let Some(h) = heading {
            runs.push(run(h, 60.0, y, 16.0, 1));
            y += 30.0;
        }
        for line in body {
            runs.push(run(line, 60.0, y, 10.0, 0));
            y += 12.0;
        }
        PageInput {
            index,
            width: 612.0,
            height: 792.0,
            fonts: vec![
                FontInfo {
                    name: "Times-Roman".into(),
                    family: "serif".into(),
                },
                FontInfo {
                    name: "Times-Bold".into(),
                    family: "serif".into(),
                },
            ],
            runs,
            graphics: vec![],
        }
    }

    fn book() -> Vec<PageInput> {
        vec![
            page(
                0,
                &[
                    "The first page of body text goes here and on.",
                    "It continues on a second line.",
                ],
                Some("1 Introduction"),
            ),
            page(
                1,
                &[
                    "More body text on the second page, quite long.",
                    "Another line of it.",
                ],
                None,
            ),
            page(
                2,
                &["A third page of text that keeps going and going."],
                Some("2 Method"),
            ),
            page(
                3,
                &[
                    "[1] A. Author. A paper about things. 2001.",
                    "[2] B. Author. Another paper. 2002.",
                ],
                Some("References"),
            ),
        ]
    }

    fn parse(pages: &[PageInput]) -> DocumentModel {
        let mut a = Analyzer::new();
        for p in pages {
            a.add_page(p);
        }
        a.finish()
    }

    #[test]
    fn drops_running_headers_and_page_numbers() {
        let doc = parse(&book());
        assert!(
            doc.blocks.iter().all(|b| !b.text.contains("Running Title")),
            "{:#?}",
            doc.blocks
        );
        assert!(
            doc.blocks
                .iter()
                .all(|b| b.text.trim().parse::<u32>().is_err())
        );
        assert_eq!(doc.body_size, 10.0);
    }

    #[test]
    fn drops_running_headers_whose_chapter_part_changes() {
        // "Book title • chapter title": the chapter part changes every
        // other page, so only the book part repeats on enough pages.
        let pages: Vec<PageInput> = (0..8u32)
            .map(|i| {
                let mut p = page(
                    i,
                    &["Body text of the page goes on for a while here."],
                    None,
                );
                let chapter = [
                    "Beginnings",
                    "Middles Matter",
                    "Endings Here",
                    "Appendix Notes",
                ][i as usize / 2];
                p.runs[0].text = format!("The Book of Examples • {chapter}");
                p
            })
            .collect();
        let doc = parse(&pages);
        assert!(
            doc.blocks
                .iter()
                .all(|b| !b.text.contains("Book of Examples")),
            "{:#?}",
            doc.blocks
        );
        assert_eq!(doc.blocks.len(), 8);
    }

    #[test]
    fn finds_headings_references_and_parents() {
        let doc = parse(&book());
        let headings: Vec<(&str, u8)> = doc
            .blocks
            .iter()
            .filter(|b| b.kind == BlockKind::Heading)
            .map(|b| (b.text.as_str(), b.level))
            .collect();
        assert_eq!(
            headings,
            vec![("1 Introduction", 1), ("2 Method", 1), ("References", 1)]
        );
        let refs = doc
            .blocks
            .iter()
            .filter(|b| b.kind == BlockKind::Reference)
            .count();
        assert_eq!(refs, 1, "{:#?}", doc.blocks); // the two entries form one block
        let second_page = doc.blocks.iter().find(|b| b.page == 1).unwrap();
        let intro = doc
            .blocks
            .iter()
            .find(|b| b.text == "1 Introduction")
            .unwrap();
        assert_eq!(second_page.parent_id.as_ref(), Some(&intro.id));
    }

    #[test]
    fn ids_are_stable_and_unaffected_by_other_blocks() {
        let a = parse(&book());
        let b = parse(&book());
        assert_eq!(
            a.blocks.iter().map(|x| &x.id).collect::<Vec<_>>(),
            b.blocks.iter().map(|x| &x.id).collect::<Vec<_>>()
        );

        // A parser change that adds a block on page 0 leaves the other ids alone.
        let mut changed = book();
        changed[0].runs.push(run(
            "An extra caption-like line far below.",
            60.0,
            600.0,
            10.0,
            0,
        ));
        let c = parse(&changed);
        for blk in a.blocks.iter() {
            assert!(c.blocks.iter().any(|x| x.id == blk.id), "lost {}", blk.text);
        }
    }

    #[test]
    fn repeated_text_on_a_page_gets_distinct_ids() {
        let p = page(
            0,
            &["Same line of text here.", "", "Same line of text here."],
            None,
        );
        let mut p2 = p.clone();
        // Make the repeats separate blocks.
        p2.runs[3].baseline += 40.0;
        let doc = parse(&[p2]);
        let ids: Vec<&String> = doc.blocks.iter().map(|b| &b.id).collect();
        let mut dedup = ids.clone();
        dedup.dedup();
        assert_eq!(ids.len(), dedup.len());
    }
}
