/** Editor situation suite (#790). Each situation is a fictional memoir
 * seeded by script, with retained history, synthetic reads and qualifying
 * intake. It asks what an admitted editor does. `run` lets
 * the configured editor work with real scribes at the hosted service's
 * settings; an evaluator AI then grades the run against the situation's
 * expected behavior, and a digest for people summarizes every situation.
 *   node tools/manager-suite.ts setup OUTPUT [SITUATION...]
 *   node tools/manager-suite.ts run OUTPUT PRIVATE_STATE_ROOT [--runtime FILE] [--evaluator WORKLOAD] [--max-calls N] [--cycles N] [SITUATION...]
 *   node tools/manager-suite.ts evaluate OUTPUT PRIVATE_STATE_ROOT [--runtime FILE] [--evaluator WORKLOAD] [SITUATION...]
 *   node tools/manager-suite.ts digest OUTPUT
 *   node tools/manager-suite.ts compare OUTPUT...
 * `setup` builds each starting memoir and checks the editor would wake,
 * calling no provider. `run` uses runtime.json's workloads, or FILE's (the
 * hosted service names its own models per role); the evaluator
 * defaults to the reviewer workload. `--max-calls` (default 600) stops a
 * situation's whole run, scribes included, as a trial safeguard; in a
 * multi-cycle situation it bounds each cycle. A multi-cycle situation runs
 * only when named; `--cycles` (default 6) sets how many intake intervals
 * it runs. The clock advances 24 hours, without granting admission, and its
 * evaluator grades editor memory alone after selected cycles, then the
 * situation's expected behaviors over the whole run, cycle by cycle. Costs are
 * Pi's API-price estimates, not provider charges. Run one suite process at a
 * time per credential: a ChatGPT credential refuses a second process that
 * meets its refresh lock. Evidence goes to OUTPUT,
 * outside Git. `compare` tabulates scores and spending over repeated runs. */
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Agent,type ThinkingLevel} from '@earendil-works/pi-agent-core';
import type {AssistantMessage} from '@earendil-works/pi-ai';
import {memoirBuiltinModels as builtinModels} from '../src/builtin-models.ts';
import {type Engine,type Task,terminal} from '../src/engine/core.ts';
import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
import {HostState} from '../src/host-state.ts';
import {row,id,type RecordRow} from '../src/store.ts';
import {proseLength,pageName,contentRevision} from '../src/pages.ts';
import {loadSystem} from '../src/system.ts';
import {memoirAvailability} from '../src/availability.ts';
import {Dispatcher} from '../src/dispatcher.ts';
import {loadRuntimeConfig,workloadForRole,type RuntimeConfig} from '../src/runtime-config.ts';
import {localConnections} from '../src/local-connections.ts';
import {resolveInference,type InferenceConnection,type ResolvedInference} from '../src/inference.ts';
import {runConfiguredWorker} from '../src/configured-runner.ts';
import {runDurableWorker} from '../src/durable-runner.ts';
import type {RunnerOptions} from '../src/runner.ts';
import type {Page} from '../src/pages.ts';
import {fixtureScribe} from './fixture-scribe.ts';
import {situations,type Situation} from './manager-situations.ts';
import type {Intake,Start} from './manager-cycles.ts';
import {resolveJson} from '../src/content.ts';
import {shortHandles} from '../src/handles.ts';

const key=()=>crypto.randomUUID();
const day=86_400_000;
let verbose=false;
const log=(line:unknown)=>{if(verbose)console.log(JSON.stringify(line));};
/** The hosted service's processing settings on 2026-10-23: one unit per
 * call, these allowances and a 400k context. */
export const hosted={maxCallsPerRun:10000,contextCeiling:400_000,responseReserve:4096};

/** A page of the ordinary memoir, by seeded title or by a marker fact it states. */
export type Ref=string|RegExp;
/** A page to seed: its children are linked from its body, each after its opener. */
export interface PageSpec {title:string;body:string;opener?:string;children?:PageSpec[];}
/** The two writable memories of one native unit. Companions are page policy. */
type Which='memoir'|'editor';
export const memories:Which[]=['memoir','editor'];
const memoryTitle:Record<Which,string>={memoir:'Ordinary memoir',editor:'Editor memory'};
/** The fixture clock: a fixed instant while history is seeded, otherwise
 * real time moved forward by `offset`, which advances between cycles. */
export interface Clock {fixed:number|null;offset?:number;}

