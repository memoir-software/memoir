/** Explicit, inexpensive opt-in: only generated fictional text ever reaches OpenAI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {OpenAIEmbeddings,countOpenAITokens} from '../src/openai-embeddings.ts';
import {Engine} from '../src/engine/core.ts';
import {searchText} from '../src/semantic-search.ts';
import {row,digest} from '../src/store.ts';
import {setup,prepare} from './helpers.ts';
const helper=process.env.MEMOIR_TEST_OPENAI_COMMAND;
function fullPage(opening:string,sections:string[],tail:string){
 let body=opening+'\n\n';let cycle=0;
 while(body.length<10000)body+=sections[cycle++%sections.length]+'\n\n';
 return body+tail;
}
const english=fullPage('The fictional Alder workshop lends equipment to residents for household repairs. This handbook explains reservations, collection, maintenance and returns.',[
 'Members reserve drills, saws and sanders by recording the desired collection date in the community register. The volunteer on duty checks availability and confirms the reservation. A reservation holds an item for a specific household rather than for an entire neighbourhood group.',
 'At collection, the volunteer shows the resident the carrying case, protective glasses, fitted blade and charging lead. Both people inspect the casing and note existing scratches. Residents may decline an item that appears damaged and ask for another without losing their place in the queue.',
 'Before returning an item, remove loose dust with a dry cloth and gather the accessories listed inside the case. Do not dismantle motors or alter plugs. Report a missing part immediately so the next resident does not receive an incomplete set. A volunteer handles replacement arrangements.',
 'Saturday demonstrations take place on the covered bench beside the main room. They cover safe handling and ordinary domestic repairs. Children attend with an adult and remain away from the powered demonstration. Residents who prefer written guidance can ask for the illustrated cards.',
 'A resident who needs equipment for longer writes to the coordinator before the agreed return date. The coordinator checks the next reservation before granting an extension. Extensions are recorded in the same register; a friendly conversation outside the workshop does not change a confirmed reservation.',
], 'After an unexpected closure of the building, residents return equipment to the caretaker at the side entrance on the following weekday. The handover phrase is copper lantern; it identifies this fictional exercise only.');
const french=fullPage('Le jardin fictif des Aulnes conserve les pluies pour alimenter les plantations pendant les semaines sèches. Cette page explique les réserves, la distribution et le soin des légumes.',[
 'Les bénévoles récupèrent les précipitations dans deux grandes citernes raccordées aux gouttières. Une grille retient les feuilles avant leur arrivée dans la réserve. Chaque semaine, une personne vérifie le couvercle et retire les débris visibles sans descendre dans la cuve.',
 'La distribution se fait tôt le matin, lorsque le soleil chauffe encore peu les planches de légumes. Les habitants remplissent leurs récipients au robinet commun puis répartissent le contenu près des racines. Ils évitent de mouiller les feuilles et referment soigneusement le robinet après leur passage.',
 'Une épaisse couche de paille limite les pertes par évaporation autour des tomates et des courgettes. Les bénévoles la déplacent légèrement pour observer le sol avant de décider si un apport supplémentaire est nécessaire. Une surface sèche ne signifie pas toujours que les racines manquent de fraîcheur.',
 'Les nouveaux participants découvrent les règles pendant une visite du samedi. Le responsable présente le registre de surveillance, les chemins accessibles et les petites parcelles expérimentales. Les enfants peuvent observer les insectes avec un adulte et doivent rester loin des couvercles des citernes.',
 'Lorsque le niveau descend sous la marque bleue, la réserve restante est destinée en priorité aux jeunes plants. Les massifs décoratifs attendent le prochain épisode pluvieux. Le coordinateur inscrit cette mesure dans le carnet partagé et prévient les personnes inscrites pour la matinée suivante.',
], 'Si les deux cuves sont vides, le jardin suspend les nouveaux semis et protège les jeunes pousses avec des voiles ombragés. Le repère fictif de cette procédure est hirondelle cuivrée.');
const astronomy=fullPage('The fictional Rowan observatory hosts evening sessions for residents interested in the night sky. This page explains telescopes, weather observations and visitor arrangements.',[
 'Volunteers align the telescope before dusk and check that the eyepiece is securely attached. Visitors approach one at a time after their host describes the object in view. Nobody touches the mirror or moves the supporting tripod during an observation.',
 'Cloud cover is recorded before each session. If the sky is hidden, the group examines printed star maps indoors. The maps show seasonal constellations and the approximate position of bright planets. A cancelled viewing can still become a useful discussion of how the sky changes.',
 'Red lamps illuminate the path without dazzling visitors who have adjusted to darkness. Hosts check the batteries before the first group arrives. Late visitors wait by the entrance until a volunteer escorts them to the viewing position.',
], 'At the final session of the season, the archive volunteer records the observed objects and packs the printed maps into labelled boxes.');

test('actual OpenAI: whole 10k English/French pages, hybrid recall, revisions, privacy and restart cache',{skip:!helper},async()=>{
 const f=setup();let e=f.e;const calls:{characters:number;tokens:number;ms:number}[]=[];
 let provider=new OpenAIEmbeddings({provider:'openai',model:'text-embedding-3-large',apiKeyCommand:JSON.parse(helper!),memoirs:[f.m.memoir]});
 let indexer!:ReturnType<Engine['enableSearchIndexing']>;
 const instrument=()=>{
  const original=provider.embed.bind(provider);provider.embed=async(text,assertAccess)=>{
   assert.equal(e.store.inTransaction,false);assert.ok(!text.includes('PRIVATE-FIXTURE-SECRET'));
   const at=performance.now(),result=await original(text,assertAccess);calls.push({characters:text.length,tokens:result.tokens,ms:Math.round(performance.now()-at)});return result;
  };e.configureSearch(provider);indexer=e.enableSearchIndexing({delayMs:0});
 };
 const page=(id:string,title:string,body:string,memoir=f.m.memoir,parent=f.m.index)=>e.store.put(row('page',id,memoir,{id,memoir,parent,title,name:title.toLowerCase(),body,requires:[],links:[],revision:digest(title+body),updated:new Date().toISOString()}));
 try{
  instrument();page('p_lend','Community repair equipment',english);page('p_garden','Réserves du jardin',french);page('p_stars','Evenings at the observatory',astronomy);
  const forbidden={memoir:f.m.editor,index:e.memoir(f.m.editor).data.index};page('p_private','PRIVATE-FIXTURE-SECRET','PRIVATE-FIXTURE-SECRET',forbidden.memoir,forbidden.index);
  await indexer.settled();const before=calls.length;await assert.rejects(e.findSemantic(f.s.token,forbidden.memoir,'rental DIY kit'),{code:'unavailable'});assert.equal(calls.length,before);
  const pages=['p_lend','p_garden','p_stars'].map(id=>e.store.get(id)!.data);
  for(const p of pages){assert.ok(p.body.length>=10000);assert.ok(countOpenAITokens(searchText(p))<=8192);}
  const credits=e.store.db.prepare('SELECT * FROM credits').all();
  for(const [query,id] of [['rental DIY kit','p_lend'],['arroser potager sécheresse','p_garden'],['copper lantern','p_lend'],['hirondelle cuivrée','p_garden']]){
   const result=await e.findSemantic(f.s.token,f.m.memoir,query);
   console.log(JSON.stringify({query,expected:id,top:result.matches.slice(0,4).map(p=>({id:p.id,lexical:p.lexical,semantic:p.semantic,score:p.score})),coverage:result.semantic}));
   assert.equal(result.semantic.status,'complete');assert.equal(result.matches[0].id,id);
   if(query==='rental DIY kit'||query==='arroser potager sécheresse')assert.equal(result.matches[0].lexical,0);
  }
  assert.deepEqual(e.store.db.prepare('SELECT * FROM credits').all(),credits);assert.equal(e.read(f.s.token,'p_lend').status,'withheld');
  prepare(e,f.s.token,f.m.index);assert.equal(e.read(f.s.token,'p_lend').status,'delivered');
  const cached=calls.length,writes=e.store.writes;const warmTimes:number[]=[];
  for(let i=0;i<20;i++){const at=performance.now();await e.findSemantic(f.s.token,f.m.memoir,'rental DIY kit');warmTimes.push(performance.now()-at);}
  assert.equal(calls.length,cached);assert.equal(e.store.writes,writes);
  const cpu=process.cpuUsage(),resources=process.resourceUsage();await new Promise(r=>setTimeout(r,300));const idleCpu=process.cpuUsage(cpu),idleResources=process.resourceUsage();
  assert.equal(calls.length,cached);assert.equal(e.store.writes,writes);
  const prior=e.store.get('p_lend')!.data.revision;page('p_lend','Community repair equipment',english+'\n\nThe spring reopening takes place on Tuesday.');await indexer.settled();
  const updated=await e.findSemantic(f.s.token,f.m.memoir,'rental DIY kit');assert.equal(calls.length,cached+1);assert.notEqual(updated.matches.find(p=>p.id==='p_lend')!.revision,prior);
  e.close();e=new Engine(f.path,undefined,{unit:f.unit});provider=new OpenAIEmbeddings({provider:'openai',model:'text-embedding-3-large',apiKeyCommand:JSON.parse(helper!),memoirs:[f.m.memoir]});instrument();
  const restart=calls.length;const result=await e.findSemantic(f.s.token,f.m.memoir,'rental DIY kit');assert.equal(result.semantic.status,'complete');assert.equal(calls.length,restart+1);
  warmTimes.sort((a,b)=>a-b);
  console.log(JSON.stringify({inputs:calls,totalTokens:calls.reduce((n,c)=>n+c.tokens,0),estimatedUSD:calls.reduce((n,c)=>n+c.tokens,0)*.13/1e6,warmMedianMs:warmTimes[10],warmP95Ms:warmTimes[18],rssBytes:process.memoryUsage().rss,idle300ms:{cpuMicroseconds:idleCpu,fsRead:idleResources.fsRead-resources.fsRead,fsWrite:idleResources.fsWrite-resources.fsWrite,involuntaryContextSwitches:idleResources.involuntaryContextSwitches-resources.involuntaryContextSwitches,voluntaryContextSwitches:idleResources.voluntaryContextSwitches-resources.voluntaryContextSwitches},fixturePages:pages.map(p=>({id:p.id,characters:p.body.length,inputCharacters:searchText(p).length,tokens:countOpenAITokens(searchText(p))}))}));
 }finally{e.close();}
});
