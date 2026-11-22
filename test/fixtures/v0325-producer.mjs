/** Invoked only inside an immutable af668edc source archive by the fixture generator.
 * It uses the released producers and teaching, never the candidate Engine. */
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const [root,database]=process.argv.slice(1);
const {Engine}=await import(pathToFileURL(join(root,'src/engine/core.ts')));
const {loadSystem}=await import(pathToFileURL(join(root,'src/system.ts')));
const at='2026-10-31T12:00:00.000Z',e=new Engine(database,()=>at),teaching=loadSystem();
try {
  e.installSystem(teaching);
  const memoir=e.found('Fictional v0.3.25 orchard','found-orchard');
  const owner=e.createAccount(memoir.memoir,'Fictional orchard owner',true);
  const member=e.createAccount(memoir.memoir,'Fictional orchard member');
  const revoked=e.createAccount(memoir.memoir,'Fictional former participant');
  e.fund(memoir.memoir,80,'first-fund');e.fund(memoir.memoir,20,'second-fund');
  const replacement=e.replaceCredentialSecret(member.account,null);e.revokeCredential(revoked.account);
  const sibling=e.found('Fictional unrelated pottery','found-pottery');
  const siblingOwner=e.createAccount(sibling.memoir,'Fictional pottery owner',true);
  e.fund(sibling.memoir,23,'sibling-fund');
  const schema=e.store.db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all();
  const tables={};
  for(const table of schema.filter(r=>r.type==='table')){
    tables[table.name]=e.store.db.prepare(`SELECT * FROM "${table.name}" ORDER BY rowid`).all().map(row=>
      Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value instanceof Uint8Array?{$bytes:Buffer.from(value).toString('base64')}:value])));
  }
  const payload={schema,tables},digest=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  // A refusal variant is produced by the same old engine after the founded
  // snapshot. Opening a sibling context must not hide behind unit selection.
  e.contexts.open(siblingOwner.token,'fictional-sibling-context');
  const siblingSessionRows=e.store.db.prepare('SELECT * FROM records ORDER BY rowid').all().filter(r=>!tables.records.some(old=>old.id===r.id));
  if(siblingSessionRows.length!==2||siblingSessionRows.some(r=>!['session','session_credential'].includes(r.kind)))throw Error('Unexpected old context producer state.');
  const siblingSessionEvents=e.store.db.prepare('SELECT * FROM events ORDER BY seq').all().filter(r=>!tables.events.some(old=>old.seq===r.seq));
  if(siblingSessionEvents.length!==1||siblingSessionEvents[0].type!=='session_started')throw Error('Unexpected old context event.');
  process.stdout.write(JSON.stringify({scenario:{at,memoir,owner,member,revoked,replacement,sibling,siblingOwner},
    teaching:{fingerprint:e.store.get('system').data.fingerprint,pages:teaching.length},payload,digest,siblingSessionRows,siblingSessionEvents}));
} finally {e.close();}
