/** A client's reading route is keyed on identity: one memoir advertised at a
 * changed address stays one route, keeps its saved authority and calls the
 * newest authenticated address. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {ClientReadingRoutes} from '../src/client-reading-routes.ts';
import {DelegatedReadAuthority} from '../src/delegated-read-client.ts';
const descriptor={issuer:'m_'+'1'.repeat(32),target:'m_'+'2'.repeat(32),endpoint:'https://old.example/m/beta/v1/commands',grant:'fictional-grant',name:'beta'};
const moved={...descriptor,endpoint:'https://new.example/m/beta/v1/commands'};

test('one memoir at two addresses is one route that follows the newest address',()=>{
  const routes=new ClientReadingRoutes(()=>1000),first=routes.addRoot('alpha',descriptor),second=routes.addRoot('alpha',moved);
  assert.equal(second,first,'the address is not part of the route key');
  assert.equal(first.route.endpoint,moved.endpoint);assert.deepEqual(first.ancestors,[descriptor.target]);
  assert.equal(routes.candidates('beta',descriptor.target).length,1,'no competing candidate for the same memoir');
  const restored=new ClientReadingRoutes(()=>1000,routes.snapshot());
  assert.equal(restored.candidates('beta',descriptor.target)[0].route.endpoint,moved.endpoint,'saved state keeps the identity key and newest address');
  assert.notEqual(routes.addRoot('alpha',{...descriptor,grant:'other-grant'}).key,first.key,'a different grant is a different authority');
});

test('saved authority is readdressed only within the same identity',()=>{
  const backend={request:async()=>{throw Error('unused');}} as any,authority=new DelegatedReadAuthority(descriptor,backend,'context',()=>1000);
  authority.readdress(moved);assert.equal(authority.route.endpoint,moved.endpoint);
  for(const other of [{...moved,target:'m_'+'3'.repeat(32)},{...moved,grant:'other'},{...moved,issuer:'m_'+'4'.repeat(32)}])assert.throws(()=>authority.readdress(other),/connection_identity/);
  assert.throws(()=>authority.readdress({...moved,endpoint:'http://outside.example/v1/commands'}));
});
