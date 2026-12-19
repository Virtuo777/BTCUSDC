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
const api={intervals,valid,fromREST,fromWS,merge,derive,outcome,tradeOverlay,tradeCanUpdateQuote};if(typeof module!=="undefined")module.exports=api;else root.BTCSignal=api;
})(typeof globalThis!=="undefined"?globalThis:this);