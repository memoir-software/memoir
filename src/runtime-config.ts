import { readFileSync } from 'node:fs';
import type { ThinkingLevel } from '@earendil-works/pi-agent-core';
import {requireExecutableRole, type Role } from './engine/core.ts';
import { fail } from './store.ts';

export type Workload = 'scribe' | 'editor' | 'system-test' | 'reviewer';
/** `contextWindow` optionally declares this connection's model capacity in
 * tokens. It supersedes the adapter's registry or catalog value, so a route
 * whose static registry is stale can still admit the operator's chosen
 * context ceiling. It is capacity metadata, not a spending or session limit. */
export interface ConnectionProfile { adapter:string; provider:string; credentialRef:string; contextWindow?:number }
export interface ModelSelection { connection:string; model:string; thinkingLevel:ThinkingLevel }
export interface RuntimeConfig {
  version:1;
  connections:Record<string,ConnectionProfile>;
  workloads:Record<'scribe'|'editor'|'system-test',ModelSelection> & Partial<Record<'reviewer',ModelSelection>>;
}

/** Local service keys are single file names beneath the private state root. */
export function apiKeyFileName(reference:string):string|undefined {
  return /^file:([A-Za-z0-9][A-Za-z0-9._-]{0,127})$/.exec(reference)?.[1];
}

const fields=(value:any,names:string[])=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).every(key=>names.includes(key));
const text=(value:unknown)=>typeof value==='string'&&!!value.trim();

/** Configuration holds names and credential references, never credentials.
 * No account discovery, provider fallback or network operation occurs here.
 */
export function parseRuntimeConfig(value:unknown):RuntimeConfig {
  const c=value as RuntimeConfig;
  if(!fields(c,['version','connections','workloads'])||c.version!==1||
     !c.connections||typeof c.connections!=='object'||Array.isArray(c.connections)||
     !fields(c.workloads,['scribe','editor','system-test','reviewer']))fail('runtime_config');
  for(const profile of Object.values(c.connections)) {
    if(!fields(profile,['adapter','provider','credentialRef','contextWindow'])||
       ![profile.adapter,profile.provider,profile.credentialRef].every(text)||
       (Object.hasOwn(profile,'contextWindow')&&!(Number.isSafeInteger(profile.contextWindow)&&profile.contextWindow!>0)))fail('connection_config');
  }
  for(const use of ['scribe','editor','system-test','reviewer'] as const) {
    const selection=c.workloads[use];
    if(use==='reviewer'&&!Object.hasOwn(c.workloads,use))continue;
    if(!selection||!fields(selection,['connection','model','thinkingLevel'])||
       !text(selection.model)||!text(selection.connection)||!Object.hasOwn(c.connections,selection.connection)||
       !['off','minimal','low','medium','high','xhigh','max'].includes(selection.thinkingLevel))fail('model_selection');
  }
  return structuredClone(c);
}
export function loadRuntimeConfig(path:string|URL) {return parseRuntimeConfig(JSON.parse(readFileSync(path,'utf8')));}
export function workloadForRole(role:Role):Workload {
  requireExecutableRole(role);
  if(role==='external')fail('internal_role_required');
  return role==='editor'||role==='reviewer'?role:'scribe';
}

/** Review uses the ordinary model selection unless explicitly configured. */
export function selectionForWorkload(config:RuntimeConfig,use:Workload):ModelSelection {
  return config.workloads[use]??config.workloads.scribe;
}
