/** Offline, explicit drained-pool cutover. No conversion of historical units. */
import {DatabaseSync} from 'node:sqlite';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import type {Engine} from './engine/core.ts';
import {fail,digest,row} from './store.ts';
import {ownLocalInstance,processorLiveness} from './local-ownership.ts';
import {parseProcessingConfig,requireCallCeilings,type ProcessingConfig} from './local-processing.ts';
import {USD_BASIS} from './dollar-accounting.ts';
import {resolveJson} from './content.ts';
import {openOperatorUnit} from './unit-operator.ts';
import {requireUnitHostPlacement} from './unit-placement.ts';
import {readPrivateConfiguration} from './private-configuration.ts';
export interface DollarCutoverProposal {processing:ProcessingConfig;balances:Record<string,number>}
interface Selection {ordinary:string[];placement:{memoir:string;generation:number;placement:string;descriptor:string}}
function configuration(proposal:DollarCutoverProposal){
  if(!proposal||Object.keys(proposal).sort().join(',')!=='balances,processing')fail('accounting_cutover_config');
  const processing=parseProcessingConfig(proposal.processing);
  if(processing.accounting.kind!=='api-equivalent')fail('accounting_cutover_config');
  return processing;
}
function selection(processing:ProcessingConfig,proposal:DollarCutoverProposal,engine:Engine):Selection{
  const unit=engine.store.unit!;
  if(processing.ordinaryMemoirs!==undefined&&(processing.ordinaryMemoirs.length!==1||processing.ordinaryMemoirs[0]!==unit.memoir))fail('processing_memoir_selection');
  const ordinary=[unit.memoir];
  if(!proposal.balances||Array.isArray(proposal.balances)||Object.keys(proposal.balances).sort().join('\n')!==ordinary.join('\n'))fail('accounting_cutover_balances');
  for(const amount of Object.values(proposal.balances))if(!Number.isSafeInteger(amount)||amount<0)fail('invalid_amount');
  return {ordinary,placement:{memoir:unit.memoir,generation:unit.generation,
    placement:requireUnitHostPlacement(dirname(engine.databasePath),unit).placement.placement,descriptor:digest(JSON.stringify(unit))}};
}
function plan(db:DatabaseSync,selected:Selection,processing:ProcessingConfig,proposal:DollarCutoverProposal){
  const pools=selected.ordinary.map(memoir=>{
    const balance=proposal.balances[memoir];
    const budget=db.prepare("SELECT data,refs FROM records WHERE id=? AND kind='budget'").get(`budget:${memoir}`);
    if(!budget)fail('accounting_cutover_budget');const previous=resolveJson(db,budget);
    if(previous.accountingBasis)fail('accounting_cutover_already_priced');
    const unfinished=db.prepare("SELECT id FROM records WHERE kind='task' AND state NOT IN ('finished','failed','stopped') AND json_extract(data,'$.role')!='external' AND memoir IN (SELECT id FROM records WHERE kind='memoir' AND json_extract(data,'$.budget')=?) ORDER BY id").all(memoir).map(r=>String(r.id));
    const unknown=db.prepare("SELECT id FROM records WHERE kind='usage' AND memoir=? AND state='unknown' ORDER BY id").all(memoir).map(r=>String(r.id));
    return {memoir,previous,oldBasis:'legacy-configured-units',newBalanceMicrodollars:balance,newBalanceUSD:balance/1_000_000,unfinished,unknown};
  });
  const result={unit:USD_BASIS,processing,pools,ready:pools.every(p=>!p.unfinished.length&&!p.unknown.length),placement:selected.placement};
  return {...result,reviewToken:digest(JSON.stringify(result))};
}
export function previewDollarCutover(directory:string,proposal:DollarCutoverProposal){
  const processing=configuration(proposal);requireCallCeilings(processing.limits);
  const e=openOperatorUnit(directory,true);
  try{return e.store.snapshot(()=>({...plan(e.store.db,selection(processing,proposal,e),processing,proposal),...processorLiveness(dirname(e.databasePath))}));}finally{e.close();}
}
export function applyDollarCutover(directory:string,proposal:DollarCutoverProposal,reviewToken:string){
  const processing=configuration(proposal);requireCallCeilings(processing.limits);
  // Admit without a writable constructor or ownership-file effect first.
  const inspected=openOperatorUnit(directory,true);
  try{selection(processing,proposal,inspected);directory=dirname(inspected.databasePath);}finally{inspected.close();}
  const release=ownLocalInstance(directory,'recovery');
  try{
    const e=openOperatorUnit(directory);
    try{return e.store.transaction(()=>{
      const selected=selection(processing,proposal,e);
      const processingDigest=digest(JSON.stringify(processing));
      const previous=selected.ordinary.map(memoir=>e.store.get(`accounting-cutover:${reviewToken}:${memoir}`));
      if(previous.some(Boolean)){
        if(!previous.length||previous.some((r,i)=>!r||r.data.reviewToken!==reviewToken||r.data.newBalanceMicrodollars!==proposal.balances[selected.ordinary[i]]||
          (r.data.processingDigest!==processingDigest||JSON.stringify(r.data.placement)!==JSON.stringify(selected.placement))))fail('accounting_cutover_stale');
        // This is a receipt, not a replay of funding: later spending/top-ups stay.
        return {applied:true,alreadyApplied:true,unit:USD_BASIS,reviewToken,processing};
      }
      const preview=plan(e.store.db,selected,processing,proposal);
      if(preview.reviewToken!==reviewToken)fail('accounting_cutover_stale');
      if(!preview.ready)fail('accounting_cutover_not_drained');
      const key=`accounting-cutover:${reviewToken}`;
      for(const pool of preview.pools){
        const budget=e.store.get(`budget:${pool.memoir}`)!;
        // The full host configuration stays in private operator input, never a portable unit.
        const binding={processingDigest,placement:selected.placement};
        e.store.put(row('accounting-cutover',`${key}:${pool.memoir}`,pool.memoir,{...pool,...binding,at:e.now(),unit:USD_BASIS,reviewToken},'host'));
        budget.data.balance=pool.newBalanceMicrodollars;budget.data.accountingBasis=USD_BASIS;e.store.put(budget);
      }
      return {applied:true,unit:USD_BASIS,reviewToken,processing};
    });}finally{e.close();}
  }finally{release();}
}
export function dollarCutover(args:string[]){
  const [mode,selector,directory,file,token]=args;
  if(selector!=='--unit'||!['preview','apply'].includes(mode)||args.length!==(mode==='apply'?5:4))fail('usage','Usage: dollar-cutover.ts preview|apply --unit PRIVATE_UNIT_DIRECTORY PRIVATE_PROPOSAL.json [REVIEW_TOKEN]');
  const proposal=readPrivateConfiguration(resolve(file));
  return mode==='preview'?previewDollarCutover(directory,proposal):applyDollarCutover(directory,proposal,token);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)console.log(JSON.stringify(dollarCutover(process.argv.slice(2)),null,2));
