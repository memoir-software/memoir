/** Authenticated navigation belongs to the exact whole pages in the output. */
import {validDeliveredDoors,type DeliveredDoor} from './foreign-references.ts';
import type {RemoteReadPacket,RemoteReadRequest} from './remote-worker-api.ts';
import {fail} from './store.ts';

export function deliveredPacketDoors(packet:RemoteReadPacket,request:RemoteReadRequest):DeliveredDoor[]{
  const doors:DeliveredDoor[]=[];
  const visit=(page:any)=>{
    if(!page||typeof page!=='object'||Array.isArray(page))fail('remote_read_response');
    if(page.deliveredPreparation!==undefined)fail('remote_read_response');
    if(page.doorBindings!==undefined&&!validDeliveredDoors(page.doorBindings))fail('remote_read_response');
    if(page.status==='delivered'&&typeof page.markdown==='string')doors.push(...page.doorBindings??[]);
  };
  if(request.command==='read')visit(packet.result);
  // An aggregate alone, a search preview or withheld page supplies no identity.
  if(!validDeliveredDoors(packet.doors??[])||JSON.stringify(packet.doors??[])!==JSON.stringify(doors))fail('remote_read_response');
  return doors;
}
