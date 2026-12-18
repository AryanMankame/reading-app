//! Step 2: reading order with recursive XY-cut.
//!
//! Picture the page's text lines as boxes. Look for a straight band of empty
//! space that crosses the whole region:
//!
//! * a **vertical** band (a column gutter) splits the region into left and
//!   right, read left first;
//! * a **horizontal** band (space between a title and the columns, or
//!   between paragraphs) splits it into top and bottom, read top first.
//!
//! Cut there, and repeat on each part until no band is left. The leaves, in
//! the order the cuts produce them, are the reading order.
//!
//! Choices that matter in practice:
//! * Columns are tried first. In a two-column region, paragraph gaps in the
//!   left and right columns sometimes line up and form a full-width
//!   horizontal band; cutting there first would read top-left, top-right,
//!   bottom-left, bottom-right. A gutter runs the full height of the region,
//!   so cutting it first reads each column top to bottom.
//! * A vertical cut is only accepted when both sides hold real text (at least
//!   two lines and an eighth of the region's width). This stops list numbers
//!   ("1." ... "2.") or a narrow margin note from being read as a column.
//! * Horizontal cuts take the widest gap first, so section breaks are cut
//!   before paragraph breaks.

use super::types::{LayoutConfig, Rect};

#[derive(Debug, Clone, Copy)]
pub struct Item {
    pub bbox: Rect,
    /// Typical font size, to scale the gap thresholds.
    pub size: f32,
}

/// Order `items` (indices into the input) into reading-order leaves.
pub fn xy_cut(items: &[Item], config: &LayoutConfig) -> Vec<Vec<usize>> {
    let all: Vec<usize> = (0..items.len()).collect();
    let mut out = Vec::new();
    cut(items, all, &mut out, 0, config);
    out
}

fn bounds(items: &[Item], idx: &[usize]) -> Rect {
    idx.iter()
        .skip(1)
        .fold(items[idx[0]].bbox, |acc, &i| acc.union(&items[i].bbox))
}

fn median_size(items: &[Item], idx: &[usize]) -> f32 {
    let mut s: Vec<f32> = idx.iter().map(|&i| items[i].size).collect();
    s.sort_by(f32::total_cmp);
    s[s.len() / 2].max(4.0)
}

/// Gaps in the projection of [start, end) intervals: (gap start, gap end).
fn gaps(mut spans: Vec<(f32, f32)>) -> Vec<(f32, f32)> {
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut out = Vec::new();
    let mut reach = f32::NEG_INFINITY;
    for (s, e) in spans {
        if reach.is_finite() && s > reach {
            out.push((reach, s));
        }
        reach = reach.max(e);
    }
    out
}

