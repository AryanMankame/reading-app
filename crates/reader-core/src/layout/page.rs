//! Step 3: one page -> blocks in reading order, and the page's text.
//!
//! Lines (and figure regions) are ordered by the XY-cut, then consecutive
//! lines are grouped into blocks: a new block starts at a clear vertical gap,
//! a change of font size or weight, an indented first line, a list marker or
//! a caption label. The page text is built from the blocks in that order,
//! with a box per UTF-16 unit, so selection, highlights and search all follow
//! the reading order.

use super::classify::{self, Features};
use super::fonts::{FontStyle, style_of};
use super::graphics::figure_regions;
use super::lines::{ASCENT, DESCENT, Line, build_lines, run_box};

const _UNUSED_DESCENT: f32 = DESCENT;
use super::types::{BlockKind, LayoutBlock, LayoutConfig, PageInput, PageLayout, Rect};
use super::xycut::{Item, xy_cut};

/// A block before it is written into the page text.
struct Draft {
    lines: Vec<usize>,
    /// For each line after the first: continues the previous line on the
    /// same row (joined with a space instead of a line break).
    same_row: Vec<bool>,
    figure: Option<Rect>,
    /// Figure or Equation for regions.
    region_kind: BlockKind,
    /// Lines absorbed by a figure (its labels).
    figure_lines: Vec<usize>,
}

pub fn layout_page(input: &PageInput) -> PageLayout {
    layout_page_with(input, &LayoutConfig::default())
}

