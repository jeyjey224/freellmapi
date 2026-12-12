import { audit } from '../audit.js';
import type { Ctx } from '../context.js';
import { detectDistress } from '../ai/safety.js';
import { CRISIS_RESOURCES } from '../../shared/instruments.js';

export function markSupportive(ctx: Ctx, userId: string, reason: string, ip?: string): void {
  ctx.db.prepare('UPDATE users SET supportive_mode=1, supportive_reason=? WHERE id=?').run(reason, userId);
  audit(ctx.db, userId, 'supportive_mode_on', { reason }, ip);
}

/** Free text from users is screened for distress; on a hit we switch to supportive mode and return crisis resources. */
export function screenText(ctx: Ctx, user: { id: string; locale: 'en' | 'de' }, text: string | undefined | null, ip?: string): { distress: boolean; resources: (typeof CRISIS_RESOURCES)['en'] | null } {
  if (text && detectDistress(text)) {
    markSupportive(ctx, user.id, 'distress_text', ip);
    return { distress: true, resources: CRISIS_RESOURCES[user.locale] };
  }
  return { distress: false, resources: null };
}
