import {type Store,fail} from './store.ts';

export const readHalfLifeDays=30;
export type ReadingScope='mine'|'memoir';
export type ReadingAudience={scope:'mine';account:string}|{scope:'memoir'};
const wholeMemoir:ReadingAudience={scope:'memoir'};

/** Apply the same authenticated population before grouping credits, selecting
 * a start time, choosing a sample, or expanding its delivered page set. */
export function sessionFilter(alias:'s'|'local',audience:ReadingAudience){
  return `${alias}.kind='session' AND ${alias}.memoir=$memoir
    AND json_extract(${alias}.data,'$.role')='external' AND json_extract(${alias}.data,'$.task') IS NULL
    ${audience.scope==='mine'?`AND ${alias}.actor=$account`:''}`;
}
export function sessionBindings(memoir:string,audience:ReadingAudience):Record<string,string>{
  return audience.scope==='mine'?{memoir,account:audience.account}:{memoir};
}
export interface PageReadership {contexts:number|null;score:number|null;sharedContexts:number|null;sharedScore:number|null;reach:number|null;}

/** A bounded set of pages, not a context dump or a pairwise matrix. Reuse
 * delivery credits and original session-start events. The latter survives
 * rereading, unlike credits.delivered. Only local external sessions qualify.
 * Grouped sessions count once; labels alone never establish shared identity. */
export function readership(store:Store,memoir:string,pages:readonly string[],reference:string,now:string,audience:ReadingAudience=wholeMemoir){
  const ids=[...new Set([reference,...pages])];
  if(ids.length>202)fail('inspection_limit');
  const values=new Map(ids.map(id=>[id,{contexts:0,score:0,sharedContexts:0,sharedScore:0,reach:null} as PageReadership]));
  let undatedContexts=0,earliest:string|null=null,referenceScore=0;
  const query=`WITH membership AS (
    SELECT DISTINCT coalesce(json_extract(s.data,'$.readingGroup'),s.id) AS context,c.page
    FROM credits c INDEXED BY credits_page_session CROSS JOIN records s ON s.id=c.session
    WHERE c.page IN (${ids.map(()=>'?').join(',')}) AND ${sessionFilter('s',audience)}
  ) SELECT context,json_group_array(page) AS pages,
    (SELECT min(e.at) FROM records local JOIN events e ON e.subject=local.id AND e.type='session_started'
      WHERE ${sessionFilter('local',audience)}
        AND coalesce(json_extract(local.data,'$.readingGroup'),local.id)=membership.context) AS started
    FROM membership GROUP BY context`;
  for(const r of store.db.prepare(query).iterate(sessionBindings(memoir,audience),...ids)){
    const started=r.started as string|null;
    if(!started||!Number.isFinite(Date.parse(started))){undatedContexts++;continue;}
    if(!earliest||started<earliest)earliest=started;
    const weight=2**(-Math.max(0,Date.parse(now)-Date.parse(started))/(readHalfLifeDays*86400000));
    const members=JSON.parse(String(r.pages)) as string[],shared=members.includes(reference);
    if(shared)referenceScore+=weight;
    for(const page of members){const v=values.get(page)!;v.contexts!++;v.score!+=weight;
      if(shared){v.sharedContexts!++;v.sharedScore!+=weight;}}
  }
  for(const v of values.values()){
    // Missing retained dates must not masquerade as measured zero or a ranking.
    if(undatedContexts)Object.assign(v,{contexts:null,score:null,sharedContexts:null,sharedScore:null,reach:null});
    else v.reach=referenceScore>0?Math.min(1,v.sharedScore!/referenceScore):null;
  }
  return {pages:values,activity:{metric:'external_ai_contexts' as const,reference,
    decay:{kind:'exponential' as const,halfLifeDays:readHalfLifeDays},timestamp:'context_started' as const,
    asOf:now,available:undatedContexts===0,history:'retained_local_page_credits' as const,
    earliestIncludedContext:earliest,undatedContexts,referenceScore:undatedContexts?null:referenceScore,
    includesRequiredPreparation:true,rereadsCounted:false,humanPageViewsRecorded:false}};
}