pub fn layout_page_with(input: &PageInput, config: &LayoutConfig) -> PageLayout {
    let styles: Vec<FontStyle> = input.fonts.iter().map(style_of).collect();
    let style = |font: u32| styles.get(font as usize).copied().unwrap_or_default();

    // Runs with no real text: blank, or control codes from fonts that have no
    // character mapping (the PDF only looks like text).
    let readable = |i: usize| is_readable(&input.runs[i].text);
    let usable: Vec<usize> = (0..input.runs.len())
        .filter(|&i| !input.runs[i].rotated && readable(i))
        .collect();
    let rotated: Vec<usize> = (0..input.runs.len())
        .filter(|&i| input.runs[i].rotated && readable(i))
        .collect();
    let lines = build_lines(&input.runs, &usable, config);

    // Regions read as one unit: figures (with the lines inside them, their
    // labels) and displayed equations (math lines with their sub- and
    // superscripts, which would otherwise be scattered by the XY-cut).
    let text_boxes: Vec<Rect> = lines.iter().map(|l| l.bbox).collect();
    let mut figures = figure_regions(&input.graphics, &text_boxes, input.width, input.height);
    let mut region_kinds = vec![BlockKind::Figure; figures.len()];
    for eq in equation_regions(&input.runs, &lines, &style) {
        if figures
            .iter()
            .all(|f| f.intersection_area(&eq) < 0.5 * eq.area())
        {
            figures.push(eq);
            region_kinds.push(BlockKind::Equation);
        }
    }
    let mut absorbed: Vec<Option<usize>> = vec![None; lines.len()];
    for (li, l) in lines.iter().enumerate() {
        let (cx, cy) = l.bbox.center();
        absorbed[li] = figures.iter().position(|f| f.contains_point(cx, cy));
    }

    // XY-cut over free lines and figure regions.
    let free: Vec<usize> = (0..lines.len())
        .filter(|&i| absorbed[i].is_none())
        .collect();
    let mut items: Vec<Item> = free
        .iter()
        .map(|&i| Item {
            bbox: lines[i].bbox,
            size: lines[i].size,
        })
        .collect();
    let body = median_line_size(&lines);
    for f in &figures {
        items.push(Item {
            bbox: *f,
            size: body,
        });
    }
    let leaves = xy_cut(&items, config);

    // Walk the ordered items, grouping lines into blocks.
    let gap_limit = paragraph_gap(&lines, &leaves, &free, config.paragraph_gap);
    let mut drafts: Vec<Draft> = Vec::new();
    let mut prev_line: Option<usize> = None;
    for leaf in &leaves {
        for &it in leaf {
            if it >= free.len() {
                let fi = it - free.len();
                let labels = (0..lines.len())
                    .filter(|&l| absorbed[l] == Some(fi))
                    .collect();
                drafts.push(Draft {
                    lines: Vec::new(),
                    same_row: Vec::new(),
                    figure: Some(figures[fi]),
                    region_kind: region_kinds[fi],
                    figure_lines: labels,
                });
                prev_line = None;
                continue;
            }
            let li = free[it];
            // A fragment to the right on the same row (names separated by
            // wide gaps, a run-in heading) continues the line.
            let continues_row = prev_line.is_some_and(|p| same_row(&lines[p], &lines[li]));
            let starts_block = match (prev_line, drafts.last()) {
                (Some(_), Some(d)) if d.figure.is_none() && continues_row => false,
                (Some(p), Some(d)) if d.figure.is_none() => {
                    breaks(&input.runs, &lines, &style, p, li, gap_limit)
                }
                _ => true,
            };
            if starts_block {
                drafts.push(Draft {
                    lines: vec![li],
                    same_row: Vec::new(),
                    figure: None,
                    region_kind: BlockKind::Paragraph,
                    figure_lines: Vec::new(),
                });
            } else {
                let d = drafts.last_mut().unwrap();
                d.lines.push(li);
                d.same_row.push(continues_row);
            }
            prev_line = Some(li);
        }
    }

    // Write the text, block by block.
    let mut w = TextWriter::new(input.width, input.height);
    let mut blocks = Vec::new();
    for d in &drafts {
        let start = w.len;
        let mut stats = Stats::default();
        let source = if d.figure.is_some() {
            &d.figure_lines
        } else {
            &d.lines
        };
        for (k, &li) in source.iter().enumerate() {
            let joined =
                k > 0 && d.figure.is_none() && d.same_row.get(k - 1).copied().unwrap_or(false);
            if joined {
                w.join_row();
            }
            w.line(input, &lines[li], &style, &mut stats);
        }
        let end = w.trim_end_from(start);
        let bbox = match d.figure {
            Some(f) => f,
            None => d
                .lines
                .iter()
                .skip(1)
                .fold(lines[d.lines[0]].bbox, |acc, &l| acc.union(&lines[l].bbox)),
        };
        let text = w.slice(start, end);
        let features = Features {
            text: &text,
            size: stats.size(),
            bold: stats.ratio(stats.bold),
            math: stats.ratio(stats.math),
            lines: source.len() as u32,
            top: bbox.y / input.height,
            bottom: bbox.y1() / input.height,
            figure: d.figure.is_some(),
        };
        let kind = if d.figure.is_some() {
            d.region_kind
        } else {
            classify::kind_on_page(&features, body)
        };
        blocks.push(LayoutBlock {
            start,
            end,
            bbox: bbox.to_page(input.width, input.height),
            kind,
            size: features.size,
            bold: features.bold,
            math: features.math,
            lines: features.lines,
        });
        w.newline();
    }

    // Rotated or vertical text: kept (searchable, selectable) after the flow.
    if !rotated.is_empty() {
        let start = w.len;
        let mut bbox: Option<Rect> = None;
        for &ri in &rotated {
            let r = &input.runs[ri];
            let b = run_box(r);
            bbox = Some(bbox.map_or(b, |x| x.union(&b)));
            w.push_run(r, &b);
            w.newline();
        }
        let end = w.trim_end_from(start);
        blocks.push(LayoutBlock {
            start,
            end,
            bbox: bbox.unwrap_or_default().to_page(input.width, input.height),
            kind: BlockKind::Other,
            size: body,
            bold: 0.0,
            math: 0.0,
            lines: rotated.len() as u32,
        });
        w.newline();
    }

    PageLayout {
        page: input.index,
        text: w.text,
        boxes: w.boxes,
        blocks,
    }
}

