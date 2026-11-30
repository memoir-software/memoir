import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import type {AddressInfo,Socket} from 'node:net';
import {resolve} from 'node:path';

// The frozen-process drill (docs/provider-recovery.md, "A suspended host"): a
// real process, the real monitor and the pinned SDK deadline. SIGSTOP stands
// in for system sleep: the process does not run while its clocks do.
const child=resolve('test/fixtures/host-suspension-child.ts');
test('a process frozen past the SDK request deadline resends its request and raises no incident',{skip:process.platform==='win32',timeout:120000},async()=>{
  const sockets=new Set<Socket>();
  const server=createServer(()=>{});server.on('connection',s=>{sockets.add(s);s.on('close',()=>sockets.delete(s));});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/responses`;
  // Deadline 6 s, frozen 9 s: the deadline is overdue the moment the process
  // thaws. Bounds are wide: other tests load the machine.
  const p=spawn(process.execPath,[child,url,'6000','3000'],{stdio:['ignore','pipe','pipe']});
  let stderr='';p.stderr.on('data',d=>{stderr+=d;});
  const lines:any[]=[];let thawed=0;
  try{
    for await(const line of createInterface({input:p.stdout})){
      let data:any;try{data=JSON.parse(line);}catch{continue;}
      lines.push(data);
      if(data.inFlight){
        await new Promise(r=>setTimeout(r,300));
        p.kill('SIGSTOP');await new Promise(r=>setTimeout(r,9000));
        thawed=Date.now();p.kill('SIGCONT');
      }
    }
    const result=lines.find(l=>l.failedAt);
    assert.ok(result,`no result from the child: ${stderr.slice(-2000)}`);
    const types=result.facts.map((f:any)=>f.type+(f.code?`:${f.code}`:''));
    assert.deepEqual(types,['subscription_route','transport_invoked','transport_unavailable:client_deadline','host_suspended']);
    // It failed at the thaw, not after six seconds of running time: a clock
    // that stood still while frozen would fail about 5.7 s after the thaw.
    assert.ok(result.failedAt-thawed<4500,`failed ${result.failedAt-thawed} ms after the thaw`);
    const freeze=result.suspensions.filter((ms:number)=>ms>=8000);
    assert.equal(freeze.length,1,JSON.stringify(result.suspensions));assert.ok(Number.isSafeInteger(freeze[0])&&freeze[0]<30000);
    assert.equal(result.state,'paused');assert.ok(result.retry);assert.equal(result.next,'automatic_retry');
    assert.equal(result.incidents,0);assert.equal(result.usage,'known');
  }finally{p.kill('SIGCONT');p.kill();for(const s of sockets)s.destroy();server.close();}
});
