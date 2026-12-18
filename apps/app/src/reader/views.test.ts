import { describe, expect, it } from 'vitest';
import { autoLayout, nextViewStart, previousViewStart, viewLabel, viewPages, viewStart } from './views';

describe('views', () => {
  it('pairs pages in spreads and keeps single pages alone', () => {
    expect(viewStart(5, 'spread')).toBe(4);
    expect(viewStart(5, 'single')).toBe(5);
    expect(viewPages(4, 'spread', 10)).toEqual([4, 5]);
    expect(viewPages(8, 'spread', 9)).toEqual([8, null]);
  });

  it('steps between views and stops at the ends', () => {
    expect(nextViewStart(4, 'spread', 10)).toBe(6);
    expect(nextViewStart(8, 'spread', 10)).toBeNull();
    expect(nextViewStart(8, 'single', 10)).toBe(9);
    expect(previousViewStart(0, 'single')).toBeNull();
    expect(previousViewStart(2, 'spread')).toBe(0);
  });

  it('labels views for people (1-based)', () => {
    expect(viewLabel(0, 'single', 40)).toBe('1 / 40');
    expect(viewLabel(10, 'spread', 40)).toBe('11–12 / 40');
    expect(viewLabel(38, 'spread', 39)).toBe('39 / 39');
  });

  it('chooses two pages only on wide screens', () => {
    const a4 = 595 / 842;
    expect(autoLayout(390, 844, a4, 100)).toBe('single'); // phone portrait
    expect(autoLayout(844, 390, a4, 100)).toBe('spread'); // phone landscape
    expect(autoLayout(1440, 900, a4, 100)).toBe('spread'); // laptop
    expect(autoLayout(1440, 900, a4, 1)).toBe('single'); // one-page document
    expect(autoLayout(800, 1000, a4, 100)).toBe('single'); // tablet portrait
  });
});
