/** The one tool an outside host sees (D-517). Each call names a command and
 * its arguments; Memoir's system pages teach the commands, starting from the
 * pages startup delivers. The commands themselves are the ordinary bridge
 * operations behind this wrapper, which answers `help` from the bridge's own
 * argument schemas. The command API supplies the context ID and call key. */
import {pageHeadroom} from './command-contract.ts';
import {supportRule} from './refusals.ts';
import {currentArguments,argumentFaults,boundedNames,retiredSentences} from './argument-names.ts';

export const memoirToolName='memoir';
/** The tool the Memoir MCP client (client-mcp.ts) offers: startup issues
 * a context ID the AI passes on every later call (D-532 item 7). */
export const contextTool={name:memoirToolName,
  description:'Memoir memory. Call {"command":"startup"} first, then pass the context ID it returns on every call: {"command":"read","context":"…","arguments":{…}}. A helper or sub-agent calls startup itself. The pages startup returns teach the commands.',
  inputSchema:{type:'object',properties:{command:{type:'string',minLength:1},context:{type:'string',minLength:1},arguments:{type:'object'}},required:['command'],additionalProperties:false},
  // MCP treats an unannotated tool as destructive and open-world, which makes
  // Codex and ChatGPT Work always ask. Memoir saves are sent messages, not deletions,
  // within one server. Not read-only: the project decided on October 17, 2026 to
  // keep one tool rather than split reads out.
  annotations:{destructiveHint:false,openWorldHint:false},
  _meta:{'anthropic/maxResultSizeChars':pageHeadroom}};
/** The same tool for OAuth connector hosts (ChatGPT, Claude.ai). The server
 * instructions say what Memoir is and to start it first; this description
 * only says how, and startup's result teaches the rest (decided 2026-10-21:
 * the two complement each other and repeat nothing). History: #401, #407, #599. */
export const connectorTool={...contextTool,
  description:'Begin with {"command":"startup"}; its result explains everything else.',
  inputSchema:{...contextTool.inputSchema,properties:{...contextTool.inputSchema.properties,
    context:{type:'string',minLength:1,description:'The context ID startup returned in this chat; reuse it for later calls in the same chat.'}}}};
/** The system page that teaches each command beyond its catalog line in
 * `commands`. Tests require every bridge command here and on both pages. */
export const commandTeaching:Record<string,string>={
  startup:'commands',status:'commands',read:'external',read_with_preparation:'commands',preparation:'commands',find:'external',help:'commands',
  contribute:'report-help',message:'owner-management',feedback:'testing',source:'source-help',unsent:'unsent',send:'unsent',wait:'unsent',sent:'unsent',
  failure_notices:'recovery',
  archives:'history-versions',source_locate:'evidence-help',source_passage:'evidence-help',source_reference:'evidence-help',source_read:'evidence-help',source_read_part:'evidence-help',passage_history:'history-versions',page_history:'history-versions',history_read:'history-detail',publication_read:'history-detail',task_inspect:'work-evidence',task_history:'work-evidence',task_history_event:'work-evidence',
  onboarding:'onboarding',editor_status:'owner',editor_inbox:'owner',editor_activity:'owner',editor_explore:'owner',editor_page_usage:'owner',
  editorial_view:'commands-inspect',
  memoirs:'commands-inspect',monitor:'commands-inspect',structure:'commands-inspect',reading_sample:'commands-inspect',page_view:'commands-inspect',message_read:'inbox',message_done:'inbox',inbox:'inbox',held:'inbox',idle_time:'unsent',
};
// Answered here from the bridge's schemas; never forwarded.
const helpDefinition={name:'help',inputSchema:{type:'object',properties:{command:{type:'string',minLength:1}},required:[]}};
const refusal=(error:string,detail:Record<string,unknown>)=>({isError:true,content:[{type:'text' as const,text:JSON.stringify({error,...detail})}]});
const page=(name:string)=>({memoir:'system',page:commandTeaching[name]??'commands'});
/** The faults of refused arguments as sentences, by name only. */
export function faultSentences(faults:{missing:string[];invalid:string[];unexpected:string[]}):string {
  const sentence=(names:string[],one:string,many:string)=>{
    if(!names.length)return '';const {shown,more}=boundedNames(names);
    return ` ${names.length>1?many:one}${shown.join(', ')}${more?` and ${more} more`:''}.`;
  };
  return sentence(faults.missing,'Missing argument: ','Missing arguments: ')+sentence(faults.invalid,'Invalid value for ','Invalid values for ')+
    sentence(faults.unexpected,'Unexpected argument: ','Unexpected arguments: ')+retiredSentences(faults.unexpected);
}
/** Exact arguments of one command. */
function argumentsOf(definition:any){
  const schema=definition.inputSchema??{};
  return {arguments:schema.properties??{},required:schema.required??[]};
}
/** The one refusal of arguments a command's schema refused, on every
 * outside route: what is wrong by name, then the exact schema and teaching
 * to correct it. `message` replaces the first sentence when the command
 * gave a more specific one. */
