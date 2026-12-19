"use strict";
// Frozen research specification. No parameter selection on evaluation results.
const E=require("../docs/engine.js");
const STEP=300000,DAY=86400000,H=6,TRAIN=30*DAY,FEE=.001,SLIP=.0005,EDGE=.0035,RIDGE=100;
const finite=Number.isFinite,clip=(x,n=4)=>Math.max(-n,Math.min(n,x));
function features(btc,eth){
 const a=E.derive(btc,STEP).points,e=E.derive(eth,STEP).points;
 if(btc.length!==eth.length||btc.some((b,i)=>b.t!==eth[i].t||!b.closed||!eth[i].closed||i&&b.t-btc[i-1].t!==STEP))throw Error("Cross-market alignment/continuity");
 const out=[];
 for(let i=100;i<btc.length;i++){
  const b=btc[i],q=a[i],z=eth[i],y=e[i];
  if(!finite(q.atr)||!finite(y.atr)||q.atr<=0||y.atr<=0||!finite(q.relative))continue;
  const r=(bars,k)=>Math.log(bars[i].c/bars[i-k].c),norm=(bars,k,atr)=>clip(r(bars,k)/(atr/bars[i].c*Math.sqrt(k)));
  const recent=btc.slice(i-5,i+1),volume=recent.reduce((s,x)=>s+x.v,0);
  if(!recent.every(x=>finite(x.buy))||volume<=0)continue;
  const flow=2*recent.reduce((s,x)=>s+x.buy,0)/volume-1;
  const x=[...([1,3,6,12,24,72].map(k=>norm(btc,k,q.atr))),clip((b.c-q.slow)/q.atr),clip((q.long-a[i-12].long)/q.atr),clip((q.fast-q.slow)/q.atr),(q.rsi-50)/25,clip(Math.log(Math.max(.01,q.relative))),clip(flow*3),clip((q.flow??0)/33.333),clip(Math.log(q.atr/b.c/.001)),norm(eth,6,y.atr),norm(eth,24,y.atr),clip((r(btc,6)-r(eth,6))/(q.atr/b.c*Math.sqrt(6))),Math.sin(2*Math.PI*(b.t%DAY)/DAY),Math.cos(2*Math.PI*(b.t%DAY)/DAY)];
  if(x.every(finite))out.push({i,t:b.end+1,x});
 }
 return out;
}
function labeled(rows,bars,horizon=H){
 return rows.filter(r=>r.i+horizon+1<bars.length).map(r=>({...r,knownAt:bars[r.i+horizon+1].t,y:bars[r.i+horizon+1].o/bars[r.i+1].o-1}));
}
// Normal equations with pivoted Gaussian elimination. All normalization uses training only.
function train(rows,cutoff,lookback=TRAIN,ridge=RIDGE){
 const data=rows.filter(r=>r.t>=cutoff-lookback&&r.knownAt<=cutoff);
 if(data.length<3000)return null;
 const n=data.length,d=data[0].x.length,mean=Array(d).fill(0),sd=Array(d).fill(0);
 for(const r of data)for(let j=0;j<d;j++)mean[j]+=r.x[j]/n;
 for(const r of data)for(let j=0;j<d;j++)sd[j]+=(r.x[j]-mean[j])**2/n;
 for(let j=0;j<d;j++)sd[j]=Math.max(Math.sqrt(sd[j]),1e-6);
 const p=d+1,M=Array.from({length:p},()=>Array(p+1).fill(0));
 for(const r of data){const v=[1,...r.x.map((x,j)=>clip((x-mean[j])/sd[j]))];for(let j=0;j<p;j++){for(let k=0;k<p;k++)M[j][k]+=v[j]*v[k];M[j][p]+=v[j]*r.y}}
 for(let j=1;j<p;j++)M[j][j]+=ridge;
 for(let j=0;j<p;j++){
  let pivot=j;for(let k=j+1;k<p;k++)if(Math.abs(M[k][j])>Math.abs(M[pivot][j]))pivot=k;
  [M[j],M[pivot]]=[M[pivot],M[j]];const q=M[j][j];if(Math.abs(q)<1e-10)return null;
  for(let k=j;k<=p;k++)M[j][k]/=q;
  for(let i=0;i<p;i++){if(i===j)continue;const q=M[i][j];for(let k=j;k<=p;k++)M[i][k]-=q*M[j][k]}
 }
 const coef=M.map(r=>r[p]);
 return {mean,sd,coef,trainedUntil:cutoff,n};
}
function predict(m,x){return m.coef[0]+x.reduce((s,v,j)=>s+clip((v-m.mean[j])/m.sd[j])*m.coef[j+1],0)}
function evaluate(btc,eth,start,end){
 const rows=features(btc,eth),labels=labeled(rows,btc),trades=[];let model=null,lastDay=null,next=0,eq=100,peak=100,dd=0,wins=0,losses=0,grossProfit=0,grossLoss=0,eligible=0,models=0,maxPred=0;
 for(const r of rows){
  if(r.t<start||r.t>=end)continue;
  const day=Math.floor(r.t/DAY)*DAY;
  if(day!==lastDay){model=train(labels,day);lastDay=day;if(model)models++}
  if(!model||r.i<next||eq<=0)continue;
  const pred=predict(model,r.x);eligible++;maxPred=Math.max(maxPred,Math.abs(pred));
  if(!finite(pred)||Math.abs(pred)<EDGE)continue;
  const a=btc[r.i+1],b=btc[r.i+H+1];
  if(!a||!b||b.t>=end)continue;
  const dir=pred>0?1:-1,entry=a.o*(1+dir*SLIP),exit=b.o*(1-dir*SLIP),qty=eq/entry,fee=FEE*qty*(entry+exit),net=dir*qty*(exit-entry)-fee;
  eq+=net;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq);
  if(net>0){wins++;grossProfit+=net}else if(net<0){losses++;grossLoss-=net}
  trades.push({decision:r.t,trainedUntil:model.trainedUntil,entry:a.t,exit:b.t,side:dir>0?"BUY":"SELL",pred,net});next=r.i+H+1;
 }
 const n=trades.length,days=(end-start)/DAY;
 return {model:"walk-forward-ridge-v5-research",entries:n,entriesPerDay:n/days,settled:n,wins,losses,winRate:n?100*wins/n:null,net:n?eq-100:null,profitFactor:grossLoss?grossProfit/grossLoss:null,drawdown:n?dd:null,eligible,models,maxExpectedMovePct:100*maxPred,days,method:"30d rolling ridge, daily refit; 30m fixed hold; 1x; next-open entry/exit; no stop, no funding; ETH/USDC contextual features only",accepted:n>=200&&eq>100&&grossLoss>0&&grossProfit/grossLoss>=1.2&&n/days>=10,trades};
}
module.exports={features,labeled,train,predict,evaluate,STEP,H,TRAIN};
