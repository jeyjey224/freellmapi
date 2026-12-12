import type { Comparability, PhotoKind, Pose, QualityReport } from '../../../shared/common';
import type { GeometryMetrics } from '../../../shared/schemas-photo';

export interface PhotoView { id: string; kind: PhotoKind; pose: Pose | null; width: number; height: number; createdAt: string; quality: QualityReport | null; comparability: Comparability | null; geometry: GeometryMetrics | null; meta: Record<string, unknown> }

export interface OutfitScoreView { itemIds: string[]; score: number; components: Record<string, number>; notes: string[]; flags: string[]; critique?: { verdict: string; why: string; proportionTips: string[]; fitFlags: string[]; colourNotes: string; rankAdjust: number } }
export interface SavedOutfit { id: string; itemIds: string[]; score: number; detail: { components: Record<string, number>; notes: string[]; flags: string[] }; critique: unknown; aesthetic: string | null; name: string | null; createdAt: string }

export interface TryOnView {
  id: string; status: 'verified' | 'warning' | 'withheld'; personPhotoId: string; itemIds: string[]; attempts: number; resultPhotoId: string | null;
  similarity: { headSsim: number; headHistDistance: number; headPhashDistance: number; backgroundSsim: number | null; rawHeadSsim: number; passed: boolean; reasons: string[] } | null;
  attemptLog: { attempt: number; passed: boolean; critical: boolean; reasons: string[] }[];
  verdict: { identityPreserved: Check; bodyUnaltered: Check; garmentFidelity: Check; backgroundPreserved: Check } | null;
  warning: string | null; favourite: boolean; createdAt: string;
}
interface Check { ok: boolean; confidence: number; reason: string }

export interface CollectionView { id: string; name: string; note: string | null; createdAt: string; items: { id: string; kind: 'outfit' | 'tryon' | 'item'; refId: string; note: string | null }[] }

export interface ProgressEntry { id: string; date: string; photoId: string | null; alignedPhotoId: string | null; checkin: Record<string, number> | null; note: string | null; comparability: Comparability | null; createdAt: string }
