import {Check} from 'typebox/value';

/** One name per concept (#262): a review returns `token`, so the review
 * parts and commit take `token`. Earlier spellings stay accepted for sessions and
 * clients that learned them (D-524); schemas and teaching show only the
 * current ones. */
const tokenCommands=['publication_commit','publication_review_part'];
export function currentArguments(name:string,args:any):any {
  if(!args||typeof args!=='object'||Array.isArray(args))return args;
  if(tokenCommands.includes(name)&&'review' in args&&!('token' in args)){const {review,...rest}=args;return {...rest,token:review};}
  // task_history lists each event's seq; task_history_event takes it as event.
  if(name==='task_history_event'&&'seq' in args&&!('event' in args)){const {seq,...rest}=args;return {...rest,event:seq};}
  return args;
}
/** A retired argument's one-sentence recovery, when a refused call still
 * sends it. Auxiliary memories are named as memoirs (#742). */
export const retiredArguments:Record<string,string>={memory:'memory is retired: name the memoir instead, such as personal-editor-memory.'};
export const retiredSentences=(unexpected:string[])=>unexpected.filter(key=>Object.hasOwn(retiredArguments,key)).map(key=>` ${retiredArguments[key]}`).join('');
/** Input names shown back, bounded in count and length since they are input. */
export function boundedNames(names:string[]){
  return {shown:names.slice(0,8).map(key=>key.length>64?key.slice(0,64)+'…':key),more:Math.max(0,names.length-8)};
}
/** What is wrong with arguments a schema refused, by name only, never by
 * value: required names absent, present names whose property schema fails,
 * and names the schema does not list. Every argument refusal, outside or
 * internal, starts from this one diagnosis. */
export function argumentFaults(schema:any,args:unknown){
  const properties=schema?.properties??{},object=!!args&&typeof args==='object'&&!Array.isArray(args);
  const given=object?args as Record<string,unknown>:{};
  return {missing:(schema?.required??[] as string[]).filter((key:string)=>!Object.hasOwn(given,key)),
    invalid:Object.keys(properties).filter(key=>Object.hasOwn(given,key)&&!Check(properties[key],given[key])),
    unexpected:Object.keys(given).filter(key=>!Object.hasOwn(properties,key))};
}