/// Text a reader can read: not blank and mostly not control codes.
fn is_readable(text: &str) -> bool {
    let total = text.chars().filter(|c| !c.is_whitespace()).count();
    let control = text
        .chars()
        .filter(|c| c.is_control() && !c.is_whitespace())
        .count();
    total > 0 && control * 2 < total
}

/// Displayed equations: lines set mostly in math fonts, joined with their
/// neighbouring math lines and the tiny lines around them (indices,
/// exponents, limits of a sum). Returns one rectangle per equation.
fn equation_regions(
    runs: &[super::types::TextRun],
    lines: &[Line],
    style: &impl Fn(u32) -> FontStyle,
) -> Vec<Rect> {
    let info: Vec<(f32, usize)> = lines
        .iter()
        .map(|l| {
            let (mut math, mut total) = (0usize, 0usize);
            for &r in &l.runs {
                let n = runs[r].text.chars().filter(|c| !c.is_whitespace()).count();
                total += n;
                let symbols = runs[r]
                    .text
                    .chars()
                    .filter(|c| "=∑∫∏≤≥∈→⇒⇔≈≠±×∂∇√∞".contains(*c))
                    .count();
                math += if style(runs[r].font).math { n } else { symbols };
            }
            (
                if total > 0 {
                    math as f32 / total as f32
                } else {
                    0.0
                },
                total,
            )
        })
        .collect();
    let seed = |i: usize| info[i].0 >= 0.5 && info[i].1 <= 120;
    let tiny = |i: usize| info[i].1 <= 6;
    let near = |a: &Rect, b: &Rect, em: f32| {
        a.x <= b.x1() + 2.0 * em
            && b.x <= a.x1() + 2.0 * em
            && a.y <= b.y1() + 0.6 * em
            && b.y <= a.y1() + 0.6 * em
    };
    let mut cluster: Vec<Option<usize>> = vec![None; lines.len()];
    let mut rects: Vec<Rect> = Vec::new();
    for i in (0..lines.len()).filter(|&i| seed(i)) {
        let em = lines[i].size;
        let found = rects.iter().position(|r| near(r, &lines[i].bbox, em));
        match found {
            Some(c) => {
                rects[c] = rects[c].union(&lines[i].bbox);
                cluster[i] = Some(c);
            }
            None => {
                rects.push(lines[i].bbox);
                cluster[i] = Some(rects.len() - 1);
            }
        }
    }
    // Attach indices and exponents (tiny lines) touching an equation.
    for i in (0..lines.len()).filter(|&i| cluster[i].is_none() && tiny(i)) {
        let em = lines[i].size;
        if let Some(c) = rects.iter().position(|r| near(r, &lines[i].bbox, em)) {
            rects[c] = rects[c].union(&lines[i].bbox);
        }
    }
    rects
}

/// `b` is on the same row as `a` and to its right.
fn same_row(a: &Line, b: &Line) -> bool {
    let overlap = a.bbox.y1().min(b.bbox.y1()) - a.bbox.y.max(b.bbox.y);
    overlap > 0.5 * a.bbox.h.min(b.bbox.h) && b.bbox.x >= a.bbox.x1() - 0.5 * a.size.min(b.size)
}

fn median_line_size(lines: &[Line]) -> f32 {
    if lines.is_empty() {
        return 10.0;
    }
    let mut s: Vec<f32> = lines.iter().map(|l| l.size).collect();
    s.sort_by(f32::total_cmp);
    s[s.len() / 2]
}

/// The vertical gap above which two lines belong to different paragraphs:
/// clearly more than the usual space between lines of this page.
fn paragraph_gap(lines: &[Line], leaves: &[Vec<usize>], free: &[usize], extra: f32) -> f32 {
    let mut gaps = Vec::new();
    let mut prev: Option<&Line> = None;
    for &it in leaves.iter().flatten() {
        let Some(&li) = free.get(it) else {
            prev = None;
            continue;
        };
        let l = &lines[li];
        if let Some(p) = prev {
            let g = l.bbox.y - p.bbox.y1();
            if g > -0.2 * l.size && g < 2.0 * l.size {
                gaps.push(g / l.size);
            }
        }
        prev = Some(l);
    }
    if gaps.is_empty() {
        return 0.5;
    }
    gaps.sort_by(f32::total_cmp);
    let typical = gaps[gaps.len() / 2].max(0.0);
    (typical + extra).max(typical * 1.6).max(0.45)
}

