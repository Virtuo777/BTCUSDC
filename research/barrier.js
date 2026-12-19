"use strict";
// V7 fixed hypothesis: learn the net payoff of a complete trade, not just future price direction.
// No tuning on evaluation windows. Synthetic execution; no actual orders.
const W=require("./walkforward.js"),E=require("../docs/engine.js"),{target,assess}=require("./target.js");
const H=12,DAY=86400000,MIN_NET_EDGE=.0006,MIN_MARGIN=.0003;
const BASE={fee:target.fee,slip:target.slippage};
function payoff(bars,i,atr,dir,cost=BASE){
 const a=bars[i+1],last=bars[i+H+1];
 if(!a||!last||!Number.isFinite(atr)||atr<=0||![1,-1].includes(dir))return null;
 const entry=a.o*(1+dir*cost.slip),risk=Math.max(1.2*atr,a.o*.0025),stop=entry-dir*risk,tp=entry+dir*2.5*risk;
 if(stop<=0||tp<=0)return null;
 let raw=last.o,exitIndex=i+H+1,reason="TIME",knownAt=last.t+1;
 for(let j=i+1;j<=i+H;j++){
  const b=bars[j];
  if(!b.closed||b.t!==a.t+(j-i-1)*W.STEP)return null;
  const stopHit=dir===1?b.l<=stop:b.h>=stop, targetHit=dir===1?b.h>=tp:b.l<=tp;
  // Stop gap gets the worse opening price. On same-bar ambiguity, stop wins.
  if(stopHit){raw=dir===1?Math.min(stop,b.o):Math.max(stop,b.o);reason="STOP"}
  else if(targetHit){raw=tp;reason="TP"}
  else continue;
  exitIndex=j;knownAt=b.end+1;break;
 }
 const exit=raw*(1-dir*cost.slip),net=(dir*(exit-entry)-cost.fee*(entry+exit))/entry;
 return {entry,exit,entryIndex:i+1,exitIndex,knownAt,net,reason,stop,tp};
}
function prepare(btc,eth){
 const points=E.derive(btc,W.STEP).points;
 return W.features(btc,eth).map(r=>({...r,atr:points[r.i].atr,x:[...r.x,
  Math.max(-4,Math.min(4,r.x[0]*r.x[11])),
  Math.max(-4,Math.min(4,r.x[6]*r.x[13])),
  Math.max(-4,Math.min(4,r.x[3]*r.x[14])),
  Math.min(4,r.x[6]**2),Math.min(4,r.x[13]**2)]}));
}
function label(rows,bars,dir){
 const out=[];
 for(const r of rows){
  const x=payoff(bars,r.i,r.atr,dir);if(!x)continue;
  // Even when barrier hit early, withhold training label until full horizon matures.
  out.push({...r,y:x.net,knownAt:bars[r.i+H+1].t+1});
 }
 return out;
}
function choose(models,x){
 if(!models.buy||!models.sell)return null;
 const buy=W.predict(models.buy,x),sell=W.predict(models.sell,x);
 if(!Number.isFinite(buy)||!Number.isFinite(sell))return null;
 const edge=Math.max(buy,sell);
 if(edge<MIN_NET_EDGE||Math.abs(buy-sell)<MIN_MARGIN)return null;
 return {dir:buy>sell?1:-1,edge};
}
function evaluate(btc,eth,windows){
 const rows=prepare(btc,eth),buy=label(rows,btc,1),sell=label(rows,btc,-1);
 const result=[];
 for(const {start,end} of windows){
  let eq=100,stress=100,peak=100,dd=0,wins=0,losses=0,gp=0,gl=0,entries=0,pending=0,eligible=0,next=0,lastDay=null,models={},maxPred=null;const reasons={},daily={};
  for(const r of rows){
   if(r.t<start||r.t>=end)continue;
   const day=Math.floor(r.t/DAY)*DAY;
   if(day!==lastDay){models={buy:W.train(buy,day,30*DAY,180),sell:W.train(sell,day,30*DAY,180)};lastDay=day}
   if(r.i<next||eq<=0||!models.buy||!models.sell)continue;
   eligible++;const high=Math.max(W.predict(models.buy,r.x),W.predict(models.sell,r.x));maxPred=maxPred===null?high:Math.max(maxPred,high);
   const s=choose(models,r.x);if(!s)continue;
   entries++;daily[day]=(daily[day]||0)+1;
   const p=payoff(btc,r.i,r.atr,s.dir);
   if(!p||p.knownAt>=end){pending++;next=Infinity;continue}
   // No overlapping plans. An intrabar exit is not usable before that candle closes.
   next=p.exitIndex+1;
   const net=eq*p.net;eq+=net;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq);
   if(net>0){wins++;gp+=net}else if(net<0){losses++;gl-=net}
   // Sensitivity analysis: same historical reference fills, extra 0.15% round-trip costs.
   stress*=1+p.net-.0015;
   reasons[p.reason]=(reasons[p.reason]||0)+1;
  }
  const settled=entries-pending,days=(end-start)/DAY;
  const report={start:new Date(start).toISOString(),end:new Date(end).toISOString(),days,entries,entriesPerDay:entries/days,settled,pending,wins,losses,winRate:settled?100*wins/settled:null,net:settled?eq-100:null,profitFactor:gl?gp/gl:null,drawdown:settled?dd:null,stressNet:settled?stress-100:null,eligible,daysWithEntry:Object.keys(daily).length,maxPredNetPct:maxPred===null?null:100*maxPred,reasons};
  const gate=assess(report);
  if(!Number.isFinite(report.stressNet)||report.stressNet<=0){gate.passed=false;gate.reasons.push("COST_STRESS")}
  result.push({...report,gate});
 }
 return {model:"V7-barrier-payoff-research",windows:result,passedAll:result.length>0&&result.every(x=>x.gate.passed),liveApproved:false,method:"Daily rolling 30d ridge on net barrier payoffs, BTC/ETH causal features, 1h max holding, 1.2ATR/0.25% minimum stop, 2.5R target, stop-first ambiguous candles, next-open entry, 1x, 0.30% base round-trip costs; synthetic shorts exclude funding/borrow; closed-equity drawdown; no macro archive"};
}
module.exports={payoff,prepare,label,choose,evaluate,H};
