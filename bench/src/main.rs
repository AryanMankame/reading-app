//! Parser benchmark.
//!
//!   node bench/fetch.ts && node bench/extract.ts   (PDF -> bench/.cache/*.json)
//!   cargo run -p reader-bench --release            (report -> bench/results/)
//!   cargo run -p reader-bench --release -- show tracemonkey 1   (blocks of a page)
//!
//! Three measurements:
//! 1. Reading-order accuracy on hand-labelled pages (bench/labels/*.json):
//!    each label lists the start of every block in the correct reading
//!    order; we find each in the parser's page text and count how many
//!    consecutive pairs come out in the right order. The same is computed
//!    for the order PDF.js returns the text in (what the app used before
//!    the parser), as the baseline.
//! 2. Speed: pages per second of the native parser here (the WebAssembly
//!    number, the one the browser sees, comes from extract.ts).
//! 3. Re-anchoring: highlights made on one parse are re-found on another
//!    (old PDF.js order -> parser; parser -> parser with changed thresholds).

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use reader_core::layout::{
    Analyzer, BlockKind, DocumentModel, LayoutConfig, PageInput, PageLayout,
};
use reader_core::{PARSER_VERSION, find_quote};
use serde::Deserialize;

#[derive(Deserialize)]
struct Manifest {
    documents: Vec<DocEntry>,
}

#[derive(Deserialize)]
struct DocEntry {
    id: String,
    category: String,
}

#[derive(Deserialize)]
struct Cache {
    pages: Vec<PageInput>,
}

#[derive(Deserialize, Default)]
struct Labels {
    /// 1-based page number -> block starts in reading order.
    pages: BTreeMap<String, Vec<String>>,
}

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).to_path_buf()
}

fn norm(s: &str) -> String {
    reader_core::layout::ids::normalise(s)
}

/// The page text as PDF.js hands it out: runs in content order (the app's
/// behaviour before the parser, M3).
fn raw_text(p: &PageInput) -> String {
    let mut out = String::new();
    let mut last: Option<(f32, f32, f32)> = None; // right, baseline, size
    for r in &p.runs {
        if r.text.is_empty() {
            continue;
        }
        if let Some((right, baseline, size)) = last {
            if (r.baseline - baseline).abs() >= 0.5 * size.min(r.size) {
                if !out.ends_with('\n') {
                    out.push('\n');
                }
            } else if r.x - right > 0.15 * r.size
                && !out.ends_with(char::is_whitespace)
                && !r.text.starts_with(char::is_whitespace)
            {
                out.push(' ');
            }
        }
        out.push_str(&r.text);
        last = Some((r.x + r.width, r.baseline, r.size));
    }
    out
}

/// Share of consecutive label pairs that appear in order in `text`
/// (labels not found count as wrong). Returns (correct pairs, pairs, missing labels).
fn pair_accuracy(text: &str, labels: &[String]) -> (usize, usize, usize) {
    let t = norm(text);
    let positions: Vec<Option<usize>> = labels.iter().map(|l| t.find(&norm(l))).collect();
    let missing = positions.iter().filter(|p| p.is_none()).count();
    let pairs = labels.len().saturating_sub(1);
    let correct = positions
        .windows(2)
        .filter(|w| matches!((w[0], w[1]), (Some(a), Some(b)) if a < b))
        .count();
    (correct, pairs, missing)
}

fn parse(pages: &[PageInput], config: LayoutConfig) -> (DocumentModel, Vec<PageLayout>) {
    let mut a = Analyzer::with_config(config);
    for p in pages {
        a.add_page(p);
    }
    let layouts = a.pages().to_vec();
    (a.finish(), layouts)
}

// ------------------------------------------------------------------ re-anchoring

struct Highlight {
    page: usize,
    start: usize,
    end: usize,
    quote: String,
    prefix: String,
    suffix: String,
    block: Option<(String, usize, usize)>,
}

#[derive(Default, Debug, Clone, Copy)]
struct Reanchor {
    total: usize,
    by_block: usize,
    by_offsets: usize,
    exact: usize,
    fuzzy: usize,
    orphaned: usize,
}

