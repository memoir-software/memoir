import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {createClientService} from '../src/client-mcp.ts';
import {MemoirClient,type CommandBackend} from '../src/memoir-client.ts';
import {serverIcons} from '../src/public-icons.ts';
import {serverInfo} from '../src/release.ts';

/** The Memoir MCP client serves the icons; a memoir server serves none.
 * The backend counts calls: icons and initialization reach no server. */
async function fixture(publicUrl?:string) {
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'memoir-icons-')));let calls=0;
  const backend:CommandBackend={async contract(){calls++;throw Error('unused');},async command(){calls++;throw Error('unused');}};
  const token=randomBytes(32).toString('base64url');mkdirSync(join(dir,'oauth'),{mode:0o700});
  const server=createClientService([{token,client:new MemoirClient([{name:'memoir',backend}])}],publicUrl?{publicUrl,oauthDatabase:join(dir,'oauth','oauth.sqlite')}:{});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${(server.address() as any).port}`;
  return {base,token,calls:()=>calls,close:async()=>{
    await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});
    rmSync(dir,{recursive:true,force:true});
  }};
}

test('public icons serve exact checked-in images without credentials or reading sessions; unrelated paths remain private',async()=>{
  const f=await fixture();
  try{
    for(const [name,type,size] of [
      ['icon.svg','image/svg+xml',0],['icon.png','image/png',192],
      ['favicon.png','image/png',32],['apple-touch-icon.png','image/png',180],['favicon.ico','image/x-icon',0]
    ] as const){
      const expected=readFileSync(new URL('../public/'+name,import.meta.url));
      const response=await fetch(f.base+'/'+name);
      assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),type);
      assert.equal(response.headers.get('content-length'),String(expected.length));
      assert.equal(response.headers.get('cache-control'),'public, max-age=3600');
      assert.equal(response.headers.get('x-content-type-options'),'nosniff');
      assert.deepEqual(Buffer.from(await response.arrayBuffer()),expected);
      const head=await fetch(f.base+'/'+name+'?v=fixture',{method:'HEAD'});
      assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),String(expected.length));
      assert.equal((await head.arrayBuffer()).byteLength,0);
      if(size){
        assert.deepEqual(expected.subarray(0,8),Buffer.from([137,80,78,71,13,10,26,10]));
        assert.equal(expected.readUInt32BE(16),size);assert.equal(expected.readUInt32BE(20),size);
      }
      if(name==='favicon.ico'){
        assert.deepEqual(expected.subarray(0,6),Buffer.from([0,0,1,0,3,0]));
        assert.deepEqual([6,22,38].map(offset=>[expected[offset],expected[offset+1]]),[[48,48],[32,32],[16,16]]);
      }
      for(const method of ['POST','PUT','DELETE']){
        const denied=await fetch(f.base+'/'+name,{method});assert.equal(denied.status,405);assert.equal(denied.headers.get('allow'),'GET, HEAD');
      }
    }
    for(const path of ['/','/icon.svg/','/public/README.md','/README.md','/RELEASE','/%69con.svg','/favicon.jpg'])
      assert.equal((await fetch(f.base+path)).status,404,path);
    assert.equal((await fetch(f.base+'/v1/mcp',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,401);
    for(const path of ['/v1/memory','/v1/commands'])
      assert.equal((await fetch(f.base+path,{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,404,path);
    assert.equal(f.calls(),0,'image retrieval reaches no memoir server');
  }finally{await f.close();}
});

test('initialize advertises same-origin icons only in the supported revision and with a configured HTTPS origin',async()=>{
  assert.throws(()=>createClientService([{token:randomBytes(32).toString('base64url'),client:new MemoirClient([{name:'memoir',backend:{} as CommandBackend}])}],{publicUrl:'http://localhost:4339',oauthDatabase:'/unused/oauth.sqlite'}),/invalid_mcp_client_configuration/);
  for(const publicUrl of [undefined,'https://memoir.example/']){
    const f=await fixture(publicUrl);
    try{
      for(const requested of ['2024-11-05','2025-03-26','2025-06-18','2025-11-25','1999-01-01']){
        const response=await fetch(f.base+'/v1/mcp',{method:'POST',headers:{
          'content-type':'application/json',authorization:`Bearer ${f.token}`,
          host:'spoofed.invalid','x-forwarded-host':'spoofed.invalid','x-forwarded-proto':'http'
        },body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:requested,capabilities:{},clientInfo:{name:'fictional',version:'1'}}})});
        assert.equal(response.status,200);const {result}=await response.json() as any;
        const negotiated=requested==='1999-01-01'?'2025-11-25':requested;
        assert.equal(result.protocolVersion,negotiated);
        if(publicUrl?.startsWith('https:')&&negotiated==='2025-11-25'){
          assert.deepEqual(result.serverInfo,{...serverInfo,icons:[
            {src:'https://memoir.example/icon.png',mimeType:'image/png',sizes:['192x192']},
            {src:'https://memoir.example/icon.svg',mimeType:'image/svg+xml',sizes:['any']}
          ]});
          for(const icon of result.serverInfo.icons){
            const response=await fetch(f.base+new URL(icon.src).pathname);
            assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),icon.mimeType);
          }
        }else assert.deepEqual(result.serverInfo,serverInfo);
      }
      assert.equal(f.calls(),0,'initialization reaches no memoir server');
    }finally{await f.close();}
  }
  for(const unsafe of ['not a URL','https://user:secret@memoir.example','https://memoir.example/path','https://memoir.example/?query=private','https://memoir.example/#private'])
    assert.equal(serverIcons(unsafe),undefined);
});
