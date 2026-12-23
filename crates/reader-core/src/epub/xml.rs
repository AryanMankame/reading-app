//! A small element tree for XHTML, forgiving about what real books contain:
//! named HTML entities, unclosed `<br>`, stray `&`, odd encodings.

use quick_xml::Reader;
use quick_xml::escape::resolve_html5_entity;
use quick_xml::events::{BytesStart, Event};

/// Deeper nesting than any real page; protects the recursive walk.
const MAX_DEPTH: usize = 200;

/// Never have content, even when the book forgets to close them. (`meta` is
/// not here: in a package file it holds text.)
const VOID: [&str; 9] = [
    "area", "br", "col", "hr", "img", "input", "link", "source", "wbr",
];

#[derive(Debug, Default)]
pub struct Element {
    /// Local name in lower case.
    pub name: String,
    attrs: Vec<(String, String)>,
    pub children: Vec<Node>,
}

#[derive(Debug)]
pub enum Node {
    Element(Element),
    Text(String),
}

impl Element {
    /// An attribute by local name (`href` also finds `xlink:href`).
    pub fn attr(&self, name: &str) -> Option<&str> {
        self.attrs
            .iter()
            .find(|(k, _)| k == name)
            .or_else(|| {
                self.attrs
                    .iter()
                    .find(|(k, _)| k.rsplit(':').next() == Some(name))
            })
            .map(|(_, v)| v.as_str())
    }

    /// Does the space-separated list in `attr` contain `word`?
    pub fn has_word(&self, attr: &str, word: &str) -> bool {
        self.attr(attr)
            .is_some_and(|v| v.split_whitespace().any(|w| w == word))
    }

    pub fn elements(&self) -> impl Iterator<Item = &Element> {
        self.children.iter().filter_map(|n| match n {
            Node::Element(e) => Some(e),
            Node::Text(_) => None,
        })
    }

    pub fn child(&self, name: &str) -> Option<&Element> {
        self.elements().find(|e| e.name == name)
    }

    /// Every descendant, in document order.
    pub fn descendants(&self) -> Vec<&Element> {
        let mut out = Vec::new();
        let mut todo: Vec<&Element> = self.elements().collect();
        todo.reverse();
        while let Some(e) = todo.pop() {
            out.push(e);
            let from = todo.len();
            todo.extend(e.elements());
            todo[from..].reverse();
        }
        out
    }

    pub fn find(&self, name: &str) -> Option<&Element> {
        self.descendants().into_iter().find(|e| e.name == name)
    }

    /// All text inside, with runs of white space made one space.
    pub fn text(&self) -> String {
        fn collect(e: &Element, out: &mut String) {
            for n in &e.children {
                match n {
                    Node::Text(t) => out.push_str(t),
                    Node::Element(c) => collect(c, out),
                }
            }
        }
        let mut s = String::new();
        collect(self, &mut s);
        s.split_whitespace().collect::<Vec<_>>().join(" ")
    }
}

/// Bytes to text: UTF-8, UTF-16 with a byte-order mark, or Latin-1 when declared.
pub fn decode(bytes: &[u8]) -> String {
    let wide = |f: fn([u8; 2]) -> u16| {
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| f([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&units)
    };
    if bytes.starts_with(&[0xff, 0xfe]) {
        return wide(u16::from_le_bytes);
    }
    if bytes.starts_with(&[0xfe, 0xff]) {
        return wide(u16::from_be_bytes);
    }
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(120)]).to_lowercase();
    if std::str::from_utf8(bytes).is_err()
        && (head.contains("iso-8859-1") || head.contains("windows-1252"))
    {
        return bytes.iter().map(|&b| b as char).collect();
    }
    String::from_utf8_lossy(bytes).into_owned()
}

fn entity(name: &str) -> Option<String> {
    if let Some(num) = name.strip_prefix('#') {
        let code = match num.strip_prefix(['x', 'X']) {
            Some(hex) => u32::from_str_radix(hex, 16).ok()?,
            None => num.parse().ok()?,
        };
        return char::from_u32(code)
            .filter(|c| *c != '\0')
            .map(String::from);
    }
    resolve_html5_entity(name).map(String::from)
}

/// Replace `&name;` references; anything unknown stays as written.
fn unescape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let found = rest[1..]
            .find(';')
            .filter(|&n| n <= 32)
            .and_then(|n| Some((entity(&rest[1..1 + n])?, n + 2)));
        match found {
            Some((text, len)) => {
                out.push_str(&text);
                rest = &rest[len..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

fn element(start: &BytesStart) -> Element {
    let text = |b: &[u8]| String::from_utf8_lossy(b).into_owned();
    Element {
        name: text(start.local_name().as_ref()).to_lowercase(),
        attrs: start
            .attributes()
            .with_checks(false)
            .flatten()
            .map(|a| {
                (
                    text(a.key.as_ref()).to_lowercase(),
                    unescape(&text(&a.value)),
                )
            })
            .collect(),
        children: Vec::new(),
    }
}

/// Parse a document. The flag is true when it broke off early.
pub fn parse(source: &str) -> (Element, bool) {
    let mut reader = Reader::from_str(source);
    let config = reader.config_mut();
    config.check_end_names = false;
    config.allow_unmatched_ends = true;
    config.allow_dangling_amp = true;

    fn close(stack: &mut Vec<Element>) {
        if stack.len() > 1 {
            let done = stack.pop().unwrap();
            stack.last_mut().unwrap().children.push(Node::Element(done));
        }
    }
    fn add_text(stack: &mut [Element], t: String) {
        let kids = &mut stack.last_mut().unwrap().children;
        match kids.last_mut() {
            Some(Node::Text(last)) => last.push_str(&t),
            _ => kids.push(Node::Text(t)),
        }
    }

    let mut stack = vec![Element::default()];
    let mut broken = false;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                stack.push(element(&e));
                let name = &stack.last().unwrap().name;
                if VOID.contains(&name.as_str()) {
                    close(&mut stack);
                } else if stack.len() > MAX_DEPTH {
                    broken = true;
                    break;
                }
            }
            Ok(Event::Empty(e)) => {
                stack.push(element(&e));
                close(&mut stack);
            }
            Ok(Event::End(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_lowercase();
                // Close up to the matching element; ignore an end tag with no start.
                if let Some(i) = stack
                    .iter()
                    .rposition(|x| x.name == name)
                    .filter(|&i| i > 0)
                {
                    while stack.len() > i {
                        close(&mut stack);
                    }
                }
            }
            Ok(Event::Text(t)) => add_text(&mut stack, String::from_utf8_lossy(&t).into_owned()),
            Ok(Event::CData(t)) => add_text(&mut stack, String::from_utf8_lossy(&t).into_owned()),
            Ok(Event::GeneralRef(r)) => {
                let name = String::from_utf8_lossy(&r).into_owned();
                let t = entity(&name).unwrap_or_else(|| format!("&{name};"));
                add_text(&mut stack, t);
            }
            Ok(Event::Eof) => break,
            Ok(_) => {}
            Err(_) => {
                broken = true;
                break;
            }
        }
    }
    while stack.len() > 1 {
        close(&mut stack);
    }
    (stack.pop().unwrap(), broken)
}
