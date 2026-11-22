/** Local diagnostic admission primitive. No provider transport or durable task
 * recovery is implemented here. A new gate owns one serialized fixture run. */
export type Admission = {allow:true}|{allow:false;reason:string};
export interface GateDecision {allowed:boolean;reason:string;}
export class RequestRefused extends Error {}
export class RequestGate {
  private busy=false;
  private failure:string|null=null;
  private controller:AbortController|null=null;
  private readonly check:(rawBody:string,signal:AbortSignal)=>Admission|Promise<Admission>;
  private readonly record:(decision:GateDecision)=>void;
  private readonly timeoutMs:number;
  constructor(check:(rawBody:string,signal:AbortSignal)=>Admission|Promise<Admission>,
    record:(decision:GateDecision)=>void,timeoutMs=1000){
    if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1)throw Error('Positive admission deadline required');
    this.check=check;this.record=record;this.timeoutMs=timeoutMs;
  }
  close(reason='Request gate closed'){this.failure??=reason;this.controller?.abort();}
  /** Only this method owns dispatch. A late policy result cannot send a request. */
  async dispatch<T>(rawBody:string,send:(exactBody:string)=>T|Promise<T>):Promise<T>{
    if(this.busy||this.failure){
      const reason=this.failure??'Overlapping request refused';
      this.record({allowed:false,reason});throw new RequestRefused(reason);
    }
    this.busy=true;const controller=new AbortController();this.controller=controller;const deadline=performance.now()+this.timeoutMs;
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      const interrupted=new Promise<never>((_,reject)=>{
        controller.signal.addEventListener('abort',()=>reject(new RequestRefused(this.failure??'Admission timed out')),{once:true});
        timer=setTimeout(()=>{this.close('Admission timed out');},this.timeoutMs);
      });
      let result:Admission;
      try{result=await Promise.race([Promise.resolve().then(()=>this.check(rawBody,controller.signal)),interrupted]);}
      catch{this.failure??='Admission check failed';this.record({allowed:false,reason:this.failure});throw new RequestRefused(this.failure);}
      // Deadline covers admission only. The response transport owns its deadline.
      clearTimeout(timer);timer=undefined;
      if(performance.now()>=deadline)this.close('Admission timed out');
      if(this.failure){this.record({allowed:false,reason:this.failure});throw new RequestRefused(this.failure);}
      if(!result||result.allow!==true){
        const reason=result?.allow===false&&typeof result.reason==='string'&&result.reason.trim()?result.reason:'Invalid admission result';
        this.failure=reason;this.record({allowed:false,reason});throw new RequestRefused(reason);
      }
      // Recording failure also prevents dispatch. No mutable request object or
      // cached permission travels between the policy and the actual sender.
      this.record({allowed:true,reason:'Checked this request'});
      if(this.failure)throw new RequestRefused(this.failure);
      return await send(rawBody);
    }catch(error){this.failure??='Request dispatch or recording failed; inspect before recovery';throw error;}
    finally{if(timer)clearTimeout(timer);this.controller=null;this.busy=false;}
  }
}
