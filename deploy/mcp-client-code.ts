/** node deploy/mcp-client-code.ts RELEASE [--list]
 * The Memoir MCP client's code in one release directory (a release's `next/`,
 * or a checkout), for memoir-deploy.sh to decide whether the MCP client changed
 * (docs/deploy.md#the-memoir-mcp-client): src/client-main.ts, every module it imports,
 * directly or not, the files and directories those modules read beside
 * themselves (`new URL('…', import.meta.url)`), and package.json with
 * package-lock.json, which choose its packages. Prints one sha256 over their
 * paths and contents; --list prints the paths instead. RELEASE, the deploy's
 * stamp, is left out: it differs in every release. A module whose imports or
 * neighbouring files this cannot list exits 1, and the deploy then treats the
 * MCP client as changed. */
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {dirname,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

export const mcpClientEntry='src/client-main.ts';

export function mcpClientFiles(release:string):string[] {
  const root=resolve(release),files=new Set<string>(['package.json','package-lock.json']),modules:string[]=[];
  const inside=(from:string,path:string,spec:string)=>{
    const rel=relative(root,path);
    if(rel.startsWith('..')||rel===''||resolve(root,rel)!==path)throw Error(`${from} refers to ${spec}, outside the release`);
    return rel.split(sep).join('/');
  };
  const add=(from:string,path:string,spec:string)=>{
    const rel=inside(from,path,spec);
    if(rel==='RELEASE')return;
    if(/\.[cm]?js$/.test(rel))throw Error(`${from} imports ${spec}, which this does not follow`);
    if(rel.endsWith('.ts')){if(!existsSync(path))throw Error(`${from} imports ${spec}, which is missing`);if(!files.has(rel)){files.add(rel);modules.push(rel);}return;}
    if(existsSync(path)&&statSync(path).isDirectory()){
      for(const entry of readdirSync(path,{recursive:true,withFileTypes:true}))if(entry.isFile()||entry.isSymbolicLink())files.add(inside(from,join(entry.parentPath,entry.name),spec));
    } else files.add(rel);
  };
  add('the MCP client',join(root,mcpClientEntry),mcpClientEntry);
  while(modules.length){
    const rel=modules.pop()!,file=join(root,rel),here=dirname(file);
    let text=readFileSync(file,'utf8');
    const local=(spec:string)=>spec.startsWith('./')||spec.startsWith('../');
    // Static imports and re-exports, side-effect imports and literal dynamic imports.
    for(const m of text.matchAll(/\bfrom\s*(['"])([^'"\n]+)\1|\bimport\s*(['"])([^'"\n]+)\3|\bimport\s*\(\s*(['"])([^'"\n]+)\5\s*\)/g)){
      const spec=m[2]??m[4]??m[6]!;if(local(spec))add(rel,resolve(here,spec),spec);
    }
    // Files beside the module; a concatenated name reads its whole directory.
    text=text.replace(/new URL\(\s*(['"])([^'"\n]+)\1\s*(\+[^,()]*)?,\s*import\.meta\.url\s*\)/g,(_,_q,spec:string,rest:string|undefined)=>{
      if(rest&&!spec.endsWith('/'))throw Error(`${rel} reads ${spec}… beside itself by a computed name`);
      add(rel,resolve(here,spec),spec);return '';
    });
    // The check whether the module is the command being run reads nothing.
    text=text.replace(/import\.meta\.url\s*===\s*pathToFileURL\(|===\s*fileURLToPath\(\s*import\.meta\.url\s*\)/g,'');
    if(/\bimport\s*\(\s*[^'"\s]/.test(text))throw Error(`${rel} imports a module by a computed name`);
    if(/\bimport\.meta\b/.test(text))throw Error(`${rel} uses import.meta in a way this cannot follow`);
    if(/\brequire\s*\(\s*['"]|\bcreateRequire\s*\(/.test(text))throw Error(`${rel} loads modules with require`);
    // A path relative to the working directory, which is the release's.
    if(/\b(?:fork|Worker|readFileSync|readdirSync)\s*\(\s*['"`](?!\/)/.test(text))throw Error(`${rel} starts or reads a file by a path relative to the working directory`);
  }
  return [...files].sort();
}

export function mcpClientCode(release:string):string {
  const root=resolve(release),hash=createHash('sha256');
  for(const rel of mcpClientFiles(root)){
    const path=join(root,rel);
    hash.update(`${rel}\0${existsSync(path)?createHash('sha256').update(readFileSync(path)).digest('hex'):'missing'}\n`);
  }
  return hash.digest('hex');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [release,option]=process.argv.slice(2);
  try{
    if(!release||option!==undefined&&option!=='--list'||process.argv.length>4)throw Error('usage: mcp-client-code.ts RELEASE [--list]');
    console.log(option?mcpClientFiles(release).join('\n'):mcpClientCode(release));
  }catch(e){console.error((e as Error).message);process.exitCode=1;}
}
