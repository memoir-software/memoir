/** Advisory correction-round comparison. The caller supplies its authorized
 * frozen pages and rendering; this pure helper grants no reading authority. */
import {sameText,type Page} from './pages.ts';
import {paragraphChanges,requestedParagraphsLimit} from './paragraph-diff.ts';

export function stageComparison(previous:Page[]|undefined,render:(page:Page,version:'previous'|'current')=>string,allowed:(page:Page)=>boolean=()=>true){
  if(!previous)return ()=>({});
  const before=new Map(previous.map(p=>[p.id,p])),budget={left:requestedParagraphsLimit};
  return (p:Page)=>{
    if(!allowed(p))return {};
    const was=before.get(p.id);if(!was)return {sincePreviousReview:'new'};
    if(sameText(was,p))return {sincePreviousReview:'same'};
    const changes=paragraphChanges(render(was,'previous'),render(p,'current'),budget.left);
    budget.left-=changes.changes.reduce((n,c)=>n+Object.values(c).reduce((m,t)=>m+t.length,0),0);
    return {sincePreviousReview:changes};
  };
}
