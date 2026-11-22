import {openProcessingUnit,processingHostState} from './native-processing.ts';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {LocalProcessing} from '../../src/local-processing.ts';
import {fixtureConfig,scriptedExecutor} from './local-processing-script.ts';
import {prepare} from '../helpers.ts';
const [command,directory,extra,selection]=process.argv.slice(2),key=()=>crypto.randomUUID();
if(command==='intake'){
  const connection=JSON.parse(readFileSync(join(directory,'connection.json'),'utf8'));
  const e=openProcessingUnit(directory);
  try{
    const s=e.contexts.open(connection.token,key());prepare(e,s.token,s.entry);
    const memoir=e.store.get(s.session)!.memoir,index=e.store.get(memoir)!.data.index;
    prepare(e,s.token,index);
    e.unsent.source(s.token,memoir,{title:'Fictional testimony',content:'The fictional workshop accepts deliveries until 17:00.'},key());
    e.unsent.add(s.token,memoir,{kind:'report',text:'Remember the fictional delivery deadline.'},key());
    const memory=e.unsent.send(s.token,memoir,key()).batches[0].batch;
    e.unsent.add(s.token,memoir,{kind:'report',text:extra??'Explain how this fictional memory is maintained.'},key());
    const report=e.unsent.send(s.token,memoir,key()).batches[0].batch;
    console.log(JSON.stringify({memory,report}));
  }finally{e.close();}
}else{
  const config={...fixtureConfig,...(selection?{ordinaryMemoirs:JSON.parse(selection)}:{}),limits:{...fixtureConfig.limits,...JSON.parse(extra??'{}')}};
  const p=new LocalProcessing(directory,config,scriptedExecutor(),{unitHostState:processingHostState(directory)});
  process.on('SIGTERM',()=>p.stop());process.on('SIGINT',()=>p.stop());
  try{console.log(JSON.stringify({ready:true}));console.log(JSON.stringify(command==='watch'?await p.watch():await p.drain()));}
  finally{await p.close();}
}