/// Does line `b` start a new block after line `a`?
fn breaks(
    runs: &[super::types::TextRun],
    lines: &[Line],
    style: &impl Fn(u32) -> FontStyle,
    a: usize,
    b: usize,
    gap_limit_em: f32,
) -> bool {
    let (la, lb) = (&lines[a], &lines[b]);
    let size_a = la.size;
    let size_b = lb.size;
    if (size_a - size_b).abs() > 0.15 * size_a.max(size_b) {
        return true;
    }
    let gap = lb.bbox.y - la.bbox.y1();
    if gap > gap_limit_em * size_b {
        return true;
    }
    // Not directly below (e.g. the next column): new block.
    if gap < -0.5 * size_b || lb.bbox.x > la.bbox.x1() || lb.bbox.x1() < la.bbox.x {
        return true;
    }
    let bold = |l: &Line| {
        let (mut b, mut t) = (0usize, 0usize);
        for &r in &l.runs {
            let n = runs[r].text.chars().count();
            t += n;
            if style(runs[r].font).bold {
                b += n;
            }
        }
        t > 0 && b * 10 >= t * 7
    };
    if bold(la) != bold(lb) {
        return true;
    }
    let first = runs[lb.runs[0]].text.trim_start();
    if classify::starts_list_item(first) || classify::starts_caption(first) {
        return true;
    }
    // An indented first line starts a paragraph.
    lb.bbox.x > la.bbox.x + 0.9 * size_b && lb.bbox.x1() >= la.bbox.x1() - 2.0 * size_b
}

#[derive(Default)]
struct Stats {
    chars: f32,
    bold: f32,
    math: f32,
    size_weighted: f32,
}

impl Stats {
    fn ratio(&self, v: f32) -> f32 {
        if self.chars > 0.0 {
            v / self.chars
        } else {
            0.0
        }
    }
    fn size(&self) -> f32 {
        if self.chars > 0.0 {
            self.size_weighted / self.chars
        } else {
            0.0
        }
    }
}

/// Builds the page text and its per-UTF-16-unit boxes.
struct TextWriter {
    text: String,
    boxes: Vec<f32>,
    len: u32,
    w: f32,
    h: f32,
}

impl TextWriter {
    fn new(w: f32, h: f32) -> Self {
        Self {
            text: String::new(),
            boxes: Vec::new(),
            len: 0,
            w,
            h,
        }
    }

    fn push_char(&mut self, c: char, b: Rect) {
        self.text.push(c);
        for _ in 0..c.len_utf16() {
            self.boxes
                .extend_from_slice(&[b.x / self.w, b.y / self.h, b.w / self.w, b.h / self.h]);
            self.len += 1;
        }
    }

    fn push_run(&mut self, r: &super::types::TextRun, b: &Rect) {
        let units: Vec<u16> = r.text.encode_utf16().collect();
        let weights = r
            .weights
            .as_ref()
            .filter(|w| w.len() == units.len() && w.iter().all(|x| x.is_finite() && *x >= 0.0));
        let total: f32 = weights.map_or(units.len() as f32, |w| w.iter().sum());
        let mut x = b.x;
        let mut unit = 0usize;
        for c in r.text.chars() {
            let n = c.len_utf16();
            let share: f32 = match weights {
                Some(w) => w[unit..unit + n].iter().sum(),
                None => n as f32,
            };
            let cw = if total > 0.0 {
                b.w * share / total
            } else {
                0.0
            };
            self.push_char(
                c,
                Rect {
                    x,
                    y: b.y,
                    w: cw,
                    h: b.h,
                },
            );
            x += cw;
            unit += n;
        }
    }

