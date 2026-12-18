//! UUID v7 ids.
//!
//! Every row in the database gets a random UUID v7 id. Two properties matter:
//!
//! * **Random enough to merge.** Phase 3 adds sync between devices. If two
//!   devices create rows offline, their ids must never collide, so ids cannot
//!   be a simple counter.
//! * **Sortable by time.** A v7 id starts with the creation time in
//!   milliseconds, so ids created later sort later. SQLite's B-tree indexes
//!   stay compact because new rows are appended near the end instead of
//!   being scattered randomly (which is what fully random v4 ids do).
//!
//! Layout (RFC 9562, 128 bits):
//!
//! ```text
//!  0                   1                   2                   3
//!  0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
//! |                    unix_ts_ms (48 bits)                       |
//! |   unix_ts_ms (cont.)          | ver=7 |   rand_a (12 bits)    |
//! |var=10|                rand_b (62 bits)                        |
//! |                        rand_b (cont.)                         |
//! ```
//!
//! The core is pure: it does not read the clock or a random source itself,
//! because those are platform services (and `SystemTime::now()` panics on
//! `wasm32-unknown-unknown`). The caller passes in the time and 10 random
//! bytes; the web worker uses `Date.now()` and `crypto.getRandomValues`.
//! This also makes the function fully deterministic in tests.

use std::fmt;

/// Number of random bytes `uuid_v7` needs (74 random bits, rounded up).
pub const RANDOM_BYTES: usize = 10;

/// Largest timestamp that fits in 48 bits (year 10889).
const MAX_UNIX_MS: u64 = (1 << 48) - 1;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum IdError {
    /// The timestamp does not fit in 48 bits.
    TimestampOutOfRange(u64),
    /// The caller did not pass exactly `RANDOM_BYTES` bytes.
    WrongRandomLength(usize),
}

impl fmt::Display for IdError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            IdError::TimestampOutOfRange(ms) => {
                write!(f, "timestamp {ms} ms does not fit in 48 bits")
            }
            IdError::WrongRandomLength(n) => {
                write!(f, "expected {RANDOM_BYTES} random bytes, got {n}")
            }
        }
    }
}

impl std::error::Error for IdError {}

/// Build a UUID v7 string (lowercase, hyphenated) from a Unix time in
/// milliseconds and `RANDOM_BYTES` random bytes.
pub fn uuid_v7(unix_ms: u64, random: &[u8]) -> Result<String, IdError> {
    if unix_ms > MAX_UNIX_MS {
        return Err(IdError::TimestampOutOfRange(unix_ms));
    }
    if random.len() != RANDOM_BYTES {
        return Err(IdError::WrongRandomLength(random.len()));
    }

    let mut b = [0u8; 16];
    // Bytes 0..6: the 48-bit big-endian timestamp.
    b[..6].copy_from_slice(&unix_ms.to_be_bytes()[2..]);
    // Bytes 6..16: random, then overwrite the version and variant bits.
    b[6..].copy_from_slice(random);
    b[6] = (b[6] & 0x0f) | 0x70; // version 7 in the high nibble
    b[8] = (b[8] & 0x3f) | 0x80; // variant 0b10 in the top two bits

    Ok(format_uuid(&b))
}

fn format_uuid(b: &[u8; 16]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(36);
    for (i, byte) in b.iter().enumerate() {
        if matches!(i, 4 | 6 | 8 | 10) {
            s.push('-');
        }
        s.push(HEX[(byte >> 4) as usize] as char);
        s.push(HEX[(byte & 0x0f) as usize] as char);
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    const ZERO: [u8; RANDOM_BYTES] = [0; RANDOM_BYTES];
    const ONES: [u8; RANDOM_BYTES] = [0xff; RANDOM_BYTES];

    #[test]
    fn matches_rfc_9562_example_layout() {
        // RFC 9562 appendix A.6 uses unix_ts_ms = 0x017F22E279B0.
        let id = uuid_v7(0x017F_22E2_79B0, &ZERO).unwrap();
        assert_eq!(id, "017f22e2-79b0-7000-8000-000000000000");
    }

    #[test]
    fn sets_version_and_variant_even_when_random_is_all_ones() {
        let id = uuid_v7(1, &ONES).unwrap();
        assert_eq!(id, "00000000-0001-7fff-bfff-ffffffffffff");
        assert_eq!(&id[14..15], "7");
        assert!(matches!(&id[19..20], "8" | "9" | "a" | "b"));
    }

    #[test]
    fn later_timestamps_sort_later() {
        let a = uuid_v7(1_765_000_000_000, &ONES).unwrap();
        let b = uuid_v7(1_765_000_000_001, &ZERO).unwrap();
        assert!(a < b, "{a} should sort before {b}");
    }

    #[test]
    fn rejects_bad_input() {
        assert_eq!(
            uuid_v7(1 << 48, &ZERO),
            Err(IdError::TimestampOutOfRange(1 << 48))
        );
        assert_eq!(uuid_v7(0, &[0; 3]), Err(IdError::WrongRandomLength(3)));
    }
}
