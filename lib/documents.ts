import { ApiError, apiJson } from './api';

// Client side of the ComPDF step: the file goes to our server, which calls ComPDF with the
// key it holds and returns the document text.

export const ACCEPTED_DOCUMENTS = '.pdf,.png,.jpg,.jpeg,.bmp,application/pdf,image/png,image/jpeg,image/bmp';
/** What our server accepts. Text PDFs are read in the browser and never sent. */
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
export const MAX_PDF_BYTES = 20 * 1024 * 1024;
/** ComPDF reads this many pages of a scan (server/compdf.ts). */
export const MAX_SCAN_PAGES = 15;

export interface ParsedDocument {
  text: string;
  truncated: boolean;
  pages: number | null;
  taskId: string | null;
}

const TYPE_BY_EXT: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', bmp: 'image/bmp' };

export const documentContentType = (file: File) =>
  file.type && Object.values(TYPE_BY_EXT).includes(file.type) ? file.type : TYPE_BY_EXT[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? '';

// About 300 dpi for an A4 page: plenty for OCR, and a fraction of a phone photo's size.
const MAX_IMAGE_SIDE = 3000;

/** Re-encodes a photo as an upright JPEG of at most `maxSide` pixels and `maxBytes`; null when the browser cannot read it. */
export const imageWithin = async (file: File, maxSide: number, minSide: number, maxBytes: number): Promise<File | null> => {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bitmap) return null;
  const canvas = document.createElement('canvas');
  try {
    for (let side = maxSide; side >= minSide; side *= 0.75) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#fff'; // JPEG has no transparency
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      if (blob && blob.size <= maxBytes) return new File([blob], `${file.name.replace(/\.[^.]*$/, '')}.jpg`, { type: 'image/jpeg' });
    }
    return null;
  } finally {
    bitmap.close();
  }
};

/** Gets a chosen picture ready to upload: photos that are too large or in another format are converted. */
const prepareImage = async (file: File): Promise<File> => {
  const type = documentContentType(file);
  if (type && file.size <= MAX_UPLOAD_BYTES) return file;
  const image = type || file.type.startsWith('image/') || /\.(heic|heif|webp)$/i.test(file.name) ? await imageWithin(file, MAX_IMAGE_SIDE, 1000, MAX_UPLOAD_BYTES) : null;
  if (!image) throw new ApiError('unsupported_document', 415);
  return image;
};

export const toBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

const POLL_MS = 2500;
const GIVE_UP_MS = 3 * 60 * 1000;

const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const id = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(id); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
});

/**
 * Uploads the file, then polls until ComPDF is done. Long documents take 30-60 s, so the work runs
 * as a ComPDF async task and each request stays short. onTick reports elapsed seconds.
 */
const parseOnServer = async (file: File, opts: { signal?: AbortSignal; onTick?: (seconds: number) => void } = {}): Promise<ParsedDocument> => {
  const started = Date.now();
  const { task } = await apiJson<{ task: string }>('/api/documents/parse', {
    method: 'POST',
    body: JSON.stringify({ fileName: file.name, contentType: documentContentType(file), dataBase64: await toBase64(file) }),
    signal: opts.signal,
  });
  for (;;) {
    await wait(POLL_MS, opts.signal);
    opts.onTick?.(Math.round((Date.now() - started) / 1000));
    const r = await apiJson<{ status: 'processing' } | ({ status: 'done' } & ParsedDocument)>(
      `/api/documents/parse?task=${encodeURIComponent(task)}`, { signal: opts.signal },
    );
    if (r.status === 'done') return r;
    if (Date.now() - started > GIVE_UP_MS) throw new ApiError('compdf_timeout', 504);
  }
};

/**
 * Reads the text of a document. A PDF with text is read right here, in the browser; scans and photos
 * are made small enough and go to ComPDF.
 */
export const readDocument = async (file: File, opts: { signal?: AbortSignal; onTick?: (seconds: number) => void } = {}): Promise<ParsedDocument> => {
  if (documentContentType(file) !== 'application/pdf') return parseOnServer(await prepareImage(file), opts);
  if (file.size > MAX_PDF_BYTES) throw new ApiError('payload_too_large', 413);
  const read = await (await import('./pdf')).readPdf(file, MAX_UPLOAD_BYTES, opts.signal);
  if ('parsed' in read) return read.parsed;
  const doc = await parseOnServer(read.scan, opts);
  return { ...doc, pages: read.pages, truncated: doc.truncated || read.pages > MAX_SCAN_PAGES };
};