fn cut(
    items: &[Item],
    idx: Vec<usize>,
    out: &mut Vec<Vec<usize>>,
    depth: u32,
    config: &LayoutConfig,
) {
    if idx.len() <= 1 || depth > 64 {
        if !idx.is_empty() {
            out.push(idx);
        }
        return;
    }
    let region = bounds(items, &idx);
    let em = median_size(items, &idx);

    // 1. Columns: the widest vertical gap with real text on both sides.
    let mut best_x: Option<(f32, f32)> = None;
    for (a, b) in gaps(
        idx.iter()
            .map(|&i| (items[i].bbox.x, items[i].bbox.x1()))
            .collect(),
    ) {
        let width = b - a;
        if width < (config.column_gap * em).max(6.0) {
            continue;
        }
        let mid = (a + b) / 2.0;
        let left: Vec<usize> = idx
            .iter()
            .copied()
            .filter(|&i| items[i].bbox.x1() <= mid)
            .collect();
        let right_n = idx.len() - left.len();
        let left_w = a - region.x;
        let right_w = region.x1() - b;
        let min_w = config.column_min_share * region.w;
        if left.len() >= 2
            && right_n >= 2
            && left_w >= min_w
            && right_w >= min_w
            && best_x.is_none_or(|(ba, bb)| width > bb - ba)
        {
            best_x = Some((a, b));
        }
    }
    if let Some((a, b)) = best_x {
        let mid = (a + b) / 2.0;
        let (left, right): (Vec<usize>, Vec<usize>) =
            idx.into_iter().partition(|&i| items[i].bbox.x1() <= mid);
        cut(items, left, out, depth + 1, config);
        cut(items, right, out, depth + 1, config);
        return;
    }

    // 2. Rows: the widest horizontal gap.
    let ys = gaps(
        idx.iter()
            .map(|&i| (items[i].bbox.y, items[i].bbox.y1()))
            .collect(),
    );
    let best_y = ys
        .into_iter()
        .filter(|(a, b)| b - a >= config.row_gap * em)
        .max_by(|x, y| (x.1 - x.0).total_cmp(&(y.1 - y.0)));
    if let Some((a, b)) = best_y {
        let mid = (a + b) / 2.0;
        let (top, bottom): (Vec<usize>, Vec<usize>) =
            idx.into_iter().partition(|&i| items[i].bbox.y1() <= mid);
        cut(items, top, out, depth + 1, config);
        cut(items, bottom, out, depth + 1, config);
        return;
    }

    // 3. No band left: a leaf, read row by row, left to right. Rows are
    // assigned first (a box joins the current row when it overlaps the row's
    // band by half its height), then sorted: a total order, which a pairwise
    // "same row?" comparison would not be.
    let mut leaf = idx;
    leaf.sort_by(|&a, &b| items[a].bbox.y.total_cmp(&items[b].bbox.y));
    let mut row_of = vec![0usize; items.len()];
    let mut row = 0usize;
    let mut band: Option<(f32, f32)> = None;
    for &i in &leaf {
        let b = &items[i].bbox;
        match band {
            Some((top, bottom))
                if bottom.min(b.y1()) - top.max(b.y) > 0.5 * b.h.min(bottom - top) =>
            {
                band = Some((top.min(b.y), bottom.max(b.y1())));
            }
            _ => {
                if band.is_some() {
                    row += 1;
                }
                band = Some((b.y, b.y1()));
            }
        }
        row_of[i] = row;
    }
    leaf.sort_by(|&a, &b| {
        row_of[a]
            .cmp(&row_of[b])
            .then(items[a].bbox.x.total_cmp(&items[b].bbox.x))
    });
    out.push(leaf);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(x: f32, y: f32, w: f32) -> Item {
        Item {
            bbox: Rect { x, y, w, h: 10.6 },
            size: 10.0,
        }
    }

    fn order(items: &[Item]) -> Vec<usize> {
        xy_cut(items, &LayoutConfig::default())
            .into_iter()
            .flatten()
            .collect()
    }

    #[test]
    fn reads_a_title_then_the_left_column_then_the_right() {
        let mut items = vec![item(50.0, 40.0, 500.0)]; // 0: title across both columns
        for k in 0..5 {
            items.push(item(50.0, 80.0 + 12.0 * k as f32, 240.0)); // 1..=5 left column
        }
        for k in 0..5 {
            items.push(item(310.0, 80.0 + 12.0 * k as f32, 240.0)); // 6..=10 right column
        }
        assert_eq!(order(&items), (0..=10).collect::<Vec<_>>());
    }

    #[test]
    fn columns_win_over_paragraph_gaps_that_line_up() {
        // Both columns have a paragraph break at the same height.
        let mut items = Vec::new();
        for y in [80.0, 92.0, 120.0, 132.0] {
            items.push(item(50.0, y, 240.0));
        }
        for y in [80.0, 92.0, 120.0, 132.0] {
            items.push(item(310.0, y, 240.0));
        }
        assert_eq!(order(&items), (0..8).collect::<Vec<_>>());
    }

    #[test]
    fn a_numbered_list_is_not_read_as_two_columns() {
        // "1." "2." "3." markers set apart from their text by a wide gap.
        let mut items = Vec::new();
        for k in 0..3 {
            let y = 80.0 + 12.0 * k as f32;
            items.push(item(50.0, y, 10.0)); // marker
            items.push(item(80.0, y, 400.0)); // text
        }
        assert_eq!(order(&items), vec![0, 1, 2, 3, 4, 5]);
    }

    #[test]
    fn full_width_text_below_columns_comes_last() {
        let mut items = Vec::new();
        for k in 0..4 {
            items.push(item(50.0, 80.0 + 12.0 * k as f32, 240.0));
        }
        for k in 0..4 {
            items.push(item(310.0, 80.0 + 12.0 * k as f32, 240.0));
        }
        items.push(item(50.0, 200.0, 500.0)); // a wide table or footnote
        assert_eq!(order(&items), (0..9).collect::<Vec<_>>());
    }
}
