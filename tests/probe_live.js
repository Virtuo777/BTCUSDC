"use strict";
// Non-blocking external diagnostic. This is a real public WebSocket, not a fixture.
(async()=>{
 const api="https://data-api.binance.vision/api/v3/";
 const get=async p=>{const r=await fetch(api+p,{signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error("HTTP "+r.status);return r.json()};
 let ws;
 try{
  const t0=Date.now(),clock=await get("time"),offset=clock.serverTime-(t0+Date.now())/2;
  const rows=await get("klines?symbol=BTCUSDC&interval=1m&limit=3");
  if(rows.length!==3||rows[1][0]-rows[0][0]!==60000)throw Error("REST candle continuity");
  let klines=[],trades=[],closedSeconds=[];
  await new Promise((resolve,reject)=>{
   ws=new WebSocket("wss://data-stream.binance.vision/stream?streams=btcusdc@kline_1m/btcusdc@trade/btcusdc@kline_1s");
   const timeout=setTimeout(()=>reject(Error("No sufficient live events within 25s")),25000);
   ws.onmessage=e=>{try{const m=JSON.parse(e.data).data;if(m?.s!=="BTCUSDC")return;
    if(m.e==="kline"&&m.k.s==="BTCUSDC"&&m.k.i==="1m")klines.push({E:m.E,lag:Math.max(0,Date.now()+offset-m.E),k:m.k});
    if(m.e==="kline"&&m.k.s==="BTCUSDC"&&m.k.i==="1s"&&m.k.x===true)closedSeconds.push(m.k);
    if(m.e==="trade")trades.push({id:m.t,price:m.p,lag:Math.max(0,Date.now()+offset-m.E)});
    if(klines.length>=3&&trades.length>=2&&closedSeconds.length>=2){clearTimeout(timeout);resolve()}
   }catch{}};
   ws.onerror=()=>{clearTimeout(timeout);reject(Error("WebSocket connection error"))};
  });
  const a=klines.at(-1),b=klines.at(-2);
  if(klines.some(x=>x.lag>10000)||trades.some(x=>x.lag>10000))throw Error("Stale exchange events");
  const check=await get("klines?symbol=BTCUSDC&interval=1m&startTime="+rows[0][0]+"&endTime="+rows[0][6]+"&limit=1");
  if(!check.length||JSON.stringify(check[0].slice(0,7))!==JSON.stringify(rows[0].slice(0,7)))throw Error("Closed REST candle mismatch");
  const second=closedSeconds[0],same=await get("klines?symbol=BTCUSDC&interval=1s&startTime="+second.t+"&endTime="+second.T+"&limit=1");
  if(!same.length||same[0][0]!==second.t||same[0][6]!==second.T||[second.o,second.h,second.l,second.c,second.v].some((x,i)=>+x!==+same[0][i+1]))throw Error("Closed WebSocket 1s candle OHLCV differs from REST");
  console.log("REAL BTCUSDC LIVE PROBE PASS",JSON.stringify({closedWebsocketVsRest1s:true,klineEvents:klines.length,tradeEvents:trades.length,klineGapMs:a.E-b.E,estimatedKlineLagMs:Math.round(a.lag),estimatedTradeLagMs:Math.round(trades.at(-1).lag),closedRestMatch:true,lastKlineOpenUtc:new Date(a.k.t).toISOString(),latestTrade:trades.at(-1).id}));
 }catch(e){console.log("::warning::REAL BTCUSDC LIVE PROBE UNAVAILABLE: "+e.message);process.exitCode=2}
 finally{try{ws?.close()}catch{}}
})()
