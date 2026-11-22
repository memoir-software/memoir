/** Explicit host-private developer feedback and provider-resource authority.
 * This is separate from a content-free catalog and is never a unit Store. */
import {Store} from './store.ts';
export const hostRecordKinds=['resource','dogfood-context','dogfood-session','developer-feedback','feedback-delivery','ownership-recovery','teaching-update','availability-recovery','incident'] as const;
export class HostState extends Store {
  readonly resourceListeners=new Set<()=>void>();
  constructor(path:string){super(path);
    for(const action of ['INSERT','UPDATE'])this.db.exec(`CREATE TRIGGER IF NOT EXISTS host_records_${action} BEFORE ${action} ON records
      WHEN NEW.memoir<>'' OR NEW.kind NOT IN (${hostRecordKinds.map(kind=>`'${kind}'`).join(',')})
      BEGIN SELECT RAISE(ABORT,'host_private_ownership'); END;`);
  }
  notifyResources(){for(const listener of this.resourceListeners)listener();}
}
