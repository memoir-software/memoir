/** SQL shared by runtime creation and offline schema comparison. These producers
 * do not open a database, inspect placement authority or execute copied SQL. */
import type {UnitDescriptor} from './unit-descriptor.ts';

export const contentTables=`CREATE TABLE IF NOT EXISTS content_pack (id INTEGER PRIMARY KEY, size INTEGER NOT NULL, body BLOB NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS content (
        hash BLOB NOT NULL UNIQUE CHECK(length(hash)=32), size INTEGER NOT NULL, codec INTEGER NOT NULL CHECK(codec IN (0,1,2)),
        body BLOB, pack INTEGER REFERENCES content_pack(id), start INTEGER,
        CHECK((codec=2)=(body IS NULL) AND (codec=2)=(pack IS NOT NULL AND start IS NOT NULL))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS content_codec ON content(codec,size);`;

export const storageSchema=(version:string)=>`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA auto_vacuum=INCREMENTAL; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS records (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, memoir TEXT NOT NULL,
        actor TEXT NOT NULL, parent TEXT NOT NULL, state TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
        refs TEXT CHECK(refs IS NULL OR json_valid(refs))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS records_kind ON records(kind,memoir,state);
      CREATE INDEX IF NOT EXISTS records_feedback_delivery ON records(kind) WHERE kind='feedback-delivery';
      CREATE INDEX IF NOT EXISTS records_feedback_pending ON records(coalesce(json_extract(data,'$.nextAttemptAt'),0),id)
        WHERE kind='feedback-delivery' AND state='pending';
      CREATE INDEX IF NOT EXISTS records_feedback_unresolved ON records(kind)
        WHERE kind='feedback-delivery' AND state IN ('attempting','uncertain');
      CREATE INDEX IF NOT EXISTS records_grant_target ON records(json_extract(data,'$.target')) WHERE kind='grant';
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
        subject TEXT NOT NULL, type TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)),
        refs TEXT CHECK(refs IS NULL OR json_valid(refs))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS events_subject ON events(subject,seq);
      CREATE INDEX IF NOT EXISTS events_activity ON events(memoir,type,seq);
      CREATE INDEX IF NOT EXISTS events_subject_type ON events(subject,type,seq);
      CREATE TABLE IF NOT EXISTS receipts (
        actor TEXT NOT NULL, key TEXT NOT NULL, input TEXT NOT NULL, output TEXT NOT NULL,
        refs TEXT CHECK(refs IS NULL OR json_valid(refs)),
        PRIMARY KEY(actor,key)
      ) STRICT;
      ${contentTables}
      CREATE TABLE IF NOT EXISTS credits (
        session TEXT NOT NULL, page TEXT NOT NULL, revision TEXT NOT NULL, delivered TEXT NOT NULL,
        PRIMARY KEY(session,page)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS credits_page_session ON credits(page,session);
      CREATE INDEX IF NOT EXISTS records_external_context ON records(memoir,coalesce(json_extract(data,'$.readingGroup'),id))
        WHERE kind='session' AND json_extract(data,'$.role')='external' AND json_extract(data,'$.task') IS NULL;
      CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY,value TEXT NOT NULL) STRICT;
      INSERT OR IGNORE INTO config VALUES ('schema','${version}');
    `;

export const unitConversionSchema=`
      CREATE TRIGGER IF NOT EXISTS unit_conversion_insert BEFORE INSERT ON config WHEN NEW.key='legacy-conversion-provenance' AND EXISTS(SELECT 1 FROM config WHERE key=NEW.key) BEGIN SELECT RAISE(ABORT,'unit_conversion_immutable'); END;
      CREATE TRIGGER IF NOT EXISTS unit_conversion_update BEFORE UPDATE ON config WHEN OLD.key='legacy-conversion-provenance' OR NEW.key='legacy-conversion-provenance' BEGIN SELECT RAISE(ABORT,'unit_conversion_immutable'); END;
      CREATE TRIGGER IF NOT EXISTS unit_conversion_delete BEFORE DELETE ON config WHEN OLD.key='legacy-conversion-provenance' BEGIN SELECT RAISE(ABORT,'unit_conversion_immutable'); END;
    `;

