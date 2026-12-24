# 0020: Library search: index, ranking, snippets

**Status:** accepted

**In simple words.** Reading every book for each search would be slow, so we
keep an *index*, like the one at the back of a book: for every word, the list
of paragraphs that contain it. Finding is then easy; the interesting part is
which of 500 paragraphs to show first.

## Who does what
- **SQLite FTS5** stores the index and proposes about 200 candidates.
- **reader-core** (`search/`) does the rest: words, query, ranking, snippets.
- What is indexed is a *block* (paragraph, heading, ...), not a page, so a
  result opens at the exact words.

## Words
Lower case, without accents, ligatures taken apart, and cut to a stem by the
Porter algorithm (with the -ly rule of its successor), so "connected" finds
"connections" and "linear" finds "linearly". The index stores these
terms, not the text (`content=''`), so index and query cannot disagree. A
word still being typed also matches as a beginning. Since the index holds
only stems, "connecti" is also finished with every ending it could be in
("connecti-on" -> "connect"); otherwise results would vanish while typing.

## Ranking: BM25
For each word of the query a block earns

    idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * length / average))

- **idf**, `ln(1 + (N - df + 0.5) / (df + 0.5))`: a rare word says more. `df`
  of the `N` blocks contain it.
- **tf**: how often it is in the block, with less and less effect (`k1` 1.2).
- **length**: one mention in a long paragraph means less. `b` is 0.4, lower
  than the usual 0.75, because very short paragraphs are rarely good answers.

The sum is multiplied by
- the **kind** of block: headings 1.3 to 2.5, more when the query is most of
  the heading; references 0.6;
- **nearness**: up to 1.6 when all the words stand side by side.

Quoted words must stand together. When no block has all the words, blocks
with some are shown, and the page says so.

## Speed
Target: under 50 ms per keystroke with 200 books. `bench/search/latency.mjs`
measures it in Chromium with the app's workers and OPFS database: 200 books,
300,000 blocks made from the benchmark PDFs, 164 MB.

| | Median | 95% under | Slowest | Over 50 ms |
|---|---|---|---|---|
| First version, run 1 | 15 ms | 118 ms | 249 ms | 22 of 137 |
| First version, run 2 | 9 ms | 28 ms | 38 ms | 0 of 137 |
| Now, 16 rounds, 4 cold starts | 8 to 10 ms | 18 to 23 ms | 43 ms | 0 of 2192 |

The two first runs were the same code: the machine's speed varies. What was
changed: when more than 4,000 blocks match (two letters, or a very common
word), only an even sample of them is scored, plus every heading; details are
read only for shown results; SQLite gets 16 MB of cache.

**Limits of this measurement:** a desktop-class machine, not a phone; and the
vocabulary is that of the benchmark PDFs, repeated, not of 200 different books.
It is the time to the ranked result, without drawing the list.

## Keeping the index right
- Books are parsed and indexed in the background while the library is open,
  and in the reader. `books.index_version` (parser and search version) says
  whether a book is done; after a change of either it is indexed again.
- Removing or re-parsing a book removes its index rows in the same
  transaction. An interrupted indexing starts over.

## Not yet
Stemming is for English only; Chinese and Japanese are indexed in pairs of
characters; spelling mistakes are not corrected; notes are not searched.
