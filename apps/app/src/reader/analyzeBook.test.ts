import { describe, expect, it } from 'vitest';
import type { Block } from '../core-bridge/generated/Block';
import { tocFromHeadings } from './analyzeBook';

const h = (text: string, level: number, page: number): Block => ({
  id: text,
  page,
  order: page,
  kind: 'heading',
  level,
  text,
  bbox: { x: 0, y: 0, w: 1, h: 0.1 },
  parentId: null,
  start: 0,
  end: text.length,
});

describe('tocFromHeadings', () => {
  it('nests headings by level', () => {
    const toc = tocFromHeadings([h('1 Intro', 1, 0), h('1.1 Why', 2, 1), h('1.2 How', 2, 2), h('2 Method', 1, 4)]);
    expect(toc.map((t) => t.title)).toEqual(['1 Intro', '2 Method']);
    expect(toc[0]!.children.map((t) => [t.title, t.page])).toEqual([
      ['1.1 Why', 1],
      ['1.2 How', 2],
    ]);
  });
});
