import type {Engine} from './engine/core.ts';
import {digest,fail} from './store.ts';
export const clientCallKey=(token:string,alias:string,requestId:string)=>`client-call:${digest(`${token}\0${alias}\0${requestId}`)}`;
export const clientPendingKey=(token:string,alias:string,context:string)=>`client-pending:${digest(`${token}\0${alias}\0${context}`)}`;
/** Call inside the command's short local transaction. */
export function acknowledgeCommandOutput(e:Engine,token:string,alias:string,context:string,acknowledge:string){
  const pending=e.store.get(clientPendingKey(token,alias,context));
  const call=pending&&e.store.get(pending.data.key),packet=call?.data.packet;
  if(!packet||pending!.data.requestId!==acknowledge||packet.requestId!==acknowledge||packet.context!==context)
    fail('reading_not_acknowledged');
  call!.data.acknowledged=true;e.store.put(call!);
  e.store.db.prepare("DELETE FROM records WHERE id=?").run(pending!.id);
}
