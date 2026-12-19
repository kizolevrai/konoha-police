import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handler } from '../netlify/functions/data.mjs';
import '../public/sync.js';

const { merge, Conflict } = globalThis.KonohaSync;
const base = () => ({ ag: [{id:'a',g:6},{id:'b',g:7}], us: [], dr: [], logs: [], pd: {per:'Octobre'} });
const decision = (aid,to) => ({aid,to});
function fakeStore(initial) {
  let state = initial ? structuredClone(initial) : null, revision = initial ? 1 : 0;
  let etag = () => '"' + revision + '"';
  return {
    getWithMetadata: async () => state ? {data: structuredClone(state),etag:etag()} : null,
    setJSON: async (key,next,{onlyIfNew,onlyIfMatch}) => {
      if(onlyIfNew ? state!==null : onlyIfMatch!==etag()) return {modified:false};
      state=structuredClone(next);revision++;return {modified:true,etag:etag()};
    },
  };
}
const origin = 'https://konoha.example/.netlify/functions/data';
const read = fn => fn(new Request(origin));
const write = (fn,state,version) => fn(new Request(origin,{method:'POST',
  headers: version ? {'X-Konoha-Revision':version} : {}, body:JSON.stringify(state)}));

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
test('first write is conditional and stale/unversioned writes leave data intact', async () => {
  const fn=handler(fakeStore());
  const empty=await read(fn);
  assert.equal(empty.headers.get('cache-control'),'no-store');
  assert.equal(empty.headers.get('x-konoha-revision'),'empty');
  const start = base();
  assert.equal((await write(fn,start)).status,428);
  assert.equal((await write(fn,start,'empty')).status,200);
  assert.equal((await write(fn,start,'empty')).status,409);
  const a=await read(fn), b=await read(fn), fromA=await a.json(), fromB=await b.json();
  fromA.dr.push(decision('a',5));fromB.dr.push(decision('b',6));
  assert.equal((await write(fn,fromA,a.headers.get('x-konoha-revision'))).status,200);
  assert.equal((await write(fn,fromB,b.headers.get('x-konoha-revision'))).status,409);
  const next=await read(fn);
  assert.deepEqual((await next.json()).dr,[decision('a',5)]);
});
