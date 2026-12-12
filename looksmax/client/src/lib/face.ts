import { computeGeometry, type Pt } from '../../../shared/geometry';
import type { GeometryMetrics } from '../../../shared/schemas-photo';

/** In-browser face landmarks (MediaPipe Face Landmarker, wasm + model self-hosted). The model never sees a network; neither does the image. */
let landmarker: Promise<import('@mediapipe/tasks-vision').FaceLandmarker> | null = null;

function load() {
  landmarker ??= (async () => {
    const { FilesetResolver, FaceLandmarker } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
    return FaceLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: '/models/face_landmarker.task', delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 2 });
  })();
  landmarker.catch(() => { landmarker = null; });
  return landmarker;
}

export type GeometryOutcome = { ok: true; geometry: GeometryMetrics } | { ok: false; reason: 'no_face' | 'multiple_faces' | 'unavailable' | 'invalid' };

export async function measureFace(img: HTMLImageElement | ImageBitmap): Promise<GeometryOutcome> {
  try {
    const lm = await load();
    const res = lm.detect(img as HTMLImageElement);
    if (!res.faceLandmarks.length) return { ok: false, reason: 'no_face' };
    if (res.faceLandmarks.length > 1) return { ok: false, reason: 'multiple_faces' };
    const w = 'naturalWidth' in img ? img.naturalWidth : img.width;
    const h = 'naturalHeight' in img ? img.naturalHeight : img.height;
    const g = computeGeometry(res.faceLandmarks[0] as Pt[], { w, h });
    return g ? { ok: true, geometry: g } : { ok: false, reason: 'invalid' };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

export async function loadImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}
