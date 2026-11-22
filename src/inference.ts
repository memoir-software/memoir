import { getSupportedThinkingLevels,type Model,type Api } from '@earendil-works/pi-ai';
import type { ThinkingLevel } from '@earendil-works/pi-agent-core';
import { selectionForWorkload,type ConnectionProfile,type RuntimeConfig,type Workload } from './runtime-config.ts';
import { fail } from './store.ts';
import type {InferenceStream} from './inference-attempt.ts';

export interface ResolvedInference { model:Model<Api>; stream:InferenceStream }
export interface InferenceConnection { resolve(model:string):Promise<ResolvedInference> }
export type ConnectionFactory=(profile:ConnectionProfile)=>InferenceConnection;

/** Composition only. Each adapter owns its catalog, authentication and wire
 * restrictions. Multiple profiles can use the same provider with different keys.
 */
export function configureConnections(config:RuntimeConfig,factories:ReadonlyMap<string,ConnectionFactory>) {
  const connections=new Map<string,InferenceConnection>();
  for(const [name,profile] of Object.entries(config.connections)) {
    const factory=factories.get(profile.adapter);if(!factory)fail('connection_adapter_unavailable');
    const connection=factory(profile),contextWindow=profile.contextWindow;
    // A declared capacity supersedes the adapter's registry or catalog value.
    connections.set(name,contextWindow===undefined?connection:{async resolve(model){
      const resolved=await connection.resolve(model);return {...resolved,model:{...resolved.model,contextWindow}};
    }});
  }
  return connections;
}

export async function resolveInference(config:RuntimeConfig,use:Workload,connections:ReadonlyMap<string,InferenceConnection>):Promise<ResolvedInference & {thinkingLevel:ThinkingLevel;connection:string}> {
  const selected={...selectionForWorkload(config,use)};const provider=config.connections[selected.connection].provider;
  const connection=connections.get(selected.connection);
  if(!connection)fail('connection_unavailable');
  const resolved=await connection.resolve(selected.model);
  if(resolved.model.id!==selected.model||resolved.model.provider!==provider)fail('resolved_model_mismatch');
  if(!getSupportedThinkingLevels(resolved.model).includes(selected.thinkingLevel))fail('thinking_level_unavailable');
  return {...resolved,thinkingLevel:selected.thinkingLevel,connection:selected.connection};
}
