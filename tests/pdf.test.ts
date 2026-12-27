import { describe, expect, it } from 'vitest';
import { isReadable, pictureShare } from '../lib/pdf';

describe('isReadable', () => {
  it('accepts real text and refuses pages without usable text', () => {
    expect(isReadable('甲方：順路物流股份有限公司，乙方：立晴電子有限公司。總金額新台幣五萬元整。')).toBe(true);
    expect(isReadable('- 3 -')).toBe(false); // only a page number: a scan
    expect(isReadable('\uE001\uE002\uE003'.repeat(20))).toBe(false); // a font without character codes
  });
});

describe('pictureShare', () => {
  const OPS = { save: 10, restore: 11, transform: 12, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, paintImageMaskXObject: 83, paintImageXObject: 85, paintInlineImageXObject: 86 };
  const share = (...ops: [number, unknown?][]) => pictureShare({ fnArray: ops.map(o => o[0]), argsArray: ops.map(o => o[1] ?? null) }, 10_000, OPS);
  it('measures pictures through nested scaling, and tells a logo from a table', () => {
    expect(share([12, [0.5, 0, 0, 0.5, 0, 0]], [10], [12, [100, 0, 0, 100, 0, 0]], [85], [11])).toBe(0.25);
    expect(share([10], [12, [10, 0, 0, 10, 0, 0]], [85], [11], [74, [[2, 0, 0, 2, 0, 0], null]], [12, [0, 10, -10, 0, 0, 0]], [85], [75])).toBeCloseTo(0.05); // 1% logo, 4% turned picture in a form
    expect(share([10], [12, [500, 0, 0, 500, 0, 0]], [11])).toBe(0);
  });
});
