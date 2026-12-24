import { Icon } from "../app/icons";
import { useState, useSyncExternalStore } from "react";
import { FONTS, MAX_SIZE, MIN_SIZE } from "../epub/pageStyle";
import type { Settings } from "../app/settings";
import type { Bookmark } from "../library/BookStore";
import type { TocItem } from "./BookDocument";

/** The PDF's table of contents and the book's bookmarks. */
export function TocPanel(props: {
  toc: TocItem[];
  /** The contents come from detected headings (the PDF has no outline). */
  detected: boolean;
  bookmarks: Bookmark[];
  currentPage: number;
  onGo: (page: number) => void;
  onRemoveBookmark: (id: string) => void;
}) {
  const [tab, setTab] = useState<"contents" | "bookmarks">("contents");
  return (
    <aside tabIndex={-1} className="panel toc" aria-label="Contents and bookmarks">
      <div className="seg tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "contents"}
          onClick={() => setTab("contents")}
        >
          Contents
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "bookmarks"}
          onClick={() => setTab("bookmarks")}
        >
          Bookmarks ({props.bookmarks.length})
        </button>
      </div>
      {tab === "contents" ? (
        props.toc.length ? (
          <>
            {props.detected && (
              <p className="muted small">
                This PDF has no table of contents; these are the headings found
                in its text.
              </p>
            )}
            <TocList
              items={props.toc}
              current={props.currentPage}
              onPick={props.onGo}
            />
          </>
        ) : (
          <p className="muted">
            This book has no table of contents, and no headings were found in its
            text (yet).
          </p>
        )
      ) : props.bookmarks.length ? (
        <ul className="bm-list">
          {props.bookmarks.map((bm) => (
            <li key={bm.id}>
              <button
                type="button"
                className="bm-go"
                onClick={() => props.onGo(bm.page)}
              >
                <span>{bm.label}</span>
                <span className="muted">p. {bm.page + 1}</span>
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove bookmark ${bm.label}`}
                onClick={() => props.onRemoveBookmark(bm.id)}
              >
                <Icon name="close" size={18} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">
          No bookmarks yet. Tap the bookmark button below to bookmark the page you are on.
        </p>
      )}
    </aside>
  );
}

function TocList({
  items,
  current,
  onPick,
}: {
  items: TocItem[];
  current: number;
  onPick: (page: number) => void;
}) {
  return (
    <ul className="toc-list">
      {items.map((it, i) => (
        <li key={`${it.title}-${i}`}>
          <button
            type="button"
            disabled={it.page === null}
            aria-current={it.page === current ? "page" : undefined}
            onClick={() => it.page !== null && onPick(it.page)}
          >
            <span>{it.title}</span>
            {it.page !== null && <span className="muted">{it.page + 1}</span>}
          </button>
          {it.children.length > 0 && (
            <TocList items={it.children} current={current} onPick={onPick} />
          )}
        </li>
      ))}
    </ul>
  );
}

const motionQuery =
  typeof matchMedia === "function"
    ? matchMedia("(prefers-reduced-motion: reduce)")
    : null;
const subscribeMotion = (cb: () => void) => {
  motionQuery?.addEventListener("change", cb);
  return () => motionQuery?.removeEventListener("change", cb);
};
/** True when the system asks for reduced motion. */
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => motionQuery?.matches ?? false,
  );
}

export function SettingsPanel(props: {
  settings: Settings;
  set: <K extends keyof Settings>(k: K, v: Settings[K]) => void;
  /** EPUBs have type settings; PDF pages can only be trimmed. */
  epub: boolean;
}) {
  const { settings, set } = props;
  const reduced = useReducedMotion();
  return (
    <aside tabIndex={-1} className="panel settings" aria-label="Reading settings">
      <h2>Theme</h2>
      <div className="seg" role="group" aria-label="Theme">
        {(["auto", "light", "sepia", "dark"] as const).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={settings.theme === t}
            onClick={() => set("theme", t)}
          >
            {t[0]!.toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      {props.epub && <TypeSettings settings={settings} set={set} />}
      <h2>Reading</h2>
      <div className="seg" role="group" aria-label="Reading">
        <button
          type="button"
          aria-pressed={settings.flow === "turn"}
          onClick={() => set("flow", "turn")}
        >
          Turn left
        </button>
        <button
          type="button"
          aria-pressed={settings.flow === "swipe"}
          onClick={() => set("flow", "swipe")}
        >
          Swipe up
        </button>
        <button type="button" aria-pressed={settings.flow === 'scroll'} onClick={() => set('flow', 'scroll')}>
          Scroll
        </button>
      </div>
      {settings.flow !== 'scroll' && (
        <>
      <h2>Page turn</h2>
      <div className="seg" role="group" aria-label="Page turn">
        {(["curl", "slide", "none"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={settings.turnMode === m}
            onClick={() => set("turnMode", m)}
          >
            {m[0]!.toUpperCase() + m.slice(1)}
          </button>
        ))}
      </div>
      {settings.flow === "swipe" && settings.turnMode === "curl" && (
        <p className="muted small setting-note">
          Swiping up, pages slide; the curl turns pages sideways only.
        </p>
      )}
      {reduced && settings.flow === "turn" && settings.turnMode === "curl" && (
        <p
          className="muted small setting-note"
          data-testid="reduced-motion-note"
        >
          Your device asks for reduced motion, so pages slide instead of
          curling.
        </p>
      )}
        </>
      )}
      {!props.epub && (
        <>
      <h2>Margins</h2>
      <div className="seg" role="group" aria-label="Margins">
        <button
          type="button"
          aria-pressed={settings.trimMargins}
          onClick={() => set("trimMargins", true)}
        >
          Trimmed
        </button>
        <button
          type="button"
          aria-pressed={!settings.trimMargins}
          onClick={() => set("trimMargins", false)}
        >
          Full page
        </button>
      </div>
        </>
      )}
      {settings.flow === "turn" && (
        <>
          <h2>Pages</h2>
          <div className="seg" role="group" aria-label="Pages on screen">
            {(
              [
                ["auto", "Auto"],
                ["single", "One"],
                ["spread", "Two"],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                type="button"
                aria-pressed={settings.layout === v}
                onClick={() => set("layout", v)}
              >
                {l}
              </button>
            ))}
          </div>
        </>
      )}
      <details className="shortcuts">
        <summary>Gestures and keys</summary>
        <dl>
          <dt>Turn pages</dt>
          <dd>Tap or swipe at the edges; ← →, Page Up / Page Down, Space</dd>
          <dt>Select text</dt>
          <dd>Drag with a mouse, or press and hold on a touch screen</dd>
          <dt>Zoom</dt>
          <dd>Pinch, double-tap, or Ctrl + scroll</dd>
          <dt>Go to page</dt>
          <dd>G, then type the number</dd>
          <dt>Search</dt>
          <dd>Ctrl / ⌘ + F</dd>
        </dl>
      </details>
      <details className="shortcuts">
        <summary>Advanced</summary>
        <label className="check">
          <input type="checkbox" checked={settings.debug} onChange={(e) => set("debug", e.target.checked)} />
          Show performance numbers
        </label>
      </details>
    </aside>
  );
}

/** Font, size, spacing and margins of an EPUB. */
function TypeSettings(props: {
  settings: Settings;
  set: <K extends keyof Settings>(k: K, v: Settings[K]) => void;
}) {
  const { settings, set } = props;
  const size = settings.fontSize;
  const choice = <K extends "fontFamily" | "lineSpacing" | "textMargins">(
    key: K,
    label: string,
    options: readonly (readonly [Settings[K], string])[],
  ) => (
    <>
      <h2>{label}</h2>
      <div className="seg" role="group" aria-label={label}>
        {options.map(([v, name]) => (
          <button
            key={v}
            type="button"
            aria-pressed={settings[key] === v}
            style={key === "fontFamily" ? { fontFamily: FONTS[v as keyof typeof FONTS].css } : undefined}
            onClick={() => set(key, v)}
          >
            {name}
          </button>
        ))}
      </div>
    </>
  );
  return (
    <>
      <h2>Text size</h2>
      <div className="stepper" role="group" aria-label="Text size">
        <button
          type="button"
          className="btn smaller"
          aria-label="Smaller text"
          disabled={size <= MIN_SIZE}
          onClick={() => set("fontSize", Math.max(MIN_SIZE, size - 1))}
        >
          A
        </button>
        <output aria-live="polite">{size}</output>
        <button
          type="button"
          className="btn larger"
          aria-label="Larger text"
          disabled={size >= MAX_SIZE}
          onClick={() => set("fontSize", Math.min(MAX_SIZE, size + 1))}
        >
          A
        </button>
      </div>
      {choice("fontFamily", "Font", [["literata", "Literata"], ["geist", "Geist"]])}
      {choice("lineSpacing", "Line spacing", [["tight", "Tight"], ["normal", "Normal"], ["loose", "Loose"]])}
      {choice("textMargins", "Margins", [["narrow", "Narrow"], ["normal", "Normal"], ["wide", "Wide"]])}
    </>
  );
}
