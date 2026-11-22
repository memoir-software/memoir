import {citations,stripDefinitions,type Page} from './pages.ts';
import {digest} from './store.ts';
import {maskCode} from './wiki-links.ts';

export interface CitationPassage {
  page:string;
  /** Local labels of the warned citations this excerpt locates, in order. */
  references:string[];
  passage:string;
  passageTruncated?:boolean;
  /** Another proposed page that gained citations to this source while this
   * page lost them: the citation probably moved there, reworded (#527). */
  movedTo?:string;
}

const marker=/\[\^[^\]]+\]/g,boundary=/(?<=[.!?])\s+|\r?\n/;
const plain=(text:string)=>text.replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/,'').replace(/\s+/g,' ').trim();

/** Each inline citation on a page, with its paragraph bounds, a bounded
 * locating window, and a key from the cited sentence around it. */
function occurrences(page:Page) {
  const refs=citations(page.body),text=stripDefinitions(page.body,true);
  const paragraphs=[...text.matchAll(/\r?\n[ \t]*\r?\n/g)];
  let paragraph=0,paragraphStart=0;
  return [...maskCode(text).matchAll(/\[\^([^\]]+)\]/g)].map(m=>{
    const offset=m.index!;
    while(paragraph<paragraphs.length&&paragraphs[paragraph].index!<offset){const separator=paragraphs[paragraph++];paragraphStart=separator.index!+separator[0].length;}
    const paragraphEnd=paragraphs[paragraph]?.index??text.length;
    // Repeating a whole long paragraph for each citation makes the delivered
    // review quadratic. Give a bounded locating excerpt; history retains it all.
    const from=Math.max(paragraphStart,offset-360),to=Math.min(paragraphEnd,offset+240);
    // Strip markers first: they usually sit between a sentence's end and the next.
    const preceding=text.slice(paragraphStart,offset).replace(marker,''),
      before=preceding.split(boundary).filter(s=>plain(s)).at(-1)??'',
      after=/[.!?]["')\]]*\s*$/.test(preceding)?'':text.slice(offset+m[0].length,paragraphEnd).replace(marker,'').split(boundary)[0];
    return {page:page.id,reference:m[1],source:refs.get(m[1])!,text,paragraphStart,paragraphEnd,from,to,key:`${plain(before)}\u0000${plain(after)}`};
  });
}
type Occurrence=ReturnType<typeof occurrences>[number];

/** Each inline citation on a page, with a locating excerpt of its paragraph. */
export function citationOccurrences(page:Page) {
  return occurrences(page).map(o=>({page:o.page,reference:o.reference,source:o.source,passage:o.text.slice(o.from,o.to).trim()}));
}

/** One excerpt per run of overlapping windows in a paragraph, so neighbouring
 * citations share their text instead of repeating it. */
function excerpts(list:Occurrence[],movedTo=new Map<Occurrence,string>()):CitationPassage[] {
  const out:(CitationPassage&{o:Occurrence;to:number})[]=[];
  for(const o of list){
    const last=out.at(-1),moved=movedTo.get(o);
    if(last&&last.page===o.page&&last.movedTo===moved&&last.o.paragraphStart===o.paragraphStart&&o.from<=last.to){
      last.to=Math.max(last.to,o.to);if(!last.references.includes(o.reference))last.references.push(o.reference);
    }else out.push({page:o.page,references:[o.reference],passage:'',...(moved?{movedTo:moved}:{}),o,to:o.to});
  }
  return out.map(({o,to,...e})=>({...e,passage:o.text.slice(o.from,to).trim(),...(o.from>o.paragraphStart||to<o.paragraphEnd?{passageTruncated:true}:{})}));
}

const words=(key:string)=>new Set(key.toLowerCase().match(/[\p{L}\p{N}]+/gu));
function similarity(x:Occurrence,y:Occurrence) {
  const a=words(x.key),b=words(y.key);let shared=0;for(const w of a)if(b.has(w))shared++;
  return shared/Math.max(1,a.size+b.size-shared);
}

/** Unmatched old citations a page lost that another proposed page's gain
 * offsets, paired by the most similar unclaimed new citation there (#527).
 * Each page moves at most its loss; each destination receives at most its gain. */