impl Reanchor {
    fn found(&self) -> usize {
        self.by_block + self.by_offsets + self.exact + self.fuzzy
    }
}

fn u16s(s: &str) -> Vec<u16> {
    s.encode_utf16().collect()
}

fn slice16(units: &[u16], a: usize, b: usize) -> String {
    String::from_utf16_lossy(&units[a.min(units.len())..b.min(units.len())])
}

/// Deterministic pseudo-random highlights on a set of page texts.
fn make_highlights(
    texts: &[Vec<u16>],
    layouts: Option<(&[PageLayout], &DocumentModel)>,
    seed: u64,
    n: usize,
) -> Vec<Highlight> {
    let mut s = seed;
    let mut rnd = move |m: usize| {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s % m.max(1) as u64) as usize
    };
    let candidates: Vec<usize> = (0..texts.len()).filter(|&i| texts[i].len() > 300).collect();
    let mut out = Vec::new();
    for _ in 0..n * 4 {
        if out.len() >= n || candidates.is_empty() {
            break;
        }
        let page = candidates[rnd(candidates.len())];
        let t = &texts[page];
        let mut start = rnd(t.len() - 200);
        while start > 0 && t[start - 1] != b' ' as u16 {
            start -= 1;
        }
        let mut end = start + 15 + rnd(120);
        while end < t.len() && t[end] != b' ' as u16 && t[end] != b'\n' as u16 {
            end += 1;
        }
        let end = end.min(t.len());
        let quote = slice16(t, start, end);
        if norm(&quote).len() < 10 {
            continue;
        }
        let block = layouts.and_then(|(ls, doc)| {
            let l = &ls[page];
            let b = l
                .blocks
                .iter()
                .find(|b| (b.start as usize) <= start && end <= b.end as usize)?;
            let id = doc
                .blocks
                .iter()
                .find(|x| x.page as usize == page && x.start == b.start)?
                .id
                .clone();
            Some((id, start - b.start as usize, end - b.start as usize))
        });
        out.push(Highlight {
            page,
            start,
            end,
            prefix: slice16(t, start.saturating_sub(32), start),
            suffix: slice16(t, end, end + 32),
            quote,
            block,
        });
    }
    out
}

/// Re-find highlights on a new parse: block id, offsets, exact quote, fuzzy.
fn reanchor(hs: &[Highlight], doc: &DocumentModel, texts: &[Vec<u16>]) -> Reanchor {
    let mut r = Reanchor {
        total: hs.len(),
        ..Default::default()
    };
    for h in hs {
        let q = u16s(&h.quote);
        // 0. Block id + offsets in the block.
        if let Some((id, a, b)) = &h.block
            && let Some(blk) = doc.blocks.iter().find(|x| &x.id == id)
            && slice16(&u16s(&blk.text), *a, *b) == h.quote
        {
            r.by_block += 1;
            continue;
        }
        // 1. Page offsets.
        if texts
            .get(h.page)
            .is_some_and(|t| slice16(t, h.start, h.end) == h.quote)
        {
            r.by_offsets += 1;
            continue;
        }
        // 2-3. Quote on the page, then its neighbours.
        let mut done = false;
        for p in [h.page as isize, h.page as isize + 1, h.page as isize - 1] {
            let Some(t) = (p >= 0).then(|| texts.get(p as usize)).flatten() else {
                continue;
            };
            if let Some(m) = find_quote(
                t,
                &q,
                &u16s(&h.prefix),
                &u16s(&h.suffix),
                (p as usize == h.page).then_some(h.start as u32),
            ) {
                if m.exact {
                    r.exact += 1;
                } else {
                    r.fuzzy += 1;
                }
                done = true;
                break;
            }
        }
        if !done {
            r.orphaned += 1;
            if std::env::var("BENCH_ORPHANS").is_ok() {
                eprintln!("ORPHAN p{} {:?}", h.page + 1, h.quote);
            }
        }
    }
    r
}

// ------------------------------------------------------------------ main

