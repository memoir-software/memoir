import type {DatabaseSync} from 'node:sqlite';
import {contentRevision,pageName,type Page} from './pages.ts';
import {replaceWikiLinks} from './wiki-links.ts';
import {id} from './store.ts';

/** The reason of the revisions this migration writes: one boundary per memoir. */
export const pageNamesReason='system-update:page-names';
/** Page names no longer keep `:`, `|`, `[` or `]` from their titles, because
 * `[[a:b]]` names page b of the memoir bound as a. Pages named before that
 * change kept those characters, so links to them were stored as `[[p_…]]`.
 * This converts current state once, in the caller's transaction:
 *
 * - each active page of every ordinary and auxiliary memoir whose name is not
 *   derived from its title gets the derived name, as a new revision; titles
 *   stay, unless the derived name is already another page's in that memoir,
 *   when the title gains " (2)" (or the next free number);
 * - links in other pages' bodies to a renamed page are spelled by its new name
 *   in its own memoir and by its ID from another memoir, as saving stores them;
 *   their content revisions, which bind link targets rather than spellings,
 *   stay the same;
 * - held drafts get the same names and spellings, and reading credit, draft
 *   credit, draft bases, protections and delivered links carry over to the
 *   renamed versions, whose content is unchanged.
 *
 * Stable page IDs stay. Historical revisions, publications, reviews, events,
 * receipts and model input are never rewritten (model input is
 * content-addressed). System pages have explicit names and are left alone.
 * Running it again changes nothing. It reads storage version 2 rows:
 * content-migration.ts runs it before converting. */
export function migratePageNames(db:DatabaseSync) {
  const load=(kind:string)=>(db.prepare(`SELECT id,actor,data FROM records WHERE kind=? AND state='active' AND memoir<>'system' ORDER BY rowid`)
    .all(kind) as {id:string;actor:string;data:string}[]).map(r=>({id:r.id,actor:r.actor,page:JSON.parse(r.data) as Page}));
  const pages=load('page'),drafts=load('draft');
  const memoirOf=new Map(pages.map(({page})=>[page.id,page.memoir]));
  const key=(memoir:string,name:string)=>`${memoir}\0${name}`;
  const taken=new Set(pages.filter(({page})=>page.name===pageName(page.title)).map(({page})=>key(page.memoir,page.name)));
  const renamed=new Map<string,{title:string;name:string;from:string}>();
  for(const {page} of pages){
    if(page.name===pageName(page.title))continue;
    let title=page.title;
    for(let n=2;!pageName(title)||taken.has(key(page.memoir,pageName(title)));n++)title=`${page.title} (${n})`;
    taken.add(key(page.memoir,pageName(title)));renamed.set(page.id,{title,name:pageName(title),from:page.title});
  }
  const counts=new Map<string,{renamed:number;retitled:number;linksRewritten:number;pagesRelinked:number;drafts:number}>();
  const count=(memoir:string)=>{let c=counts.get(memoir);if(!c)counts.set(memoir,c={renamed:0,retitled:0,linksRewritten:0,pagesRelinked:0,drafts:0});return c;};
  const respell=(p:Page,names:Map<string,{name:string}>,memoirs:Map<string,string>)=>{
    let links=0;
    const body=replaceWikiLinks(p.body,(text,arrow,raw,_offset,index)=>{
      const target=p.links[index]?.target,to=target&&names.get(target);if(!to)return text;
      const spelling=memoirs.get(target)===p.memoir?to.name:target;
      if(raw===spelling)return text;
      links++;return `${arrow??''}[[${spelling}]]`;
    },p.links.length);
    return {body,links};
  };
  const updateRecord=db.prepare('UPDATE records SET data=? WHERE id=?');
  const insertRevision=db.prepare("INSERT INTO records VALUES(?,'revision',?,'',?,'active',?)");
  const insertHistory=db.prepare('INSERT INTO history_order(revision,memoir,page,reason) VALUES(?,?,?,?)');
  const carryCredits=db.prepare('UPDATE credits SET revision=? WHERE page=? AND revision=?');
  // Records that name the version a context read or based its draft on.
  const carryRecords=db.prepare(`UPDATE records SET data=json_set(data,'$.revision',?) WHERE parent=?
    AND kind IN ('draft-credit','draft-base','read-links','reparented','freeze') AND json_extract(data,'$.revision')=?`);
  const carry=(page:string,from:string,to:string)=>{if(from===to)return;carryCredits.run(to,page,from);carryRecords.run(to,page,from);};
  for(const {page:p} of pages){
    const name=renamed.get(p.id),{body,links}=respell(p,renamed,memoirOf);
    if(!name&&!links)continue;
    const next={...p,title:name?.title??p.title,name:name?.name??p.name,body};next.revision=contentRevision(next);
    const c=count(p.memoir);c.linksRewritten+=links;
    if(name){c.renamed++;if(name.title!==p.title)c.retitled++;}else c.pagesRelinked++;
    updateRecord.run(JSON.stringify(next),p.id);
    const revision=id('rev');
    insertRevision.run(revision,p.memoir,p.id,JSON.stringify({page:next,reason:pageNamesReason}));
    insertHistory.run(revision,p.memoir,p.id,pageNamesReason);
    carry(p.id,p.revision,next.revision);
  }
  // A held draft lives in its owner's graph: published pages and that
  // owner's other drafts, which may themselves be new pages renamed here.
  const owners=new Map<string,typeof drafts>();
  for(const d of drafts)owners.set(d.actor,[...owners.get(d.actor)??[],d]);
  for(const held of owners.values()){
    const names=new Map<string,{name:string}>(renamed),memoirs=new Map(memoirOf),titles=new Map<string,{title:string;name:string}>();
    for(const {page:d} of held){
      memoirs.set(d.id,d.memoir);
      const published=renamed.get(d.id),title=published&&d.title===published.from?published.title:d.title;
      const derived=pageName(title)||d.name;
      if(derived!==d.name||title!==d.title)titles.set(d.id,{title,name:derived});
      if(published||derived!==d.name)names.set(d.id,{name:derived});
    }
    for(const {id:record,page:d} of held){
      const retitled=titles.get(d.id),{body,links}=respell(d,names,memoirs);
      if(!retitled&&!links)continue;
      const next={...d,...retitled,body};next.revision=contentRevision(next);
      count(d.memoir).drafts++;
      updateRecord.run(JSON.stringify(next),record);
      carry(d.id,d.revision,next.revision);
    }
  }
  return Object.fromEntries([...counts].sort(([a],[b])=>a.localeCompare(b)));
}
