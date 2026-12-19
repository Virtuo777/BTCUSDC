"use strict";
const W=require("../research/walkforward.js"),V=require("../research/barrier.js"),E=require("../docs/engine.js"),DAY=86400000,API="https://data-api.binance.vision/api/v3/";
// Predeclared earlier, disjoint historical evaluation windows.
const end=Date.parse("2026-09-20T00:00:00Z"),start=end-60*DAY,warm=start-31*DAY;
async function get(path){let error;for(let i=0;i<2;i++){try{const r=await fetch(API+path,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error("HTTP "+r.status);return await r.json()}catch(e){error=e}}throw error}
async function series(symbol){const all=[];for(let t=warm;t<end;){const rows=await get("klines?symbol="+symbol+"&interval=5m&startTime="+t+"&endTime="+(end-1)+"&limit=1000");if(!rows.length||rows[0][0]!==t)throw Error("Gap "+symbol);all.push(...rows);t=rows.at(-1)[0]+W.STEP}return all.map(r=>E.fromREST(r,W.STEP,end))}
(async()=>{
 const [btc,eth]=await Promise.all([series("BTCUSDC"),series("ETHUSDC")]);
 if(btc.length!==(end-warm)/W.STEP||eth.length!==btc.length)throw Error("Incomplete dataset");
 const report=V.evaluate(btc,eth,[{start,end:start+30*DAY},{start:start+30*DAY,end}]);
 console.log("V7 BARRIER RESEARCH RESULT",JSON.stringify({barsPerMarket:btc.length,...report}));
})().catch(e=>{console.log("::warning::V7 BARRIER RESEARCH UNAVAILABLE "+e.message);process.exitCode=2});
