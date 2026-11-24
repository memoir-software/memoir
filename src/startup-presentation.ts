/** Transport-only startup announcements. Whole page blocks are never rewritten.
 * Older peers without this metadata keep their original complete response. */
export const startupPresentation=Symbol('startupPresentation');
export interface StartupPresentation {
  announcement:number;
  selections:{name:string;text:string;deferred:boolean;failed:boolean;notices:string[]}[];
  testing:boolean;
  partial:boolean;
}
export interface StartupSummary {selections:StartupPresentation['selections'];testing:boolean;partial:boolean;}
export function validStartupPresentation(value:unknown,content:unknown[]):value is StartupPresentation {
  const v=value as StartupPresentation;
  const announcement=content[0] as {type?:unknown;text?:unknown}|undefined;
  return !!v&&v.announcement===0&&announcement?.type==='text'&&typeof announcement.text==='string'&&
    typeof v.testing==='boolean'&&typeof v.partial==='boolean'&&Array.isArray(v.selections)&&v.selections.length<=32&&
    v.selections.every(s=>!!s&&typeof s.name==='string'&&typeof s.text==='string'&&typeof s.deferred==='boolean'&&typeof s.failed==='boolean'&&Array.isArray(s.notices)&&s.notices.every(n=>typeof n==='string'));
}
export function collectStartup(summary:StartupSummary,presentation:StartupPresentation,teachingOnly:boolean){
  summary.testing ||= presentation.testing;
  for(const selection of presentation.selections){
    const prior=summary.selections.findIndex(s=>s.name===selection.name);
    const next={...selection,deferred:!teachingOnly&&selection.deferred,
      notices:[...new Set([...(prior<0?[]:summary.selections[prior].notices),...selection.notices])]};
    if(prior<0)summary.selections.push(next);else summary.selections[prior]=next;
  }
  summary.partial=summary.selections.some(s=>s.failed)||presentation.partial&&presentation.selections.length===0;
}
export function deferredIndexNotice(name:string){
  return `Index deferred: read the index of ${name} before contributing there. Other memoirs use their own indexes.`;
}
export function startupOrientation(summary:StartupSummary|undefined){
  const lines:string[]=[];
  if(summary?.testing)lines.push('Development test mode is on. Follow → [[system:testing]], including the final reflection.');
  for(const selection of summary?.selections??[])lines.push(selection.text+(selection.deferred?' '+deferredIndexNotice(selection.name):''),...selection.notices);
  return {type:'text' as const,text:lines.join('\n\n')};
}
export function startupSummary(summary:StartupSummary|undefined,complete:boolean){
  return {type:'text' as const,text:complete&&!summary?.partial?'Startup complete.':'Startup partially complete. Failed selections remain unavailable; prepared memoirs remain usable.'};
}
/** Insert known applicability after the client identity, before intact pages.
 * This assembles only new/partial output; retained complete output replays as is. */
export function composeStartup(content:any[],summary:StartupSummary|undefined,complete:boolean){
  const orientation=startupOrientation(summary);
  return [...content.slice(0,1),...(orientation.text?[orientation]:[]),...content.slice(1),startupSummary(summary,complete)];
}
