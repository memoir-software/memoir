import type { Message } from '@earendil-works/pi-ai';
import { fail } from './store.ts';
export const messageAllowance=(message:Message)=>Buffer.byteLength(JSON.stringify(message),'utf8')+128;

/** Admission allowance, not measured usage or a provider-enforced response cap.
 * Anchor to the last provider total and conservatively charge new transcript
 * material by UTF-8 bytes. No characters-per-token ratio, truncation or pruning.
 * The framing allowance covers message wrappers; opaque prior reasoning remains
 * in the actual-usage anchor instead of being counted as base64 text again.
 */
export class ContextAdmission {
  private anchor: string[] = [];
  private measuredTokens = 0;
  readonly ceiling:number;
  readonly responseReserve:number;
  readonly deliveryLimit:number;

  constructor(ceiling: number, responseReserve: number) {
    if (!Number.isSafeInteger(ceiling) || ceiling <= 0 ||
        !Number.isSafeInteger(responseReserve) || responseReserve < 1 || responseReserve >= ceiling) {
      fail('run_limits');
    }
    this.ceiling=ceiling;this.responseReserve=responseReserve;
    // One result may consume at most half the 60%-to-100% closing runway.
    this.deliveryLimit=Math.floor(ceiling*.2);
  }

  private encoded(messages: Message[]) {
    const encoded = messages.map(message => JSON.stringify(message));
    if (this.anchor.some((message, index) => message !== encoded[index])) fail('context_integrity');
    return encoded;
  }

  inspect(messages: Message[]) {
    const encoded = this.encoded(messages);
    const added = encoded.slice(this.anchor.length);
    const newMaterialAllowance = added.reduce((sum, message) => sum + Buffer.byteLength(message, 'utf8') + 128, 0);
    const inputAllowance = this.measuredTokens + newMaterialAllowance;
    return {
      method: 'provider-total-plus-new-utf8-bytes' as const,
      measuredTokens: this.measuredTokens, newMaterialAllowance, inputAllowance,
      responseReserve: this.responseReserve, ceiling: this.ceiling,
      admitted: inputAllowance + this.responseReserve < this.ceiling
    };
  }

  delivery(messages:Message[],message:Message,notices:Message[]=[],endsSession=false,controlAllowance=1024,remainingResponses=2) {
    const resultAllowance=messageAllowance(message);
    const projected=this.inspect([...messages,message,...notices]);
    // Preserve a response to choose a closing action, its following response,
    // and a bounded notice/refusal. A final ordinary-scribe test reflection needs
    // only the following response selecting handoff; terminal receipts need none.
    // This is admission headroom, not a promise
    // that arbitrary closing work will fit or that the provider obeys maxTokens.
    const closingReserve=endsSession?0:remainingResponses*this.responseReserve+controlAllowance;
    const reason=resultAllowance>this.deliveryLimit?'delivery_too_large':
      projected.inputAllowance+closingReserve>=this.ceiling?'context_delivery_full':null;
    return {reason,resultAllowance,deliveryLimit:this.deliveryLimit,
      inputAllowance:projected.inputAllowance,closingReserve,ceiling:this.ceiling};
  }

  observe(messages: Message[], totalTokens: number) {
    if (!Number.isSafeInteger(totalTokens) || totalTokens <= 0) fail('context_usage_unknown');
    this.anchor = this.encoded(messages);
    this.measuredTokens = totalTokens;
  }
}

/** Content-free reason for a refused admission, safe for failure notices and
 * task status: counts and the rule only, never transcript text. */
export type AdmissionRefusal={code:'context_admission';measuredTokens:number;newMaterialAllowance:number;
  inputAllowance:number;responseReserve:number;ceiling:number;shortfall:number;rule:string;change:string};
export function admissionRefusal(detail:unknown):AdmissionRefusal|undefined {
  const d=detail as Record<string,unknown>|null,keys=['measuredTokens','newMaterialAllowance','inputAllowance','responseReserve','ceiling'] as const;
  if(!d||typeof d!=='object'||d.admitted!==false||!keys.every(k=>Number.isSafeInteger(d[k])))return undefined;
  const [measuredTokens,newMaterialAllowance,inputAllowance,responseReserve,ceiling]=keys.map(k=>d[k] as number);
  return {code:'context_admission',measuredTokens,newMaterialAllowance,inputAllowance,responseReserve,ceiling,
    shortfall:inputAllowance+responseReserve-ceiling+1,rule:'inputAllowance + responseReserve < ceiling',
    change:'Refused before inference. An administrator can raise contextCeiling within every worker model\'s supported capacity or reduce required preparation. A corrected setting does not revive this task.'};
}
