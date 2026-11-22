/** Print how much fixed teaching each role reads before its first decision:
 * the system pages its startup delivers (its entry page's preparation chain)
 * plus its tool definitions, in tokens. Pull requests report the change in
 * these numbers so growth stays visible (AGENTS.md, D-525). Tokens are counted
 * offline with OpenAI's o200k_base encoding (js-tiktoken, already a dependency);
 * other providers' tokenizers differ by a few tens of percent, so read them
 * as orders of magnitude. Offline: no engine, database or provider.
 * Usage: node tools/teaching-size.ts */
import {Tiktoken} from 'js-tiktoken/lite';
import o200k from 'js-tiktoken/ranks/o200k_base';
import {loadSystem,systemBody} from '../src/system.ts';
import {workerTools} from '../src/runner.ts';
import {contextTool,connectorTool} from '../src/memoir-tool.ts';
import {contextBinding,connectorBinding} from '../src/mcp-protocol.ts';
import {startupHeading} from '../src/memoir-client.ts';
import type {Role} from '../src/engine/core.ts';

const pages=new Map(loadSystem().map(p=>[p.name,p]));
const encoder=new Tiktoken(o200k);
const tokens=(value:unknown)=>encoder.encode(typeof value==='string'?value:JSON.stringify(value)).length;
const pageTokens=(name:string,context='external')=>{const p=pages.get(name)!;return tokens(`# ${p.title}\n\n${systemBody(p.body,p.views,context)}`);};
/** The engine's preparation order: parent first, then requires. */
function chain(name:string,done=new Set<string>()):string[]{
  if(done.has(name))return [];done.add(name);
  const p=pages.get(name);if(!p)throw Error(`Unknown system page ${name}`);
  return [...(p.parent?chain(p.parent,done):[]),...p.requires.flatMap((r:string)=>chain(r,done)),name];
}
const definition=(t:any)=>({name:t.name,description:t.description,parameters:t.parameters??t.inputSchema});
const rows=(['external','report','editor','reviewer'] as Role[]).map(role=>{
  const read=chain(role),teaching=read.reduce((n,p)=>n+pageTokens(p,role),0);
  const tools=role==='external'?tokens(definition(contextTool))+tokens(contextBinding):tokens(workerTools(undefined,'',role).map(definition));
  // The testing page as this role receives it in test mode (#701).
  return {role,pages:read.length,teachingTokens:teaching,toolTokens:tools,totalTokens:teaching+tools,testingTokens:pageTokens('testing',role)};
});
console.table(rows);
console.log(JSON.stringify({
  sumOfRoleTotals:rows.reduce((n,r)=>n+r.totalTokens,0),
  allSystemPagesTokens:[...pages.keys()].reduce((n,p)=>n+pageTokens(p),0),
  dogfoodAddsTokens:pageTokens('testing'),
  // What an OAuth connector host (ChatGPT, Claude.ai) receives in place of the external row's toolTokens.
  connectorToolTokens:tokens(definition(connectorTool))+tokens(connectorBinding)}));

// Transport totals keep the existing role/category figures comparable. These
// count the Memoir MCP client's startup heading separately with one
// fixed-length example ID, and use each transport's actual tool/initialization
// text. Test additions remain the separate dogfoodAddsTokens category above.
console.table(([
  {transport:'bearer',tool:contextTool,binding:contextBinding},
  {transport:'oauth',tool:connectorTool,binding:connectorBinding}
] as const).map(({transport,tool,binding})=>{
  const teachingTokens=chain('external').reduce((n,p)=>n+pageTokens(p),0);
  const toolTokens=tokens(definition(tool))+tokens(binding);
  const identityTokens=tokens(startupHeading('c-example'));
  return {transport,teachingTokens,toolTokens,identityTokens,totalTokens:teachingTokens+toolTokens+identityTokens};
}));
