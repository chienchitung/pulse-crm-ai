import { describe, expect, it } from 'vitest';
import { isReadable } from '../lib/pdf';

describe('isReadable', () => {
  it('accepts real text and refuses pages without usable text', () => {
    expect(isReadable('甲方：順路物流股份有限公司，乙方：立晴電子有限公司。總金額新台幣五萬元整。')).toBe(true);
    expect(isReadable('- 3 -')).toBe(false); // only a page number: a scan
    expect(isReadable('\uE001\uE002\uE003'.repeat(20))).toBe(false); // a font without character codes
  });
});
