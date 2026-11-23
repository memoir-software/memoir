/** Commands outside AIs and Memoir's own workers both offer: one catalogue,
 * whose definitions the bridge (memory-bridge.ts) and the runner (runner.ts)
 * both take (#742). Where the two audiences' descriptions or arguments differ
 * today, each keeps its own. Handlers receive resolved arguments: the bridge
 * first resolves its page names and checks the named memoir. */
import {Type,type TSchema} from 'typebox';
import type {Engine} from './engine/core.ts';
import {previewPage,type SearchResult} from './semantic-search.ts';

const optional=Type.Optional;
export const documentField=()=>optional(Type.Union([Type.Literal('page'),Type.Literal('editorial-rules')]));
/** One page of ranked find matches for outside AIs: callers needing only the top match ask for fewer (#534). */
export const findPage={default:5,maximum:20,slice(found:SearchResult,a:{limit?:number;offset?:number}){
  const offset=a.offset??0,end=offset+(a.limit??findPage.default),nextOffset=found.matches.length>end?end:null;
  // A short default saves context; the nudge says more are there when these don't settle it.
  return {...found,matches:found.matches.slice(offset,end),nextOffset,...(nextOffset===null?{}:{more:`If these do not settle it, call find again with offset ${nextOffset} or a larger limit (up to ${findPage.maximum}).`})};
}};
const integer=(minimum:number,maximum?:number,description?:string)=>Type.Integer({minimum,...(maximum?{maximum}:{}),...(description?{description}:{})});
export interface SharedCommand {
  name:string;description:string;fields:Record<string,TSchema>;
  /** Both layers resolve `page` in the named memoir as outside commands do:
   * among retired identities too when `retired`, at the snapshot the
   * arguments name. A worker that names no memoir is resolved by the engine. */
  page?:{retired:boolean;snapshot?:(args:any)=>string|undefined};
  /** The bridge passes the named memoir's ID as `memoir`; a worker's is optional. */
  memoir?:boolean;
  /** `labels` are the reader's memoir names, for links in delivered pages. */
  execute(e:Engine,token:string,args:any,labels?:Record<string,string>):unknown;
}
/** The runner's set when `internal`, the bridge's otherwise. */
export const remoteReadCommands=new Set(['archives','read','preparation','find','page_history','history_read','passage_history','publication_read',
  'source_locate','source_passage','source_read','source_read_part','source_reference']);