export function unitRecordGuards(unit:UnitDescriptor):Record<string,string>{
    // SQL consumers have exactly the same boundary as put/event. These
    // literals are validated opaque IDs, not caller-defined SQL fragments.
    const scopes=[unit.memoir,unit.editor.scope].map(s=>"'"+s+"'").join(',');
    const guards:Record<string,string>={};
    for(const table of ['records','events','history_order'])for(const action of ['INSERT','UPDATE']){
      const name=`unit_${table}_${action}`;
      guards[name]=`CREATE TRIGGER ${name} BEFORE ${action} ON ${table}
        WHEN NEW.memoir NOT IN (${scopes}) AND NOT (NEW.memoir='system' AND
          (unit_installing_corpus()=1 OR unit_updating_corpus()=1))
        BEGIN SELECT RAISE(ABORT,'unit_ownership'); END`;
    }
    guards.unit_system_update=`CREATE TRIGGER unit_system_update BEFORE UPDATE ON records WHEN (OLD.memoir='system' OR NEW.memoir='system') AND NOT (
      OLD.memoir='system' AND
      unit_updating_corpus()=1 AND NEW.id=OLD.id AND NEW.kind=OLD.kind AND NEW.memoir=OLD.memoir AND
      NEW.actor=OLD.actor AND NEW.parent=OLD.parent AND (OLD.kind='page' OR OLD.kind='memoir' AND OLD.id='system' OR
        OLD.kind='retirement' AND OLD.id='retirement:'||OLD.parent))
      BEGIN SELECT RAISE(ABORT,'unit_system_immutable'); END`;
    guards.unit_immutable_replace=`CREATE TRIGGER unit_immutable_replace BEFORE INSERT ON records
      WHEN EXISTS(SELECT 1 FROM records WHERE id=NEW.id AND (memoir='system' OR kind IN ('review-snapshot','review-snapshot-page','companion-revision')))
      AND NOT (unit_updating_corpus()=1 AND NEW.memoir='system' AND NEW.kind='retirement' AND NEW.id='retirement:'||NEW.parent AND
        EXISTS(SELECT 1 FROM records WHERE id=NEW.id AND memoir='system' AND kind=NEW.kind AND actor=NEW.actor AND parent=NEW.parent))
      BEGIN SELECT RAISE(ABORT,'unit_evidence_immutable'); END`;
    guards.unit_evidence_collision_update=`CREATE TRIGGER unit_evidence_collision_update BEFORE UPDATE ON records
      WHEN NEW.id<>OLD.id AND EXISTS(SELECT 1 FROM records WHERE id=NEW.id AND
        (memoir='system' OR kind IN ('review-snapshot','review-snapshot-page','companion-revision')))
      BEGIN SELECT RAISE(ABORT,'unit_evidence_immutable'); END`;
    guards.unit_system_insert=`CREATE TRIGGER unit_system_insert BEFORE INSERT ON records WHEN NEW.memoir='system' AND
      unit_installing_corpus()<>1 AND NOT (unit_updating_corpus()=1 AND NEW.kind IN ('page','revision','retirement','unit-teaching-update'))
      BEGIN SELECT RAISE(ABORT,'unit_ownership'); END`;
    for(const action of ['INSERT','UPDATE']){const name=`unit_teaching_receipt_${action}`;
      guards[name]=`CREATE TRIGGER ${name} BEFORE ${action} ON records WHEN NEW.kind='unit-teaching-update' AND
        (NEW.memoir<>'system' OR unit_updating_corpus()<>1) BEGIN SELECT RAISE(ABORT,'unit_ownership'); END`;
    }
    for(const table of ['events','history_order'])for(const action of ['UPDATE','DELETE']){
      const name=`unit_system_${table}_${action}`;
      guards[name]=`CREATE TRIGGER ${name} BEFORE ${action} ON ${table} WHEN (OLD.memoir='system'${action==='UPDATE'?" OR NEW.memoir='system' OR EXISTS(SELECT 1 FROM "+table+" WHERE memoir='system' AND (seq=NEW.seq"+(table==='history_order'?' OR revision=NEW.revision':'')+"))":''})
        BEGIN SELECT RAISE(ABORT,'unit_system_immutable'); END`;
    }
    for(const table of ['events','history_order']){
      const name=`unit_system_${table}_replace`;
      guards[name]=`CREATE TRIGGER ${name} BEFORE INSERT ON ${table}
        WHEN EXISTS(SELECT 1 FROM ${table} WHERE memoir='system' AND (seq=NEW.seq${table==='history_order'?' OR revision=NEW.revision':''}))
        BEGIN SELECT RAISE(ABORT,'unit_system_immutable'); END`;
    }
    return guards;
}

