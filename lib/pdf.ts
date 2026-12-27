import { ApiError } from './api';
import { MAX_SCAN_PAGES, toBase64, type ParsedDocument, type Picture } from './documents';

// Reads a PDF in the browser, so the file itself is not uploaded and its size hardly matters.
// The PDF library is large; it is only downloaded when a PDF is opened.

const MAX_TEXT = 60_000;
const MIN_PAGE_CHARS = 30;
/** Smaller pictures are logos and icons. */
const MIN_PICTURE_SHARE = 0.04;

const open = async (file: File) => {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.min.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  // cmaps: fonts of older Chinese, Japanese and Korean files. wasm: picture formats used by scanners.
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, wasmUrl: '/pdfjs/wasm/' });
  try {
    return { pdf: await task.promise, OPS: pdfjs.OPS as Record<string, number>, close: () => task.destroy() };
  } catch (e) {
    void task.destroy();
    const name = (e as Error).name;
    if (name === 'PasswordException') throw new ApiError('pdf_password', 422);
    if (name === 'InvalidPDFException') throw new ApiError('pdf_damaged', 422);
    throw e;
  }
};
type Pdf = Awaited<ReturnType<typeof open>>['pdf'];

/** Some fonts give no usable characters: the page looks right, but its text is nonsense. */
export const isReadable = (text: string) => {
  const chars = text.replace(/\s/g, '');
  const bad = chars.match(/[\uFFFD\uE000-\uF8FF\p{Cc}]/gu)?.length ?? 0;
  return chars.length >= MIN_PAGE_CHARS && bad / chars.length < 0.1;
};

/** How much of the page its largest picture covers, from 0 to 1. Pictures made of strips count together. */
export const pictureShare = ({ fnArray, argsArray }: { fnArray: number[]; argsArray: unknown[] }, pageArea: number, OPS: Record<string, number>): number => {
  const pictures = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  const saved: number[] = [];
  let scale = 1; // area of the unit square a picture is drawn on
  let covered = 0;
  fnArray.forEach((fn, i) => {
    const args = argsArray[i] as (number[] | null)[] | number[] | null;
    const grow = (m?: ArrayLike<number> | null) => { if (m) scale *= Math.abs(m[0] * m[3] - m[1] * m[2]); };
    if (fn === OPS.save) saved.push(scale);
    else if (fn === OPS.restore) scale = saved.pop() ?? 1;
    else if (fn === OPS.transform) grow(args as number[]);
    else if (fn === OPS.paintFormXObjectBegin) { saved.push(scale); grow(args?.[0] as number[] | null); }
    else if (fn === OPS.paintFormXObjectEnd) scale = saved.pop() ?? 1;
    else if (pictures.has(fn)) covered += scale;
  });
  return Math.min(1, covered / pageArea);
};

/** The text of every page, and which pages have to be looked at because text alone misses something. */
const readPages = async (pdf: Pdf, OPS: Record<string, number>, signal?: AbortSignal) => {
  const texts: string[] = [];
  const look: { page: number; weight: number }[] = [];
  let length = 0;
  for (let n = 1; n <= pdf.numPages && length <= MAX_TEXT; n++) {
    signal?.throwIfAborted();
    const page = await pdf.getPage(n);
    const [{ items }, operators] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
    const text = items.map(i => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('').trim();
    const { width, height } = page.getViewport({ scale: 1 });
    page.cleanup();
    const readable = isReadable(text);
    const share = pictureShare(operators, width * height, OPS);
    // A page without text is a scan, or a blank page. A page with text may still hold a table or stamp as a picture.
    if (readable ? share >= MIN_PICTURE_SHARE : operators.fnArray.length > 0) look.push({ page: n, weight: readable ? share : 1 });
    if (readable) { texts.push(`[Page ${n}]\n${text}`); length += text.length; }
  }
  return { text: texts.join('\n\n'), look };
};

/** Pages as pictures that together stay within `maxBytes`. */
const takePictures = async (pdf: Pdf, numbers: number[], maxBytes: number, signal?: AbortSignal): Promise<Picture[]> => {
  const budget = maxBytes / numbers.length;
  const canvas = document.createElement('canvas');
  const pages: Picture[] = [];
  for (const n of numbers) {
    signal?.throwIfAborted();
    const page = await pdf.getPage(n);
    const { width, height } = page.getViewport({ scale: 1 });
    let blob: Blob | null = null;
    // From about 200 dpi for A4 down to the least that can still be read.
    for (const side of [2300, 1900, 1600, 1300, 1000]) {
      const viewport = page.getViewport({ scale: side / Math.max(width, height) });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport, background: '#fff' }).promise;
      for (const quality of [0.75, 0.5]) {
        blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob && blob.size <= budget) break;
      }
      if (blob && blob.size <= budget) break;
    }
    page.cleanup();
    if (!blob || blob.size > budget) throw new ApiError('payload_too_large', 413);
    pages.push({ mimeType: 'image/jpeg', data: await toBase64(blob) });
  }
  return pages;
};

/** The text of a PDF, and pictures of the pages that are scans or hold pictures. */
export const readPdf = async (file: File, maxBytes: number, signal?: AbortSignal): Promise<ParsedDocument> => {
  const { pdf, OPS, close } = await open(file);
  try {
    const { text, look } = await readPages(pdf, OPS, signal);
    // With too many, scanned pages go first, then those with the largest pictures.
    const picturePages = [...look].sort((a, b) => b.weight - a.weight || a.page - b.page).slice(0, MAX_SCAN_PAGES).map(l => l.page).sort((a, b) => a - b);
    const images = await takePictures(pdf, picturePages, maxBytes, signal);
    return { text: text.slice(0, MAX_TEXT), images, picturePages, truncated: text.length > MAX_TEXT || look.length > MAX_SCAN_PAGES, pages: pdf.numPages };
  } finally {
    void close();
  }
};
