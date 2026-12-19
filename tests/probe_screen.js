"use strict";
const W=require("../research/walkforward.js"),E=require("../docs/engine.js"),S=require("../research/screen.js"),DAY=86400000,API="https://data-api.binance.vision/api/v3/";
const devEnd=Date.parse("2026-05-01T00:00:00Z"),devStart=devEnd-60*DAY,holdEnd=devEnd+60*DAY;
async function get(path){let error;for(let i=0;i<2;i++){try{const r=await fetch(API+path,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error("HTTP "+r.status);return await r.json()}catch(e){error=e}}throw error}
async function series(symbol,start,end){const all=[];for(let t=start;t<end;){const rows=await get("klines?symbol="+symbol+"&interval=5m&startTime="+t+"&endTime="+(end-1)+"&limit=1000");if(!rows.length||rows[0][0]!==t)throw Error("Gap "+symbol);all.push(...rows);t=rows.at(-1)[0]+W.STEP}return all.map(r=>E.fromREST(r,W.STEP,end))}
async function pair(start,end){const warm=start-1000*W.STEP;const [b,e]=await Promise.all([series("BTCUSDC",warm,end),series("ETHUSDC",warm,end)]);if(b.length!==(end-warm)/W.STEP||e.length!==b.length)throw Error("Incomplete dataset");return [b,e]}
(async()=>{
 const [b,e]=await pair(devStart,devEnd),result=S.screen(b,e,[{start:devStart,end:devStart+30*DAY},{start:devStart+30*DAY,end:devEnd}]);
 const summary={model:"V8-locked-family-screen",development:{start:new Date(devStart).toISOString(),end:new Date(devEnd).toISOString()},tested:result.tested,qualified:result.qualified,bestDevelopment:result.bestDevelopment,selected:result.selected,holdout:null,liveApproved:false};
 // Test dates are never fetched unless a single development-qualified configuration is frozen first.
 console.log("V8 DEVELOPMENT RESULT",JSON.stringify(summary));
 if(result.selected){const [hb,he]=await pair(devEnd,holdEnd);summary.holdout=S.holdout(hb,he,result.selected,[{start:devEnd,end:devEnd+30*DAY},{start:devEnd+30*DAY,end:holdEnd}]);summary.holdoutPassed=summary.holdout.every(x=>x.gate.passed)}
 console.log("V8 FINAL RESEARCH RESULT",JSON.stringify(summary));
})().catch(e=>{console.log("::warning::V8 RESEARCH UNAVAILABLE "+e.message);process.exitCode=2});
