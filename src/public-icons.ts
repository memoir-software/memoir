/** Fixed public brand assets only: no directory serving or request-derived paths. */
import {readFileSync} from 'node:fs';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {publicOrigin} from './public-origin.ts';

const assets=new Map([
  ['icon.svg','image/svg+xml'],['icon.png','image/png'],
  ['favicon.png','image/png'],['apple-touch-icon.png','image/png'],
  ['favicon.ico','image/x-icon']
].map(([name,type])=>['/'+name,{type,body:readFileSync(new URL('../public/'+name,import.meta.url))}]));

export function publicIcon(req:IncomingMessage,res:ServerResponse):boolean {
  const asset=assets.get((req.url??'').split('?')[0]);
  if(!asset)return false;
  if(req.method!=='GET'&&req.method!=='HEAD'){
    res.writeHead(405,{allow:'GET, HEAD','cache-control':'no-store'});res.end();return true;
  }
  res.writeHead(200,{'content-type':asset.type,'content-length':asset.body.length,
    'cache-control':'public, max-age=3600','x-content-type-options':'nosniff'});
  res.end(req.method==='HEAD'?undefined:asset.body);
  return true;
}

/** MCP icons must be fetched without credentials from the server's HTTPS origin.
 * Never derive it from an untrusted Host/forwarding header or guess a deployment. */
export function serverIcons(publicUrl:string|undefined) {
  const origin=publicOrigin(publicUrl);if(!origin)return undefined;
  return [
    {src:origin+'/icon.png',mimeType:'image/png',sizes:['192x192']},
    {src:origin+'/icon.svg',mimeType:'image/svg+xml',sizes:['any']}
  ];
}
