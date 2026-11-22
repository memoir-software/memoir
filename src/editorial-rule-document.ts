import {fail} from './store.ts';

export type DocumentKind='page'|'editorial-rules';
export type EditorialRules={thisPage:string;everythingBelow:string;exclusions?:{scope:'this-page'|'subtree';text:string;message:string}[]};
export const emptyRuleDocument='# This page\n\n# Everything below';

/** Absent or removed policy has no scopes. Present policy is always the
 * same validated Markdown document that writers and reviewers inspect. */
export function rulesFromText(text:string|null|undefined):EditorialRules|null {
  return text==null?null:parseRuleDocument(text);
}

/** One document, with two explicit scopes. Exclusions are Markdown sections,
 * not a second mutation interface; their references remain checked authority. */
export function ruleDocument(rules:EditorialRules|null,message=(id:string)=>id):string {
  const section=(scope:'this-page'|'subtree',text:string)=>[text.trim(),...(rules?.exclusions??[]).filter(e=>e.scope===scope)
    .map(e=>`## Exclusion (owner message: ${message(e.message)})\n\n${e.text.trim()}`)].filter(Boolean).join('\n\n');
  return [['# This page',section('this-page',rules?.thisPage??'')],['# Everything below',section('subtree',rules?.everythingBelow??'')]]
    .map(parts=>parts.filter(Boolean).join('\n\n')).join('\n\n');
}

/** Parse the structural headings outside fenced code. No YAML or alternate
 * heading spelling may silently change scope. Ordinary subheadings are free;
 * declared exclusions come last in their scope so rendering preserves order. */
export function parseRuleDocument(markdown:string):EditorialRules {
  const invalid=()=>fail('editorial_rules_structure','Use exactly # This page followed by # Everything below, each once. Put exclusions last in their scope under ## Exclusion (owner message: <message>). Use ATX headings and no raw HTML outside code fences. Both scopes may be empty to remove the rules.');
  if(typeof markdown!=='string')return invalid();
  const lines=markdown.replace(/\r\n?/g,'\n').split('\n');
  const rules:EditorialRules={thisPage:'',everythingBelow:''},parts:string[][]=[[],[]];
  let scope=-1,fence:{mark:string;length:number}|undefined,exclusion:NonNullable<EditorialRules['exclusions']>[number]|undefined;
  const finishExclusion=()=>{if(exclusion){exclusion.text=exclusion.text.trim();if(!exclusion.text)invalid();(rules.exclusions??=[]).push(exclusion);exclusion=undefined;}};
  const append=(line:string)=>{if(scope<0){if(line.trim())invalid();return;}if(exclusion)exclusion.text+=line+'\n';else parts[scope].push(line);};
  let exclusionsStarted=false;
  for(const line of lines){
    const delimiter=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if(fence){append(line);if(delimiter&&delimiter[1][0]===fence.mark&&delimiter[1].length>=fence.length&&!delimiter[2].trim())fence=undefined;continue;}
    if(delimiter){if(delimiter[1][0]==='`'&&delimiter[2].includes('`'))invalid();fence={mark:delimiter[1][0],length:delimiter[1].length};append(line);continue;}
    if(/<[!/?A-Za-z]/.test(line))invalid();
    const heading=/^ {0,3}(#{1,6})(?:[ \t]+|$)(.*)$/.exec(line);
    if(heading?.[1]==='#'){
      if(line!==(scope===-1?'# This page':scope===0?'# Everything below':''))invalid();
      finishExclusion();scope++;exclusionsStarted=false;continue;
    }
    if(heading&&/^(?:This page|Everything below)(?:[ \t]+#+)?[ \t]*$/i.test(heading[2]))invalid();
    // Setext headings can otherwise visually compete with the scope markers.
    if(/^ {0,3}(?:=+|-+)[ \t]*$/.test(line)&&line.trim())invalid();
    if(heading?.[1]==='##'){
      const declared=/^## Exclusion \(owner message: ([^\s()]+)\)$/.exec(line);
      if(declared){if(scope<0)invalid();finishExclusion();exclusion={scope:scope===0?'this-page':'subtree',message:declared[1],text:''};exclusionsStarted=true;continue;}
      if(exclusionsStarted||/^exclusion\b/i.test(heading[2]))invalid();
    }
    else if(heading&&/^exclusion\b/i.test(heading[2]))invalid();
    append(line);
  }
  if(fence||scope!==1)invalid();finishExclusion();
  rules.thisPage=parts[0].join('\n').trim();rules.everythingBelow=parts[1].join('\n').trim();
  return rules;
}
