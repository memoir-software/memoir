/** Isolated local inference. No model download or remote inference is permitted here. */
import {pipeline,env,mean_pooling} from '@huggingface/transformers';
env.allowRemoteModels=false;
env.allowLocalModels=true;
const directory=process.argv[2];
const extractor=await pipeline('feature-extraction',directory,{
  dtype:'q8',local_files_only:true,
  session_options:{intraOpNumThreads:2,interOpNumThreads:1,executionMode:'sequential',
    extra:{session:{'intra_op.allow_spinning':'0','inter_op.allow_spinning':'0'}}},
});
process.on('message',async(message:any)=>{
  try{
    const input=extractor.tokenizer(message.text,{truncation:false,padding:false});
    const tokens=input.input_ids.dims[1];
    if(tokens>message.maxTokens){process.send?.({tokens,oversized:true});return;}
    const output=await extractor.model(input);
    const result=mean_pooling(output.last_hidden_state,input.attention_mask).normalize(2,-1);
    process.send?.({tokens,vector:Array.from(result.data)});
  }catch{process.send?.({error:'local_embedding_failed'});}
});
process.on('disconnect',()=>process.exit());
