import {closeSync,openSync,readSync} from 'node:fs';
import {StringDecoder} from 'node:string_decoder';
import {fail} from './store.ts';

/** Synchronous private archive reading under the updater's SQLite reservation.
 * JSON.parse still validates and normalizes each value; only framing is streamed.
 * Memory follows the largest value requested, rather than the entire file. */
export class BackupJSON {
  private fd:number;
  private decoder=new StringDecoder('utf8');
  private bytes=Buffer.alloc(64*1024);
  private text='';
  private at=0;
  private ended=false;
  private readOffset=0;
  private decoderTail=Buffer.alloc(0);
  constructor(path:string){this.fd=openSync(path,'r');}
  close(){closeSync(this.fd);}
  private peek():string {
    while(this.at===this.text.length&&!this.ended) {
      const count=readSync(this.fd,this.bytes,0,this.bytes.length,this.readOffset);
      this.readOffset+=count;
      this.text=count?this.decoder.write(this.bytes.subarray(0,count)):this.decoder.end();
      if(count)this.decoderTail=Buffer.from(Buffer.concat([this.decoderTail,this.bytes.subarray(0,count)]).subarray(-3));
      this.at=0;if(!count)this.ended=true;
    }
    return this.text[this.at]??'';
  }
  private whitespace(){while(/[\t\n\r ]/.test(this.peek())&&this.peek()!=='')this.at++;}
  take(char:string){this.whitespace();if(this.peek()!==char)fail('backup_invalid_json');this.at++;}
  next(char:string){this.whitespace();if(this.peek()!==char)return false;this.at++;return true;}
  end(){this.whitespace();if(this.peek()!=='')fail('backup_invalid_json');}
  /** Keep a bounded decoded chunk plus the exact raw read-ahead offset.
   * The last three raw bytes reproduce UTF-8 decoder carry, including invalid
   * bytes; re-encoding replacement characters would give incorrect offsets. */
  position(){return {text:this.text,at:this.at,readOffset:this.readOffset,ended:this.ended,tail:this.decoderTail};}
  seek(position:ReturnType<BackupJSON['position']>){
    this.text=position.text;this.at=position.at;this.readOffset=position.readOffset;this.ended=position.ended;
    this.decoderTail=position.tail;this.decoder=new StringDecoder('utf8');this.decoder.write(position.tail);
  }
  /** Validate a discarded container without materializing its rows. */
  skip(){
    // Use an explicit nesting stack: valid deeply nested extensions accepted
    // by JSON.parse must not overflow the JavaScript call stack during indexing.
    const stack:('object'|'array')[]=[];
    const key=()=>{if(typeof this.value()!=='string')fail('backup_invalid_json');this.take(':');};
    while(true){
      this.whitespace();const first=this.peek();
      if(first==='{'){this.take('{');if(!this.next('}')){key();stack.push('object');continue;}}
      else if(first==='['){this.take('[');if(!this.next(']')){stack.push('array');continue;}}
      else this.value();
      while(stack.length){
        const kind=stack[stack.length-1];
        if(this.next(kind==='object'?'}':']')){stack.pop();continue;}
        this.take(',');if(kind==='object')key();break;
      }
      if(!stack.length)return;
    }
  }
  /** Read one syntactically complete JSON value. Escapes and UTF-8 chunk splits
   * are preserved, and JSON.parse rejects malformed nesting, numbers or strings. */
  value():any {
    this.whitespace();const first=this.peek();if(!first)fail('backup_invalid_json');
    let depth=0,string=false,escape=false,started=false;
    const parts:string[]=[];let start=this.at;
    while(true) {
      if(this.at===this.text.length){parts.push(this.text.slice(start));this.peek();start=this.at;}
      const char=this.peek();
      if(!char)break;
      if(started&&!string&&depth===0&&/[\t\n\r ,}\]]/.test(char))break;
      this.at++;started=true;
      if(string){if(escape)escape=false;else if(char==='\\')escape=true;else if(char==='"')string=false;}
      else if(char==='"')string=true;
      else if(char==='{'||char==='[')depth++;
      else if(char==='}'||char===']')depth--;
      if(!string&&depth===0&&(first==='"'||first==='{'||first==='['))break;
    }
    parts.push(this.text.slice(start,this.at));
    try{return JSON.parse(parts.join(''));}catch{fail('backup_invalid_json');}
  }
  /** Duplicate container keys are refused rather than allowing an earlier
   * checked value to be silently replaced by a later one. Export emits none. */
  object(each:(key:string)=>void,unique=true) {
    this.take('{');const seen=new Set<string>();if(this.next('}'))return;
    while(true) {
      const key=this.value();if(typeof key!=='string'||unique&&seen.has(key))fail('backup_invalid_json');if(unique)seen.add(key);
      this.take(':');each(key);if(this.next('}'))return;this.take(',');
    }
  }
  array(each:()=>void) {
    this.take('[');if(this.next(']'))return;
    while(true){each();if(this.next(']'))return;this.take(',');}
  }
}
