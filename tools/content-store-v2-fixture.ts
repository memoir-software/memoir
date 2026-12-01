/** Fictional storage version 2 instance for the content-store conversion
 * tests, built with the last version 2 release's own code from a checkout of
 * it, so the tests convert a file a version 2 release wrote rather than one
 * this release converted backwards. Its scripted end-to-end session (outside
 * AIs over `/v1/mcp`, scribes on the durable runner, no provider) is followed
 * by edge-case rows written through that release's Store. Writes
 * `instance.sql.gz` (a gzipped SQLite dump) and `fixture.json` (the founding
 * memoir's IDs and its owner's account) into OUTPUT, normally
 * test/fixtures/content-store-v2. Needs the `sqlite3` command.
 * The dump records the temporary directory the instance was built in, as
 * each runner's durable file: build it with TMPDIR set to a neutral path.
 * In the committed fixture that directory was replaced by /tmp/memoir-fixture
 * after the build, in six runner records; nothing else was edited.
 * Usage: node tools/content-store-v2-fixture.ts --baseline CHECKOUT OUTPUT */
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {gzipSync} from 'node:zlib';

const [flag,checkoutArg,outputArg,...extra]=process.argv.slice(2);
if(flag!=='--baseline'||!checkoutArg||!outputArg||extra.length)throw Error('Usage: node tools/content-store-v2-fixture.ts --baseline CHECKOUT OUTPUT');
const checkout=resolve(checkoutArg),output=resolve(outputArg);
const load=(path:string)=>import(pathToFileURL(join(checkout,path)).href);
const [{schemaVersion,row},{instance}]=await Promise.all(['src/store.ts','test/e2e-fixture.ts'].map(load));
if(schemaVersion!=='2')throw Error(`The fixture is built with a storage version 2 release; ${checkout} writes version ${schemaVersion}.`);
const x=await instance();
let fixture;
try{
  const owner=x.outside(),contributor=x.outside(x.contributor.token);
  for(let round=1;round<=3;round++){
    await owner.startup();await contributor.startup();
    await owner.call('source',{memoir:'memoir',title:`Fictional bakery log ${round}`,excerpt:`Round ${round}: the fictional harbor bakery proofs rye overnight in the cold room. `.repeat(16)});
    await owner.call('report',{memoir:'memoir',text:`Round ${round}: rye proofs overnight in the cold room and bakes at dawn. `.repeat(6).trim(),pages:['index']});
    await contributor.call('report',{memoir:'memoir',text:`Round ${round}: the index does not say who checks the cold room.`});
    await owner.call('send',{memoir:'memoir'});await contributor.call('send',{memoir:'memoir'});
    await x.settle();if(x.errors.length)throw Error(JSON.stringify(x.errors));
  }
  // Edge cases at the conversion's boundaries, as version 2 stored them.
  const s=x.e.store,at='2026-10-24T00:00:00.000Z',m=x.m.memoir;
  const edge={exact:'a'.repeat(1024),under:'b'.repeat(1023),accents:'é'.repeat(600),emoji:'🙂'.repeat(512),
    'we/ird~key':'c'.repeat(1500),'':'d'.repeat(1500),'~1':'e'.repeat(1500),nested:[['f'.repeat(1200),{g:'g'.repeat(1300)}]],
    lone:'\ud800'+'h'.repeat(1500),title:'i'.repeat(2000),hex:'0123456789abcdef'.repeat(4),description:'j'.repeat(1100)};
  s.put(row('fixture-edge','fixture-edge',m,edge));
  s.db.prepare("INSERT INTO records VALUES('fixture-proto','fixture-edge',?,'','','active',?)").run(m,'{"__proto__":{"k":"'+'k'.repeat(1300)+'"},"x":"'+'x'.repeat(1300)+'"}');
  s.event(m,'fixture','private','fixture-edge','fixture_whole','l'.repeat(1400),at);
  s.effect('fixture','whole','m'.repeat(1400),()=>'n'.repeat(1400));
  fixture={memoir:m,index:x.m.index,editor:x.m.editor,guidance:x.m.guidance,writing:x.m.writing,account:x.owner.account,
    baseline:execFileSync('git',['-C',checkout,'rev-parse','HEAD'],{encoding:'utf8'}).trim()};
  s.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
}finally{await x.close();}
mkdirSync(output,{recursive:true});
const dump=execFileSync('sqlite3',[join(x.dir,'memory.sqlite'),'.dump'],{maxBuffer:1<<30});
writeFileSync(join(output,'instance.sql.gz'),gzipSync(dump,{level:9}));
writeFileSync(join(output,'fixture.json'),JSON.stringify(fixture,null,2)+'\n');
console.log(JSON.stringify({...fixture,dumpBytes:dump.length,gzipBytes:readFileSync(join(output,'instance.sql.gz')).length}));
