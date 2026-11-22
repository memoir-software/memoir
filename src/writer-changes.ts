/** A writer can check this exact replacement against text already read.
 * Locations refer to the original Markdown (UTF-16 offsets, like passage
 * reads). The surrounding text is unchanged and helps locate repeated words. */
export interface WriterChange {
  offset:number;
  preceding:string;
  beforeMarkdown:string;
  afterMarkdown:string;
  following:string;
}

const contextCharacters=80;
const splitsPair=(s:string,i:number)=>i>0&&i<s.length&&/[\uD800-\uDBFF]/.test(s[i-1])&&/[\uDC00-\uDFFF]/.test(s[i]);

/** Whole matching lines anchor disjoint edits. Unique lines in increasing
 * order suffice: an ambiguous alignment merely makes the changed region
 * larger. Every unmatched region is kept, including whitespace and EOF. */
function anchors(text:string) {
  const positions=new Map<string,number>();
  for(const line of text.matchAll(/[^\n]*\n|[^\n]+$/g)){
    positions.set(line[0],positions.has(line[0])?-1:line.index);
  }
  return positions;
}

/** Keep a longest ordered sequence, so a moved line near the start does
 * not conceal a much larger unchanged section later in the page. */
function matchingLines(before:string,after:string){
  const positions=anchors(after),matches:{oldAt:number;newAt:number;length:number;previous:number}[]=[];
  const ends:number[]=[];
  for(const [line,oldAt] of anchors(before)){
    const newAt=positions.get(line);
    if(oldAt<0||newAt===undefined||newAt<0)continue;
    let low=0,high=ends.length;
    while(low<high){
      const mid=Math.floor((low+high)/2);
      if(matches[ends[mid]].newAt<newAt)low=mid+1;
      else high=mid;
    }
    const previous=low?ends[low-1]:-1;
    ends[low]=matches.length;
    matches.push({oldAt,newAt,length:line.length,previous});
  }
  const ordered:typeof matches=[];
  for(let index=ends.at(-1)??-1;index>=0;index=matches[index].previous)ordered.push(matches[index]);
  return ordered.reverse();
}

/** Return a complete, replay-checked change, or require the full page.
 * The budget selects the presentation only. Never truncate a replacement. */
export function writerChanges(before:string,after:string,budget=6000):WriterChange[]|undefined {
  if(before===after)return [];
  const changes:WriterChange[]=[];
  let oldStart=0,newStart=0,remaining=budget;
  function replace(oldEnd:number,newEnd:number){
    const oldStop=oldEnd,newStop=newEnd;
    let start=oldStart,fromNew=newStart;
    while(start<oldEnd&&fromNew<newEnd&&before[start]===after[fromNew]){start++;fromNew++;}
    if(start===oldEnd&&fromNew===newEnd)return;
    if(splitsPair(before,start)||splitsPair(after,fromNew)){start--;fromNew--;}
    while(oldEnd>start&&newEnd>fromNew&&before[oldEnd-1]===after[newEnd-1]){oldEnd--;newEnd--;}
    if(splitsPair(before,oldEnd)||splitsPair(after,newEnd)){oldEnd++;newEnd++;}
    // Show changed words as words, even when they share a prefix or suffix.
    const word=(c:string)=>/[\p{L}\p{N}\p{M}_]/u.test(c);
    while(start>oldStart&&fromNew>newStart&&word(before[start-1])&&(word(before[start]??'')||word(after[fromNew]??''))){start--;fromNew--;}
    while(oldEnd<oldStop&&newEnd<newStop&&word(before[oldEnd])&&(word(before[oldEnd-1]??'')||word(after[newEnd-1]??''))){oldEnd++;newEnd++;}
    let left=Math.max(0,start-contextCharacters),right=Math.min(before.length,oldEnd+contextCharacters);
    if(splitsPair(before,left))left--;
    if(splitsPair(before,right))right++;
    remaining-=right-left+newEnd-fromNew;
    if(remaining>=0)changes.push({offset:start,preceding:before.slice(left,start),beforeMarkdown:before.slice(start,oldEnd),
      afterMarkdown:after.slice(fromNew,newEnd),following:before.slice(oldEnd,right)});
  }
  for(const {oldAt,newAt,length} of matchingLines(before,after)){
    replace(oldAt,newAt);
    if(remaining<0)return undefined;
    oldStart=oldAt+length;newStart=newAt+length;
  }
  replace(before.length,after.length);
  if(remaining<0)return undefined;
  let cursor=0;
  const reconstructed:string[]=[];
  for(const change of changes){
    if(change.offset<cursor||!before.startsWith(change.beforeMarkdown,change.offset))return undefined;
    reconstructed.push(before.slice(cursor,change.offset),change.afterMarkdown);
    cursor=change.offset+change.beforeMarkdown.length;
  }
  reconstructed.push(before.slice(cursor));
  return reconstructed.join('')===after?changes:undefined;
}