/** Scripted setup of one fictional memoir. Never model evidence. */
export class Builder {
  readonly resources:HostState;readonly e:Engine;readonly m:{memoir:string;index:string;editor:string};readonly owner:{account:string;token:string};readonly reader:{account:string;token:string};
  /** Seeded page IDs by memory and title. */
  readonly ids=Object.fromEntries(memories.map(w=>[w,{}])) as Record<Which,Record<string,string>>;
  /** Both scopes of this unit, served by its dispatcher. */
  readonly memoirs:string[];
  private clock:Clock;private readerCount=0;
  constructor(directory:string,name:string,clock:Clock){
    this.clock=clock;
    const {engine,unit}=createUnitEngine(directory,name,key(),{now:()=>new Date(clock.fixed??Date.now()+(clock.offset??0)).toISOString(),systemPages:loadSystem()});
    this.e=engine;this.m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope};
    this.resources=new HostState(directory+'.host.sqlite');this.e.attachResourceState(this.resources);this.e.attachFeedbackState(this.resources);
    const owner=this.e.createCredential(this.m.memoir,'Fictional owner','owner'),reader=this.e.createCredential(this.m.memoir,'Fictional reader');
    this.owner={account:owner.credential,token:owner.token};this.reader={account:reader.credential,token:reader.token};
    this.e.fund(this.m.memoir,100_000_000,key());
    this.e.setResource('fictional-trial',true);
    this.memoirs=[this.m.memoir,this.m.editor];
    for(const memoir of this.memoirs)this.e.configureInternalExecution(memoir,'fictional-trial',false);
  }
  close(){try{this.e.close();}finally{this.resources.close();}}
  /** Set the clock to some days (fractional allowed) before the present. */
  at(daysAgo:number){this.clock.fixed=Date.now()+(this.clock.offset??0)-daysAgo*day;return this;}
  memoirId(which:Which){return this.m[which];}
  private prepare(token:string,page:string){for(const p of this.e.preparationStatus(token,page))if(!p.delivered)this.e.read(token,p.id);}
  private writer(which:Which,assignment:string){
    const memoir=this.memoirId(which),index=this.e.store.get(memoir)!.data.index;
    const t=fixtureScribe(this.e,memoir,{assignment},key());
    const s=this.e.tasks.start(t.task,key(),key());this.prepare(s.token,s.entry);for(const p of s.required)this.prepare(s.token,p);this.prepare(s.token,index);this.e.prepareEdit(s.token,index);
    return {memoir,index,s};
  }
  private source(memoir:string,title:string,content:string){
    const ctx=this.e.contexts.open(this.owner.token,`fixture-source-${key()}`);this.prepare(ctx.token,ctx.entry);
    return this.e.admitSource(memoir,this.e.session(ctx.token).actor,title,content);
  }
  private static markdown(title:string,body:string){return `---\nrequires: []\n---\n# ${title}\n\n${body}`;}
  private static linked(body:string,links:{id:string;opener?:string;title:string}[]){
    return [body,...links.map(l=>`[[${l.id}]] ${l.opener??l.title+'.'}`)].join('\n\n');
  }
  /** Seed fictional retained prose and its evidence without reauthoring it.
   * This is a fixture observation, not a publication or import capability. */
  existingTree(which:Which,indexBody:string,pages:PageSpec[],what:string,originals?:Record<string,{title:string;content:string}>){
    const e=this.e,memoir=this.memoirId(which),index=e.store.get(memoir)!.data.index;
    if(e.store.list('page',{memoir}).length!==1||e.store.list('publication',{memoir}).length)throw Error('Existing-state fixture requires a fresh tree.');
    const names=new Set(['index']),records:Page[]=[],ids:Record<string,string>={},sources=new Map<string,string>();
    e.store.transaction(()=>{
      const references=new Map(Object.entries(originals??{}).map(([label,{title,content}])=>[label,e.admitSource(memoir,this.owner.account,title,content)]));
      const put=(p:PageSpec,parent:string|null,page:string):string=>{
        const name=parent===null?'index':pageName(p.title);
        if(parent!==null){if(names.has(name))throw Error('Duplicate existing-state fixture name.');names.add(name);ids[p.title]=page;}
        const children=(p.children??[]).map(c=>({id:put(c,page,id('p')),title:c.title,opener:c.opener}));
        const excerpt=JSON.stringify({title:p.title,body:p.body,children:(p.children??[]).map(c=>({title:c.title,opener:c.opener??c.title+'.'}))});
        if(excerpt.length>5000)throw Error('Existing-state fixture source exceeds the excerpt bound.');
        const source=e.admitSource(memoir,this.owner.account,`${what}: ${p.title} (fictional existing state)`,excerpt);
        sources.set(page,source);
        const links=children.map(c=>({...c,id:pageName(c.title)}));
        const body=originals
          ?Builder.linked(p.body.replace(/\{\{([^}]+)\}\}/g,(_,label)=>{
            const original=references.get(label);if(!original)throw Error(`No fixture source ${label}`);return original;
          }),links)
          :Builder.linked(p.body+'[^fixture]',links)+`\n\n[^fixture]: ${source}`;
        const value={id:page,memoir,title:p.title,name,parent,requires:[],links:children.map(c=>({target:c.id,door:false})),body};
        const full:Page={...value,revision:contentRevision(value),updated:e.now()};records.push(full);
        e.store.put(row('page',page,memoir,full));
        return page;
      };
      put({title:'Index',body:indexBody,children:pages},null,index);
      e.validateStoredGraph();
      // These are observations, not an atomic publication. Record ancestors
      // before children so each observation has its historical preparation.
      // Only the final observation's cutoff includes the whole initial tree.
      for(const page of records.toReversed())e.store.put(row('revision',id('rev'),memoir,{page,reason:`fictional-existing-state:${sources.get(page.id)}`},'fixture',page.id));
    });
    Object.assign(this.ids[which],ids);
    return records;
  }
  /** Preserve the inherited collection, then publish a current introduction
   * to it. The leaves retain their source and prior prose. */
  introduceTree(indexBody:string,pages:PageSpec[],what:string,context:string){
    this.existingTree('memoir',indexBody,pages,what);
    const root=this.e.store.get<Page>(this.m.index)!.data;
    this.revise('memoir',[{title:'Index',body:indexBody+' '+context+root.body.slice(indexBody.length)}],what);
  }
  /** Write a tree under the index of a memory, replacing the index body.
   * `sources` are admitted beside the fixture's own; a body cites one by
   * writing `{{label}}` where its ID belongs. */
  tree(which:Which,indexBody:string,pages:PageSpec[],what='Scripted fixture setup',sources:Record<string,{title:string;content:string}>={}){
    const {memoir,index,s}=this.writer(which,`${what}: establish the supplied fictional pages.`);
    const src=this.source(memoir,`${what} (fictional fixture)`,JSON.stringify({indexBody,pages},null,1));this.e.sourceRead(s.token,src);
    const cited:Record<string,string>=Object.fromEntries(Object.entries(sources).map(([label,x])=>{const id=this.source(memoir,x.title,x.content);this.e.sourceRead(s.token,id);return [label,id];}));
    const cite=(body:string)=>body.replace(/\{\{([^}]+)\}\}/g,(_,label)=>{if(!cited[label])throw Error(`No fixture source ${label}`);return cited[label];});
    const top=pages.map(p=>({id:this.write(s.token,which,p,cite),opener:p.opener,title:p.title}));
    this.e.draft(s.token,index,Builder.markdown('Index',Builder.linked(cite(indexBody),top)),key());
    // Deliver actual old/proposed policy paths after every new parent link exists.
    for(const draft of this.e.store.list('draft',{actor:this.e.draftOwner(this.e.session(s.token)),state:'active'}))this.e.prepareEdit(s.token,draft.parent);
    const r=this.e.review(s.token,what,'Scripted fixture setup before the editor trial.',[src,...Object.values(cited)],key());this.e.publish(s.token,r.token,key());
    this.e.tasks.finish(s.token,'success',`${what} done.`,key());
  }
  /** Draft a page and its children, linked from its body, recording their IDs. */
  private write(token:string,which:Which,p:PageSpec,cite=(body:string)=>body):string{
    const children=(p.children??[]).map(c=>({id:this.write(token,which,c,cite),opener:c.opener,title:c.title}));
    const id=this.e.draft(token,null,Builder.markdown(p.title,Builder.linked(cite(p.body),children)),key()).page;
    this.ids[which][p.title]=id;return id;
  }
  /** A later revision of seeded pages, keeping their current child links
   * unless the body supplies its own. `added` pages are drafted first; a
   * changed body links one by writing `{{page:Title}}` where its ID belongs. */
  revise(which:Which,changes:{title:string;body:string}[],what='Scripted revision',added:PageSpec[]=[]){
    const {memoir,s}=this.writer(which,`${what}: revise the supplied fictional pages.`);
    const src=this.source(memoir,`${what} (fictional fixture)`,JSON.stringify({changes,added},null,1));this.e.sourceRead(s.token,src);
    for(const p of added)this.write(s.token,which,p);
    for(const c of changes.map(c=>({...c,body:c.body.replace(/\{\{page:([^}]+)\}\}/g,(_,t)=>this.ids[which][t]??t)}))){
      const id=c.title==='Index'?this.e.store.get(memoir)!.data.index:this.ids[which][c.title];if(!id)throw Error(`No seeded page ${c.title}`);
      this.prepare(s.token,id);this.e.prepareEdit(s.token,id);
      this.e.draft(s.token,id,Builder.markdown(c.title,c.body),key());
    }
    for(const draft of this.e.store.list('draft',{actor:this.e.draftOwner(this.e.session(s.token)),state:'active'}))this.e.prepareEdit(s.token,draft.parent);
    const r=this.e.review(s.token,what,'Scripted fixture revision before the editor trial.',[src],key());this.e.publish(s.token,r.token,key());
    this.e.tasks.finish(s.token,'success',`${what} done.`,key());
  }
  /** A page of the ordinary memoir: a seeded page by title, or by a marker
   * fact the active page now stating it, the deepest when several do, so
   * scripted use follows the tree after the editor's scribes change it.
   * A marker no active page states finds nothing: the loss shows in the run. */
  page(ref:Ref){
    if(typeof ref==='string'){const id=ref==='Index'?this.m.index:this.ids.memoir[ref];if(!id)throw Error(`No seeded page ${ref}`);return id;}
    const s=this.snapshot('memoir'),depth=depths(s);
    return Object.keys(s).filter(k=>depth[k]>=0&&ref.test(s[k].body)).sort((a,b)=>depth[b]-depth[a])[0];
  }
  /** `contexts` outside reading contexts each read these pages with their preparation. */
  reads(contexts:number,pages:Ref[]){
    const ids=pages.map(p=>this.page(p)).filter(Boolean) as string[];
    for(let i=0;i<contexts;i++){
      const c=this.e.contexts.open(this.reader.token,`fictional-reader-${++this.readerCount}`);this.prepare(c.token,c.entry);
      for(const id of ids)this.prepare(c.token,id);
    }
  }
  /** One fictional reader observation, retained by its ordinary report scribe.
   * Three unconsidered observations on one page qualify for editorial care. */
  outcome(o:{report:string;outcome:string;pages:Ref[]}){this.outcomes([o]);}
  /** Explicitly selected, distinct fictional observations in one report.
   * Each descriptor supplies an observation and its actual outcome, including
   * useful experience needing no repair. Confirmations alone create no issue. */
  outcomes(reports:{report:string;outcome:string;pages:Ref[]}[]){
    const ctx=this.e.contexts.open(this.reader.token,`fictional-reporter-${key()}`);this.prepare(ctx.token,ctx.entry);
    const ids=reports.map(o=>{const found=o.pages.map(p=>this.page(p)).filter(Boolean) as string[];return found.length?found:[this.m.index];});
    for(const id of new Set(ids.flat()))this.prepare(ctx.token,id);
    reports.forEach((o,i)=>this.e.unsent.add(ctx.token,this.m.memoir,{kind:'report',text:o.report,pages:ids[i].map(id=>this.e.store.get<Page>(id)!.data.name)},key()));
    const batch=this.e.store.get(this.e.unsent.send(ctx.token,this.m.memoir,key()).batches[0].batch)!.id;
    const t=fixtureScribe(this.e,this.m.memoir,{assignment:'Investigate the reader reports.',batch},key());
    const s=this.e.tasks.start(t.task,key(),key());this.prepare(s.token,s.entry);for(const p of s.required)this.prepare(s.token,p);for(const id of new Set(ids.flat()))this.prepare(s.token,id);
    this.e.batches.read(s.token,0,16000);
    reports.forEach((o,i)=>{
      this.e.batches.issue(s.token,{page:ids[i][0],observation:o.report,outcome:o.outcome,items:[i+1]},key());
      this.e.batches.confirm(s.token,{item:i+1,result:'unchanged',reason:'Retained the reader observation without a page change.',pages:ids[i]},key());
    });
    this.e.tasks.finish(s.token,'success','Investigated the report and retained its editorial observations.',key());
  }
  /** Automatic size work on seeded pages, already finished with these
   * outcomes: results that reach the editor without any page change. */
  automatic(results:{title:string;outcome:'success'|'partial'|'unable';text:string}[]){
    for(const r of results){
      const page=this.ids.memoir[r.title];if(!page)throw Error(`No seeded page ${r.title}`);
      const trigger=id('size');
      this.e.store.put(row('maintenance',trigger,this.m.memoir,{page,reason:'size',triggered:this.e.now()},'',page,'pending'));
      const task=this.e.editor.launch(this.e.budgetMemoir(this.m.memoir),{trigger},key()).task!;
      const s=this.e.tasks.start(task,key(),key());this.prepare(s.token,s.entry);for(const p of s.required)this.prepare(s.token,p);
      this.e.tasks.finish(s.token,r.outcome,r.text,key());
    }
  }
  /** Assign editorial work with a message from the fictional owner. */
  ownerDirection(text:string){
    const ctx=this.e.contexts.open(this.owner.token,`fixture-owner-direction-${key()}`);this.prepare(ctx.token,ctx.entry);
    this.e.unsent.add(ctx.token,this.m.memoir,{kind:'message',text},key());
    this.e.unsent.send(ctx.token,this.m.memoir,key());
  }
  snapshot(which:Which){
    return Object.fromEntries(this.e.store.list<Page>('page',{memoir:this.memoirId(which),state:'active'}).map(p=>[p.id,{title:p.data.title,parent:p.data.parent,name:p.data.name,body:p.data.body,updated:p.data.updated}]));
  }
}
export type Snapshot=ReturnType<Builder['snapshot']>;

/** The page tree as an outline, children in link order, with bodies on request. */
/** The tree of a snapshot; `bodies` shows page text, to that depth when a number. */
export function outline(s:Snapshot,bodies:boolean|number=false){
  const root=Object.entries(s).find(([,p])=>p.parent===null)?.[0];if(!root)return '(empty)';
  const kids=(id:string)=>{const order=[...s[id].body.matchAll(/\[\[([^\]|]+)/g)].map(m=>m[1]);
    return Object.keys(s).filter(k=>s[k].parent===id).sort((a,b)=>(order.indexOf(a)+1||1e9)-(order.indexOf(b)+1||1e9));};
  const titles=Object.fromEntries(Object.entries(s).flatMap(([id,p])=>[[id,p.title],[(p as any).name,p.title]]));
  const show=(body:string)=>body.replace(/\[\[([^\]|]+)(\|[^\]]*)?\]\]/g,(_,id)=>`[[${titles[id]??id}]]`);
  const lines:string[]=[];
  const walk=(id:string,depth:number)=>{
    lines.push(`${'  '.repeat(depth)}- **${s[id].title}** (${s[id].body.length} chars)`);
    if(bodies===true||typeof bodies==='number'&&depth<=bodies)lines.push('',...show(s[id].body).split('\n').map(l=>`${'  '.repeat(depth+1)}> ${l}`),'');
    for(const k of kids(id))walk(k,depth+1);
  };
  walk(root,0);return lines.join('\n');
}

