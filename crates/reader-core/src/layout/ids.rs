//! Stable block ids.
//!
//! An id must come out the same when the same file is parsed again, so that
//! highlights, bookmarks and the reading position (which store block ids)
//! still point at the right block. It is built from:
//!
//! * the block's **normalised text** (lowercase, letters and digits only,
//!   so changes in spacing, hyphenation or line breaks do not matter),
//! * its **page**,
//! * and, only when the same text occurs more than once on that page, its
//!   **occurrence number** among those repeats.
//!
//! We deliberately do not use the block's position in the page's block list:
//! then a parser change that splits or merges one paragraph would renumber
//! every block after it. With text + page, every other block keeps its id.
//! Figures, which have no text, use their rounded position instead.
//!
//! The hash is 64-bit FNV-1a: tiny, fast, and identical on every platform.

pub fn normalise(text: &str) -> String {
    text.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

pub fn fnv1a64(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

/// Id from a page, a content key (normalised text, or a figure's position)
/// and how many identical keys came before on the same page.
pub fn block_id(page: u32, key: &str, occurrence: u32) -> String {
    let h = fnv1a64(key);
    if occurrence == 0 {
        format!("p{page}-{h:016x}")
    } else {
        format!("p{page}-{h:016x}-{occurrence}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignores_spacing_and_hyphenation_but_not_words() {
        assert_eq!(normalise("Hello,  wor-\nld!"), normalise("hello world"));
        assert_ne!(normalise("hello world"), normalise("hello word"));
    }

    #[test]
    fn known_fnv_vectors() {
        assert_eq!(fnv1a64(""), 0xcbf29ce484222325);
        assert_eq!(fnv1a64("a"), 0xaf63dc4c8601ec8c);
    }
}
