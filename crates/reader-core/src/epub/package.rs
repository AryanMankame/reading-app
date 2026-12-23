//! The package: which files make up the book, in what order, and its
//! title, authors, contents and cover.

use std::collections::{BTreeMap, HashMap};

use super::content::{self, RawBlock};
use super::css::Sheet;
use super::image;
use super::types::*;
use super::xml::{self, Element};
use super::zip::Zip;
use crate::PARSER_VERSION;
use crate::layout::classify::is_references_heading;
use crate::layout::ids::{block_id, normalise};
use crate::layout::types::BlockKind;

/// Encryption that only scrambles embedded fonts, which we do not use.
const FONT_SCRAMBLING: [&str; 2] = [
    "http://www.idpf.org/2008/embedding",
    "http://ns.adobe.com/pdf/enc#RC",
];

struct Item {
    path: String,
    media: String,
    properties: String,
}

/// An open book. Parse it once with `book`; read images with `resource`.
pub struct Epub {
    zip: Zip,
}

/// `../images/a%20b.png` seen from `text/ch1.xhtml` -> `images/a b.png`.
/// None for web addresses and anything that climbs out of the book.
fn resolve(base: &str, href: &str) -> Option<String> {
    let href = href.trim();
    let scheme = href.split(['/', '#', '?']).next()?.contains(':');
    if href.is_empty() || scheme || href.starts_with("//") {
        return None;
    }
    let (path, fragment) = match href.split_once('#') {
        Some((p, f)) => (p, Some(f)),
        None => (href, None),
    };
    let path = percent_decode(path.split('?').next()?);
    let full = if path.is_empty() {
        base.to_string()
    } else {
        let mut parts: Vec<&str> = if path.starts_with('/') {
            Vec::new()
        } else {
            base.split('/').collect()
        };
        parts.pop();
        for p in path.split('/') {
            match p {
                "" | "." => {}
                ".." => {
                    parts.pop()?;
                }
                p => parts.push(p),
            }
        }
        parts.join("/")
    };
    Some(match fragment {
        Some(f) if !f.is_empty() => format!("{full}#{}", percent_decode(f)),
        _ => full,
    })
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = |c: u8| (c as char).to_digit(16);
        match (
            b[i],
            b.get(i + 1).copied().and_then(hex),
            b.get(i + 2).copied().and_then(hex),
        ) {
            (b'%', Some(h), Some(l)) => {
                out.push((h * 16 + l) as u8);
                i += 3;
            }
            (c, ..) => {
                out.push(c);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

impl Epub {
    pub fn open(data: Vec<u8>) -> Result<Self, EpubError> {
        let zip = Zip::open(data)?;
        let epub = Self { zip };
        if epub.is_protected() {
            return Err(EpubError::Protected);
        }
        Ok(epub)
    }

    /// A file of the book, for example an image.
    pub fn resource(&self, path: &str) -> Option<Vec<u8>> {
        self.zip.read(path)
    }

    fn is_protected(&self) -> bool {
        if self.zip.has("META-INF/rights.xml") || self.zip.has("META-INF/license.lcpl") {
            return true;
        }
        self.document("META-INF/encryption.xml")
            .is_some_and(|(d, _)| {
                d.descendants()
                    .iter()
                    .filter(|e| e.name == "encrypteddata")
                    .any(|e| {
                        let method = e
                            .child("encryptionmethod")
                            .and_then(|m| m.attr("algorithm"));
                        !method.is_some_and(|m| FONT_SCRAMBLING.contains(&m))
                    })
            })
    }

    fn document(&self, path: &str) -> Option<(Element, bool)> {
        Some(xml::parse(&xml::decode(&self.zip.read(path)?)))
    }

    pub fn book(&self) -> Result<EpubBook, EpubError> {
        let missing = |what: &str| EpubError::Damaged(format!("{what} is missing"));
        let (container, _) = self
            .document("META-INF/container.xml")
            .ok_or_else(|| missing("its table of files"))?;
        let opf_path = container
            .find("rootfile")
            .and_then(|r| r.attr("full-path"))
            .ok_or_else(|| missing("its package"))?
            .to_string();
        let (opf, _) = self
            .document(&opf_path)
            .ok_or_else(|| missing("its package"))?;
        let package = opf.child("package").ok_or_else(|| missing("its package"))?;
        let mut warnings = Vec::new();

        let mut items: HashMap<&str, Item> = HashMap::new();
        for e in package
            .child("manifest")
            .into_iter()
            .flat_map(Element::elements)
        {
            let (Some(id), Some(href)) = (e.attr("id"), e.attr("href")) else {
                continue;
            };
            let Some(path) = resolve(&opf_path, href) else {
                continue;
            };
            let word = |a| e.attr(a).unwrap_or("").to_string();
            let (media, properties) = (word("media-type"), word("properties"));
            items.insert(
                id,
                Item {
                    path,
                    media,
                    properties,
                },
            );
        }

        let empty = Element::default();
        let meta = package.child("metadata").unwrap_or(&empty).descendants();
        let property = |name: &str| {
            meta.iter()
                .find(|e| e.name == "meta" && e.attr("property") == Some(name))
                .map(|e| e.text())
        };
        if property("rendition:layout").as_deref() == Some("pre-paginated") {
            return Err(EpubError::FixedLayout);
        }

        // Chapters, in the order of the spine.
        let spine = package
            .child("spine")
            .ok_or_else(|| missing("its reading order"))?;
        let nav = items
            .values()
            .find(|i| i.properties.split(' ').any(|p| p == "nav"));
        let mut chapters: Vec<(String, Vec<RawBlock>)> = Vec::new();
        let mut sheets: HashMap<String, Sheet> = HashMap::new();
        for r in spine.elements().filter(|e| e.name == "itemref") {
            let Some(item) = r.attr("idref").and_then(|id| items.get(id)) else {
                continue;
            };
            let aside = r.attr("linear") == Some("no");
            // The contents page is shown in the app's own panel.
            if aside && nav.is_some_and(|n| n.path == item.path) {
                continue;
            }
            if item.media.starts_with("image/") && item.media != "image/svg+xml" {
                chapters.push((item.path.clone(), vec![picture(&item.path)]));
                continue;
            }
            let Some((doc, broken)) = self.document(&item.path) else {
                warnings.push(format!("{} is missing", item.path));
                continue;
            };
            if broken {
                warnings.push(format!("{} is cut off by an error", item.path));
            }
            let sheet = self.styles(&doc, &item.path, &mut sheets);
            let body = doc.find("body").unwrap_or(&doc);
            let link = |href: &str| resolve(&item.path, href);
            chapters.push((item.path.clone(), content::blocks(body, &sheet, &link)));
        }

        let (mut blocks, anchors) = number_blocks(chapters);
        self.measure_images(&mut blocks);
        if blocks.is_empty() {
            return Err(EpubError::Damaged("it has no readable text".into()));
        }
        let ncx = spine.attr("toc").and_then(|id| items.get(id)).or_else(|| {
            items
                .values()
                .find(|i| i.media == "application/x-dtbncx+xml")
        });
        let mut toc = nav
            .map(|n| self.nav_toc(&n.path, &anchors))
            .unwrap_or_default();
        if toc.is_empty() {
            toc = ncx
                .map(|n| self.ncx_toc(&n.path, &anchors))
                .unwrap_or_default();
        }

        let cover = items
            .values()
            .find(|i| i.properties.split(' ').any(|p| p == "cover-image"))
            .or_else(|| {
                // EPUB 2: <meta name="cover" content="item id">
                let m = meta.iter().find(|e| e.attr("name") == Some("cover"))?;
                items.get(m.attr("content")?)
            })
            .filter(|i| i.media.starts_with("image/"))
            .map(|i| i.path.clone())
            // Else a picture the book opens with.
            .or_else(|| {
                let first = blocks.first()?;
                first.images.first().map(|i| i.href.clone())
            })
            .filter(|p| self.zip.find(p).is_some());

        let texts = |name: &str| -> Vec<String> {
            meta.iter()
                .filter(|e| e.name == name)
                .map(|e| e.text())
                .filter(|t| !t.is_empty())
                .collect()
        };
        let mut authors = texts("creator");
        authors.dedup();
        Ok(EpubBook {
            parser_version: PARSER_VERSION,
            title: texts("title").into_iter().next(),
            authors,
            language: texts("language").into_iter().next(),
            right_to_left: spine.attr("page-progression-direction") == Some("rtl"),
            cover,
            toc,
            blocks,
            anchors,
            warnings,
        })
    }

    /// Natural sizes, from the first part of each file: layout needs them
    /// before any picture is decoded.
    fn measure_images(&self, blocks: &mut [EpubBlock]) {
        let mut known: HashMap<String, (u32, u32)> = HashMap::new();
        for i in blocks.iter_mut().flat_map(|b| &mut b.images) {
            let size = known.entry(i.href.clone()).or_insert_with(|| {
                let head = self.zip.read_start(&i.href, 256 * 1024);
                head.and_then(|h| image::size(&h)).unwrap_or((0, 0))
            });
            (i.width, i.height) = *size;
        }
    }

    /// The chapter's stylesheets and <style> elements, as one sheet.
    fn styles(&self, doc: &Element, base: &str, cache: &mut HashMap<String, Sheet>) -> Sheet {
        let mut css = Vec::new();
        for e in doc.find("head").into_iter().flat_map(Element::descendants) {
            if e.name == "style" {
                css.push(e.text());
            } else if e.name == "link" && e.has_word("rel", "stylesheet") {
                let path = e.attr("href").and_then(|h| resolve(base, h));
                css.extend(path.map(|p| format!("@{p}")));
            }
        }
        // Chapters of a book nearly always share the same list.
        cache
            .entry(css.join("\n"))
            .or_insert_with(|| {
                let mut sheet = Sheet::default();
                for c in &css {
                    match c.strip_prefix('@').and_then(|p| self.zip.read(p)) {
                        Some(file) => sheet.add(&xml::decode(&file)),
                        None => sheet.add(c),
                    }
                }
                sheet
            })
            .clone()
    }

    fn nav_toc(&self, path: &str, anchors: &BTreeMap<String, String>) -> Vec<EpubTocItem> {
        fn list(ol: &Element, at: &dyn Fn(&str) -> Option<String>) -> Vec<EpubTocItem> {
            ol.elements()
                .filter(|e| e.name == "li")
                .map(|li| {
                    let label = li.elements().find(|e| e.name != "ol");
                    EpubTocItem {
                        title: label.map(Element::text).unwrap_or_default(),
                        block_id: label.and_then(|l| at(l.attr("href")?)),
                        children: li.child("ol").map(|o| list(o, at)).unwrap_or_default(),
                    }
                })
                .filter(|i| !i.title.is_empty() || !i.children.is_empty())
                .collect()
        }
        let Some((doc, _)) = self.document(path) else {
            return Vec::new();
        };
        let all = doc.descendants();
        let nav = all
            .iter()
            .find(|e| e.name == "nav" && e.has_word("epub:type", "toc"));
        let at = |href: &str| target(anchors, &resolve(path, href)?);
        nav.and_then(|n| n.find("ol"))
            .map(|ol| list(ol, &at))
            .unwrap_or_default()
    }

    fn ncx_toc(&self, path: &str, anchors: &BTreeMap<String, String>) -> Vec<EpubTocItem> {
        fn points(e: &Element, at: &dyn Fn(&str) -> Option<String>) -> Vec<EpubTocItem> {
            e.elements()
                .filter(|e| e.name == "navpoint")
                .map(|p| EpubTocItem {
                    title: p.child("navlabel").map(Element::text).unwrap_or_default(),
                    block_id: p.child("content").and_then(|c| at(c.attr("src")?)),
                    children: points(p, at),
                })
                .collect()
        }
        let Some((doc, _)) = self.document(path) else {
            return Vec::new();
        };
        let at = |href: &str| target(anchors, &resolve(path, href)?);
        doc.find("navmap")
            .map(|m| points(m, &at))
            .unwrap_or_default()
    }
}

/// The block a link points at; an unknown `#id` falls back to its chapter.
fn target(anchors: &BTreeMap<String, String>, href: &str) -> Option<String> {
    anchors
        .get(href)
        .or_else(|| anchors.get(href.split('#').next()?))
        .cloned()
}

fn picture(path: &str) -> RawBlock {
    RawBlock {
        kind: Some(BlockKind::Figure),
        text: content::OBJECT.into(),
        images: vec![EpubImage {
            at: 0,
            href: path.into(),
            alt: String::new(),
            width: 0,
            height: 0,
        }],
        ..RawBlock::default()
    }
}

/// Give blocks their ids, parents and place, and collect the link targets.
fn number_blocks(
    chapters: Vec<(String, Vec<RawBlock>)>,
) -> (Vec<EpubBlock>, BTreeMap<String, String>) {
    let mut out: Vec<EpubBlock> = Vec::new();
    let mut anchors = BTreeMap::new();
    let mut headings: Vec<(u8, String)> = Vec::new();
    // Chapters with no text (a title image that is missing) still get links.
    let mut waiting: Vec<String> = Vec::new();
    let mut references: Option<u8> = None;
    for (chapter, (path, raw)) in chapters.into_iter().enumerate() {
        waiting.push(path.clone());
        let mut seen: HashMap<String, u32> = HashMap::new();
        for b in raw {
            let mut kind = b.kind.unwrap_or(BlockKind::Paragraph);
            let words = normalise(&b.text);
            let key = match b.images.first() {
                Some(i) if words.is_empty() => format!("image@{}", i.href),
                _ if words.is_empty() => b.text.clone(),
                _ => words,
            };
            let n = seen.entry(key.clone()).or_default();
            let id = block_id(chapter as u32, &key, *n);
            *n += 1;

            for a in waiting.drain(..) {
                anchors.insert(a, id.clone());
            }
            for a in b.anchors {
                anchors
                    .entry(format!("{path}#{a}"))
                    .or_insert_with(|| id.clone());
            }
            if kind == BlockKind::Heading {
                headings.retain(|(l, _)| *l < b.level);
                if is_references_heading(&b.text) {
                    references = Some(b.level);
                } else if references.is_some_and(|l| b.level <= l) {
                    references = None;
                }
            } else if references.is_some()
                && matches!(kind, BlockKind::Paragraph | BlockKind::ListItem)
            {
                kind = BlockKind::Reference;
            }
            let parent_id = headings.last().map(|(_, id)| id.clone());
            if kind == BlockKind::Heading {
                headings.push((b.level, id.clone()));
            }
            out.push(EpubBlock {
                id,
                chapter: chapter as u32,
                order: out.len() as u32,
                kind,
                level: b.level,
                text: b.text,
                marks: b.marks,
                images: b.images,
                cells: b.cells,
                indent: b.indent,
                quote: b.quote,
                centered: b.centered,
                marker: b.marker,
                parent_id,
            });
        }
    }
    if let Some(last) = out.last() {
        for a in waiting {
            anchors.insert(a, last.id.clone());
        }
    }
    (out, anchors)
}

#[cfg(test)]
mod path_tests {
    use super::resolve;

    #[test]
    fn references_stay_inside_the_book() {
        let r = |h| resolve("OPS/text/ch1.xhtml", h);
        assert_eq!(r("../img/a%20b.png").as_deref(), Some("OPS/img/a b.png"));
        assert_eq!(r("ch2.xhtml#s1").as_deref(), Some("OPS/text/ch2.xhtml#s1"));
        assert_eq!(r("#here").as_deref(), Some("OPS/text/ch1.xhtml#here"));
        assert_eq!(r("/cover.png").as_deref(), Some("cover.png"));
        for outside in [
            "https://x.org/a.png",
            "//x.org/a",
            "data:image/png;base64,",
            "../../../../etc/passwd",
        ] {
            assert_eq!(r(outside), None, "{outside}");
        }
    }
}
