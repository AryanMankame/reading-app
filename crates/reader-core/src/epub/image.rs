//! Width and height of a picture from its first bytes, without decoding it.

pub fn size(d: &[u8]) -> Option<(u32, u32)> {
    let be16 = |i: usize| Some(u16::from_be_bytes(d.get(i..i + 2)?.try_into().ok()?) as u32);
    let le16 = |i: usize| Some(u16::from_le_bytes(d.get(i..i + 2)?.try_into().ok()?) as u32);
    let be32 = |i: usize| Some(u32::from_be_bytes(d.get(i..i + 4)?.try_into().ok()?));
    let le24 = |i: usize| Some(le16(i)? | (*d.get(i + 2)? as u32) << 16);
    if d.starts_with(b"\x89PNG") {
        return Some((be32(16)?, be32(20)?));
    }
    if d.starts_with(b"GIF8") {
        return Some((le16(6)?, le16(8)?));
    }
    if d.starts_with(b"\xff\xd8") {
        // Walk the segments to the frame header (SOF0..15, not DHT, JPG, DAC).
        let mut i = 2;
        loop {
            while *d.get(i)? == 0xff && *d.get(i + 1)? == 0xff {
                i += 1;
            }
            let kind = *d.get(i + 1)?;
            if matches!(kind, 0xc0..=0xcf) && !matches!(kind, 0xc4 | 0xc8 | 0xcc) {
                return Some((be16(i + 7)?, be16(i + 5)?));
            }
            i += 2 + be16(i + 2)?.max(2) as usize;
        }
    }
    if d.starts_with(b"RIFF") && d.get(8..12)? == b"WEBP" {
        return match d.get(12..16)? {
            b"VP8X" => Some((le24(24)? + 1, le24(27)? + 1)),
            b"VP8L" => {
                let bits = le16(21)? | le16(23)? << 16;
                Some(((bits & 0x3fff) + 1, (bits >> 14 & 0x3fff) + 1))
            }
            _ => Some((le16(26)? & 0x3fff, le16(28)? & 0x3fff)),
        };
    }
    svg(d)
}

fn svg(d: &[u8]) -> Option<(u32, u32)> {
    let (doc, _) = super::xml::parse(&super::xml::decode(d));
    let e = doc.find("svg")?;
    let px = |name| {
        let v = e.attr(name)?.trim().trim_end_matches("px");
        v.parse::<f32>().ok().filter(|n| *n >= 1.0)
    };
    let (w, h) = match (px("width"), px("height")) {
        (Some(w), Some(h)) => (w, h),
        _ => {
            let v: Vec<f32> = e
                .attr("viewbox")?
                .split([' ', ','])
                .filter_map(|n| n.parse().ok())
                .collect();
            (*v.get(2)?, *v.get(3)?)
        }
    };
    Some((w.clamp(0.0, 1e5) as u32, h.clamp(0.0, 1e5) as u32))
}

#[cfg(test)]
mod tests {
    use super::size;

    #[test]
    fn reads_the_size_of_common_formats() {
        let png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x01\x40\0\0\0\xf0";
        assert_eq!(size(png), Some((320, 240)));
        assert_eq!(size(b"GIF89a\x40\x01\xf0\0"), Some((320, 240)));
        let jpeg = b"\xff\xd8\xff\xe0\0\x04ab\xff\xc2\0\x11\x08\0\xf0\x01\x40";
        assert_eq!(size(jpeg), Some((320, 240)));
        assert_eq!(size(br#"<svg viewBox="0 0 320 240"/>"#), Some((320, 240)));
        assert_eq!(size(br#"<svg width="32px" height="24"/>"#), Some((32, 24)));
        assert_eq!(size(b"\xff\xd8\xff"), None);
        assert_eq!(size(b"hello"), None);
    }
}
