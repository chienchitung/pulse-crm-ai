import { ApiError } from './api';
import { MAX_SCAN_PAGES, toBase64, type ParsedDocument, type Picture } from './documents';

// Reads a PDF in the browser, so the file itself is not uploaded and its size hardly matters.
// The PDF library is large; it is only downloaded when a PDF is opened.

const MAX_TEXT = 60_000;
const MIN_PAGE_CHARS = 30;

const open = async (file: File) => {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.min.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  // cmaps: fonts of older Chinese, Japanese and Korean files. wasm: picture formats used by scanners.
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, wasmUrl: '/pdfjs/wasm/' });
  try {
    return { pdf: await task.promise, close: () => task.destroy() };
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

const readText = async (pdf: Pdf, signal?: AbortSignal): Promise<ParsedDocument | null> => {
  const pages: string[] = [];
  let length = 0;
  for (let n = 1; n <= pdf.numPages && length <= MAX_TEXT; n++) {
    signal?.throwIfAborted();
    const page = await pdf.getPage(n);
    const { items } = await page.getTextContent();
    const text = items.map(i => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('').trim();
    page.cleanup();
    pages.push(text);
    length += text.length;
  }
  // A scan has no text, at most a stamp or a page number here and there.
  if (pages.filter(isReadable).length < pages.length / 2) return null;
  const text = pages.join('\n\n');
  return { text: text.slice(0, MAX_TEXT), truncated: text.length > MAX_TEXT || pages.length < pdf.numPages, images: [], pages: pdf.numPages };
};

/** The first pages of a scan as pictures that together stay within `maxBytes`. */
const takePictures = async (pdf: Pdf, maxBytes: number, signal?: AbortSignal): Promise<Picture[]> => {
  const count = Math.min(pdf.numPages, MAX_SCAN_PAGES);
  const budget = maxBytes / count;
  const canvas = document.createElement('canvas');
  const pages: Picture[] = [];
  for (let n = 1; n <= count; n++) {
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

/** The text of a PDF; or, for a scan, pictures of its first pages. */
export const readPdf = async (file: File, maxBytes: number, signal?: AbortSignal): Promise<ParsedDocument> => {
  const { pdf, close } = await open(file);
  try {
    return await readText(pdf, signal)
      ?? { text: '', images: await takePictures(pdf, maxBytes, signal), truncated: pdf.numPages > MAX_SCAN_PAGES, pages: pdf.numPages };
  } finally {
    void close();
  }
};
