import { useLayoutEffect, useRef, useState } from 'react';
import type { HighlightColor, HighlightStyle } from '../library/HighlightStore';
import { COLORS } from '../library/HighlightStore';
import { Icon } from '../app/icons';
import { INK, MARKER } from './annotationPaint';

/** Where the selection is: its top and bottom edges, the middle of its first line, and the reader's width. */
export interface MenuAnchor {
  top: number;
  bottom: number;
  x: number;
  width: number;
}

const GAP = 10;
const EDGE = 8;

/**
 * The floating menu for a new selection or an existing highlight. It sits
 * above the selection (below it when there is no room), centred on the first
 * line and kept inside the screen; it measures itself to do that.
 */
export function AnnotationMenu(props: {
  anchor: MenuAnchor;
  existing: { style: HighlightStyle; color: HighlightColor; hasNote: boolean } | null;
  onColor: (c: HighlightColor) => void;
  onStyle: (s: HighlightStyle) => void;
  onNote: () => void;
  onCopy: () => void;
  onDelete?: () => void;
}) {
  const { existing, anchor } = props;
  const style = existing?.style ?? 'highlight';
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; below: boolean } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const above = anchor.top - GAP - h;
    const below = above < EDGE;
    const left = Math.max(EDGE, Math.min(anchor.width - w - EDGE, anchor.x - w / 2));
    setPos({ left, top: below ? anchor.bottom + GAP : above, below });
  }, [anchor.top, anchor.bottom, anchor.x, anchor.width, existing?.style]);
  return (
    <div
      ref={ref}
      className={`ann-menu ${pos?.below ? 'below' : 'above'}`}
      role="toolbar"
      aria-label={existing ? 'Edit highlight' : 'Annotate selection'}
      style={pos ? { left: pos.left, top: pos.top } : { left: EDGE, top: EDGE, visibility: 'hidden' }}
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
          <Icon name="highlight" />
        </button>
      )}
      <button type="button" className="ann-btn" aria-label="Underline" aria-pressed={style === 'underline' && !!existing} onClick={() => props.onStyle('underline')}>
        <Icon name="underline" />
      </button>
      <button type="button" className="ann-btn" aria-label="Strike through" aria-pressed={style === 'strike' && !!existing} onClick={() => props.onStyle('strike')}>
        <Icon name="strike" />
      </button>
      <button type="button" className="ann-btn" aria-label={existing?.hasNote ? 'Edit note' : 'Add note'} onClick={props.onNote}>
        <Icon name="note" />
      </button>
      <button type="button" className="ann-btn" aria-label="Copy text" onClick={props.onCopy}>
        <Icon name="copy" />
      </button>
      {props.onDelete && (
        <button type="button" className="ann-btn danger" aria-label="Delete highlight" onClick={props.onDelete}>
          <Icon name="trash" />
        </button>
      )}
    </div>
  );
}
