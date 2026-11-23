import {sessionBindings,sessionFilter} from './readership.ts';
import type {Store} from './store.ts';

/** Private offline replay for the signed-in account. The caller holds a read snapshot.
 * Only local, active page IDs and the group's start time leave the server. */
export function readingHistory(store:Store,memoir:string,account:string){
  const mine={scope:'mine' as const,account};
  const bindings=sessionBindings(memoir,mine),filter=sessionFilter('s',mine);
  const group="coalesce(json_extract(s.data,'$.readingGroup'),s.id)";
  const active="p.kind='page' AND p.state='active' AND p.memoir=$memoir";
  const groups=store.db.prepare(`SELECT ${group} AS context,min(julianday(e.at)) AS started,
    min(e.seq) AS firstEvent
    FROM records s LEFT JOIN events e ON e.subject=s.id AND e.type='session_started' AND e.memoir=s.memoir
    WHERE ${filter} GROUP BY context
    HAVING started IS NOT NULL AND max(EXISTS (
      SELECT 1 FROM credits c JOIN records p ON p.id=c.page WHERE c.session=s.id AND ${active}
    ))=1 ORDER BY started DESC, firstEvent DESC LIMIT 50`).all(bindings);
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
  const sessions=groups.map(g=>{
    const rows=pages.all({...bindings,context:String(g.context)});
    const milliseconds=Math.round((Number(g.started)-2440587.5)*86400000);
    return {startedAt:new Date(milliseconds).toISOString(),ordered:rows.every(r=>r.firstVisit!==null),pages:rows.map(r=>String(r.page))};
  });
  return {format:'memoir-reading-history-1',sessions};
}
