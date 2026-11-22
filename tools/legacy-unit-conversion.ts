/** Private operator entry for the explicitly limited founded-unit profile. */
import {convertLegacyUnit} from '../src/legacy-unit-conversion.ts';
import {loadSystem} from '../src/system.ts';
import {digest} from '../src/store.ts';
import {join} from 'node:path';
import {readPrivateConfiguration} from '../src/private-configuration.ts';

const [snapshot,snapshotSha256,directory,operation,mappingFile,...extra]=process.argv.slice(2);
if(snapshot==='--teaching'&&!snapshotSha256){
  const target={fingerprint:digest(JSON.stringify(loadSystem()))};
  process.stdout.write(JSON.stringify({target,mode:'fresh'},null,2)+'\n');
}else if(!snapshot||!snapshotSha256||!directory||!operation||!mappingFile||extra.length){
  process.stderr.write('Usage: node tools/legacy-unit-conversion.ts PRIVATE_SNAPSHOT.sqlite REVIEWED_SNAPSHOT_SHA256 NEW_UNIT_DIRECTORY OPERATION PRIVATE_MAPPING.json\n       node tools/legacy-unit-conversion.ts --teaching\n');
  process.exitCode=2;
}else try{
  const mapping=readPrivateConfiguration(mappingFile);
  const installed=convertLegacyUnit(snapshot,snapshotSha256,directory,operation,mapping);
  try{
    process.stdout.write(JSON.stringify({state:'installed',conversion:installed.conversion,memoir:installed.unit.memoir,
      editor:installed.unit.editor.scope,index:installed.unit.ordinary.root,placement:'active',
      configuration:'not_installed_by_this_operation',service:'not_started_by_this_operation',
      initialFunding:'zero',credential:installed.credential,...(installed.credential==='current'?{connection:join(installed.directory,'connection.json')}:{}),providers:'unchanged',sourceRetirement:'not_performed'},null,2)+'\n');
  }finally{installed.engine.close();}
}catch(error){
  // Refusals never print operator mappings, source bodies or credential data.
  const code=error&&typeof error==='object'&&'code' in error?String(error.code):'legacy_unit_conversion_failed';
  process.stderr.write(code+'\n');process.exitCode=1;
}
