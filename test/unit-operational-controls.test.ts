import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {operationalHolds} from '../src/operational-holds.ts';
import {openOperatorUnit} from '../src/unit-operator.ts';
import {previewUnitAccess,changeUnitAccess} from '../src/unit-access.ts';
import {updateUnit} from '../src/local-update.ts';
import {inspectUnit} from '../src/unit-inspection.ts';
import {inspectHandoverDatabase} from '../src/unit-handover-files.ts';
import {loadSystem} from '../src/system.ts';
import {setupUnit} from './native-helpers.ts';

const controls=['restore-hold','integrity-halt','development-pause'] as const;
for(let mask=0;mask<8;mask++)test(`stored controls observe presence only, combination ${mask}`,()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE config(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
    const expected=controls.filter((_,i)=>mask&(1<<i));
    // Insert in reverse order with reasons that must never be parsed or returned.
    for(const key of [...expected].reverse())db.prepare('INSERT INTO config VALUES(?,?)').run(key,key==='restore-hold'?'':'PRIVATE-MALFORMED-REASON');
    db.prepare('INSERT INTO config VALUES(?,?)').run('unrelated','PRIVATE-UNRELATED');
    const before=db.prepare('SELECT * FROM config ORDER BY key').all();
    assert.deepEqual(operationalHolds(db),expected);
    db.exec('BEGIN');db.prepare("DELETE FROM config WHERE key<>'unrelated'").run();
    assert.deepEqual(operationalHolds(db),[]);db.exec('ROLLBACK');
    assert.deepEqual(operationalHolds(db),expected);
    assert.deepEqual(db.prepare('SELECT * FROM config ORDER BY key').all(),before);
  }finally{db.close();}
});

for(const [control,code] of [['restore-hold','restore_held'],['integrity-halt','integrity_halt'],['development-pause','development_paused']] as const)
test(`native operations preserve ${control} while metadata stays inspectable`,()=>{
  const f=setupUnit(undefined,{systemPages:loadSystem()}),{e,m,directory}=f;
  try{
    e.store.db.exec('PRAGMA wal_autocheckpoint=0');
    e.store.db.prepare('INSERT INTO config VALUES(?,?)').run(control,'');
    const records=e.store.db.prepare('SELECT * FROM records ORDER BY id').all(),config=e.store.db.prepare('SELECT * FROM config ORDER BY key').all();
    const main=readFileSync(f.path),wal=readFileSync(f.path+'-wal');
    const request={operation:'grant' as const,memoir:m.memoir,name:'Fictional participant',scope:null,endpoint:'http://127.0.0.1:8199/v1/commands',connection:'workshop'};
    assert.throws(()=>openOperatorUnit(directory,true),{code});
    assert.throws(()=>previewUnitAccess(directory,request),{code});
    assert.throws(()=>changeUnitAccess(directory,'fictional-grant',request),{code});
    assert.throws(()=>updateUnit(directory),{code});
    assert.throws(()=>inspectHandoverDatabase(e.store.db,f.unit),{code:'handover_held'});
    assert.deepEqual(inspectUnit(directory).holds,{restore:control==='restore-hold',integrity:control==='integrity-halt',development:control==='development-pause'});
    assert.equal(existsSync(join(directory,'access')),false);
    assert.equal(existsSync(join(directory,'backups')),false);
    assert.equal(existsSync(join(directory,'processing-owner.json')),false);
    assert.deepEqual(e.store.db.prepare('SELECT * FROM records ORDER BY id').all(),records);
    assert.deepEqual(e.store.db.prepare('SELECT * FROM config ORDER BY key').all(),config);
    assert.deepEqual(readFileSync(f.path),main);assert.deepEqual(readFileSync(f.path+'-wal'),wal);
  }finally{e.close();}
});
