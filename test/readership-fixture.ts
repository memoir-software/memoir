import {Store,row} from '../src/store.ts';
export function seedRead(store:Store,memoir:string,page:string,session:string,at:string,internal=false,group?:string){
 if(!store.get(session)){
  store.put(row('session',session,memoir,{role:internal?'scribe':'external',task:internal?'task':null,context:session,...(group?{readingGroup:group}:{})}));
  store.event(memoir,'fiction','private',session,'session_started',{},at);
 }
 store.db.prepare('INSERT OR REPLACE INTO credits VALUES(?,?,?,?)').run(session,page,'revision',at);
}
