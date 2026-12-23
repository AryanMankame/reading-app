# M5 checklist: EPUB

Checked by tests (`e2e/epub.spec.ts`, `src/epub/*.test.ts`, reader-core `epub`):
- [x] Import: title, author, cover; damaged, protected and fixed-layout files say why
- [x] Contents, search, highlights, notes, bookmarks, links with a way back
- [x] Text size, font, spacing, margins; place, bookmark and highlight kept, also after reload
- [x] Turn left, Swipe up, Scroll; one and two pages; themes; zoom
- [x] Very long books readable while pages are made
- [x] Five public EPUBs opened in the app without errors

To check by hand on a real phone:
- [ ] iPhone (Safari): text looks sharp, fonts load, page turns are smooth
- [ ] Tapping a small footnote number
- [ ] Turning the phone sideways keeps the place
