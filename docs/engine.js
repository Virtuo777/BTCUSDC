/* BTC/USDC deterministic closed-candle signal engine. No future candles used. */
(function(root){
"use strict";
const intervals={"1m":60000,"5m":300000,"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000,"1d":86400000};
const finite=Number.isFinite;
function valid(b,step){return b&&[b.t,b.o,b.h,b.l,b.c,b.v,b.end].every(finite)&&b.t%step===0&&b.end===b.t+step-1&&b.l>0&&b.l<=Math.min(b.o,b.c)&&b.h>=Math.max(b.o,b.c)&&b.v>=0}
function fromREST(r,step,asof){const b={t:+r[0],o:+r[1],h:+r[2],l:+r[3],c:+r[4],v:+r[5],end:+r[6],buy:r.length>9?+r[9]:null,closed:+r[6]<asof};if(!valid(b,step))throw Error("Nieprawidłowa świeca");if(!finite(b.buy)||b.buy<0||b.buy>b.v)b.buy=null;return b}
function fromWS(k,step){const b={t:+k.t,o:+k.o,h:+k.h,l:+k.l,c:+k.c,v:+k.v,end:+k.T,buy:+k.V,closed:k.x===true};if(!valid(b,step))throw Error("Nieprawidłowa świeca");if(!finite(b.buy)||b.buy<0||b.buy>b.v)b.buy=null;return b}
// Apply only consecutive, actual trades after the official kline's last trade ID.
function tradeCanUpdateQuote(tradeId,klineId){
 return Number.isSafeInteger(tradeId)&&(!Number.isSafeInteger(klineId)||tradeId>=klineId);
}
function tradeOverlay(b,lastId,trades){
 if(!b||b.closed||!Number.isSafeInteger(lastId)||lastId<0)return {bar:b,applied:0,gap:false};
 let out={...b},next=lastId+1,applied=0;
 const list=trades.filter(t=>t.id>lastId&&t.time>=b.t&&t.time<=b.end).sort((a,z)=>a.id-z.id);
 for(const t of list){
  if(t.id<next)continue;
  if(t.id!==next||!finite(t.price)||t.price<=0||!finite(t.qty)||t.qty<=0)return {bar:out,applied,gap:true};
  out.h=Math.max(out.h,t.price);out.l=Math.min(out.l,t.price);out.c=t.price;out.v+=t.qty;
  if(out.buy!==null)out.buy+=t.maker?0:t.qty;
  applied++;next++;
 }
 return {bar:out,applied,gap:false};
}
function merge(bars,b,step){if(!valid(b,step))return bars;const old=bars.find(x=>x.t===b.t);if(old?.closed&&!b.closed)return bars;return [...bars.filter(x=>x.t!==b.t),b].sort((a,z)=>a.t-z.t).slice(-1000)}
function ema(p,n){let out=[],sum=0;for(let i=0;i<p.length;i++){sum+=p[i];out.push(i<n-1?null:i===n-1?sum/n:out[i-1]+(p[i]-out[i-1])*2/(n+1))}return out}
function derive(bars,step){
 const p=bars.map(b=>b.c),fast=ema(p,9),slow=ema(p,21),long=ema(p,50);
 let gain=0,loss=0,atr=0,run=0,last=null,lastSide="",lastIndex=-999;const points=[],signals=[];
 for(let i=0;i<bars.length;i++){
 const b=bars[i],prev=bars[i-1];if(!prev||b.t-prev.t!==step){run=1;gain=loss=atr=0;last=null;lastSide="";lastIndex=-999}else run++;
 const d=prev&&run>1?b.c-prev.c:0,tr=prev&&run>1?Math.max(b.h-b.l,Math.abs(b.h-prev.c),Math.abs(b.l-prev.c)):b.h-b.l;
 const g=Math.max(0,d),l=Math.max(0,-d);
 if(run<=14){gain+=g/14;loss+=l/14;atr+=tr/14}else{gain=(gain*13+g)/14;loss=(loss*13+l)/14;atr=(atr*13+tr)/14}
 const rsi=run<15?null:loss===0?(gain===0?50:100):100-100/(1+gain/loss);
 const recent=bars.slice(Math.max(0,i-20),i),support=recent.length===20?Math.min(...recent.map(x=>x.l)):null,resistance=recent.length===20?Math.max(...recent.map(x=>x.h)):null;
 const avg=recent.length===20?recent.reduce((a,x)=>a+x.v,0)/20:0,relative=avg>0?b.v/avg:null;
 const flow=b.buy!==null&&b.v>0?100*(2*b.buy/b.v-1):null;
 const a={t:b.t,fast:fast[i],slow:slow[i],long:long[i],rsi,atr:run>=15?atr:null,support,resistance,relative,flow,ready:run>=60&&long[i]!==null};
 if(a.ready){a.trend=fast[i]>slow[i]&&b.c>long[i]?"WZROST":fast[i]<slow[i]&&b.c<long[i]?"SPADEK":"NEUTRALNY"}else a.trend="BRAK DANYCH";
 points.push(a);
 if(!b.closed||!a.ready||!last||!last.ready){if(b.closed)last=a;continue}
 const crossUp=last.fast<=last.slow&&a.fast>a.slow,crossDown=last.fast>=last.slow&&a.fast<a.slow;
 const breakoutUp=b.c>resistance&&prev.c<=resistance,breakoutDown=b.c<support&&prev.c>=support;
 const side=a.trend==="WZROST"&&(crossUp||breakoutUp)&&rsi>=50&&rsi<=78?"BUY":a.trend==="SPADEK"&&(crossDown||breakoutDown)&&rsi<=50&&rsi>=22?"SELL":null;
 // Require volume confirmation; no marker in a gap or on an unfinished candle.
 if(side&&relative!==null&&relative>=1.15&&(side!==lastSide||i-lastIndex>=12)&&i-lastIndex>=4){
 const up=side==="BUY",risk=Math.max(1.5*atr,b.c*.0015),trigger=up?(crossUp?"Przecięcie EMA 9 ponad EMA 21":"Zamknięcie ponad oporem 20 świec"):(crossDown?"Przecięcie EMA 9 poniżej EMA 21":"Zamknięcie poniżej wsparcia 20 świec");
 signals.push({id:b.t+":"+side,t:b.t,confirmed:b.end+1,side,price:b.c,stop:Math.max(0,b.c+(up?-risk:risk)),target:Math.max(0,b.c+(up?2*risk:-2*risk)),trigger,reasons:[trigger,"Kurs "+(up?"powyżej":"poniżej")+" EMA 50; EMA 9 "+(up?"powyżej":"poniżej")+" EMA 21","RSI 14: "+rsi.toFixed(1)+"; wolumen: "+relative.toFixed(2)+"× średnia 20 świec",flow===null?"Brak danych o agresywnym przepływie":"Przewaga agresywnego przepływu: "+flow.toFixed(1)+"%"],invalidation:up?"Zamknięcie z powrotem pod EMA 21 lub naruszenie poziomu ryzyka.":"Zamknięcie z powrotem nad EMA 21 lub naruszenie poziomu ryzyka.",model:"live-ema-breakout-v1",rsi,relative,atr,flow});lastSide=side;lastIndex=i}
 last=a;
 }
 return {points,signals,latest:points.filter((_,i)=>bars[i].closed).at(-1)||null}
}
function outcome(signal,bars,step){let count=0;for(const b of bars){if(!b.closed||b.t<signal.confirmed)continue;if(b.t!==signal.confirmed+count*step)return {state:"LUKA DANYCH"};count++;const buy=signal.side==="BUY";if(buy?b.l<=signal.stop:b.h>=signal.stop)return {state:"SL",bars:count};if(buy?b.h>=signal.target:b.l<=signal.target)return {state:"TP",bars:count};if(count>=20)return {state:"WYGASŁ",bars:count}}return {state:"OCZEKUJE",bars:count}}

// Selective experimental policy. Every decision is made on closed candles only.
function strategy(bars,step){
 const base=derive(bars,step),events=[],trades=[],rejects={};let active=null,lastExit=-999,run=0,lastDecision=[];
 const MODEL="selective-trend-v2";
 for(let i=0;i<bars.length;i++){
  const b=bars[i],a=base.points[i],prev=bars[i-1];if(!b.closed)break;
  const contiguous=!!prev&&b.t===prev.t+step;run=contiguous?run+1:1;
  if(!contiguous&&active){trades.push({...active,status:"LUKA DANYCH",exit:null});active=null;lastExit=i}
  if(run<80||!a.ready||!finite(a.atr)||a.atr<=0){lastDecision=["Za mało kolejnych świec"];continue}
  if(active){
   const up=active.side==="BUY",dir=up?1:-1,r=dir*(b.c-active.price)/active.risk;
   const hitStop=up?b.c<=active.trailing:b.c>=active.trailing;
   const trendLost=up?b.c<a.slow&&a.fast<a.slow:b.c>a.slow&&a.fast>a.slow;
   const reason=hitStop?(active.trailing===active.stop?"STOP":"TRAIL"):r>=3?"TP":trendLost?"TREND":i-active.index>=48?"CZAS":null;
   if(reason){
    const why={STOP:"Zamknięcie poza początkowym poziomem ryzyka",TRAIL:"Zamknięcie poza aktywnym poziomem ochronnym",TP:"Zamknięcie osiągnęło cel 3R",TREND:"Kurs i EMA 9 utraciły zgodność z EMA 21",CZAS:"Upłynęło 48 świec"}[reason];
    const exit={id:b.t+":EXIT:"+active.id,t:b.t,confirmed:b.end+1,side:"EXIT",entrySide:active.side,entryId:active.id,price:b.c,stop:active.stop,target:active.target,trigger:why,reasons:[why,"Poziom ochronny przed decyzją: "+active.trailing.toFixed(2)+" USDC","Zmiana ceny odniesienia: "+r.toFixed(2)+"R"],invalidation:"Plan zamknięty. Nowe wejście wymaga potwierdzenia.",model:MODEL,reason,referenceR:r};
    events.push(exit);trades.push({...active,status:reason,exit});active=null;lastExit=i;lastDecision=["Plan zakończony · oczekiwanie"];continue
   }
   if(r>=1){const next=up?Math.max(active.price,b.c-2*a.atr):Math.min(active.price,b.c+2*a.atr);active.trailing=up?Math.max(active.trailing,next):Math.min(active.trailing,next)}
   active.lastR=r;lastDecision=["Prowadzenie aktywnego planu"];continue
  }
  const up=a.trend==="WZROST",down=a.trend==="SPADEK",dir=up?1:-1;
  const look=bars.slice(i-20,i+1),path=look.slice(1).reduce((sum,x,j)=>sum+Math.abs(x.c-look[j].c),0);
  const efficiency=path?Math.abs(b.c-look[0].c)/path:0;
  const slope=(a.long-base.points[i-10].long)/a.atr*dir,separation=(a.fast-a.slow)/a.atr*dir;
  const level=up?a.resistance:a.support,breakDistance=(b.c-level)*dir/a.atr,body=(b.c-b.o)*dir/a.atr;
  const closeLocation=b.h>b.l?(up?(b.c-b.l):(b.h-b.c))/(b.h-b.l):0;
  const conditions=[
   [up||down,"Brak jednoznacznego trendu"],
   [efficiency>=.32&&slope>=.30&&separation>=.20,"Trend zbyt słaby lub ruch boczny"],
   [finite(level)&&breakDistance>=.15&&((prev.c-level)*dir<=0),"Brak potwierdzonego wybicia"],
   [body>=.35&&closeLocation>=.65&&b.h-b.l<=3*a.atr,"Słaba świeca lub nadmierne rozciągnięcie"],
   [finite(a.relative)&&a.relative>=1.35,"Za mały wolumen"],
   [finite(a.flow)&&a.flow*dir>=8,"Brak zgodności agresywnego przepływu"],
   [up?a.rsi>=53&&a.rsi<=77:down&&a.rsi>=23&&a.rsi<=47,"RSI poza zakresem"],
   [i-lastExit>=6,"Przerwa po poprzednim planie"]
  ];
  lastDecision=conditions.filter(x=>!x[0]).map(x=>x[1]);
  if(lastDecision.length){for(const x of lastDecision)rejects[x]=(rejects[x]||0)+1;continue}
  const risk=Math.max(2*a.atr,Math.abs(b.c-level)+.5*a.atr,b.c*.002),side=up?"BUY":"SELL";
  if(b.c-dir*risk<=0||b.c+dir*3*risk<=0){lastDecision=["Nieprawidłowy zakres ryzyka"];continue}
  const s={id:b.t+":"+side+":v2",t:b.t,confirmed:b.end+1,side,price:b.c,stop:b.c-dir*risk,target:b.c+dir*3*risk,trigger:"Wybicie z potwierdzonym trendem i przepływem",reasons:["Nachylenie EMA 50 "+slope.toFixed(2)+" ATR; separacja EMA 9/21 "+separation.toFixed(2)+" ATR","Efektywność kierunku "+(100*efficiency).toFixed(0)+"%; wybicie "+breakDistance.toFixed(2)+" ATR","Wolumen "+a.relative.toFixed(2)+"×; agresywny przepływ "+a.flow.toFixed(1)+"%; RSI "+a.rsi.toFixed(1),"Korpus "+body.toFixed(2)+" ATR; zamknięcie w kierunkowej części świecy"],invalidation:"Wyjście na zamknięciu po naruszeniu ochrony, utracie trendu, osiągnięciu 3R lub po 48 świecach. Po +1R ochrona podąża za ceną.",model:MODEL,risk,rsi:a.rsi,relative:a.relative,atr:a.atr,flow:a.flow};
  events.push(s);active={...s,index:i,trailing:s.stop,lastR:0};lastDecision=["Wszystkie filtry spełnione"];
 }
 return {...base,signals:events,active,trades,rejects,lastDecision,legacy:base.signals};
}

const api={strategy,intervals,valid,fromREST,fromWS,merge,derive,outcome,tradeOverlay,tradeCanUpdateQuote};if(typeof module!=="undefined")module.exports=api;else root.BTCSignal=api;
})(typeof globalThis!=="undefined"?globalThis:this);