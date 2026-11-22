import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {backupInstance,inspectInstanceBackup,validatedInstanceBackup,restoreInstance} from '../src/backup.ts';
import {BackupJSON} from '../src/backup-json.ts';
import {digest} from '../src/store.ts';
import {releasedStorage} from './released-storage.ts';
import {schemaVersion} from '../src/store.ts';
function fixture(){const f=releasedStorage(),path=join(f.dir,'archive.json');const summary=backupInstance(f.path,path);
  return {...f,path,summary,packet:JSON.parse(readFileSync(path,'utf8'))};}
function save(f:ReturnType<typeof fixture>,packet:any){packet.checksum=digest(JSON.stringify(packet.archive));writeFileSync(f.path,JSON.stringify(packet));}

test('normal streamed export matches the full parser, inspection and held restore with every original row',()=>{
  const f=fixture();try{
    assert.deepEqual(inspectInstanceBackup(f.path),f.summary);
    assert.deepEqual(validatedInstanceBackup(f.path),f.packet);
    assert.equal(f.packet.checksum,digest(JSON.stringify(f.packet.archive)));
    const target=join(f.dir,'held.sqlite');assert.equal(restoreInstance(f.path,target).state,'held_for_host_review');
  }finally{f.store.close();}
});
test('inspection preserves reordered, extended and duplicate-key normalized JSON semantics',()=>{
  const f=fixture();try{
    const a=f.packet.archive;
    a.tables=Object.fromEntries(Object.entries(a.tables).reverse());
    const extended={pages:a.pages,'10':{b:1,a:'é🙂'},created:a.created,tables:a.tables,'2':'extension',
      boundary:a.boundary,schema:a.schema,format:a.format,extra:{'9':'nine','1':'one',z:[1,true,null]}};
    const packet={ignored:{deep:[{}]},archive:extended,checksum:digest(JSON.stringify(extended))};
    // Textual integer keys deliberately occur after standard keys. stringify
    // moves them to the front; inspection must hash that normalized order.
    const text=JSON.stringify(packet).replace('"archive":{"2":"extension","10":{"b":1,"a":"é🙂"},',
      '"archive":{"pages":[],"2":"extension","10":{"b":1,"a":"é🙂"},')
      .replace('"schema":','"schema":"ignored","schema":')
      .replace('"tables":{','"tables":{"records":[],')
      .replace('"checksum":','"checksum":"ignored","checksum":');
    const lastWins=JSON.parse(text);lastWins.checksum=digest(JSON.stringify(lastWins.archive));
    writeFileSync(f.path,text.replace(packet.checksum,lastWins.checksum));const parsed=validatedInstanceBackup(f.path);
    assert.equal(inspectInstanceBackup(f.path).checksum,parsed.checksum);
    const normalized=JSON.stringify(parsed,null,2).replaceAll('é','\\u00e9').replace(/(\[\s*)1(?=,)/,'$11e0');
    writeFileSync(f.path,normalized);assert.equal(inspectInstanceBackup(f.path).checksum,parsed.checksum);
  }finally{f.store.close();}
});
test('inspector rejects complete checksummed table, cell, record and page-copy damage plus malformed tails',()=>{
  const f=fixture();try{
    const damage:[(p:any)=>void,string][]=[
      [p=>p.archive.tables.extra=[],'backup_tables'],[p=>delete p.archive.tables.receipts,'backup_tables'],
      [p=>p.archive.tables.events[0][0]=1.5,'backup_cell'],[p=>p.archive.tables.records[0].pop(),'backup_rows'],
      [p=>p.archive.tables.records[0][6]='bad json','backup_record_json'],
      [p=>p.archive.schema='unknown','backup_schema'],[p=>p.archive.created='unknown','backup_metadata'],
      [p=>p.archive.tables.config=p.archive.tables.config.filter((r:string[])=>r[0]!=='schema'),'backup_schema'],
      [p=>p.archive.pages[0].markdown+='damage','backup_page_copies'],[p=>p.archive.pages.reverse(),'backup_page_copies'],
      [p=>p.archive.tables.records=p.archive.tables.records.filter((r:string[])=>r[0]!==p.archive.pages[0].id),'backup_page_copies'],
      [p=>p.archive.pages[0]={markdown:p.archive.pages[0].markdown,...p.archive.pages[0]},'backup_page_copies'],
    ];
    for(const [change,code] of damage){const packet=structuredClone(f.packet);change(packet);save(f,packet);
      assert.throws(()=>inspectInstanceBackup(f.path),{code});assert.throws(()=>validatedInstanceBackup(f.path),{code});}
    const valid=JSON.stringify(f.packet);
    for(const text of [valid.slice(0,-1),valid+' {}',valid.replace('"tables":{','"tables":{,'),valid.replace('"pages":[','"pages":[,'),valid.replace('"archive":{','"archive":{"ignored":[1,],')]){
      writeFileSync(f.path,text);assert.throws(()=>inspectInstanceBackup(f.path),{code:'backup_invalid_json'});}
    writeFileSync(f.path,valid.replace(f.packet.checksum,'0'.repeat(64)));assert.throws(()=>inspectInstanceBackup(f.path),{code:'backup_checksum'});
  }finally{f.store.close();}
});
test('inspection accepts deeply nested extensions and preserves required config last-wins',()=>{
  const f=fixture();try{
    const nested=JSON.parse('['.repeat(4000)+'0'+']'.repeat(4000));
    f.packet.archive.extra=nested;f.packet.ignored=nested;
    f.packet.archive.tables.config.push(['unrelated','x'.repeat(100000)],['schema','wrong'],['schema',schemaVersion]);
    save(f,f.packet);
    assert.equal(inspectInstanceBackup(f.path).checksum,validatedInstanceBackup(f.path).checksum);
  }finally{f.store.close();}
});
test('bookmarks preserve invalid UTF-8 replacement, chunk carry and the original opened file',()=>{
  const f=fixture();try{
    // Invalid bytes inside an extension and before later indexed fields are
    // accepted with the same replacement decoding as readFileSync utf8.
    for(const prefix of [65520,65521,65522,65523,65524,131056]){
      const a=f.packet.archive,raw=Buffer.concat([Buffer.from('{"prefix":"'+'x'.repeat(prefix)),Buffer.from([0xff,0xe2,0x82]),
        Buffer.from('🙂é","archive":'+JSON.stringify({...a,extra:'é🙂'})) ,Buffer.from('}')]);
      const packet=JSON.parse(raw.toString('utf8'));packet.checksum=digest(JSON.stringify(packet.archive));
      const out=Buffer.concat([raw.subarray(0,raw.length-1),Buffer.from(',"checksum":'+JSON.stringify(packet.checksum)+'}')]);
      writeFileSync(f.path,out);assert.equal(inspectInstanceBackup(f.path).checksum,validatedInstanceBackup(f.path).checksum);
    }
    // Bookmarks exercise every split of a four-byte code point and invalid
    // prefixes, not merely ordinary JSON token boundaries.
    for(const suffix of [Buffer.from('🙂'),Buffer.from([0xe2,0x82]),Buffer.from([0xff]),Buffer.from('é')]){
      writeFileSync(f.path,Buffer.concat([Buffer.from('"'+'x'.repeat(65534)),suffix,Buffer.from('" "after"')]));
      const reader=new BackupJSON(f.path);try{
        const start=reader.position(),expected=reader.value();const after=reader.position();
        assert.equal(reader.value(),'after');reader.seek(start);assert.equal(reader.value(),expected);
        reader.seek(after);assert.equal(reader.value(),'after');
        renameSync(f.path,f.path+'.retained');writeFileSync(f.path,'"different"');reader.seek(start);assert.equal(reader.value(),expected);
      }finally{reader.close();}
    }
  }finally{f.store.close();}
});
