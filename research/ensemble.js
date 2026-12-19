"use strict";
// V6 fixed hypothesis: agreement across time horizons and training windows.
// No parameter search, no access to future returns at decision time.
const W=require("./walkforward.js"),{target,assess}=require("./target.js"),DAY=86400000;
const HORIZONS=[12,24],LOOKBACKS=[15*DAY,30*DAY],MIN_EDGE=.004,clip=x=>Math.max(-4,Math.min(4,x));
function expand(r){const x=r.x;return {...r,x:[...x,clip(x[0]*x[11]),clip(x[2]*x[8]),clip(x[3]*x[14]),clip(x[6]*x[13]),clip(x[11]*x[13]),clip(x[3]**2),clip(x[7]**2),clip(x[13]**2)]}}
function choose(models,x){
 const options=[];
 for(const h of HORIZONS){
  const pair=models[h];if(!pair||pair.some(m=>!m))continue;
  const p=pair.map(m=>W.predict(m,x));
  if(!p.every(Number.isFinite)||p[0]*p[1]<=0)continue;
  const edge=Math.min(...p.map(Math.abs));
  if(edge<MIN_EDGE)continue;
  options.push({h,dir:Math.sign(p[0]),edge,score:(edge-.003)/Math.sqrt(h),predictions:p});
 }
 if(!options.length||options.length>1&&options[0].dir!==options[1].dir)return null;
 return options.sort((a,b)=>b.score-a.score)[0];
}
function evaluate(btc,eth,windows){
 const features=W.features(btc,eth).map(expand),labels=Object.fromEntries(HORIZONS.map(h=>[h,W.labeled(features,btc,h)]));
 const out=[];
 for(const {start,end} of windows){
  let eq=100,peak=100,dd=0,wins=0,losses=0,gp=0,gl=0,models={},lastDay=null,next=-1,eligible=0,entries=0,pending=0;const daily={},trades=[];
  for(const r of features){
   if(r.t<start||r.t>=end)continue;
   const day=Math.floor(r.t/DAY)*DAY;
   if(day!==lastDay){models=Object.fromEntries(HORIZONS.map(h=>[h,LOOKBACKS.map(l=>W.train(labels[h],day,l,200))]));lastDay=day}
   if(r.i<next||eq<=0)continue;
   eligible++;const s=choose(models,r.x);if(!s)continue;
   entries++;daily[day]=(daily[day]||0)+1;
   const a=btc[r.i+1],b=btc[r.i+s.h+1];next=r.i+s.h+1;
   if(!a||!b||b.t>=end){pending++;continue}
   const entry=a.o*(1+s.dir*target.slippage),exit=b.o*(1-s.dir*target.slippage),qty=eq/entry,fee=target.fee*qty*(entry+exit),net=s.dir*qty*(exit-entry)-fee;
   eq+=net;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq);
   if(net>0){wins++;gp+=net}else if(net<0){losses++;gl-=net}
   trades.push({decision:r.t,trainedUntil:day,entry:a.t,exit:b.t,side:s.dir>0?"BUY":"SELL",h:s.h,edge:s.edge,net});
  }
  const settled=trades.length,days=(end-start)/DAY;
  const report={start:new Date(start).toISOString(),end:new Date(end).toISOString(),days,entries,entriesPerDay:entries/days,settled,pending,wins,losses,winRate:settled?100*wins/settled:null,net:settled?eq-100:null,profitFactor:gl?gp/gl:null,drawdown:settled?dd:null,eligible,daysWithEntry:Object.keys(daily).length};
  out.push({...report,gate:assess(report)});
 }
 return {model:"V6-ensemble-research",windows:out,passedAll:out.every(x=>x.gate.passed),liveApproved:false,method:"BTC/ETH causal features, 1h/2h estimates, 15/30-day daily refits, consensus, 0.4% expected gross edge, next-open executions, fixed time exit, 1x, 0.30% round-trip assumptions, no funding/borrow or intrabar stop"};
}
module.exports={choose,expand,evaluate};
