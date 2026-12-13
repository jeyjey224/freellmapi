import type { AiGateway } from '../ai/types.js';
import { systemPrompt } from '../ai/prompts.js';
import type { Locale, Pose } from '../../shared/common.js';
import { PhotoPrecheck } from '../../shared/schemas-photo.js';
import { redact } from '../ai/safety.js';
import type { ImageInput } from '../ai/types.js';

/** Vision pre-check: pose, expression, occlusions, filter suspicion, face/person boxes. */
export async function visionPrecheck(ai: AiGateway, image: ImageInput, kind: 'face' | 'body' | 'progress', expectedPose: Pose | undefined, locale: Locale): Promise<PhotoPrecheck> {
  const r = await ai.vision({
    system: systemPrompt('You are a photo-quality inspector for a facial-analysis and personal-styling product. You do NOT judge attractiveness here; you only report capture conditions factually.', locale, 'Report boxes as fractions (0-1) of image width/height with x,y at the top-left corner. If there is no face use faceDetected=false, facesCount=0, pose "none", faceBox null.'),
    prompt: `Inspect this ${kind === 'body' ? 'full-body' : 'portrait'} photo.${expectedPose ? ` The user was asked for pose: ${expectedPose}.` : ''}
Report: how many faces, the pose actually shown (front, left-profile, right-profile, three-quarter-left, three-quarter-right, full-body, other, none), estimated yaw (0 = facing camera, negative = turned to the photo's left) and pitch in degrees, expression, any occlusions (glasses, hat, hair-over-face, hand, mask, harsh-shadow), whether a beauty/AR filter or heavy retouching is suspected (smoothing, reshaped jaw/eyes, glow) with the visible evidence, the face box and (for body photos) the whole-person box, and the lighting. Keep notes short.`,
    images: [image],
    schema: PhotoPrecheck,
    schemaName: 'photo_precheck',
    locale,
    samples: 1,
    temperature: 0,
  });
  // The notes and filter evidence are shown to the user, so they pass the same output filter as every other AI text.
  return redact(r.data).value;
}
