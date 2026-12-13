import sharp from 'sharp';
import { HttpError } from '../lib/http.js';

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
export const MAX_INPUT_PIXELS = 36_000_000; // decompression-bomb guard (~6000x6000)
const MAIN_EDGE = 2048;
const THUMB_EDGE = 480;
const ALLOWED = new Set(['jpeg', 'png', 'webp']);

export interface Hardened {
  main: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  format: 'jpeg' | 'webp';
}

/**
 * Sniffs magic bytes via sharp (never trusts extension/MIME), rejects animated/huge images,
 * auto-orients, strips ALL metadata (EXIF/GPS/ICC/XMP) by re-encoding, and builds a thumbnail.
 */
export async function hardenImage(input: Buffer, opts: { alpha?: boolean; maxEdge?: number } = {}): Promise<Hardened> {
  let meta: sharp.Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).metadata();
  } catch (e) {
    const msg = String((e as Error).message);
    if (/pixel limit/i.test(msg)) throw new HttpError(413, 'image_too_large', 'The image has too many pixels. Use a photo under 36 megapixels.');
    throw new HttpError(415, 'unsupported_image', 'This file is not a readable JPEG, PNG or WebP image.');
  }
  if (!meta.format || !ALLOWED.has(meta.format)) throw new HttpError(415, 'unsupported_image', 'Only JPEG, PNG and WebP images are accepted.');
  if ((meta.pages ?? 1) > 1) throw new HttpError(415, 'unsupported_image', 'Animated images are not accepted.');
  if (!meta.width || !meta.height) throw new HttpError(415, 'unsupported_image', 'The image dimensions could not be read.');
  const oriented = meta.orientation && meta.orientation >= 5;
  const originalWidth = oriented ? meta.height : meta.width;
  const originalHeight = oriented ? meta.width : meta.height;
  const edge = opts.maxEdge ?? MAIN_EDGE;
  const pipe = () => sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).rotate();
  const alpha = Boolean(opts.alpha && meta.hasAlpha);
  const resized = pipe().resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true });
  const mainOut = alpha ? resized.webp({ quality: 90, alphaQuality: 95 }) : resized.jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:4:4' });
  const thumbPipe = pipe().resize({ width: THUMB_EDGE, height: THUMB_EDGE, fit: 'inside', withoutEnlargement: true });
  const thumbOut = alpha ? thumbPipe.webp({ quality: 80 }) : thumbPipe.jpeg({ quality: 80, mozjpeg: true });
  // No withMetadata(): sharp drops EXIF/GPS/ICC/XMP on re-encode.
  const [main, thumb] = await Promise.all([mainOut.toBuffer({ resolveWithObject: true }), thumbOut.toBuffer()]);
  return { main: main.data, thumb, width: main.info.width, height: main.info.height, originalWidth, originalHeight, format: alpha ? 'webp' : 'jpeg' };
}
