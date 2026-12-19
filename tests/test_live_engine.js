"use strict";
const assert=require("node:assert/strict"),E=require("../docs/engine.js");
const step=60000;
function bar(i,o,c,v=1,closed=true){return {t:i*step,o,c,h:Math.max(o,c)+.2,l:Math.min(o,c)-.2,v,buy:v*.6,end:(i+1)*step-1,closed}}
const bars=Array.from({length:80},(_,i)=>bar(i,100,100));
assert.equal(E.derive(bars,step).signals.length,0);
const trend=Array.from({length:80},(_,i)=>bar(i,100+i*.08,100+(i+1)*.08));
const open=bar(80,106.4,110,5,false);
assert.ok(E.derive([...trend,open],step).signals.every(s=>s.t!==open.t));
const v=E.fromREST([0,"10","12","9","11","2",59999,0,0,"1"],step,60000);
assert.equal(v.closed,true);assert.equal(v.buy,1);
assert.throws(()=>E.fromREST([0,"10","8","9","11","2",59999],step,60000));
assert.equal(E.merge([v],{...v,closed:false,c:10},step)[0].c,11);
const s={side:"BUY",confirmed:60000,stop:95,target:105};
assert.equal(E.outcome(s,[{...bar(1,100,100),h:106,l:94}],step).state,"SL");
assert.equal(E.outcome(s,[bar(2,100,100)],step).state,"LUKA DANYCH");
// Build deterministic breakout fixture with moderate RSI and volume.
const fixture=Array.from({length:100},(_,i)=>bar(i,100+i*.03,100+i*.03+(i%2?.12:-.08),1));
for(let i=70;i<100;i++){const b=fixture[i];assert.deepEqual(E.derive(fixture.slice(0,i+1),step).signals,E.derive(fixture,step).signals.filter(s=>s.t<=b.t))}
const shaped=Array.from({length:80},(_,i)=>{const base=100+Math.floor(i/2)*.08;return bar(i,base,base+(i%2===0?.12:-.04),1)});
const last=shaped.at(-1).c,high=Math.max(...shaped.slice(-20).map(b=>b.h));
const candidate=bar(80,last,high+.05,3);
const produced=E.derive([...shaped,candidate],step).signals;
assert.ok(produced.some(s=>s.t===candidate.t&&s.side==="BUY"),"confirmed volume breakout should produce BUY");
assert.ok(!E.derive([...shaped,{...candidate,closed:false}],step).signals.some(s=>s.t===candidate.t));
console.log("Live engine tests PASS: validation, no open candle, no lookahead, stop-first, gaps");

const official={...bar(10,100,101,2,false),buy:1};
const trade=(id,price,qty=1)=>({id,price,qty,time:official.t+1000,maker:false});
let overlay=E.tradeOverlay(official,100,[trade(100,999),trade(101,105,.5),trade(102,99,.25)]);
assert.equal(overlay.applied,2);assert.equal(overlay.bar.c,99);assert.equal(overlay.bar.h,105);assert.equal(overlay.bar.l,99);assert.equal(overlay.bar.v,2.75);assert.equal(official.c,101);
assert.equal(E.tradeOverlay(official,100,[trade(102,999)]).gap,true);
assert.equal(E.tradeOverlay({...official,closed:true},100,[trade(101,999)]).applied,0);
assert.equal(E.tradeOverlay(official,100,[{...trade(101,999),time:official.end+1}]).applied,0);
assert.equal(E.tradeOverlay(official,100,[trade(101,105),trade(101,105)]).applied,1);
assert.equal(produced.find(s=>s.t===candidate.t).confirmed,candidate.end+1);
assert.equal(produced.find(s=>s.t===candidate.t).price,candidate.c);
console.log("PASS: exact signal close/price; sequential trade OHLCV overlay; gaps, duplicates, closed bars");

assert.equal(E.tradeCanUpdateQuote(99,100),false);assert.equal(E.tradeCanUpdateQuote(100,100),true);assert.equal(E.tradeCanUpdateQuote(101,100),true);assert.equal(E.tradeCanUpdateQuote(101,null),true);
console.log("PASS: delayed trades cannot overwrite a newer official quote");

const flat=Array.from({length:110},(_,i)=>bar(i,100,100+(i%2?.02:-.02)));
assert.equal(E.strategy(flat,step).signals.length,0);
const trendFixture=Array.from({length:100},(_,i)=>{const base=100+Math.floor(i/2)*.16;return bar(i,base,base+(i%2===0?.12:-.04),1)});
const top=Math.max(...trendFixture.slice(-20).map(b=>b.h));
const breakout=bar(100,trendFixture.at(-1).c,top+.13,3);
breakout.h=breakout.c+.04;breakout.l=breakout.o-.04;
const strong=[...trendFixture,breakout];
const v2=E.strategy(strong,step);
assert.ok(v2.signals.some(s=>s.side==="BUY"),"selective positive fixture");
const entry=v2.signals.at(-1);
assert.equal(E.strategy([...trendFixture,{...breakout,buy:null}],step).signals.length,0);
assert.equal(E.strategy([...trendFixture,{...breakout,closed:false}],step).signals.length,0);
const stopBar=bar(101,entry.price,entry.stop-.1,2);
const closedPlan=E.strategy([...strong,stopBar],step);
assert.equal(closedPlan.signals.at(-1).side,"EXIT");
assert.equal(closedPlan.signals.at(-1).reason,"STOP");
assert.deepEqual(closedPlan.signals.slice(0,-1),v2.signals);
assert.equal(closedPlan.active,null);
console.log("Selective strategy: positive fixture, missing flow, open candle, flat range, causal stop exit PASS");

const rising=bar(101,entry.price,entry.price+1.5*entry.risk,2);
const trailed=E.strategy([...strong,rising],step);
assert.equal(trailed.active.id,entry.id);
assert.ok(trailed.active.trailing>=entry.price);
const reversal=bar(102,rising.c,trailed.active.trailing-.01,2);
const trailExit=E.strategy([...strong,rising,reversal],step);
assert.equal(trailExit.signals.at(-1).reason,"TRAIL");
assert.deepEqual(trailExit.signals.slice(0,-1),v2.signals);
const profit=bar(101,entry.price,entry.target+.01,2);
assert.equal(E.strategy([...strong,profit],step).signals.at(-1).reason,"TP");
const shortRows=strong.map(b=>({...b,o:250-b.o,h:250-b.l,l:250-b.h,c:250-b.c,buy:b.v-b.buy}));
assert.equal(E.strategy(shortRows,step).signals.at(-1).side,"SELL");
const combined=[...strong,rising,reversal,...Array.from({length:10},(_,i)=>bar(103+i,reversal.c,reversal.c,1))];
const decisions=E.strategy(combined,step).signals;
for(let i=79;i<combined.length;i++)assert.deepEqual(E.strategy(combined.slice(0,i+1),step).signals,decisions.filter(x=>x.t<=combined[i].t));
console.log("Selective strategy: trailing exit, target exit, mirrored SELL and prefix invariance PASS");
