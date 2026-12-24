import { useEffect, useRef, useState } from 'react';
import type { BlockKind } from '../core-bridge/generated/BlockKind';

/** A paragraph, heading, ... of a page as it is read out. */
export interface SpokenBlock {
  kind: BlockKind;
  level: number;
  text: string;
}

/**
 * The pages on screen as text. The visible page is a picture on a canvas,
 * which a screen reader cannot read, so this puts the same words, with their
 * headings, into the document where only assistive technology finds them.
 * A swipe over the picture does not reach the page-turn engine either when a
 * screen reader is on: the two buttons turn the page instead.
 */
export function PageForScreenReaders(props: {
  label: string;
  chapter: string | null;
  /** Changes when the content of the pages does. */
  version: string;
  load: () => Promise<SpokenBlock[]>;
  onPrevious: (() => void) | null;
  onNext: (() => void) | null;
}) {
  const { label, chapter, version, load, onPrevious, onNext } = props;
  const [blocks, setBlocks] = useState<SpokenBlock[]>([]);
  const main = useRef<HTMLElement>(null);
  const [byButton, setByButton] = useState(false);

  useEffect(() => {
    let alive = true;
    void load()
      .then((b) => alive && setBlocks(b))
      .catch(() => alive && setBlocks([]));
    return () => {
      alive = false;
    };
  }, [version]);

  // After "Next page", go on reading at the top of the new page.
  useEffect(() => {
    if (!byButton) return;
    setByButton(false);
    main.current?.focus({ preventScroll: true });
  }, [label]);

  const turn = (go: () => void) => () => {
    setByButton(true);
    go();
  };

  return (
    <>
      <p className="sr-only" aria-live="polite" data-testid="page-announcement">
        {`Page ${label.replace(' / ', ' of ')}${chapter ? `, ${chapter}` : ''}`}
      </p>
      {onPrevious && (
        <button type="button" className="sr-only btn" onClick={turn(onPrevious)}>
          Previous page
        </button>
      )}
      <main ref={main} className="sr-only" tabIndex={-1} aria-label={`Page ${label.replace(' / ', ' of ')}`} data-testid="page-text">
        {blocks.map((b, i) => {
          if (b.kind === 'heading') {
            const H = `h${Math.min(6, Math.max(2, b.level + 1))}` as 'h2';
            return <H key={i}>{b.text}</H>;
          }
          return b.kind === 'code' ? <pre key={i}>{b.text}</pre> : <p key={i}>{b.text}</p>;
        })}
      </main>
      {onNext && (
        <button type="button" className="sr-only btn" onClick={turn(onNext)}>
          Next page
        </button>
      )}
    </>
  );
}
