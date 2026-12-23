-- 0005_epub_places: places in books whose pages are not fixed.
--
-- An EPUB's pages depend on the screen and the text size, so for EPUBs
-- `page` holds the chapter and `char_offset` the position in its text
-- (UTF-16 units). Highlights use the same two numbers in `selectors`.
-- PDFs keep page numbers, with offset 0.

ALTER TABLE reading_positions ADD COLUMN char_offset INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookmarks ADD COLUMN char_offset INTEGER NOT NULL DEFAULT 0;
