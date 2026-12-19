"use strict";
const W=require("../research/walkforward.js"),E=require("../docs/engine.js"),API="https://data-api.binance.vision/api/v3/",DAY=86400000;
async function get(path){const r=await fetch(API+path,{signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("HTTP "+r.status);return r.json()}
async function series(symbol,start,end){let raw=[];for(let t=start;t<end;){const rows=await get("klines?symbol="+symbol+"&interval=5m&startTime="+t+"&endTime="+(end-1)+"&limit=1000");if(!rows.length||rows[0][0]!==t)throw Error("Gap "+symbol);raw.push(...rows);t=rows.at(-1)[0]+W.STEP}return raw.map(r=>E.fromREST(r,W.STEP,end))}
(async()=>{
 const time=await get("time"),end=Math.floor(time.serverTime/DAY)*DAY,start=end-30*DAY,warm=start-31*DAY;
 const [btc,eth]=await Promise.all([series("BTCUSDC",warm,end),series("ETHUSDC",warm,end)]);
 if(btc.length!==Math.round((end-warm)/W.STEP)||eth.length!==btc.length)throw Error("Incomplete samples");
 const r=W.evaluate(btc,eth,start,end);delete r.trades;
 console.log("WALK FORWARD RESEARCH RESULT",JSON.stringify({start:new Date(start).toISOString(),end:new Date(end).toISOString(),barsPerMarket:btc.length,...r}));
})().catch(e=>{console.log("::warning::WALK FORWARD RESEARCH UNAVAILABLE "+e.message);process.exitCode=2});
