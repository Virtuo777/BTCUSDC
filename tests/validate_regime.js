"use strict";
// Frozen-model diagnostic only; not a parameter-search or a prospective result.
const E=require("../docs/engine.js"),step=300000,day=86400000,API="https://data-api.binance.vision/api/v3/";
async function get(p){const r=await fetch(API+p,{signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("HTTP "+r.status);return r.json()}
(async()=>{
 const now=(await get("time")).serverTime,end=Math.floor(now/step)*step,start=end-30*day,warm=start-1000*step;
 let raw=[];for(let t=warm;t<end;){const rows=await get("klines?symbol=BTCUSDC&interval=5m&startTime="+t+"&endTime="+(end-1)+"&limit=1000");if(!rows.length||rows[0][0]!==t)throw Error("Gap in sample");raw.push(...rows);t=rows.at(-1)[0]+step}
 const bars=raw.map(r=>E.fromREST(r,step,end));if(bars.some((b,i)=>!b.closed||i&&b.t!==bars[i-1].t+step))throw Error("Invalid sample");
 // Each UTC day is a reporting slice only; no resetting decisions at day boundaries.
 const result={start:new Date(start).toISOString(),end:new Date(end).toISOString(),bars:bars.length,models:{}};
 for(const [name,run] of [["V3",E.adaptive],["V4",E.regime]]){
  const c=run(bars,step),trades=c.trades.filter(x=>x.t>=start),signals=c.signals.filter(x=>x.t>=start&&x.side!=="EXIT"),p=E.performance({...c,trades},bars,step);
  result.models[name]={entries:signals.length,entriesPerDay:signals.length/30,settled:p.settled,wins:p.wins,losses:p.losses,winRate:p.winRate,net:p.net,profitFactor:p.profitFactor,drawdown:p.drawdown,daysWithEntry:new Set(signals.map(s=>Math.floor(s.t/day))).size}
 }
 console.log("FROZEN REGIME DIAGNOSTIC",JSON.stringify(result));
})().catch(e=>{console.log("::warning::FROZEN REGIME DIAGNOSTIC UNAVAILABLE "+e.message);process.exitCode=2});
