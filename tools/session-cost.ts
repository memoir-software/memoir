/** Typical-session token count (#557): drive one scripted typical outside-AI
 * session through the Memoir MCP client in front of a fictional, isolated
 * server's /v1/commands, and count
 * the tokens of everything Memoir puts into that AI's context, by category:
 * tool definitions (initialize instructions and tools/list), startup, pages
 * delivered by reads, and every other tool result. Pull requests that touch
 * teaching or tool surfaces report it beside teaching-size.
 *
 * The session: startup; read 3 ordinary pages; add 1 source and report 2 new
 * facts naming it; report 1 reader difficulty; send; wait for the reply. A scripted report scribe
 * answers before the wait, so the wait returns the reply at once; no model
 * is called. --baseline runs the session with another checkout's own driver; the
 * baseline uses its own committed diagnostic and tokenizer. Historical drivers
 * may seed a different corpus or use different commands; their totals are not
 * a same-fixture teaching delta. IDs and the
 * engine clock are seeded, so the same checkout gives the same counts.
 * Usage: node tools/session-cost.ts [--baseline CHECKOUT] [--json] */
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createUnitEngine} from '../src/unit.ts';
import type {Engine} from '../src/engine/core.ts';
import {HostState} from '../src/host-state.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {mcpClient} from '../test/direct-client.ts';
import {pageName} from '../src/pages.ts';
import {fixtureScribe} from './fixture-scribe.ts';
import {Tiktoken} from 'js-tiktoken/lite';
import o200k from 'js-tiktoken/ranks/o200k_base';

type Call=(command:string,args?:Record<string,unknown>)=>Promise<string[]>;
type Category='tools'|'startup'|'pages'|'other';
/** Versioned fictional corpus: v2 meets the current narrative floor without
 * changing the bakery's retained operating facts. */
const fixture={
  version:'harbor-bakery-v2',
  protocol:'contribute-v1',
  memoir:'Fictional harbor bakery',
  index:'The fictional harbor bakery keeps its working knowledge here so that someone helping with the shop can find the arrangements they need before acting. The records cover the opening routine, flour supply and care of the deck oven. Together these subjects connect the start of a trading day with the materials and equipment needed for baking. Each has a separate page because its details answer a different practical question: when and how the shop opens, how flour is ordered, and how the oven is maintained. This index introduces those subjects; the linked records supply the operating details and any stated exceptions.',
  pages:[
    {title:'Opening hours',opener:'when the shop opens and who unlocks it.',body:'The fictional harbor bakery\'s opening routine coordinates access to the shop with the first bake, so preparing the shelves and opening the doors are separate parts of the morning. The shop opens at seven on weekdays and at eight on Saturdays; it is closed on Sundays. Mara unlocks the front door and switches on the display lights. The first bake must be out of the oven by six forty-five so the shelves are full at opening. On public holidays the shop follows the Saturday schedule unless the notice board says otherwise. Anyone using the usual weekly hours for a holiday therefore needs that exception as well as the day of the week.'},
    {title:'Flour supplier',opener:'who supplies flour and how to order.',body:'Flour for the fictional harbor bakery comes from the fictional Northmill cooperative. The ordering arrangement links a weekly deadline to a later delivery, with separate quantities for bread and pastry work. Orders go in by Wednesday noon for Friday delivery, by phone to the dispatch desk. The standing order is twelve sacks of bread flour and four of pastry flour. Damaged sacks are photographed on arrival and reported the same day for a credit. The ordering details and the arrival check belong together here: one explains how the supply is requested, while the other preserves the stated evidence and reporting conditions when a delivery is damaged.'},
    {title:'Oven care',opener:'cleaning and servicing the deck oven.',body:'Care of the fictional harbor bakery\'s deck oven combines an evening cleaning routine, monthly work on the steam injectors and a seasonal inspection of the burners. The deck oven is brushed out every evening after it cools below one hundred degrees. The steam injectors are descaled on the first Monday of each month. A technician from the fictional Ferro service company inspects the burners every spring; the last visit is recorded in the maintenance binder behind the counter. That binder is the location given for the previous service record. These arrangements describe routine maintenance; they do not establish an emergency contact or what to do if a burner fails between visits.'}
  ],
  memory:['The shop now opens at half past six on weekdays, starting next month.','Northmill moved its order deadline to Tuesday noon.'],
  source:{title:'Fictional staff notice, harbor bakery, October 2026',content:'From next month the shop opens at 6:30 on weekdays. Northmill writes that orders must now reach them by Tuesday noon for Friday delivery.'},
  report:'The oven care page does not say who to call if the burners fail between service visits.',
  reply:'This scripted measurement made no page changes. The supplied record names routine maintenance and the last service visit, but it supplies no emergency contact for a burner failure.'
};

const key=()=>crypto.randomUUID();
const json=(texts:string[])=>JSON.parse(texts[0].split('\n')[0]);
function prepare(e:Engine,token:string,pages:string[]){
  for(const page of pages)for(const p of e.preparationStatus(token,page))if(!p.delivered&&e.read(token,p.id).status!=='delivered')throw Error(`Withheld ${p.id}`);
}

