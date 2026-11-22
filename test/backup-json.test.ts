import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {BackupJSON} from '../src/backup-json.ts';

test('JSON framing crosses 64KiB UTF-8, quote, escape and nesting boundaries without changing values',()=>{
  const directory=mkdtempSync(join(tmpdir(),'fictional-backup-json-')),path=join(directory,'values.json');
  for(let offset=65500;offset<65540;offset++){
    const value=['x'.repeat(offset)+'é🙂"\\\r\n\t',[],{nested:[null,true,1e20,{'\\"':'\ud800'}]}];
    writeFileSync(path,JSON.stringify(value));const reader=new BackupJSON(path);
    try{assert.deepEqual(reader.value(),value);reader.end();}finally{reader.close();}
  }
});

test('UTF-8 replacement matches the original file decoder and one opened handle survives path replacement',()=>{
  const directory=mkdtempSync(join(tmpdir(),'fictional-backup-handle-')),path=join(directory,'values.json');
  for(let offset=65525;offset<65540;offset++){
    const bytes=Buffer.concat([Buffer.from('["'+'x'.repeat(offset)),Buffer.from([0xe2,0x82]),Buffer.from('",true]')]);
    writeFileSync(path,bytes);const expected=JSON.parse(readFileSync(path,'utf8')),reader=new BackupJSON(path);
    try{assert.deepEqual(reader.value(),expected);reader.end();}finally{reader.close();}
  }
  writeFileSync(path,JSON.stringify(['x'.repeat(100000),'original']));const reader=new BackupJSON(path);
  try{renameSync(path,path+'.batch');writeFileSync(path,'["replacement"]');
    assert.deepEqual(reader.value(),['x'.repeat(100000),'original']);reader.end();
  }finally{reader.close();}
});
