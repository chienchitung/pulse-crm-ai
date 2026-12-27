import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { isReadable, pdfOfPictures } from '../lib/pdf';

describe('isReadable', () => {
  it('accepts real text and refuses pages without usable text', () => {
    expect(isReadable('甲方：順路物流股份有限公司，乙方：立晴電子有限公司。總金額新台幣五萬元整。')).toBe(true);
    expect(isReadable('- 3 -')).toBe(false); // only a page number: a scan
    expect(isReadable('\uE001\uE002\uE003'.repeat(20))).toBe(false); // a font without character codes
  });
});

describe('pdfOfPictures', () => {
  it('is a valid PDF with the right pages and sizes', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const blob = pdfOfPictures([
      { jpeg, width: 595.28, height: 841.89, pxWidth: 1, pxHeight: 1 },
      { jpeg, width: 841.89, height: 595.28, pxWidth: 1, pxHeight: 1 },
    ]);
    const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), stopAtErrors: true });
    const pdf = await task.promise;
    expect(pdf.numPages).toBe(2);
    const { width, height } = (await pdf.getPage(2)).getViewport({ scale: 1 });
    expect([Math.round(width), Math.round(height)]).toEqual([842, 595]);
    await task.destroy();
  });
});