    fn line(
        &mut self,
        input: &PageInput,
        line: &Line,
        style: &impl Fn(u32) -> FontStyle,
        stats: &mut Stats,
    ) {
        let mut prev_right: Option<f32> = None;
        for &ri in &line.runs {
            let r = &input.runs[ri];
            let b = run_box(r);
            if let Some(pr) = prev_right {
                let gap = b.x - pr;
                let size = b.h / (ASCENT + DESCENT);
                if gap > 0.15 * size
                    && !self.text.ends_with(char::is_whitespace)
                    && !r.text.starts_with(char::is_whitespace)
                {
                    self.push_char(
                        ' ',
                        Rect {
                            x: pr,
                            y: b.y,
                            w: gap,
                            h: b.h,
                        },
                    );
                }
            }
            self.push_run(r, &b);
            let n = r.text.chars().filter(|c| !c.is_whitespace()).count() as f32;
            let st = style(r.font);
            stats.chars += n;
            stats.size_weighted += n * r.size;
            if st.bold {
                stats.bold += n;
            }
            if st.math {
                stats.math += n;
            }
            prev_right = Some(b.x1());
        }
        self.newline();
    }

    /// Undo the line break just written: the next fragment continues this row.
    fn join_row(&mut self) {
        if self.text.ends_with('\n') {
            self.text.pop();
            self.boxes.truncate(self.boxes.len() - 4);
            self.len -= 1;
            if !self.text.ends_with(char::is_whitespace) {
                self.push_char(' ', Rect::default());
            }
        }
    }

    fn newline(&mut self) {
        if !self.text.is_empty() && !self.text.ends_with('\n') {
            self.push_char('\n', Rect::default());
        }
    }

    /// End offset of the text written so far, without trailing whitespace
    /// (never before `from`: an empty block ends where it starts).
    fn trim_end_from(&self, from: u32) -> u32 {
        let trimmed = self.text.trim_end();
        (trimmed.encode_utf16().count() as u32).max(from)
    }

