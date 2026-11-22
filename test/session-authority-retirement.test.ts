import test from 'node:test';
import assert from 'node:assert/strict';
import {digest} from '../src/store.ts';
import {setupUnit} from './native-helpers.ts';

function fixture(){const f=setupUnit(),{e,m,a}=f,s=f.s;return {e,m,a:{...a,account:a.credential},s};}

test('session credential retirement rejects all authentication and reserves the old deterministic token',()=>{
  const {e,a,s}=fixture();try{
    const credential=e.store.get(digest(s.token))!,before=e.store.get(s.session);credential.state='revoked';e.store.put(credential);
    for(const active of [true,false])assert.throws(()=>e.session(s.token,active),{code:'unavailable'});
    assert.equal(e.contexts.knows(a.token,'reader'),false);
    assert.throws(()=>e.contexts.open(a.token,'reader'),{code:'unavailable'});
    assert.deepEqual(e.store.get(s.session),before);assert.equal(e.store.get(digest(s.token))!.state,'revoked');
    assert.equal(e.store.list('session').length,1);
    const fresh=e.contexts.open(a.token,'fresh-context');assert.notEqual(fresh.token,s.token);assert.notEqual(fresh.session,s.session);
    assert.equal(e.store.db.prepare('SELECT count(*) AS n FROM credits WHERE session=?').get(fresh.session)!.n,0);
  }finally{e.close();}
});

test('retired context cannot be replaced and a directly requested occupied token is refused',()=>{
  const {e,a,s}=fixture();try{
    const old=e.store.get(s.session)!;old.state='retired';e.store.put(old);
    assert.throws(()=>e.contexts.open(a.token,'reader'),{code:'unavailable'});
    assert.throws(()=>e.contexts.newSession(a.account,old.memoir,'external',null,'other','sys_external',digest(a.token),s.token),{code:'unavailable'});
    assert.equal(e.store.get(digest(s.token))!.data.session,s.session);
    assert.equal(e.store.list('session').length,1);
  }finally{e.close();}
});

test('intact external contexts resume and active terminal credentials still support receipt inspection',()=>{
  const {e,a,s}=fixture();try{
    assert.deepEqual(e.contexts.open(a.token,'reader'),s);assert.equal(e.contexts.knows(a.token,'reader'),true);
    const old=e.store.get(s.session)!;old.state='ended';e.store.put(old);
    assert.equal(e.session(s.token,false).id,s.session);assert.throws(()=>e.session(s.token),{code:'unavailable'});
  }finally{e.close();}
});
