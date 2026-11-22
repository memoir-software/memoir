/** Stored operational controls, without private reasons or admission policy.
 * Observe on the caller's connection/transaction; never cache or clear them. */
import type {DatabaseSync} from 'node:sqlite';

const keys=['restore-hold','integrity-halt','development-pause'] as const;
export type OperationalHold=typeof keys[number];
export function operationalHolds(db:DatabaseSync):OperationalHold[] {
  const present=new Set(db.prepare("SELECT key FROM config WHERE key IN ('restore-hold','integrity-halt','development-pause')").all().map(r=>r.key));
  // Presence is restrictive even when the stored reason is empty or malformed.
  return keys.filter(key=>present.has(key));
}
