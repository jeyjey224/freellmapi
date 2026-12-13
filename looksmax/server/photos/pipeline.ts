import sharp, { type Metadata } from 'sharp';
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

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Cheap pre-check so that only the three decoders we need (JPEG, PNG, WebP) ever see untrusted bytes; SVG, HEIF, TIFF and GIF loaders are never reached. */
function hasAllowedMagic(b: Buffer): boolean {
  if (b.length < 12) return false;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true;
  if (b.subarray(0, 8).equals(PNG_MAGIC)) return true;
  return b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP';
}

/**
 * Sniffs magic bytes (ours first, then sharp) (never trusts extension/MIME), rejects animated/huge images,
 * auto-orients, strips ALL metadata (EXIF/GPS/ICC/XMP) by re-encoding, and builds a thumbnail.
 */
export async function hardenImage(input: Buffer, opts: { alpha?: boolean; maxEdge?: number } = {}): Promise<Hardened> {
  if (!hasAllowedMagic(input)) throw new HttpError(415, 'unsupported_image', 'This file is not a readable JPEG, PNG or WebP image.');
  let meta: Metadata;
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