export function argumentRefusal(name:string,definition:any,args:unknown,message?:string){
  const faults=argumentFaults(definition.inputSchema,currentArguments(name,args));
  // A contribution without a readable `sources` gets the rule itself, not only the schema.
  const first=message??(name==='contribute'&&[...faults.missing,...faults.invalid].includes('sources')?supportRule:`These arguments do not match ${name}. Nothing was done. Correct them using arguments and required below.`);
  return refusal('invalid_arguments',{message:first+faultSentences(faults),command:name,...argumentsOf(definition),teaching:page(name)});
}
export interface MemoirCommands {list():Promise<{tools:any[]}>;call(name:string,args:any,context:string,key:string):Promise<any>;}
export class MemoirTool {
  private commands?:any[];
  private readonly inner:MemoirCommands;
  constructor(inner:MemoirCommands){this.inner=inner;}
  private async definitions(refresh=false){
    if(refresh||!this.commands)this.commands=[...(await this.inner.list()).tools,helpDefinition];
    return this.commands;
  }
  /** Transport failures still throw, after the remote client has waited
   * through any restart; Memoir refusals return as tool results. */
  async call(name:string,args:any,context:string,key:string):Promise<any>{
    // A restarted server may offer a command this session has not listed yet.
    let definitions=await this.definitions();
    if(!definitions.some(d=>d.name===name)||(name==='help'&&args.command!==undefined&&!definitions.some(d=>d.name===args.command)))definitions=await this.definitions(true);
    const commands=definitions.map(d=>d.name);
    const unknown=()=>unknownCommand(commands);
    const definition=definitions.find(d=>d.name===name);
    if(!definition)return unknown();
    if(name==='help'){
      if(args.command===undefined)return {content:[{type:'text',text:JSON.stringify({commands,teaching:page('help'),usage:'help({command:"read"}) gives one command\'s exact arguments.'})}]};
      const asked=definitions.find(d=>d.name===args.command);
      return asked?{content:[{type:'text',text:JSON.stringify({command:asked.name,...argumentsOf(asked),teaching:page(asked.name)})}]}:unknown();
    }
    const result=await this.inner.call(name,args,context,key);
    return commandResult(name,definition,args,result);
  }
}

export const unknownCommand=(commands:string[])=>refusal('unknown_command',{message:'That command is not available on this connection. Use one of commands; the pages startup delivers explain them.',commands,teaching:page('help')});
/** A protected local command runs inside its delivery transaction: the same
 * lookup and argument guidance as `call`, with nothing awaited. */
export function localCommand(definitions:any[],name:string,args:any,execute:()=>any){
  const definition=definitions.find(d=>d.name===name);
  if(!definition)return unknownCommand([...definitions.map(d=>d.name),helpDefinition.name]);
  return commandResult(name,definition,args,execute());
}
/** Keep argument-schema guidance identical for async commands and local startup. */
export function commandResult(name:string,definition:any,args:any,result:any){
  if(!result?.isError)return result;
  // A bare argument refusal gives the exact schema and teaching to correct it.
  let detail:any;try{detail=JSON.parse(result.content[0].text);}catch{return result;}
  if(detail?.error!=='invalid_arguments')return result;
  return {...result,...argumentRefusal(name,definition,args,detail.message&&detail.message!=='invalid_arguments'?detail.message:undefined)};
}
