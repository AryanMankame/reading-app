use super::stem::stem;
use super::*;
use crate::layout::types::BlockKind;

fn terms(s: &str) -> Vec<String> {
    tokenize(s).into_iter().map(|t| t.term).collect()
}

#[test]
fn stems_follow_porters_examples() {
    for (word, want) in [
        ("caresses", "caress"),
        ("ponies", "poni"),
        ("cats", "cat"),
        ("feed", "feed"),
        ("agreed", "agre"),
        ("plastered", "plaster"),
        ("bled", "bled"),
        ("motoring", "motor"),
        ("sing", "sing"),
        ("conflated", "conflat"),
        ("sized", "size"),
        ("hopping", "hop"),
        ("falling", "fall"),
        ("hissing", "hiss"),
        ("filing", "file"),
        ("happy", "happi"),
        ("sky", "sky"),
        ("relational", "relat"),
        ("conditional", "condit"),
        ("digitizer", "digit"),
        ("vietnamization", "vietnam"),
        ("operator", "oper"),
        ("hopefulness", "hope"),
        ("triplicate", "triplic"),
        ("electrical", "electr"),
        ("goodness", "good"),
        ("revival", "reviv"),
        ("replacement", "replac"),
        ("adoption", "adopt"),
        ("effective", "effect"),
        ("probate", "probat"),
        ("rate", "rate"),
        ("cease", "ceas"),
        ("controll", "control"),
        ("roll", "roll"),
    ] {
        assert_eq!(stem(word), want, "{word}");
    }
}

#[test]
fn forms_of_a_word_share_a_term() {
    for group in [
        "connect connected connecting connection connections",
        "vector vectors vector’s",
        "linear linearly",
        "independent independently",
        "compute computed computing computes",
        "Résumé resume",
        "eﬃcient efficient",
        "exam-\nple example",
    ] {
        let t = terms(group);
        assert!(t.iter().all(|x| *x == t[0]), "{group}: {t:?}");
    }
}

#[test]
fn words_keep_their_place_in_utf16() {
    let s = "𝛼 The author’s C++ code, don’t";
    let units: Vec<u16> = s.encode_utf16().collect();
    let words: Vec<_> = tokenize(s)
        .iter()
        .map(|t| String::from_utf16(&units[t.start as usize..t.end as usize]).unwrap())
        .collect();
    assert_eq!(words, ["𝛼", "The", "author", "C++", "code", "don’t"]);
    assert_eq!(
        terms("C# and C++ and c"),
        ["csharp", "and", "cplusplu", "and", "c"]
    );
    assert_eq!(terms("日本語 x"), ["日本", "本語", "x"]);
}