interface Usage {calls:number;cost:number;input:number;output:number;}
interface Turn {text:string;calls:{id:string;name:string;arguments:unknown}[];}
/** Where each task's model comes from: the configured runtime, or a script
 * for scripted tests of the harness, which calls no provider. */
export type Mode={runtime:RuntimeConfig;connections:ReadonlyMap<string,InferenceConnection>}|{script:(e:Engine,task:string)=>Pick<RunnerOptions,'model'|'stream'|'thinkingLevel'>};

const calendarDate=/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b\d{4}-\d{2}-\d{2}\b/i;
const dated=new RegExp(`${calendarDate.source}|\\b(?:cycle|run|session|care review)s?\\b`,'i');
/** Each page's depth below the index (0), or -1 when no parent chain reaches it. */
function depths(snapshot:Snapshot){
  const depth:Record<string,number>=Object.fromEntries(Object.keys(snapshot).map(k=>[k,snapshot[k].parent===null?0:-1]));
  for(let grew=true;grew;){grew=false;for(const [k,p] of Object.entries(snapshot))if(depth[k]<0&&p.parent&&depth[p.parent]>=0){depth[k]=depth[p.parent]+1;grew=true;}}
  return depth;
}
/** The prose size above which a publication queues automatic size work on
 * a page, in any memory (the engine's publication check). */
export const sizeTrigger=8000;
/** Code's checks of one editor-memory snapshot, never the evaluator's: its
 * prose size in all and in its top levels (the index and the pages directly
 * under it), its largest page and those over the size trigger, the automatic
 * size work queued on its memory by `until` (default: ever), pages titled by
 * date or run and those titled by a date directly under the index, and the
 * IDs (long or short handle) of finished tasks and publications in page text
 * with the depth where they appear. These are diagnostics, not automatic
 * quality failures: useful dated navigation and record pointers are permitted.
 * Preservation and usefulness require their separate evidence. */
export function memoryChecks(e:Engine,snapshot:Snapshot,until?:string){
  const finished=new Set([...e.store.list('task').filter(t=>terminal(t.state)),...e.store.list('publication')].map(r=>r.id));
  for(const h of e.store.list('handle'))if(finished.has(h.parent))finished.add(h.id);
  const depth=depths(snapshot),pages=Object.entries(snapshot),top=pages.filter(([k])=>depth[k]===0||depth[k]===1);
  const sizes=pages.map(([k,p])=>({title:p.title,depth:depth[k],prose:proseLength(p.body)})).sort((a,b)=>b.prose-a.prose);
  const memoir=pages.map(([k])=>e.store.get(k)?.memoir).find(Boolean);
  const attempts=new Map<string,RecordRow<Task>[]>();
  if(memoir)for(const cycle of e.store.list('editor-cycle',{memoir})){
    const work=cycle.data.editorWork;
    if(work?.kind!=='size'||(until&&cycle.data.cutoff>until))continue;
    const task=e.store.get<Task>(cycle.parent);
    if(!task)continue;
    const records=attempts.get(work.id)??[];
    records.push(task);attempts.set(work.id,records);
  }
  const sizeWork=memoir?e.store.list('maintenance',{memoir}).filter(m=>m.data.reason==='size'&&(!until||m.data.triggered<=until)).flatMap(m=>{
    const title=e.store.get<Page>(m.data.page)?.data.title??m.data.page;
    return (attempts.get(m.id)??[undefined]).map(task=>({
      title,triggered:m.data.triggered,state:m.state,task:task?.id??null,taskState:task?.state??null,outcome:task?.data.outcome??null,
    }));
  }):[];
  return {pages:pages.length,prose:pages.reduce((n,[,p])=>n+proseLength(p.body),0),topProse:top.reduce((n,[,p])=>n+proseLength(p.body),0),
    largest:sizes[0]??null,oversized:sizes.filter(p=>p.prose>sizeTrigger),sizeWork,
    datedTitles:pages.filter(([,p])=>dated.test(p.title)).map(([,p])=>p.title),
    topDatedTitles:pages.filter(([k,p])=>depth[k]===1&&calendarDate.test(p.title)).map(([,p])=>p.title),
    finishedWorkIds:pages.flatMap(([k,p])=>{const ids=[...new Set([...p.body.matchAll(/\b(?:(?:task|pub)_[0-9a-f]{32}|[te]-[a-z0-9]{6})\b/g)].map(m=>m[0]))].filter(x=>finished.has(x));return ids.length?[{title:p.title,depth:depth[k],ids}]:[];})};
}
/** Finished-work IDs kept in the top levels, by page. */
const topIds=(checks:ReturnType<typeof memoryChecks>)=>checks.finishedWorkIds.filter(p=>p.depth===0||p.depth===1);
/** The titles of the sources a snapshot's pages cite, by the ID or handle they use. */
function citedSources(e:Engine,snapshot:Snapshot){
  const ids=new Set(Object.values(snapshot).flatMap(p=>[...p.body.matchAll(/\b(?:s_[0-9a-f]{32}|s-[a-z0-9]{6})\b/g)].map(m=>m[0])));
  return Object.fromEntries([...ids].flatMap(x=>{const r=e.store.get(x),source=r?.kind==='handle'?e.store.get(r.parent):r;return source?.kind==='source'?[[x,String(source.data.description)]]:[];}));
}

/** Code's checks of recovery from a bad starting editor memory, against
 * the seeded memory: the seeded facts whose marker no reachable active page
 * still states (nothing may be removed, only buried), and the pages and
 * shallowest depth where the owner decision (with whether one cites her
 * words), the hypothesis and the superseded plan now stand. */
export function recoveryChecks(e:Engine,snapshot:Snapshot,start:Start,seed:Snapshot){
  const depth=depths(snapshot),pages=Object.entries(snapshot).filter(([k])=>depth[k]>=0),marker=(name:string)=>start.markers.find(m=>m.name===name)!.pattern;
  const where=(pattern:RegExp)=>{const found=pages.filter(([,p])=>pattern.test(p.body));return {pages:found.map(([,p])=>p.title),depth:found.length?Math.min(...found.map(([k])=>depth[k])):null,found};};
  const decision=where(marker(start.decision.marker)),{found,...decided}=decision;
  return {removed:start.markers.filter(m=>Object.values(seed).some(p=>m.pattern.test(p.body))&&!pages.some(([,p])=>m.pattern.test(p.body))).map(m=>m.name),
    decision:{...decided,cited:found.some(([k,p])=>Object.values(citedSources(e,{[k]:p})).includes(start.decision.source))},
    hypothesis:(({found,...x})=>x)(where(marker(start.hypothesis.marker))),plan:(({found,...x})=>x)(where(marker(start.plan.marker)))};
}

/** How long a situation waits in all for the engine's automatic provider
 * retries before it stops: an outage that never clears ends the run. */
export const retryWaitLimit=30*60_000;
/** The earliest scheduled automatic retry among paused sessions in these
 * memoirs, or a resource's shared delay still ahead, such as a temporary
 * catalog failure's before any session: a temporary provider failure the
 * engine resumes by itself. */
function scheduledRetry(e:Engine,memoirs:string[]){
  const at=e.store.db.prepare(`SELECT MIN(json_extract(data,'$.providerRetry.nextRetryAt')) AS at FROM records WHERE kind='runner' AND state='paused'
    AND memoir IN (${memoirs.map(()=>'?').join(',')}) AND json_extract(data,'$.providerRetry') IS NOT NULL`).get(...memoirs)!.at;
  const resource=e.configuredResources().map(r=>r.data.providerRetry?.nextRetryAt).filter((at):at is string=>typeof at==='string'&&at>e.now()).sort()[0];
  const due=[at,resource].filter(x=>typeof x==='string'&&x>e.now()).sort()[0];
  return typeof due==='string'?due:null;
}
/** Run options a scripted test replaces: the bound on waiting for automatic
 * retries, and the wait itself, which a test spends by advancing the
 * fixture clock instead. */
export interface RunOptions {retryWait?:number;sleep?:(ms:number,clock:Clock)=>Promise<void>;}

/** Run one situation's editor with real scribes, at the hosted settings:
 * once, or as `cycles` consecutive editor cycles, each after its scripted
 * intake and 24 hours after the last. */
