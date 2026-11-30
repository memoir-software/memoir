/** Wire compatibility is the API series; teaching hashes identify actual text. */
export interface CommandContract {api:'0.4';teaching:string;version?:string|null;}
export function validContract(value:unknown,exact=false):value is CommandContract {
  const v=value as CommandContract;
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&(!exact||Object.keys(v).every(k=>['api','teaching','version'].includes(k)))&&v.api==='0.4'&&typeof v.teaching==='string'&&/^[a-f0-9]{64}$/.test(v.teaching)&&
    (v.version===undefined||v.version===null||typeof v.version==='string'&&v.version.length<=64&&/^v?0\.4\.\d+$/.test(v.version));
}
export function compatible(a:unknown,b:unknown){return validContract(a)&&validContract(b)&&a.api===b.api;}
/** Unknown/development versions rank below numbered releases, never by hash. */
export function releaseRank(c:CommandContract){const patch=/^v?0\.4\.(\d+)$/.exec(c.version??'')?.[1];return patch&&Number.isSafeInteger(Number(patch))?Number(patch):-1;}

export interface CommandInput {command:string;context?:string;arguments?:Record<string,unknown>;}
/** Reads may write credits/evidence receipts, but need no retained response.
 * Supplied mutation fields and unknown commands conservatively retain recovery.
 * read_with_preparation is deliberately absent: repeated, it would skip the
 * required pages it already credited and deliver only its target. */
const repeatableReads=new Set(['archives','read','preparation','find','page_history','history_read','passage_history','publication_read','task_history','task_history_event','source_locate','source_passage','source_read','source_read_part','source_reference',
  'help','status','failure_notices','sent','wait','memoirs','structure','page_view','reading_sample','editorial_view','inbox','message_read','monitor','editor_status','editor_inbox','editor_explore','editor_page_usage','editor_activity']);
export function repeatableRead(input:CommandInput){
  const args=input.arguments??{};
  return repeatableReads.has(input.command)||input.command==='unsent'&&!Object.hasOwn(args,'remove')||input.command==='held'&&!Object.hasOwn(args,'send')&&!Object.hasOwn(args,'discard');
}

/** A held wait only observes a batch: it credits no reading and the server
 * retains no response for it. After a failed one a client has nothing to
 * recover, and a fifty-second hold retried under an ordinary call's shorter
 * deadline could never finish. */
export function heldObservation(input:CommandInput){return input.command==='wait';}

/** Maximum whole-page delivery advertised by the Memoir tool. */
export const pageHeadroom=200_000;

export const remoteReadCommands=new Set(['archives','read','preparation','find','page_history','history_read','passage_history','publication_read',
  'source_locate','source_passage','source_read','source_read_part','source_reference']);
