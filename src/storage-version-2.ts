/** Storage version 2, as the last version 2 release created it, frozen
 * (src/store.ts at 79604034). The routine update converts a version 2
 * database to the content store (content-migration.ts); these statements let
 * the conversion refuse anything else and let checkDatabase verify the
 * update's own version 2 backup, the rollback copy. Never change them. */
import {DatabaseSync} from 'node:sqlite';

export const version2Tables=`
      CREATE TABLE IF NOT EXISTS records (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, memoir TEXT NOT NULL,
        actor TEXT NOT NULL, parent TEXT NOT NULL, state TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS records_kind ON records(kind,memoir,state);
      CREATE INDEX IF NOT EXISTS records_actor ON records(kind,actor,state);
      CREATE INDEX IF NOT EXISTS records_parent ON records(kind,parent,state);
      CREATE INDEX IF NOT EXISTS records_parent_id ON records(kind,parent,id);
      CREATE INDEX IF NOT EXISTS records_unfinished_tasks ON records(memoir,id) WHERE kind='task' AND state NOT IN ('finished','failed','stopped');
      CREATE INDEX IF NOT EXISTS records_page_parent ON records(memoir,json_extract(data,'$.parent'),id) WHERE kind='page' AND state='active';
      CREATE INDEX IF NOT EXISTS records_dated_deadline ON records(memoir,json_extract(data,'$.date'),id) WHERE kind='dated-review' AND state='pending';
      CREATE TABLE IF NOT EXISTS history_order (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, revision TEXT NOT NULL UNIQUE REFERENCES records(id),
        memoir TEXT NOT NULL, page TEXT NOT NULL, reason TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS history_page ON history_order(page,seq);
      CREATE INDEX IF NOT EXISTS history_memoir_sequence ON history_order(memoir,seq);
      CREATE INDEX IF NOT EXISTS history_publication ON history_order(memoir,reason,seq);
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY, memoir TEXT NOT NULL, actor TEXT NOT NULL, audience TEXT NOT NULL,
        subject TEXT NOT NULL, type TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS events_subject ON events(subject,seq);
      CREATE INDEX IF NOT EXISTS events_activity ON events(memoir,type,seq);
      CREATE INDEX IF NOT EXISTS events_subject_type ON events(subject,type,seq);
      CREATE TABLE IF NOT EXISTS receipts (
        actor TEXT NOT NULL, key TEXT NOT NULL, input TEXT NOT NULL, output TEXT NOT NULL,
        PRIMARY KEY(actor,key)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS credits (
        session TEXT NOT NULL, page TEXT NOT NULL, revision TEXT NOT NULL, delivered TEXT NOT NULL,
        PRIMARY KEY(session,page)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS credits_page_session ON credits(page,session);
      CREATE INDEX IF NOT EXISTS records_external_context ON records(memoir,coalesce(json_extract(data,'$.readingGroup'),id))
        WHERE kind='session' AND json_extract(data,'$.role')='external' AND json_extract(data,'$.task') IS NULL;
      CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY,value TEXT NOT NULL) STRICT;`;
/** The tables of version 2, which a conversion copies one for one. */
export const version2TableNames=['config','credits','events','history_order','receipts','records','sqlite_sequence'];
/** The digest of version 2's schema, as backup.ts computes it for a database. */
export function version2SchemaDigest(schema:(db:DatabaseSync)=>string) {
  const db=new DatabaseSync(':memory:');try{db.exec(version2Tables);return schema(db);}finally{db.close();}
}
