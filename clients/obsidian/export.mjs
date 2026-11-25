import {spawn} from 'node:child_process';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {readPrivateConfiguration} from '../../src/private-configuration.ts';
import {selectedAccounts} from '../../src/client-accounts.ts';
import {accountCommand, accountResponse} from '../common/transport.mjs';

async function directory(account) {
  const items=[], seen=new Set();
  let after;
  do {
    const reply=await accountCommand(account,'memoirs',{ids:true,limit:100,...(after?{after}:{})},fetch,AbortSignal.timeout(30000));
    const page=JSON.parse(reply.content.find(c=>c.type==='text').text);
    if(page.format!=='memoir-catalog-1'||!Array.isArray(page.items))throw Error('catalog_unavailable');
    for(const item of page.items){
      if(!['id','name','index','kind'].every(k=>typeof item[k]==='string'))throw Error('invalid_catalog');
      items.push(item);
    }
    after=page.next;
    if(after && seen.has(after))throw Error('catalog_cursor');
    seen.add(after);
  } while(after);
  return items;
}

async function current(account,item) {
  const response=await accountResponse(account,{operation:'current_pages',memoir:item.id},fetch,AbortSignal.timeout(60000));
  if(!response.ok)throw Error('snapshot_unavailable');
  const {result}=await response.json();
  if(result?.format!=='memoir-current-pages-1'||result.memoir?.id!==item.id||!Array.isArray(result.pages)||
    !result.pages.some(p=>p.id===result.memoir.index)||!result.pages.every(p=>p.memoir===item.id))
    throw Error('invalid_snapshot');
  return result;
}

async function writeVault(packet) {
  const worker=spawn('python3',[fileURLToPath(new URL('./mirror.py',import.meta.url))],{stdio:['pipe','pipe','inherit']});
  const output=[];
  worker.stdout.on('data',chunk=>output.push(chunk));
  worker.stdin.on('error',()=>{}); // An early refusal closes the pipe. The exit status reports it.
  const done=new Promise((accept,reject)=>{
    worker.once('error',reject);
    worker.once('close',code=>code===0?accept():reject(Error('The vault could not be updated.')));
  });
  worker.stdin.end(JSON.stringify(packet));
  await done;
  return JSON.parse(Buffer.concat(output).toString('utf8'));
}

async function main(){
  const {values}=parseArgs({options:{settings:{type:'string'}}});
  if(!values.settings)throw Error('Supply --settings PRIVATE_FILE.');
  const path=resolve(values.settings), settings=readPrivateConfiguration(path);
  if(!settings || Object.keys(settings).some(k=>!['accountsFile','accounts','vault','memoirs'].includes(k))||
    (settings.memoirs!==undefined && (!Array.isArray(settings.memoirs)||
      !settings.memoirs.every(id=>typeof id==='string' && id)||new Set(settings.memoirs).size!==settings.memoirs.length)))
    throw Error('Invalid Obsidian settings.');
  if(settings.memoirs?.length===0){console.log('No memoirs selected.');return;}
  if(typeof settings.vault!=='string'||!settings.vault)throw Error('Set vault in the Obsidian settings to an existing directory.');
  const accounts=selectedAccounts(settings,path), catalog=new Map(), homes=new Set(), errors=[];
  let complete=true;
  for(const account of accounts){
    try {
      for(const item of await directory(account)){
        if(item.home)homes.add(item.id);
        if(item.home || !catalog.has(item.id))catalog.set(item.id,{account,item});
      }
    } catch {
      complete=false;
      errors.push(account.name+' directory unavailable.');
    }
  }
  const selected=settings.memoirs??[...homes],snapshots=[];
  for(const id of selected){
    const entry=catalog.get(id);
    if(!entry){errors.push('A selected memoir is unavailable.');continue;}
    try{
      const snapshot=await current(entry.account,entry.item);
      if(entry.item.kind==='system')snapshot.memoir.name='Released teaching';
      entry.item.name=snapshot.memoir.name;
      snapshots.push(snapshot);
    }catch{errors.push(entry.account.name+' could not refresh a selected memoir.');}
  }
  if(!snapshots.length)throw Error(errors.join(' ')||'Choose at least one readable memoir.');
  const result=await writeVault({vault:resolve(dirname(path),settings.vault),snapshots,selected,complete,
    catalog:[...catalog.values()].map(({item})=>({id:item.id,name:item.name,index:item.index}))});
  console.log('Updated '+result.updated+' memoir(s).');
  for(const message of [...errors,...result.errors])console.error(message);
  if(errors.length||result.errors.length)process.exitCode=1;
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
