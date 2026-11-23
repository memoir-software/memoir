import {pageArgument} from './browsing.ts';
import {sessionBindings,sessionFilter,type ReadingAudience} from './readership.ts';
import {fail,type Store} from './store.ts';

const sampleLimit=200;
const group="coalesce(json_extract(s.data,'$.readingGroup'),s.id)";
const activePage="p.kind='page' AND p.state='active' AND p.memoir=$memoir";

interface SampleNode {id:string;title:string;parent:string|null;delivered:boolean;firstVisit?:number}

/** The caller holds an authenticated snapshot of the account's own memoir.
 * Sample uniformly among eligible contexts, independent of how many pages
 * each received. Never return the selected context key to the caller. */
export function readingSample(store:Store,memoir:string,index:string,audience:ReadingAudience,page?:string){
  const bindings=sessionBindings(memoir,audience);
  const filter=sessionFilter('s',audience);
  const selected=page!==undefined?pageArgument(store,memoir,page):undefined;
  if(selected!==undefined&&!store.db.prepare(`SELECT 1 FROM records p WHERE p.id=? AND ${activePage}`).get({memoir},selected))fail('unavailable');
  const chosen=store.db.prepare(`SELECT ${group} AS context FROM records s WHERE ${filter} AND EXISTS (
      SELECT 1 FROM credits c JOIN records p ON p.id=c.page
      WHERE c.session=s.id AND ${activePage} ${selected!==undefined?'AND c.page=$page':''}
    ) GROUP BY ${group} ORDER BY random() LIMIT 1`).get(selected===undefined?bindings:{...bindings,page:selected});
  const nodes:SampleNode[]=[];
  const result={format:'memoir-reading-sample-1',scope:audience.scope,nodes,truncated:false,readingCredit:false};
  if(!chosen)return result;

  // Rejoin the chosen group's authorized sessions. A reading group can have
  // other participants; sharing a group key never expands account scope.
  // First find the current ancestral closure, then walk it from the index.
  // A bounded breadth-first prefix keeps every displayed child's parent visible.
  const rows=store.db.prepare(`WITH RECURSIVE delivered(id) AS MATERIALIZED (
      SELECT DISTINCT c.page FROM records s JOIN credits c ON c.session=s.id
      JOIN records p ON p.id=c.page WHERE ${filter} AND ${group}=$context AND ${activePage}
    ), paths(id,parent) AS (
      SELECT p.id,json_extract(p.data,'$.parent') FROM delivered d JOIN records p ON p.id=d.id
      UNION
      SELECT p.id,json_extract(p.data,'$.parent') FROM paths JOIN records p ON p.id=paths.parent WHERE ${activePage}
    ), tree(id,parent,depth) AS (
      SELECT id,parent,0 FROM paths WHERE id=$root AND parent IS NULL
      UNION ALL
      SELECT p.id,p.parent,t.depth+1 FROM tree t JOIN paths p ON p.parent=t.id
      ORDER BY 3,1 LIMIT $limit
    )
    SELECT t.id,t.parent,substr(json_extract(p.data,'$.title'),1,1024) AS title,
      d.id IS NOT NULL AS delivered FROM tree t JOIN records p ON p.id=t.id
      LEFT JOIN delivered d ON d.id=t.id ORDER BY t.depth,t.id`).all({
        ...bindings,context:String(chosen.context),root:index,limit:sampleLimit+1
      });
  for(const row of rows.slice(0,sampleLimit)){
    nodes.push({id:String(row.id),title:String(row.title),parent:row.parent===null?null:String(row.parent),delivered:!!row.delivered});
  }
  result.truncated=rows.length>sampleLimit;
  // Credits retain the most recent delivery. Only the original recorded event
  // sequence can establish first visits, including ties in the wall clock.
  const delivered=new Map(nodes.filter(n=>n.delivered).map(n=>[n.id,n]));
  const order=store.db.prepare(`SELECT json_extract(e.data,'$.page') AS page
    FROM records s JOIN events e ON e.subject=s.id AND e.memoir=s.memoir
    WHERE ${filter} AND ${group}=$context AND e.type='page_delivered'
      AND json_extract(e.data,'$.page') IN (SELECT value FROM json_each($pages))
    GROUP BY page ORDER BY min(e.seq)`).all({...bindings,context:String(chosen.context),pages:JSON.stringify([...delivered.keys()])});
  if(order.length===delivered.size)order.forEach((r,i)=>{delivered.get(String(r.page))!.firstVisit=i;});
  return result;
}
