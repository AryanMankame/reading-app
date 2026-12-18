//! Step 1: glyph runs -> lines.
//!
//! A line is a row of runs that sit on (about) the same baseline and follow
//! each other closely. A gap wider than about one em ends the line, so the
//! two columns of a paper become separate line fragments, which is what lets
//! the XY-cut see the gutter between them.

use super::types::{LayoutConfig, Rect, TextRun};

/// Share of the font size above / below the baseline that a run's box covers.
pub const ASCENT: f32 = 0.82;
pub const DESCENT: f32 = 0.24;

#[derive(Debug, Clone)]
pub struct Line {
    /// Indices into the page's runs, left to right.
    pub runs: Vec<usize>,
    pub bbox: Rect,
    /// Largest font size on the line.
    pub size: f32,
    pub baseline: f32,
}

pub fn run_box(r: &TextRun) -> Rect {
    let size = if r.size > 0.0 { r.size } else { 10.0 };
    let w = if r.width > 0.0 {
        r.width
    } else {
        r.text.chars().count() as f32 * size * 0.5
    };
    Rect {
        x: r.x,
        y: r.baseline - size * ASCENT,
        w,
        h: size * (ASCENT + DESCENT),
    }
}

/// Group runs into lines. `usable` lists the runs to consider.
pub fn build_lines(runs: &[TextRun], usable: &[usize], config: &LayoutConfig) -> Vec<Line> {
    let mut order: Vec<usize> = usable.to_vec();
    // Top to bottom, then left to right.
    order.sort_by(|&a, &b| {
        let (ra, rb) = (&runs[a], &runs[b]);
        ra.baseline
            .total_cmp(&rb.baseline)
            .then(ra.x.total_cmp(&rb.x))
    });

    let mut lines: Vec<Line> = Vec::new();
    // Lines that may still grow: the ones near the current baseline.
    let mut open: Vec<usize> = Vec::new();
    for i in order {
        let r = &runs[i];
        let b = run_box(r);
        let size = b.h / (ASCENT + DESCENT);
        open.retain(|&li| {
            let l = &lines[li];
            // A line closes once we are well below it.
            r.baseline - l.baseline <= l.size.max(size) * 0.6
        });
        let mut target = None;
        for &li in open.iter().rev() {
            let l = &lines[li];
            let overlap = (l.bbox.y1().min(b.y1()) - l.bbox.y.max(b.y)).max(0.0);
            let same_row = overlap >= 0.5 * l.bbox.h.min(b.h);
            // Distance between the run and the line, whichever side it is on
            // (negative when they overlap).
            let gap = (b.x - l.bbox.x1()).max(l.bbox.x - b.x1());
            let em = l.size.min(size);
            if same_row && gap <= config.line_gap * em {
                target = Some(li);
                break;
            }
        }
        match target {
            Some(li) => {
                let l = &mut lines[li];
                l.runs.push(i);
                l.bbox = l.bbox.union(&b);
                if size > l.size {
                    l.size = size;
                    l.baseline = r.baseline;
                }
            }
            None => {
                lines.push(Line {
                    runs: vec![i],
                    bbox: b,
                    size,
                    baseline: r.baseline,
                });
                open.push(lines.len() - 1);
            }
        }
    }
    for l in &mut lines {
        l.runs.sort_by(|&a, &b| runs[a].x.total_cmp(&runs[b].x));
    }
    lines
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub fn run(text: &str, x: f32, baseline: f32, size: f32) -> TextRun {
        TextRun {
            text: text.into(),
            x,
            baseline,
            width: text.chars().count() as f32 * size * 0.5,
            size,
            ..Default::default()
        }
    }

    #[test]
    fn joins_runs_on_a_baseline_and_splits_at_a_gutter() {
        let runs = vec![
            run("Hello", 50.0, 100.0, 10.0),
            run("world,", 77.0, 100.0, 10.0), // 2 pt gap: same line
            run("Right", 320.0, 100.0, 10.0), // gutter: other column
            run("Next", 50.0, 112.0, 10.0),
        ];
        let lines = build_lines(&runs, &[0, 1, 2, 3], &LayoutConfig::default());
        let texts: Vec<Vec<usize>> = lines.iter().map(|l| l.runs.clone()).collect();
        assert_eq!(texts, vec![vec![0, 1], vec![2], vec![3]]);
    }

    #[test]
    fn keeps_superscripts_on_their_line() {
        let runs = vec![
            run("E = mc", 50.0, 100.0, 10.0),
            TextRun {
                text: "2".into(),
                x: 80.0,
                baseline: 96.5,
                width: 3.5,
                size: 7.0,
                ..Default::default()
            },
        ];
        assert_eq!(
            build_lines(&runs, &[0, 1], &LayoutConfig::default()).len(),
            1
        );
    }
}
