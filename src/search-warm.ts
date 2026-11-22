/** Private host operation: warm one explicitly named memoir, without opening reading contexts. */
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {loadSearchConfig,createEmbeddings} from './embeddings.ts';
import {SemanticSearch} from './semantic-search.ts';
import type {Page} from './pages.ts';
import {resolveJson} from './content.ts';
export async function warmSearch(database:string,memoir:string){
  const config=loadSearchConfig(database);if(!config)throw Error('Configure DATABASE.search.json first.');
  const db=new DatabaseSync(database,{readOnly:true});let search:SemanticSearch|undefined;
  try{
    if(!db.prepare("SELECT 1 FROM records WHERE id=? AND kind='memoir'").get(memoir))throw Error('Memoir unavailable.');
    // Explicit host authority, exact memoir only. A snapshot never carries a read credit.
    const pages=db.prepare("SELECT data,refs FROM records WHERE kind='page' AND memoir=? AND state='active' ORDER BY id").all(memoir).map(r=>resolveJson(db,r) as Page);
    search=new SemanticSearch(createEmbeddings(config),database+'.search.sqlite');
    if(search.provider.supportsMemoir&&!search.provider.supportsMemoir(memoir))throw Error('Memoir not enabled for embedding.');
    const result=await search.warm(pages);
    return {...result,note:'Snapshot warmed. Later page changes are indexed by the running services. The cache retains at most 10000 inputs; larger scopes cannot remain fully cached.'};
  }finally{search?.close();db.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{if(process.argv.length!==4)throw Error('Usage: node src/search-warm.ts DATABASE MEMOIR_ID');console.log(JSON.stringify(await warmSearch(resolve(process.argv[2]),process.argv[3]),null,2));}
  catch{console.error('Search warm failed. Check the existing database, exact memoir ID and local search configuration. Memory is unchanged; successful cache entries are retained.');process.exitCode=1;}
}
