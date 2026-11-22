/** Exact working-artifact closure for the first same-placement restore scope. */
import {lstatSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {checkedPath,privateDirectory,privateFile} from './private-files.ts';
import {fileDigest} from './snapshot-files.ts';
import {fail} from './store.ts';
export interface RestoreArtifact {path:string;kind:'file'|'directory';mode:number;sha256?:string;}
export const restoreFamily=['unit.sqlite','unit.sqlite-wal','unit.sqlite-shm','unit.sqlite-journal'];
export function checkRestoreFamily(directory:string,mainRequired=false){
  for(const path of restoreFamily){const selected=join(directory,path);if(lstatSync(selected,{throwIfNoEntry:false}))privateFile(selected);else if(mainRequired&&path==='unit.sqlite')fail('unit_restore_database_missing');}
}
/** Bind names, types, modes and bytes without interpreting retained path text.
 * Runtime databases are unsupported here; never remove them to make it pass. */
export function inventoryRestoreFiles(directory:string):RestoreArtifact[]{
  const files:RestoreArtifact[]=[];
  function visit(root:string,prefix=''){
    for(const name of readdirSync(root).sort()){
      const path=prefix+name,absolute=join(root,name);
      if(!prefix&&(restoreFamily.includes(name)||name==='processing-owner.json'))continue;
      checkedPath(absolute);const stat=lstatSync(absolute),mode=stat.mode&0o777;
      if(stat.isDirectory()){
        privateDirectory(absolute);
        if(!prefix&&name==='durable'&&readdirSync(absolute).length)fail('unit_restore_runtime_unsupported');
        files.push({path,kind:'directory',mode});visit(absolute,path+'/');
      }else{privateFile(absolute);files.push({path,kind:'file',mode,sha256:fileDigest(absolute)});}
      if(files.length>1024)fail('unit_restore_artifact_limit');
    }
  }
  visit(directory);return files;
}