fn show(id: &str, page: usize) {
    let cache: Cache = serde_json::from_str(
        &fs::read_to_string(root().join(".cache").join(format!("{id}.json")))
            .expect("run extract.ts first"),
    )
    .unwrap();
    let (doc, layouts) = parse(&cache.pages, LayoutConfig::default());
    let l = &layouts[page - 1];
    let units = u16s(&l.text);
    println!("page {page} of {id}: {} blocks", l.blocks.len());
    for b in &l.blocks {
        let text = slice16(&units, b.start as usize, b.end as usize).replace('\n', " ");
        let final_kind = doc
            .blocks
            .iter()
            .find(|x| x.page as usize == page - 1 && x.start == b.start)
            .map(|x| x.kind);
        println!(
            "[{:?}/{:?}] ({:.2},{:.2} {:.2}x{:.2}) size {:.1}: {}",
            b.kind,
            final_kind.unwrap_or(BlockKind::Header),
            b.bbox.x,
            b.bbox.y,
            b.bbox.w,
            b.bbox.h,
            b.size,
            text.chars().take(90).collect::<String>()
        );
    }
}

/// Where each label of a document lands in the parser's text and in the PDF.js order.
fn check(id: &str) {
    let read = |p: PathBuf| fs::read_to_string(p).unwrap();
    let cache: Cache =
        serde_json::from_str(&read(root().join(".cache").join(format!("{id}.json")))).unwrap();
    let labels: Labels =
        serde_json::from_str(&read(root().join("labels").join(format!("{id}.json")))).unwrap();
    let (_, layouts) = parse(&cache.pages, LayoutConfig::default());
    for (pg, ls) in &labels.pages {
        let i: usize = pg.parse::<usize>().unwrap() - 1;
        let t = norm(&layouts[i].text);
        let r = norm(&raw_text(&cache.pages[i]));
        println!("page {pg}");
        for l in ls {
            println!(
                "  parser {:>6?}  pdfjs {:>6?}  {l}",
                t.find(&norm(l)),
                r.find(&norm(l))
            );
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("show") {
        show(&args[2], args[3].parse().unwrap());
        return;
    }
    if args.get(1).map(String::as_str) == Some("check") {
        check(&args[2]);
        return;
    }

    let manifest: Manifest =
        serde_json::from_str(&fs::read_to_string(root().join("manifest.json")).unwrap()).unwrap();
    let mut report = String::new();
    let mut rows = Vec::new();
    let (
        mut parser_ok,
        mut raw_ok,
        mut pairs_total,
        mut missing_total,
        mut labelled_pages,
        mut perfect_pages,
    ) = (0, 0, 0, 0, 0, 0);
    let (mut pages_total, mut secs_total) = (0usize, 0f64);
    let mut re_old = Reanchor::default();
    let mut re_cfg = Reanchor::default();
    let mut re_single = Reanchor::default();
    let mut kinds: BTreeMap<String, usize> = BTreeMap::new();

    for d in &manifest.documents {
        let path = root().join(".cache").join(format!("{}.json", d.id));
        let Ok(raw) = fs::read_to_string(&path) else {
            eprintln!("skip {} (not extracted)", d.id);
            continue;
        };
        let cache: Cache = serde_json::from_str(&raw).unwrap();
        // Speed: best of 3 runs.
        let mut best = f64::MAX;
        let mut parsed = None;
        for _ in 0..3 {
            let t = Instant::now();
            let out = parse(&cache.pages, LayoutConfig::default());
            best = best.min(t.elapsed().as_secs_f64());
            parsed = Some(out);
        }
        let (doc, layouts) = parsed.unwrap();
        pages_total += cache.pages.len();
        secs_total += best;
        for b in &doc.blocks {
            *kinds.entry(format!("{:?}", b.kind)).or_default() += 1;
        }

        // Accuracy on labelled pages.
        let labels: Labels =
            fs::read_to_string(root().join("labels").join(format!("{}.json", d.id)))
                .ok()
                .map(|s| serde_json::from_str(&s).expect("bad labels"))
                .unwrap_or_default();
        let mut acc = String::from("–");
        let mut base = String::from("–");
        if !labels.pages.is_empty() {
            let (mut ok, mut rok, mut n, mut miss) = (0, 0, 0, 0);
            for (pg, l) in &labels.pages {
                let i: usize = pg.parse::<usize>().unwrap() - 1;
                let (c, p, m) = pair_accuracy(&layouts[i].text, l);
                let (rc, _, _) = pair_accuracy(&raw_text(&cache.pages[i]), l);
                ok += c;
                rok += rc;
                n += p;
                miss += m;
                labelled_pages += 1;
                if c == p && m == 0 {
                    perfect_pages += 1;
                }
            }
            parser_ok += ok;
            raw_ok += rok;
            pairs_total += n;
            missing_total += miss;
            acc = format!("{:.1}%", 100.0 * ok as f64 / n.max(1) as f64);
            base = format!("{:.1}%", 100.0 * rok as f64 / n.max(1) as f64);
        }

        // Re-anchoring.
        let old_texts: Vec<Vec<u16>> = cache.pages.iter().map(|p| u16s(&raw_text(p))).collect();
        let new_texts: Vec<Vec<u16>> = layouts.iter().map(|l| u16s(&l.text)).collect();
        let seed = reader_core::layout::ids::fnv1a64(&d.id);
        let hs = make_highlights(&old_texts, None, seed, 30);
        let r1 = reanchor(&hs, &doc, &new_texts);
        let single: Vec<Highlight> = hs.into_iter().filter(|h| !h.quote.contains('\n')).collect();
        let r1_single = reanchor(&single, &doc, &new_texts);
        re_single.total += r1_single.total;
        re_single.by_offsets += r1_single.by_offsets;
        re_single.exact += r1_single.exact;
        re_single.fuzzy += r1_single.fuzzy;
        re_single.orphaned += r1_single.orphaned;
        let changed = LayoutConfig {
            line_gap: 1.3,
            column_gap: 1.0,
            column_min_share: 0.2,
            row_gap: 0.5,
            paragraph_gap: 0.6,
        };
        let (doc2, layouts2) = parse(&cache.pages, changed);
        let texts2: Vec<Vec<u16>> = layouts2.iter().map(|l| u16s(&l.text)).collect();
        let hs2 = make_highlights(&new_texts, Some((&layouts, &doc)), seed ^ 0x55, 30);
        let r2 = reanchor(&hs2, &doc2, &texts2);
        for (acc_r, r) in [(&mut re_old, r1), (&mut re_cfg, r2)] {
            acc_r.total += r.total;
            acc_r.by_block += r.by_block;
            acc_r.by_offsets += r.by_offsets;
            acc_r.exact += r.exact;
            acc_r.fuzzy += r.fuzzy;
            acc_r.orphaned += r.orphaned;
        }

        let pps = cache.pages.len() as f64 / best.max(1e-9);
        rows.push(format!(
            "| {} | {} | {} | {} | {} | {} | {:.0} | {}/{} | {}/{} |",
            d.id,
            d.category,
            cache.pages.len(),
            labels.pages.len(),
            acc,
            base,
            pps,
            r1.found(),
            r1.total,
            r2.found(),
            r2.total
        ));
    }

    let pct = |a: usize, b: usize| 100.0 * a as f64 / b.max(1) as f64;
    let total_pps = pages_total as f64 / secs_total.max(1e-9);
    report.push_str(&format!("# Parser benchmark\n\nParser version {PARSER_VERSION}. Generated by `cargo run -p reader-bench --release`.\n\n"));
    report.push_str("## Summary\n\n");
    report.push_str(&format!(
        "- **Reading order** on {labelled_pages} hand-labelled pages: **{:.1}%** of consecutive block pairs in the right order (PDF.js text order, the app before the parser: {:.1}%). Pages fully correct: {perfect_pages}/{labelled_pages}. Labels not found in the text: {missing_total}.\n",
        pct(parser_ok, pairs_total),
        pct(raw_ok, pairs_total)
    ));
    // WebAssembly and extraction timings come from extract.ts.
    let (mut wasm_pages, mut wasm_ms, mut extract_ms) = (0f64, 0f64, 0f64);
    if let Ok(sum) = fs::read_to_string(root().join(".cache").join("extract-summary.json")) {
        let rows: Vec<serde_json::Value> = serde_json::from_str(&sum).unwrap_or_default();
        for r in rows {
            wasm_pages += r["pages"].as_f64().unwrap_or(0.0);
            wasm_ms += r["wasmMs"].as_f64().unwrap_or(0.0);
            extract_ms += r["extractMs"].as_f64().unwrap_or(0.0);
        }
    }
    report.push_str(&format!(
        "- **Speed**: the parser as WebAssembly (what the browser runs, in Node on this machine): {:.0} pages/s; native Rust: {:.0} pages/s ({pages_total} pages in {:.0} ms, best of 3). Text extraction by PDF.js before parsing: {:.0} pages/s. Targets: 20 pages/s on a laptop, 5 on a phone.\n",
        wasm_pages / (wasm_ms / 1000.0).max(1e-9),
        total_pps,
        secs_total * 1000.0,
        wasm_pages / (extract_ms / 1000.0).max(1e-9)
    ));
    report.push_str(&format!(
        "- **Re-anchoring, old order -> parser** (highlights made before the parser existed): {}/{} re-found ({:.1}%): offsets {}, exact quote {}, fuzzy {}, orphaned {}.\n",
        re_old.found(),
        re_old.total,
        pct(re_old.found(), re_old.total),
        re_old.by_offsets,
        re_old.exact,
        re_old.fuzzy,
        re_old.orphaned
    ));
    report.push_str(&format!(
        "  - of which within a single line (the typical highlight): {}/{} ({:.1}%); the rest span several lines, often across a table, a formula or a figure's labels, whose pieces the parser now orders differently.\n",
        re_single.found(),
        re_single.total,
        pct(re_single.found(), re_single.total)
    ));
    report.push_str(&format!(
        "- **Re-anchoring, parser -> parser with changed thresholds**: {}/{} re-found ({:.1}%): block id {}, offsets {}, exact quote {}, fuzzy {}, orphaned {}.\n\n",
        re_cfg.found(),
        re_cfg.total,
        pct(re_cfg.found(), re_cfg.total),
        re_cfg.by_block,
        re_cfg.by_offsets,
        re_cfg.exact,
        re_cfg.fuzzy,
        re_cfg.orphaned
    ));
    report.push_str("Note: most labelled pages are ones where the PDF already stores its text in a sensible order (PDF.js order scores high too), so the labelled set does not yet separate good parsers from great ones. Harder pages (magazines, posters, irregular multi-column layouts) should be added.\n\n");
    report.push_str("Block kinds found: ");
    report.push_str(
        &kinds
            .iter()
            .map(|(k, v)| format!("{k} {v}"))
            .collect::<Vec<_>>()
            .join(", "),
    );
    report.push_str("\n\n## Per document\n\n| id | category | pages | labelled pages | reading order | PDF.js order | pages/s | re-anchor old→new | re-anchor changed parser |\n|---|---|---|---|---|---|---|---|---|\n");
    for r in rows {
        report.push_str(&r);
        report.push('\n');
    }
    fs::create_dir_all(root().join("results")).unwrap();
    fs::write(root().join("results").join("latest.md"), &report).unwrap();
    let history = root().join("results").join("history.csv");
    let mut csv = fs::read_to_string(&history).unwrap_or_else(|_| "parser_version,labelled_pages,reading_order_pct,pdfjs_order_pct,pages_per_s_native,reanchor_old_pct,reanchor_changed_pct,note\n".into());
    let note = std::env::var("BENCH_NOTE").unwrap_or_default();
    csv.push_str(&format!(
        "{PARSER_VERSION},{labelled_pages},{:.1},{:.1},{:.0},{:.1},{:.1},{}\n",
        pct(parser_ok, pairs_total),
        pct(raw_ok, pairs_total),
        total_pps,
        pct(re_old.found(), re_old.total),
        pct(re_cfg.found(), re_cfg.total),
        note.replace(',', ";")
    ));
    fs::write(history, csv).unwrap();
    print!("{report}");
}
