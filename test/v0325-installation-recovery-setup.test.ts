import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readdirSync,realpathSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const driver=resolve(import.meta.dirname,'../tools/v0325-installation-recovery-driver.ts');
function refused(input:string,output:string,pattern:RegExp){
  assert.throws(()=>execFileSync(process.execPath,[driver,input,output],{encoding:'utf8',stdio:'pipe'}),error=>{
    const e=error as {status?:number;stderr?:string};assert.equal(e.status,1);assert.match(String(e.stderr),pattern);return true;
  });
}
test('fictional recovery refuses an aliased original before reading its files',()=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-recovery-path-'));
  try{
    const original=join(root,'original'),alias=join(root,'alias'),output=join(root,'output');
    mkdirSync(original,{mode:0o700});symlinkSync(original,alias,'dir');
    refused(alias,output,/symlink_refused/);assert.equal(existsSync(output),false);assert.deepEqual(readdirSync(original),[]);
  }finally{rmSync(root,{recursive:true,force:true});}
});
test('fictional recovery refuses an output ancestor alias into its original before writing',()=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-recovery-path-'));
  try{
    const original=join(root,'original'),alias=join(root,'alias');
    mkdirSync(original,{mode:0o700});mkdirSync(join(original,'source'),{mode:0o700});symlinkSync(original,alias,'dir');
    refused(original,join(alias,'new-output'),/symlink_refused/);
    assert.equal(existsSync(join(original,'new-output')),false);assert.deepEqual(readdirSync(original),['source']);
  }finally{rmSync(root,{recursive:true,force:true});}
});
test('fictional recovery refuses an output inside its original before reading or creating artifacts',()=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'memoir-recovery-path-'));
  try{
    const original=join(root,'original');mkdirSync(original,{mode:0o700});mkdirSync(join(original,'source'),{mode:0o700});
    refused(original,join(original,'new-output'),/Evidence must be separate/);
    assert.deepEqual(readdirSync(original),['source']);
  }finally{rmSync(root,{recursive:true,force:true});}
});