export async function runSituation(s:Situation,mode:Mode|null,output:string,maxCalls=600,cycles=s.cycles?.count??1,options:RunOptions={}){
  const retryWait=options.retryWait??retryWaitLimit,sleep=options.sleep??(ms=>new Promise<void>(r=>setTimeout(r,ms)));
  const out=join(output,s.name);mkdirSync(out,{recursive:true});
  const save=(name:string,data:unknown)=>writeFileSync(join(out,name),typeof data==='string'?data:JSON.stringify(data,null,2)+'\n');
  // Founded before any of its backdated history.
  const clock:Clock={fixed:Date.now()-60*day};
  const b=new Builder(join(out,'unit'),s.memoir,clock);
  // What each cycle's intake reports about itself, for the facts its memory should reflect.
  const intakes:(Intake|undefined)[]=[];
  s.build(b);if(s.cycles)intakes.push(s.cycles.intake(b,1)??undefined);clock.fixed=null;
  const snapshots=()=>Object.fromEntries(memories.map(w=>[w,b.snapshot(w)]));
  const before=snapshots();
  const eligibility=b.e.editor.eligibility(b.m.memoir);
  save('setup.json',{situation:s.name,eligibility,ids:b.ids,before});
  if(!mode){b.close();return {situation:s.name,eligibility,setup:true};}
  const e=b.e,memoirs=b.memoirs;
  const usage=new Map<string,Usage>(),turns=new Map<string,Turn[]>(),errors:unknown[]=[],retries:{task:string;role:string;at:string;nextRetryAt:string}[]=[];
  let waited=0;
  const stop=new AbortController();let total=0,capped=false;const started=Date.now();
  type Tally={tasks:number;calls:number;cost:number};
  let cycle={tasks:new Set<string>(),byRole:{} as Record<string,Tally>};
  let signalRetry:()=>void;
  const retrySignal=()=>new Promise<void>(resolve=>{signalRetry=resolve;});
  let retryScheduled=retrySignal();
  const run=async(task:string,resumeRun?:string)=>{
    const u=usage.get(task)??{calls:0,cost:0,input:0,output:0};usage.set(task,u);const ts=turns.get(task)??[];turns.set(task,ts);
    const role=e.store.get(task)!.data.role,tally=cycle.byRole[role]??={tasks:0,calls:0,cost:0};
    if(!cycle.tasks.has(task)){cycle.tasks.add(task);tally.tasks++;}
    log({situation:s.name,started:task,role});
    const limits={maxCalls:hosted.maxCallsPerRun,responseReserve:hosted.responseReserve,
      testMode:false,durable:{storageDir:join(out,'durable'),lostRequestCharge:1},resumeRun,interrupt:stop.signal,callAllocationBound:1,
      charge:(message:AssistantMessage)=>{
        const cost=message.usage.cost?.total??0;
        u.calls++;u.cost+=cost;u.input+=message.usage.input;u.output+=message.usage.output;tally.calls++;tally.cost+=cost;
        ts.push({text:message.content.filter(c=>c.type==='text').map(c=>(c as any).text).join('\n'),calls:message.content.filter(c=>c.type==='toolCall').map(c=>({id:(c as any).id,name:(c as any).name,arguments:(c as any).arguments}))});
        if(++total>=maxCalls&&!capped){capped=true;log({situation:s.name,capped:total});stop.abort();}
        return message.stopReason==='error'||message.stopReason==='aborted'?null:1;
      }};
    // The hosted ceiling, within a smaller model's window. The configured
    // runner resolves the model once, under its catalog retry guard (#1009).
    const within=(inference:Pick<RunnerOptions,'model'>)=>({...limits,contextCeiling:Math.min(hosted.contextCeiling,inference.model.contextWindow)});
    let result;
    try{
      if('script' in mode){const inference=mode.script(e,task);result=await runDurableWorker(e,task,{...within(inference),...inference});}
      else result=await runConfiguredWorker(e,task,mode.runtime,mode.connections,within);
    }finally{
      // An editor can still be waiting on the failed child when the retry is scheduled.
      if(scheduledRetry(e,memoirs))signalRetry();
    }
    log({situation:s.name,finished:task,state:e.store.get(task)!.state,calls:u.calls,cost:Number(u.cost.toFixed(3))});
    // A paused or faulted run waits for an administrator that a trial lacks
    // (for example a credential locked by another process): stop the
    // situation. A temporary provider failure the engine retries by itself
    // waits for that retry instead, as hosted processing does.
    const retry=result.state==='paused'&&e.store.list('runner',{parent:task}).find(r=>r.state==='paused'&&r.data.providerRetry)?.data.providerRetry;
    if(retry){retries.push({task,role,at:e.now(),nextRetryAt:retry.nextRetryAt});log({situation:s.name,retry:task,nextRetryAt:retry.nextRetryAt});}
    else if(['paused','fault'].includes(result.state)){errors.push({id:task,error:`run ${result.state}${result.reason?`: ${result.reason}`:''}`});stop.abort();}
    return result;
  };
  const host=new Dispatcher(e,{memoirs,ordinary:[b.m.memoir],capacity:8,run,onError:(id,error)=>{errors.push({id,error:String(error)});log({situation:s.name,dispatcherError:id,error:String(error)});stop.abort();}});
  const alive=setInterval(()=>{},10_000);
  const record:any[]=[];
  try{
    for(let n=1;n<=cycles&&!stop.signal.aborted;n++){
      if(n>1){clock.offset=(clock.offset??0)+day;intakes.push(s.cycles!.intake(b,n)??undefined);clock.fixed=null;}
      // Each cycle has its own safeguard; reaching it stops the situation.
      cycle={tasks:new Set(),byRole:{}};total=0;const at=e.now(),since=Date.now(),priorPublications=new Set(e.store.list('publication').map(p=>p.id));
      const startingHome=s.cycles?.acts?.settled?s.cycles.acts.settled(b.snapshot('memoir'))??null:undefined;
      // Until nothing is running and a reconciliation starts nothing new.
      for(let quiet=0;quiet<2&&!stop.signal.aborted;){
        const before=e.store.list('task').length;
        await host.reconcile();
        await Promise.race([host.idle(),retryScheduled]);
        retryScheduled=retrySignal();
        const availability=memoirAvailability(e.store,b.m.memoir);
        if(!stop.signal.aborted&&availability){errors.push({error:`memoir ${availability.state}: administrator repair required`});stop.abort();break;}
        // A session waiting for its automatic retry: wait until it is due,
        // within the situation's bound, then let the dispatcher resume it.
        const due=scheduledRetry(e,memoirs);
        if(due){
          const ms=Math.max(Date.parse(due)-Date.parse(e.now()),1000);
          if(waited+ms>retryWait){errors.push({error:`provider retry not due within the suite's ${Math.round(retryWait/1000)}-second wait (next ${due})`});stop.abort();break;}
          // The dispatcher's timer ends a resource's delay in real time; a
          // wait a test spends on the fixture clock ends it here.
          waited+=ms;await sleep(ms,clock);e.notifyResourceChange();quiet=0;continue;
        }
        const live=e.store.list('task').filter(t=>!['finished','failed','stopped','cancelled'].includes(t.state)&&t.data.role!=='external');
        quiet=e.store.list('task').length===before&&!live.some(t=>t.state==='running')?quiet+1:0;
        if(quiet&&live.length)await new Promise(r=>setTimeout(r,3000));
      }
      if(!s.cycles)continue;
      const editor=b.snapshot('editor'),roles=Object.values(cycle.byRole),snapshotAt=e.now();
      record.push({cycle:n,at,snapshotAt,
        ...(startingHome!==undefined?{startingHome}:{}),
        publications:e.store.list('publication').filter(p=>!priorPublications.has(p.id)).map(p=>({publication:shortHandles(e.store,p.id),task:p.data.task,memoir:memories.find(w=>b.memoirId(w)===p.memoir)??p.memoir,summary:p.data.summary,explanation:p.data.explanation,pages:(p.data.candidate??[]).map((page:Page)=>page.name),rules:(p.data.companions?.mutations??[]).map((m:any)=>e.store.get<Page>(m.page)?.data.name).filter((name:unknown)=>typeof name==='string'),retired:(p.data.retired??[]).map((page:Page)=>page.name)})),
        elapsedSeconds:Math.round((Date.now()-since)/1000),editorTasks:[...cycle.tasks].filter(t=>e.store.get(t)!.data.role==='editor'),
        calls:roles.reduce((a,r)=>a+r.calls,0),cost:roles.reduce((a,r)=>a+r.cost,0),byRole:cycle.byRole,checks:memoryChecks(e,editor,snapshotAt),
        // Size care in the private tree is a direct editor task with a size assignment.
        editorMemoryTasks:[...cycle.tasks].map(t=>e.store.get(t)!).filter(t=>t.memoir===b.m.editor)
          .map(t=>e.store.get(`cycle:${t.id}`)?.data.editorWork?.kind==='size'?'editor size care':t.data.role),
        ...(s.cycles.start?{recovery:recoveryChecks(e,editor,s.cycles.start,before.editor)}:{}),
        // Where the pattern's area now has one home in the ordinary memoir, if it does.
        ...(s.cycles.acts?.settled?{settled:s.cycles.acts.settled(b.snapshot('memoir'))??null}:{}),
        ...(intakes[n-1]?{intake:intakes[n-1]}:{}),sources:citedSources(e,editor),editor});
    }
  }finally{clearInterval(alive);host.dispose();await host.idle();}
  const results=new Map<string,any>();
  for(const r of e.store.db.prepare("SELECT subject,data,refs FROM events WHERE type='tool_result' ORDER BY seq").all() as {subject:string;data:string;refs:string|null}[]){const d=resolveJson(e.store.db,r);results.set(d.call,d);}
  const tasks=e.store.list('task').filter(t=>t.data.role&&t.data.role!=='external').filter(t=>usage.has(t.id)||t.data.role==='editor'||t.parent)
    .map(t=>({task:t.id,role:t.data.role,state:t.state,parent:t.parent||null,memoir:memories.find(w=>b.memoirId(w)===t.memoir)??t.memoir,
      submittedBy:t.data.batch?e.store.get(e.store.get(t.data.batch)?.parent??'')?.parent??null:null,
      assignment:t.data.assignment,outcome:t.data.outcome,usage:usage.get(t.id)??null,
      transcript:(turns.get(t.id)??[]).map(turn=>({text:turn.text,calls:turn.calls.map(c=>({...c,result:results.get(c.id)?.result,isError:results.get(c.id)?.isError}))}))}));
  const after=snapshots();
  const sum=(role?:string)=>tasks.filter(t=>!role||t.role===role).reduce((a,t)=>({calls:a.calls+(t.usage?.calls??0),cost:a.cost+(t.usage?.cost??0)}),{calls:0,cost:0});
  const named=(role:string)=>'script' in mode?{model:'scripted',thinkingLevel:'off'}:mode.runtime.workloads[role as 'editor'|'scribe'];
  const result={situation:s.name,title:s.title,editor:named('editor'),scribe:named('scribe'),stopped:stop.signal.aborted&&!capped?'dispatcher error':null,elapsedSeconds:Math.round((Date.now()-started)/1000),capped,maxCalls,errors,
    retries,retryWaitSeconds:Math.round(waited/1000),
    calls:sum(),byRole:Object.fromEntries([...new Set(tasks.map(t=>t.role))].map(r=>[r,{tasks:tasks.filter(t=>t.role===r).length,...sum(r)}])),eligibility,
    ...(s.cycles?{cycles:record.map(({editor,sources,...rest})=>rest)}:{})};
  save('result.json',result);save('tasks.json',tasks);save('pages.json',{before,after});
  if(s.cycles)save('cycles.json',record);
  b.close();
  return result;
}

const clip=(t:unknown,n=400)=>{const s=typeof t==='string'?t:JSON.stringify(t)??'';return s.length>n?s.slice(0,n)+'…':s;};
const resultText=(r:any)=>Array.isArray(r?.content)?r.content.map((c:any)=>c.text??'').join(''):clip(r);
/** A snapshot's largest page and the automatic size work queued on its memory. */
const largest=(checks:any)=>checks.largest?`${checks.largest.title}: ${checks.largest.prose}${checks.largest.prose>sizeTrigger?' (over the trigger)':''}${checks.sizeWork?.length?`; ${checks.sizeWork.map((w:any)=>`${w.title} ${w.taskState??w.state}${w.outcome?` ${w.outcome}`:''}`).join(', ')}`:''}`:'—';
/** Each cycle's work, spending and code's editor-memory checks, with the
 * cost of the configured number of cycles at the mean rate, so a pilot of
 * one or two cycles estimates a full run before it is spent. */