#[test]
fn queries_drop_common_words_and_complete_the_last_one() {
    let q = parse_query("the eigenvalues of a matri");
    assert_eq!(q.all, r#""eigenvalu" AND ("matri"* OR "matr")"#);
    // The stem alone would miss "matrices" typed half-way.
    assert_eq!(parse_query("matrice").all, r#"("matric" OR "matrice"*)"#);
    assert_eq!(parse_query("matrices ").all, r#""matric""#);
    assert_eq!(parse_query("the of").terms.len(), 2);
    assert!(parse_query("  ?! ").all.is_empty());
}

#[test]
fn quotes_ask_for_a_phrase_and_nothing_can_break_the_query() {
    let q = parse_query(r#""linear independence" test "#);
    assert_eq!(q.all, r#""linear independ" AND "test""#);
    assert_eq!(q.phrases, [[0, 1]]);
    for odd in [
        r#"a" OR b*"#,
        "NEAR(x y)",
        "col:x",
        "-x ^y",
        "''; DROP TABLE",
        "\"",
        "\"\"\"x",
    ] {
        let q = parse_query(odd);
        assert_eq!(q.all.matches('"').count() % 2, 0, "{odd}: {}", q.all);
    }
}

fn hits(query: &str, blocks: &[(BlockKind, &str)]) -> Vec<RankedHit> {
    let q = parse_query(query);
    let all: Vec<_> = blocks.iter().map(|(_, t)| tokenize(t)).collect();
    let df = q
        .terms
        .iter()
        .map(|t| {
            all.iter()
                .filter(|b| b.iter().any(|x| x.term == t.term))
                .count() as f64
        })
        .collect();
    let average = all.iter().map(Vec::len).sum::<usize>() as f64 / all.len() as f64;
    let stats = IndexStats {
        blocks: 1000.0,
        average,
        df,
    };
    let c: Vec<_> = blocks
        .iter()
        .map(|(kind, text)| Candidate {
            text: text.to_string(),
            kind: *kind,
        })
        .collect();
    rank(&q, &stats, &c, 10)
}

#[test]
fn bm25_matches_a_calculation_by_hand() {
    let h = hits(
        "cat ",
        &[
            (BlockKind::Paragraph, "cat cat dog"),
            (BlockKind::Paragraph, "dog"),
        ],
    );
    // tf 2, length 3 of average 2, one of 1000 blocks.
    let idf = (1.0f64 + (1000.0 - 1.0 + 0.5) / 1.5).ln();
    let want = idf * 2.0 * 2.2 / (2.0 + 1.2 * (0.6 + 0.4 * 1.5));
    assert!((h[0].score - want).abs() < 1e-9);
    assert_eq!(h.len(), 1);
}

#[test]
fn headings_and_neighbouring_words_come_first() {
    use BlockKind::*;
    let h = hits(
        "gradient descent ",
        &[
            (
                Paragraph,
                "The gradient is steep here, and after a long while the walkers begin their descent.",
            ),
            (
                Paragraph,
                "We use gradient descent to fit the model to the data in every one of the examples.",
            ),
            (Heading, "Gradient Descent"),
            (Reference, "Gradient descent. Journal of Hills, 1847."),
        ],
    );
    assert_eq!(h.iter().map(|x| x.index).collect::<Vec<_>>(), [2, 1, 3, 0]);
}

#[test]
fn a_snippet_shows_the_words_in_context() {
    let long = format!(
        "{} The spectral\n theorem says it. {}",
        "Filler words go here. ".repeat(20),
        "And on. ".repeat(40)
    );
    let h = &hits("spectral theorem ", &[(BlockKind::Paragraph, &long)])[0];
    let units: Vec<u16> = h.snippet.text.encode_utf16().collect();
    let marked: Vec<_> = h
        .snippet
        .marks
        .iter()
        .map(|&(a, b)| String::from_utf16(&units[a as usize..b as usize]).unwrap())
        .collect();
    assert_eq!(marked, ["spectral", "theorem"]);
    assert!(h.snippet.text.starts_with("… ") && h.snippet.text.ends_with(" …"));
    assert!(h.snippet.text.contains("The spectral theorem says it."));
    assert!(h.snippet.text.len() < 260);
    let block: Vec<u16> = long.encode_utf16().collect();
    let exact = String::from_utf16(&block[h.start as usize..h.end as usize]).unwrap();
    assert_eq!(exact, "spectral\n theorem");
}

#[test]
fn phrases_must_match_exactly() {
    let blocks = [
        (BlockKind::Paragraph, "independence is linear"),
        (BlockKind::Paragraph, "linear independence"),
    ];
    let h = hits(r#""linear independence""#, &blocks);
    assert_eq!(h.iter().map(|x| x.index).collect::<Vec<_>>(), [1]);
}

/// Any text and any query: no panic, and ranges stay inside the text.
#[test]
fn odd_input_never_panics() {
    let pieces = [
        "a", "é", "𝛼", "-\n", "’s", "'", "\"", "\u{ad}", "日", "\u{fffc}", " ", "\n", "C++", "ﬁ",
        "the", "x1",
    ];
    let mut seed = 11u64;
    let mut next = |n: usize| {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 33) as usize % n
    };
    for _ in 0..4000 {
        let text: String = (0..next(60)).map(|_| pieces[next(16)]).collect();
        let query: String = (0..next(8)).map(|_| pieces[next(16)]).collect();
        for h in hits(&query, &[(BlockKind::Paragraph, &text)]) {
            let n = text.encode_utf16().count() as u32;
            assert!(h.start < h.end && h.end <= n);
            let s = h.snippet.text.encode_utf16().count() as u32;
            assert!(h.snippet.marks.iter().all(|&(a, b)| a <= b && b <= s));
        }
    }
}

#[test]
fn a_word_never_disappears_while_it_is_typed() {
    for (word, from) in [
        ("connections", 4),
        ("computing", 4),
        ("relational", 5),
        ("optimization", 5),
        ("eigenvalues", 4),
        ("matrices", 5),
        ("independence", 4),
        ("linearly", 4),
    ] {
        let block = [(BlockKind::Paragraph, word)];
        for n in from..=word.len() {
            assert_eq!(hits(&word[..n], &block).len(), 1, "{}", &word[..n]);
            // The index holds only stems: the FTS5 query must reach them too.
            let q = parse_query(&word[..n]);
            let stem = &tokenize(word)[0].term;
            let reached = q.all.contains(&format!("\"{stem}\""))
                || q.terms[0]
                    .prefix
                    .as_ref()
                    .is_some_and(|p| stem.starts_with(p.as_str()));
            assert!(reached, "{} -> {}", &word[..n], q.all);
        }
    }
}

#[test]
fn the_heading_that_is_the_query_beats_one_that_mentions_it() {
    use BlockKind::*;
    let h = hits(
        "linear independence ",
        &[
            (
                Heading,
                "Subsection ILTLI: Injective Linear Transformations and Linear Independence",
            ),
            (Heading, "Section LI Linear Independence"),
            (Heading, "Linear Independence"),
        ],
    );
    assert_eq!(h.iter().map(|x| x.index).collect::<Vec<_>>(), [2, 1, 0]);
}

#[test]
fn ly_is_cut_only_where_it_is_an_ending() {
    for (word, want) in [
        ("quickly", "quick"),
        ("family", "famili"),
        ("apply", "appli"),
        ("early", "earli"),
        ("only", "onli"),
        ("supply", "suppli"),
    ] {
        assert_eq!(stem(word), want);
    }
}
