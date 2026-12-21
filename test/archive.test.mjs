import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../public/sync.js';

const { archiveKeys, commitArchive }=globalThis.KonohaSync;
const fixture=()=>({pd:{per:'Période',t:25,ags:[{n:'Agent',r:10000}]},
  hgRates:{1:20},pr:[],dr:[]});
const snapshot=state=>({entry:{archiveId:'unique',per:state.pd.per,hg:[['Commandant',1500]],
  ags:[{n:'Agent',r:10000,p:2500}]},pd:structuredClone(state.pd),
  rates:structuredClone(state.hgRates),archives:archiveKeys(state)});

for(const [field,change,reason] of [
  ['rates',s=>{s.hgRates[1]=40},'les taux de gestion'],
  ['draft',s=>{s.pd.ags[0].r=12000},'le brouillon'],
  ['another archive',s=>{s.pr.push({archiveId:'other',per:'Période'})},'les archives'],
]){
 test('changed '+field+' require a new review without any write',async()=>{
   const state=fixture(),intent=snapshot(state);
   change(state);
   const result=await commitArchive(intent,async()=>({state,version:'v2'}),()=>assert.fail('stale data written'));
   assert.equal(result.status,'review');
   assert.deepEqual(result.reasons,[reason]);
   assert.equal(intent.pd.ags[0].r,10000);
 });
}
test('revision retry detects a rate edit made after the first read',async()=>{
 const state=fixture(),intent=snapshot(state);let writes=0;
 const result=await commitArchive(intent,async()=>({state,version:'v'+writes}),async()=>{
   writes++;state.hgRates[1]=40;return false;
 });
 assert.equal(writes,1);
 assert.equal(result.status,'review');
 assert.equal(state.pr.length,0);
 assert.equal(state.pd.ags[0].r,10000);
});
test('unrelated promotion during a revision retry is preserved',async()=>{
 let state=fixture();const intent=snapshot(state);let writes=0;
 const result=await commitArchive(intent,async()=>({state,version:'v'+writes}),async(next)=>{
   writes++;
   if(writes===1){state.dr.push({aid:'other'});return false}
   assert.equal(state.pd.ags[0].r,10000);
   assert.equal(state.pr.length,0);
   state=next;return true;
 });
 assert.equal(result.status,'confirmed');
 assert.deepEqual(state.dr,[{aid:'other'}]);
 assert.equal(state.pr[0].ags[0].p,2500);
 assert.equal(state.pd.ags[0].r,0);
});
test('lost response can be retried without archiving twice',async()=>{
 let state=fixture();const intent=snapshot(state);
 const read=async()=>({state,version:'v'});
 await assert.rejects(commitArchive(intent,read,async next=>{state=next;throw Error('offline')}),/offline/);
 const result=await commitArchive(intent,read,()=>assert.fail('duplicate write'));
 assert.equal(result.status,'confirmed');
 assert.equal(state.pr.length,1);
});
test('failed write never resets the unarchived shared draft in memory',async()=>{
 const state=fixture(),intent=snapshot(state);
 await assert.rejects(commitArchive(intent,async()=>({state,version:'v'}),async()=>{throw Error('offline')}),/offline/);
 assert.equal(state.pr.length,0);assert.equal(state.pd.ags[0].r,10000);
});

test('the archive button keeps the visible draft until the server confirms the atomic write',{timeout:3000},async()=>{
 const {readFileSync}=await import('node:fs');
 const {createContext,runInContext}=await import('node:vm');
 const inline=readFileSync(new URL('../public/index.html',import.meta.url),'utf8').split('<script>')[1].split('load().then(')[0];
 const initial={...fixture(),ag:[],logs:[],us:[{pseudo:'Test',tabs:['prim']}]};
 const values=new Map();
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const elements={app:{},archiveMsg:{},hgForm:{dataset:{}}};
 let accept,arrived;
 const sent=new Promise(resolve=>{arrived=resolve});
 const ctx=createContext({
   KonohaSync:globalThis.KonohaSync,structuredClone,initial,AbortSignal,
   document:{getElementById:id=>elements[id]},window:{sessionStorage:storage,localStorage:storage},
   fetch:async(_,init)=>{if(init.method==='POST') {arrived();return new Promise(ok=>{accept=()=>ok(new Response('{"ok":true}',{headers:{'X-Konoha-Revision':'v2'}}))})}
      return new Response(JSON.stringify(initial),{headers:{'X-Konoha-Revision':'v1'}});
   },
 });
 const run=source=>runInContext(source,ctx);
 run(inline);run("S=structuredClone(initial);mode='netlify';me=S.us[0];R=()=>{};archPr()");
 await sent;
 assert.equal(run('S.pd.ags[0].r'),10000);
 assert.equal(run('S.pr.length'),0);
 assert.equal(elements.app.inert,true);
 accept();
 for(let i=0;i<20&&elements.app.inert;i++)await new Promise(r=>setImmediate(r));
 assert.equal(run('S.pd.ags[0].r'),0);
 assert.equal(run('S.pr.length'),1);
 assert.equal(elements.app.inert,false);
 assert.equal(elements.archiveMsg.textContent,'Période archivée.');
});
