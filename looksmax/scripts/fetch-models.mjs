// Re-downloads the MediaPipe Face Landmarker model (already vendored in client/public/models).
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const url = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const out = resolve(import.meta.dirname, '../client/public/models/face_landmarker.task');
const res = await fetch(url);
if (!res.ok) throw new Error(`download failed: ${res.status}`);
mkdirSync(resolve(out, '..'), { recursive: true });
writeFileSync(out, Buffer.from(await res.arrayBuffer()));
console.log('model written to', out);
