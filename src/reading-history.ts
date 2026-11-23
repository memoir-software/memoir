import {sessionBindings,sessionFilter} from './readership.ts';
import {digest,fail,type Store} from './store.ts';

export interface ReadingHistoryQuery {limit?:number;before?:string}
interface Position {audience:string;started:number;event:number}
function position(before:string,audience:string):Position {
  try {
    const p=JSON.parse(Buffer.from(before,'base64url').toString('utf8'));
    if(p?.audience===audience&&Number.isFinite(p.started)&&Number.isSafeInteger(p.event)&&p.event>0)return p;
  } catch { /* Invalid cursors use the same refusal across browsing operations. */ }
  return fail('invalid_cursor');
}

/** Private offline replay for the signed-in account. The caller holds a read snapshot.
 * Only local, active page IDs and the group's start time leave the server. */
export function readingHistory(store:Store,memoir:string,account:string,query:ReadingHistoryQuery={}){
  const mine={scope:'mine' as const,account};
  const bindings=sessionBindings(memoir,mine),filter=sessionFilter('s',mine);
  const group="coalesce(json_extract(s.data,'$.readingGroup'),s.id)";
  const active="p.kind='page' AND p.state='active' AND p.memoir=$memoir";
  const limit=query.limit??50;
  if(!Number.isInteger(limit)||limit<1||limit>50)fail('inspection_limit');
  const audience=digest(JSON.stringify([memoir,account]));
  const before=query.before===undefined?null:position(query.before,audience);
  const groups=store.db.prepare(`SELECT ${group} AS context,min(julianday(e.at)) AS started,
    min(e.seq) AS firstEvent
    FROM records s LEFT JOIN events e ON e.subject=s.id AND e.type='session_started' AND e.memoir=s.memoir
    WHERE ${filter} GROUP BY context
    HAVING started IS NOT NULL AND max(EXISTS (
      SELECT 1 FROM credits c JOIN records p ON p.id=c.page WHERE c.session=s.id AND ${active}
    ))=1 ${before?'AND (started,firstEvent)<($started,$event)':''}
    ORDER BY started DESC,firstEvent DESC LIMIT $limit`).all({...bindings,limit:limit+1,...(before?{started:before.started,event:before.event}:{})});
  const pages=store.db.prepare(`WITH members AS MATERIALIZED (
      SELECT s.id FROM records s WHERE ${filter} AND ${group}=$context
    ), received AS (
      SELECT DISTINCT c.page FROM members JOIN credits c ON c.session=members.id
      JOIN records p ON p.id=c.page WHERE ${active}
    ), visits AS (
      SELECT json_extract(e.data,'$.page') AS page,min(e.seq) AS firstVisit FROM members
      JOIN events e ON e.subject=members.id AND e.type='page_delivered' AND e.memoir=$memoir
      GROUP BY page
    ) SELECT r.page,v.firstVisit FROM received r LEFT JOIN visits v ON v.page=r.page
    ORDER BY v.firstVisit,r.page`);
  const sessions=groups.slice(0,limit).map(g=>{
    const rows=pages.all({...bindings,context:String(g.context)});
    const milliseconds=Math.round((Number(g.started)-2440587.5)*86400000);
    return {startedAt:new Date(milliseconds).toISOString(),ordered:rows.every(r=>r.firstVisit!==null),pages:rows.map(r=>String(r.page))};
  });
  const last=groups[limit-1];
  const next=groups.length>limit?Buffer.from(JSON.stringify({audience,started:last.started,event:last.firstEvent})).toString('base64url'):null;
  return {format:'memoir-reading-history-1',scope:'mine',sessions,next,readingCredit:false};
}
