import { useMemo, useState } from 'react';
import type { Highlight, HighlightColor } from '../library/HighlightStore';
import { COLORS } from '../library/HighlightStore';
import { INK, MARKER } from './annotationPaint';
import { cleanText } from './pageText';

const STYLE_NAME = { highlight: 'Highlight', underline: 'Underline', strike: 'Strike-through' } as const;

/** All highlights and notes of the book, grouped by chapter. */
export function NotesPanel(props: {
  highlights: readonly Highlight[];
  chapterOf: (page: number) => string | null;
  onGo: (h: Highlight) => void;
  onEditNote: (h: Highlight) => void;
  onDelete: (h: Highlight) => void;
  onExport: () => void;
}) {
  const [filter, setFilter] = useState<HighlightColor | 'all'>('all');
  const shown = props.highlights.filter((h) => filter === 'all' || h.color === filter);
  const groups = useMemo(() => {
    const out: { chapter: string; items: Highlight[] }[] = [];
    for (const h of shown) {
      const c = props.chapterOf(h.page) ?? 'Notes';
      if (out.at(-1)?.chapter !== c) out.push({ chapter: c, items: [] });
      out.at(-1)!.items.push(h);
    }
    return out;
  }, [shown, props.chapterOf]);

  return (
    <aside tabIndex={-1} className="panel notes" aria-label="Notes and highlights" data-testid="notes-panel">
      <div className="notes-head">
        <h2 className="panel-title">Notes and highlights ({props.highlights.length})</h2>
        <button type="button" className="btn small-btn" onClick={props.onExport} disabled={!props.highlights.length}>
          Export
        </button>
      </div>
      <div className="notes-filter" role="group" aria-label="Filter by colour">
        <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
          All
        </button>
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className="chip"
            aria-label={`Only ${c}`}
            aria-pressed={filter === c}
            style={{ background: MARKER[c] }}
            onClick={() => setFilter(filter === c ? 'all' : c)}
          />
        ))}
      </div>
      {!props.highlights.length && (
        <p className="muted">
          Select text to highlight it: drag with a mouse, or press and hold on a touch screen.
        </p>
      )}
      {groups.map((g) => (
        <section key={g.chapter} className="notes-group">
          <h3>{g.chapter}</h3>
          <ul>
            {g.items.map((h) => (
              <li key={h.id} className="note-item" data-testid="note-item">
                <button type="button" className="note-quote" onClick={() => props.onGo(h)}>
                  {/* The quote looks the way it is marked on the page. */}
                  <span className="q">
                    <span
                      className={`mark ${h.style}`}
                      style={h.style === 'highlight' ? { background: MARKER[h.color] } : { textDecorationColor: INK[h.color] }}
                    >
                      {cleanText(h.selectors.quote)}
                    </span>
                  </span>
                  <span className="muted small">
                    p. {h.page + 1}
                    {h.style !== 'highlight' && ` · ${STYLE_NAME[h.style]}`}
                    {h.orphaned && ' · not found in this version of the book'}
                  </span>
                </button>
                {h.note && <p className="note-text">{h.note}</p>}
                <div className="note-actions">
                  <button type="button" className="link" onClick={() => props.onEditNote(h)}>
                    {h.note ? 'Edit note' : 'Add note'}
                  </button>
                  <button type="button" className="link danger-link" onClick={() => props.onDelete(h)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </aside>
  );
}
