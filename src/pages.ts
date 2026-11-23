import {maskCode,replaceWikiLinks,wikiLinks} from './wiki-links.ts';
import {stripReviewMarkers} from './dated-reviews.ts';
import { parseDocument, stringify } from 'yaml';
import { digest, fail } from './store.ts';
export interface Page {
  id: string; memoir: string; title: string; name: string; body: string;
  parent: string | null; requires: string[]; links: {target:string; door:boolean}[];
  revision: string; updated: string;
}
/** A page's name is its title lowercased with dashes for spaces. Characters
 * of wiki-link syntax are dropped with the spaces and dashes around them, so
 * `[[a:b]]` always means page b of the memoir bound as a. */
export const pageName = (title: string) => title.toLowerCase().split(/[\s-]*[:|[\]]+[\s-]*/).filter(Boolean).join(' ').replaceAll(' ', '-');
function formatError(code:string, issue:string, expected:unknown):never {
  fail(code,JSON.stringify({error:code,issue,expected,help:{operation:'read',arguments:{page:'sys_publish'}}}));
}
export function parsePage(markdown: string): {title:string; body:string; requires:string[]} {
  const front = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  if (!front) formatError('page_format','missing_yaml_front_matter','---\nrequires: []\n---');
  const m = /^(?:[ \t]*\r?\n)*#[ \t]+([^\r\n]+)\r?\n+([\s\S]*)$/.exec(markdown.slice(front[0].length));
  if (!m || !m[1].trim()) formatError('page_format','missing_markdown_title_heading','# Title after the closing YAML delimiter');
  const doc = parseDocument(front[1], {uniqueKeys:true, maxAliasCount:0} as any);
  if (doc.errors.length) fail('metadata', doc.errors[0].message);
  const meta = doc.toJS({maxAliasCount:0}) ?? {};
  if (typeof meta !== 'object' || Array.isArray(meta)) formatError('metadata','not_a_mapping',{allowedFields:['requires']});
  if (Object.keys(meta).some(k=>k!=='requires')) formatError('metadata','unsupported_fields',{allowedFields:['requires'],invalidFields:Object.keys(meta).filter(k=>k!=='requires')});
  const requires = meta.requires ?? [];
  if (!Array.isArray(requires) || requires.some(x=>typeof x!=='string') || new Set(requires).size!==requires.length) fail('requirements');
  const body = m[2].trim();
  // Parsing also serves inspection of old pages. The current minimum is a
  // writing rule: untouched published pages remain readable as they are.
  validateNarrative(body,0);
  return {title:m[1].trim(), body, requires};
}
export const NARRATIVE_MINIMUM=500;
/** The opening prose counted for the writing floor, including on older readable pages. */
export function narrativeOpening(body:string):string {
  const narrative=body.trim().split(/\n\s*\n/,1)[0];
  return stripReviewMarkers(stripDefinitions(narrative)).replace(/\[\^[^\]]+\]/g,'').replace(/#remind\/\d{4}-\d{2}-\d{2}/g,'').trim();
}
/** Validate only a page being written, not its untouched ancestors or siblings.
 * Citation markers and dated-review tags do not supply introductory prose. */
