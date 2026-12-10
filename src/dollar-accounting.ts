/** API-equivalent USD, never the subscription invoice. Pi normalizes cached
 * input into disjoint buckets; output already includes reasoning tokens. */
import type {AssistantMessage,Model,Api} from '@earendil-works/pi-ai';
import {fail} from './store.ts';
import type {AttemptFact} from './inference-attempt.ts';
export const USD_BASIS='api-equivalent-usd-v1';
export interface Rates {input:number;output:number;cacheRead:number;cacheWrite:number}
export interface Price {
  provider:string;api:string;model:string;source:string;asOf:string;
  /** Integer microdollars per million tokens. */
  rates:Rates;
  longContext?:{aboveInputTokens:number;rates:Rates};
}
export interface DollarAccounting {kind:'api-equivalent';unknownUsageMicrodollars:number;prices:Price[]}
export interface ChargeEvidence {
  basis:'api-equivalent-usage-v1'|'api-equivalent-unknown-estimate-v1'|'api-equivalent-pending-v1'|'api-equivalent-unresolved-v1'|'api-equivalent-subscription-unknown-zero-v1'|'not-dispatched-v1';
  unit:typeof USD_BASIS;price:Price;unknownUsageMicrodollars:number;
  configuredModel:string;provider:string;api:string;observedModel?:string;observedServiceTier?:string;
  usage?:Rates;longContext?:boolean;
}
const natural=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>=0;
const fields=(v:any,required:string[],optional:string[]=[])=>v&&typeof v==='object'&&!Array.isArray(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>required.includes(k)||optional.includes(k));
const rateValid=(v:Rates)=>fields(v,['input','output','cacheRead','cacheWrite'])&&Object.values(v).every(natural)&&v.input>0&&v.output>0;
export function validDollarAccounting(c:DollarAccounting):boolean {
  return !!(fields(c,['kind','unknownUsageMicrodollars','prices'])&&c.kind==='api-equivalent'&&natural(c.unknownUsageMicrodollars)&&c.unknownUsageMicrodollars>0&&Array.isArray(c.prices)&&c.prices.length>0&&c.prices.every(p=>
    fields(p,['provider','api','model','source','asOf','rates'],['longContext'])&&[p.provider,p.model].every(s=>typeof s==='string'&&s.length>0)&&
    ['openai-responses','openai-codex-responses','anthropic-messages'].includes(p.api)&&typeof p.source==='string'&&/^https:\/\//.test(p.source)&&/^\d{4}-\d{2}-\d{2}$/.test(p.asOf)&&rateValid(p.rates)&&
    (!p.longContext||(fields(p.longContext,['aboveInputTokens','rates'])&&natural(p.longContext.aboveInputTokens)&&rateValid(p.longContext.rates))))&&
    new Set(c.prices.map(p=>JSON.stringify([p.provider,p.api,p.model]))).size===c.prices.length);
}
const micros=(counts:Rates,rates:Rates)=>{
  const numerator=Object.keys(counts).reduce((n,k)=>n+BigInt(counts[k as keyof Rates])*BigInt(rates[k as keyof Rates]),0n);
  const amount=(numerator+999_999n)/1_000_000n;
  if(amount>BigInt(Number.MAX_SAFE_INTEGER))fail('accounting_overflow');return Number(amount);
};
export function priceFor(config:DollarAccounting,model:Model<Api>):Price {
  const p=config.prices.find(p=>p.provider===model.provider&&p.api===model.api&&p.model===model.id);
  if(!p)fail('accounting_price_missing',`No explicit API-equivalent USD price for ${model.provider}/${model.id}/${model.api}.`);
  return structuredClone(p);
}
export function pendingCharge(config:DollarAccounting,model:Model<Api>):ChargeEvidence {
  return {basis:'api-equivalent-pending-v1',unit:USD_BASIS,price:priceFor(config,model),unknownUsageMicrodollars:config.unknownUsageMicrodollars,configuredModel:model.id,provider:model.provider,api:model.api};
}
/** Reserve at the highest Standard token rate, including long input.
 * Conservative admission only; settled cost uses observed usage at Standard rates.
 * Use model.maxTokens: the subscription adapter strips the requested output cap. */
export function dollarReservation(e:ChargeEvidence,contextCeiling:number,responseReserve:number):number {
  const rates=[e.price.rates,...(e.price.longContext?[e.price.longContext.rates]:[])];
  const input=Math.max(...rates.flatMap(r=>[r.input,r.cacheRead,r.cacheWrite])),output=Math.max(...rates.map(r=>r.output));
  return Math.max(e.unknownUsageMicrodollars,micros({input:contextCeiling,output:responseReserve,cacheRead:0,cacheWrite:0},{input,output,cacheRead:0,cacheWrite:0}));
}
export function dollarCharge(pending:ChargeEvidence,message:AssistantMessage,facts:AttemptFact[]):{amount:number|null;accounting:ChargeEvidence} {
  const terminal=facts.findLast(f=>f.type==='terminal');
  const accounting={...pending};
  if(terminal?.type==='terminal'){
    if(terminal.model)accounting.observedModel=terminal.model;
    if(terminal.serviceTier)accounting.observedServiceTier=terminal.serviceTier;
  }
  const failed=['error','aborted'].includes(message.stopReason);
  if(!terminal?.usagePresent){
    if(failed)return {amount:pending.unknownUsageMicrodollars,accounting:{...accounting,basis:'api-equivalent-unknown-estimate-v1'}};
    return {amount:null,accounting:{...accounting,basis:'api-equivalent-unresolved-v1'}};
  }
  // Never price a different resolved identity with the configured model's rate.
  if(terminal.model&&terminal.model!==pending.configuredModel)return {amount:null,accounting:{...accounting,basis:'api-equivalent-unresolved-v1'}};
  if(!terminal.usage)return {amount:null,accounting:{...accounting,basis:'api-equivalent-unresolved-v1'}};
  const {input,output,cacheRead,cacheWrite}=terminal.usage;
  const usage={input,output,cacheRead,cacheWrite};
  if(!Object.values(usage).every(natural))return {amount:null,accounting:{...accounting,basis:'api-equivalent-unresolved-v1'}};
  // Explicit Standard API reference; observed subscription tier is provenance.
  const long=!!pending.price.longContext&&input+cacheRead+cacheWrite>pending.price.longContext.aboveInputTokens;
  const rates=long?pending.price.longContext!.rates:pending.price.rates;
  return {amount:micros(usage,rates),accounting:{...accounting,basis:'api-equivalent-usage-v1',usage,longContext:long}};
}
