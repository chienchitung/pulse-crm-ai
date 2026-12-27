import { ApiError } from './api';

export const ACCEPTED_DOCUMENTS = '.pdf,.png,.jpg,.jpeg,.bmp,application/pdf,image/png,image/jpeg,image/bmp';
/** All pictures of a document together: as base64 they have to fit in Vercel's 4.5 MB request limit. */
export const MAX_UPLOAD_BYTES = 2_900_000;
export const MAX_PDF_BYTES = 20 * 1024 * 1024;
/** At most this many pages are looked at as pictures. */
export const MAX_SCAN_PAGES = 15;

/** Base64, without the data: prefix. */
export interface Picture { mimeType: string; data: string }

export interface ParsedDocument {
  /** Empty for a scan or photo. */
  text: string;
  /** Pages that are scans or hold pictures, and photos. */
  images: Picture[];
  /** The page number of each picture, in a PDF. */
  picturePages?: number[];
  truncated: boolean;
  pages: number | null;
}

const TYPE_BY_EXT: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', bmp: 'image/bmp' };

export const documentContentType = (file: File) =>
  file.type && Object.values(TYPE_BY_EXT).includes(file.type) ? file.type : TYPE_BY_EXT[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? '';

// About 260 dpi for an A4 page: plenty to read, and a fraction of a phone photo's size.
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

export const toBase64 = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

/**
 * Reads a document in the browser. A PDF with text gives its text; scans and photos give pictures
 * of the pages, small enough to go to the AI in one request.
 */
export const readDocument = async (file: File, signal?: AbortSignal): Promise<ParsedDocument> => {
  if (documentContentType(file) !== 'application/pdf') {
    const photo = await imageWithin(file, MAX_IMAGE_SIDE, 1000, MAX_UPLOAD_BYTES);
    if (!photo) throw new ApiError('unsupported_document', 415);
    return { text: '', images: [{ mimeType: 'image/jpeg', data: await toBase64(photo) }], truncated: false, pages: null };
  }
  if (file.size > MAX_PDF_BYTES) throw new ApiError('payload_too_large', 413);
  return (await import('./pdf')).readPdf(file, MAX_UPLOAD_BYTES, signal);
};
