import { ApiError } from './api';
import { MAX_SCAN_PAGES, type ParsedDocument } from './documents';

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
  return { text: text.slice(0, MAX_TEXT), truncated: text.length > MAX_TEXT || pages.length < pdf.numPages, pages: pdf.numPages, taskId: null };
};

/** A PDF with one JPEG per page. */
export const pdfOfPictures = (pages: { jpeg: Uint8Array; width: number; height: number; pxWidth: number; pxHeight: number }[]): Blob => {
  const parts: BlobPart[] = [];
  const offsets: number[] = [];
  let size = 0;
  const add = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? new TextEncoder().encode(part) : part;
    parts.push(bytes as BlobPart);
    size += bytes.length;
  };
  const object = (n: number, ...content: (string | Uint8Array)[]) => { offsets[n] = size; add(`${n} 0 obj\n`); content.forEach(add); add('\nendobj\n'); };
  add('%PDF-1.4\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3;
    const draw = `q ${p.width.toFixed(2)} 0 0 ${p.height.toFixed(2)} 0 0 cm /I Do Q`;
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.width.toFixed(2)} ${p.height.toFixed(2)}] /Contents ${n + 1} 0 R /Resources << /XObject << /I ${n + 2} 0 R >> >> >>`);
    object(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    object(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.pxWidth} /Height ${p.pxHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream');
  });
  const xref = size;
  add(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
};

/** The first pages of a scan as smaller pictures that together stay within `maxBytes`. */
const shrinkScan = async (pdf: Pdf, name: string, maxBytes: number, signal?: AbortSignal): Promise<File> => {
  const count = Math.min(pdf.numPages, MAX_SCAN_PAGES);
  const budget = (maxBytes - 20_000) / count;
  const canvas = document.createElement('canvas');
  const pages: Parameters<typeof pdfOfPictures>[0] = [];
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
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width, height, pxWidth: canvas.width, pxHeight: canvas.height });
  }
  return new File([pdfOfPictures(pages)], name, { type: 'application/pdf' });
};

/** The text of a PDF; or, for a scan, a file small enough to send to ComPDF. */
export const readPdf = async (file: File, maxUpload: number, signal?: AbortSignal): Promise<{ parsed: ParsedDocument } | { scan: File; pages: number }> => {
  const { pdf, close } = await open(file);
  try {
    const parsed = await readText(pdf, signal);
    if (parsed) return { parsed };
    return { scan: file.size <= maxUpload ? file : await shrinkScan(pdf, file.name, maxUpload, signal), pages: pdf.numPages };
  } finally {
    void close();
  }
};
