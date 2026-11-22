/** Pure structural comparison of already-authorized frozen views. It confers no
 * authority and performs no lookup, delivery or publication. */
import type {Page} from './pages.ts';
export function stageStructure(old:Map<string,Page>,proposed:Map<string,Page>,candidate:Page[],retired:Page[]=[],summarizeUnchanged=false) {
    const stage=[...new Set([...candidate,...retired].map(p=>p.id))].filter(id=>old.has(id)||proposed.has(id));
    // The only differences between these two frozen views are the candidate
    // and retirements. For a prose-only stage every relationship, including
    // those entering from outside, therefore has its published identity.
    const placement=(p:Page)=>[p.title,p.name,p.parent,p.requires,p.links];
    if(summarizeUnchanged&&!retired.length&&candidate.every(p=>{
      const before=old.get(p.id),after=proposed.get(p.id);
      return before&&after&&JSON.stringify(placement(before))===JSON.stringify(placement(after));
    }))return {unchanged:true,detail:'For the full frozen map use publication_review_part with this token and structure:true.'};
    const inStage=new Set(stage),outside:Record<string,string>={};
    const visible=(ids:string[])=>ids.filter(id=>{const p=proposed.get(id)??old.get(id);if(p&&!inStage.has(id))outside[id]=p.title;return !!p;});
    const pair=<T>(a:T|undefined,b:T|undefined)=>a===undefined?b:b===undefined||JSON.stringify(a)===JSON.stringify(b)?a:{old:a,new:b};
    const delta=(a:string[],b:string[])=>{const kept=b.filter(x=>a.includes(x)),added=b.filter(x=>!a.includes(x)),removed=a.filter(x=>!b.includes(x));
      return kept.length||added.length||removed.length?{...(kept.length?{kept}:{}),...(added.length?{added}:{}),...(removed.length?{removed}:{})}:undefined;};
    const links=(p:Page|undefined,door:boolean)=>visible([...new Set((p?.links??[]).filter(l=>l.door===door).map(l=>l.target))]);
    // Pages outside the stage keep their own text; their doors and
    // requirements into it can still appear or vanish with the stage.
    const into=(graph:Map<string,Page>,target:string,kind:'doors'|'requires')=>visible([...graph.values()].filter(q=>!inStage.has(q.id)&&
      (kind==='requires'?q.requires.includes(target):q.links.some(l=>l.door&&l.target===target))).map(q=>q.id));
    const pages=stage.map(id=>{
      const o=old.get(id),n=proposed.get(id);
      const entry={id,title:pair(o?.title,n?.title),body:!o?'new':!n?'retired':o.body===n.body?'same':'changed',
        parent:pair(o?visible(o.parent?[o.parent]:[])[0]??null:undefined,n?visible(n.parent?[n.parent]:[])[0]??null:undefined),
        requires:pair(o&&visible(o.requires),n&&visible(n.requires)),children:delta(links(o,false),links(n,false)),doors:delta(links(o,true),links(n,true)),
        doorsIn:delta(into(old,id,'doors'),into(proposed,id,'doors')),requiredBy:delta(into(old,id,'requires'),into(proposed,id,'requires'))};
      return Object.fromEntries(Object.entries(entry).filter(([,v])=>v!==undefined));
    });
    return {pages,outside};
  }
