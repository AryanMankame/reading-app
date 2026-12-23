//! `cargo run --release -p reader-core --example epub -- file.epub [--text] [--json]`

use reader_core::epub::Epub;
use std::collections::BTreeMap;
use std::time::Instant;

fn main() {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let text = args.iter().any(|a| a == "--text");
    let json = args.iter().any(|a| a == "--json");
    args.retain(|a| !a.starts_with("--"));
    for path in args {
        let data = std::fs::read(&path).expect("readable file");
        let t = Instant::now();
        let book = match Epub::open(data).and_then(|e| e.book()) {
            Ok(b) => b,
            Err(e) => {
                eprintln!("{path}: {e}");
                continue;
            }
        };
        let ms = t.elapsed().as_secs_f64() * 1000.0;
        let chars: usize = book.blocks.iter().map(|b| b.text.len()).sum();
        let mut kinds: BTreeMap<String, usize> = BTreeMap::new();
        for b in &book.blocks {
            *kinds.entry(format!("{:?}", b.kind)).or_default() += 1;
        }
        eprintln!(
            "{path}: {:?} by {:?}, cover {:?}",
            book.title, book.authors, book.cover
        );
        eprintln!(
            "  {ms:.1} ms, {chars} chars, toc {}, rtl {}, {kinds:?}",
            book.toc.len(),
            book.right_to_left
        );
        for w in &book.warnings {
            eprintln!("  warning: {w}");
        }
        if json {
            println!("{}", serde_json::to_string(&book).unwrap());
        }
        if text {
            for b in &book.blocks {
                let m = b.marker.as_deref().unwrap_or("");
                println!("[{:?} {} {}] {m} {}", b.kind, b.level, b.indent, b.text);
            }
        }
    }
}
