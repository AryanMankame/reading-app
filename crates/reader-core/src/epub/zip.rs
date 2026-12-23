//! Just enough of the zip format to read an EPUB.
//!
//! Entries are inflated on demand. Sizes in the file are not trusted: output
//! is capped, so a small malicious file cannot fill the memory.

use std::collections::HashMap;

use miniz_oxide::inflate::decompress_to_vec_with_limit;

use super::types::EpubError;

/// Largest single file we unpack.
const MAX_ENTRY: usize = 128 * 1024 * 1024;

struct Entry {
    method: u16,
    encrypted: bool,
    offset: usize,
    packed: usize,
    size: usize,
}

pub struct Zip {
    data: Vec<u8>,
    entries: HashMap<String, Entry>,
}

fn bad(why: &str) -> EpubError {
    EpubError::Damaged(why.into())
}

fn u16_at(d: &[u8], at: usize) -> Option<usize> {
    Some(u16::from_le_bytes(d.get(at..at + 2)?.try_into().ok()?) as usize)
}
fn u32_at(d: &[u8], at: usize) -> Option<usize> {
    Some(u32::from_le_bytes(d.get(at..at + 4)?.try_into().ok()?) as usize)
}

impl Zip {
    pub fn open(data: Vec<u8>) -> Result<Self, EpubError> {
        // The end record sits in the last 22 bytes plus a comment of up to 64 KB.
        let last = data
            .len()
            .checked_sub(22)
            .ok_or(bad("the file is too short"))?;
        let end = (last.saturating_sub(65_535)..=last)
            .rev()
            .find(|&i| data[i..].starts_with(b"PK\x05\x06"))
            .ok_or(bad("it is not a zip file"))?;
        let truncated = || bad("the list of files is cut off");
        let count = u16_at(&data, end + 10).ok_or_else(truncated)?;
        let dir_size = u32_at(&data, end + 12).ok_or_else(truncated)?;
        let dir_at = u32_at(&data, end + 16).ok_or_else(truncated)?;
        // Bytes put in front of the zip shift every offset by the same amount.
        let start = end.checked_sub(dir_size).ok_or_else(truncated)?;
        let shift = start.checked_sub(dir_at).ok_or_else(truncated)?;

        let mut entries = HashMap::new();
        let mut at = start;
        for _ in 0..count {
            if !data.get(at..).is_some_and(|d| d.starts_with(b"PK\x01\x02")) {
                break;
            }
            let field = |o| u16_at(&data, at + o).ok_or_else(truncated);
            let long = |o| u32_at(&data, at + o).ok_or_else(truncated);
            let (name_len, extra, comment) = (field(28)?, field(30)?, field(32)?);
            let name = data
                .get(at + 46..at + 46 + name_len)
                .ok_or_else(truncated)?;
            let entry = Entry {
                method: field(10)? as u16,
                encrypted: field(8)? & 1 == 1,
                offset: long(42)? + shift,
                packed: long(20)?,
                size: long(24)?,
            };
            entries.insert(String::from_utf8_lossy(name).replace('\\', "/"), entry);
            at += 46 + name_len + extra + comment;
        }
        Ok(Self { data, entries })
    }

    pub fn has(&self, path: &str) -> bool {
        self.entries.contains_key(path)
    }

    /// The name as stored, tolerating a difference in upper/lower case.
    pub fn find(&self, path: &str) -> Option<&str> {
        if let Some((k, _)) = self.entries.get_key_value(path) {
            return Some(k);
        }
        self.entries
            .keys()
            .find(|k| k.eq_ignore_ascii_case(path))
            .map(String::as_str)
    }

    fn packed(&self, path: &str) -> Option<(&Entry, &[u8])> {
        let e = &self.entries[self.find(path)?];
        // Name and extra field lengths can differ from the directory's.
        let head = self.data.get(e.offset..)?;
        if e.encrypted || !head.starts_with(b"PK\x03\x04") {
            return None;
        }
        let body = 30 + u16_at(head, 26)? + u16_at(head, 28)?;
        Some((e, head.get(body..body.checked_add(e.packed)?)?))
    }

    pub fn read(&self, path: &str) -> Option<Vec<u8>> {
        let (e, packed) = self.packed(path)?;
        match e.method {
            0 => Some(packed.to_vec()),
            8 if e.size <= MAX_ENTRY => decompress_to_vec_with_limit(packed, MAX_ENTRY).ok(),
            _ => None,
        }
    }

    /// About the first `limit` bytes of a file.
    pub fn read_start(&self, path: &str, limit: usize) -> Option<Vec<u8>> {
        let (e, packed) = self.packed(path)?;
        match e.method {
            0 => Some(packed[..packed.len().min(limit)].to_vec()),
            // Stopping at the limit is reported as an error that holds the start.
            8 => Some(decompress_to_vec_with_limit(packed, limit).unwrap_or_else(|e| e.output)),
            _ => None,
        }
    }
}