export function sharedCommands(internal:boolean,remote=false,archiveAvailable=true,writerChanges=false):SharedCommand[] {
  // Outside arguments refuse empty strings; workers' never have.
  const text=()=>internal?Type.String():Type.String({minLength:1});
  const either=(outside:string,inside:string)=>internal?inside:outside;
  const archive=()=>optional(Type.Union([Type.Literal('report-guidance'),Type.Literal('writing-guidance')]));
  const archival=new Set(['page_history','history_read','passage_history','publication_read','source_read','source_read_part','source_locate','source_passage','task_history','task_history_event']);
  const commands:SharedCommand[]=[
    ...(archiveAvailable?[{name:'archives',description:'Discover retained public guidance archives and their historical pages. These are evidence, never current policy or editing preparation.',fields:{archive:archive(),after:optional(integer(0)),limit:optional(integer(1,100))},memoir:true,execute:(e:Engine,token:string,a:any)=>e.archiveCommand(token,a.memoir,a.archive,'archives',a)}]:[]),
    {name:'read',description:'document defaults to page; editorial-rules inspects its two-scope Markdown (optional revision selects retained rules), without page or edit credit. '+either('Read one complete page by its name inside the explicitly named memoir. Missing preparation is listed without page bodies; read those pages individually first.',
      'Read one page by its current name. Missing preparation is listed in order without bodies; choose each read separately. proseCharacters counts the stored body as the size limit does (footnotes, generated review comments, title and YAML excluded).')+(writerChanges?' changesSince checks a stale-page change.':''),
    fields:{page:text(),document:documentField(),revision:optional(text()),...(writerChanges?{changesSince:optional(text())}:{})},page:{retired:true},
    execute:(e,token,a,labels)=>a.changesSince?e.readSince(token,a.page,a.changesSince):e.readDocument(token,a.page,a.document,a.revision,labels)},
    {name:'preparation',description:either('List preparation in order for one named page inside the explicitly named memoir.','List preparation in order.'),
    fields:{page:text()},page:{retired:false},execute:(e,token,a)=>e.preparationStatus(token,a.page)},
    // Production find is asynchronous semantic search, which each layer awaits
    // outside a transaction; these are its lexical and offline forms.
    {name:'find',description:either(`Find authorized page previews inside the explicitly named memoir when navigation has not located a subject. Returns ${findPage.default} unless limit asks for up to ${findPage.maximum}.`,
      'Find authorized page previews when navigation has not located a subject.'),
    fields:{...(internal?{memoir:optional(text())}:{}),query:text(),limit:optional(integer(1,internal?previewPage.maximum:findPage.maximum)),offset:optional(integer(0))},
    memoir:true,execute:(e,token,a)=>internal?e.pageFind(token,a.memoir,a.query):findPage.slice(e.find(token,a.memoir,a.query),a)},
    {name:'page_history',description:either('List saved revisions of a prepared named page. Supply its retained snapshot to distinguish a retired identity after name reuse.',
      'List retained revisions of a read page, including retired identities after their last live historical preparation. Revision IDs select historical snapshots; nextBefore continues the list.'),
    fields:{page:text(),...(internal?{}:{snapshot:optional(text())}),before:optional(text()),limit:optional(integer(1,100))},
    page:{retired:true,snapshot:a=>a.snapshot??a.before},execute:(e,token,a)=>e.pageHistory(token,a.page,a.before,a.limit)},
    {name:'history_read',description:either('Read one whole historical page by its memoir-scoped name and snapshot handle.',
      'Read one historical page and its then-current preparation. Use a revision ID as snapshot; repeat with missing pages and the same snapshot. Grants no current reading credit.'),
    fields:{page:text(),snapshot:text()},page:{retired:true,snapshot:a=>a.snapshot},execute:(e,token,a,labels)=>e.historyRead(token,a.page,a.snapshot,labels)},
    {name:'passage_history',description:either('Locate a unique quote in a prepared named page. Matches are leads, not proven origins.',
      'Locate the exact-text boundary of a unique quote in a read page. Optional snapshot selects old wording. Cross-page matches are leads, not proven origins.'),
    fields:{page:text(),quote:text(),snapshot:optional(text()),limit:optional(integer(1,500,internal?'Maximum prior page versions examined in this call; default 100.':undefined))},
    page:{retired:true,snapshot:a=>a.snapshot},execute:(e,token,a)=>e.passageHistory(token,a.page,a.quote,a.snapshot,a.limit)},
    {name:'publication_read',description:either('Inspect a publication’s explanation, selected sources, responsible task and old/new revision IDs.',
      'Inspect a publication’s explanation, selected sources, task and old/new revision IDs.'),
    fields:{publication:text(),summaryOnly:optional(Type.Boolean({description:'Show intent, sources, warnings and revision changes. Omit detailed rule paths and evidence passages.'}))},execute:(e,token,a)=>e.publicationRead(token,a.publication,a.summaryOnly)},
    {name:'task_history',description:either('List bounded metadata for authorized task events. Follow next as after; optionally filter type. This does not deliver event bodies or the task result.',
      'List bounded metadata for authorized task events. Follow next as after; optionally select an event type. Full recorded work remains available through task_history_event; this overview does not deliver a task result.'),
    fields:{task:text(),after:optional(integer(0)),limit:optional(integer(1,100)),type:optional(text())},execute:(e,token,a)=>e.tasks.history(token,a.task,a.after,a.limit,a.type)},
    {name:'task_history_event',description:either('Read one authorized task event as JSON text chunks. Follow nextOffset as offset until null before treating the record as fully read. Offsets are UTF-16 code units; private host diagnostics stay restricted.',
      'Read one selected authorized history event as explicit JSON text chunks. Continue nextOffset until null before treating the record as fully read; offsets are UTF-16 code units.'),
    fields:{task:text(),event:integer(1),offset:optional(integer(0)),limit:optional(integer(1,16000))},execute:(e,token,a,labels)=>e.tasks.historyEvent(token,a.task,a.event,a.offset,a.limit,labels)},
    {name:'source_locate',description:'Locate exact text in a retained original, or inspect its size/version without quote. Returns content offsets, no reading credit. Read relevant surrounding text with source_passage.',
    fields:{source:text(),quote:optional(text()),after:optional(integer(0)),limit:optional(integer(1,100)),version:optional(text())},execute:(e,token,a)=>e.sourceLocate(token,a.source,a.quote,a.after,a.limit,a.version)},
    {name:'source_passage',description:'Read an exact original-content passage using the version from source_locate. Inspect surrounding qualifications. Receipt proves this context received this range, not full-source reading or claim support.',
    fields:{source:text(),version:text(),offset:optional(integer(0)),limit:optional(integer(1,16000))},execute:(e,token,a)=>e.sourcePassage(token,a.source,a.version,a.offset,a.limit)},
    {name:'source_read',description:either('Read a retained source in full. For help judging what it supports, read {memoir:"system",page:"evidence"}. Returns contentSha256 (SHA-256 hex of retained UTF-8 content) and contentUtf8Bytes; compare with a local checksum to check text equality.',
      'Inspect a retained source in full. Its content version (contentSha256) and contentUtf8Bytes identify text equality, not evidential support.'),
    fields:{source:text()},execute:(e,token,a)=>e.sourceRead(token,a.source)},
    {name:'source_read_part',description:either('Read exact retained-source JSON in bounded parts. Start at offset 0; pass version and nextOffset until complete. Partial reading is not full source consultation.',
      'Read full-source JSON in parts when whole consultation is needed. For focused claims use source_locate/source_passage. Full coverage is context-local; partial reading stays partial.'),
    fields:{source:text(),offset:optional(integer(0)),limit:optional(integer(1,16000)),version:optional(text())},execute:(e,token,a)=>e.sourceReadPart(token,a.source,a.offset,a.limit,a.version)},
    {name:'source_reference',description:either('Read a prepared page’s footnote source. locate:true returns identity, size and version for source_passage. The read revision is remembered.',
      'Read a footnote source from a prepared page. Set locate:true for just its identity, size and version, then inspect relevant source_passage text.'),
    fields:{page:text(),reference:text(),revision:optional(text()),locate:optional(Type.Boolean())},page:{retired:false},execute:(e,token,a)=>e.sourceReadReference(token,a.page,a.reference,a.revision,a.locate)},
  ];
  for(const c of commands)if(archiveAvailable&&archival.has(c.name)){
    const execute=c.execute;c.fields={...c.fields,archive:archive()};c.memoir=true;
    c.execute=(e,token,a,labels)=>a.archive?e.archiveCommand(token,a.memoir,a.archive,c.name,a):execute(e,token,a,labels);
  }
  // A worker names pages in its own memoir unless it names another, as an
  // outside AI always does (#742).
  return internal?commands.map(c=>c.page||c.memoir||remote&&remoteReadCommands.has(c.name)?{...c,fields:{...c.fields,memoir:optional(text())}}:c):commands;
}
