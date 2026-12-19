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


/* V3: causal trend continuation and risk veto, independent of realized results. */
function contextAt(snapshots,t,dir){
 const available=(snapshots||[]).filter(s=>finite(s.at)&&s.at<=t&&t-s.at<=7200000).sort((a,b)=>a.at-b.at);
 const s=available.filter(x=>!finite(x.stamp)||x.stamp<=t&&t-x.stamp<=7200000).at(-1);if(!s)return {known:false,bookKnown:false,notes:["Brak kontekstu znanego w tym czasie — rekonstrukcja techniczna"],blocks:[]};
 const notes=[],blocks=[];
 const near=(s.events||[]).find(e=>Math.abs(e.t-t)<=30*60000&&/fed|fomc|cpi|ppi|nfp|payroll|employment situation|consumer price|personal income|gdp|interest rate|inflac|stóp/i.test(e.title));
 if(near)blocks.push("Okno ryzyka publikacji: "+near.title);
 const news=(s.news||[]).filter(e=>e.t<=t&&t-e.t<=45*60000&&e.importance>=9);
 if(news.length)blocks.push("Świeża publikacja wysokiego ryzyka: "+news[0].title);
 notes.push("Kontekst dostępny od "+new Date(s.at).toISOString());
 if(s.macro?.length)notes.push("Makro: "+s.macro.join("; ")+"; kontekst, nie niezależny sygnał kierunku");
 if(s.book&&s.book.at<=t&&t-s.book.at<=120000){
  if(s.book.spread>.10)blocks.push("Szeroki spread BTC/USDC");
  if(s.book.coverage&&finite(s.book.imbalance)&&dir*s.book.imbalance< -45)blocks.push("Silna przeciwna nierównowaga arkusza");
  notes.push("Spread "+s.book.spread.toFixed(3)+"%; arkusz "+(s.book.coverage&&finite(s.book.imbalance)?s.book.imbalance.toFixed(1)+"%":"niepełny"));
 }else notes.push("Brak aktualnego arkusza — bez oceny płynności");
 if(s.venue&&finite(s.venue.difference)&&s.venue.at<=t&&t-s.venue.at<=120000){notes.push("Kraken/Binance BTC/USDC: różnica "+s.venue.difference.toFixed(3)+"%");if(Math.abs(s.venue.difference)>.5)blocks.push("Duża rozbieżność cen między giełdami")}
 if(s.derivative)notes.push("Funding BTC/USDC: "+s.derivative+"; nie używany jako głos kierunkowy");
 if(s.newsCount!=null)notes.push("Wiadomości dostępne: "+s.newsCount+"; brak automatycznego przypisywania kierunku");
 return {known:true,bookKnown:!!(s.book&&s.book.at<=t&&t-s.book.at<=120000&&finite(s.book.spread)),notes,blocks}
}
function adaptive(bars,step,options={}){
 const base=derive(bars,step),events=[],trades=[],rejects={};let active=null,lastExit=-999,run=0,lastDecision=[],higher=[],bucket=[];
 const MODEL="adaptive-v3",higherStep=4*step;
 for(let i=0;i<bars.length;i++){
  const b=bars[i],a=base.points[i],prev=bars[i-1];if(!b.closed)break;
  const contiguous=!!prev&&b.t===prev.t+step;run=contiguous?run+1:1;
  if(!contiguous){bucket=[];higher=[];if(active){trades.push({...active,status:"LUKA DANYCH",exit:null});active=null;lastExit=i}}
  if(!bucket.length&&b.t%higherStep===0||bucket.length&&b.t===bucket.at(-1).t+step)bucket.push(b);
  else bucket=[];
  if(bucket.length===4){higher.push(b.c);bucket=[]}
  if(run<100||!a.ready||!finite(a.atr)||a.atr<=0){lastDecision=["Rozgrzewka: 100 kolejnych zamkniętych świec"];continue}
  const now=b.end+1;
  if(active){
   const dir=active.side==="BUY"?1:-1,r=dir*(b.c-active.price)/active.risk;
   const hit=dir*(b.c-active.trailing)<=0,weak=dir*(b.c-a.fast)<0&&dir*(b.c-prev.c)<0;
   const lost=dir*(b.c-a.slow)<0;
   const ctx=contextAt(options.context,now,dir);
   const reason=hit?(active.trailing===active.stop?"STOP":"TRAIL"):r>=2.5?"TP":lost?"TREND":active.peakR>=.5&&weak&&active.peakR-r>=.30?"IMPET":ctx.blocks.length&&r>0?"RYZYKO":i-active.index>=36?"CZAS":null;
   if(reason){
    const why={STOP:"Zamknięcie poza ochroną początkową",TRAIL:"Oddanie ruchu do poziomu ochronnego",TP:"Cel 2,5R osiągnięty na zamknięciu",TREND:"Kurs utracił EMA 21",IMPET:"Osłabienie impetu i cofnięcie od najlepszego zamknięcia",RYZYKO:"Wzrosło ryzyko zewnętrzne przy dodatnim ruchu",CZAS:"Upłynęło 36 świec"}[reason];
    const exit={id:b.t+":EXIT:"+active.id,t:b.t,confirmed:now,side:"EXIT",entrySide:active.side,entryId:active.id,price:b.c,stop:active.stop,target:active.target,trigger:why,reasons:[why,"Ochrona przed decyzją: "+active.trailing.toFixed(2)+" USDC","Zmiana ceny odniesienia: "+r.toFixed(2)+"R",...ctx.blocks],invalidation:"Plan zakończony. Ponowne wejście wymaga nowych warunków.",model:MODEL,reason,referenceR:r};
    events.push(exit);trades.push({...active,status:reason,exit});active=null;lastExit=i;lastDecision=["Plan zakończony · oczekiwanie"];continue
   }
   active.peakR=Math.max(active.peakR,r);
   // Based on CLOSED prices only. New protection applies to subsequent candles.
   if(active.peakR>=.5){
    const locked=active.peakR>=1?Math.max(.15,active.peakR-.55):Math.max(-.15,active.peakR-.60);
    const candidate=active.price+dir*locked*active.risk;
    const atrTrail=b.c-dir*1.1*a.atr;
    active.trailing=dir>0?Math.max(active.trailing,candidate,atrTrail):Math.min(active.trailing,candidate,atrTrail);
   }
   active.lastR=r;lastDecision=["Prowadzenie planu · ochrona aktualizowana na zamknięciu"];continue
  }
  const up=a.trend==="WZROST",down=a.trend==="SPADEK",dir=up?1:-1;
  const look=bars.slice(i-16,i+1),path=look.slice(1).reduce((sum,x,j)=>sum+Math.abs(x.c-look[j].c),0);
  const efficiency=path?dir*(b.c-look[0].c)/path:0;
  const higherFast=ema(higher,5).at(-1),higherSlow=ema(higher,13).at(-1);
  const higherAligned=finite(higherFast)&&finite(higherSlow)&&dir*(higherFast-higherSlow)>0;
  const slope=dir*(a.long-base.points[i-8].long)/a.atr,separation=dir*(a.fast-a.slow)/a.atr;
  const stretch=dir*(b.c-a.slow)/a.atr,body=dir*(b.c-b.o)/a.atr;
  const prior=bars.slice(i-5,i),pullback=prior.some((x,j)=>dir*(x.c-base.points[i-5+j].fast)<=0);
  const reclaim=pullback&&dir*(b.c-a.fast)>0&&dir*(b.c-prev.c)>0&&dir*(b.c-(up?prev.h:prev.l))>=0;
  const level=up?a.resistance:a.support,breakout=finite(level)&&dir*(b.c-level)>=.08*a.atr&&dir*(prev.c-level)<=0;
  const recent=bars.slice(i-4,i+1),vol=recent.reduce((n,x)=>n+x.v,0),buy=recent.every(x=>finite(x.buy))?recent.reduce((n,x)=>n+x.buy,0):null;
  const flow=vol>0&&buy!==null?100*(2*buy/vol-1):null;
  const ctx=contextAt(options.context,now,dir);
  const priorExtremes=bars.slice(i-8,i),swing=up?Math.min(...priorExtremes.map(x=>x.l)):Math.max(...priorExtremes.map(x=>x.h));
  const risk=Math.max(1.05*a.atr,Math.min(1.8*a.atr,Math.abs(b.c-swing)+.15*a.atr),b.c*.0018);
  const conditions=[
   [up||down,"Brak jednoznacznego trendu"],
   [higherAligned&&slope>=.15&&separation>=.08&&efficiency>=.18,"Brak zgodności szerszego trendu lub ruch boczny"],
   [reclaim||breakout,"Brak powrotu do trendu ani wybicia"],
   [stretch>0&&stretch<=(reclaim?1.8:2.1)&&body>=.18&&b.h-b.l<=2.6*a.atr,"Cena nadmiernie rozciągnięta lub słaba świeca"],
   [finite(a.relative)&&a.relative>=(reclaim?.95:1.2),"Brak uczestnictwa wolumenu"],
   [finite(flow)&&dir*flow>=5&&finite(a.flow)&&dir*a.flow>=0,"Brak zgodności rzeczywistego przepływu"],
   [up?a.rsi>=49&&a.rsi<=71:down&&a.rsi>=29&&a.rsi<=51,"RSI poza zakresem"],
   [risk/b.c>=.0018&&risk/b.c<=.035&&risk*2.5/b.c>.003,"Nieodpowiednie ryzyko względem kosztów"],
   [i-lastExit>=5,"Przerwa po poprzednim planie"],
   [ctx.known||!finite(options.requireContextAfter)||now<options.requireContextAfter,"Brak aktualnego kontekstu dla nowego sygnału LIVE"]
  ];
  lastDecision=[...conditions.filter(x=>!x[0]).map(x=>x[1]),...ctx.blocks];
  if(lastDecision.length){for(const x of lastDecision)rejects[x]=(rejects[x]||0)+1;continue}
  const side=up?"BUY":"SELL",trigger=reclaim?"Powrót do trendu po cofnięciu":"Wybicie bez nadmiernego rozciągnięcia";
  if(b.c-dir*risk<=0||b.c+dir*2.5*risk<=0)continue;
  const s={id:b.t+":"+side+":v3",t:b.t,confirmed:now,side,price:b.c,stop:b.c-dir*risk,target:b.c+dir*2.5*risk,trigger,reasons:[trigger,"Zgodny trend EMA na interwale bazowym i czterokrotnie dłuższym; efektywność "+(100*efficiency).toFixed(0)+"%","Oddalenie od EMA 21: "+stretch.toFixed(2)+" ATR; RSI "+a.rsi.toFixed(1),"Wolumen "+a.relative.toFixed(2)+"×; przepływ 5 świec "+flow.toFixed(1)+"%",...ctx.notes],invalidation:"Ochrona od +0,5R, reakcja na utratę impetu i EMA 21, cel 2,5R lub limit 36 świec. Decyzje na zamknięciu.",model:MODEL,risk,rsi:a.rsi,relative:a.relative,atr:a.atr,flow,contextKnown:ctx.known};
  events.push(s);active={...s,index:i,trailing:s.stop,lastR:0,peakR:0};lastDecision=["Warunki spełnione"];
 }
 return {...base,signals:events,active,trades,rejects,lastDecision,legacy:base.signals};
}
// Fixed 100 USDC starting equity, 1x synthetic long/short, next-open executions.
// No fills at the already-known decision close; no overlapping positions in V2/V3.
function performance(calc,bars,step,costs={fee:.001,slippage:.0005}){
 let equity=100,peak=100,drawdown=0,wins=0,losses=0,breakeven=0,missing=0,pending=0,totalFee=0,grossProfit=0,grossLoss=0;
 const fills=[],map=new Map(bars.filter(b=>b.closed).map(b=>[b.t,b]));
 for(const tr of calc.trades||[]){
  if(!tr.exit){missing++;continue}
  const a=map.get(tr.confirmed),z=map.get(tr.exit.confirmed);
  if(!a||!z){pending++;continue}
  if(equity<=0){missing++;continue}
  const dir=tr.side==="BUY"?1:-1,notional=equity,entry=a.o*(1+dir*costs.slippage),exit=z.o*(1-dir*costs.slippage),qty=notional/entry;
  const fee=costs.fee*qty*(entry+exit),net=dir*qty*(exit-entry)-fee;
  equity+=net;totalFee+=fee;peak=Math.max(peak,equity);drawdown=Math.max(drawdown,peak-equity);
  if(net>1e-8){wins++;grossProfit+=net}else if(net< -1e-8){losses++;grossLoss-=net}else breakeven++;
  fills.push({id:tr.id,exitId:tr.exit.id,side:tr.side,entry,exit,entryTime:a.t,exitTime:z.t,fee,net,equity});
 }
 const settled=fills.length;
 return {settled,wins,losses,breakeven,pending,missing,active:!!calc.active,net:settled?equity-100:null,equity:settled?equity:null,winRate:settled?100*wins/settled:null,profitFactor:grossLoss?grossProfit/grossLoss:null,drawdown:settled?drawdown:null,fees:totalFee,fills,costs};
}


