import {createUnitEngine,openUnitEngine} from '../src/unit.ts';
/** The personal menu stores the stable IDs it observes (request, task and
 * memoir IDs from the ids:true monitor, memoir IDs from the ids:true catalog)
 * in its settings. AI-facing names and handles (#952) must never reach
 * those routes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {Engine} from '../src/engine/core.ts';
import {loadSystem} from '../src/system.ts';
import {createMemoryService} from '../src/memory-service.ts';
import {commandsClient} from './direct-client.ts';
import {accountMonitor} from '../src/account-monitor.ts';
import {prepare,sendMemory,worker} from './helpers.ts';

const taskId=/^task_[0-9a-f]{32}$/,memoirId=/^m_[0-9a-f]{32}$/;
const stable=({observedAt:_o,storage:_s,...rest}:any)=>rest;

test('the ids:true monitor and catalog keep the stable IDs the menu stores',async()=>{
  // The service requires the released teaching.
  const dir=mkdtempSync(join(tmpdir(),'memoir-menu-route-')),{engine:e,unit}=createUnitEngine(join(dir,'unit'),'Fictional pottery workshop',crypto.randomUUID());
  const m={memoir:unit.memoir,index:unit.ordinary.root,editor:unit.editor.scope},a=e.createAccount(m.memoir,'Olive',true);
  e.fund(m.memoir,100000,'fund');const s=e.contexts.open(a.token,'reader');prepare(e,s.token,s.entry);
  const server=createMemoryService(e);server.listen(0,'127.0.0.1');await once(server,'listening');
  const base=`http://127.0.0.1:${(server.address() as any).port}`;
  try{
    const {batch}=sendMemory(e,s.token,'The fictional kiln fires on Tuesdays.');
    const w=worker(e,m.memoir,batch);
    const menu=commandsClient(`${base}/v1/commands`,a.token);
    const observe=async(args:Record<string,unknown>)=>(await menu.command('monitor',{...args,ids:true})).json;

    // The monitor account command, as the menu calls it.
    const open=await observe({view:'open'});
    assert.equal(open.memoir.id,m.memoir);assert.match(open.memoir.id,memoirId);
    const request=open.requests.find((r:any)=>r.id===batch);assert.ok(request,JSON.stringify(open.requests));
    assert.equal(request.task.id,w.task);assert.match(request.task.id,taskId);
    assert.ok(open.workers.some((t:any)=>t.id===w.task));
    const task=await observe({view:'task',id:w.task});
    assert.equal(task.task.id,w.task);assert.equal(task.memoir.id,m.memoir);
    // Exactly what the account monitor records, unpresented.
    assert.deepEqual(stable(open),stable(accountMonitor(e,a.token,{view:'open'},dirname(e.databasePath))));

    // The catalog the menu's Obsidian selection stores, through the memoir tool.
    const catalog=async(args:any)=>(await menu.command('memoirs',args)).json;
    const first=await catalog({ids:true,limit:1});
    assert.match(first.items[0].id,/^(m_[0-9a-f]{32}|system)$/);assert.equal(first.next,first.items[0].id);
    const rest=await catalog({ids:true,after:first.next});
    assert.ok(rest.items.length&&rest.items.every((i:any)=>i.id!==first.items[0].id));
    assert.ok([...first.items,...rest.items].some((i:any)=>i.id===m.memoir));
  }finally{await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});e.close();}
});