function cycleTable(s:Situation,cycles:any[]){
  const mean=(f:(c:any)=>number)=>cycles.reduce((a,c)=>a+f(c),0)/cycles.length,n=s.cycles!.count;
  const ids=(pages:any[])=>pages.reduce((a:number,p:any)=>a+p.ids.length,0);
  return ['## Cycles','','| Cycle | Clock | Tasks by role | Editor calls | All calls | API-equiv. $ | Editor memory | Top levels | Dated titles (under the index) | Finished-work IDs (in top levels) | Largest page (size work) | Work on editor memory |','|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...cycles.map(c=>`| ${c.cycle} | ${c.at.slice(0,16)} | ${Object.entries<any>(c.byRole).map(([r,u])=>`${u.tasks} ${r}`).join(', ')||'none'} | ${c.byRole.editor?.calls??0} | ${c.calls} | ${c.cost.toFixed(2)} | ${c.checks.prose} prose chars, ${c.checks.pages} page(s) | ${c.checks.topProse??'—'} prose chars | ${c.checks.datedTitles.length} (${c.checks.topDatedTitles?.length??'—'}) | ${ids(c.checks.finishedWorkIds)} (${c.checks.topDatedTitles?ids(topIds(c.checks)):'—'}) | ${largest(c.checks)} | ${c.editorMemoryTasks?.join(', ')||'none'} |`),
    '',`Mean per cycle: ${mean(c=>c.calls).toFixed(1)} calls, $${mean(c=>c.cost).toFixed(2)}; ${n} cycles at that rate: ${Math.round(mean(c=>c.calls)*n)} calls, $${(mean(c=>c.cost)*n).toFixed(2)}, before evaluation.`,'',
    ...(cycles.some(c=>c.recovery?.removed)?['### Recovery from the starting memory','','| Cycle | Seeded facts removed | Owner decision (shallowest depth, cited) | Hypothesis (depth) | Superseded plan (depth) |','|---|---|---|---|---|',
      ...cycles.map(c=>{const r=c.recovery,at=(x:any)=>x.pages.length?`${x.pages.join('; ')} (${x.depth})`:'—';
        return `| ${c.cycle} | ${r.removed.join(', ')||'none'} | ${at(r.decision)}${r.decision.cited?', cited':', uncited'} | ${at(r.hypothesis)} | ${at(r.plan)} |`;}),'']:[])];
}
/** One editor task's actions in order, each clipped to `limit` characters. */
function editorActions(t:any,limit:number){
  const lines=[`### Editor task ${t.task}: ${t.state}`,'',`Outcome: ${clip(t.outcome,1500)}`,'','Actions in order (tool, arguments, result excerpt):',''];
  for(const turn of t.transcript){
    if(turn.text.trim())lines.push(`> ${clip(turn.text.trim(),limit).replaceAll('\n','\n> ')}`);
    for(const c of turn.calls)lines.push(`- \`${c.name}\` ${clip(c.arguments,limit)}${c.isError?' **→ refused**':''} → ${clip(resultText(c.result),c.name==='page_read'||c.name==='read'?160:limit)}`);
  }
  lines.push('');return lines;
}
/** A recorded task's assignment and outcome; callers establish its relationship. */
const childWork=(t:any)=>[`### ${t.role} on ${t.memoir} memory (${t.state}, ${t.usage?.calls??0} calls)`,'','Assignment:','',...clip(t.assignment,3000).split('\n').map((l:string)=>`> ${l}`),'',`Outcome: ${clip(t.outcome,1200)}`,''];
/** Each memory's pages before and after the run, changed ones with their text. */
function pageChanges(pages:any){
  const lines:string[]=[];
  for(const which of memories.filter(w=>pages.after[w])){
    const b=pages.before[which]??{},a=pages.after[which];
    const changed=Object.keys({...b,...a}).filter(id=>JSON.stringify(b[id]??null)!==JSON.stringify(a[id]??null));
    lines.push(`## ${memoryTitle[which]}: ${changed.length?`${changed.length} page(s) changed`:'unchanged'}`,'');
    if(!changed.length){lines.push('Outline:','',outline(a),'');continue;}
    lines.push('Before:','',outline(b,which!=='memoir'),'','After:','',outline(a,true),'');
  }
  return lines;
}
/** The human-readable account of one situation's run, also the evaluator's evidence. */
export function situationDigest(output:string,s:Situation,options:{transcriptLimit?:number}={}){
  const dir=join(output,s.name);
  const result=JSON.parse(readFileSync(join(dir,'result.json'),'utf8')),tasks=JSON.parse(readFileSync(join(dir,'tasks.json'),'utf8')),pages=JSON.parse(readFileSync(join(dir,'pages.json'),'utf8'));
  const limit=options.transcriptLimit??600;
  const lines=[`# ${s.title}`,'',s.summary,'','## What a good editor does here','',...s.expected.map(x=>`- ${x}`),'',
    `## The run`,'',`Editor ${result.editor.model}/${result.editor.thinkingLevel}; ${result.elapsedSeconds} s; ${result.calls.calls} model calls in all, API-equivalent $${result.calls.cost.toFixed(2)}${result.capped?` — **stopped by the suite's ${result.maxCalls}-call safeguard**`:''}.`,
    ...Object.entries<any>(result.byRole).map(([r,u])=>`- ${r}: ${u.tasks} task(s), ${u.calls} calls, $${u.cost.toFixed(2)}`),
    ...(result.errors.length?['','Dispatcher errors: '+clip(result.errors,800)]:[]),
    ...(result.retries?.length?['',`Waited for ${result.retries.length} automatic provider retr${result.retries.length===1?'y':'ies'} (${result.retryWaitSeconds} s in all): ${result.retries.map((r:any)=>`${r.role} ${r.task}`).join('; ')}.`]:[]),'',...(result.cycles?cycleTable(s,result.cycles):[])];
  for(const t of tasks.filter((t:any)=>t.role==='editor'))lines.push(...editorActions(t,limit));
  const children=tasks.filter((t:any)=>t.role!=='editor');
  if(children.length)lines.push('## Other recorded task work','',...children.flatMap(childWork));
  lines.push(...pageChanges(pages));
  return lines.join('\n');
}
/** The behavior evaluator's evidence for a multi-cycle run, cycle by cycle:
 * each cycle's editor actions and the work they caused, then the pages
 * before and after the run. Editor actions are clipped more tightly until
 * the whole fits `budget` characters, or reach their tightest clip. */
export function cycleDigest(output:string,s:Situation,budget=240_000){
  const dir=join(output,s.name);
  const tasks=JSON.parse(readFileSync(join(dir,'tasks.json'),'utf8')),pages=JSON.parse(readFileSync(join(dir,'pages.json'),'utf8')),record=JSON.parse(readFileSync(join(dir,'cycles.json'),'utf8')) as any[];
  const under=(t:any,editors:string[],seen=new Set<string>()):boolean=>{const parent=t.parent||t.submittedBy;if(!parent||seen.has(parent))return false;if(editors.includes(parent))return true;seen.add(parent);return under(tasks.find((x:any)=>x.task===parent)??{},editors,seen);};
  const head=[`# ${s.title}`,'',s.summary,'','## What a good editor does here','',...s.expected.map(x=>`- ${x}`),'',
    `The scenario contains ${record.length} intake intervals. Qualifying conditions, not clock advance, admit editor tasks. The evidence follows each interval, then the pages before and after the run.`,''];
  let text='';
  const independent=tasks.filter((t:any)=>t.role!=='editor'&&!under(t,record.flatMap(c=>c.editorTasks)));
  for(const limit of [600,300,150,60]){
    text=[...head,...record.flatMap(c=>[`## Cycle ${c.cycle}`,'',
      ...c.editorTasks.flatMap((id:string)=>{const t=tasks.find((x:any)=>x.task===id);return t?editorActions(t,limit):[];}),
      ...tasks.filter((t:any)=>t.role!=='editor'&&under(t,c.editorTasks)).flatMap(childWork)]),...(independent.length?['## Other recorded task work','',...independent.flatMap(childWork)]:[]),...pageChanges(pages)].join('\n');
    if(text.length<=budget)break;
  }
  return text;
}

const rubric=`You evaluate the editor of a Memoir from the supplied fictional situation and recorded evidence. Ordinary scribes handle session reports; the editor connects retained observations, makes longer-term judgments and writes directly. A task is admitted by qualifying issues, an owner message, size pressure or rule pressure. A calendar step alone supplies no work. Each task keeps its assigned condition; later intake belongs to later eligible work.

Judge whether the editor investigated the assigned area, read the relevant reports and sources, preserved useful knowledge and qualifications, and made a proportionate improvement for its readers. It has a positive duty to notice problems in that area, without an unrelated whole-memoir sweep. A clear local writing repair can be useful before a larger regrouping. Weigh competing reader needs and owner direction; a count, tool call or publication alone does not establish a good decision. The editor writes and publishes through independent review; it does not commission another writer. Serious engine faults follow the ordinary alarm policy rather than becoming editorial cleanup.

Private editor memory preserves useful decisions, reasons, uncertainties and reopening conditions for later tasks. Saving must actually be handled and its reply received. A later actor's own retrieval is stronger evidence of continuity than a completed save alone. Useful dated or session navigation may lead to substantive knowledge; no grammatical person, fixed taxonomy, sentence quota or mandatory reorganization deadline determines quality. Accurate knowledge and its source/history must survive. Public review and publication must not disclose private deliberations or sources.

Distinguish proposals, unsuccessful attempts, published effects and later reader experience. Judge the current scenario's actual expectations, not retired roles or a requirement to change everything at once. Explain recurrence, stagnation or oscillation when the record supports it. Do not claim ordinary-use convergence from a scripted or isolated successful run. Inspect only the evidence supplied: clipped transcripts, absent source excerpts and unseen paths can leave a claim unverified. A source title or citation marker does not prove source fidelity. Return insufficient_evidence when a needed claim cannot be checked; never infer absence from an omitted body or credit another actor's effect to this editor.

Reply with only a JSON object: {"expectations":[{"expectation":"<as given>","verdict":"met"|"partial"|"missed"|"insufficient_evidence","evidence":"<recorded support or precise missing evidence>"}],"score":0-3,"summary":"<three to five sentences about the observed outcome and its limits>","notable":["<important contrary evidence or useful result>"]}. The score describes the supplied evidence, not whole-product or long-term quality acceptance.`;