/* Frozen V4: separate trend continuation and range-rejection setups.
   The same causal rules run on historical prefixes and at live closes. */
function regime(bars,step,options={}){
 const base=derive(bars,step),events=[],trades=[],rejects={};
 let active=options.seed?.active?{...options.seed.active}:null,lastExit=options.seed?.lastExit??-Infinity,run=0,lastDecision=[],higher=[],bucket=[];
 const MODEL="regime-v4.0",higherStep=4*step,one=options.onlyLast===true;
 for(let i=0;i<bars.length;i++){
  const b=bars[i],a=base.points[i],prev=bars[i-1];if(!b.closed)break;
  const contiguous=!!prev&&b.t===prev.t+step;run=contiguous?run+1:1;
  if(!contiguous){bucket=[];higher=[];if(active&&!one){trades.push({...active,status:"LUKA DANYCH",exit:null});active=null;lastExit=b.t}}
  if(!bucket.length&&b.t%higherStep===0||bucket.length&&b.t===bucket.at(-1).t+step)bucket.push(b);else bucket=[];
  if(bucket.length===4){higher.push(b.c);bucket=[]}
  if(one&&i!==bars.length-1)continue;
  const now=b.end+1;
  if(run<100||!a.ready||!finite(a.atr)||a.atr<=0){lastDecision=["Rozgrzewka: 100 ciągłych zamkniętych świec"];continue}
  if(active){
   const dir=active.side==="BUY"?1:-1,r=dir*(b.c-active.price)/active.risk;
   const hit=dir*(b.c-active.trailing)<=0,weak=dir*(b.c-a.fast)<0&&dir*(b.c-prev.c)<0;
   const lost=dir*(b.c-a.slow)<0,ctx=contextAt(options.context,now,dir);
   const elapsed=(b.t-active.t)/step;
   const targetR=active.setup==="range"?1.5:2.5;
   const reason=hit?(active.trailing===active.stop?"STOP":"TRAIL"):r>=targetR?"TP":active.setup==="trend"&&lost?"TREND":active.peakR>=.45&&weak&&active.peakR-r>=.25?"IMPET":ctx.blocks.length?"RYZYKO":elapsed>=(active.setup==="range"?12:36)?"CZAS":null;
   if(reason){
    const why={STOP:"Zamknięcie poza ochroną początkową",TRAIL:"Naruszenie przesuwanej ochrony",TP:"Cel modelowy osiągnięty na zamknięciu",TREND:"Utrata EMA 21",IMPET:"Cofnięcie i utrata impetu",RYZYKO:"Wzrosło ryzyko wydarzenia lub płynności",CZAS:"Limit czasu planu"}[reason];
    const exit={id:b.t+":EXIT:"+active.id,t:b.t,confirmed:now,side:"EXIT",entrySide:active.side,entryId:active.id,price:b.c,stop:active.stop,target:active.target,trigger:why,reasons:[why,"Ochrona przed decyzją: "+active.trailing.toFixed(2)+" USDC","Zmiana ceny odniesienia: "+r.toFixed(2)+"R",...ctx.blocks],invalidation:"Plan zakończony.",model:MODEL,reason,referenceR:r,setup:active.setup};
    events.push(exit);trades.push({...active,status:reason,exit});active=null;lastExit=b.t;lastDecision=["Plan zakończony"];continue
   }
   active.peakR=Math.max(active.peakR,r);
   if(active.peakR>=.45){
    const lock=active.peakR>=1?Math.max(.15,active.peakR-.45):Math.max(-.15,active.peakR-.5);
    const candidate=active.price+dir*lock*active.risk,atrTrail=b.c-dir*.95*a.atr;
    active.trailing=dir>0?Math.max(active.trailing,candidate,atrTrail):Math.min(active.trailing,candidate,atrTrail);
   }
   active.lastR=r;lastDecision=["Prowadzenie planu"];continue
  }
  const hFast=ema(higher,5).at(-1),hSlow=ema(higher,13).at(-1);
  if(!finite(hFast)||!finite(hSlow)){lastDecision=["Brak szerszego trendu"];continue}
  const look=bars.slice(i-16,i+1),path=look.slice(1).reduce((n,x,j)=>n+Math.abs(x.c-look[j].c),0);
  const eff=path?(b.c-look[0].c)/path:0;
  const hTrend=(hFast-hSlow)/a.atr,slope=(a.long-base.points[i-8].long)/a.atr;
  const recent=bars.slice(i-4,i+1),vol=recent.reduce((n,x)=>n+x.v,0),buy=recent.every(x=>finite(x.buy))?recent.reduce((n,x)=>n+x.buy,0):null;
  const flow=vol>0&&buy!==null?100*(2*buy/vol-1):null;
  const span=b.h-b.l,body=(b.c-b.o)/a.atr;
  const zone=bars.slice(i-24,i),lo=Math.min(...zone.map(x=>x.l)),hi=Math.max(...zone.map(x=>x.h)),width=(hi-lo)/a.atr;
  const candidates=[];lastDecision=[];
  for(const dir of [1,-1]){
   const up=dir===1,side=up?"BUY":"SELL";
   const stretch=dir*(b.c-a.slow)/a.atr,location=span>0?(up?b.c-b.l:b.h-b.c)/span:0;
   const level=up?a.resistance:a.support;
   const pullback=bars.slice(i-6,i).some((x,j)=>dir*(x.c-base.points[i-6+j].fast)<=0);
   const reclaim=pullback&&dir*(b.c-a.fast)>0&&dir*(b.c-prev.c)>0&&dir*(b.c-(up?prev.h:prev.l))>=0;
   const breakout=finite(level)&&dir*(b.c-level)>=.08*a.atr&&dir*(prev.c-level)<=0;
   const common=finite(flow)&&dir*flow>=5&&finite(a.flow)&&dir*a.flow>=0&&finite(a.relative)&&a.relative>=.9&&location>=.60&&span<=2.7*a.atr&&dir*body>=.15;
   const trend=common&&a.trend===(up?"WZROST":"SPADEK")&&dir*hTrend>.08&&dir*slope>=.12&&dir*eff>=.16&&stretch>0&&stretch<=1.9&&(reclaim||breakout)&&a.relative>=(reclaim?.95:1.2)&&(up?a.rsi>=49&&a.rsi<=71:a.rsi>=29&&a.rsi<=51);
   const swept=up?b.l<lo-.05*a.atr&&b.c>lo+.12*a.atr:b.h>hi+.05*a.atr&&b.c<hi-.12*a.atr;
   const range=common&&Math.abs(hTrend)<.65&&Math.abs(slope)<.65&&Math.abs(eff)<.38&&width>=3&&width<=12&&swept&&a.relative>=1.15&&dir*a.flow>=8&&(up?a.rsi>=35&&a.rsi<=55:a.rsi>=45&&a.rsi<=65);
   if(!trend&&!range)continue;
   const setup=trend?"trend":"range",risk=setup==="range"?Math.max(Math.abs(b.c-(up?b.l:b.h))+.2*a.atr,b.c*.002):Math.max(1.05*a.atr,b.c*.002);
   const targetR=setup==="range"?1.5:2.5;
   const room=setup==="range"?(up?hi-b.c:b.c-lo):Infinity;
   // Round trip fee + slippage assumption 0.30%; demand at least twice that in target distance.
   if(risk/b.c>.025||targetR*risk/b.c<.006||room<targetR*risk)continue;
   const ctx=contextAt(options.context,now,dir);
   if(ctx.blocks.length){lastDecision=ctx.blocks;for(const x of ctx.blocks)rejects[x]=(rejects[x]||0)+1;continue}
   if(finite(options.requireContextAfter)&&now>=options.requireContextAfter&&(!ctx.known||!ctx.bookKnown)){lastDecision=["Brak świeżego kontekstu lub arkusza zleceń"];continue}
   if(b.t-lastExit<4*step)continue;
   const trigger=setup==="range"?"Odrzucenie wybicia zakresu z potwierdzeniem przepływu":reclaim?"Powrót do trendu po cofnięciu":"Wybicie w zgodnym trendzie";
   if(b.c-dir*risk<=0||b.c+dir*targetR*risk<=0)continue;
   candidates.push({id:b.t+":"+side+":v4",t:b.t,confirmed:now,side,price:b.c,stop:b.c-dir*risk,target:b.c+dir*targetR*risk,trigger,reasons:[trigger,"Reżim: "+(setup==="range"?"zakres":"trend")+"; szersze EMA "+hTrend.toFixed(2)+" ATR","Wolumen "+a.relative.toFixed(2)+"×; przepływ 5 świec "+flow.toFixed(1)+"%; RSI "+a.rsi.toFixed(1),"Minimalny potencjał do celu względem założonych kosztów: 2×",...ctx.notes],invalidation:"Ochrona od +0,45R, wyjście przy utracie impetu, ryzyku, celu lub limicie czasu. Decyzje na zamknięciu.",model:MODEL,setup,risk,rsi:a.rsi,relative:a.relative,atr:a.atr,flow,contextKnown:ctx.known});
  }
  if(candidates.length!==1){if(!lastDecision.length)lastDecision=["Brak jednoznacznego układu trendu lub odrzucenia zakresu z odpowiednim potencjałem po kosztach"];continue}
  const s=candidates[0];events.push(s);active={...s,index:i,trailing:s.stop,lastR:0,peakR:0};lastDecision=["Warunki spełnione"];
 }
 return {...base,signals:events,active,trades,rejects,lastDecision,legacy:base.signals,lastExit};
}

// Project a confirmed event into a display candle, preserving the original timestamp and price.
function projectSignal(signal,bars,step){
 if(!finite(signal?.confirmed)||!finite(signal.price)||!finite(step)||step<=0)return null;
 const t=Math.floor((signal.confirmed-1)/step)*step;
 const index=bars.findIndex(b=>b.t===t);
 if(index<0)return null;
 return {index,fraction:Math.max(0,Math.min(1,(signal.confirmed-t)/step)),price:signal.price,time:signal.confirmed};
}
const api={projectSignal,regime,adaptive,contextAt,performance,strategy,intervals,valid,fromREST,fromWS,merge,derive,outcome,tradeOverlay,tradeCanUpdateQuote};if(typeof module!=="undefined")module.exports=api;else root.BTCSignal=api;
})(typeof globalThis!=="undefined"?globalThis:this);