    fn slice(&self, start: u32, end: u32) -> String {
        let units: Vec<u16> = self.text.encode_utf16().collect();
        let end = (end as usize).min(units.len());
        let start = (start as usize).min(end);
        String::from_utf16_lossy(&units[start..end])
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
            width: text.chars().count() as f32 * size * 0.5,
            size,
            font,
            ..Default::default()
        }
    }

    fn fonts() -> Vec<FontInfo> {
        vec![
            FontInfo {
                name: "Times-Roman".into(),
                family: "serif".into(),
            },
            FontInfo {
                name: "Times-Bold".into(),
                family: "serif".into(),
            },
        ]
    }

    fn blocks_text(p: &PageLayout) -> Vec<String> {
        let units: Vec<u16> = p.text.encode_utf16().collect();
        p.blocks
            .iter()
            .map(|b| String::from_utf16_lossy(&units[b.start as usize..b.end as usize]))
            .collect()
    }

    #[test]
    fn two_columns_are_read_column_by_column() {
        let mut runs = vec![run("A Title Over Both Columns", 60.0, 60.0, 16.0, 1)];
        for k in 0..4 {
            runs.push(run(
                &format!("left line {k}"),
                60.0,
                100.0 + 12.0 * k as f32,
                10.0,
                0,
            ));
            runs.push(run(
                &format!("right line {k}"),
                320.0,
                100.0 + 12.0 * k as f32,
                10.0,
                0,
            ));
        }
        let p = layout_page(&PageInput {
            index: 0,
            width: 612.0,
            height: 792.0,
            fonts: fonts(),
            runs,
            graphics: vec![],
        });
        assert_eq!(
            blocks_text(&p),
            vec![
                "A Title Over Both Columns".to_string(),
                "left line 0\nleft line 1\nleft line 2\nleft line 3".to_string(),
                "right line 0\nright line 1\nright line 2\nright line 3".to_string(),
            ]
        );
        assert_eq!(p.blocks[0].kind, BlockKind::Heading);
        assert_eq!(p.boxes.len(), p.text.encode_utf16().count() * 4);
    }

    #[test]
    fn fragments_on_one_row_stay_one_line() {
        let runs = vec![
            run("Ada Lovelace,", 60.0, 100.0, 10.0, 0),
            run("Alan Turing,", 140.0, 100.0, 10.0, 0),
            run("Grace Hopper", 220.0, 100.0, 10.0, 0),
        ];
        let p = layout_page(&PageInput {
            index: 0,
            width: 612.0,
            height: 792.0,
            fonts: fonts(),
            runs,
            graphics: vec![],
        });
        assert_eq!(
            blocks_text(&p),
            vec!["Ada Lovelace, Alan Turing, Grace Hopper".to_string()]
        );
    }

    #[test]
    fn paragraph_breaks_by_gap_and_by_indent() {
        let runs = vec![
            run("First paragraph line one", 60.0, 100.0, 10.0, 0),
            run("and line two.", 60.0, 112.0, 10.0, 0),
            run("Second after a gap", 60.0, 140.0, 10.0, 0),
            run("continues here", 60.0, 152.0, 10.0, 0),
            run("Indented third", 75.0, 164.0, 10.0, 0),
            run("paragraph text goes on", 60.0, 176.0, 10.0, 0),
        ];
        let p = layout_page(&PageInput {
            index: 0,
            width: 612.0,
            height: 792.0,
            fonts: fonts(),
            runs,
            graphics: vec![],
        });
        assert_eq!(blocks_text(&p).len(), 3, "{:?}", blocks_text(&p));
    }

    #[test]
    fn utf16_offsets_and_spaces_between_runs() {
        let runs = vec![
            run("café", 60.0, 100.0, 10.0, 0),
            run("🙂ok", 85.0, 100.0, 10.0, 0),
        ];
        let p = layout_page(&PageInput {
            index: 0,
            width: 612.0,
            height: 792.0,
            fonts: fonts(),
            runs,
            graphics: vec![],
        });
        assert_eq!(p.text, "café 🙂ok\n");
        // "café" 4 units, a space, the emoji 2 units, "ok" 2 units.
        assert_eq!(p.blocks[0].end, 9);
    }

    /// Messy input must never panic: a panic aborts the whole WebAssembly worker.
    #[test]
    fn never_panics_on_odd_pages() {
        let mut seed: u64 = 0x9e3779b97f4a7c15;
        let mut rnd = move || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            (seed % 10_000) as f32 / 10_000.0
        };
        let words = [
            "",
            " ",
            "a",
            "Figure 1.",
            "•",
            "1.",
            "🙂",
            "é",
            "\n",
            "the quick brown fox",
            "∑x=1",
        ];
        for _ in 0..400 {
            let n = (rnd() * 40.0) as usize;
            let runs = (0..n)
                .map(|_| TextRun {
                    text: words[(rnd() * words.len() as f32) as usize % words.len()].to_string(),
                    x: rnd() * 700.0 - 50.0,
                    baseline: rnd() * 900.0 - 50.0,
                    width: rnd() * 300.0 - 20.0,
                    size: rnd() * 30.0,
                    font: (rnd() * 3.0) as u32,
                    rotated: rnd() < 0.05,
                    weights: if rnd() < 0.3 {
                        Some(vec![rnd(); (rnd() * 5.0) as usize])
                    } else {
                        None
                    },
                })
                .collect();
            let graphics = (0..(rnd() * 10.0) as usize)
                .map(|_| Rect {
                    x: rnd() * 600.0,
                    y: rnd() * 800.0,
                    w: rnd() * 300.0,
                    h: rnd() * 300.0,
                })
                .collect();
            let input = PageInput {
                index: 0,
                width: 612.0,
                height: 792.0,
                fonts: fonts(),
                runs,
                graphics,
            };
            let p = layout_page(&input);
            let len = p.text.encode_utf16().count() as u32;
            assert_eq!(p.boxes.len() as u32, len * 4);
            for b in &p.blocks {
                assert!(b.start <= b.end && b.end <= len);
            }
            let mut a = crate::layout::Analyzer::new();
            a.add_page(&input);
            a.finish();
        }
    }
}
