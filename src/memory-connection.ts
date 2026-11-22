/** The installed system teaching must match this checkout's. */
import type {Engine} from './engine/core.ts';
import {loadSystem} from './system.ts';
import {digest} from './store.ts';
export const installedTeachingMismatch='Installed system teaching differs from this checkout. Ask the administrator for a compatible source version or the private offline teaching-update procedure (docs/local-update.md); no teaching was replaced.';
/** A trusted failure identity; callers need not expose an arbitrary exception. */
export class InstalledTeachingMismatchError extends Error {
  constructor(){super(installedTeachingMismatch);}
}
export function requireCurrentTeaching(engine:Engine){
  if(engine.store.get('system')?.data.fingerprint!==digest(JSON.stringify(loadSystem())))throw new InstalledTeachingMismatchError();
}
