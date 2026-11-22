import test from 'node:test';
import assert from 'node:assert/strict';
import {SemanticSearch,wordSearch,type SearchResult} from '../src/semantic-search.ts';
import {loadSystem} from '../src/system.ts';
import type {Page} from '../src/pages.ts';
import type {EmbeddingProvider} from '../src/embeddings.ts';

// A fixed relevance set for find (#611): the top five previews should hold the
// right page. Hit rates are reported as diagnostics; every query must hit.
const page=(id:string,title:string,body:string,parent:string|null='p_index'):Page=>
  ({id,memoir:'m',title,name:title.toLowerCase().replaceAll(' ','-'),body,parent,requires:[],links:[],revision:id,updated:''});
const studio=[
  page('p_index','Harbour Pottery Studio','A shared pottery studio by the harbour. Its areas cover firing, glazes, clay, classes, membership, safety, sales, money and the team who run it.',null),
  page('p_kiln','Kiln firing','Bisque firings reach cone 04 and glaze firings cone 6 in the large electric kiln. Load shelves so pieces do not touch; a full firing takes about fourteen hours.'),
  page('p_kiln_repair','Kiln element repair','Theo replaces worn kiln elements and the thermocouple when firings run slow. Order spare elements before the holiday rush; repairs take a day.'),
  page('p_glaze','Glaze recipes','Celadon and tenmoku are the house glazes. Mix each batch from the recipe card and fire a test tile before glazing a full kiln load.'),
  page('p_glaze_fault','Glaze faults','Crawling usually means dusty bisque; pinholes come from underfired clay bodies; crazing means the glaze shrinks more than the clay. Each fault has its remedy here.'),
  page('p_clay','Clay supply','Stoneware and porcelain arrive from the regional supplier on Fridays. Keep three months of stock; porcelain is reserved for advanced members.'),
  page('p_reclaim','Clay reclaim','Scraps and trimmings are slaked in buckets, dried on plaster bats and wedged again. Reclaimed stoneware is free for members.'),
  page('p_classes','Evening classes','Wheel-throwing classes run on Tuesday and Thursday evenings for beginners and returning students. Ines teaches both groups.'),
  page('p_class_sign','Class enrolment and waitlist','Students sign up online for a six-week class. When a class is full they join the waitlist; refunds are possible until the second session.'),
  page('p_members','Studio membership','Monthly members get a shelf, a key and open-studio hours on weekends. New members receive their key after a safety walkthrough.'),
  page('p_safety','Studio safety','Silica dust is the main hazard. Clean wet, never sweep; wear a respirator when mixing glazes; keep the kiln room ventilated.'),
  page('p_sales','Holiday market sales','The studio runs a stall at the December market. Price pieces before packing them and bring the card reader and spare bags.'),
  page('p_online','Online shop','The website sells mugs and bowls. Pack fragile pots in double boxes with paper fill; shipping is charged at cost.'),
  page('p_finance','Studio finances','Rent, materials and electricity are the main costs. Mara keeps the accounts and files quarterly tax returns.'),
  page('p_electric','Electricity costs','The kiln draws most of the studio power. The tariff is cheaper overnight, so the bill is lower when firings run off-peak.'),
  page('p_people','Studio team','Mara owns the studio, Theo is the technician who maintains the kiln and wheels, and Ines teaches the evening classes.'),
  page('p_decisions','Decisions log','In March firings moved to off-peak hours to cut the power bill. In June class prices rose to cover materials.'),
  page('p_commissions','Commissions','Custom dinnerware orders need a deposit and take about ten weeks from the agreed design to delivery.'),
  page('p_wheel','Wheel maintenance','Clean splash pans after each session and check the drive belts monthly. Theo replaces worn belts.'),
  page('p_workflow','Weekly studio workflow','Each week runs the same way: reclaim on Monday, glazing and loading on Wednesday, firing on Friday and unloading on Saturday.'),
];
// Expected pages: a query hits when one of them is among the first five.
const studioQueries:[string,string[]][]=[
  ['kiln',['p_kiln']],
  ['glaze',['p_glaze']],
  ['clay',['p_clay','p_reclaim']],
  ['power bill',['p_electric']],
  ['sign up for a class',['p_class_sign']],
  ['dust and breathing protection',['p_safety']],
  ['pinholes in the glaze',['p_glaze_fault']],
  ['who repairs the kiln',['p_kiln_repair']],
  ['custom dinnerware order',['p_commissions']],
  ['shipping fragile pots',['p_online']],
  ['recycling clay scraps',['p_reclaim']],
  ['why did firings move off-peak',['p_decisions']],
  ['weekly workflow',['p_workflow']],
  ['membership key',['p_members']],
];
const systemQueries:[string,string[]][]=[
  // The multi-memory system-route check (#558) once needed limit:20 for this query.
  ['memory',['sys_what-memory-is-for','sys_purpose','sys_memory']],
  ['system guidance',['sys_index']],
  ['raise a report',['sys_report-help']],
  ['unsent items',['sys_unsent']],
  ['supporting sources',['sys_source-help']],
  ['rename a page',['sys_structural-identity']],
  ['test mode feedback',['sys_testing']],
  ['import a collection',['sys_import']],
  ['idle time',['sys_unsent']],
  ['earlier wording',['sys_history-detail']],
  ['interruption',['sys_recovery-help']],
  ['message accounts',['sys_editor-contact']],
];
// Deterministic stand-in for a meaning model: words map to shared concepts,
// so differently worded queries still land near the right page.
const concepts:Record<string,string[]>={
  firing:['kiln','firing','firings','fire','cone','bisque','load','loading','unloading'],
  glaze:['glaze','glazes','glazing','celadon','tenmoku','pinholes','crawling','crazing','tile'],
  clay:['clay','stoneware','porcelain','reclaim','reclaimed','scraps','trimmings','slaked','wedged','recycling'],
  teaching:['class','classes','students','beginners','teaches','sign','waitlist','enrolment','session'],
  money:['price','prices','cost','costs','bill','rent','tax','accounts','deposit','tariff','finances','cheaper'],
  energy:['electricity','power','electric','tariff','overnight','off','peak'],
  safety:['dust','silica','respirator','breathing','ventilated','safety','protection','hazard'],
  selling:['sales','market','stall','shop','website','shipping','pack','packing','fragile','sells','order','orders','delivery'],
  repair:['repair','repairs','replaces','worn','maintains','maintenance','technician','belts','spare'],
  people:['who','owns','mara','theo','ines','team'],
  schedule:['weekly','week','monday','wednesday','friday','saturday','workflow','routine','monthly'],
  membership:['member','members','membership','key','shelf','open'],
  making:['dinnerware','custom','commissions','mugs','bowls','pots','pieces','design'],
  decision:['why','decisions','moved','move','rose'],
};
const axes=Object.keys(concepts);
function embedder():EmbeddingProvider{
  return {identity:'concept-stub',maxTokens:4096,dimensions:axes.length+1,close(){},async embed(text){
    const words=text.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)??[],vector=Array(axes.length+1).fill(0);
    for(const word of words)axes.forEach((axis,i)=>{if(concepts[axis].includes(word))vector[i]++;});
    vector[axes.length]=0.5;return {tokens:words.length+1,vector};
  }};
}
async function fused(pages:Page[],provider=embedder()){
  const search=new SemanticSearch(provider,':memory:');await search.warm(pages);
  return {find:(query:string)=>search.find(pages,query),close:()=>search.close()};
}
function measure(name:string,queries:[string,string[]][],ranked:Map<string,SearchResult>){
  const rows=queries.map(([query,expected])=>{
    const ids=ranked.get(query)!.matches.map(m=>m.id),rank=Math.min(...expected.map(id=>ids.indexOf(id)).filter(i=>i>=0))+1;
    return {query,rank:Number.isFinite(rank)?rank:null};
  });
  const top=(n:number)=>rows.filter(r=>r.rank!==null&&r.rank<=n).length;
  return {name,rows,top1:top(1),top5:top(5),total:rows.length};
}
test('relevance set: each query puts its page in the top five (#611)',async t=>{
  const search=await fused(studio);
  const system=loadSystem().map(p=>({...page(`sys_${p.name}`,p.title,p.body,null),name:p.name}));
  try{
    const fusedResults=new Map<string,SearchResult>(),wordResults=new Map<string,SearchResult>(),systemResults=new Map<string,SearchResult>();
    for(const [query] of studioQueries){fusedResults.set(query,await search.find(query));wordResults.set(query,wordSearch(studio,query));}
    for(const [query] of systemQueries)systemResults.set(query,wordSearch(system,query));
    const sets=[measure('studio, fused',studioQueries,fusedResults),measure('studio, words only',studioQueries,wordResults),measure('system pages, words only',systemQueries,systemResults)];
    for(const set of sets){
      t.diagnostic(`${set.name}: top-1 ${set.top1}/${set.total}, top-5 ${set.top5}/${set.total}`);
      for(const row of set.rows)t.diagnostic(`  ${JSON.stringify(row.query)} rank ${row.rank??'none'}`);
    }
    const index=systemResults.get('memory')!.matches.findIndex(m=>m.id==='sys_index')+1;
    t.diagnostic(`system "memory": sys_index rank ${index||'none'}`);
    for(const set of [sets[0],sets[2]])for(const row of set.rows)assert.ok(row.rank!==null&&row.rank<=5,`${set.name}: ${row.query} ranked ${row.rank}`);
    // Without meaning, "dust and breathing protection" has no word evidence for the safety page.
    assert.equal(sets[1].top5,sets[1].total-1);
  }finally{search.close();}
});
test('equal word matches leave the order to meaning, not page identifiers (#611)',async()=>{
  // Live case: every candidate matched each query word, so identifier order
  // decided the lexical ranking and pushed the second-closest meaning to fifth.
  const scores:Record<string,number>={p_a:0.473,p_b:0.39,p_c:0.37,p_d:0.36,p_e:0.34,p_z:0.449};
  const pages=Object.keys(scores).map(id=>page(id,`Coordinator note ${id}`,`The coordinator workflow, part ${id}.`));
  const provider:EmbeddingProvider={identity:'scripted',maxTokens:4096,dimensions:2,close(){},async embed(text){
    const id=Object.keys(scores).find(id=>text.includes(`part ${id}.`)),s=id?scores[id]:1;
    return {tokens:4,vector:[s,Math.sqrt(1-s*s)]};
  }};
  const search=await fused(pages,provider);
  try{
    const result=await search.find('coordinator workflow');
    assert.deepEqual(result.matches.map(m=>m.id),['p_a','p_z','p_b','p_c','p_d','p_e']);
    assert.ok(result.matches.every(m=>m.lexical===1));
  }finally{search.close();}
});
test('a word match in the title outranks the same match only in the body (#611)',()=>{
  const pages=[page('p_a','Shelf notes','Members leave greenware on the drying shelf.'),page('p_b','Drying greenware','Leave pieces under plastic for two days.')];
  assert.deepEqual(wordSearch(pages,'greenware').matches.map(m=>m.id),['p_b','p_a']);
});
test('find marks a result weak only when no match contains a query word (#137)',async()=>{
  // Fused scores are ranks: the relevance set's strong queries already top out
  // near 0.033, so only the absence of word evidence marks weakness.
  const search=await fused(studio);
  try{
    for(const [query] of studioQueries)assert.equal((await search.find(query)).weak,undefined,query);
    for(const query of ['parking permits','Jonas Albrecht','python deployment script']){
      const result=await search.find(query);
      assert.equal(result.weak,true,query);assert.ok(result.matches.length>0&&result.matches.every(m=>m.lexical===0));
    }
    // Without meaning, the same query finds nothing rather than a weak list.
    const words=wordSearch(studio,'wedding photographer');assert.equal(words.matches.length,0);assert.equal(words.weak,undefined);
  }finally{search.close();}
});
test('each match names the query words it contains and whether words, meaning or both ranked it (#137)',async()=>{
  const words=wordSearch(studio,'kiln electricity parking').matches.find(m=>m.id==='p_electric')!;
  assert.deepEqual(words.matchedTerms,['kiln','electricity']);assert.equal(words.matchedBy,'lexical');assert.equal(words.matchedTermsOmitted,undefined);
  const search=await fused(studio);
  try{
    const result=await search.find('kiln electricity parking');
    const both=result.matches.find(m=>m.id==='p_electric')!;assert.deepEqual(both.matchedTerms,['kiln','electricity']);assert.equal(both.matchedBy,'both');
    for(const m of (await search.find('parking permits')).matches){assert.deepEqual(m.matchedTerms,[]);assert.equal(m.matchedBy,'semantic');}
  }finally{search.close();}
  // A long query lists a bounded prefix of its matched words and counts the rest.
  const long=Array.from({length:15},(_,i)=>`term${i}`).join(' '),listed=wordSearch([page('p_long','Long',long)],long).matches[0];
  assert.deepEqual(listed.matchedTerms,Array.from({length:10},(_,i)=>`term${i}`));assert.equal(listed.matchedTermsOmitted,5);
});
test('a query word matches whole terms, and an identifier or filename only as written (#924)',()=>{
  // Live case: "#876" matched every page holding 876 inside a longer number,
  // and "D-525" split into "d" and "525", so "d" matched nearly every page.
  const pages=[
    page('p_issue','Search ranking issue','Issue #876 tracks the ranking fix. Decision D-525 settled the term rule; semantic-search.ts holds it.'),
    page('p_stock','Widget stock','The depot holds 2876 widgets and order 8765 ships Monday.'),
    page('p_dates','Delivery dates','Deliveries arrive on day 5250 of the plan, and the old drawings stay in drawer D.'),
    page('p_meaning','Semantics notes','The semantics of search results and its parts.'),
    page('p_glaze','Glaze recipes','Celadon and tenmoku are the house glazes.'),
  ];
  const found=(query:string)=>wordSearch(pages,query).matches.map(m=>m.id);
  assert.deepEqual(found('#876'),['p_issue']);
  assert.deepEqual(found('D-525'),['p_issue']);
  assert.deepEqual(found('semantic-search.ts'),['p_issue']);
  assert.deepEqual(found('D-777'),[]);
  assert.deepEqual(wordSearch(pages,'D-525 #876').matches[0].matchedTerms,['d-525','876']);
  // Words still match across punctuation and case; fragments inside longer words do not.
  assert.deepEqual(found('GLAZES'),['p_glaze']);assert.deepEqual(found('celad'),[]);
  assert.deepEqual(found('d 525'),['p_issue','p_dates']);
  // Scripts written without spaces between words keep matching inside a run.
  assert.deepEqual(wordSearch([page('p_tokyo','東京','東京駅に集合します。')],'東京駅').matches.map(m=>m.id),['p_tokyo']);
  assert.deepEqual(wordSearch([page('p_tokyo','旅行','東京駅に集合します。')],'東京').matches.map(m=>m.id),['p_tokyo']);
});
test('with meaning too, an identifier puts its page first and an absent one is weak (#924)',async()=>{
  const pages=[...studio,page('p_issue','Ranking note','Issue #876 and decision D-525 changed how the studio site search ranks.'),
    page('p_stock','Shelf stock','The store holds 2876 mugs and order 8765 ships on day 5250.')];
  const search=await fused(pages);
  try{
    for(const query of ['#876','D-525']){const result=await search.find(query);assert.equal(result.matches[0].id,'p_issue',query);assert.equal(result.weak,undefined,query);}
    assert.equal((await search.find('D-777')).weak,true);
  }finally{search.close();}
});