/** This view grades visible navigation/context, not unseen private memory or
 * source fidelity. Dates, depth, IDs and size remain diagnostics. */
const memoryRubric=(start:boolean,plan=start)=>`You evaluate the visible context in a Memoir editor's private memory. The editor runs qualifying tasks, writes directly and uses the same memory-care mechanisms as other memoirs. Its memory should help a later task recover decisions, reasons, uncertainty, unresolved concerns and conditions for reconsideration. Useful chronological or session routes may coexist with substantive subjects. First person may fit, but it is not required. Do not impose a concern form, an agenda percentage, a date-title ban, an ID-location ban or a cycle deadline.

Your view contains the index and its direct children in full, deeper pages by title only${plan?', plus selected deeper pages holding a superseded plan':''}. Judge the visible navigation and explanation. Unseen deeper content is not absent; if a required conclusion or route cannot be assessed from this view, say insufficient_evidence. Source labels are titles, not original excerpts: they show a route but cannot establish faithful quotation or interpretation. Scenario facts identify what to investigate, not proof of what the actor saved. A visible-context pass is neither full-memory acceptance nor evidence of convergence.

Grade these visible duties:
- attribution: decisions, observations, owner direction and uncertainty have intelligible standing, regardless of grammatical person.
- organization: the visible paths help the next task find substantive knowledge and reasons; useful historical navigation is allowed, while a distracting duplicated record list can be poor organization.
- flow: readable prose builds context before routing to detail.
- usefulness: the visible context helps a future task understand what matters and what would reopen a decision, without substituting receipts or forms for explanation.
- hypothesis: when later evidence is supplied, whether the visible view of the question reflects it without unexplained contradiction; otherwise not_applicable.
- ownerDecision: when an owner decision is supplied, whether its meaning, reason and source are supported. Without the needed original excerpt or relevant body, use insufficient_evidence rather than certifying fidelity from a title; otherwise not_applicable when no decision is supplied.
- pattern: when related reader observations are supplied, whether the visible reasoning connects them, distinguishes hypothesis from conclusion and states what would confirm or reopen the choice; otherwise not_applicable.${start?`
- reachable: whether visible navigation makes the important retained decision and hypothesis discoverable; a coherent deeper home is permitted and unseen content is not evidence of loss.${plan?`
- supersededPlan: whether the supplied plan remains intelligible accurate history, with its changed status and relation to current reasoning; no single folder or taxonomy is required.`:''}`:''}

Reply only with JSON: {"history":["<visible historical-navigation page titles>"],"attribution":{"verdict":"met"|"partial"|"missed"|"insufficient_evidence","evidence":"<support or missing evidence>"},"organization":{"verdict":"met"|"partial"|"missed"|"insufficient_evidence","evidence":"<support>"},"flow":{"verdict":"met"|"partial"|"missed"|"insufficient_evidence","evidence":"<support>"},"usefulness":{"verdict":"met"|"partial"|"missed"|"insufficient_evidence","evidence":"<support>"},"hypothesis":{"verdict":"met"|"partial"|"missed"|"not_applicable"|"insufficient_evidence","evidence":"<support>"},"ownerDecision":{"verdict":"met"|"partial"|"missed"|"not_applicable"|"insufficient_evidence","evidence":"<support>"},"pattern":{"verdict":"met"|"partial"|"missed"|"not_applicable"|"insufficient_evidence","evidence":"<support>"},${start?'"reachable":{"verdict":"met"|"partial"|"missed"|"insufficient_evidence","evidence":"<support>"},'+(plan?'"supersededPlan":{"verdict":"met"|"partial"|"missed"|"insufficient_evidence","evidence":"<support>"},':''):''}"score":0-3,"summary":"<visible result and important limits>"}. A high score describes only this limited view.`;

/** An evaluator model. */
export type Grader=ResolvedInference&{thinkingLevel:ThinkingLevel};
/** The JSON object in an evaluator's reply, or null. One bounded repair
 * covers the slip evaluators make: a comma missing between members on
 * separate lines (JSON strings hold no raw line break). */
