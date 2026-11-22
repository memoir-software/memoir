import assert from 'node:assert/strict';
import type {MemoirClient} from '../src/memoir-client.ts';

/** Complete explicit startup continuations before a fixture starts dependent work.
 * A client ID alone is not preparation. Never retry a contribution here. */
export async function preparedClientContext(client:Pick<MemoirClient,'call'>,indexes:string[]){
  const deadline=Date.now()+60_000,delivered=new Set<string>(),attempts:unknown[]=[];
  let current:string|undefined;
  try{
    while(Date.now()<deadline){
      const result=await client.call({command:'startup',...(current?{context:current}:{})});
      attempts.push(result);
      const shown=result.content.map((part:any)=>part.text??'').join('\n');
      assert.equal(result.isError,undefined,shown);
      const match=/Context ID: (c-[a-z0-9]+)/.exec(shown);assert.ok(match,shown);
      if(current)assert.equal(match[1],current,'startup continuation retains the same client context');
      current=match[1];
      for(const name of indexes)if(shown.split('\n').includes(`# ${name} / index`))delivered.add(name);
      assert.ok(Date.now()<deadline,'fixture startup did not complete within 60 seconds');
      const errors=result.content.flatMap((part:any)=>{try{const value=JSON.parse(part.text);return value?.error?[value.error]:[];}catch{return [];}});
      if(!/Startup (?:partially complete|is incomplete)/.test(shown)){
        assert.deepEqual(errors,[],shown);
        assert.deepEqual([...delivered].sort(),[...new Set(indexes)].sort(),'selected backend indexes must have been delivered in this context');
        return current;
      }
      assert.ok(errors.every((error:string)=>['connection_timeout','startup_deferred'].includes(error)),shown);
      assert.ok(errors.length||/Recovered|earlier result was recovered/.test(shown),'unexpected incomplete startup: '+shown);
    }
    assert.fail('fixture startup did not complete within 60 seconds');
  }catch(error){
    // Preserve the actual startup trajectory, including an earlier partial result.
    if(error instanceof Error)error.message+='\nStartup results: '+JSON.stringify(attempts);
    throw error;
  }
}
