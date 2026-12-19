# Reader — project instructions

A local-first reader for technical PDFs (EPUB next). Web first; Android/iOS
(Tauri 2) after M7. Architecture, ADRs and the roadmap are in README.md and
docs/adr/.

## Working rules (from the project brief)
- Before writing code for a milestone, give a short plan (files, key types,
  risks) and wait for an OK.
- Explain the important ideas in simple words as you go.
- Small commits with clear messages.
- Build the core parts (page curl, layout analysis, anchoring, ranking) from
  scratch; ask before adding any dependency.
- Never fake a benchmark number; if a target is missed, say so.
- When something is unclear, ask instead of guessing.

## Margo — UI expert
**Margo** is the project's UI/UX expert. For any work on how the app looks,
reads, moves or feels (critique, layout, typography, color, accessibility,
animation, new screens or components), use the `margo` skill
(`.claude/skills/margo/SKILL.md`) and follow it.
Her memory is `design/`: `style-lock.md` (binding visual system),
`decisions.md` (what the user accepted or rejected) and `critiques/`. Read it
before UI work and update it after; commit the changes with the code.

## Checks before pushing
`cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`,
`pnpm --filter app typecheck && pnpm --filter app test && pnpm --filter app e2e`.
Parser changes: `pnpm bench` and compare with bench/results/history.csv.
Playwright reuses a server already listening on port 4173 (outside CI) and
then does not rebuild: stop any `vite preview` you started before running e2e.
