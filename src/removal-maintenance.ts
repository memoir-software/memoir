/** A cooperative restart guard, not proof that an existing reader has stopped. */
import {existsSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fail} from './store.ts';
export const removalMarker='memoir-removal-maintenance.json';
export function assertNoRemovalMaintenance(database:string){
  if(database!==':memory:'&&existsSync(join(dirname(database),removalMarker)))fail('removal_maintenance','Private removal is incomplete. Keep reader and processor stopped; resume the private removal command.');
}