export function validateNarrative(body:string,minimum=NARRATIVE_MINIMUM,page?:string) {
  const prose=narrativeOpening(body);
  const characters=prose.length;
  const issue=!prose?'missing_opening_paragraph':/\[\[|\]\(|\[[^\]]+\]\s*\[|<(?:https?:\/\/|mailto:)/i.test(prose)?'link_in_opening_paragraph':
    !/[.!?](\s|$)/.test(prose)?'no_complete_sentence':characters<minimum?'opening_too_short':undefined;
  if(issue)fail('narrative',{issue,...(page?{page}:{}),...(issue==='opening_too_short'?{characters,minimumCharacters:minimum}:{}),message:{
    missing_opening_paragraph:'Begin the body, after the title, with a useful opening paragraph of linkless prose.',
    link_in_opening_paragraph:'The whole first paragraph (up to the first blank line) must be linkless prose. Move its links into a later paragraph, separated by a blank line, with the reason to visit beside each.',
    no_complete_sentence:'The first paragraph (up to the first blank line) must contain at least one complete sentence ending in ., ! or ?.',
    opening_too_short:`The opening paragraph needs at least ${minimum} characters of useful linkless context, excluding citation markers and review tags. Explain the subject and background needed for what follows, without padding or repeating the body. This applies to every edited page, including a parent changed only to repair a link.`}[issue],
    help:{operation:'read',arguments:{page:'sys_draft-format'}}});
}
export function renderPage(p: Pick<Page,'title'|'body'|'requires'>, ordinary = false) {
  const body = ordinary ? stripReviewMarkers(stripDefinitions(p.body)) : p.body;
  return `${ordinary ? "" : `---\n${stringify({requires:p.requires})}---\n`}# ${p.title}\n\n${body}\n`;
}
export function stripDefinitions(body: string, preserveOffsets=false) {
  const result=body.replace(/^\[\^[^\]]+\]:[^\n]*(?:\n[ \t]+[^\n]*)*/gm,text=>preserveOffsets?' '.repeat(text.length):'');
  return preserveOffsets?result:result.trim();
}
function definitionFormat(reference: string, listed: boolean): never {
  return fail('missing_citation', {reference, issue:'definition_format', message:
    `The definition of [^${reference}] ${listed?'lists more than one source ID':'does not start with one retained source ID'}. Each footnote definition names exactly one source, as [^label]: and its ID as a tool returned it (s-…), with an optional short description; give each source its own label and marker.`,
    help:{operation:'read',arguments:{page:'sys_publish'}}});
}
/** A source handle as a footnote definition may cite it. */
export const sourceHandle=/(?<![A-Za-z0-9_-])s-[a-z0-9]{6}(?![A-Za-z0-9_-])/g;
/** Footnote definitions as stored: a definition may cite the `s-` handle a
 * worker's tools return, and is stored with the source ID it names, so page
 * text keeps one durable form (#807). An unknown handle cites nothing. */
export function storedCitations(body: string, source: (handle: string) => string | undefined) {
  return body.replace(/^(\[\^([^\]]+)\]:[ \t]+)(s-[a-z0-9]{6})(?![A-Za-z0-9_-])/gm, (_text, prefix, reference, handle) => prefix + (source(handle) ??
    fail('missing_citation', {reference, source:handle, issue:'unknown_source', message:
      `[^${reference}] cites ${handle}, which names no source. Copy the source ID exactly as a tool returned it. Nothing was saved.`,
      help:{operation:'read',arguments:{page:'sys_publish'}}})));
}
/** Footnote definitions as an internal worker reads them: each stored source
 * ID as its `s-` handle, the one spelling the worker's tools return (#867).
 * storedCitations turns it back into the ID on writing. */
export function deliveredCitations(body: string, handle: (source: string) => string) {
  return body.replace(/^(\[\^[^\]]+\]:[ \t]+)(s_[0-9a-f]{32})(?![A-Za-z0-9_-])/gm, (_text, prefix, source) => prefix + handle(source));
}
/** Writing also refuses a description that begins with another source ID,
 * which would otherwise cite only the first; reading tolerates older pages. */
export function citations(body: string, writing = false): Map<string,string> {
  const definitions = new Map<string,string>();
  for (const m of body.matchAll(/^\[\^([^\]]+)\]:[ \t]+(s_[a-zA-Z0-9_-]+)(?:[ \t]([^\r\n]*))?\r?$/gm)) {
    if (definitions.has(m[1])) fail('duplicate_citation', {reference:m[1]});
    if (writing && /^[ \t]*(s_[a-zA-Z0-9_-]|s-[a-z0-9]{6}(?![A-Za-z0-9_-]))/.test(m[3] ?? '')) definitionFormat(m[1], true);
    definitions.set(m[1],m[2]);
  }
  const used = new Map<string,string>();
  // A marker inside inline or fenced code is an example, not a citation.
  for (const m of maskCode(stripDefinitions(body)).matchAll(/\[\^([^\]]+)\]/g)) {
    const source = definitions.get(m[1]);
    if (!source) {
      // A definition line that exists but does not parse is usually several
      // sources under one label; say so instead of calling it missing.
      if (body.split('\n').some(line => line.startsWith(`[^${m[1]}]:`))) definitionFormat(m[1], false);
      fail('missing_citation', {reference:m[1], issue:'missing_definition', message:
        `[^${m[1]}] has no definition. Add a line [^${m[1]}]: s-… naming its retained source, or remove the marker.`,
        help:{operation:'read',arguments:{page:'sys_publish'}}});
    }
    used.set(m[1],source);
  }
  return used;
}
export function proseLength(body: string) {
  const text=stripReviewMarkers(stripDefinitions(body));
  return text.length-[...maskCode(text).matchAll(/\[\^[^\]]+\]/g)].reduce((n,m)=>n+m[0].length,0);
}
/** Names are presentation; the parallel link entries bind identities. A written
 * page also turns a same-memoir identifier into the target's readable name, so an
 * index never stores `[[p_…]]`, which tells its readers nothing (#138). A link
 * into another memoir is stored by identity; readers see the name their own
 * memoir's binding gives it (#282). */
