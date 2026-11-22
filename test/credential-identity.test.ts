import test from 'node:test';
import assert from 'node:assert/strict';
import {digest,row} from '../src/store.ts';
import {accountMonitor} from '../src/account-monitor.ts';
import {setup,prepare,sendReport} from './helpers.ts';

test('collector identity is ordinary; replacement preserves attribution and invalidates prior secrets and sessions',()=>{
  const {e,m,a,s}=setup();try{
    const collector=e.createCredential(m.memoir,'Collector'),cs=e.contexts.open(collector.token,'collector');prepare(e,cs.token,cs.entry);
    assert.notEqual(collector.credential,a.account);
    assert.equal(e.connectionAccess(collector.token).permission,'ordinary');
    assert.equal(e.connectionAccess(a.token).permission,'owner');
    assert.throws(()=>e.editor.overview(cs.token),{code:'owner_required'});
    assert.throws(()=>e.read(cs.token,e.store.get(m.editor)!.data.index),{code:'unavailable'});
    assert.throws(()=>e.issueCredential(a.account),{code:'credential_identity_required'});
    assert.throws(()=>e.createCredential(m.memoir,'Second owner','owner'),{code:'owner_exists'});
    const draft=sendReport(e,s.token,'A preserved fictional report.').batch;
    // Legacy installation: two keys pointed at the owner. Adoption must revoke both.
    const legacy='fictional-old-device-secret';e.store.put(row('credential',digest(legacy),m.memoir,{account:a.account,memoirs:[m.memoir]}));
    const old=e.contexts.open(legacy,'old-device');prepare(e,old.token,old.entry);
    const replacement=e.replaceCredentialSecret(a.account,null);
    assert.equal(replacement.credential,a.account);
    for(const secret of [a.token,legacy]){
      assert.throws(()=>e.connectionAccess(secret),{code:'unavailable'});
      assert.throws(()=>accountMonitor(e,secret,{view:'open'}),{code:'unavailable'});
      assert.throws(()=>e.currentPagesForAccount(secret),{code:'unavailable'});
    }
    for(const session of [s,old]){
      assert.throws(()=>e.read(session.token,m.index),{code:'unavailable'});
      assert.throws(()=>e.editor.overview(session.token),{code:'unavailable'});
    }
    const renewed=e.contexts.open(replacement.token,'renewed');prepare(e,renewed.token,renewed.entry);
    assert.equal(e.store.get(draft)!.actor,a.account);
    assert.equal(e.store.get(collector.credential)!.data.owner,false);
    assert.equal(e.revokeCredential(a.account).revoked,1);
    assert.throws(()=>e.connectionAccess(replacement.token),{code:'unavailable'});
    assert.equal(e.connectionAccess(collector.token).account,collector.credential);
  }finally{e.close();}
});

