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
