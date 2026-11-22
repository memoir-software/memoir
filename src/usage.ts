import {type Store,row,fail} from './store.ts';
import {resolveJson} from './content.ts';

/** Local page deliveries only: never disclose a downstream reader's interest upstream. */
export function recordRead(store:Store,memoir:string,page:string,session:string,internal:boolean,at:string){
 const day=at.slice(0,10),context=`read-day:${page}:${session}:${day}`;
 const first=!store.get(context);if(first)store.put(row('read-day',context,memoir,{},'',page,day));
 const id=`page-day:${page}:${day}`,r=store.get(id)??row('page-day',id,memoir,{externalReads:0,internalReads:0,externalContexts:0,internalContexts:0,edits:0},'',page,day);
 r.data[internal?'internalReads':'externalReads']++;if(first)r.data[internal?'internalContexts':'externalContexts']++;store.put(r);
}
export function recordEdit(store:Store,memoir:string,page:string,at:string){
 const day=at.slice(0,10),id=`page-day:${page}:${day}`,r=store.get(id)??row('page-day',id,memoir,{externalReads:0,internalReads:0,externalContexts:0,internalContexts:0,edits:0},'',page,day);r.data.edits++;store.put(r);
}
export function usageWindow(now:string,days=30){
 if(!Number.isSafeInteger(days)||days<1||days>90)fail('usage_window','Choose 1–90 calendar days.');
 const to=now.slice(0,10),from=new Date(Date.parse(to+'T00:00:00Z')-(days-1)*86400000).toISOString().slice(0,10);return {from,to,days};
}
export function pageUsage(store:Store,page:string,window:ReturnType<typeof usageWindow>){
 const days=store.db.prepare("SELECT state AS day,data,refs FROM records WHERE kind='page-day' AND parent=? AND state>=? AND state<=? ORDER BY state").all(page,window.from,window.to).map(r=>({day:r.day as string,...resolveJson(store.db,r)}));
 const totals={externalReads:0,internalReads:0,externalContextDays:0,internalContextDays:0,edits:0};
 for(const d of days){totals.externalReads+=d.externalReads;totals.internalReads+=d.internalReads;totals.externalContextDays+=d.externalContexts;totals.internalContextDays+=d.internalContexts;totals.edits+=d.edits;}
 return {totals,days};
}
