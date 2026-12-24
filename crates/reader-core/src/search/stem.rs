//! The Porter stemmer (M. F. Porter, 1980): cuts English endings so that
//! "connect", "connected" and "connections" become the same term. The result
//! need not be a word ("relativ"); it only has to be the same for all forms.
//!
//! `m` below is Porter's measure: how many vowel-consonant groups a stem has.
//! Endings are removed only when enough of the word remains.

struct Word {
    b: Vec<u8>,
}

impl Word {
    fn is_consonant(&self, i: usize) -> bool {
        match self.b[i] {
            b'a' | b'e' | b'i' | b'o' | b'u' => false,
            b'y' => i == 0 || !self.is_consonant(i - 1),
            _ => true,
        }
    }

    /// Vowel-consonant groups in the first `len` letters.
    fn measure(&self, len: usize) -> usize {
        let mut n = 0;
        let mut vowel = false;
        for i in 0..len {
            let c = self.is_consonant(i);
            if c && vowel {
                n += 1;
            }
            vowel = !c;
        }
        n
    }

    fn has_vowel(&self, len: usize) -> bool {
        (0..len).any(|i| !self.is_consonant(i))
    }

    fn double_consonant(&self) -> bool {
        let n = self.b.len();
        n >= 2 && self.b[n - 1] == self.b[n - 2] && self.is_consonant(n - 1)
    }

    /// Consonant-vowel-consonant at the end of the first `len` letters, the
    /// last not w, x or y ("hop", so that "hoping" gets its e back).
    fn cvc(&self, len: usize) -> bool {
        len >= 3
            && self.is_consonant(len - 1)
            && !self.is_consonant(len - 2)
            && self.is_consonant(len - 3)
            && !matches!(self.b[len - 1], b'w' | b'x' | b'y')
    }

    fn stem_len(&self, suffix: &str) -> Option<usize> {
        self.b
            .ends_with(suffix.as_bytes())
            .then(|| self.b.len() - suffix.len())
    }

    fn set(&mut self, len: usize, end: &str) {
        self.b.truncate(len);
        self.b.extend(end.as_bytes());
    }

    /// The first matching ending of the list decides, whether or not it applies.
    fn replace(&mut self, list: &[(&str, &str)], min: usize) {
        for (suffix, to) in list {
            if let Some(n) = self.stem_len(suffix) {
                if self.measure(n) > min {
                    self.set(n, to);
                }
                return;
            }
        }
    }

    fn step1(&mut self) {
        // Plurals.
        if let Some(n) = self.stem_len("sses") {
            self.set(n, "ss");
        } else if let Some(n) = self.stem_len("ies") {
            self.set(n, "i");
        } else if self.stem_len("ss").is_none()
            && let Some(n) = self.stem_len("s")
        {
            self.set(n, "");
        }
        // -ed and -ing.
        if let Some(n) = self.stem_len("eed") {
            if self.measure(n) > 0 {
                self.set(n, "ee");
            }
        } else if let Some(n) = self
            .stem_len("ed")
            .or(self.stem_len("ing"))
            .filter(|&n| self.has_vowel(n))
        {
            self.set(n, "");
            if ["at", "bl", "iz"]
                .iter()
                .any(|s| self.stem_len(s).is_some())
            {
                self.b.push(b'e');
            } else if self.double_consonant() && !matches!(self.b.last(), Some(b'l' | b's' | b'z'))
            {
                self.b.pop();
            } else if self.measure(self.b.len()) == 1 && self.cvc(self.b.len()) {
                self.b.push(b'e');
            }
        }
        if let Some(n) = self.stem_len("y").filter(|&n| self.has_vowel(n)) {
            self.set(n, "i");
        }
    }

    /// "linearly" -> "linear": from Porter's later English stemmer. Only after
    /// letters that -ly is added to, so "family" and "apply" stay whole.
    fn adverb(&mut self) {
        if let Some(n) = self.stem_len("li")
            && self.measure(n) > 0
            && matches!(
                self.b[n - 1],
                b'c' | b'd' | b'g' | b'h' | b'k' | b'm' | b'n' | b'r' | b't'
            )
        {
            self.b.truncate(n);
        }
    }

    fn step4(&mut self) {
        for suffix in [
            "al", "ance", "ence", "er", "ic", "able", "ible", "ant", "ement", "ment", "ent", "ion",
            "ou", "ism", "ate", "iti", "ous", "ive", "ize",
        ] {
            let Some(n) = self.stem_len(suffix) else {
                continue;
            };
            let fits = suffix != "ion" || matches!(self.b[..n].last(), Some(b's' | b't'));
            if self.measure(n) > 1 && fits {
                self.set(n, "");
            }
            return;
        }
    }

    fn step5(&mut self) {
        if let Some(n) = self.stem_len("e") {
            let m = self.measure(n);
            if m > 1 || (m == 1 && !self.cvc(n)) {
                self.b.truncate(n);
            }
        }
        if self.b.ends_with(b"ll") && self.measure(self.b.len()) > 1 {
            self.b.pop();
        }
    }
}

pub fn stem(word: &str) -> String {
    // English only: leave short words, numbers and other alphabets alone.
    if word.len() <= 2 || !word.bytes().all(|c| c.is_ascii_lowercase()) {
        return word.to_string();
    }
    let mut w = Word {
        b: word.as_bytes().to_vec(),
    };
    w.step1();
    if !matches!(word, "early" | "only" | "ugly" | "daily") {
        w.adverb();
    }
    w.replace(
        &[
            ("ational", "ate"),
            ("tional", "tion"),
            ("enci", "ence"),
            ("anci", "ance"),
            ("izer", "ize"),
            ("abli", "able"),
            ("alli", "al"),
            ("entli", "ent"),
            ("eli", "e"),
            ("ousli", "ous"),
            ("ization", "ize"),
            ("ation", "ate"),
            ("ator", "ate"),
            ("alism", "al"),
            ("iveness", "ive"),
            ("fulness", "ful"),
            ("ousness", "ous"),
            ("aliti", "al"),
            ("iviti", "ive"),
            ("biliti", "ble"),
        ],
        0,
    );
    w.replace(
        &[
            ("icate", "ic"),
            ("ative", ""),
            ("alize", "al"),
            ("iciti", "ic"),
            ("ical", "ic"),
            ("ful", ""),
            ("ness", ""),
        ],
        0,
    );
    w.step4();
    w.step5();
    String::from_utf8(w.b).unwrap_or_else(|_| word.to_string())
}
