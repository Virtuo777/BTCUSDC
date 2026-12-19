"use strict";
// Research only. No account credentials, orders or production writes.
const fs=require("node:fs"),path=require("node:path"),E=require("../docs/engine.js"),S=require("./screen.js"),{target,assess}=require("./target.js");
const STEP=300000,DAY=86400000,DIR=process.env.LAB_DIR||"lab-output",API="https://data-api.binance.vision/api/v3/";
const candidates=Object.freeze(["pullback","breakout","range-rejection","cross-market","trend-reversal"].flatMap(family=>[0,1].flatMap(strict=>[false,true].flatMap(longOnly=>[12,24,36,72,144].flatMap(hold=>[.8,1.2,1.8,2.4,3].map((risk,j)=>Object.freeze({id:[family,strict,longOnly?"L":"LS",hold,j].join("-"),family,strict,longOnly,hold,risk,target:[1.5,2,2.5,3,4][j]})))))));
function decision(r,c){
 if(c.family!=="trend-reversal")return S.decide(r,c);
 const out=[];for(const d of c.longOnly?[1]:[1,-1]){
 if(d*r.prevFastSide<0&&d*r.trend<0&&d*r.stretch<0&&d*r.stretch> -3&&d*r.body>.25&&d*r.flow>=(c.strict?10:2)&&r.volume>=(c.strict?1.3:1)&& (d>0?r.rsi<48:r.rsi>52))out.push(d);
 }return out.length===1?out[0]:0;
}
function replay(rows,bars,c,start,end){
 let eq=100,peak=100,dd=0,wins=0,losses=0,gp=0,gl=0,entries=0,pending=0,next=0,minutes=0,stress=100;
 for(const r of rows){if(r.t<start||r.t>=end||r.i<next||eq<=0)continue;const dir=decision(r,c);if(!dir)continue;
 entries++;const x=S.execute(bars,r,c,dir);if(!x||x.knownAt>=end){pending++;next=Infinity;continue}
 next=x.endIndex+1;minutes+=(x.knownAt-r.t)/60000;const net=eq*x.net;eq+=net;stress*=1+x.net-.0015;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq);
 if(net>0){wins++;gp+=net}else if(net<0){losses++;gl-=net}
 }
 const days=(end-start)/DAY,settled=entries-pending;
 const r={days,entries,settled,pending,entriesPerDay:entries/days,wins,losses,winRate:settled?100*wins/settled:null,net:settled?eq-100:null,profitFactor:gl?gp/gl:null,drawdown:settled?dd:null,stressNet:settled?stress-100:null,meanMinutes:settled?minutes/settled:null};
 const gate=assess(r);if(!(r.stressNet>0)){gate.passed=false;gate.reasons.push("COST_STRESS")}return {...r,gate};
}
function write(name,x){fs.mkdirSync(DIR,{recursive:true});const p=path.join(DIR,name);fs.writeFileSync(p+".tmp",JSON.stringify(x,null,2));fs.renameSync(p+".tmp",p)}
async function get(p){let last;for(let i=0;i<3;i++){try{const r=await fetch(API+p,{signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("HTTP "+r.status);return await r.json()}catch(e){last=e;await new Promise(r=>setTimeout(r,1000*(i+1)))}}throw last}
async function series(symbol,start,end){const all=[];for(let t=start;t<end;){const rows=await get("klines?symbol="+symbol+"&interval=5m&startTime="+t+"&endTime="+(end-1)+"&limit=1000");if(!rows.length||rows[0][0]!==t)throw Error("Gap "+symbol);all.push(...rows);t=rows.at(-1)[0]+STEP}const bars=all.map(r=>E.fromREST(r,STEP,end));if(bars.length!==(end-start)/STEP||bars.some((b,i)=>!b.closed||i&&b.t-bars[i-1].t!==STEP))throw Error("Incomplete "+symbol);return bars}
async function pair(start,end){return Promise.all(["BTCUSDC","ETHUSDC"].map(s=>series(s,start-1000*STEP,end)))}
async function historical(){
 // Development dates chosen before this run. Previously inspected 2026 windows not advertised as untouched.
 const end=Date.parse("2026-03-02T00:00:00Z"),start=end-60*DAY,windows=[{start,end:start+30*DAY},{start:start+30*DAY,end}];
 const [b,e]=await pair(start,end),rows=S.features(b,e),reports=candidates.map(c=>({id:c.id,config:c,windows:windows.map(w=>replay(rows,b,c,w.start,w.end))}));
 const score=r=>Math.min(...r.windows.map(w=>w.net??-Infinity)),qualified=reports.filter(r=>r.windows.every(w=>w.gate.passed)).sort((a,b)=>score(b)-score(a)||a.id.localeCompare(b.id));
 const out={mode:"historical development",tested:reports.length,qualified:qualified.length,windows,all:reports,selected:qualified[0]?.config??null,holdout:null,liveApproved:false};
 write("historical.json",out);console.log("LAB HISTORY",JSON.stringify({tested:out.tested,qualified:out.qualified,best:reports.slice().sort((a,b)=>score(b)-score(a)).slice(0,3)}));
 // No fresh future data is consumed for historical selection. Only prospectively observed results can validate later.
}
function contextFeatures(snapshot,t){
 if(!snapshot||!Number.isFinite(snapshot.observed)||snapshot.observed>t||t-snapshot.observed>900000)return {};
 const d=snapshot.data||{},out={},book=d.orderbook?.value;
 if(book?.coverage_01pct&&Number.isFinite(book.imbalance_pct))out.book=book.imbalance_pct;
 const news=d.news?.value;if(news&&Array.isArray(news.items)&&Object.keys(news.errors||{}).length===0){const items=news.items.filter(x=>Date.parse(x.published)<=snapshot.observed&&Date.parse(x.published)>=snapshot.observed-3600000);out.news=items.length?Math.max(...items.map(x=>Number(x.importance)||0)):0;}
 const cal=d.calendar?.value;if(cal&&Array.isArray(cal.items)&&!Object.keys(cal.errors||{}).length)out.calendar=cal.items.some(x=>Math.abs(Date.parse(x.utc)-t)<3600000)?1:0;
 const m=d.macro?.value?.items;if(Number.isFinite(m?.DGS10?.change))out.yield=m.DGS10.change;if(Number.isFinite(m?.DTWEXBGS?.change))out.dollar=m.DTWEXBGS.change;
 const f=d.derivatives?.value?.items;if(f?.instrument&&Number.isFinite(f?.funding?.rate))out.funding=f.funding.rate;if(f?.instrument&&Number.isFinite(f?.oi?.btc))out.oi=f.oi.btc;
 const n=d.network?.value?.items;if(Number.isFinite(n?.mempool?.count))out.mempool=n.mempool.count;
 const k=d.kraken?.value;if(Number.isFinite(k?.trade_price)&&Math.abs(Date.parse(k.trade_utc)-snapshot.observed)<120000&&Number.isFinite(book?.bid)&&Number.isFinite(book?.ask))out.venue=100*(k.trade_price/((book.bid+book.ask)/2)-1);
 return out;
}
function readSnapshots(){try{return fs.readFileSync(path.join(DIR,"snapshots.jsonl"),"utf8").trim().split("\n").filter(Boolean).map(JSON.parse).sort((a,b)=>a.observed-b.observed)}catch{return []}}
function forwardReport(b,e,start,end,snapshots){
 const rows=S.features(b,e).filter(r=>r.t>=start&&r.t<end),observations=[];
 let j=0,latest=null;for(const r of rows){while(j<snapshots.length&&snapshots[j].observed<=r.t)latest=snapshots[j++];const next=b[r.i+13];if(!next||next.t>=end)continue;observations.push({t:r.t,features:contextFeatures(latest,r.t),future60m:next.o/b[r.i+1].o-1})}
 const groups={};for(const o of observations)for(const [k,v] of Object.entries(o.features)){const g=groups[k]??={n:0,sx:0,sy:0,sxx:0,syy:0,sxy:0};g.n++;g.sx+=v;g.sy+=o.future60m;g.sxx+=v*v;g.syy+=o.future60m**2;g.sxy+=v*o.future60m}
 const associations=Object.fromEntries(Object.entries(groups).map(([k,g])=>{const den=Math.sqrt(Math.max(0,(g.n*g.sxx-g.sx**2)*(g.n*g.syy-g.sy**2)));return [k,{samples:g.n,correlation:g.n>=20&&den>0?(g.n*g.sxy-g.sx*g.sy)/den:null}]}));
 return {observations:observations.length,associations,warning:"Exploratory overlapping 60-minute outcomes, no causality or significance claims",all:candidates.map(c=>({id:c.id,config:c,result:replay(rows,b,c,start,end)})),liveApproved:false};
}
async function finish(){
 const meta=JSON.parse(fs.readFileSync(path.join(DIR,"session.json"),"utf8")),start=Math.ceil(meta.started/STEP)*STEP,end=Math.floor(Math.min(Date.now(),meta.deadline)/STEP)*STEP;
 if(end<=start)return;const [b,e]=await pair(start,end),snap=readSnapshots();const report=forwardReport(b,e,start,end,snap);
 write("forward.json",{...report,start,end,snapshots:snap.length,session:meta});console.log("LAB FORWARD",JSON.stringify({snapshots:snap.length,observations:report.observations,associations:report.associations,models:report.all.length}));
}
module.exports={candidates,decision,replay,contextFeatures,forwardReport};
if(require.main===module)(process.argv[2]==="history"?historical():finish()).catch(e=>{console.error(e.message);process.exitCode=1});
