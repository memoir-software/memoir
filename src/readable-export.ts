import {replaceWikiLinks} from './wiki-links.ts';
/** Readable inspection batch for one ordinary account, local or remote. */
import {mkdirSync,lstatSync,writeFileSync,readFileSync,realpathSync,openSync,closeSync,writeSync,readSync} from 'node:fs';
import {resolve,dirname,isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import type {Engine} from './engine/core.ts';
import {openUnitEngine} from './unit-engine.ts';
import {digest,type Store} from './store.ts';
import {createHash} from 'node:crypto';
import {modelInputEvent} from './model-input.ts';
import {publicTaskEvent} from './export-snapshot.ts';
import {receiveReadablePackage} from './readable-transfer.ts';
import {requireCurrentTeaching} from './memory-connection.ts';
import {loadAccountConnection} from './account-connection.ts';
import type {MemoirExport,ExportPage} from './export-snapshot.ts';
import {storedRow} from './content.ts';

const slug=(title:string)=>title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,36)||'record';
const label=(text:string)=>text.replace(/[\[\]|\r\n]/g,' ');
const wiki=(path:string,title:string)=>`[[${path.replace(/\.md$/,'')}|${label(title)}]]`;
const json=(value:unknown)=>JSON.stringify(value,null,2)+'\n';
const fenced=(text:string,language='')=>{let width=3;for(const m of text.matchAll(/`+/g))width=Math.max(width,m[0].length+1);const fence='`'.repeat(width);return `${fence}${language}\n${text}${text.endsWith('\n')?'':'\n'}${fence}\n`;};

/** Reserve before fetching content. No existing destination or symlink ancestor. */
export function reserveExport(destination:string){
  if(!isAbsolute(destination)||resolve(destination)!==destination)throw Error('export_destination');
  for(let p=dirname(destination);;p=dirname(p)){
    const stat=lstatSync(p);if(stat.isSymbolicLink()||!stat.isDirectory())throw Error('export_destination');
    if(dirname(p)===p)break;
  }
  mkdirSync(destination,{mode:0o700});
  const root=realpathSync(destination),reserved=lstatSync(root);
  const open=(name:string)=>{
    // Only fixed names or digest filenames emitted by this module are accepted.
    if(!/^(?:[A-Z][A-Za-z-]*\.(?:md|json|txt)|(?:page|source|task|publication|history)-[a-z0-9-]{1,70}-[a-f0-9]{16}\.(?:md|txt))$/.test(name))throw Error('export_filename');
    const current=lstatSync(root);if(current.isSymbolicLink()||current.dev!==reserved.dev||current.ino!==reserved.ino||realpathSync(root)!==root)throw Error('export_destination');
    return openSync(join(root,name),'wx',0o600);
  };
  const writeParts=(name:string,parts:Iterable<string>)=>{const fd=open(name);try{for(const part of parts)writeFileSync(fd,part);}finally{closeSync(fd);}};
  const write=(name:string,content:string)=>writeParts(name,[content]);
  write('Started.json',json({format:'memoir-readable-export-1',started:new Date().toISOString(),status:'incomplete_until_Complete.json_exists'}));
  return {root,write,writeParts,open};
}
export function writeReadableExport(target:ReturnType<typeof reserveExport>,snapshot:MemoirExport,linkRoot='',evidence?:ExportEvidence){
  if(linkRoot&&!/^snapshots\/[a-zA-Z0-9-]+\/$/.test(linkRoot))throw Error('export_link_root');
  const wiki=(path:string,title:string)=>`[[${linkRoot}${path.replace(/\.md$/,'')}|${label(title)}]]`;
  if(snapshot.format!=='memoir-export-2'||!snapshot.navigation?.views)throw Error('export_format');
  const generatedAt=new Date().toISOString();
  const names=new Map<string,string>();
  const register=(kind:string,id:string,title:string)=>names.set(`${kind}:${id}`,`${kind}-${slug(title)}-${digest(id).slice(0,16)}.md`);
  for(const v of snapshot.navigation.views)register('page',v.key,`${v.page.title}-${v.retired?'retired':v.cutoff===Number.MAX_SAFE_INTEGER?'current':'historical'}`);
  for(const s of snapshot.sources)register('source',s.id,s.data.description);
  for(const t of snapshot.tasks)register('task',t.id,t.role);
  for(const p of snapshot.publications)register('publication',p.id,p.data.summary);
  for(const r of snapshot.revisions)register('history',r.parent,r.data.page.title);
  const file=(kind:string,id:string)=>{const name=names.get(`${kind}:${id}`);if(!name)throw Error('export_route');return name;};
  const {write}=target,views=new Map(snapshot.navigation.views.map(v=>[v.key,v]));
  const sources=new Map(snapshot.sources.map(s=>[s.id,s]));
  const taskMap=new Map(snapshot.tasks.map(t=>[t.id,t]));
  const historyLink=(id:string)=>wiki(file('history',id),'Page history');
  const route=(v:ExportPage,id:string)=>{const foreign=snapshot.foreignReferences?.find(r=>r.memoir===v.page.memoir&&((r as any).binding??r.id)===id);if(foreign)return `Remote reference ${foreign.data.route}:${foreign.data.name} (destination not included in this copy)`;const key=v.routes[id],found=key?views.get(key):undefined;return found?wiki(file('page',found.key),found.page.title+(found.page.memoir!==v.page.memoir?` (${found.memoirName})`:'')+(found.retired?' (retired)':'')):`Unavailable destination (${id}). No destination metadata was exported.`;};
  target.writeParts('Snapshot.json',snapshotParts(snapshot,evidence));
  for(const view of snapshot.navigation.views){
    const p=view.page;
    const body=replaceWikiLinks(p.body,(text,arrow,raw,_offset,index)=>{
      const link=p.links[index];const target=link?.target??(p.memoir==='system'&&raw.startsWith('sys_')?raw:undefined);return target?`${arrow??''}${route(view,target)}`:text;
    },p.links.length).replace(/^(\[\^[^\]]+\]:[ \t]+)(s_[a-zA-Z0-9_-]+)/gm,(text,prefix,id)=>sources.has(id)?`${prefix}${wiki(file('source',id),sources.get(id)!.data.description)}`:`${text} (source unavailable)`);
    const meta={'Memoir ID':p.memoir,'Page identity':p.id,'Content revision':p.revision,'Saved revision record':view.record,'Last content update':p.updated,'Copy status':view.retired?'retired':view.cutoff===Number.MAX_SAFE_INTEGER?'current at export':'historical'};
    const revisionDetails=Object.entries(meta).map(([key,value])=>`> ${key}: ${JSON.stringify(value)}`).join('\n>\n');
    const preparation=[...(p.parent?[`Parent: ${route(view,p.parent)}`]:[]),...p.requires.map(id=>`${snapshot.additionalReading==='advisory'&&p.memoir!=='system'?'Recommended context (optional)':'Required context'}: ${route(view,id)}`)].join('\n\n');
    const mainHistory=snapshot.revisions.some(r=>r.parent===p.id)?historyLink(p.id):'Connected page copy. Its complete history is in its own memoir export.';
    write(file('page',view.key),`# ${p.title}\n\n${view.retired?'This identity is retired. Its last retained text follows; use page history to inspect earlier versions.\n\n':view.cutoff!==Number.MAX_SAFE_INTEGER?'Historical copy. Follow Page history for its saved revisions and publication details.\n\n':''}${body}\n\n---\n\n${preparation}${preparation?'\n\n':''}${mainHistory} · ${wiki('Start','Export start')}\n\n> [!info]- Included revision\n${revisionDetails}\n\nNavigation links are adapted for this copy. Snapshot.json retains the exact stored page body and stable links. This copy grants no AI reading credit.\n`);
  }
  for(const source of evidence?.sources()??snapshot.sources){
    const raw=file('source',source.id).replace(/\.md$/,'.txt');
    if(typeof source.data.content!=='string')throw Error('source_representation_unavailable');
    write(raw,source.data.content);
    write(file('source',source.id),`# Retained source\n\n${source.data.description}\n\nSource: ${source.id}\n\nCaptured: ${source.data.captured}\n\nRecorded origin ID: ${source.data.origin===null?'unknown (not exposed by the account capture)':source.data.origin}. A known origin identifies the submitting account or assigning task, not verified original authorship.\n\n${source.data.importedAttribution?'Historical submitter attribution (no current access authority):\n\n'+fenced(json(source.data.importedAttribution),'json')+'\n\n':''}[Exact UTF-8 source text](${raw}). The following is the complete capture, displayed as literal text. Authorship and truth still require interpretation.\n\n${fenced(source.data.content)}\n${wiki('Sources','All included sources')} · ${wiki('Start','Export start')}\n`);
  }
  for(const task of snapshot.tasks){
    const events=evidence?.events(task.id)??snapshot.events.filter(e=>e.subject===task.id);
    target.writeParts(file('task',task.id),(function*(){yield `# ${label(task.role)} task\n\n${task.assignment}\n\nState: ${task.state}. Task: ${task.id}.\n\n${task.restrictedIntake?'This report has restricted intake. The public record contains its disposition and published evidence.':'This is the complete retained authorized task record and event sequence at export time.'} Pending work can grow later. Inspection neither releases drafts nor publishes them. Private host diagnostics use the same safe view as Memoir task inspection. A parent ID does not grant access to a private parent.\n\n## Result\n\n${task.completion||'No completion result is recorded yet.'}\n\n## Task record\n\n${fenced(json(task),'json')}\n## Answered batch\n\n${fenced(json(snapshot.requests.filter(r=>r.id===task.batch)),'json')}\n## Recorded events\n\n`;for(const e of events)yield `### ${e.seq} — ${e.type}\n\n${e.at}\n\n${fenced(json(e.data),'json')}\n`;yield `${wiki('Tasks','All included tasks')} · ${wiki('Start','Export start')}\n`;})());
  }
  for(const publication of snapshot.publications){
    const p=publication.data;
    write(file('publication',publication.id),`# ${p.summary}\n\n${p.explanation}\n\nPublished: ${p.at}\n\n${taskMap.has(p.task)?wiki(file('task',p.task),'Inspect the responsible task'):'No permitted task record in this batch.'}\n\n## Supporting sources\n\n${p.sources.map((id:string)=>sources.has(id)?'- '+wiki(file('source',id),id):`- ${id} (unavailable)`).join('\n')}\n\n## Revision changes\n\n${p.changes.map((c:any)=>'- '+historyLink(c.page)).join('\n')}\n\n## Retained publication record\n\n${fenced(json(p),'json')}\n${wiki('Start','Export start')}\n`);
  }
  for(const id of new Set(snapshot.revisions.map(r=>r.parent))){
    const revisions=snapshot.navigation.historical.map(key=>views.get(key)!).filter(v=>v.page.id===id);
    write(file('history',id),`# ${revisions.at(-1)?.page.title??'Page'} — history\n\nStable page: ${id}. Revisions are listed oldest first. Historical navigation selects the versions visible at that publication boundary, under access granted at export time. Retired identities remain distinct even when another page reuses their name.\n\n${revisions.map(v=>{const record=snapshot.revisions.find(r=>r.id===v.record)!;const pub=snapshot.publications.find(p=>p.id===record.data.reason);return `- ${wiki(file('page',v.key),`${v.page.title}${v.retired?' (retired)':''}`)} — ${v.record}, ${v.page.updated}${pub?' · '+wiki(file('publication',pub.id),pub.data.summary||'Publication and evidence'):snapshot.importedHistory&&record.data.reason.startsWith('pub_')?' · Original publication details omitted during import':''}`;}).join('\n')}\n\n${wiki('History','All page histories')} · ${wiki('Start','Export start')}\n`);
  }
  const all=(title:string,items:string[])=>`# ${title}\n\n${items.length?items.map(i=>'- '+i).join('\n'):'None retained in this export.'}\n\n${wiki('Start','Export start')}\n`;
  if(snapshot.archives?.length){
    const directory:string[]=[];
    for(const archive of snapshot.archives){
      const index=`archive:${archive.archive}`;register('history',index,archive.name+' archive');
      const archiveFile=archive.archive==='report-guidance'?'ReportGuidanceArchive.json':'WritingGuidanceArchive.json';
      write(archiveFile,json(archive));
      const revisions=archive.revisions.map(r=>{const key=`archive:${archive.scope}:${r.id}`;register('page',key,r.data.page.title+' archived');const filename=file('page',key);write(filename,`# ${r.data.page.title} — historical\n\n${r.data.page.body}\n\nRetained revision ${r.id}. Historical guidance, not current editorial policy. Exact structure and evidence are in ${archiveFile}.\n`);return `- ${wiki(filename,r.data.page.title)} — ${r.id}`;});
      write(file('history',index),`# ${archive.name} — archive\n\nRetired guidance retained under the ordinary memoir audience. This is historical evidence and grants no current reading or editing credit.\n\n${revisions.join('\n')}\n\n${archiveFile} retains exact page records, revisions, sources, safe publications and complete public scribe work. Private editor records and authentication are excluded.\n`);
      directory.push(`- ${wiki(file('history',index),archive.name)}`);
    }
    write('Archives.md',`# Retained guidance archives\n\n${directory.join('\n')}\n`);
  }
  write('Sources.md',all('Included sources',snapshot.sources.map(s=>wiki(file('source',s.id),s.data.description))));
  write('Tasks.md',all('Recorded scribe work',snapshot.tasks.map(t=>wiki(file('task',t.id),`${t.role}: ${t.assignment}`))));
  write('History.md',all('Page history',[...new Set(snapshot.revisions.map(r=>r.parent))].map(id=>wiki(file('history',id),snapshot.revisions.findLast(r=>r.parent===id)!.data.page.title))));
  const index=snapshot.navigation.current.map(key=>views.get(key)!).find(v=>v.page.id===snapshot.memoir.index);
  write('Start.md',`# ${snapshot.memoir.name}\n\nCopy generated: ${generatedAt}.\n\n${snapshot.importedHistory?`This memoir includes imported memory. Old publication packets and worker records were omitted. ${snapshot.importedHistory.pageHistory?'Prior page revisions, retirements and retired-only memory were omitted. History starts from an imported current-state baseline; exact retained sources remain available.':'Retained page revisions and sources remain available.'} ${snapshot.importedHistory.sourceCoverage?'Only sources cited by current pages were imported. Uncited sources and their counts were unavailable; hidden source actor, submitter and origin metadata remain unknown. ':''}New work has its normal records.\n\n`:''}This is a readable inspection copy. ${index?wiki(file('page',index.key),'Open the memoir index'):'No current index was retained.'}\n\n${snapshot.archives?.length?wiki('Archives','Retained historical guidance archives')+'\n\n':''}Open this folder as an Obsidian vault, then Start. Follow page links, required context, footnotes and page history. ${wiki('Sources','Sources')} retains complete admitted captures; ${wiki('Tasks','Recorded scribe work')} preserves permitted work across sessions. ${wiki('History','History')} includes renamed and retired pages.\n\nOnly Complete.json confirms that every planned file was written. Started.json alone or Failed.txt means an incomplete attempt: preserve the folder and choose a new destination for a fresh export. Snapshot.json retains exact source records, stored pages, revision order, safe publications, tasks and events; Markdown navigation is a presentation copy.\n\nThe selected memoir and permitted linked page versions are included. Unavailable destinations disclose no additional metadata. Connected copies include their cited sources; export their own memoir separately for its complete history and work. Private editor records, other accounts' unshared correspondence, authentication records and host configuration are excluded. New report submissions and working transcripts stay in restricted processing records. This copy includes their public dispositions, publications and selected sources. Earlier reports retain their original inspection rights.\n\nThis export grants no AI reading credit, accepts no live edits and cannot restore an instance. Use Memoir read/preparation for AI work and the administrator's complete-instance backup procedure for recovery. External document links remain external; their files are not bundled.\n`);
  const complete={format:'memoir-readable-export-1',memoir:snapshot.memoir.id,completed:new Date().toISOString(),snapshotSha256:fileDigest(join(target.root,'Snapshot.json')),pages:snapshot.pages.length,pageViews:views.size,revisions:snapshot.revisions.length,sources:snapshot.sources.length,tasks:snapshot.tasks.length,events:evidence?.eventCount??snapshot.events.length};
  write('Complete.json',json(complete));return complete;
}
export interface ExportEvidence {sources:()=>Iterable<any>;events:(task?:string)=>Iterable<any>;eventCount:number;}
export function storeEvidence(store:Store,snapshot:MemoirExport):ExportEvidence {
  const tasks=new Set(snapshot.tasks.filter(t=>!t.restrictedIntake).map(t=>t.id)),sources=new Set(snapshot.sources.map(s=>s.id));
  const inputLookup=store.db.prepare('SELECT * FROM records WHERE id=?');
  function* events(task?:string){
    // Sort selected metadata only. Sorting whole rows retains event bodies;
    // a full rowid scan would instead visit unrelated dormant memoirs.
    const query=task?'SELECT seq,subject,type FROM events WHERE subject=? ORDER BY seq':'SELECT seq,subject,type FROM events INDEXED BY events_activity WHERE memoir=? ORDER BY seq';
    const eventLookup=store.db.prepare('SELECT * FROM events WHERE seq=?');
    for(const metadata of store.db.prepare(query).iterate(task??snapshot.memoir.id) as Iterable<any>){
      if(!tasks.has(metadata.subject)&&!(metadata.type==='source_admitted'&&sources.has(metadata.subject)))continue;
      const e=eventLookup.get(metadata.seq) as any;
      const r=storedRow(store.db,e);
      yield {...r,data:publicTaskEvent(e.type,modelInputEvent(store.db,r,inputLookup))};
    }
  }

  let eventCount=0;
  // Count only metadata, never reconstruct retained model inputs for a count.
  for(const e of store.db.prepare('SELECT subject,type FROM events WHERE memoir=?').iterate(snapshot.memoir.id))if(tasks.has(String(e.subject))||(e.type==='source_admitted'&&sources.has(String(e.subject))))eventCount++;
  return {sources:function*(){for(const s of snapshot.sources)yield store.get(s.id)!;},events,eventCount};
}
export function* snapshotParts(snapshot:MemoirExport,evidence?:ExportEvidence):Generator<string> {
  yield '{';let comma=false;
  for(const [key,value] of Object.entries(snapshot)){
    if(comma)yield ',';comma=true;yield JSON.stringify(key)+':';
    const items=key==='sources'?evidence?.sources():key==='events'?evidence?.events():undefined;
    if(items){yield '[';let first=true;for(const item of items){if(!first)yield ',';first=false;yield JSON.stringify(item);}yield ']';}
    else yield JSON.stringify(value);
  }
  yield '}\n';
}
export function fileDigest(path:string){const hash=createHash('sha256'),fd=openSync(path,'r'),chunk=Buffer.alloc(64*1024);try{let n;while((n=readSync(fd,chunk,0,chunk.length,null)))hash.update(chunk.subarray(0,n));}finally{closeSync(fd);}return hash.digest('hex');}
export async function exportReadable(connectionPath:string,destination:string,memoir?:string,linkRoot=''){
  const target=reserveExport(destination);let engine:Engine|undefined;let phase='private connection setup';
  try{
    const st=lstatSync(connectionPath);if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0)throw Error('private_connection_required');
    const shape=JSON.parse(readFileSync(connectionPath,'utf8'));
    if(shape.endpoint!==undefined){
      if(shape.unit!==undefined)throw Error('ambiguous_export_connection');
      phase='remote authentication or snapshot retrieval';
      return await receiveReadablePackage(loadAccountConnection(connectionPath),target,memoir,linkRoot);
    }else{
      if(Object.keys(shape).sort().join()!=='credential,unit'||typeof shape.unit!=='string'||!shape.unit||typeof shape.credential!=='string'||!shape.credential)throw Error('unit_connection_required');
      engine=openUnitEngine(resolve(dirname(resolve(connectionPath)),shape.unit),{readOnly:true});requireCurrentTeaching(engine);
      phase='local account authorization or snapshot retrieval';
      return engine.inspectExportForAccount(shape.credential,memoir,(snapshot,store)=>{phase='writing batch files';return writeReadableExport(target,snapshot,linkRoot,storeEvidence(store,snapshot));});
    }
  }catch(error){
    const reason=(error as Error).message==='export_busy'?'Another complete export is being captured. Wait for it to finish, then use a new directory.':'Check the private connection, server compatibility and disk space, then retry into a new directory.';
    try{target.write('Failed.txt',`Export did not complete during ${phase}. Preserve this folder. ${reason} No source text was silently truncated.\n`);}catch{}
    throw Error('Readable export failed; preserve the partial destination. No complete package was reported.');
  }finally{engine?.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [connection,destination,memoir,linkRoot,...extra]=process.argv.slice(2);
  if(!connection||!destination||extra.length){console.error('Usage: node src/readable-export.ts PRIVATE_CONNECTION NEW_ABSOLUTE_DIRECTORY [MEMOIR_ID] [LINK_ROOT]');process.exitCode=1;}
  else exportReadable(connection,destination,memoir||undefined,linkRoot).then(result=>console.log(json(result)),()=>{console.error('Readable export failed. Use a new absolute destination with an existing nonsymlink parent, a mode-600 private connection and matching source/server versions. Preserve any partial destination.');process.exitCode=1;});
}
