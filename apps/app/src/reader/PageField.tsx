import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/**
 * The page number in the reader's bottom bar, as a field you can type in:
 * tap it, type a page, press Enter (or Done on a phone keyboard). Escape puts
 * the current page back. In a two-page spread it shows the range ("3–4").
 *
 * Phone number pads often have no Enter key, so leaving the field after
 * changing the number also jumps.
 */
export function PageField(props: {
  /** What the field shows when you are not typing: "12" or "3–4". */
  value: string;
  pageCount: number;
  /** Jump to a page (0-based). */
  onGo: (page: number) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const { value, pageCount, onGo, inputRef } = props;
  const [draft, setDraftState] = useState<string | null>(null);
  // The latest draft for event handlers that run before React re-renders
  // (Enter commits and then blurs, which must not commit a second time).
  const draftRef = useRef<string | null>(null);
  const setDraft = (d: string | null) => {
    draftRef.current = d;
    setDraftState(d);
  };

  // Select the number as soon as the field shows it, so typing replaces it.
  // A click or tap places the caret after focus, so then select once more on
  // the next frame, unless typing has already started.
  const selectPending = useRef(false);
  const byPointer = useRef(false);
  const typed = useRef(false);
  useLayoutEffect(() => {
    if (!selectPending.current) return;
    selectPending.current = false;
    const el = inputRef.current;
    if (!el) return;
    el.select();
    if (!byPointer.current) return;
    byPointer.current = false;
    requestAnimationFrame(() => {
      if (document.activeElement === el && !typed.current) el.select();
    });
  });

  const commit = () => {
    const d = draftRef.current;
    setDraft(null);
    if (d === null) return;
    const n = parseInt(d, 10);
    const current = parseInt(value, 10);
    if (!Number.isFinite(n) || n === current) return;
    onGo(Math.min(pageCount, Math.max(1, n)) - 1);
  };

  const shown = draft ?? value;
  return (
    <form
      className="page-field"
      data-testid="page-label"
      onSubmit={(e) => {
        e.preventDefault();
        commit();
        inputRef.current?.blur();
      }}
    >
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        enterKeyHint="go"
        autoComplete="off"
        spellCheck={false}
        value={shown}
        // Wide enough for the longest page number, so the bar does not jump.
        style={{ width: `${Math.max(String(pageCount).length, shown.length) + 1.6}ch` }}
        className="mono"
        aria-label={`Page number, 1 to ${pageCount}`}
        data-testid="goto-input"
        onPointerDown={() => {
          if (document.activeElement !== inputRef.current) byPointer.current = true;
        }}
        onFocus={() => {
          selectPending.current = true;
          typed.current = false;
          setDraft(String(parseInt(value, 10) || ''));
        }}
        onChange={(e) => {
          typed.current = true;
          setDraft(e.target.value.replace(/\D/g, '').slice(0, 6));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
        onBlur={commit}
      />
      <span className="page-total mono">/ {pageCount}</span>
    </form>
  );
}
