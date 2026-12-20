"use strict";
const fs=require("node:fs"),path=require("node:path"),E=require("../docs/engine.js"),W=require("./walkforward.js"),A=require("./learner.js"),L=require("./lab.js");
const DIR=process.env.ADAPTIVE_DIR||"adaptive-output",API="https://data-api.binance.vision/api/v3/",{STEP,DAY}=A;
function save(name,v){fs.mkdirSync(DIR,{recursive:true});const p=path.join(DIR,name);fs.writeFileSync(p+".tmp",JSON.stringify(v));fs.renameSync(p+".tmp",p)}
function read(name){return JSON.parse(fs.readFileSync(path.join(DIR,name),"utf8"))}
function append(name,v){fs.appendFileSync(path.join(DIR,name),JSON.stringify(v)+"\n")}
async function get(p){let e;for(let i=0;i<3;i++){try{const r=await fetch(API+p,{signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("HTTP "+r.status);return await r.json()}catch(x){e=x;await new Promise(r=>setTimeout(r,500*(i+1)))}}throw e}
async function series(symbol,start,end){const all=[];for(let t=start;t<end;){const rows=await get("klines?symbol="+symbol+"&interval=5m&startTime="+t+"&endTime="+(end-1)+"&limit=1000");if(!rows.length||rows[0][0]!==t)throw Error("Gap "+symbol);all.push(...rows);t=rows.at(-1)[0]+STEP}const b=all.map(r=>E.fromREST(r,STEP,end));if(b.length!==(end-start)/STEP||b.some((x,i)=>!x.closed||i&&x.t-b[i-1].t!==STEP))throw Error("Incomplete "+symbol);return b}
async function pair(start,end){return Promise.all(["BTCUSDC","ETHUSDC"].map(s=>series(s,start-1000*STEP,end)))}
function observe(r,b){return {t:r.t,price:b[r.i].c,x:r.x,context:{}}}
async function history(){
 // Deliberately called chronological replay, not an untouched holdout: earlier experiments inspected parts of 2026.
 const end=Date.parse("2026-11-19T00:00:00Z"),start=end-60*DAY,trainStart=start-30*DAY;
 const [b,e]=await pair(trainStart,end),rows=W.features(b,e),s=A.state();
 for(const r of rows)if(r.t>=trainStart&&r.t<start)A.tick(s,observe(r,b),true);
 const reports=[];
 for(const a of [start,start+30*DAY]){A.reset(s);for(const r of rows)if(r.t>=a&&r.t<a+30*DAY)A.tick(s,observe(r,b));reports.push({start:a,end:a+30*DAY,...A.summary(s,30)})}
 save("historical.json",{trainStart,start,end,reports,warning:"Chronological replay on previously studied 2026 dates, no independent holdout; synthetic next observation close; 1x; no borrow/funding; no intrabar stops"});
 // Seed future experiment with market history available before the session. Preserve fixed model and learning state.
 A.reset(s);A.extend(s);save("checkpoint.json",s);
 const now=Date.now();save("session.json",{started:now,deadline:now+86400000,model:"adaptive-v1",realOrders:false});
 console.log("ADAPTIVE HISTORY",JSON.stringify(reports.map(r=>({start:new Date(r.start).toISOString(),benchmark:r.benchmark,arms:r.arms}))));
}
async function live(){
 const meta=read("session.json");if(Date.now()>=meta.deadline)return;
 const s=read("checkpoint.json"),now=Date.now(),end=Math.floor(now/STEP)*STEP;
 const [b,e]=await Promise.all(["BTCUSDC","ETHUSDC"].map(async symbol=>{const raw=await get("klines?symbol="+symbol+"&interval=5m&endTime="+(end-1)+"&limit=1000");return raw.map(r=>E.fromREST(r,STEP,end))}));
 const rows=W.features(b,e),r=rows.at(-1);if(!r||r.t!==end||Date.now()-r.t>STEP)throw Error("Stale or incomplete candles");
 if(s.lastBar===r.t)return;
 // A public ticker reference received after the features; never claim an exchange fill.
 const quote=await get("ticker/price?symbol=BTCUSDC"),t=Date.now();
 if(quote.symbol!=="BTCUSDC"||!Number.isFinite(+quote.price)||+quote.price<=0||t>=meta.deadline||t-r.t>STEP)return;
 let snap=null;try{snap=JSON.parse(fs.readFileSync(path.join(DIR,"snapshots.jsonl"),"utf8").trim().split("\n").at(-1))}catch{}
 const context=L.contextFeatures(snap,t),o={t,price:+quote.price,x:r.x,context};
 const record=A.tick(s,o);if(!record)return;s.lastBar=r.t;
 // Each checkpoint contains the latest observation; journal is append-only, duplicates detectable by bar timestamp.
 record.bar=r.t;record.snapshotAt=snap?.observed??null;record.received=t;
 append("decisions.jsonl",record);save("checkpoint.json",s);
 const days=Math.max(1/288,(t-meta.started)/DAY);save("progress.json",A.summary(s,days));
 console.log("ADAPTIVE TICK",JSON.stringify({t,bar:r.t,features:Object.keys(context),events:record.events.length,labels:s.labels}));
}
function finish(){const s=read("checkpoint.json"),meta=read("session.json"),r=A.summary(s,1);save("forward.json",{...r,session:meta,observedFrom:s.first,observedUntil:s.last,warning:"Prospective paper observations only; 24h is not a monthly qualification; gaps and open positions disclosed"});console.log("ADAPTIVE FORWARD",JSON.stringify(r))}
if(require.main===module)Promise.resolve(process.argv[2]==="history"?history():process.argv[2]==="tick"?live():finish()).catch(e=>{console.error(e.message);process.exitCode=1});
