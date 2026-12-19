"use strict";
// Predeclared finite development screen. Holdout data must not be loaded until selection is frozen.
const E=require("../docs/engine.js"),W=require("./walkforward.js"),{target,assess}=require("./target.js");
const DAY=86400000,STEP=W.STEP;
const families=["pullback","breakout","range-rejection","cross-market"];
const exits=[{hold:6,risk:1,target:2},{hold:12,risk:1.5,target:2.5},{hold:24,risk:2,target:3}];
const candidates=Object.freeze(families.flatMap(family=>[0,1].flatMap(strict=>[false,true].flatMap(longOnly=>exits.map((exit,j)=>Object.freeze({id:family+"-"+strict+"-"+(longOnly?"L":"LS")+"-"+j,family,strict,longOnly,...exit}))))));
function features(btc,eth){
 const points=E.derive(btc,STEP).points,other=E.derive(eth,STEP).points;
 if(btc.length!==eth.length||btc.some((b,i)=>!b.closed||!eth[i].closed||b.t!==eth[i].t||i&&b.t-btc[i-1].t!==STEP))throw Error("Non-aligned or incomplete market candles");
 const rows=[];
 for(let i=100;i<btc.length;i++){
  const b=btc[i],a=points[i],p=points[i-1],prev=btc[i-1],e=other[i];
  if(![a.atr,a.fast,a.slow,a.long,a.rsi,a.flow,a.relative,e.atr].every(Number.isFinite)||a.atr<=0||e.atr<=0)continue;
  const z=btc.slice(i-20,i),low=Math.min(...z.map(x=>x.l)),high=Math.max(...z.map(x=>x.h)),recent=btc.slice(i-12,i+1);
  const path=recent.slice(1).reduce((n,x,j)=>n+Math.abs(x.c-recent[j].c),0),eff=path?(b.c-recent[0].c)/path:0;
  const trend=(a.fast-a.slow)/a.atr,stretch=(b.c-a.slow)/a.atr,slowSlope=(a.long-points[i-12].long)/a.atr;
  const btcRet=Math.log(b.c/btc[i-12].c),ethRet=Math.log(eth[i].c/eth[i-12].c),relative=(btcRet-ethRet)/(a.atr/b.c*Math.sqrt(12));
  rows.push({i,t:b.end+1,atr:a.atr,flow:a.flow,volume:a.relative,rsi:a.rsi,trend,stretch,slowSlope,eff,relative,ethRet,low,high,width:(high-low)/a.atr,body:(b.c-b.o)/a.atr,loc:b.h>b.l?(b.c-b.l)/(b.h-b.l):.5,close:b.c,open:b.o,prevClose:prev.c,prevHigh:prev.h,prevLow:prev.l,l:b.l,h:b.h,fast:a.fast,priorFast:p.fast,prevFastSide:prev.c-p.fast});
 }
 return rows;
}
function decide(r,c){
 const dirList=c.longOnly?[1]:[1,-1],out=[];
 for(const d of dirList){
  const strict=c.strict===1,loc=d===1?r.loc:1-r.loc,up=d===1,flow=d*r.flow;
  if(flow<(strict?8:0)||r.volume<(strict?1.2:.85)||loc<(strict?.65:.55)||d*r.body<.1)continue;
  let ok=false;
  if(c.family==="pullback")ok=d*r.trend>=.1&&d*r.slowSlope>0&&d*r.stretch>=-.15&&d*r.stretch<1.6&&d*r.eff>0&&d*r.prevFastSide<=0&&d*(r.close-r.fast)>0&&d*(r.close-r.prevClose)>0;
  if(c.family==="breakout")ok=d*r.trend>0&&d*r.eff>.1&&d*r.stretch<2.1&&(up?r.close>r.high&&r.prevClose<=r.high:r.close<r.low&&r.prevClose>=r.low);
  if(c.family==="range-rejection")ok=Math.abs(r.eff)<.45&&Math.abs(r.slowSlope)<.8&&r.width>2.5&&(up?r.l<r.low&&r.close>r.low:r.h>r.high&&r.close<r.high);
  if(c.family==="cross-market")ok=d*r.ethRet>0&&d*r.relative<-.55&&d*(r.close-r.prevClose)>0&&d*r.stretch<1.4&&d*r.stretch> -1.6;
  if(ok&&(up?r.rsi<=76:r.rsi>=24))out.push(d);
 }
 return out.length===1?out[0]:0;
}
function execute(bars,r,c,dir){
 const start=bars[r.i+1],last=bars[r.i+c.hold+1];if(!start||!last)return null;
 const entry=start.o*(1+dir*target.slippage),risk=Math.max(c.risk*r.atr,start.o*.0025),sl=entry-dir*risk,tp=entry+dir*risk*c.target;
 if(sl<=0||tp<=0)return null;
 let raw=last.o,endIndex=r.i+c.hold+1,knownAt=last.t+1,reason="TIME";
 for(let j=r.i+1;j<=r.i+c.hold;j++){
  const b=bars[j];if(!b.closed)return null;
  const hit=dir>0?b.l<=sl:b.h>=sl,goal=dir>0?b.h>=tp:b.l<=tp;
  if(hit){raw=dir>0?Math.min(sl,b.o):Math.max(sl,b.o);reason="STOP"}
  else if(goal){raw=tp;reason="TP"}else continue;
  endIndex=j;knownAt=b.end+1;break;
 }
 const exit=raw*(1-dir*target.slippage),net=(dir*(exit-entry)-target.fee*(entry+exit))/entry;
 return {endIndex,knownAt,net,reason};
}
function run(rows,bars,c,start,end){
 let eq=100,stress=100,peak=100,dd=0,wins=0,losses=0,gp=0,gl=0,entries=0,pending=0,next=0;
 for(const r of rows){
  if(r.t<start||r.t>=end||r.i<next||eq<=0)continue;
  const dir=decide(r,c);if(!dir)continue;
  entries++;const x=execute(bars,r,c,dir);
  if(!x||x.knownAt>=end){pending++;next=Infinity;continue}
  next=x.endIndex+1;const net=eq*x.net;eq+=net;stress*=1+x.net-.0015;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq);
  if(net>0){wins++;gp+=net}else if(net<0){losses++;gl-=net}
 }
 const days=(end-start)/DAY,settled=entries-pending;
 const report={days,entries,entriesPerDay:entries/days,settled,pending,wins,losses,winRate:settled?100*wins/settled:null,net:settled?eq-100:null,profitFactor:gl?gp/gl:null,drawdown:settled?dd:null,stressNet:settled?stress-100:null};
 const gate=assess(report);if(!(report.stressNet>0)){gate.passed=false;gate.reasons.push("COST_STRESS")}
 return {...report,gate};
}
function screen(btc,eth,windows){
 const rows=features(btc,eth),reports=candidates.map(c=>({id:c.id,c,windows:windows.map(x=>run(rows,btc,c,x.start,x.end))}));
 const score=r=>Math.min(...r.windows.map(w=>w.net??-Infinity));
 const qualified=reports.filter(r=>r.windows.every(w=>w.gate.passed)).sort((a,b)=>score(b)-score(a)||a.id.localeCompare(b.id));
 const best=reports.slice().sort((a,b)=>score(b)-score(a)||a.id.localeCompare(b.id)).slice(0,5);
 return {tested:reports.length,qualified:qualified.length,selected:qualified[0]?.c??null,bestDevelopment:best,all:reports};
}
function holdout(btc,eth,c,windows){
 if(!c||!candidates.some(x=>x.id===c.id&&JSON.stringify(x)===JSON.stringify(c)))throw Error("No frozen candidate");
 const rows=features(btc,eth);return windows.map(x=>run(rows,btc,c,x.start,x.end));
}
module.exports={candidates,features,decide,execute,run,screen,holdout};
