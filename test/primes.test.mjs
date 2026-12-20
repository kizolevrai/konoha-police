import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const inline = readFileSync(new URL('../public/index.html',import.meta.url),'utf8')
  .split('<script>')[1].split('load().then(')[0];
const fixture = (rates) => ({
  pd:{per:'Test',t:25,ags:[{n:'Agent',r:1000}]},
  pr:[{per:'Archive',hg:[['Commandant',123]]}],
  ...(rates&&{hgRates:rates}),
});
function app(state=fixture()){
  const cells={hgForm:{dataset:{dirty:'1'}},hgMessage:{},hg1:{value:'17,5'},hg2:{value:'15'},hg3:{value:'6,5'},hg4:{value:'5'},ps:{},pp0:{}};
  const ctx=createContext({state,structuredClone,KonohaSync:{},document:{getElementById:id=>cells[id]}});
  const run=source=>runInContext(source,ctx);
  run(inline);run("S=state;R=()=>{};let saves=0;save=()=>{saves++}");
  return {state,run,cells};
}
test('legacy defaults calculate against the remainder rather than the number of people',()=>{
  const {run}=app();
  assert.equal(run('pc().re'),750);
  assert.equal(run('pc().hg[0][1]'),131);
  assert.equal(run("S.pd.ags=[{r:500},{r:500}];pc().hg[0][1]"),131);
});
test('editing one grade supports a decimal comma, saves the rate and keeps archives unchanged',()=>{
  const {state,run,cells}=app();
  cells.hg1.value='20,5';
  run('saveManagementRates()');
  assert.equal(run('saves'),1);
  assert.equal(state.hgRates[1],20.5);
  assert.equal(run('pc().hg[0][1]'),154);
  assert.equal(state.pr[0].hg[0][1],123);
  run('archPr()');
  assert.equal(state.pr[1].hg[0][1],154);
  assert.equal(state.pr[1].hgRates[1],20.5);
  assert.equal(state.hgRates[1],20.5);
});
test('rejects invalid numbers and totals over 100 percent',()=>{
  const {state,run,cells}=app();
  cells.hg1.value='-5';run('saveManagementRates()');
  assert.match(cells.hgMessage.textContent,/entre 0 et 100/);
  cells.hg1.value='95';run('saveManagementRates()');
  assert.match(cells.hgMessage.textContent,/dépasser 100/);
  assert.equal(run('saves'),0);
  assert.equal(state.hgRates,undefined);
});
test('a budget allocated at 100 percent is not exceeded by rounding',()=>{
  const {run}=app(fixture({1:50,2:50,3:0,4:0}));
  assert.equal(run('managementShares(3,managementRates(S)).reduce((sum,h)=>sum+h[1],0)'),3);
});

test('archives and ceremony show the archived payout next to the amount reported',()=>{
  const state=fixture();
  const {run,cells}=app(state);
  delete cells.hgForm.dataset.dirty;
  run('archPr()');
  state.pd.t=99;
  // Verify both public archive rendering and the text exported from ceremony prep.
  assert.match(run('VW.prim()'),/Rapporté 1\s000 Ryo · À verser 250 Ryo/);
  assert.match(run('cerText({last:0,L:[],P:S.pr})'),/Rapporté 1\s000 Ryo · À verser 250 Ryo/);
  assert.equal(state.pr[1].ags[0].p,250);
});
test('older entries use their archived rate only when the payout was not stored',()=>{
  const {run}=app();
  assert.match(run("archivedAgentAmounts({n:'Agent',r:100,p:0},{t:25})"),/À verser 0 Ryo/);
  assert.match(run("archivedAgentAmounts({n:'Agent',r:100},{t:25})"),/À verser 25 Ryo/);
  assert.match(run("archivedAgentAmounts({n:'Agent',r:100},{})"),/À verser —/);
  assert.match(run("archivedAgents({ags:[{n:'<Alice>',r:100,p:25}]})"),/&lt;Alice&gt;/);
});