export function refreshLinkNames(p:Page, graph:Pick<Map<string,Page>,'get'>, readable=false):string {
  return replaceWikiLinks(p.body,(text,arrow,raw,_offset,index)=>{
    const link=p.links[index],target=link&&graph.get(link.target);
    if(readable&&target&&target.memoir!==p.memoir)return `${arrow??''}[[${target.id}]]`;
    if(!target||raw===target.id&&!(readable&&target.memoir===p.memoir&&p.memoir!=='system'))return text;
    return `${arrow??''}[[${target.name}]]`;
  },p.links.length);
}
/** The paragraph or list item around each link from `p` to `target`: how this
 * page introduces it to an arriving reader. */
export function linkPassages(p:Page, target:string, limit=600) {
  return wikiLinks(p.body,p.links.length).filter(m=>p.links[m.binding]?.target===target).map(m=>{
    const start=p.body.lastIndexOf('\n\n',m.index)+1,end=p.body.indexOf('\n\n',m.index);
    const block=p.body.slice(start,end<0?undefined:end),at=m.index-start;
    // Within a list, the item holding the link is its description.
    const item=/^ {0,3}(?:[-+*]|\d{1,9}[.)])\s/m.test(block)?[...block.matchAll(/^ {0,3}(?:[-+*]|\d{1,9}[.)])\s/gm)].map(x=>x.index).filter(i=>i<=at).pop():undefined;
    const from=item??0,next=item===undefined?-1:block.slice(at).search(/\n {0,3}(?:[-+*]|\d{1,9}[.)])\s/);
    let passage=block.slice(from,next<0?undefined:at+next);
    // A long paragraph keeps the text nearest the link.
    if(passage.length>limit){const s=Math.max(0,Math.min(at-from-limit/2,passage.length-limit));passage=(s?'…':'')+passage.slice(s,s+limit)+(s+limit<passage.length?'…':'');}
    return {door:!!m[1],passage:passage.trim()};
  });
}
export function contentRevision(p: Omit<Page,'revision'|'updated'>) {
  const body=replaceWikiLinks(p.body,(text,arrow,_raw,_offset,index)=>{
    const link=p.links[index];return link?`${arrow??''}[[${link.target}]]`:text;
  },p.links.length,true);
  // Mechanical name rewrites retain content time and reading credit. Do not
  // hash an earlier revision or update time carried by a full Page object.
  return digest(JSON.stringify({id:p.id,memoir:p.memoir,title:p.title,name:p.name,body,parent:p.parent,requires:p.requires,links:p.links}));
}
/** A revision ignores link spellings, so reading credit and freshness survive
 * a mechanical rename; it does not identify the text a reader was given. Any
 * result that omits text as already delivered, calls it the same, or counts a
 * page as changed compares the stored text as well (#873). */
export function sameText(a: Omit<Page,'revision'|'updated'>, b: Omit<Page,'revision'|'updated'>) {
  return a.body===b.body&&contentRevision(a)===contentRevision(b);
}
/** Replace exact passages of a page's delivered markdown (#351). Each old
 * passage must occur exactly once in that base and edits may not overlap;
 * nothing is merged or guessed, and one bad edit applies none. */
export function applyPassageEdits(base: string, edits: {old:string; new:string}[]) {
  const refuse=(edit:number,issue:string,message:string,extra={}):never=>fail('passage_edit',{edit,issue,...extra,message:`Nothing was saved. ${message}`});
  const spans=edits.map((edit,index)=>{
    if(!edit.old)refuse(index,'empty_old','Each old passage must be nonempty. To insert, include neighbouring text in both old and new.');
    let count=0,at=-1;
    for(let i=base.indexOf(edit.old);i>=0;i=base.indexOf(edit.old,i+1)){if(!count)at=i;count++;}
    if(count!==1)refuse(index,count?'ambiguous':'not_found',count?`edits[${index}].old occurs ${count} times. Include enough surrounding text that it occurs once.`
      :`edits[${index}].old does not occur in that revision. Copy it exactly from the page as delivered, including Markdown, spacing and line breaks.`,{occurrences:count});
    return {index,start:at,end:at+edit.old.length,text:edit.new};
  }).sort((a,b)=>a.start-b.start);
  for(let i=1;i<spans.length;i++)if(spans[i].start<spans[i-1].end)
    refuse(spans[i].index,'overlap',`edits[${spans[i-1].index}] and edits[${spans[i].index}] overlap. Combine them into one edit.`);
  return spans.reduceRight((text,span)=>text.slice(0,span.start)+span.text+text.slice(span.end),base);
}
