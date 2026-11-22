/** Exact passage eligibility shared by the live producer and historical
 * conversion. This is a text computation only; callers own authority,
 * actual-context preparation, identity and the published-base transition. */
import {applyPassageEdits} from './pages.ts';
export function rebasePassages(before:string,after:string,batches:readonly (readonly {old:string;new:string}[])[]):string|undefined {
  const around=(text:string,start:number,end:number)=>{const a=text.lastIndexOf('\n\n',start-1),b=text.indexOf('\n\n',end);return text.slice(a<0?0:a,b<0?text.length:b).trim();};
  const lines=(text:string,start:number,end:number)=>(start===0||text[start-1]==='\n')&&(end===text.length||text[end]==='\n'||text[end-1]==='\n')
    &&text.slice(start,end).split('\n').every(line=>!line||/^\s*([-*+]|\d+[.)])\s|^#{1,6}\s/.test(line));
  for(const batch of batches){
    for(const {old} of batch){const at=after.indexOf(old),from=before.indexOf(old);
      if(at<0||after.indexOf(old,at+1)>=0||from<0)return undefined;
      if(!lines(after,at,at+old.length)&&around(before,from,from+old.length)!==around(after,at,at+old.length))return undefined;}
    try{before=applyPassageEdits(before,[...batch]);after=applyPassageEdits(after,[...batch]);}catch{return undefined;}
  }
  return after;
}
