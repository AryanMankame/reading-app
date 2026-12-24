# App benchmark

Made by `node bench/app/run.mjs` on 2026-12-24: 4 × Intel(R) Xeon(R) Processor @ 2.30GHz, no graphics chip, Chromium, a 390×844 page.

| What | Target | Measured | Met |
|---|---|---|---|
| Start the app, first visit (local server) | – | 208 ms | – |
| Start the app again | – | 126 ms (slowest of 7: 150) | – |
| Start the app without a connection | works | 127 ms (slowest of 7: 177) | yes |
| Open a 1,000-page PDF to its first page | under 1 s | 516 ms (slowest of 7: 621) | yes |
| The same with the page slowed 4 times | under 1 s | 700 ms (slowest of 7: 821) | yes |
| Read and parse that PDF in the app | 20 pages/s laptop, 5 phone | at least 173 pages/s | yes, on this machine |
| Our own work per frame of a page turn, 95% | well under 16.7 ms | 0.50 ms | yes |
| JavaScript memory while reading text (MB) | flat | p. 20: 12.6, p. 60: 13.6, p. 100: 13.8, p. 140: 14.0 | nearly (see below) |
| Whole browser while reading 60 picture pages (MB) | flat | p. 10: 1208, p. 20: 1222, p. 30: 1177, p. 40: 1175, p. 50: 1230, p. 58: 1163 | yes |

- **Frame rate is not here.** This machine draws in software, so its frame
  rate says nothing about a phone. Only our own work per frame is measured.
  Real numbers come from [the device checklist](../../docs/device-checklist.md).
- "Slowed 4 times" slows the page itself, not PDF.js's workers, so it is
  kinder than a real slow phone.
- Reading text, the page's memory grows by a few KB a page: the app keeps the
  words of pages you have read, for searching. Pictures and drawn pages are let go.
