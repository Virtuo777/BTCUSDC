"use strict";
// Predeclared online learning experiment. All returns in percentage points.
// No exchange account, API key, real orders, or production strategy dependency.
const W=require("./walkforward.js"),{target,assess}=require("./target.js");
const STEP=W.STEP,DAY=86400000,H=[12,24,72],CLIP=(x,n=4)=>Math.max(-n,Math.min(n,x));
const KEYS=["book","news","calendar","yield","dollar","funding","oi","mempool","venue"];
const GROUPS={book:["book"],news:["news","calendar"],macro:["yield","dollar"],derivatives:["funding","oi"],network:["mempool"],venue:["venue"]};
const TECH=[0,1,2,3,4,5,6,7,8,9,10,13,17,18];
const scales={book:50,news:10,calendar:1,yield:.1,dollar:.5,funding:.0001,oi:10000,mempool:100000,venue:.2};
const EDGE=.08, FEE=target.fee, SLIP=target.slippage;
function contextVector(c,omit=[]){return KEYS.flatMap(k=>{const ok=!omit.includes(k)&&Number.isFinite(c[k]);return [ok?CLIP(c[k]/scales[k]):0,ok?1:0]})}
function vec(x,c,kind,omit=[]){const base=kind==="tech"?TECH.map(i=>x[i]):x;return [1,...base,...(kind==="full"?contextVector(c,omit):[])]}
function model(d){return {w:Array(d).fill(0),g:Array(d).fill(1),updates:0}}
function predict(m,x){return CLIP(x.reduce((s,v,i)=>s+m.w[i]*v,0),8)}
function learn(m,x,y){
 const err=CLIP(predict(m,x)-CLIP(y,10),5);
 for(let i=0;i<x.length;i++){const grad=err*x[i]+(i?.002*m.w[i]:0);m.g[i]=.999*m.g[i]+grad*grad;m.w[i]-=.025*grad/Math.sqrt(Math.max(m.g[i],.001))}
 m.updates++;
}
function portfolio(){return {equity:100,gross:100,stress:100,peak:100,drawdown:0,markPeak:100,markDrawdown:0,entries:0,settled:0,wins:0,losses:0,gp:0,gl:0,minutes:0,gapExits:0,active:null,order:null,score:{n:0,abs:0,sq:0}}}
function arm(id,kind,omit=[],frozen=false){const d=1+(kind==="tech"?TECH.length:19)+(kind==="full"?2*KEYS.length:0);return {id,kind,omit,frozen,models:H.map(()=>model(d)),p:portfolio()}}
function state(){return {arms:[arm("frozen-market","market",[],true),arm("adaptive-tech","tech"),arm("adaptive-market","market")],queue:[],last:null,first:null,ticks:0,gaps:0,labels:0,coverage:{},benchmark:null}}
function extend(s){const base=s.arms.find(a=>a.id==="adaptive-market");for(const [id,omit] of [["adaptive-full",[]],...Object.entries(GROUPS).map(([k,v])=>["without-"+k,v])]){const a=arm(id,"full",omit);a.models=base.models.map(m=>({w:[...m.w,...Array(KEYS.length*2).fill(0)],g:[...m.g,...Array(KEYS.length*2).fill(1)],updates:m.updates}));s.arms.push(a)}return s}
function reset(s){for(const a of s.arms)a.p=portfolio();s.queue=[];s.first=null;s.last=null;s.ticks=0;s.gaps=0;s.labels=0;s.coverage={};s.benchmark=null;return s}
function payoff(entry,exit,dir,fee=FEE,slip=SLIP){const a=entry*(1+dir*slip),b=exit*(1-dir*slip);return (dir*(b-a)-fee*(a+b))/a}
function choose(pred,price){let best=null;for(let j=0;j<H.length;j++){const dir=pred[j]>0?1:-1;const edge=100*payoff(price,price*(1+pred[j]/100),dir);const score=edge/Math.sqrt(H[j]);if(edge>=EDGE&&(!best||score>best.score))best={dir,h:H[j],edge,score,pred:pred[j]}}return best}
function tick(s,o,training=false){
 if(!Number.isFinite(o.t)||!Number.isFinite(o.price)||o.price<=0||o.x.length!==19||!o.x.every(Number.isFinite))throw Error("Invalid observation");
 if(s.last!==null&&o.t<=s.last)return null;
 const gap=s.last!==null&&o.t-s.last>STEP*2.2;
 if(gap){s.gaps++;s.queue=[]}
 if(s.first===null){s.first=o.t;s.benchmark={first:o.price,last:o.price}}s.benchmark.last=o.price;
 s.last=o.t;s.ticks++;for(const k of KEYS)if(Number.isFinite(o.context?.[k]))s.coverage[k]=(s.coverage[k]||0)+1;
 const events=[],predictions={};
 // Labels become usable only at a subsequent recorded observation; never at forecast creation.
 for(const q of s.queue){
  if(q.entry===null){q.entry=o.price;q.entryAt=o.t;continue}
  for(let j=0;j<H.length;j++){
   if(q.done[j]||o.t<q.entryAt+H[j]*STEP)continue;
   q.done[j]=true;if(o.t-q.entryAt-H[j]*STEP>STEP*1.5)continue;
   const y=100*(o.price/q.entry-1);s.labels++;
   for(const a of s.arms){const old=q.arms[a.id];if(!old)continue;const err=old.pred[j]-y;
    if(!training){a.p.score.n++;a.p.score.abs+=Math.abs(err);a.p.score.sq+=err*err}
    if(training||!a.frozen)learn(a.models[j],old.x,y);
   }
  }
 }
 s.queue=s.queue.filter(q=>!q.done.every(Boolean));
 const q={t:o.t,entry:null,entryAt:null,done:H.map(()=>false),arms:{}};
 for(const a of s.arms){
  const p=a.p,x=vec(o.x,o.context||{},a.kind,a.omit),pred=a.models.map(m=>predict(m,x));q.arms[a.id]={x,pred};
  const action=choose(pred,o.price);predictions[a.id]={pred,action,updates:a.models.map(m=>m.updates)};
  if(training)continue;
  if(gap&&p.order){events.push({id:a.id,type:"CANCEL_GAP",decision:p.order.t});p.order=null}
  if(p.active){
   const z=p.active,mark=p.equity*(1+payoff(z.price,o.price,z.dir));p.markPeak=Math.max(p.markPeak,mark);p.markDrawdown=Math.max(p.markDrawdown,p.markPeak-mark);
   if(gap||o.t>=z.t+z.h*STEP){
    const net=payoff(z.price,o.price,z.dir),profit=p.equity*net;p.equity+=profit;p.gross*=1+z.dir*(o.price/z.price-1);p.stress*=1+payoff(z.price,o.price,z.dir,FEE+.00075,SLIP);p.settled++;p.minutes+=(o.t-z.t)/60000;if(profit>0){p.wins++;p.gp+=profit}else if(profit<0){p.losses++;p.gl-=profit}p.peak=Math.max(p.peak,p.equity);p.drawdown=Math.max(p.drawdown,p.peak-p.equity);if(gap)p.gapExits++;
    events.push({id:a.id,type:"EXIT",at:o.t,entryAt:z.t,decision:z.decision,dir:z.dir,price:o.price,net,profit,reason:gap?"DATA_GAP":"HORIZON"});p.active=null;
   }
  }
  if(p.order&&!p.active){const z=p.order;p.order=null;p.entries++;p.active={t:o.t,decision:z.t,price:o.price,dir:z.dir,h:z.h};events.push({id:a.id,type:"ENTRY",at:o.t,decision:z.t,price:o.price,dir:z.dir,h:z.h})}
  if(!p.active&&!p.order&&action&&p.equity>0&&!gap){p.order={...action,t:o.t};events.push({id:a.id,type:"DECISION",at:o.t,...action})}
 }
 s.queue.push(q);return {t:o.t,price:o.price,context:o.context||{},gap,predictions,events};
}
function summary(s,days){const bench=s.benchmark;return {days,ticks:s.ticks,gaps:s.gaps,maturedLabels:s.labels,coverage:s.coverage,benchmark:bench?{cash:0,buyHold:100*payoff(bench.first,bench.last,1)}:null,arms:s.arms.map(a=>{const p=a.p,r={id:a.id,days,entries:p.entries,entriesPerDay:p.entries/days,settled:p.settled,pending:Number(!!p.active)+Number(!!p.order),wins:p.wins,losses:p.losses,winRate:p.settled?100*p.wins/p.settled:null,net:p.settled?p.equity-100:null,gross:p.settled?p.gross-100:null,stressNet:p.settled?p.stress-100:null,profitFactor:p.gl?p.gp/p.gl:null,drawdown:p.settled?p.drawdown:null,observedMarkDrawdown:p.markDrawdown,meanMinutes:p.settled?p.minutes/p.settled:null,gapExits:p.gapExits,mae:p.score.n?p.score.abs/p.score.n:null,predictionsScored:p.score.n,updates:a.models.map(m=>m.updates)};const gate=assess(r);if(!(r.stressNet>0)||p.gapExits||p.markDrawdown>10){gate.passed=false;gate.reasons.push("STRESS_OR_GAP_OR_MARK_DRAWDOWN")}return {...r,gate}}),liveApproved:false}}
module.exports={state,extend,reset,tick,summary,vec,learn,predict,choose,payoff,model,KEYS,H,STEP,DAY};
