import {digest,fail,type Store} from './store.ts';
import type {Held} from './engine/unsent.ts';
import {resolveJson} from './content.ts';

/** A message's first sentence, bounded for one menu line. */
export function messageTitle(information:unknown,max=80){
  const line=String(information??'').split('\n').map(l=>l.replace(/^[\s#>*_-]+|[*`]+/g,'').replace(/\s+/g,' ').trim()).find(Boolean)??'';
  const first=line.match(/^.+?[.?!](?=\s|$)/)?.[0]??line,sentence=first.length<20?line:first;
  if(!sentence)return 'Message';
  if(sentence.length<=max)return sentence;
  const cut=sentence.slice(0,max-1),space=cut.lastIndexOf(' ');
  return `${(space>max/2?cut.slice(0,space):cut).replace(/[\s,;:]+$/,'')}…`;
}

/** The account's inbox: unprocessed messages delivered to it, oldest first,
 * and its held batches (Requests: Automatic idle sending).
 * Execution notices stay with failure_notices. */
export function inbox(store:Store,account:string,memoir:string,after=0,limit=20){
  const a=store.get(account);
  if(a?.kind!=='account'||a.state!=='active'||a.memoir!==memoir)fail('unavailable');
  if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>100)fail('inspection_limit');
  // A delivered message stays unprocessed until its recipient marks it done.
  const where=`kind='message' AND memoir=? AND state='pending' AND json_extract(data,'$.recipient')=? AND json_extract(data,'$.kind')='message'`;
  const count=Number(store.db.prepare(`SELECT count(*) AS n FROM records WHERE ${where}`).get(memoir,account)!.n);
  const rows=store.db.prepare(`SELECT rowid AS cursor,id,data,refs FROM records WHERE ${where} AND rowid>? ORDER BY rowid LIMIT ?`).all(memoir,account,after,limit+1)
    .map(r=>{const d=resolveJson(store.db,r);return {cursor:r.cursor,id:r.id,sender:d.sender??null,task:d.task??null,information:typeof d.information==='string'?[...d.information].slice(0,2000).join(''):d.information??null};});
  return {
    messages:{count,items:rows.slice(0,limit).map(r=>({id:String(r.id),title:messageTitle(r.information),cursor:Number(r.cursor),
      ...(r.sender?{from:String(r.sender)}:{}),...(r.task?{task:String(r.task)}:{})})),next:rows.length>limit?Number(rows[limit-1].cursor):null},
    held:heldBatches(store,account),
    help:'sys_inbox'};
}
/** The account's held batches: unsent items kept for the person to send or
 * discard, and the last few the person resolved, from any connection, so one
 * that vanished from the list leaves a trace (#713). */
export function heldBatches(store:Store,account:string){
  const held=store.list<Held>('held',{actor:account,state:'pending'});
  const resolved=store.db.prepare(`SELECT id FROM records WHERE kind='held' AND actor=? AND state IN ('sent','discarded')
    AND json_extract(data,'$.resolved') IS NOT NULL ORDER BY json_extract(data,'$.resolved') DESC LIMIT 3`).all(account).map(r=>store.get<Held>(String(r.id))!);
  return {count:held.length,items:held.slice(0,20).map(u=>({held:u.id,frozen:u.data.frozen,
    items:u.data.items.map(m=>({item:m.item,kind:m.kind,text:m.text})),sources:u.data.sources.map(x=>({source:x.source,title:x.title,characters:x.content.length})),
    ...(u.data.refusal?{refusal:u.data.refusal.code}:{})})),
    ...(resolved.length?{resolved:resolved.map(u=>({held:u.id,status:u.state as 'sent'|'discarded',at:u.data.resolved!,
      ...(u.state==='sent'?{batches:((u.data.result as any)?.batches??[]).map((b:{batch:string})=>b.batch)}:{})}))}:{})};
}
export function inboxForCredential(store:Store,credential:string,after=0,limit=20){
  return store.snapshot(()=>{const c=store.get(digest(credential)),a=c?.kind==='credential'&&c.state==='active'?store.get(c.data.account):undefined;
    if(a?.kind!=='account'||a.state!=='active')fail('unavailable');
    return inbox(store,a.id,a.memoir,after,limit);
  });
}
/** Read only the message addressed to this active account, not its sender's
 * task. Reading leaves handling state unchanged, including after handling. */
export function messageForAccount(store:Store,account:string,memoir:string,message:string){
  return store.snapshot(()=>{
    const a=store.get(account),m=store.get(message);
    if(a?.kind!=='account'||a.state!=='active'||a.memoir!==memoir||
      m?.kind!=='message'||m.memoir!==memoir||m.data.recipient!==account||
      m.data.kind!=='message'||!['pending','done'].includes(m.state)||typeof m.data.information!=='string')fail('unavailable');
    // content is verbatim through both name and handle presentation.
    return {message:m.id,status:m.state,...(m.data.sender?{from:String(m.data.sender)}:{}),content:m.data.information};
  });
}
/** One startup sentence each for what waits in the inbox, or nothing. A
 * helper's startup (indexes:false) omits held batches: only the person can
 * send or discard them, and the person's own context is told (#526). */
export function inboxStatus(box:ReturnType<typeof inbox>,helper=false){
  return [
    ...(box.messages.count?[`This account has ${box.messages.count} unprocessed message(s). Mention this briefly; read them when the person chooses (system:inbox).`]:[]),
    ...(box.held.count&&!helper?[heldStatus(box.held)]:[]),
  ].join(' ');
}
/** Names each held batch and the exact call, so the person's say-so needs no lookup. */
function heldStatus(held:ReturnType<typeof heldBatches>){
  const shown=held.items.slice(0,3),first=shown[0].held,more=held.count>shown.length?`, and ${held.count-shown.length} more`:'';
  const list=shown.map(h=>h.items.length?`${h.held} (${h.items.length} item${h.items.length===1?'':'s'})`:
    `${h.held} (sources only)`).join(', ');
  const discard='`held({discard:"'+first+'"})`';
  const actions=shown[0].items.length?'`held({send:"'+first+'"})` or '+discard:discard;
  return `This account has held batch${held.count===1?'':'es'} ${list}${more}: private material awaiting the person's decision. Tell the person what ${held.count===1?'it holds':'they hold'} (\`held()\` lists the items). Only on their say-so, call ${actions}; \`send\` cannot reach them. See system:inbox.`;
}
