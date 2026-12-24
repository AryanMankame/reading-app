/**
 * User settings, kept in the app_meta table as one JSON value and shared
 * through a tiny subscribe/notify store (React reads it with useSettings).
 */
import { useSyncExternalStore } from 'react';
import type { Db } from '../storage';

export type ThemeSetting = 'auto' | 'light' | 'sepia' | 'dark';
export type Theme = Exclude<ThemeSetting, 'auto'>;

export interface Settings {
  theme: ThemeSetting;
  turnMode: 'curl' | 'slide' | 'none';
  layout: 'auto' | 'single' | 'spread';
  libraryView: 'grid' | 'list';
  librarySort: 'lastOpened' | 'title' | 'added';
  libraryFilter: 'all' | 'pdf' | 'epub';
  /** How pages move: turned sideways, swiped up one at a time, or scrolled freely. */
  flow: 'turn' | 'swipe' | 'scroll';
  /** Show only the part of the page with content, so the text is bigger. */
  trimMargins: boolean;
  /** Text of EPUBs (PDF pages are fixed). */
  fontFamily: 'literata' | 'geist';
  fontSize: number;
  lineSpacing: 'tight' | 'normal' | 'loose';
  textMargins: 'narrow' | 'normal' | 'wide';
  /** Show measured numbers (frames, drawing time, memory) over the page. */
  debug: boolean;
}

const DEFAULTS: Settings = {
  theme: 'auto',
  turnMode: 'curl',
  layout: 'auto',
  libraryView: 'grid',
  librarySort: 'lastOpened',
  libraryFilter: 'all',
  trimMargins: true,
  flow: 'turn',
  fontFamily: 'literata',
  fontSize: 19,
  lineSpacing: 'normal',
  textMargins: 'normal',
  debug: false,
};

const KEY = 'settings';
let current: Settings = DEFAULTS;
let db: Db | null = null;
const listeners = new Set<() => void>();
const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

export async function loadSettings(database: Db): Promise<void> {
  db = database;
  const rows = await db.select<{ value: string }>('SELECT value FROM app_meta WHERE key = ?', [KEY]);
  if (rows[0]) {
    try {
      current = { ...DEFAULTS, ...(JSON.parse(rows[0].value) as Partial<Settings>) };
    } catch {
      current = DEFAULTS;
    }
  }
  applyTheme();
  notify();
}

export function getSettings(): Settings {
  return current;
}

export function updateSettings(patch: Partial<Settings>): void {
  current = { ...current, ...patch };
  applyTheme();
  notify();
  void db?.exec(
    `INSERT INTO app_meta (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [KEY, JSON.stringify(current), Date.now()],
  );
}

export function resolvedTheme(s: Settings = current): Theme {
  if (s.theme !== 'auto') return s.theme;
  return darkQuery?.matches ? 'dark' : 'light';
}

function applyTheme(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = resolvedTheme();
  // The phone's status bar takes the colour of the app.
  const bar = document.querySelector('meta[name="theme-color"]');
  bar?.setAttribute('content', { light: '#f7f7f5', sepia: '#f3ede1', dark: '#0f0f10' }[resolvedTheme()]);
}

darkQuery?.addEventListener('change', () => {
  applyTheme();
  notify();
});

function notify(): void {
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings);
}

/** Re-renders when the system colour scheme changes (for theme "auto"). */
export function useResolvedTheme(): Theme {
  const s = useSettings();
  useSyncExternalStore(subscribe, () => darkQuery?.matches ?? false);
  return resolvedTheme(s);
}

applyTheme();
