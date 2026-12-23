Compares two ways to draw EPUB pages (docs/adr/0018). Real books come from
https://github.com/IDPF/epub3-samples/releases (not stored here):

    cargo run --release -p reader-core --example epub -- book.epub --json > book.json
    node bench/epub-texture/run.mjs <folder for screenshots> book.json
