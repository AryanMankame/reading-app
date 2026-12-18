import type { HighlightColor, HighlightStyle } from '../library/HighlightStore';
import { COLORS } from '../library/HighlightStore';
import { INK, MARKER } from './annotationPaint';

/** The floating menu for a new selection or an existing highlight. */
export function AnnotationMenu(props: {
  at: { x: number; y: number };
  existing: { style: HighlightStyle; color: HighlightColor; hasNote: boolean } | null;
  onColor: (c: HighlightColor) => void;
  onStyle: (s: HighlightStyle) => void;
  onNote: () => void;
  onCopy: () => void;
  onDelete?: () => void;
}) {
  const { existing } = props;
  const style = existing?.style ?? 'highlight';
  return (
    <div
      className="ann-menu"
      role="toolbar"
      aria-label={existing ? 'Edit highlight' : 'Annotate selection'}
      style={{ left: props.at.x, top: props.at.y }}
      data-testid="ann-menu"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="ann-colors">
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className="ann-color"
            aria-label={`${existing ? 'Colour' : 'Highlight'} ${c}`}
            aria-pressed={existing?.color === c}
            style={{ background: style === 'highlight' ? MARKER[c] : INK[c] }}
            onClick={() => props.onColor(c)}
          />
        ))}
      </div>
      <span className="ann-sep" aria-hidden="true" />
      {existing && (
        <button type="button" className="ann-btn" aria-label="Highlight" aria-pressed={style === 'highlight'} onClick={() => props.onStyle('highlight')}>
          <span className="ann-icon hl">A</span>
        </button>
      )}
      <button type="button" className="ann-btn" aria-label="Underline" aria-pressed={style === 'underline' && !!existing} onClick={() => props.onStyle('underline')}>
        <span className="ann-icon ul">U</span>
      </button>
      <button type="button" className="ann-btn" aria-label="Strike through" aria-pressed={style === 'strike' && !!existing} onClick={() => props.onStyle('strike')}>
        <span className="ann-icon st">S</span>
      </button>
      <button type="button" className="ann-btn" aria-label={existing?.hasNote ? 'Edit note' : 'Add note'} onClick={props.onNote}>
        ✎
      </button>
      <button type="button" className="ann-btn" aria-label="Copy text" onClick={props.onCopy}>
        ⧉
      </button>
      {props.onDelete && (
        <button type="button" className="ann-btn danger" aria-label="Delete highlight" onClick={props.onDelete}>
          🗑
        </button>
      )}
    </div>
  );
}
