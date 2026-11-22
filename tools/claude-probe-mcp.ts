/** Fictional MCP endpoint used only by the local Claude transport diagnostic. */
import {readFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
const payload=readFileSync(process.argv[2], 'utf8');
for await (const line of createInterface({input:process.stdin})) {
  let request:any;try {request=JSON.parse(line);} catch {continue;}
  if(request.id===undefined)continue;
  let result:any;
  switch(request.method) {
    case 'initialize': result={protocolVersion:request.params?.protocolVersion??'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'memoir-fictional-probe',version:'1'}};break;
    case 'ping': result={};break;
    case 'tools/list': result={tools:[{name:'read_probe',description:'Return the complete fictional transport test page.',_meta:{'anthropic/maxResultSizeChars':200000},inputSchema:{type:'object',properties:{},additionalProperties:false}}]};break;
    case 'tools/call':
      if(request.params?.name!=='read_probe') {process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32602,message:'Unknown fictional tool'}})+'\n');continue;}
      result={content:[{type:'text',text:payload}]};break;
    default:process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32601,message:'Method not found'}})+'\n');continue;
  }
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:request.id,result})+'\n');
}
