//! Whole-book tests on EPUBs built in memory.

use super::*;
use crate::layout::types::BlockKind;

/// A zip with the given files; every other one is compressed.
fn zip(files: &[(&str, &str)]) -> Vec<u8> {
    let (mut out, mut dir) = (Vec::new(), Vec::new());
    for (i, (name, text)) in files.iter().enumerate() {
        let (method, body) = if i % 2 == 1 {
            (
                8u16,
                miniz_oxide::deflate::compress_to_vec(text.as_bytes(), 6),
            )
        } else {
            (0u16, text.as_bytes().to_vec())
        };
        let offset = out.len() as u32;
        let mut common = vec![20, 0, 0, 0];
        common.extend(method.to_le_bytes());
        common.extend([0; 8]); // time, date, checksum
        common.extend((body.len() as u32).to_le_bytes());
        common.extend((text.len() as u32).to_le_bytes());
        common.extend((name.len() as u16).to_le_bytes());
        common.extend([0; 2]);
        out.extend(b"PK\x03\x04");
        out.extend(&common);
        out.extend(name.as_bytes());
        out.extend(&body);
        dir.extend(b"PK\x01\x02\x14\x00");
        dir.extend(&common);
        dir.extend([0; 10]);
        dir.extend(offset.to_le_bytes());
        dir.extend(name.as_bytes());
    }
    let at = out.len() as u32;
    out.extend(&dir);
    out.extend(b"PK\x05\x06\0\0\0\0");
    out.extend((files.len() as u16).to_le_bytes());
    out.extend((files.len() as u16).to_le_bytes());
    out.extend((dir.len() as u32).to_le_bytes());
    out.extend(at.to_le_bytes());
    out.extend([0; 2]);
    out
}

const CONTAINER: &str =
    r#"<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>"#;
const OPF: &str = r#"<?xml version="1.0"?><package xmlns:dc="dc"><metadata>
  <dc:title>Graphs &amp; Trees</dc:title><dc:creator>A. Writer</dc:creator><dc:language>en</dc:language></metadata>
  <manifest><item id="nav" href="nav.xhtml" properties="nav"/><item id="css" href="s.css" media-type="text/css"/>
  <item id="c1" href="ch%201.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
  <item id="pic" href="img/cover.png" media-type="image/png" properties="cover-image"/></manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>"#;
const NAV: &str = r##"<html><body><nav epub:type="toc"><ol>
  <li><a href="ch%201.xhtml">One</a><ol><li><a href="ch%201.xhtml#deep">Deep</a></li></ol></li>
  <li><a href="ch2.xhtml#gone">Two</a></li></ol></nav></body></html>"##;

fn files<'a>(one: &'a str, two: &'a str) -> Vec<(&'a str, &'a str)> {
    vec![
        ("mimetype", "application/epub+zip"),
        ("META-INF/container.xml", CONTAINER),
        ("OPS/book.opf", OPF),
        ("OPS/nav.xhtml", NAV),
        (
            "OPS/s.css",
            "/* x */ @media print { .i { font-style: normal } } .i, span.it { font-style: italic } .gone{display:none} .c {text-align:center}",
        ),
        ("OPS/ch 1.xhtml", one),
        ("OPS/ch2.xhtml", two),
        ("OPS/img/cover.png", "png"),
    ]
}

fn page(body: &str) -> String {
    format!(
        r#"<html><head><link rel="stylesheet" href="s.css"/><title>no</title></head><body>{body}</body></html>"#
    )
}

fn parse(one: &str) -> EpubBook {
    let one = page(one);
    Epub::open(zip(&files(&one, &page("<p>End.</p>"))))
        .unwrap()
        .book()
        .unwrap()
}

fn kinds(b: &EpubBook) -> Vec<(BlockKind, &str)> {
    b.blocks.iter().map(|b| (b.kind, b.text.as_str())).collect()
}

