// One scribe request to a provider that never answers, under the real
// suspension monitor and the pinned SDK's own request deadline. The parent
// freezes this process (SIGSTOP) while the request is in flight.
import {createModels,type AssistantMessage} from '@earendil-works/pi-ai';
import {openaiProvider} from '@earendil-works/pi-ai/providers/openai';
import {chatgptSubscriptionConnection} from '../../src/chatgpt-connection.ts';
import {HostSuspension} from '../../src/host-suspension.ts';
import {setup,runWorker,fixtureScribe} from '../helpers.ts';
const [url,deadlineMs,thresholdMs]=process.argv.slice(2);
const models=createModels();models.setProvider(openaiProvider());
const model=models.getModel('openai','gpt-5.5')!;
const inference=await chatgptSubscriptionConnection('/not-a-credential-path',{models,accessToken:async()=>'sk-fictional-token',listModels:async()=>[{slug:model.id,name:model.name}]}).resolve(model.id);
const {e,m}=setup();
let suspension:HostSuspension|undefined;
try{
  const task=fixtureScribe(e,m.memoir,{assignment:'Fictional request frozen in flight.'},'launch').task;
  // Observation begins with the work it covers, after the fixture's own setup.
  suspension=new HostSuspension({tickMs:200,thresholdMs:Number(thresholdMs)});
  const result=await runWorker(e,task,{model,thinkingLevel:'medium',maxCalls:20,contextCeiling:32000,suspension,
    charge:(message:AssistantMessage)=>['error','aborted'].includes(message.stopReason)?null:1,
    stream:(selected,context,options,observe)=>inference.stream(selected,context,{...options,timeoutMs:Number(deadlineMs),
      fetch:(_input,init)=>{console.log(JSON.stringify({inFlight:Date.now()}));return fetch(url!,init);}},observe)});
  const r=e.store.get(result.run)!;
  console.log(JSON.stringify({failedAt:Date.now(),state:result.state,facts:r.data.inferenceFailure?.facts??[],retry:r.data.providerRetry??null,
    next:e.store.get(task)!.data.processingPause?.next??null,incidents:e.store.list('incident').length,usage:e.store.list('usage')[0]?.state,
    suspensions:suspension.recorded().map(i=>i.to-i.from)}));
}finally{suspension?.stop();e.close();}
