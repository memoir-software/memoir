/** Everything an AI sends into Memoir is a message (Requests: Messages,
 * UnsentItems and Sending). Every message has one base; each kind adds its own
 * rules here. Sending batches the scribe kinds and delivers the others. */
import {row,id,fail,type RecordRow} from '../store.ts';
import {unansweredMemoryLimit,ownAccount} from '../refusals.ts';
import {dogfoodStatus,recordFeedback} from '../test-feedback.ts';
import {type Engine,type Context,internal} from './core.ts';
import type {Batch} from './batches.ts';

export type MessageKind='report'|'message'|'feedback';
export const messageKinds:MessageKind[]=['report','message','feedback'];
/** A relevant page as checked when its item was added: the page, its revision
 * then and the spelling its recipient reads it by. */
/** `draft`: an internal context's own new page, resolved when sent (#707). */
export interface RelevantPage {page:string;revision:string;name:string;draft?:true;}
/** The common base: the author's context, account and destination memoir are
 * the unsent items' own; each item adds its kind, text and relevant pages. A
 * message from the editor, or the owner acting as editor, may name the
 * account `to` receive it instead of its default: the editor for the owner,
 * the owner for the editor. */
/** `sources`: the numbers of this context's sources a report item's sender
 * named as its support. A named source travels with the item's batch even
 * when an earlier send already took it (Requests: Sources stay with their items).
 * `own`: its sender declared that the item rests on no original, only on its
 * own account (Requests: Every contribution says what it rests on). */
export interface Message {item:number;kind:MessageKind;text:string;pages:RelevantPage[];added:string;to?:string;intakeRelease?:string;sources?:number[];own?:true;}
/** What a contribution rests on, as its sender states it: source numbers, or its own account alone. */
export {ownAccount};
export type Support=number[]|typeof ownAccount;
export interface MessageInput {kind:MessageKind;text:string;pages?:string[];to?:string;sources?:Support;}
/** An immutable copy of outside evidence, admitted to the memoir at send. */
export interface UnsentSource {source:number;title:string;content:string;added:string;}
/** `lastCall` is the context's latest Memoir call as this unsent items last saw it
 * (Requests: Automatic idle sending); `notice` tells that context
 * once what idle sending did with its unsent items. `sentSources` maps each
 * source number a batch of this context took to its staged record, so a later
 * item can still name it. */
export interface UnsentList {context:string;items:Message[];sources:UnsentSource[];next:{item:number;source:number};lastCall:string;notice?:string;sentSources?:Record<string,string>;}
/** Scribe kinds become batches; the batch kind names the scribe lane. */
export type BatchKind='report';

interface Kind {
  /** Whether this context may send the kind to this memoir at all. */
  allowed(e:Engine,s:RecordRow<Context>,memoir:string):boolean;
  /** The receiving account: a scribe lane for batches, or the delivered account. */
  recipient(memoir:string,message?:Message):string;
  route:'batch'|'deliver';
  /** At send, over this kind's items in one memoir's unsent items, possibly
   * none: a refusal throws before anything is sent. */
  sendCheck?(e:Engine,s:RecordRow<Context>,memoir:string,unsent:UnsentList,items:Message[]):void;
  /** Route deliver: record the message for its recipient. */
  deliver?(e:Engine,s:RecordRow<Context>,memoir:string,message:Message):void;
}
/** Whether the context holds the editor's authority over this memoir: the
 * background editor, or the owner acting as editor on its own memoir. */
export const managing=(e:Engine,s:RecordRow<Context>,memoir:string)=>e.editor.reaches(s,memoir);
/** A delivered message stays unprocessed for its recipient until handled. A
 * message needs no reply: its recipient answers, when useful, with one of its own. */
