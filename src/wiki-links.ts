/** Recognize inline code and top-level Markdown fences, not a complete Markdown
 * grammar (nested containers and indented code are outside this scanner). Keep
 * original offsets so presentation never rewrites the recognized examples. */
export function maskCode(body:string) {
  let fence='',masked='',prose='';
  const inline=(text:string)=>{
    const runs=[...text.matchAll(/`+/g)],spans:{start:number;end:number}[]=[];
    for(let i=0;i<runs.length;i++) {
      let slashes=0;for(let k=runs[i].index-1;k>=0&&text[k]==='\\';k--)slashes++;
      if(slashes%2)continue;
      let j=i+1;while(j<runs.length&&runs[j][0].length!==runs[i][0].length)j++;
      if(j<runs.length){spans.push({start:runs[i].index,end:runs[j].index+runs[j][0].length});i=j;}
    }
    for(const span of spans.reverse())text=text.slice(0,span.start)+text.slice(span.start,span.end).replace(/[^\r\n]/g,' ')+text.slice(span.end);
    return text;
  };
  const flush=()=>{masked+=inline(prose);prose='';};
  for(const line of body.split(/(?<=\n)/)) {
    const candidate=/^ {0,3}(`{3,}|~{3,})([^\r\n]*)/.exec(line);
    const closing=candidate&&fence&&candidate[1][0]===fence[0]&&candidate[1].length>=fence.length&&/^[ \t]*$/.test(candidate[2]);
    if(fence){masked+=line.replace(/[^\r\n]/g,' ');if(closing)fence='';continue;}
    if(candidate&&(candidate[1][0]!=='`'||!candidate[2].includes('`'))){flush();fence=candidate[1];masked+=line.replace(/[^\r\n]/g,' ');continue;}
    if(!line.trim()){flush();masked+=line;continue;}
    if(/^ {0,3}(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,}|=+|-+)[ \t]*\r?\n?$/.test(line)){flush();masked+=line;continue;}
    // These starts delimit inline blocks, even without a blank separator.
    if(/^ {0,3}(?:#{1,6}\s|>|[-+*]\s|\d{1,9}[.)]\s)/.test(line))flush();
    prose+=line;
    if(/^ {0,3}#{1,6}\s/.test(line))flush();
  }
  flush();
  return masked;
}
/** Live wiki links: those outside the code maskCode recognizes. */
export function wikiLinks(body:string,retainedLinks?:number,legacyLiterals=false) {
  const masked=maskCode(body);
  const raw=[...body.matchAll(/(→\s*)?\[\[([^\]]+)\]\]/g)];
  // Pre-fix pages can retain bindings for code examples. Consume their original
  // positions without treating those examples as live links or moving bindings.
  // Hashing and integrity inspection explicitly retain the old full syntax.
  const visible=[...masked.matchAll(/(→\s*)?\[\[([^\]]+)\]\]/g)].map(match=>{
    // An arrow cannot bridge a masked example: retain the untouched gap and
    // recognize the bracketed target by itself instead.
    if(body.slice(match.index,match.index+match[0].length)!==match[0]){
      const offset=match[0].indexOf('[[');match.index+=offset;match[0]=match[0].slice(offset);match[1]=undefined!;
    }
    return match;
  });
  const legacy=retainedLinks!==undefined&&raw.length===retainedLinks&&raw.length>visible.length;
  const positions=new Map(raw.map((match,index)=>[match.index,index]));
  return (legacy&&legacyLiterals?raw:visible).map((match,index)=>Object.assign(match,{
    binding:legacy?(positions.get(match.index)??-1):index,
  }));
}
export function replaceWikiLinks(body:string,replace:(text:string,arrow:string|undefined,raw:string,offset:number,binding:number)=>string,retainedLinks?:number,legacyLiterals=false) {
  let result='',end=0;
  for(const match of wikiLinks(body,retainedLinks,legacyLiterals)){
    result+=body.slice(end,match.index)+replace(match[0],match[1],match[2],match.index,match.binding);end=match.index+match[0].length;
  }
  return result+body.slice(end);
}
/** How AIs see a link whose page is retired, so a plain name always means a
 * live page (#954). The spaces keep it from being any page's name. */
const retired=' (retired)';
export const retiredLink=(name:string)=>name+retired;
/** The name a retired spelling stands for, or undefined for a plain name. */
export const retiredName=(spelling:string)=>spelling.endsWith(retired)?spelling.slice(0,-retired.length):undefined;
