/** An advisory paragraph-level comparison of a page's published and proposed
 * markdown (#130). Paragraphs are blank-line separated blocks compared
 * exactly. Edited paragraphs come as {old,new} pairs, insertions as {new},
 * deletions as {old}, and a paragraph deleted in one place and inserted
 * unchanged in another as {moved}, in proposed order. unchanged counts
 * paragraphs kept in place. Shown text is bounded by the limit and, unless a
 * caller who asked for it gives another bound, by the proposed text's own
 * length. Requested comparisons can skip matching lines at the edges
 * of an edit. Pairs still over budget narrow to the differing words.
 * An ellipsis marks skipped context. Changes too big to show count in
 * omitted and smaller changes after them can still appear. The full
 * text stays authoritative. This comparison grants no reading credit. */
export type ParagraphChange={old:string;new:string}|{old:string}|{new:string}|{moved:string};
export type ParagraphChanges={unchanged:number;changes:ParagraphChange[];omitted?:number};
export const changedParagraphsLimit=2000;
// A comparison asked for page by page (diff:true) shows up to this much.
export const requestedParagraphsLimit=8000;
// Beyond this many middle comparisons, the differing middle is one block.
const comparisonLimit=40000;

export function paragraphs(text:string) {
  return text.split(/\n[ \t]*\n/).map(p=>p.trim()).filter(Boolean);
}

export function paragraphChanges(before:string,after:string,limit=changedParagraphsLimit,bound=Math.min(limit,after.length)):ParagraphChanges {
  return compare(before,after,bound,false);
}

/** Only explicit page comparisons focus on changed lines. Other callers
 * share budgets across documents or need the full paragraph counts. */
export function requestedParagraphChanges(before:string,after:string):ParagraphChanges {
  return compare(before,after,requestedParagraphsLimit,true);
}

function commonEdges(a:string[],b:string[]) {
  let start=0,end=0;
  while(start<a.length&&start<b.length&&a[start]===b[start])start++;
  while(end<a.length-start&&end<b.length-start&&a[a.length-1-end]===b[b.length-1-end])end++;
  return {start,end};
}

function changedLines(old:string,next:string) {
  const a=old.split('\n'),b=next.split('\n');
  let {start,end}=commonEdges(a,b);
  // A pure insertion or deletion needs an anchor on the shorter side.
  if(start+end===Math.min(a.length,b.length)){
    if(start)start--;else end--;
  }
  const excerpt=(lines:string[])=>(start?'…\n':'')+lines.slice(start,lines.length-end).join('\n')+(end?'\n…':'');
  return {old:excerpt(a),new:excerpt(b)};
}

function compare(before:string,after:string,bound:number,focusLines:boolean):ParagraphChanges {
  const a=paragraphs(before),b=paragraphs(after),{start,end}=commonEdges(a,b);
  const x=a.slice(start,a.length-end),y=b.slice(start,b.length-end);
  // Edit script over the differing middle: kept, deleted or inserted.
  const ops:{op:'same'|'old'|'new';text:string}[]=[];
  if(x.length*y.length<=comparisonLimit){
    const lcs=Array.from({length:x.length+1},()=>new Array<number>(y.length+1).fill(0));
    for(let i=x.length-1;i>=0;i--)for(let j=y.length-1;j>=0;j--)lcs[i][j]=x[i]===y[j]?lcs[i+1][j+1]+1:Math.max(lcs[i+1][j],lcs[i][j+1]);
    let i=0,j=0;
    while(i<x.length||j<y.length){
      if(i<x.length&&j<y.length&&x[i]===y[j]){ops.push({op:'same',text:x[i]});i++;j++;}
      else if(j<y.length&&(i===x.length||lcs[i][j+1]>=lcs[i+1][j]))ops.push({op:'new',text:y[j++]});
      else ops.push({op:'old',text:x[i++]});
    }
  }else ops.push(...x.map(text=>({op:'old' as const,text})),...y.map(text=>({op:'new' as const,text})));
  // A deleted paragraph inserted unchanged elsewhere moved.
  const deleted=new Map<string,number>();
  for(const o of ops)if(o.op==='old')deleted.set(o.text,(deleted.get(o.text)??0)+1);
  const moved=new Map<string,number>();
  for(const o of ops)if(o.op==='new'&&(deleted.get(o.text)??0)>(moved.get(o.text)??0))moved.set(o.text,(moved.get(o.text)??0)+1);
  const changes:ParagraphChange[]=[],skip=new Map(moved),place=new Map(moved);
  let olds:string[]=[],news:string[]=[];
  const flush=()=>{for(let k=0;k<Math.max(olds.length,news.length);k++)changes.push(k<olds.length&&k<news.length?{old:olds[k],new:news[k]}:k<olds.length?{old:olds[k]}:{new:news[k]});olds=[];news=[];};
  for(const o of ops){
    if(o.op==='same'){flush();continue;}
    const pending=(o.op==='old'?skip:place).get(o.text)??0;
    if(pending){(o.op==='old'?skip:place).set(o.text,pending-1);if(o.op==='new'){flush();changes.push({moved:o.text});}continue;}
    (o.op==='old'?olds:news).push(o.text);
  }
  flush();
  // One large change does not hide the smaller ones after it (#130).
  let shown=0;const kept:ParagraphChange[]=[];
  const size=(c:ParagraphChange)=>Object.values(c).reduce((n,t)=>n+t.length,0);
  for(const change of changes){
    let c=change;
    if('old' in change&&'new' in change){
      if(focusLines&&(change.old.includes('\n')||change.new.includes('\n')))c=changedLines(change.old,change.new);
      if(shown+size(c)>bound)c=narrowed(change.old,change.new);
    }
    if(shown+size(c)>bound)continue;
    shown+=size(c);kept.push(c);
  }
  return {unchanged:a.length-x.length+ops.filter(o=>o.op==='same').length,changes:kept,...(kept.length<changes.length?{omitted:changes.length-kept.length}:{})};
}

/** An edit without its common leading and trailing words. */
function narrowed(old:string,next:string) {
  let start=0,end=0;
  while(start<old.length&&start<next.length&&old[start]===next[start])start++;
  while(end<old.length-start&&end<next.length-start&&old[old.length-1-end]===next[next.length-1-end])end++;
  // Keep whole words: widen to the whitespace before and after the difference.
  while(start>0&&!/\s/.test(old[start-1]))start--;
  const stop=(t:string)=>{let i=t.length-end;while(i<t.length&&!/\s/.test(t[i]))i++;return i;};
  const cut=(t:string,i:number)=>`${start?'…':''}${t.slice(start,i)}${i<t.length?'…':''}`;
  return {old:cut(old,stop(old)),new:cut(next,stop(next))};
}

export type ParagraphCounts={unchanged?:number;edited?:number;added?:number;removed?:number;moved?:number;sameBody?:true};
/** The default review summary of a page's paragraph changes (#130): nonzero
 * counts of the whole comparison, never bounded, and sameBody when the stored
 * bodies are byte-identical (a pure rename or move). */
export function paragraphCounts(before:string,after:string,sameBody:boolean):ParagraphCounts {
  const {unchanged,changes}=paragraphChanges(before,after,Infinity,Infinity),counts:Record<string,number>={unchanged};
  for(const c of changes){const kind='moved' in c?'moved':'old' in c&&'new' in c?'edited':'new' in c?'added':'removed';counts[kind]=(counts[kind]??0)+1;}
  return {...Object.fromEntries(Object.entries(counts).filter(([,n])=>n)),...(sameBody?{sameBody:true}:{})};
}
