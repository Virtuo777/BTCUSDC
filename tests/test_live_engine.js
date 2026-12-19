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

const contextTest={at:60000,events:[{t:120000,title:"CPI USA"}],news:[],macro:[]};
assert.equal(E.contextAt([contextTest],59999,1).known,false);
assert.ok(E.contextAt([contextTest],120000,1).blocks.length);
assert.equal(E.adaptive(flat,step).signals.length,0);
const pcalc={trades:[{id:"A",side:"BUY",confirmed:60000,exit:{id:"X",confirmed:120000}}]};
const pbar=[bar(1,100,105),bar(2,110,110)];
const perf=E.performance(pcalc,pbar,step);
assert.equal(perf.settled,1);assert.equal(perf.wins,1);assert.ok(perf.net<10&&perf.net>9);
assert.equal(E.performance(pcalc,pbar.slice(0,1),step).settled,0);
assert.equal(E.performance(pcalc,pbar.slice(0,1),step).net,null);
const shortperf=E.performance({trades:[{...pcalc.trades[0],side:"SELL"}]},pbar,step);
assert.equal(shortperf.losses,1);
const v3bars=Array.from({length:220},(_,i)=>{const base=100+Math.floor(i/2)*.08;return bar(i,base,base+(i%2?.09:-.04),1)});
const events3=E.adaptive(v3bars,step).signals;
for(let i=100;i<v3bars.length;i++)assert.deepEqual(E.adaptive(v3bars.slice(0,i+1),step).signals,events3.filter(x=>x.t<=v3bars[i].t));
console.log("Adaptive V3 causal context, flat range, next-open P&L and prefix invariance PASS");

assert.equal(E.regime(flat,step).signals.length,0);
const frozen=E.regime(v3bars,step).signals;
for(let i=100;i<v3bars.length;i++)assert.deepEqual(E.regime(v3bars.slice(0,i+1),step).signals,frozen.filter(x=>x.t<=v3bars[i].t));
assert.equal(E.contextAt([{at:100,stamp:0,book:{at:100,spread:.01}}],200,1).bookKnown,true);
assert.equal(E.contextAt([{at:100,stamp:0}],200,1).bookKnown,false);
assert.equal(E.contextAt([{at:7200100,stamp:0}],7200200,1).known,false);
const seed={id:"test-live",t:100*step,side:"BUY",price:100,risk:1,stop:99,target:102.5,trailing:99,peakR:0,setup:"trend",model:"regime-v4.0"};
const seeded=Array.from({length:102},(_,i)=>bar(i,100,100+(i%2?.02:-.02)));
seeded[101]=bar(101,100,98);
const exit4=E.regime(seeded,step,{onlyLast:true,seed:{active:seed}});
assert.equal(exit4.signals.length,1);assert.equal(exit4.signals[0].side,"EXIT");assert.equal(exit4.signals[0].reason,"STOP");
console.log("V4 PASS: causal prefixes, range abstention, context age, seeded forward exit");

const regimeFixture=Array.from({length:160},(_,i)=>{const p=100+Math.floor(i/2)*.08;return bar(i,p,p+(i%2===0?.12:-.04))});
const high4=Math.max(...regimeFixture.slice(-20).map(b=>b.h)),b4=bar(160,regimeFixture.at(-1).c,high4+.13,3);b4.h=b4.c+.04;b4.l=b4.o-.04;
const r4=[...regimeFixture,b4],s4=E.regime(r4,step).signals.at(-1);
assert.equal(s4.side,"BUY");assert.equal(s4.setup,"trend");
assert.equal(E.regime(r4,step,{onlyLast:true,requireContextAfter:0}).signals.length,0);
const snap4={at:b4.end-1000,stamp:b4.end-1000,book:{at:b4.end-1000,spread:.01,coverage:true,imbalance:10},events:[],news:[]};
assert.equal(E.regime(r4,step,{onlyLast:true,requireContextAfter:0,context:[snap4]}).signals.at(-1).side,"BUY");
assert.equal(E.regime(r4,step,{onlyLast:true,requireContextAfter:0,context:[{...snap4,events:[{t:b4.end+1000,title:"FOMC"}]}]}).signals.length,0);
assert.equal(E.regime(r4,step,{onlyLast:true,requireContextAfter:0,context:[{...snap4,at:b4.end+2000}]}).signals.length,0);
const mirrored4=r4.map(b=>({...b,o:250-b.o,h:250-b.l,l:250-b.h,c:250-b.c,buy:b.v-b.buy}));
assert.equal(E.regime(mirrored4,step).signals.at(-1).side,"SELL");
console.log("V4 positive BUY/SELL and fresh-context/event veto PASS");

assert.ok(E.contextAt([{...snap4,venue:{at:snap4.at,difference:.8}}],b4.end+1,1).blocks.some(s=>s.includes("giełdami")));
assert.ok(!E.contextAt([{...snap4,venue:{at:snap4.at-180000,difference:.8}}],b4.end+1,1).blocks.some(s=>s.includes("giełdami")));
console.log("Cross-venue risk veto only on recent verified comparison PASS");

const view3=E.adaptive(r4,step);assert.equal(view3.signals.at(-1).side,"BUY");const entry3=view3.signals.at(-1);assert.equal(E.adaptive([...r4,bar(161,entry3.price,entry3.stop-.1,2)],step).signals.at(-1).side,"EXIT");assert.equal(E.adaptive(mirrored4,step).signals.at(-1).side,"SELL");console.log("Restored V3 view: BUY, SELL and EXIT verified");

const evt={confirmed:15*60000,price:101.25};const hbar={t:0};assert.deepEqual(E.projectSignal(evt,[hbar],3600000),{index:0,fraction:.25,price:101.25,time:900000});assert.equal(E.projectSignal(evt,[{t:0}],900000).fraction,1);assert.equal(E.projectSignal(evt,[{t:840000}],60000).fraction,1);assert.equal(E.projectSignal(evt,[{t:900000}],60000),null);assert.equal(E.projectSignal(evt,[{t:0}],300000),null);console.log("Universal markers preserve timestamp and price on 1m, 15m and 1h PASS");
