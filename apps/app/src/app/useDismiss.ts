import { useEffect, type RefObject } from 'react';

/**
 * Close a popover, menu or panel when the user presses Escape or puts a
 * pointer down outside it (and outside the button that opened it, which
 * toggles it itself).
 */
export function useDismiss(
  open: boolean,
  refs: ReadonlyArray<RefObject<HTMLElement | null>>,
  onClose: () => void,
  opts: { escape?: boolean } = {},
) {
  const escape = opts.escape ?? true;
  useEffect(() => {
    if (!open) return;
    const inside = (t: EventTarget | null) => t instanceof Node && refs.some((r) => r.current?.contains(t));
    const onDown = (e: PointerEvent) => {
      if (!inside(e.target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (escape && e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    // Capture: page gestures stop propagation of their own pointer events.
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose, escape]);
}