export const unitFixedGuards=[
`CREATE TRIGGER IF NOT EXISTS unit_host_kinds_INSERT BEFORE INSERT ON records
      WHEN NEW.kind IN ('resource','dogfood-context','dogfood-session','developer-feedback','feedback-delivery','ownership-recovery','teaching-update')
      BEGIN SELECT RAISE(ABORT,'unit_host_private_record'); END;
      CREATE TRIGGER IF NOT EXISTS unit_live_payload_INSERT BEFORE INSERT ON records
      WHEN (NEW.kind='memoir' AND NEW.id<>NEW.memoir) OR
        (NEW.kind='draft' AND json_extract(NEW.data,'$.memoir') IS NOT NEW.memoir) OR
        (NEW.kind='revision' AND json_extract(NEW.data,'$.page.memoir') IS NOT NEW.memoir)
      BEGIN SELECT RAISE(ABORT,'unit_payload_ownership'); END;`
,`CREATE TRIGGER IF NOT EXISTS unit_host_kinds_UPDATE BEFORE UPDATE ON records
      WHEN NEW.kind IN ('resource','dogfood-context','dogfood-session','developer-feedback','feedback-delivery','ownership-recovery','teaching-update')
      BEGIN SELECT RAISE(ABORT,'unit_host_private_record'); END;
      CREATE TRIGGER IF NOT EXISTS unit_live_payload_UPDATE BEFORE UPDATE ON records
      WHEN (NEW.kind='memoir' AND NEW.id<>NEW.memoir) OR
        (NEW.kind='draft' AND json_extract(NEW.data,'$.memoir') IS NOT NEW.memoir) OR
        (NEW.kind='revision' AND json_extract(NEW.data,'$.page.memoir') IS NOT NEW.memoir)
      BEGIN SELECT RAISE(ABORT,'unit_payload_ownership'); END;`
,`
      CREATE TRIGGER IF NOT EXISTS unit_payload_insert BEFORE INSERT ON records
      WHEN NEW.kind IN ('page','session') AND (json_extract(NEW.data,'$.memoir') IS NOT NEW.memoir OR
        (NEW.kind='page' AND json_extract(NEW.data,'$.id') IS NOT NEW.id))
      BEGIN SELECT RAISE(ABORT,'unit_payload_ownership'); END;
      CREATE TRIGGER IF NOT EXISTS unit_payload_update BEFORE UPDATE ON records
      WHEN NEW.kind IN ('page','session') AND (json_extract(NEW.data,'$.memoir') IS NOT NEW.memoir OR
        (NEW.kind='page' AND json_extract(NEW.data,'$.id') IS NOT NEW.id))
      BEGIN SELECT RAISE(ABORT,'unit_payload_ownership'); END;
      CREATE TRIGGER IF NOT EXISTS unit_descriptor_update BEFORE UPDATE ON config WHEN OLD.key='unit-descriptor' OR NEW.key='unit-descriptor'
      BEGIN SELECT RAISE(ABORT,'unit_descriptor_immutable'); END;
      CREATE TRIGGER IF NOT EXISTS unit_descriptor_delete BEFORE DELETE ON config WHEN OLD.key='unit-descriptor'
      BEGIN SELECT RAISE(ABORT,'unit_descriptor_immutable'); END;
      CREATE TRIGGER IF NOT EXISTS unit_descriptor_replace BEFORE INSERT ON config WHEN NEW.key='unit-descriptor'
      BEGIN SELECT RAISE(ABORT,'unit_descriptor_immutable'); END;
      CREATE TRIGGER IF NOT EXISTS unit_evidence_update BEFORE UPDATE ON records WHEN OLD.kind IN ('review-snapshot','review-snapshot-page','companion-revision')
      BEGIN SELECT RAISE(ABORT,'unit_evidence_immutable'); END;
      CREATE TRIGGER IF NOT EXISTS unit_system_delete BEFORE DELETE ON records WHEN OLD.memoir='system'
      BEGIN SELECT RAISE(ABORT,'unit_system_immutable'); END;
    `
];

export function unitPlacementGuards():string[]{
  const statements:string[]=[];
      for(const table of ['records','events','history_order','receipts','credits','content','content_pack','config'])for(const action of ['INSERT','UPDATE','DELETE']){
        const transition=table==='config'&&action==='UPDATE'
          ? " AND NOT (OLD.key='unit-placement' AND NEW.key='unit-placement' AND unit_placement_change(OLD.value,NEW.value)=1)" : '';
        statements.push(`CREATE TRIGGER IF NOT EXISTS unit_fence_${table}_${action} BEFORE ${action} ON ${table}
          WHEN coalesce((SELECT json_extract(value,'$.lifecycle') FROM config WHERE key='unit-placement'),'missing')<>'active'${transition}
          BEGIN SELECT RAISE(ABORT,'unit_fenced'); END;
          CREATE TRIGGER IF NOT EXISTS unit_host_${table}_${action} BEFORE ${action} ON ${table}
          WHEN unit_host_admitted()<>1${transition} BEGIN SELECT RAISE(ABORT,'unit_fenced'); END;`);
      }
      statements.push(`CREATE TRIGGER IF NOT EXISTS unit_placement_insert BEFORE INSERT ON config WHEN NEW.key='unit-placement'
        BEGIN SELECT RAISE(ABORT,'unit_placement_immutable'); END;
        CREATE TRIGGER IF NOT EXISTS unit_placement_delete BEFORE DELETE ON config WHEN OLD.key='unit-placement'
        BEGIN SELECT RAISE(ABORT,'unit_placement_immutable'); END;
        CREATE TRIGGER IF NOT EXISTS unit_placement_update BEFORE UPDATE ON config WHEN OLD.key='unit-placement' OR NEW.key='unit-placement'
        BEGIN SELECT CASE WHEN unit_placement_change(OLD.value,NEW.value)<>1 THEN RAISE(ABORT,'unit_placement_immutable') END; END;`);
  return statements;
}
