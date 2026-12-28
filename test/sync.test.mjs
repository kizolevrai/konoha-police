import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../public/sync.js';

const { merge, Conflict } = globalThis.KonohaSync;
const base = () => ({ ag: [{id:'a',g:6},{id:'b',g:7}], us: [], dr: [], logs: [], pd: {per:'Octobre'} });
const decision = (aid,to) => ({aid,to});
test('preserves independent pending decisions and unrelated updates', () => {
  const b=base(), l=base(), r=base();
  l.dr.push(decision('a',5));r.dr.push(decision('b',6));r.pd.per='Novembre';
  const next=merge(b,l,r);
  assert.deepEqual(next.dr,[decision('b',6),decision('a',5)]);
  assert.equal(next.pd.per,'Novembre');
});
test('does not silently replace another decision for the same agent', () => {
  const b=base(), l=base(), r=base();
  l.dr.push(decision('a',5));r.dr.push(decision('a',4));
  assert.throws(()=>merge(b,l,r),Conflict);
});
test('keeps new pending rows when another user applies earlier decisions', () => {
  const b=base();b.dr=[decision('a',5)];
  const l=structuredClone(b),r=structuredClone(b);
  l.dr=[];l.ag[0].g=5;l.logs.push({id:'new',ag:'a'});
  r.dr.push(decision('b',6));
  const next=merge(b,l,r);
  assert.deepEqual(next.dr,[decision('b',6)]);
  assert.equal(next.ag[0].g,5);
  assert.equal(next.logs.length,1);
});
test('retry after a lost response recognizes an already applied edit', () => {
  const b=base(),l=base(),r=base();
  l.dr.push(decision('a',5));r.dr.push(decision('a',5),decision('b',6));
  assert.deepEqual(merge(b,l,r),r);
});
