import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {startup,payload,toolName,inspectWire,createSink,probeEnv,sandboxProfile,child,verifySandbox} from '../tools/claude-native-probe.ts';
const body=():any=>({messages:[{role:'user',content:startup},{role:'assistant',content:[{type:'tool_use',id:'memoir_probe_read',name:toolName,input:{}}]},
 {role:'user',content:[{type:'tool_result',tool_use_id:'memoir_probe_read',content:[{type:'text',text:payload}]}]}]});
test('provider comparison checks full text, original call, roles and order',()=>{
 assert.equal(inspectWire(body()).order,true);assert.equal(inspectWire(body()).resultExact,true);
 const b=body();b.messages[2].content[0].content[0].text=payload.replace('Fictional row 600','Changed row 600');assert.equal(inspectWire(b).resultExact,false);
 b.messages.reverse();assert.equal(inspectWire(b).order,false);
 const c=body();c.messages[1].role='user';assert.equal(inspectWire(c).call,false);
 c.messages[1].role='assistant';c.messages.push(c.messages[1]);assert.equal(inspectWire(c).call,false);
 assert.equal(inspectWire({}).startup,false);
});
test('duplicate, absent, truncated and file-substitution results fail exact delivery',()=>{
 const b=body();b.messages.push(b.messages[2]);assert.equal(inspectWire(b).resultExact,false);assert.equal(inspectWire(b).payloadIntact,false);b.messages.pop();
 for(const replacement of [payload.slice(0,100),'/tmp/full-result.txt','']){b.messages[2].content[0].content[0].text=replacement;assert.equal(inspectWire(b).resultExact,false);assert.equal(inspectWire(b).payloadIntact,false);}
 b.messages[2].content[0].tool_use_id='another-call';assert.equal(inspectWire(b).resultCount,0);
});
test('sink scripts a call, continuation and bounded refusal without forwarding',async()=>{
 const captures:any[]=[];const sink=await createSink(c=>captures.push(c),2);try{
 const request=(b:any,path='/v1/messages')=>fetch(sink.url+path,{method:'POST',body:JSON.stringify(b)});
 const first:any=await (await request({model:'fictional',tools:[{name:toolName}]})).json();assert.equal(first.content[0].name,toolName);
 const second:any=await (await request(body(),'/v1/messages?beta=true')).json();assert.equal(second.stop_reason,'end_turn');assert.equal(inspectWire(captures[1].body).order,true);
 assert.equal((await request({})).status,429);assert.equal((await request({},'/unknown')).status,404);
 }finally{await sink.close();}
});
test('scripted stream emits the complete event sequence',async()=>{
 const sink=await createSink(()=>{});try{
 const r=await fetch(sink.url+'/v1/messages',{method:'POST',body:JSON.stringify({model:'fictional',stream:true,tools:[{name:toolName}]})});
 const events=(await r.text()).trim().split('\n\n').map(s=>JSON.parse(s.split('\ndata: ')[1]));
 assert.deepEqual(events.map(e=>e.type),['message_start','content_block_start','content_block_delta','content_block_stop','message_delta','message_stop']);
 assert.equal(events[2].delta.partial_json,'{}');assert.equal(events[4].delta.stop_reason,'tool_use');
 }finally{await sink.close();}
});
test('environment contains no inherited credentials and refuses remote endpoint',()=>{
 const e=probeEnv('/tmp/probe','http://127.0.0.1:1234');assert.equal(e.ANTHROPIC_AUTH_TOKEN,undefined);assert.equal(e.HOME,undefined);assert.equal(e.CLAUDE_CONFIG_DIR,'/tmp/probe/config');assert.match(e.ANTHROPIC_API_KEY!,/not-a-credential/);
 for(const u of ['https://example.com','http://localhost:1234','http://127.0.0.1','http://a:b@127.0.0.1:1234'])assert.throws(()=>probeEnv('/tmp/p',u));
 assert.throws(()=>sandboxProfile(0));assert.throws(()=>sandboxProfile(NaN));
});
test('default diagnostic invocation launches no Claude process',async()=>{
 const r=await child(process.execPath,['tools/claude-native-probe.ts'],resolve('.'),{PATH:process.env.PATH});assert.equal(r.code,0);assert.match(r.stdout,/only with explicit --run-native/);
});
test('timeout also terminates descendants holding output pipes',async()=>{
 const script=`require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'});setInterval(()=>{},1000);`;
 const start=Date.now();const r=await child(process.execPath,['-e',script],resolve('.'),{},100);assert.equal(r.timedOut,true);assert.ok(Date.now()-start<3000);
});
test('completed timeout cleanup never signals the same group again',async(t)=>{
 const kill=process.kill.bind(process);let calls=0;
 t.mock.method(process,'kill',((pid:number,signal:any)=>{if(signal==='SIGKILL'&&++calls>1)throw Object.assign(Error('Repeated group kill'),{code:'EPERM'});return kill(pid,signal);}) as typeof process.kill);
 const r=await child(process.execPath,['-e','setInterval(()=>{},1000)'],resolve('.'),{},100);
 assert.equal(r.timedOut,true);assert.equal(calls,1);
});
test('OS containment permits one recorder port and denies another',{skip:process.platform!=='darwin'},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'memoir-probe-'));mkdirSync(join(dir,'tmp'));const sink=await createSink(()=>{});
 try{const profile=join(dir,'network.sb');writeFileSync(profile,sandboxProfile(sink.port));assert.deepEqual(await verifySandbox(profile,dir,probeEnv(dir,sink.url),sink.port),{allowedPortConnected:true,otherLoopbackPortDenied:true});}finally{await sink.close();}
});

test('protected block survives added host blocks; arbitrary suffix or quoted placement refuses',()=>{
 const b=body();b.messages[2].content[0].content[0].text=payload+'\n';b.messages[2].content[0].content.push({type:'text',text:'Host context measurement'});
 assert.equal(inspectWire(b).payloadIntact,true);assert.equal(inspectWire(b).resultExact,false);assert.equal(inspectWire(b).hostAddedBlocks,1);
 for(const t of ['quote: '+payload,payload+'\n\n',payload+' altered',payload.replace('Fictional row 600','Changed row 600')]){b.messages[2].content[0].content[0].text=t;assert.equal(inspectWire(b).payloadIntact,false);}
 b.messages[2].content[0].content=[{type:'text',text:'Preview only'},{type:'text',text:payload}];assert.equal(inspectWire(b).payloadIntact,false);
 b.messages[2].content[0].content[0].text=payload;b.messages[2].content[0].is_error=true;assert.equal(inspectWire(b).payloadIntact,false);
});