/** Seed node:crypto so every record ID, call key and context ID repeats from run to run. */
async function seedRandomness(){
  const {createRequire,syncBuiltinESMExports}=await import('node:module');
  const nodeCrypto=createRequire(import.meta.url)('node:crypto');
  let counter=0;
  const bytes=(size:number)=>{
    const out=Buffer.alloc(size);
    for(let at=0;at<size;at+=32)nodeCrypto.createHash('sha256').update(`session-cost-${counter++}`).digest().copy(out,at);
    return out;
  };
  const uuid=()=>{const b=bytes(16);b[6]=(b[6]&0x0f)|0x40;b[8]=(b[8]&0x3f)|0x80;const h=b.toString('hex');
    return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
  nodeCrypto.randomUUID=uuid;
  nodeCrypto.randomBytes=(size:number,done?:(error:Error|null,b:Buffer)=>void)=>{const b=bytes(size);if(done){done(null,b);return;}return b;};
  nodeCrypto.randomInt=(min:number,max?:number)=>{if(max===undefined)[min,max]=[0,min];return min+bytes(6).readUIntBE(0,6)%(max-min);};
  syncBuiltinESMExports();
  Object.defineProperty(globalThis.crypto,'randomUUID',{value:uuid,configurable:true});
}

/** Run the session against one checkout's server; returns per-call token counts. */
async function measure(checkout:string){
  await seedRandomness();
  const encoder=new Tiktoken(o200k),tokens=(text:string)=>encoder.encode(text).length;
  const dir=mkdtempSync(join(tmpdir(),'memoir-session-cost-'));
  // A clock that advances one second per reading keeps every timestamp the same from run to run.
  let clock=Date.parse('2026-10-19T09:00:00.000Z');
  const {engine:e,unit}=createUnitEngine(join(dir,'unit'),fixture.memoir,'found',{now:()=>new Date(clock+=1000).toISOString()});
  const resources=new HostState(join(dir,'host.sqlite'));e.attachResourceState(resources);e.attachFeedbackState(resources);e.setResource('simulation',true);
  let server:ReturnType<typeof createMemoryService>|undefined,mcp:Awaited<ReturnType<typeof mcpClient>>|undefined;
  try{
    const memoir=unit.memoir,index=unit.ordinary.root,account=e.createCredential(memoir,'Fictional baker');e.fund(memoir,100000,'fund');
    const seed=fixtureScribe(e,memoir,{assignment:'Establish the supplied fictional bakery pages.'},key());
    const writer=e.tasks.start(seed.task,key(),key());prepare(e,writer.token,[writer.entry,...writer.required,index]);e.prepareEdit(writer.token,index);
    const markdown=(title:string,body:string)=>`---\nrequires: []\n---\n# ${title}\n\n${body}`;
    const ids=fixture.pages.map(p=>e.draft(writer.token,null,markdown(p.title,p.body),key()).page);
    e.draft(writer.token,index,markdown('Index',[fixture.index,...fixture.pages.map((p,n)=>`[[${ids[n]}]] ${p.opener}`)].join('\n\n')),key());
    for(const page of [index,...ids])e.prepareEdit(writer.token,page);
    const review=e.review(writer.token,'Seed fictional bakery','Scripted setup through native publication, before measurement.',[],key());
    e.publish(writer.token,review.token,key());e.tasks.finish(writer.token,'success','Seeded fictional bakery.',key());

    const service=server=createMemoryService(e,{});await new Promise<void>(done=>service.listen(0,'127.0.0.1',done));
    const address=service.address();if(!address||typeof address==='string')throw Error('No listening address');
    const client=mcp=await mcpClient(`http://127.0.0.1:${address.port}/v1/commands`,account.token),endpoint=client.endpoint;
    let sequence=0,context:string|undefined;
    const calls:{step:string;category:Category;tokens:number}[]=[];
    const rpc=async(method:string,params?:unknown)=>{
      const r=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${client.token}`},
        body:JSON.stringify({jsonrpc:'2.0',id:++sequence,method,params})});
      const body=await r.json() as any;if(r.status!==200||body.error)throw Error(`${method}: ${r.status} ${JSON.stringify(body.error)}`);
      return body.result;
    };
    const call=(category:Category):Call=>async(command,args)=>{
      const result=await rpc('tools/call',{name:'memoir',arguments:{command,...(context?{context}:{}),...(args?{arguments:args}:{})}});
      const texts=result.content.filter((c:any)=>c.type==='text').map((c:any)=>c.text as string);
      if(result.isError)throw Error(`${command} was refused: ${texts.join('\n')}`);
      calls.push({step:command,category,tokens:texts.reduce((n:number,t:string)=>n+tokens(t),0)});
      return texts;
    };

    const initialize=await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'session-cost',version:'1'}});
    calls.push({step:'initialize instructions',category:'tools',tokens:tokens(initialize.instructions??'')});
    const listed=await rpc('tools/list');
    calls.push({step:'tools/list',category:'tools',tokens:listed.tools.reduce((n:number,t:any)=>
      n+tokens(JSON.stringify({name:t.name,description:t.description,parameters:t.inputSchema})),0)});
    const started=(await call('startup')('startup')).join('\n');
    context=/\b(c-[a-z0-9]+)\b/.exec(started.split('\n')[0])?.[1];
    if(!context)throw Error('startup returned no context ID');
    for(const p of fixture.pages){
      const delivered=(await call('pages')('read',{memoir:'memoir',page:pageName(p.title)})).join('\n');
      if(!delivered.includes(p.body))throw Error(`Read did not deliver ${p.title}`);
    }
    const contribute=call('other'),page=pageName(fixture.pages[2].title);
    // The notice comes first, so each fact names it; the reader difficulty is the AI's own account.
    const {source}=json(await contribute('source',{memoir:'memoir',title:fixture.source.title,excerpt:fixture.source.content}));
    for(const text of fixture.memory)await contribute('contribute',{memoir:'memoir',text,pages:[page],sources:[source]});
    await contribute('contribute',{memoir:'memoir',text:fixture.report,pages:[page],sources:'own account'});
    const sent=json(await contribute('send',{memoir:'memoir'})),batch=sent.batches.find((p:any)=>p.kind==='report').batch;
    const task=e.tasks.launchBatch(batch,key()),scribe=e.tasks.start(task.task,key(),key());prepare(e,scribe.token,[scribe.entry,...scribe.required]);
    for(const {item} of e.store.get(batch)!.data.items)e.batches.confirm(scribe.token,{item,result:'unchanged',reason:'Answered without a change.'},key());
    e.tasks.finish(scribe.token,'success',fixture.reply,key());
    const reply=(await contribute('wait',{batch})).join('\n');
    if(!reply.includes(fixture.reply))throw Error('Wait did not deliver the fixture reply');

    const byCategory=Object.fromEntries((['tools','startup','pages','other'] as Category[]).map(c=>[c,calls.filter(x=>x.category===c).reduce((n,x)=>n+x.tokens,0)]));
    const commit=execFileSync('git',['-C',checkout,'rev-parse','--short','HEAD'],{encoding:'utf8'}).trim();
    return {version:'native-unit',fixtureVersion:fixture.version,protocolVersion:fixture.protocol,commit,categories:{...byCategory,total:calls.reduce((n,x)=>n+x.tokens,0)},calls,
      notes:['Native ordinary/private-editor unit; scripted native publication precedes measurement. The measured report receives an honest scripted no-change reply; no provider is called.',
        'Corpus harbor-bakery-v2 uses current narrative requirements; contribute-v1 uses contribute for facts and reader experience. Historical corpus or protocol totals are not a same-fixture teaching delta.']};
  }finally{
    await mcp?.close();
    const service=server;if(service)await new Promise<void>(done=>{service.close(()=>done());service.closeAllConnections();});
    e.close();resources.close();rmSync(dir,{recursive:true,force:true});
  }
}

/** Each checkout runs in its own process, with its own modules and seeded randomness. */
function run(checkout:string){
  return JSON.parse(execFileSync(process.execPath,[join(checkout,'tools/session-cost.ts'),'--measure',checkout],{encoding:'utf8',timeout:120_000,stdio:['ignore','pipe','inherit']}));
}

const args=process.argv.slice(2);
if(args[0]==='--measure'){
  process.stdout.write(JSON.stringify(await measure(resolve(args[1]))));
  // The server's waits and timers must not hold the measurement open.
  process.exit(0);
}else{
  const asJson=args.includes('--json'),at=args.indexOf('--baseline');
  if(args.some((a,n)=>a!=='--json'&&a!=='--baseline'&&n!==at+1)||(at>=0&&!args[at+1]))throw Error('Usage: node tools/session-cost.ts [--baseline CHECKOUT] [--json]');
  const branch=run(resolve(fileURLToPath(import.meta.url),'../..')),baseline=at>=0?run(resolve(args[at+1])):undefined;
  const categories=Object.keys(branch.categories);
  if(asJson)console.log(JSON.stringify({baseline,branch},null,2));
  else{
    console.table(categories.map(category=>({category,
      ...(baseline?{[`baseline ${baseline.version} (${baseline.commit})`]:baseline.categories[category]}:{}),
      [`branch ${branch.version} (${branch.commit})`]:branch.categories[category],
      ...(baseline?{delta:branch.categories[category]-baseline.categories[category]}:{})})));
    for(const r of [baseline,branch])if(r)console.log(`${r.version} calls: ${r.calls.map((c:any)=>`${c.step} ${c.tokens}`).join(', ')}`);
    for(const note of [...(baseline?.notes??[]),...branch.notes])console.log(`Note: ${note}`);
  }
}
