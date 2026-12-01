import test from 'node:test';
import assert from 'node:assert/strict';
import {prominence,formatActivity} from '../src/prominence.js';
const item=(id,total,reach,root=false)=>({node:{id,descendantCount:total-1,readership:reach===null?null:{score:reach,reach}},root});
test('Focus rescales size; readership uses the same honest percentage for color and gauge',()=>{
 const root=item('root',1000,1,true),branch=item('branch',100,.8),a=item('a',20,.4),b=item('b',20,.1);
 const wide=prominence([root,branch,a,b]),focused=prominence([{...branch,root:true},a,b]);
 assert.equal(wide(root).diameter,56);assert.equal(focused({...branch,root:true}).diameter,56);
 assert.ok(focused(a).diameter>wide(a).diameter);assert.equal(focused(a).color,wide(a).color);
 assert.equal(focused(a).reach,.4);assert.notEqual(focused(a).color,focused(b).color);
 const old={...a,node:{...a.node,readership:{score:1e-30,reach:.4}}};
 assert.equal(focused(old).color,focused(a).color,'age does not erase relative reach');
});
test('zero readership differs from unavailable; zero denominator stays unavailable',()=>{
 const root=item('root',3,1,true),zero=item('zero',1,0),unknown=item('unknown',1,null);
 const scale=prominence([root,zero,unknown]);assert.equal(scale(zero).reach,0);assert.equal(scale(unknown).reach,null);
 assert.notEqual(scale(zero).color,scale(unknown).color);assert.equal(scale(zero).diameter,10);
 const empty={...zero,node:{...zero.node,readership:{score:0,reach:null}}};assert.equal(scale(empty).reach,null);
 assert.notEqual(formatActivity(.000001),'0');assert.equal(formatActivity(0),'0');
});