function moves(old:Occurrence[],unmatched:Occurrence[],now:Occurrence[],remaining:Occurrence[]) {
  const count=(list:Occurrence[])=>{const m=new Map<string,number>();for(const o of list)m.set(o.page,(m.get(o.page)??0)+1);return m;};
  const before=count(old),after=count(now),loss=new Map<string,number>(),gain=new Map<string,number>();
  for(const [page,n] of before)if(n>(after.get(page)??0))loss.set(page,n-(after.get(page)??0));
  for(const [page,n] of after)if(n>(before.get(page)??0))gain.set(page,n-(before.get(page)??0));
  const pairs=unmatched.flatMap((o,i)=>loss.has(o.page)?remaining.flatMap((n,j)=>n.page!==o.page&&gain.has(n.page)?[{o,n,i,j,score:similarity(o,n)}]:[]):[])
    .sort((x,y)=>y.score-x.score||x.i-y.i||x.j-y.j);
  const movedTo=new Map<Occurrence,string>(),used=new Set<Occurrence>();
  for(const {o,n} of pairs){
    if(movedTo.has(o)||used.has(n)||!loss.get(o.page)||!gain.get(n.page))continue;
    movedTo.set(o,n.page);used.add(n);loss.set(o.page,loss.get(o.page)!-1);gain.set(n.page,gain.get(n.page)!-1);
  }
  return movedTo;
}

/** Sources cited fewer times across `to` than across `from`, counting every
 * occurrence (#127, D-527). Sentences play no part in the counts: moving or
 * rewording cited text keeps them. Passages locate only the `from` citations
 * whose cited sentence has no unclaimed match among the `to` citations of that
 * source, preferring the same page; preserved and moved neighbours are omitted
 * (#358). A passage whose page's loss another proposed page's gain offsets
 * names that page as movedTo: within one candidate it moved rather than
 * vanished (#527). The full old pages remain readable in history. */
function fewer(from:Page[],to:Page[],moved=true) {
  const a=from.flatMap(occurrences),b=to.flatMap(occurrences);
  return [...new Set(a.map(o=>o.source))].map(source=>{
    const old=a.filter(o=>o.source===source),now=b.filter(o=>o.source===source),remaining=[...now];
    const claim=(o:Occurrence,samePage:boolean)=>{const i=remaining.findIndex(n=>n.key===o.key&&(!samePage||n.page===o.page));if(i>=0)remaining.splice(i,1);return i>=0;};
    const unmatched=old.filter(o=>!claim(o,true)).filter(o=>!claim(o,false));
    return {source,before:old.length,after:now.length,passages:excerpts(unmatched,moved?moves(old,unmatched,now,remaining):undefined)};
  }).filter(w=>w.after<w.before);
}

/** Sources the proposed pages cite more often than the old ones: these need commit evidence. */
export function addedCitations(before:Page[],after:Page[]) {
  return fewer(after,before,false).map(({source,passages})=>({source,passages}));
}

const excerptLimit=5;
type Warning=ReturnType<typeof citationRemovals>[number];

/** A warning as delivered: excerpts for at most five passages, unattributed
 * losses before movedTo ones, and the rest located by page and labels, grouped
 * per page and destination (#527). Stored reviews keep every excerpt. */
export function boundedWarning<W extends Warning>(w:W):W&{passageCount?:number;morePassages?:Omit<CitationPassage,'passage'|'passageTruncated'>[]} {
  if(w.passages.length<=excerptLimit)return w;
  const shown=new Set([...w.passages.filter(p=>!p.movedTo),...w.passages.filter(p=>p.movedTo)].slice(0,excerptLimit)),more:Omit<CitationPassage,'passage'|'passageTruncated'>[]=[];
  for(const p of w.passages)if(!shown.has(p)){
    const group=more.find(m=>m.page===p.page&&m.movedTo===p.movedTo);
    if(group)group.references.push(...p.references.filter(r=>!group.references.includes(r)));
    else more.push({page:p.page,references:[...p.references],...(p.movedTo?{movedTo:p.movedTo}:{})});
  }
  return {...w,passages:w.passages.filter(p=>shown.has(p)),passageCount:w.passages.length,morePassages:more};
}

/** Delivered warnings, with a note when any passage list was bounded. */
export function deliveredWarnings<W extends Warning>(warnings:W[]) {
  const out=warnings.map(boundedWarning);
  return {warnings:out,...(out.some(w=>w.morePassages)?{warningPassages:`A warning with more than ${excerptLimit} passages excerpts ${excerptLimit}, losses without movedTo first; passageCount counts all of them, and morePassages locates the rest by old page and citation label. Read those old pages with read to check them.`}:{})};
}

/** One warning for each source cited fewer times after the change than before. */
export function citationRemovals(before:Page[],after:Page[],review:string) {
  return fewer(before,after).map(warning=>({id:`citation_${digest(JSON.stringify([review,warning.source]))}`,...warning}));
}