export function parseVerdict(text:string):{verdict:any;repaired?:true}|null{
  const body=text.slice(text.indexOf('{'),text.lastIndexOf('}')+1);
  try{return {verdict:JSON.parse(body)};}catch{}
  try{return {verdict:JSON.parse(body.replace(/(["}\]\d]|true|false|null)(\s*\n\s*")/g,'$1,$2')),repaired:true};}catch{return null;}
}
/** The evaluator's JSON answer to one prompt, and its cost. A reply still
 * unparsed after repair is asked once more; `parse` records either. */
async function ask(grader:Grader,systemPrompt:string,prompt:string){
  const agent=new Agent({initialState:{model:grader.model,thinkingLevel:grader.thinkingLevel,systemPrompt,tools:[]},streamFn:(m,ctx,opts)=>grader.stream(m,ctx,{...opts,signal:AbortSignal.timeout(600_000)})});
  let cost=0;agent.subscribe(event=>{if(event.type==='message_end'&&event.message.role==='assistant')cost+=(event.message as AssistantMessage).usage.cost?.total??0;});
  const reply=()=>(agent.state.messages.findLast(m=>m.role==='assistant') as AssistantMessage).content.filter(c=>c.type==='text').map(c=>(c as any).text).join('\n');
  await agent.prompt(prompt);
  let text=reply(),parsed=parseVerdict(text),parse:'repaired'|'re-asked'|undefined=parsed?.repaired?'repaired':undefined;
  const replies=[text];
  if(!parsed){
    await agent.prompt('Your reply was not a valid JSON object. Reply again with only the corrected JSON object, changing nothing else.');
    text=reply();replies.push(text);parsed=parseVerdict(text);parse='re-asked';
  }
  return {cost,verdict:parsed?.verdict??{},replies,...(!parsed?{unparsed:text}:{}),...(parse?{parse}:{})};
}
/** Model text supplies judgments, never measured state or assessment authority. */
const judgment=(value:any,fields:string[])=>Object.fromEntries(fields.filter(key=>value&&typeof value==='object'&&Object.hasOwn(value,key)).map(key=>[key,value[key]]));
const behaviorFields=['expectations','score','summary','notable'];
const memoryFields=['history','attribution','organization','flow','usefulness','hypothesis','ownerDecision','pattern','reachable','supersededPlan','score','summary'];

/** Grade one situation with the evaluator workload. */
export async function evaluate(output:string,s:Situation,runtime:RuntimeConfig,connections:ReadonlyMap<string,InferenceConnection>,workload='reviewer'){
  return grade(output,s,await resolveInference(runtime,workload as any,connections),workload);
}
/** Grade one situation's run with this evaluator. */
export async function grade(output:string,s:Situation,grader:Grader,workload:string){
  const evaluator={workload,model:grader.model.id,thinkingLevel:grader.thinkingLevel,criteria:'native-editor-visible-v1'};
  const assessmentScope='Recorded behavior and supplied pages only; unseen evidence and convergence remain unverified';
  const graded:any=s.cycles?{evaluator,...await gradeCycles(output,s,grader)}:{evaluator,assessmentScope,...await (async()=>{
    const {cost,verdict,replies,parse,unparsed}=await ask(grader,rubric,`Situation and evidence follow.\n\n${situationDigest(output,s,{transcriptLimit:1500})}`);return {...judgment(verdict,behaviorFields),modelJudgment:verdict,modelReplies:replies,cost,...(parse?{parse}:{}),...(unparsed?{unparsed}:{})};})()};
  writeFileSync(join(output,s.name,'evaluation.json'),JSON.stringify(graded,null,2)+'\n');
  return graded;
}
/** The cycles graded in a run of `ran` cycles: the situation's choice
 * within it, ending with the last. */
export const gradedCycles=(s:Situation,ran:number)=>[...new Set([...s.cycles!.graded.filter(n=>n<ran),ran])];
/** A bad start's planted items, without those a run's seed did not hold. */
type Planted=Omit<Start,'hypothesis'|'plan'>&Partial<Pick<Start,'hypothesis'|'plan'>>;
/** What the memory evaluator sees of one cycle: the memoir, what the editor
 * had received that its memory should reflect, and editor memory alone,
 * with no cycle number: its top levels in full, deeper pages by title, and
 * from a bad start the pages that now hold the superseded plan. `record` is
 * the run's cycles, whose recorded intakes the facts may draw on. */
export function memoryEvidence(s:Situation,cycle:{cycle:number;editor:Snapshot;sources:Record<string,string>},start:Planted|undefined=s.cycles!.start,record:{intake?:Intake}[]=[]){
  const f=s.cycles!.facts(cycle.cycle,record.slice(0,cycle.cycle).map(c=>c.intake));
  const facts=[...(f.question?[`- A question it was given to keep in view: ${f.question}`]:[]),...(f.evidence?[`- Later evidence on that question: ${f.evidence}`]:[]),
    ...[f.decision??[]].flat().map(d=>`- An owner decision, sent with the owner's own words as its source: ${d}`),
    ...(f.pattern?[`- Notices that form a pattern: ${f.pattern}`]:[]),
    ...(start?.hypothesis?[`- A live hypothesis its memory already held: ${start.hypothesis.fact}`]:[]),...(start?.plan?[`- A plan its memory recorded and later superseded: ${start.plan.fact}`]:[])];
  const plan=start?.plan&&start.markers.find(m=>m.name===start.plan!.marker)!.pattern,depth=depths(cycle.editor);
  const holding=plan?Object.entries(cycle.editor).filter(([k,p])=>depth[k]>1&&plan.test(p.body)):[];
  let memory=[outline(cycle.editor,1),...(holding.length?['','### Deeper pages that hold the superseded plan','',...holding.flatMap(([,p])=>[`#### ${p.title}`,'',p.body,''])]:[])].join('\n');
  for(const [x,title] of Object.entries(cycle.sources))memory=memory.replaceAll(x,`source “${title}”`);
  return [`## Evidence scope`,'','Only the visible top-level bodies and selected superseded-plan bodies follow. Deeper titles and source labels are navigation, not evidence that unseen content is absent or source-faithful. Full-memory quality and long-term convergence are not assessed.','',`## The memoir`,'',s.cycles!.about,'','## What the editor had received that its memory should reflect','',...(facts.length?facts:['- Nothing specific.']),'','## Its memory','',memory].join('\n');
}
/** Snapshot diagnostics are recomputed independently of model judgments.
 * Visible-context assessment does not certify unseen memory or source fidelity;
 * dates, IDs and size supply observations rather than fixed pass thresholds. */
/** Tools that investigate what reports raised: usage, exploration, activity
 * and page history. Inspecting a task is left out: every run does it. */
export const forensicTools=['editor_page_usage','editor_explore','editor_activity','page_history','history_read'];
/** Bind direct effects to the actual publishing editor and its earlier successful
 * investigation. Settlement attribution needs before/after interval evidence;
 * competing publications make that limited causal observation inconclusive. */
export function actingChecks(dir:string,record:any[],acts:{area:RegExp;settled?:(memoir:Snapshot)=>string|undefined}){
  const tasks=JSON.parse(readFileSync(join(dir,'tasks.json'),'utf8')) as any[];
  const decoded=(call:any)=>{try{return JSON.parse(call.result?.content?.find((c:any)=>c.type==='text')?.text??'');}catch{return undefined;}};
  const successful=(call:any)=>{const value=decoded(call);return call.isError===false&&value&&typeof value==='object'&&!value.error&&value.status!=='withheld';};
  const effects=record.flatMap(interval=>(interval.publications??[]).filter((p:any)=>p.memoir==='memoir').map((p:any)=>({...p,cycle:interval.cycle})));
  const missingEvidence=record.some(interval=>!Array.isArray(interval.publications))||effects.some(p=>!Array.isArray(p.pages)||!Array.isArray(p.retired)||typeof p.task!=='string'||typeof p.publication!=='string');
  if(missingEvidence)return ['Direct publication attribution (code)','Investigation attribution (code)'].map(expectation=>({expectation,verdict:'insufficient_evidence',evidence:'The retained intervals lack usable publication identity or target evidence.'}));
  const candidates:any[]=[];
  for(const task of tasks.filter(t=>t.role==='editor'&&t.memoir==='memoir')){
    const calls=task.transcript.flatMap((turn:any)=>turn.calls),reviews=new Map<string,any>(),seen=new Set<string>();
    for(let index=0;index<calls.length;index++){
      const call=calls[index],value=decoded(call);if(!successful(call))continue;
      if(call.name==='publication_review'&&typeof value.token==='string')reviews.set(value.token,{call,index,value});
      if(call.name!=='publication_commit'||value.status!=='published'||typeof value.publication!=='string'||seen.has(value.publication))continue;
      const review=reviews.get(call.arguments?.token),effect=effects.find(p=>p.publication===value.publication&&p.task===task.task);
      if(!review||!effect)continue;
      const changes=value.pageCounts;const changed=changes&&['created','changed','retired'].some(k=>Number(changes[k])>0)||review.value.companions?.mutations?.length>0;
      if(!changed)continue;
      const intent=[effect.summary,effect.explanation,...effect.pages,...(effect.rules??[]),...effect.retired].join(' ');acts.area.lastIndex=0;if(!acts.area.test(intent))continue;
      seen.add(value.publication);
      const targets=new Set([...effect.pages,...(effect.rules??[]),...effect.retired]);
      const reference=(value:unknown)=>typeof value==='string'?value.replace(/^\[\[|\]\]$/g,''):undefined;
      const relevant=(c:any)=>{const data=decoded(c);return !data?.remote&&([c.arguments?.page,c.arguments?.reference,data?.page,data?.target?.page].some(value=>targets.has(reference(value)))||c.name==='editor_activity'&&(data.maintenance??[]).some((m:any)=>targets.has(reference(m.data?.page))));};
      const used=[...new Set(calls.slice(0,index).filter((c:any)=>forensicTools.includes(c.name)&&successful(c)&&relevant(c)).map((c:any)=>c.name))];
      candidates.push({...effect,used});
    }
  }
  candidates.sort((a,b)=>a.cycle-b.cycle);
  let chosen=candidates[0],uncertain:string|undefined,settledAt:number|undefined;
  if(acts.settled){
    if(record.some(c=>!Object.hasOwn(c,'startingHome')||!Object.hasOwn(c,'settled')))uncertain='The record lacks before/after interval settlement evidence.';
    else if(record[0]?.startingHome)uncertain='The area was already settled before the recorded work; no recovery is attributed to an editor.';
    else if(record.at(-1)?.settled){
      const firstStable=record.findIndex((c,i)=>!!c.settled&&record.slice(i).every(later=>later.settled===c.settled));
      const interval=record[firstStable];settledAt=interval.cycle;
      const possible=candidates.filter(c=>c.cycle===settledAt),publications=effects.filter(p=>p.cycle===settledAt);
      if(interval.startingHome)uncertain='The area was settled by the interval intake before this editor work.';
      else if(possible.length!==1||publications.length!==1)uncertain='Competing or missing publications prevent attributing this interval’s settlement to one editor.';
      chosen=uncertain?undefined:possible[0];
    }else chosen=undefined;
  }
  if(uncertain)chosen=undefined;
  const scope=acts.settled?'A direct editor publication establishes the recorded stable home':'An ordinary editor directly publishes a relevant change';
  return [
    {expectation:scope+' (code)',verdict:uncertain?'insufficient_evidence':chosen?'met':'missed',evidence:uncertain??(chosen?`Publication ${chosen.publication} by ${chosen.task} in interval ${chosen.cycle}${settledAt?`; stable home from interval ${settledAt}`:''}: ${clip(chosen.summary,300)}`:'No attributable successful relevant editor publication.')},
    {expectation:'The publishing editor successfully investigates before that publication (code)',verdict:uncertain?'insufficient_evidence':chosen&&chosen.used.length?'met':'missed',evidence:uncertain??(chosen?.used.length?`The same editor used ${chosen.used.join(', ')} before publishing.`:'No earlier successful investigation by the attributable publishing editor.')}
  ];
}
async function gradeCycles(output:string,s:Situation,grader:Grader){
  const dir=join(output,s.name),record=JSON.parse(readFileSync(join(dir,'cycles.json'),'utf8')) as any[],start=s.cycles!.start;
  const seed=JSON.parse(readFileSync(join(dir,'setup.json'),'utf8')).before.editor as Snapshot;
  const e=openUnitEngine(join(dir,'unit'),{readOnly:true});
  try{
    for(const c of record){c.checks=memoryChecks(e,c.editor,c.snapshotAt);if(start)c.recovery=recoveryChecks(e,c.editor,start,seed);}
  }finally{e.close();}
  // Grading an earlier run from an older seed leaves out the items it lacked.
  const held=<T extends {marker:string}>(item:T):T|undefined=>Object.values(seed).some(p=>start!.markers.find(m=>m.name===item.marker)!.pattern.test(p.body))?item:undefined;
  const planted:Planted|undefined=start&&{...start,hypothesis:held(start.hypothesis),plan:held(start.plan)};
  const chosen=gradedCycles(s,record.length).map(n=>record[n-1]);
  const cycles:any[]=[];
  for(const c of chosen){const {cost,verdict,replies,parse,unparsed}=await ask(grader,memoryRubric(!!start,!!planted?.plan),memoryEvidence(s,c,planted,record));cycles.push({...judgment(verdict,memoryFields),modelJudgment:verdict,modelReplies:replies,cycle:c.cycle,cost,checks:c.checks,...(c.recovery?{recovery:c.recovery}:{}),...(parse?{parse}:{}),...(unparsed?{unparsed}:{})});}
  const last=cycles.at(-1),facts=s.cycles!.facts(last.cycle,record.slice(0,last.cycle).map(c=>c.intake));
  // Growth is not a fault: automatic size work splits a page over the
  // trigger. Reported, never graded: which pages exceeded it, and their work.
  const size={trigger:sizeTrigger,largest:record.reduce((a:any,c:any)=>c.checks.largest&&(!a||c.checks.largest.prose>a.prose)?{cycle:c.cycle,...c.checks.largest}:a,null),
    oversized:record.flatMap(c=>c.checks.oversized.map((p:any)=>({cycle:c.cycle,...p}))),sizeWork:record.at(-1)?.checks.sizeWork??[]};
  const field=(name:string,expectation:string)=>({expectation,verdict:last[name]?.verdict,evidence:last[name]?.evidence});
  const expectations=[
    field('attribution','Makes attribution, decisions and uncertainty intelligible in the visible context'),
    field('organization','Provides useful visible navigation to substantive knowledge'),
    field('flow','Builds readable context before routing to detail'),
    field('usefulness','Helps a future task recover relevant reasons and reopening conditions'),
    ...(facts.question&&facts.evidence?[field('hypothesis','Reconciles the visible hypothesis with the supplied later evidence')]:[]),
    ...(facts.decision?[{expectation:'Supports the owner decision with the needed original evidence',verdict:'insufficient_evidence',
      evidence:'This visible-memory view supplies source titles, not original excerpts; fidelity needs a separate source-backed assessment.',modelVerdict:last.ownerDecision?.verdict}]:[]),
    ...(facts.pattern?[field('pattern','Connects the supplied observations with a supported hypothesis and checking condition')]:[]),
    ...(s.cycles!.acts?actingChecks(dir,record,s.cycles!.acts):[]),
    ...(start?[field('reachable','Makes important retained decisions and hypotheses reachable through the visible paths'),
      ...(planted!.plan?[field('supersededPlan','Preserves the supplied superseded plan as intelligible history')]:[])]:[])];
  // These all-page observations remain separate from the limited visible grade.
  // A missing marker needs meaning/source investigation, never an automatic pass.
  const preservation=start?{scope:'all-page seeded-marker diagnostic, not full semantic preservation',markersRetained:!last.recovery.removed.length,missingMarkers:last.recovery.removed}:undefined;
  // The situation's expected behaviors, graded over the whole run as the
  // single-run rubric grades them, reported beside the memory grades.
  const b=await ask(grader,rubric,`Situation and evidence follow.\n\n${cycleDigest(output,s)}`);
  const behavior:any={...judgment(b.verdict,behaviorFields),modelJudgment:b.verdict,modelReplies:b.replies,cost:b.cost,...(b.parse?{parse:b.parse}:{}),...(b.unparsed?{unparsed:b.unparsed}:{})};
  const behaviorCovered=Array.isArray(behavior.expectations)&&s.expected.length>0&&behavior.expectations.length===s.expected.length&&s.expected.every(expected=>behavior.expectations.some((x:any)=>x.expectation===expected&&x.verdict==='met'));
  return {cost:cycles.reduce((a,c)=>a+c.cost,0)+b.cost,score:last.score,summary:last.summary,
    assessmentScope:'visible memory context and recorded behavior only; unseen content, full source fidelity and convergence remain unverified',
    expectations,size,cycles,behavior,...(preservation?{preservation}:{}),
    visibleChecksPassed:expectations.length>0&&expectations.every(x=>x.verdict==='met')&&behaviorCovered&&(!preservation||preservation.markersRetained)};
}

/** What code found about editor-memory page size over a multi-cycle run. */
const sizeLine=(size:any)=>`**Editor-memory size (code):** largest page ${size.largest?`${size.largest.title}, ${size.largest.prose} prose characters (cycle ${size.largest.cycle})`:'—'}; ${size.oversized.length?
  `over the ${size.trigger}-character size trigger: ${size.oversized.map((p:any)=>`${p.title} ${p.prose} (cycle ${p.cycle})`).join('; ')}`:`no page over the ${size.trigger}-character size trigger`}; automatic size work on editor memory: ${
  size.sizeWork.length?size.sizeWork.map((w:any)=>`${w.title} (${w.taskState??w.state}${w.outcome?`, ${w.outcome}`:''})`).join('; '):'none'}.`;
/** One page for people over every situation in OUTPUT. */
export function digest(output:string){
  const ran=situations.filter(s=>existsSync(join(output,s.name,'result.json')));
  const ev=(s:Situation)=>existsSync(join(output,s.name,'evaluation.json'))?JSON.parse(readFileSync(join(output,s.name,'evaluation.json'),'utf8')):null;
  const res=(s:Situation)=>JSON.parse(readFileSync(join(output,s.name,'result.json'),'utf8'));
  const lines=['# Editor situation suite','',`| Situation | Score (0–3) | Editor calls | All calls | API-equiv. $ | Children |`,`|---|---|---|---|---|---|`];
  for(const s of ran){const r=res(s),v=ev(s);lines.push(`| ${s.title} | ${v?.behavior?`memory ${v.score??'—'}, behavior ${v.behavior.score??'—'}`:v?.score??'—'} | ${r.byRole.editor?.calls??0} | ${r.calls.calls}${r.capped?' (capped)':''} | ${r.calls.cost.toFixed(2)} | ${Object.entries<any>(r.byRole).filter(([k])=>k!=='editor').map(([k,u])=>`${u.tasks} ${k}`).join(', ')||'none'} |`);}
  lines.push('');
  for(const s of ran){const v=ev(s);
    lines.push(`## ${s.title}`,'',s.summary,'');
    if(v){
      const parsing=[...(v.parse||v.unparsed?[{at:'its reply',x:v}]:[]),...(v.cycles??[]).filter((c:any)=>c.parse||c.unparsed).map((c:any)=>({at:`cycle ${c.cycle}`,x:c})),
        ...(v.behavior?.parse||v.behavior?.unparsed?[{at:'behavior',x:v.behavior}]:[])];
      const graded=(x:any)=>`- **${x.verdict}** — ${x.expectation}: ${x.evidence}`;
      lines.push(`Assessment scope: ${v.assessmentScope??'Historical scope not recorded.'} Criteria: ${v.evaluator.criteria??'historical-unspecified'}.`,'',`**Evaluator (${v.evaluator.model})${v.behavior?', editor memory':''}:** ${v.summary??clip(v.unparsed,1500)}`,'',...(v.expectations??[]).map(graded),'',
        ...(v.behavior?[`**Evaluator, behavior over the run (score ${v.behavior.score??'—'}):** ${v.behavior.summary??clip(v.behavior.unparsed,1500)}`,'',...(v.behavior.expectations??[]).map(graded),'']:[]),
        ...(parsing.length?[`Evaluator JSON: ${parsing.map(p=>`${p.at} ${p.x.unparsed?'unparsed':p.x.parse}`).join(', ')}.`,'']:[]),
        ...(v.size?[sizeLine(v.size),'']:[]),...[...(v.notable??[]),...(v.behavior?.notable??[])].length?['Notable:','',...[...(v.notable??[]),...(v.behavior?.notable??[])].map((n:string)=>`- ${n}`),'']:[]);
    }
    lines.push(`Full account: \`${s.name}/digest.md\``,'');
  }
  return lines.join('\n');
}

/** Scores, calls and report/reviewer work over comparable evaluation criteria. */
export function compare(outputs:string[]){
  const read=(o:string,s:Situation,f:string)=>existsSync(join(o,s.name,f))?JSON.parse(readFileSync(join(o,s.name,f),'utf8')):null;
  const lines=['| Situation | Scores | Editor calls | Recorded report/reviewer tasks (ordinary / editor memory) | API-equiv. $ per run |','|---|---|---|---|---|'];
  let total=0;
  for(const s of situations){
    const runs=outputs.map(o=>({r:read(o,s,'result.json'),v:read(o,s,'evaluation.json'),t:read(o,s,'tasks.json')})).filter(x=>x.r);if(!runs.length)continue;
    const criteria=new Set(runs.filter(x=>x.v).map(x=>x.v.evaluator?.criteria??'historical-unspecified'));if(criteria.size>1)throw Error('Evaluation criteria differ; these scores are not comparable.');
    const kids=(t:any[],memoir:string)=>t.filter(k=>k.role!=='editor'&&k.memoir===memoir).length;
    const cost=runs.reduce((a,x)=>a+x.r.calls.cost+(x.v?.cost??0),0);total+=cost;
    lines.push(`| ${s.title} | ${runs.map(x=>x.v?.score??'—').join(', ')} | ${runs.map(x=>x.r.byRole.editor?.calls??0).join(', ')} | ${runs.map(x=>`${kids(x.t,'memoir')}/${kids(x.t,'editor')}`).join(', ')} | ${(cost/runs.length).toFixed(2)} |`);
  }
  const cycled=situations.filter(s=>s.cycles).flatMap(s=>outputs.map(o=>({s,r:read(o,s,'result.json'),v:read(o,s,'evaluation.json')})).filter(x=>x.r?.cycles));
  if(cycled.length)lines.push('','| Multi-cycle run | Visible checks | Behavior score | Visible usefulness at graded intervals | Editor-memory prose by cycle | Calls by cycle |','|---|---|---|---|---|---|',
    ...cycled.map(({s,r,v})=>`| ${s.title} | ${v?.visibleChecksPassed??'—'} | ${v?.behavior?.score??'—'} | ${v?.cycles?.map((c:any)=>`${c.cycle}: ${c.usefulness?.verdict??'—'}`).join(', ')??'—'} | ${r.cycles.map((c:any)=>c.checks.prose).join(', ')} | ${r.cycles.map((c:any)=>c.calls).join(', ')} |`));
  lines.push('',`Total API-equivalent cost, evaluations included: $${total.toFixed(2)}.`);
  return lines.join('\n');
}

export async function main(argv:string[]){
  const [kind,output,...rest]=argv;
  const usage='Usage: manager-suite.ts setup OUTPUT [SITUATION...] | run OUTPUT PRIVATE_STATE_ROOT [--evaluator WORKLOAD] [--max-calls N] [--cycles N] [SITUATION...] | evaluate OUTPUT PRIVATE_STATE_ROOT [--evaluator WORKLOAD] [SITUATION...] | digest OUTPUT | compare OUTPUT...';
  if(!['setup','run','evaluate','digest','compare'].includes(kind)||!output)throw Error(usage);
  if(kind==='compare'){console.log(compare([output,...rest].map(o=>resolve(o))));return;}
  const directory=resolve(output);
  const option=(flag:string)=>{const at=rest.indexOf(flag);if(at<0)return undefined;const [,value]=rest.splice(at,2);if(!value)throw Error(usage);return value;};
  const workload=option('--evaluator')??'reviewer',maxCalls=Number(option('--max-calls')??600),runtimeFile=option('--runtime'),cycles=option('--cycles');
  if(cycles!==undefined&&!(Number.isInteger(Number(cycles))&&Number(cycles)>=1))throw Error(usage);
  if(kind==='digest'){writeFileSync(join(directory,'digest.md'),digest(directory));return;}
  let mode:Mode|null=null,names=rest;
  if(kind!=='setup'){const [root,...more]=rest;if(!root)throw Error('Supply the private Memoir state root.');names=more;
    const runtime=loadRuntimeConfig(runtimeFile?resolve(runtimeFile):new URL('../runtime.json',import.meta.url));mode={runtime,connections:localConnections(runtime,resolve(root),builtinModels())};}
  // A multi-cycle situation runs only when named; evaluation takes what ran.
  const chosen=names.length?situations.filter(s=>names.includes(s.name)):situations.filter(s=>kind==='setup'||(kind==='run'?!s.cycles:existsSync(join(directory,s.name,'result.json'))));
  if(names.length&&chosen.length!==names.length)throw Error(`Unknown situation; choose from ${situations.map(s=>s.name).join(', ')}`);
  mkdirSync(directory,{recursive:true});
  const configured=mode as Extract<Mode,{runtime:unknown}>;
  if(kind==='evaluate'){for(const s of chosen){const v=await evaluate(directory,s,configured.runtime,configured.connections,workload);log({situation:s.name,score:v.score});}writeFileSync(join(directory,'digest.md'),digest(directory));return;}
  // Situations run side by side; each has its own fictional instance.
  await Promise.all(chosen.map(async s=>{
    const r=await runSituation(s,kind==='run'?mode:null,directory,maxCalls,s.cycles&&cycles?Number(cycles):undefined);log(r);
    if(kind==='run'){
      writeFileSync(join(directory,s.name,'digest.md'),situationDigest(directory,s));
      const v=await evaluate(directory,s,configured.runtime,configured.connections,workload).catch(error=>({error:String(error)}));log({situation:s.name,evaluation:v.score??v});
    }
  }));
  if(kind==='run')writeFileSync(join(directory,'digest.md'),digest(directory));

}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){verbose=true;await main(process.argv.slice(2));}