#[test]
fn reads_metadata_contents_and_chapters_in_order() {
    let b = parse(r#"<h1>One</h1><p>First&nbsp;words.</p><h2 id="deep">Deep</h2><p>More.</p>"#);
    assert_eq!(b.title.as_deref(), Some("Graphs & Trees"));
    assert_eq!(b.authors, ["A. Writer"]);
    assert_eq!(b.cover.as_deref(), Some("OPS/img/cover.png"));
    assert_eq!(
        kinds(&b),
        [
            (BlockKind::Heading, "One"),
            (BlockKind::Paragraph, "First\u{a0}words."),
            (BlockKind::Heading, "Deep"),
            (BlockKind::Paragraph, "More."),
            (BlockKind::Paragraph, "End."),
        ]
    );
    assert_eq!(b.blocks[2].parent_id.as_ref(), Some(&b.blocks[0].id));
    assert_eq!(b.blocks[3].parent_id.as_ref(), Some(&b.blocks[2].id));
    assert_eq!(b.toc[0].block_id.as_ref(), Some(&b.blocks[0].id));
    assert_eq!(
        b.toc[0].children[0].block_id.as_ref(),
        Some(&b.blocks[2].id)
    );
    // A missing #id still opens the right chapter.
    assert_eq!(b.toc[1].block_id.as_ref(), Some(&b.blocks[4].id));
}

#[test]
fn inline_styles_come_from_tags_and_simple_css() {
    let b = parse(
        r#"<p>A <b>bold</b>, <span class="i">slanted</span> x<sup>2</sup> <a href="ch2.xhtml#a">link</a><span class="gone">no</span>.</p>"#,
    );
    let p = &b.blocks[0];
    assert_eq!(p.text, "A bold, slanted x2 link.");
    let of = |m: &TextMark| p.text[m.start as usize..m.end as usize].to_string();
    let found: Vec<_> = p.marks.iter().map(of).collect();
    assert_eq!(found, ["bold", "slanted", "2", "link"]);
    assert!(p.marks[0].bold && p.marks[1].italic && p.marks[2].sup);
    assert_eq!(p.marks[3].link.as_deref(), Some("OPS/ch2.xhtml#a"));
}

#[test]
fn white_space_collapses_except_in_code() {
    let b = parse("<p>\n  one\n  <i> two</i>  three </p><pre>\nif x:\n    y()\n</pre>");
    assert_eq!(b.blocks[0].text, "one two three");
    assert_eq!(
        (b.blocks[1].kind, b.blocks[1].text.as_str()),
        (BlockKind::Code, "if x:\n    y()")
    );
}

#[test]
fn lists_quotes_figures_and_notes() {
    let b = parse(
        r#"<ol start="3"><li>c<ul><li><p>in</p><p>side</p></li></ul></li><li>d</li></ol>
        <blockquote><p>q</p></blockquote>
        <figure><img src="img/cover.png" alt="A tree"/><figcaption>Fig. 1</figcaption></figure>
        <p>Eq <img src="img/e.png" alt="x"/> here</p><aside epub:type="footnote"><p>n</p></aside>"#,
    );
    let list: Vec<_> = b.blocks[..4]
        .iter()
        .map(|b| (b.marker.as_deref(), b.indent))
        .collect();
    assert_eq!(
        list,
        [(Some("3."), 1), (Some("•"), 2), (None, 2), (Some("4."), 1)]
    );
    assert!(b.blocks[4].quote);
    assert_eq!(b.blocks[5].kind, BlockKind::Figure);
    assert_eq!(b.blocks[5].images[0].href, "OPS/img/cover.png");
    assert_eq!(b.blocks[6].kind, BlockKind::Caption);
    assert_eq!(b.blocks[7].text, "Eq \u{fffc} here");
    assert_eq!(b.blocks[7].images[0].at, 3);
    assert_eq!(b.blocks[8].kind, BlockKind::Footnote);
}

#[test]
fn tables_keep_their_cells() {
    let b = parse(
        r#"<table><tr><th rowspan="2">k</th><th>a</th></tr><tr><td><p>1</p><p>2</p></td></tr></table>
        <table><tr><td><p>only layout</p></td></tr></table>"#,
    );
    let t = &b.blocks[0];
    assert_eq!((t.kind, t.text.as_str()), (BlockKind::Table, "k\ta\n1\n2"));
    let at: Vec<_> = t
        .cells
        .iter()
        .map(|c| (c.row, c.col, &t.text[c.start as usize..c.end as usize]))
        .collect();
    assert_eq!(at, [(0, 0, "k"), (0, 1, "a"), (1, 1, "1\n2")]);
    assert_eq!(
        (b.blocks[1].kind, b.blocks[1].text.as_str()),
        (BlockKind::Paragraph, "only layout")
    );
}

#[test]
fn formulas_on_their_own_line_are_equations() {
    let b = parse(
        "<p>If <math alttext='Alternative text not available'><mi>x</mi><mo>=</mo><mn>12</mn></math> then</p><p><math><mi>y</mi><mo>=</mo><mn>12</mn></math>.</p>",
    );
    assert_eq!(
        kinds(&b)[..2],
        [
            (BlockKind::Paragraph, "If x=12 then"),
            (BlockKind::Equation, "y=12.")
        ]
    );
}

#[test]
fn offsets_are_utf16() {
    let b = parse("<p>𝛼 <b>é</b></p>");
    assert_eq!(
        (b.blocks[0].marks[0].start, b.blocks[0].marks[0].end),
        (3, 4)
    );
}

#[test]
fn ids_survive_changes_elsewhere_and_are_unique() {
    let a = parse("<p>same</p><p>same</p><p>tail</p>");
    let b = parse("<p>new</p><p>same</p><p>same</p><p>tail</p>");
    assert_eq!(a.blocks[2].id, b.blocks[3].id);
    assert_ne!(a.blocks[0].id, a.blocks[1].id);
}

#[test]
fn nothing_active_or_remote_gets_through() {
    let b = parse(
        r#"<script>alert(1)</script><p onclick="x()">safe</p><iframe src="https://x.org"/><img src="https://x.org/t.gif"/><a href="javascript:x()">j</a>"#,
    );
    let json = serde_json::to_string(&b).unwrap();
    for bad in ["alert", "x.org", "javascript", "onclick"] {
        assert!(!json.contains(bad), "{bad}");
    }
}

#[test]
fn untidy_markup_still_reads() {
    let b = parse("<p>a & b<br>c &bogus; <i>d</p><p>next</b></p>");
    assert_eq!(b.blocks[0].text, "a & b\nc &bogus; d");
    assert_eq!(b.blocks[1].text, "next");
    assert!(b.blocks[1].marks.is_empty());
}

#[test]
fn protected_fixed_and_broken_books_say_so() {
    let one = page("<p>x</p>");
    let mut f = files(&one, &one);
    f.push(("META-INF/encryption.xml", r#"<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/></EncryptedData></encryption>"#));
    assert!(Epub::open(zip(&f)).is_ok(), "scrambled fonts are fine");
    f.last_mut().unwrap().1 = r#"<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes256-cbc"/></EncryptedData></encryption>"#;
    assert_eq!(Epub::open(zip(&f)).err(), Some(EpubError::Protected));

    let opf = OPF.replace(
        "</metadata>",
        r#"<meta property="rendition:layout">pre-paginated</meta></metadata>"#,
    );
    let mut f = files(&one, &one);
    f[2].1 = &opf;
    assert_eq!(
        Epub::open(zip(&f)).unwrap().book().err(),
        Some(EpubError::FixedLayout)
    );

    assert!(matches!(
        Epub::open(b"%PDF-1.7 not a zip at all....".to_vec()),
        Err(EpubError::Damaged(_))
    ));
}

/// Damaged files must give an error or a partial book, never a panic.
#[test]
fn damaged_files_never_panic() {
    let one = page(
        r#"<h1>T</h1><table><tr><td>a</td><td colspan="3">b</td></tr></table><p>é𝛼 <b>x</b></p>"#,
    );
    let good = zip(&files(&one, &one));
    let mut seed = 7u64;
    let mut next = || {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 33) as usize
    };
    for round in 0..3000 {
        let mut d = good.clone();
        for _ in 0..1 + next() % 6 {
            let i = next() % d.len();
            d[i] = next() as u8;
        }
        if round % 5 == 0 {
            d.truncate(next() % d.len());
        }
        if let Ok(e) = Epub::open(d) {
            let _ = e.book();
        }
    }
}