export function deliver(e:Engine,m:{memoir:string;sender:string;recipient:string;text:string;kind?:MessageKind|'developer-notice'|'lifecycle';pages?:RelevantPage[];session?:string;task?:string;fields?:Record<string,unknown>}) {
  if(!e.store.get(m.recipient))e.store.put(row('account',m.recipient,m.memoir,{name:m.recipient.split(':')[0],owner:false}));
  const record=id('msg'),kind=m.kind??'message';
  const owner=kind==='message'&&m.recipient===`editor:${m.memoir}`&&e.designatedOwner(m.memoir).id===m.sender;
  e.store.put(row('message',record,m.memoir,{kind,information:m.text,pages:m.pages??[],sources:[],reference:null,revision:1,
    sender:m.sender,recipient:m.recipient,reply:null,...(m.session?{session:m.session}:{}),...(m.task?{task:m.task}:{}),replyRequired:false,...m.fields,
    ownerAuthority:owner?{memoir:m.memoir,account:m.sender}:undefined},m.sender,m.task??'','pending'));
  e.event(m.memoir,m.sender,'private',m.task??m.session??record,'message_delivered',{message:record,kind,recipient:m.recipient});
  return record;
}
function deliverRecord(kind:MessageKind) {
  return (e:Engine,s:RecordRow<Context>,memoir:string,message:Message)=>{
    deliver(e,{memoir,kind,sender:s.actor,recipient:kinds[kind].recipient(memoir,message),text:message.text,pages:message.pages,session:s.id,
      ...(s.data.task?{task:s.data.task}:{})});
  };
}
/** A person's account in this memoir, by ID or unique name; never a role's. */
export function personAccount(e:Engine,memoir:string,to:string) {
  const people=e.store.list('account',{memoir,state:'active'}).filter(a=>!/^(memory|report|reorganization|reviewer|editor):/.test(a.id));
  const matches=people.filter(a=>a.id===to);
  const named=matches.length?matches:people.filter(a=>a.data.name===to);
  if(named.length!==1)fail('message_recipient',{to,reason:named.length?'Several accounts have that name; use the account ID.':'This memoir has no account by that ID or name.'});
  return named[0].id;
}
/** Who receives an added item: an account only for a message from the
 * editor, or the owner acting as editor. Each role's default is its
 * counterpart: the owner's message goes to the editor, the background
 * editor's to the designated owner; `to` names another account. */
export function addressee(e:Engine,s:RecordRow<Context>,memoir:string,kind:MessageKind,to?:string) {
  if(to===undefined)return kind==='message'&&s.data.role==='editor'?e.designatedOwner(memoir).id:undefined;
  if(kind!=='message'||e.memoir(memoir).data.kind!=='ordinary'||!managing(e,s,memoir))fail('message_recipient',{to,reason:'Only the editor, or the owner acting as editor, messages accounts.'});
  return personAccount(e,memoir,to);
}
/** The recipient marks a delivered message handled; reading it is not handling it. */
export function messageDone(e:Engine,account:string,message:string) {
  return e.store.transaction(()=>{
    const m=e.store.get(message);
    if(m?.kind!=='message'||m.data.recipient!==account||!['pending','done'].includes(m.state)||m.data.kind!=='message')fail('unavailable');
    if(m.state==='pending'){m.state='done';m.data.done=e.now();e.store.put(m);e.event(m.memoir,account,'private',m.id,'message_done',{message:m.id});}
    return {message:m.id,status:'done'};
  });
}
/** An account's reports in this memoir still awaiting their reply:
 * queued, processing or paused alike. */
function unansweredMemory(e:Engine,account:string,memoir:string):number {
  return Number(e.store.db.prepare(`SELECT COUNT(*) AS n FROM records INDEXED BY records_actor WHERE kind='batch' AND actor=? AND state='pending'
    AND memoir=?`).get(account,memoir)!.n);
}
export const kinds:Record<MessageKind,Kind>={
  report:{
    // A scribe reports only into its assigned memoir; the editor's authority
    // also reaches its private editor memory.
    allowed:(e,s,memoir)=>memoir===s.memoir||managing(e,s,memoir),
    recipient:memoir=>`report:${memoir}`,route:'batch',
    sendCheck:(e,s,memoir,_unsent,items)=>{if(items.length&&!internal(s.data.role)&&unansweredMemory(e,s.actor,memoir)>=unansweredMemoryLimit)fail('bulk_import_unsupported');},
  },
  message:{
    // Only the owner messages the editor, and only the editor, or the owner
    // acting as editor, messages accounts: the editor's default is the
    // owner, and `to` names another. Everyone else escalates
    // through a report and its editorial issues, then the
    // owner if needed.
    allowed:(e,s,memoir)=>e.memoir(memoir).data.kind==='ordinary'&&managing(e,s,memoir),
    recipient:(memoir,m)=>m?.to??`editor:${memoir}`,route:'deliver',deliver:deliverRecord('message'),
  },
  feedback:{
    allowed:(e,s)=>dogfoodStatus(e,s.id).enabled,
    recipient:()=>'developers',route:'deliver',
    // item is the durable, monotonically increasing per-session/destination admission number; sending never resets it.
    deliver:(e,s,memoir,m)=>{recordFeedback(e,s,m.text,{key:JSON.stringify([memoir,m.item,m.added]),at:m.added,intakeRelease:m.intakeRelease});},
  },
};
