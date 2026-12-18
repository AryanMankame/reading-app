//! Figure regions from images and vector drawings.
//!
//! Every image and drawn path has a bounding box. Boxes that touch or nearly
//! touch are merged (union-find), and the merged regions that are big enough
//! become figure candidates. A region densely covered by text is a table or
//! a framed box, not a figure, and is dropped. Page-sized backgrounds are
//! ignored. Hairlines (axes, rules) help join a figure's parts, but a region
//! made only of hairlines (an underline, a table rule) is not a figure.

use super::types::Rect;

const MERGE_DIST: f32 = 8.0;

fn is_hairline(r: &Rect) -> bool {
    r.w <= 2.5 || r.h <= 2.5
}

pub fn figure_regions(
    graphics: &[Rect],
    text_boxes: &[Rect],
    page_w: f32,
    page_h: f32,
) -> Vec<Rect> {
    let page_area = page_w * page_h;
    let rects: Vec<Rect> = graphics
        .iter()
        .copied()
        .filter(|r| r.w >= 0.0 && r.h >= 0.0 && (r.w > 0.0 || r.h > 0.0))
        // Backgrounds and page frames.
        .filter(|r| r.area() < 0.85 * page_area)
        .collect();
    if rects.is_empty() {
        return Vec::new();
    }

    // Union-find over boxes that are within MERGE_DIST of each other.
    let mut parent: Vec<usize> = (0..rects.len()).collect();
    fn find(p: &mut [usize], i: usize) -> usize {
        let mut i = i;
        while p[i] != i {
            p[i] = p[p[i]];
            i = p[i];
        }
        i
    }
    let near = |a: &Rect, b: &Rect| {
        a.x <= b.x1() + MERGE_DIST
            && b.x <= a.x1() + MERGE_DIST
            && a.y <= b.y1() + MERGE_DIST
            && b.y <= a.y1() + MERGE_DIST
    };
    for i in 0..rects.len() {
        for j in (i + 1)..rects.len() {
            if near(&rects[i], &rects[j]) {
                let (a, b) = (find(&mut parent, i), find(&mut parent, j));
                if a != b {
                    parent[a] = b;
                }
            }
        }
    }
    // (root, bounds, has a solid shape)
    let mut regions: Vec<(usize, Rect, bool)> = Vec::new();
    for (i, shape) in rects.iter().enumerate() {
        let root = find(&mut parent, i);
        let solid = !is_hairline(shape);
        match regions.iter_mut().find(|(r, _, _)| *r == root) {
            Some((_, rect, s)) => {
                *rect = rect.union(shape);
                *s |= solid;
            }
            None => regions.push((root, *shape, solid)),
        }
    }

    regions
        .into_iter()
        .filter(|(_, _, solid)| *solid)
        .map(|(_, r, _)| r)
        .filter(|r| r.area() >= 0.015 * page_area && r.w >= 24.0 && r.h >= 24.0)
        .filter(|r| {
            // Mostly text inside: a table or a box, not a figure.
            let covered: f32 = text_boxes.iter().map(|t| t.intersection_area(r)).sum();
            covered < 0.35 * r.area()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(x: f32, y: f32, w: f32, h: f32) -> Rect {
        Rect { x, y, w, h }
    }

    #[test]
    fn merges_the_bars_of_a_chart_into_one_figure() {
        // Bars standing on an x axis, with a y axis on the left.
        let mut shapes: Vec<Rect> = (0..8)
            .map(|i| {
                r(
                    60.0 + i as f32 * 38.0,
                    300.0 - i as f32 * 5.0,
                    24.0,
                    60.0 + i as f32 * 5.0,
                )
            })
            .collect();
        shapes.push(r(54.0, 360.0, 310.0, 0.8)); // x axis
        shapes.push(r(54.0, 230.0, 0.8, 130.0)); // y axis
        let regions = figure_regions(&shapes, &[], 432.0, 648.0);
        assert_eq!(regions.len(), 1);
        assert!(regions[0].w > 280.0);
    }

    #[test]
    fn ignores_backgrounds_rules_and_text_boxes() {
        let page_bg = r(0.0, 0.0, 432.0, 648.0);
        let rule = r(50.0, 100.0, 300.0, 0.5);
        let table = r(50.0, 200.0, 300.0, 100.0);
        let table_text: Vec<Rect> = (0..8)
            .map(|i| r(55.0, 205.0 + i as f32 * 12.0, 290.0, 10.0))
            .collect();
        assert!(figure_regions(&[page_bg, rule, table], &table_text, 432.0, 648.0).is_empty());
    }
}
