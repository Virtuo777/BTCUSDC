"use strict";
const E=window.BTCSignal,NS="http://www.w3.org/2000/svg",API="https://data-api.binance.vision/api/v3/",STREAM="wss://data-stream.binance.vision/stream?streams=",TZ="Europe/Warsaw";
const $=id=>document.getElementById(id),isnum=Number.isFinite,fmt=(n,d=2)=>isnum(n)?n.toLocaleString("pl-PL",{minimumFractionDigits:d,maximumFractionDigits:d}):"—",compact=n=>isnum(n)?new Intl.NumberFormat("pl-PL",{notation:"compact",maximumFractionDigits:2}).format(n):"—",pct=n=>isnum(n)?(n>0?"+":"")+fmt(n)+"%":"—",dt=t=>t!=null&&isnum(new Date(t).getTime())?new Date(t).toLocaleString("pl-PL",{timeZone:TZ}):"—",tm=t=>t!=null&&isnum(new Date(t).getTime())?new Date(t).toLocaleTimeString("pl-PL",{timeZone:TZ,hour:"2-digit",minute:"2-digit",second:"2-digit"}):"—";
const nav=["Terminal","Sygnały","Analiza","Wiadomości","Kalendarz","Wyniki","Źródła"],icons=["M3 4h18v16H3zM7 15l4-5 3 2 4-5","M12 2v4m0 12v4M2 12h4m12 0h4M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12","M4 20v-6m5 6V9m5 11V4m5 16v-8","M4 4h16v16H4zM7 8h10M7 12h10M7 16h6","M4 6h16v15H4zM8 3v6m8-6v6M4 11h16","M3 12a9 9 0 1 0 3-7L3 8m0-5v5h5m4-1v6l4 2","M12 2 3 6v6c0 5 5 8 9 10 4-2 9-5 9-10V6zM8 12l3 3 5-6"];
const state={tab:0,interval:"5m",bars:[],calc:{points:[],signals:[],latest:null},context:null,feed:"connecting",source:"Binance BTC/USDC",lastEvent:0,lastKlineEvent:0,lastKlineReceived:0,lastTradeEvent:0,lastTradeReceived:0,lastTradeTime:0,lastTradeId:-1,klineTradeId:null,trades:[],tradeLag:null,klineLag:null,price:null,quote:null,window:100,offset:0,selected:null,gen:0,ws:null,requesting:false,lastAttempt:0,reconnectAt:0,errors:{},opened:Date.now(),observed:new Map(),tooltipSignal:null,hover:null,drag:null,renderPending:false,clockOffset:0,chartVersion:0};
const snapshotMap={"1m":"1H","5m":"24H","1h":"7D","6h":"30D","1d":"1R"};
function el(tag,t,cl){const x=document.createElement(tag);if(t!=null)x.textContent=String(t);if(cl)x.className=cl;return x}
function add(p,tag,t,cl){const x=el(tag,t,cl);p.append(x);return x}
function svg(tag,attrs={},text){const x=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))x.setAttribute(k,String(v));if(text!=null)x.textContent=text;return x}
function icon(i){const x=svg("svg",{viewBox:"0 0 24 24",class:"navicon","aria-hidden":"true"});x.append(svg("path",{d:icons[i]}));return x}
function tone(v){return v==="EXIT"?"gold":v==="BUY"||v==="WZROST"||v==="LONG"?"green":v==="SELL"||v==="SPADEK"||v==="SHORT"?"red":""}
function metric(p,k,v,c=""){const x=add(p,"div",null,"metric");add(x,"span",k);add(x,"strong",v,c);return x}
function card(p,k,v,detail){const x=add(p,"div",null,"card");add(x,"small",k);if(v!=null)add(x,"div",v,"number");if(detail)add(x,"p",detail,"muted");return x}
function link(p,url){if(typeof url!=="string"||!url.startsWith("https://"))return;const a=add(p,"a","Źródło ↗");a.href=url;a.target="_blank";a.rel="noopener noreferrer"}
function empty(p,t){add(p,"p",t,"muted")}
function cleanError(e){return String(e?.message||e).slice(0,180)}
function friendlyStatus(value){const s=String(value||"");if(/429|rate.limit/i.test(s))return "Limit zapytań · ponowienie automatyczne";if(/timeout|timed.out|abort|przekrocz/i.test(s))return "Źródło odpowiada z opóźnieniem";if(/403|451|restricted|forbidden/i.test(s))return "Źródło niedostępne z obecnej sieci";if(/404|not.found/i.test(s))return "Dane chwilowo niedostępne";return "Źródło chwilowo niedostępne"}
function sourceRows(p,entries){if(!entries.length)return;const box=add(p,"div",null,"source-list");for(const [k,v] of entries)metric(box,k,friendlyStatus(v));}
function showCachedContext(){try{const d=JSON.parse(sessionStorage.getItem("BTCUSDC-context-v1")||"null");if(d?.pair==="BTC/USDC"&&d.series&&Number.isFinite(Date.parse(d.utc))){state.context=d;state.contextCached=true;return true}}catch{}return false}
function request(url){return fetch(url,{cache:"no-store",signal:AbortSignal.timeout(12000)}).then(r=>{if(!r.ok)throw Error("HTTP "+r.status);return r.json()})}

let contextArchive=[];
function restoreContext(){try{const x=JSON.parse(localStorage.getItem("BTCUSDC-context-v3")||"[]");if(Array.isArray(x))contextArchive=x.filter(s=>isnum(s.at)&&s.at<=Date.now()+300000).slice(-1800)}catch{}}
function persistContext(s){contextArchive.push(s);contextArchive=contextArchive.filter(x=>x.at>=Date.now()-7*86400000).slice(-1800);try{localStorage.setItem("BTCUSDC-context-v3",JSON.stringify(contextArchive))}catch{}}
function saveContext(d,book){
 const at=Date.now()+state.clockOffset,stamp=Date.parse(d.completed_utc||d.utc);
 if(!isnum(stamp)||stamp>at||at-stamp>7200000)return;
 const items=d.derivatives?.items||{},macro=Object.values(d.macro?.items||{}).filter(m=>typeof m.name==="string"&&typeof m.date==="string").map(m=>m.name+": "+fmt(m.value)+" ("+m.date+")");
 const news=(d.news?.items||[]).map(n=>({title:n.title,t:Date.parse(n.published),importance:n.importance})).filter(n=>typeof n.title==="string"&&isnum(n.t)&&n.t<=at&&n.t>=at-86400000);
 const events=(d.calendar?.items||[]).filter(n=>typeof n.title==="string"&&n.title).map(n=>({title:n.title,t:Date.parse(n.utc)})).filter(n=>isnum(n.t)&&Math.abs(n.t-at)<=86400000);
 const old=contextArchive.at(-1);
 const currentBook=book||old?.book;
 const cross=d.source_check,venueAt=Math.max(Date.parse(d.kraken?.trade_utc),Date.parse(d.binance?.trade_utc));
 const venue=isnum(cross?.difference_pct)&&isnum(cross?.time_skew_s)&&cross.time_skew_s<=120&&isnum(venueAt)&&venueAt<=at?{at:venueAt,difference:cross.difference_pct}:null;
 persistContext({at,stamp,events,news,newsCount:news.length,macro,venue,book:currentBook&&at-currentBook.at<120000?currentBook:null,derivative:items.instrument&&isnum(items.funding?.rate)?fmt(100*items.funding.rate,4)+"%":null});
}
async function depthSnapshot(){try{
 const raw=await request(API+"depth?symbol=BTCUSDC&limit=100"),b=raw.bids.map(x=>x.map(Number)),a=raw.asks.map(x=>x.map(Number));
 if(!b.length||!a.length||!b.concat(a).every(x=>isnum(x[0])&&isnum(x[1])&&x[0]>0&&x[1]>=0)||b[0][0]>=a[0][0])throw Error("Niepełny arkusz");
 const mid=(b[0][0]+a[0][0])/2,bv=b.filter(x=>x[0]>=mid*.999).reduce((n,x)=>n+x[0]*x[1],0),av=a.filter(x=>x[0]<=mid*1.001).reduce((n,x)=>n+x[0]*x[1],0);
 if(bv+av<=0)throw Error("Brak głębokości");
 if(state.context)saveContext(state.context,{at:Date.now()+state.clockOffset,spread:100*(a[0][0]-b[0][0])/mid,imbalance:100*(bv-av)/(bv+av),coverage:b.at(-1)[0]<=mid*.999&&a.at(-1)[0]>=mid*1.001});
 delete state.errors.depth;
 }catch(e){state.errors.depth=cleanError(e)}}
function renderPerformance(){const p=$("performanceStrip");if(!p)return;p.replaceChildren();if($("strategyMode").value==="legacy"){const s=allSignals(),g=add(p,"div",null,"performance-grid");for(const [k,n,cl] of [["BUY",s.filter(x=>x.side==="BUY").length,"green"],["SELL",s.filter(x=>x.side==="SELL").length,"red"],["Interwał sygnałów",signalState.interval,""]]){const c=add(g,"div",null,"performance-cell");add(c,"small",k);add(c,"strong",n,cl)}}else{const v=E.performance(sourceCalc(),sourceBars(),signalStep()),g=add(p,"div",null,"performance-grid");for(const [k,n,cl] of [["Trafność netto",v.winRate===null?"—":fmt(v.winRate,1)+"%",""],["Wynik netto",v.net===null?"—":pct(v.net),v.net>0?"green":v.net<0?"red":""],["Zysk / strata",v.wins+" / "+v.losses,""],["Profit factor",fmt(v.profitFactor),""],["Rozliczone",v.settled,""],["Obsunięcie",v.drawdown===null?"—":fmt(v.drawdown)+"%",""]]){const c=add(g,"div",null,"performance-cell");add(c,"small",k);add(c,"strong",n,cl)}}const f=add(p,"div",null,"perf-foot");add(f,"small",sourceMode()==="legacy"?"V1 · wskazania kierunku, bez EXIT i bez wyniku kapitałowego":"Symulacja historyczna · 100 USDC · po założonych kosztach · nie realny handel");if(sourceMode()==="legacy"){const visual=add(p,"div",null,"terminal-distribution");signalDonut(visual)}const b=add(f,"button","Pełne wyniki ↗");b.onclick=()=>$("tabs").children[5].click();}
function performanceCards(p){
 const v=E.performance(sourceCalc(),sourceBars(),signalStep()),g=add(p,"div",null,"performance-grid");
 for(const [label,value,detail,cl] of [["Trafność netto",v.winRate===null?"—":fmt(v.winRate,1)+"%",v.settled+" rozliczonych", ""],["Wynik netto",v.net===null?"—":(v.net>=0?"+":"")+fmt(v.net)+" USDC","Kapitał startowy 100 USDC",v.net>0?"green":v.net<0?"red":""],["Zyskowne / stratne",v.wins+" / "+v.losses,"Neutralne: "+v.breakeven,""],["Profit factor",v.profitFactor===null?"—":fmt(v.profitFactor),"Po kosztach",""],["Max obsunięcie",v.drawdown===null?"—":fmt(v.drawdown)+" USDC","Na zamkniętych planach",""],["Nierozliczone",(v.pending+v.missing+(v.active?1:0)).toString(),"Otwarte, luki lub brak następnej świecy",""]]){
 const c=add(g,"div",null,"performance-cell");add(c,"small",label);add(c,"strong",value,cl);add(c,"small",detail)}
 empty(p,"Rekonstrukcja źródła sygnałów "+signalState.interval+" · 1× syntetyczna ekspozycja, 100 USDC na start, reinwestycja · 0,10% prowizji i 0,05% poślizgu na każdą stronę · wejście/wyjście na następnym otwarciu, bez funding i likwidacji. Nie jest to rzeczywisty wynik rachunku.");
}

function drawNav(){ $("tabs").replaceChildren(...nav.map((v,i)=>{const b=el("button",null,state.tab===i?"active":"");b.type="button";b.title=v;b.setAttribute("aria-label",v);b.setAttribute("aria-current",state.tab===i?"page":"false");b.append(icon(i),el("span",i===3?"Newsy":i===4?"Terminy":v));b.onclick=()=>{state.tab=i;$("activeView").textContent=nav[i];drawNav();$("terminal").hidden=i!==0;$("secondary").hidden=i===0;if(i===0){scheduleDraw();renderSide();renderSignalList()}else renderPage();window.scrollTo(0,0)};return b}));$("ranges").replaceChildren(...Object.keys(E.intervals).map(v=>{const b=el("button",v,v===state.interval?"active":"");b.type="button";b.setAttribute("aria-pressed",v===state.interval);b.onclick=()=>{if(v!==state.interval)start(v)};return b}))}
function setFeed(kind,detail){state.feed=kind;const text={live:"LIVE · WS",rest:"REST · ODŚWIEŻANIE",snapshot:"DANE ARCHIWALNE",connecting:"ŁĄCZENIE",offline:"BRAK LIVE"}[kind]||kind;for(const id of ["feedStatus","sideFeed"]){const x=$(id);x.replaceChildren(el("i"),document.createTextNode(text));x.className="feed-pill "+(kind==="live"?"live":kind==="rest"?"delayed":kind==="connecting"?"":"delayed")}if(detail)state.errors.feed=detail;else if(kind==="live"||kind==="rest")delete state.errors.feed;updateFooter()}
function updateFooter(){const live=state.feed==="live";$("status").textContent=live?"Cena i świece z Binance BTC/USDC · "+(state.feed==="live"?"strumień WebSocket":"odświeżanie REST"):state.feed==="rest"?"REST: okresowe odświeżanie, nie strumień transakcji":state.feed==="snapshot"?"Dane archiwalne — nie są notowaniem live":state.feed==="connecting"?"Łączenie z giełdą…":"Brak aktualnego strumienia · "+(state.errors.feed?friendlyStatus(state.errors.feed):"ponawianie");$("chartState").textContent=live?"WebSocket · giełda":state.feed==="rest"?"REST · migawki":state.feed==="snapshot"?"Archiwum":state.feed==="connecting"?"Łączenie":"Opóźnione";$("contextTime").textContent="Kontekst makro: "+dt(state.context?.completed_utc||state.context?.utc);$("contextStamp").textContent=(state.errors.context?"Zachowany kontekst ":"Kontekst ")+dt(state.context?.utc)}
function setQuote(price,event){if(isnum(price)&&price>0){state.price=price;$("price").textContent=fmt(price)+" USDC"}if(isnum(event)){$("lastTick").textContent=tm(event)}}
function tickerUI(){const q=state.quote;if(!q)return;$("quoteChange").textContent=pct(q.change)+" · 24H";$("quoteChange").className=q.change>=0?"green":"red";$("high24").textContent=fmt(q.high);$("low24").textContent=fmt(q.low);$("vol24").textContent=compact(q.volume)+" BTC"}
async function ticker(){try{const q=await request(API+"ticker/24hr?symbol=BTCUSDC");if(q.symbol!=="BTCUSDC"||!["+lastPrice","+highPrice","+lowPrice","+volume","+priceChangePercent"].every(k=>isnum(+q[k.slice(1)])))throw Error("Nieprawidłowy ticker");if(Math.abs(Date.now()-q.closeTime)>120000)throw Error("Stary ticker");state.quote={change:+q.priceChangePercent,high:+q.highPrice,low:+q.lowPrice,volume:+q.volume};tickerUI();if(!state.lastEvent||Date.now()-state.lastEvent>20000)setQuote(+q.lastPrice,q.closeTime);delete state.errors.ticker}catch(e){state.errors.ticker=cleanError(e)}}
function snapshot(interval){const d=state.context;let s=d?.series?.[snapshotMap[interval]];if(!s||s.source!=="Binance BTCUSDC"||!s.ohlcv?.length)return false;const step=E.intervals[interval];try{const flow=new Map(s.taker_buy_points||[]);const b=s.ohlcv.map(r=>E.fromREST([r[0],...r.slice(1,6),r[0]+step-1,0,0,flow.get(r[0])??NaN],step,Date.parse(d.utc)));if(b.length<2)return false;state.bars=b;state.source=s.source;state.lastEvent=0;setQuote(b.at(-1).c,Date.parse(d.utc));setFeed("snapshot");recalc();return true}catch(e){return false}}
async function context(){try{const d=await request("data.json");if(d.pair!=="BTC/USDC"||!d.series||!d.utc)throw Error("Zły format kontekstu");if(state.context?.ui_version&&d.ui_version&&state.context.ui_version!==d.ui_version){location.reload();return}state.context=d;state.contextCached=false;saveContext(d);try{sessionStorage.setItem("BTCUSDC-context-v1",JSON.stringify(d))}catch{}delete state.errors.context;sourceSnapshot();if(!state.bars.length)snapshot(state.interval);if(state.tab!==0)renderPage();renderEvent();updateFooter()}catch(e){state.errors.context=cleanError(e);if(!state.context&&showCachedContext()){sourceSnapshot();if(!state.bars.length)snapshot(state.interval);renderEvent()}if(state.tab!==0)renderPage();updateFooter()}}
function stopWS(){state.klineTradeId=null;state.trades=[];if(state.ws){const old=state.ws;state.ws=null;old.onclose=old.onmessage=old.onerror=null;try{old.close()}catch{}}}

const signalState={interval:"5m",bars:[],calc:{signals:[],trades:[],active:null,lastDecision:[]},status:"Łączenie",gen:0,ws:null,busy:false,lastMsg:0,lastAttempt:0,mode:null,lastClosed:null,offset:0};
function signalStep(){return E.intervals[signalState.interval]}
function sourceBars(){return signalState.bars}
function sourceCalc(){return signalState.calc}
function sourceMode(){return $("strategyMode").value}
function computeSignals(){
 const bars=sourceBars(),step=signalStep(),mode=sourceMode(),opts={context:contextArchive,requireContextAfter:state.opened+signalState.offset};
 const c=mode==="legacy"?E.derive(bars,step):mode==="selective"?E.strategy(bars,step):mode==="regime"?E.regime(bars,step,opts):E.adaptive(bars,step,opts);
 const present=new Set(bars.filter(b=>b.closed).map(b=>b.t));
 const saved=[...state.observed.entries()].filter(([k,s])=>mode==="legacy"&&s.model==="live-ema-breakout-v1"&&k.startsWith(signalState.interval+":")&&present.has(s.t)).map(([,s])=>s);
 const frozen=new Set(saved.map(s=>s.t));
 c.signals=[...c.signals.filter(s=>!frozen.has(s.t)),...saved].sort((a,b)=>a.confirmed-b.confirmed);
 signalState.calc=c;signalState.mode=mode;signalState.lastClosed=bars.filter(b=>b.closed).at(-1)?.t??null;
}
function sourceChanged(){computeSignals();recalc()}
function sourceSnapshot(){
 if(signalState.bars.length)return;
 const s=state.context?.series?.[snapshotMap[signalState.interval]];
 if(!s||s.source!=="Binance BTCUSDC"||!s.ohlcv?.length)return;
 try{const step=signalStep(),flow=new Map(s.taker_buy_points||[]),asof=Date.parse(state.context.utc);
 const rows=s.ohlcv.map(r=>E.fromREST([r[0],...r.slice(1,6),r[0]+step-1,0,0,flow.get(r[0])??NaN],step,asof)).filter(b=>b.closed);
 if(rows.length&&contiguous(rows,step)){signalState.bars=rows;signalState.status="Archiwum";sourceChanged()}
 }catch{}
}
function closeSignalSource(){const w=signalState.ws;signalState.ws=null;if(w){w.onclose=w.onmessage=w.onerror=null;try{w.close()}catch{}}}
function acceptSignalBar(b,eventTime,received){
 const step=signalStep(),last=signalState.bars.at(-1);
 if(!b.closed||!last||b.t<=last.t)return;
 if(b.t!==last.t+step){loadSignalSource(signalState.gen);return}
 signalState.bars=E.merge(signalState.bars,b,step);signalState.status="LIVE";
 computeSignals();
 if(Date.now()+signalState.offset-b.end-1<=15000)for(const s of sourceCalc().signals.filter(s=>s.t===b.t&&s.model!=="regime-v4.0"))recordObserved(signalState.interval,s,eventTime,received);
 recalc();
}
function connectSignalSource(gen){
 if(gen!==signalState.gen||signalState.ws||typeof WebSocket==="undefined")return;
 let w;try{w=new WebSocket(STREAM+"btcusdc@kline_"+signalState.interval)}catch{return}
 signalState.ws=w;w.onopen=()=>{if(signalState.ws===w){signalState.lastMsg=Date.now();signalState.status="Połączono · oczekuje na zamknięcie";scheduleDraw()}};
 w.onmessage=e=>{if(gen!==signalState.gen||signalState.ws!==w)return;
 try{const envelope=JSON.parse(e.data),m=envelope.data||envelope,now=Date.now();
 if(m.s!=="BTCUSDC"||m.k?.s!=="BTCUSDC"||m.k.i!==signalState.interval||!isnum(m.E)||Math.abs(now+signalState.offset-m.E)>30000)return;
 signalState.lastMsg=now;signalState.status="LIVE";const b=E.fromWS(m.k,signalStep());if(b.closed)acceptSignalBar(b,m.E,now);
 }catch{signalState.status="Synchronizacja";loadSignalSource(gen)}};
 w.onclose=()=>{if(signalState.ws===w){signalState.ws=null;signalState.status="Ponawianie";scheduleDraw()}};w.onerror=()=>{if(signalState.ws===w){signalState.status="Ponawianie";try{w.close()}catch{}}};
}
async function loadSignalSource(gen){
 if(gen!==signalState.gen||signalState.busy)return;signalState.busy=true;signalState.lastAttempt=Date.now();
 try{const start=Date.now(),clock=await request(API+"time"),offset=clock.serverTime-(start+Date.now())/2;
 if(!isnum(clock.serverTime)||Math.abs(offset)>300000)throw Error("Zegar");
 const interval=signalState.interval,step=E.intervals[interval],raw=await request(API+"klines?symbol=BTCUSDC&interval="+interval+"&limit=1000");
 if(gen!==signalState.gen)return;const now=Date.now()+offset,rows=raw.map(r=>E.fromREST(r,step,now)).filter(b=>b.closed);
 if(!rows.length||!contiguous(rows,step)||now-(rows.at(-1).end+1)>step+30000)throw Error("Niepełna historia");
 signalState.offset=offset;const old=signalState.bars.at(-1);if(!old||rows.at(-1).t>=old.t){signalState.bars=rows;sourceChanged()}
 signalState.status=signalState.ws?.readyState===WebSocket.OPEN?"LIVE":"REST";connectSignalSource(gen);scheduleDraw();
 }catch{if(gen===signalState.gen){signalState.status=signalState.bars.length?"Archiwum · ponawianie":"Brak danych · ponawianie";sourceSnapshot();scheduleDraw()}}
 finally{if(gen===signalState.gen)signalState.busy=false}
}
function startSignalSource(interval){
 signalState.gen++;closeSignalSource();signalState.interval=interval;signalState.bars=[];signalState.calc={signals:[],trades:[],active:null,lastDecision:[]};signalState.busy=false;signalState.lastMsg=0;signalState.status="Łączenie";signalState.mode=null;signalState.lastClosed=null;
 sourceSnapshot();sourceChanged();loadSignalSource(signalState.gen);
}
function tickSignalSource(){
 const now=Date.now();if(signalState.ws&&signalState.lastMsg&&now-signalState.lastMsg>20000){closeSignalSource();signalState.status="Ponawianie"}
 if(!signalState.busy&&(!signalState.ws||now-signalState.lastAttempt>60000))loadSignalSource(signalState.gen);
}

function derive(){const chart=E.derive(state.bars,E.intervals[state.interval]);const c=sourceCalc();state.calc={...c,points:chart.points,latest:chart.latest};const previous=state.selected?.id;state.selected=c.signals.find(x=>x.id===previous)||c.signals.at(-1)||null}
function recalc(){derive();scheduleDraw();renderSide();renderSignalList();if(state.tab===1||state.tab===2||state.tab===5||state.tab===6)renderPage()}
function contiguous(bars,step){return bars.every((b,i)=>!i||b.t-bars[i-1].t===step)}
async function loadBars(gen,initial=false){if(gen!==state.gen||state.requesting)return;state.requesting=true;state.lastAttempt=Date.now();const interval=state.interval,step=E.intervals[interval];try{
 const before=Date.now(),server=await request(API+"time"),offset=server.serverTime-(before+Date.now())/2;
 if(!isnum(server.serverTime)||Math.abs(offset)>300000)throw Error("Zegar lokalny lub serwerowy rozbieżny");
 const raw=await request(API+"klines?symbol=BTCUSDC&interval="+interval+"&limit="+(initial||state.bars.length<60?1000:120));
 if(gen!==state.gen)return;
 state.clockOffset=offset;const now=Date.now()+offset;
 if(!Array.isArray(raw)||!raw.length)throw Error("Brak świec");
 const incoming=raw.map(r=>E.fromREST(r,step,now));
 if(!contiguous(incoming,step)||incoming.at(-1).t>now||now-incoming.at(-1).t>step+30000)throw Error("Luka lub nieaktualne świece");
 // Replace overlapping snapshots with newer REST values; confirmed candles never revert to open.
 const prior=initial?[]:state.bars;let combined=[...prior];for(const b of incoming){
 const current=state.feed==="live"?state.bars.find(x=>x.t===b.t):null;
 combined=E.merge(combined,current&&!b.closed?current:b,step)
 }
 if(state.feed==="live"&&state.bars.at(-1)?.t>combined.at(-1)?.t)for(const b of state.bars.filter(x=>x.t>combined.at(-1).t))combined=E.merge(combined,b,step);
 if(!contiguous(combined,step))combined=incoming;
 state.bars=combined;state.source="Binance BTC/USDC";state.lastEvent=Date.now();if(state.feed!=="live"){state.klineTradeId=null;state.trades=[];setQuote(combined.at(-1).c,Math.min(now,combined.at(-1).end));$("lastTick").title="Czas migawki REST"} 
 setFeed(state.ws?.readyState===WebSocket.OPEN&&state.feed==="live"?"live":"rest");recalc();
 if(!state.ws)connect(gen);
 }catch(e){if(gen!==state.gen)return;state.errors.feed=cleanError(e);if(state.feed!=="live"||Date.now()-state.lastEvent>20000){if(!state.bars.length)snapshot(interval);setFeed(state.bars.length?"snapshot":"offline",cleanError(e))}if(!state.ws)connect(gen)}
 finally{if(gen===state.gen)state.requesting=false}}
function connect(gen){if(gen!==state.gen||state.ws||Date.now()<state.reconnectAt||typeof WebSocket==="undefined")return;const interval=state.interval,step=E.intervals[interval];let ws;try{ws=new WebSocket(STREAM+"btcusdc@kline_"+interval+"/btcusdc@trade")}catch(e){state.errors.ws=cleanError(e);state.reconnectAt=Date.now()+15000;return}state.ws=ws;
 ws.onopen=()=>{if(gen===state.gen)delete state.errors.ws};
 ws.onmessage=e=>{
 if(gen!==state.gen||state.ws!==ws)return;
 try{
  const envelope=JSON.parse(e.data),msg=envelope.data||envelope,received=Date.now(),serverNow=received+state.clockOffset;
  if(msg.s!=="BTCUSDC"||!isnum(msg.E)||Math.abs(serverNow-msg.E)>30000)return;
  if(msg.e==="trade"){
   const t={id:+msg.t,price:+msg.p,qty:+msg.q,time:+msg.T,maker:msg.m===true};
   if(!Number.isSafeInteger(t.id)||!isnum(t.price)||t.price<=0||!isnum(t.qty)||t.qty<=0||!isnum(t.time)||Math.abs(serverNow-t.time)>30000||t.id<=state.lastTradeId)return;
   state.lastTradeId=t.id;state.lastTradeTime=t.time;state.lastTradeEvent=msg.E;state.lastTradeReceived=received;state.tradeLag=Math.max(0,Math.round(serverNow-msg.E));
   state.trades.push(t);if(state.trades.length>4000)state.trades.splice(0,state.trades.length-4000);
   if(E.tradeCanUpdateQuote(t.id,state.klineTradeId)){setQuote(t.price,t.time);$("lastTick").title="Czas wykonania transakcji Binance"}
   scheduleDraw();return;
  }
  const k=msg.k;if(k?.s!=="BTCUSDC"||k.i!==interval||msg.E<state.lastKlineEvent)return;
  const b=E.fromWS(k,step),last=state.bars.at(-1);
  if(last&&(b.t>last.t+step||b.t===last.t+step&&!last.closed)){if(!state.requesting)loadBars(gen,true);return}
  if(!last){if(!state.requesting)loadBars(gen,true);return}
  if(b.t<last.t||last.t===b.t&&last.closed&&!b.closed)return;
  const alreadyClosed=state.bars.find(x=>x.t===b.t)?.closed;
  state.bars=E.merge(state.bars,b,step);state.lastEvent=received;state.lastKlineEvent=msg.E;state.lastKlineReceived=received;state.klineLag=Math.max(0,Math.round(serverNow-msg.E));
  state.klineTradeId=Number.isSafeInteger(k.L)&&k.L>=0?k.L:null;
  if(state.klineTradeId!==null)state.trades=state.trades.filter(t=>t.id>state.klineTradeId);
  else state.trades=[];
  if(!state.lastTradeTime||state.klineTradeId===null||state.lastTradeId<state.klineTradeId){
   setQuote(b.c,msg.E);$("lastTick").title="Czas komunikatu oficjalnej świecy (nie czas transakcji)";
  }else if(state.lastTradeId===state.klineTradeId){
   setQuote(b.c,state.lastTradeTime);$("lastTick").title="Czas wykonania transakcji Binance";
  }
  setFeed("live");
  if(b.closed&&!alreadyClosed){if(interval===signalState.interval)acceptSignalBar(b,msg.E,received);recalc()}
  else{derive();scheduleDraw();renderSide()}
 }catch(e2){state.errors.ws=cleanError(e2)}
 };
 ws.onerror=()=>{if(gen===state.gen)state.errors.ws="Połączenie WebSocket niedostępne"};
 ws.onclose=()=>{if(gen!==state.gen||state.ws!==ws)return;state.ws=null;state.reconnectAt=Date.now()+15000;if(state.feed==="live")setFeed(state.bars.length?"snapshot":"offline","Strumień rozłączony — ponawianie");if(!state.requesting)loadBars(gen)};
}
function start(interval){state.gen++;stopWS();state.interval=interval;state.bars=[];state.calc={points:[],signals:[],latest:null};state.selected=null;hideTooltip();state.offset=0;state.window=100;state.hover=null;state.requesting=false;state.reconnectAt=0;state.lastAttempt=0;state.lastEvent=0;state.lastKlineEvent=0;state.lastKlineReceived=0;state.lastTradeEvent=0;state.lastTradeReceived=0;state.lastTradeTime=0;state.lastTradeId=-1;state.klineTradeId=null;state.trades=[];state.tradeLag=null;state.klineLag=null;state.source="Binance BTC/USDC";setFeed("connecting");drawNav();if(!snapshot(interval)){scheduleDraw();renderSide();renderSignalList()}loadBars(state.gen,true)}
function restoreObserved(){try{const rows=JSON.parse(localStorage.getItem("BTCUSDC-live-signals-v1")||"[]");for(const [k,s] of rows.slice(-500)){if(typeof k==="string"&&["live-ema-breakout-v1","selective-trend-v2","adaptive-v3","regime-v4.0"].includes(s?.model)&&Array.isArray(s.reasons)&&["BUY","SELL","EXIT"].includes(s.side)&&[s.t,s.confirmed,s.price,s.stop,s.target,s.observed].every(isnum))state.observed.set(k,s)}}catch{}}
function recordObserved(interval,s,eventTime,received){const key=interval+":"+s.id;if(state.observed.has(key))return;const c=state.context,stamp=Date.parse(c?.utc),event=c?.calendar?.items?.find(i=>Date.parse(i.utc)>s.confirmed);const upcoming=event&&isnum(stamp)&&stamp<=s.confirmed&&s.confirmed-stamp<7200000?{title:event.title,utc:event.utc,source:event.source}:null;state.observed.set(key,{...s,observed:received,exchangeEvent:eventTime,upcoming});while(state.observed.size>500)state.observed.delete(state.observed.keys().next().value);try{localStorage.setItem("BTCUSDC-live-signals-v1",JSON.stringify([...state.observed]))}catch{}}
function origin(s){if(s.model==="regime-v4.0")return "Rekonstrukcja V4 (osobny test LIVE w Historii)";return state.observed.has(signalState.interval+":"+s.id)?"Zaobserwowany live (ta przeglądarka)":"Rekonstrukcja z historii"}
function allSignals(){return sourceCalc().signals||[]}
function visible(){const end=Math.max(0,state.bars.length-state.offset),start=Math.max(0,end-state.window);const bars=state.bars.slice(start,end);if(end===state.bars.length&&bars.length&&state.feed==="live"){const result=E.tradeOverlay(bars.at(-1),state.klineTradeId,state.trades);bars[bars.length-1]=result.bar;state.overlayCount=result.applied;state.overlayGap=result.gap}else{state.overlayCount=0;state.overlayGap=false}return {start,end,bars}}
function scheduleDraw(){if(state.renderPending)return;state.renderPending=true;requestAnimationFrame(()=>{state.renderPending=false;drawChart()})}
let geom=null;
function chartSize(){const r=$("chart").getBoundingClientRect();return {w:Math.max(300,Math.round(r.width||800)),h:Math.max(300,Math.round(r.height||500))}}
function markerStatus(bars){const signals=allSignals(),shown=signals.filter(s=>E.projectSignal(s,bars,E.intervals[state.interval]));const n=signals.filter(s=>s.side==="BUY").length,m=signals.filter(s=>s.side==="SELL").length,x=signals.filter(s=>s.side==="EXIT").length;const p=$("markerStatus");if(!state.bars.length)p.textContent="Oczekiwanie na świece";else if(!signals.length)p.textContent="WAIT · "+signalState.interval+" · "+signalState.status+" · brak sygnałów w dostępnej historii";else p.textContent="Źródło "+signalState.interval+" · "+signalState.status+" · BUY "+n+" · SELL "+m+" · EXIT "+x+" · na wykresie "+($("toggleSignals").checked?shown.length:0)+"/"+signals.length+(!$("toggleSignals").checked?" (ukryte przełącznikiem)":"");$("lastSignal").disabled=!signals.length;}
function jumpLastSignal(){const s=allSignals().at(-1);if(!s)return;const projection=E.projectSignal(s,state.bars,E.intervals[state.interval]);if(!projection){openSignal(s);return}const j=projection.index;$("toggleSignals").checked=true;const end=Math.min(state.bars.length,j+1+Math.floor(state.window/3));state.offset=Math.max(0,Math.min(state.bars.length-state.window,state.bars.length-end));state.hover=null;hideTooltip();scheduleDraw()}
function drawChart(){const root=$("chart");root.replaceChildren();if($("terminal").hidden)return;const {w,h}=chartSize();root.setAttribute("viewBox","0 0 "+w+" "+h);const v=visible(),bars=v.bars;markerStatus(bars);const L=13,R=w>500?88:69,T=12,B=30,vol=$("toggleVolume").checked?Math.round(h*.16):0,priceBottom=h-B-vol-(vol?8:0),pw=w-L-R,ph=priceBottom-T;
 if(!bars.length){root.append(svg("text",{x:w/2,y:h/2,"text-anchor":"middle",fill:"#a3a3a3","font-size":13},"Oczekiwanie na rzeczywiste świece "+state.interval));geom=null;$("ohlc").textContent="O — H — L — C —";return}
 const a=state.calc.points.slice(v.start,v.end),vals=bars.flatMap(b=>[b.h,b.l]);if($("toggleEMA").checked)for(const p of a)for(const k of ["fast","slow","long"])if(isnum(p[k]))vals.push(p[k]);const low=Math.min(...vals),high=Math.max(...vals),pad=Math.max((high-low)*.12,high*.0008),min=low-pad,max=high+pad,span=max-min||1,dx=pw/(bars.length+(state.offset===0?3:0)),X=i=>L+(i+.5)*dx,Y=p=>T+(max-p)/span*ph;geom={w,h,L,R,T,priceBottom,pw,ph,min,max,dx,bars,start:v.start,X,Y};
 const defs=svg("defs"),clip=svg("clipPath",{id:"plotClip"});clip.append(svg("rect",{x:L,y:T,width:pw,height:ph}));defs.append(clip);root.append(defs);
 for(let i=0;i<6;i++){const y=T+ph*i/5;root.append(svg("line",{x1:L,x2:w-R,y1:y,y2:y,stroke:"#233031"}),svg("text",{x:w-R+6,y:y+4,fill:"#8f8f98","font-size":11},fmt(max-span*i/5,span<10?2:span<100?1:0)))}
 const ticks=Math.min(w<500?3:6,bars.length);for(let i=0;i<ticks;i++){const j=Math.round(i*(bars.length-1)/Math.max(1,ticks-1)),b=bars[j],x=X(j);const label=new Date(b.t).toLocaleString("pl-PL",state.interval==="1d"||state.interval==="4h"?{timeZone:TZ,day:"2-digit",month:"2-digit"}:state.interval==="1h"||state.interval==="30m"?{timeZone:TZ,day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}:{timeZone:TZ,hour:"2-digit",minute:"2-digit"});root.append(svg("line",{x1:x,x2:x,y1:T,y2:h-B,stroke:"#182728"}),svg("text",{x:Math.min(w-R-4,Math.max(L+4,x)),y:h-9,"text-anchor":i===0?"start":i===ticks-1?"end":"middle",fill:"#8f8f98","font-size":11},label))}
 const layer=svg("g",{"clip-path":"url(#plotClip)"}),bw=Math.max(1,Math.min(16,dx*.70));bars.forEach((b,i)=>{const c=b.c>=b.o?"#00e676":"#ff303f",x=X(i),yo=Y(b.o),yc=Y(b.c);const g=svg("g",{"data-candle":b.t,"data-close":b.c,"data-open":b.o,"data-high":b.h,"data-low":b.l,"data-closed":b.closed});g.append(svg("line",{x1:x,x2:x,y1:Y(b.h),y2:Y(b.l),stroke:c,"stroke-width":1}),svg("rect",{x:x-bw/2,y:Math.min(yo,yc),width:bw,height:Math.max(1,Math.abs(yo-yc)),fill:c,stroke:c,"stroke-width":.8,opacity:b.closed?1:.9}));layer.append(g)});root.append(layer);
 if($("toggleEMA").checked){for(const [key,c] of [["fast","#10ba68"],["slow","#d847ff"],["long","#ff9c24"]]){let path="",started=false;for(let i=0;i<a.length;i++){if(!isnum(a[i][key])){started=false;continue}path+=(started?"L":"M")+X(i)+","+Y(a[i][key]);started=true}if(path)layer.append(svg("path",{d:path,stroke:c,"stroke-width":1.7,fill:"none",opacity:.95}))}}
 if(vol){const vmax=Math.max(1,...bars.map(b=>b.v)),bottom=h-B;root.append(svg("line",{x1:L,x2:w-R,y1:priceBottom+5,y2:priceBottom+5,stroke:"#292929"}));bars.forEach((b,i)=>root.append(svg("rect",{x:X(i)-bw/2,y:bottom-vol*b.v/vmax,width:bw,height:Math.max(.5,vol*b.v/vmax),fill:b.c>=b.o?"#00e676":"#ff303f",opacity:.38})))}
 const newest=state.bars.at(-1),price=state.price??newest.c;if(state.offset===0&&price>=min&&price<=max){const y=Y(price);root.append(svg("line",{x1:L,x2:w-R,y1:y,y2:y,stroke:"#777777","stroke-dasharray":"4 4",opacity:.8}),svg("rect",{x:w-R+1,y:y-10,width:R-3,height:20,rx:3,fill:newest.c>=newest.o?"#00e676":"#ff303f"}),svg("text",{x:w-R+5,y:y+4,fill:"#111","font-size":11,"font-weight":650},fmt(price,2)))}
 const plan=state.calc.active;
 if($("toggleSignals").checked&&plan&&state.offset===0){
 for(const [name,value,c] of [["OCHRONA",plan.trailing,"#e5b967"],[plan.model==="regime-v4.0"?"CEL":plan.model==="adaptive-v3"?"CEL 2,5R":"CEL 3R",plan.target,"#00e676"]]){
 if(value<min||value>max)continue;const y=Y(value);root.append(svg("line",{x1:L,x2:w-R,y1:y,y2:y,stroke:c,"stroke-width":1,"stroke-dasharray":"6 5",opacity:.7}),svg("text",{x:L+4,y:y-4,fill:c,"font-size":10},name+" "+fmt(value)));
 }}
 const sigs=allSignals(),placed=[];
 if($("toggleSignals").checked)for(const s of sigs){
  const projection=E.projectSignal(s,bars,E.intervals[state.interval]);if(!projection)continue;const j=projection.index;
  const buy=s.side==="BUY",x=Math.min(w-R-1,X(j)+(projection.fraction-.5)*dx),y=Y(s.price),c=s.side==="EXIT"?"#e5b967":buy?"#00e676":"#ff303f";
  // Candle time is represented by its whole slot. The right edge is the exact close boundary.
  const boxW=42,boxH=21;
  let bx=Math.max(L,Math.min(w-R-boxW,x-boxW/2));
  let by=Math.max(T+2,Math.min(priceBottom-boxH-2,y+(buy?12:-boxH-12)));
  for(let tries=0;tries<8&&placed.some(p=>bx<p.x+p.w&&bx+boxW>p.x&&by<p.y+p.h&&by+boxH>p.y);tries++){
   const shift=(tries%2===0?1:-1)*Math.ceil((tries+1)/2)*(boxH+3);
   by=Math.max(T+2,Math.min(priceBottom-boxH-2,y+(buy?12:-boxH-12)+shift));
  }
  placed.push({x:bx,y:by,w:boxW,h:boxH});
  const g=svg("g",{"data-marker":s.id,"data-signal-time":s.confirmed,"data-signal-price":s.price,role:"button",tabindex:0,"aria-label":s.side+" · "+dt(s.confirmed)+" · "+fmt(s.price)+" USDC","style":"cursor:pointer"});
  g.append(svg("line",{x1:x,x2:x,y1:y,y2:priceBottom,stroke:c,"stroke-width":.8,"stroke-dasharray":"3 4",opacity:.35}),
   svg("line",{x1:X(j),x2:x,y1:y,y2:y,stroke:c,"stroke-width":1.5}),
   svg("line",{x1:x,y1:y,x2:bx+boxW/2,y2:buy?by:by+boxH,stroke:c,"stroke-width":1}),
   svg("circle",{cx:x,cy:y,r:5,fill:"#000",stroke:c,"stroke-width":2.5,"data-signal-anchor":"source-close"}),
   svg("circle",{cx:x,cy:y,r:1.9,fill:c}),
   svg("rect",{x:bx,y:by,width:boxW,height:boxH,rx:5,fill:buy?"#07351d":s.side==="EXIT"?"#2d2415":"#43151b",stroke:c,"stroke-width":1.3}),
   svg("text",{x:bx+boxW/2,y:by+14,fill:c,"font-size":11,"font-weight":750,"text-anchor":"middle","pointer-events":"none"},s.side));
  g.addEventListener("pointerenter",()=>showTooltip(s,x,y));
  // Do not stop redrawing the current candle while a tooltip is visible.
  g.addEventListener("focus",()=>showTooltip(s,x,y));g.addEventListener("blur",hideTooltip);
  g.addEventListener("click",ev=>{ev.stopPropagation();openSignal(s)});
  g.addEventListener("keydown",ev=>{if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();openSignal(s)}});
  root.append(g)
 }
 if(state.hover!=null&&state.hover>=0&&state.hover<bars.length){const b=bars[state.hover],x=X(state.hover);root.append(svg("line",{id:"crosshair",x1:x,x2:x,y1:T,y2:h-B,stroke:"#71839b","stroke-dasharray":"3 3","pointer-events":"none"}));updateOHLC(b)}else updateOHLC(bars.at(-1));
 $("chartSource").textContent=state.source+" · "+state.interval+" · "+(state.feed==="snapshot"?"archiwum":"świece UTC");$("chartInfo").textContent=bars.length+" świec · "+(bars.at(-1).closed?"ostatnia zamknięta":"ostatnia w trakcie")+" · kółko: czas i cena sygnału · nie cena wykonania";
}
function updateOHLC(b){if(!b)return;const p=$("ohlc");p.replaceChildren();for(const [k,v] of [["O",b.o],["H",b.h],["L",b.l],["C",b.c],["V",b.v]]){const t=add(p,"span",k,"ohlc-item");add(t,"b",fmt(v,k==="V"?3:2)+(k==="V"?" BTC":""),k==="C"?(b.c>=b.o?"green":"red"):"")}add(p,"span",dt(b.t)+(b.closed?" · zamknięta":" · otwarta"),"ohlc-time");const legend=$("emaLegend");legend.replaceChildren();if($("toggleEMA").checked){const i=state.calc.points.find(x=>x.t===b.t);for(const [k,n,c] of [["fast",9,"#10ba68"],["slow",21,"#d847ff"],["long",50,"#ff9c24"]]){const x=add(legend,"span");const dot=add(x,"i");dot.style.background=c;x.append(document.createTextNode("EMA "+n+"  "+fmt(i?.[k])))}}}
function showTooltip(s,x,y){state.tooltipSignal=s.id;const t=$("chartTooltip");t.replaceChildren();add(t,"h3",s.side+" · "+fmt(s.price)+" USDC",tone(s.side));add(t,"small","Źródło "+signalState.interval+" · koniec świecy: "+dt(s.confirmed)+" · "+origin(s));add(t,"small","Cena odniesienia, nie wykonana transakcja.");if(isnum(s.exchangeEvent))add(t,"small","Giełda wysłała: "+dt(s.exchangeEvent)+" · "+(s.exchangeEvent%1000).toString().padStart(3,"0")+" ms");for(const reason of s.reasons)add(t,"p",reason);add(t,"p",s.invalidation,"muted");if(s.upcoming)add(t,"p","Najbliższy termin w kontekście sygnału: "+s.upcoming.title+" · "+dt(s.upcoming.utc),"gold");add(t,"p","Kliknij po poziomy i wynik testu.","muted");t.hidden=false;const wrap=$("chartWrap");t.style.left=Math.max(6,Math.min(x+12,wrap.clientWidth-t.offsetWidth-6))+"px";t.style.top=Math.max(6,Math.min(y+8,wrap.clientHeight-t.offsetHeight-6))+"px"}
function hideTooltip(){const was=state.tooltipSignal;state.tooltipSignal=null;$("chartTooltip").hidden=true;if(was)scheduleDraw()}
function resultFor(s){if(s.side==="EXIT")return s.reason; if(s.model==="selective-trend-v2"||s.model==="adaptive-v3"||s.model==="regime-v4.0"){const t=state.calc.trades?.find(x=>x.id===s.id);return t?.status||(state.calc.active?.id===s.id?"AKTYWNY":"NIEUSTALONY")}return E.outcome(s,sourceBars(),signalStep()).state}
function signalContent(p,s){add(p,"div",s.side+" · "+fmt(s.price)+" USDC","number "+tone(s.side));add(p,"small","Źródło "+signalState.interval+" · "+origin(s));if(s.side==="EXIT")metric(p,"Zamknięty kierunek",s.entrySide==="BUY"?"LONG":"SHORT");metric(p,"Otwarcie świecy",dt(s.t));metric(p,"Koniec świecy (czas odniesienia)",dt(s.confirmed));metric(p,"Cena odniesienia (zamknięcie)",fmt(s.price)+" USDC");if(isnum(s.exchangeEvent))metric(p,"Komunikat giełdy",new Date(s.exchangeEvent).toLocaleString("pl-PL",{timeZone:TZ,fractionalSecondDigits:3,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}));if(isnum(s.observed))metric(p,"Odebrano w przeglądarce",new Date(s.observed).toLocaleString("pl-PL",{timeZone:TZ,fractionalSecondDigits:3,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}));add(p,"h3",s.side==="EXIT"?"Dlaczego algorytm zamknął plan?":"Dlaczego algorytm wskazał ten kierunek?");const list=add(p,"ul");for(const r of s.reasons)add(list,"li",r);metric(p,"Poziom ryzyka (modelowy)",fmt(s.stop)+" USDC");metric(p,s.model==="regime-v4.0"?"Cel modelowy":s.model==="adaptive-v3"?"Cel modelowy (2,5R)":s.model==="selective-trend-v2"?"Cel modelowy (3R)":"Cel modelowy (2R)",fmt(s.target)+" USDC");metric(p,"Status planu",resultFor(s));if(s.side==="EXIT")metric(p,"Zmiana ceny odniesienia",fmt(s.referenceR)+"R");const fill=E.performance(sourceCalc(),sourceBars(),signalStep()).fills.find(x=>x.id===s.id||x.exitId===s.id);if(fill){metric(p,"Modelowe wejście (następne otwarcie)",fmt(fill.entry));metric(p,"Modelowe wyjście (następne otwarcie)",fmt(fill.exit));metric(p,"Wynik netto symulacji",fmt(fill.net)+" USDC",fill.net>=0?"green":"red");}add(p,"h3","Co może zmienić ten sygnał?");add(p,"p",s.invalidation);if(s.upcoming){add(p,"p","Najbliższy termin znany przy obserwacji: "+s.upcoming.title+" · "+dt(s.upcoming.utc));link(p,s.upcoming.source)}add(p,"p","Nagłe dane makro, płynność i wiadomości mogą zmienić warunki. Nie przypisujemy dzisiejszych wydarzeń do dawnych sygnałów.","muted");add(p,"small","Model: "+s.model+". Sygnał po zamknięciu świecy; cena zamknięcia nie jest gwarantowaną ceną wejścia.")}
function openSignal(s){hideTooltip();state.selected=s;$("dialogTitle").textContent="Szczegóły sygnału "+s.side;$("dialogBody").replaceChildren();signalContent($("dialogBody"),s);$("dialog").hidden=false;$("closeDialog").focus()}
function closeSignal(){$("dialog").hidden=true}
function meter(p,k,value,cls,min,max,labels){const g=add(p,"div",null,"metric-stack");metric(g,k,cls==="flow"?pct(value):fmt(value,1),cls==="flow"?(value>0?"green":value<0?"red":""):"");const bar=add(g,"div",null,"meter "+cls);if(isnum(value)){const marker=add(bar,"span",null,"meter-marker");marker.style.left=Math.max(0,Math.min(100,(value-min)/(max-min)*100))+"%"}const row=add(g,"div",null,"meter-labels");for(const label of labels)add(row,"span",label)}

function renderGlassVisuals(){
 const q=$("quoteSpark"),g=$("marketGauge");if(!q||!g)return;
 const vals=state.bars.filter(b=>b.closed).slice(-32).map(b=>b.c);q.replaceChildren();
 if(vals.length>1){const lo=Math.min(...vals),hi=Math.max(...vals),X=i=>4+132*i/(vals.length-1),Y=y=>44-36*(y-lo)/(hi-lo||1),color=vals.at(-1)>=vals[0]?"#00e676":"#ff303f",r=svg("svg",{viewBox:"0 0 140 48",role:"img","aria-label":"Cena ostatnich "+vals.length+" zamkniętych świec"}),points=vals.map((y,i)=>X(i)+","+Y(y)).join(" ");r.append(svg("polygon",{points:"4,47 "+points+" 136,47",fill:color,opacity:.12}),svg("polyline",{points,stroke:color,fill:"none","stroke-width":1.8,"stroke-linejoin":"round"}));q.append(r)}
 const a=state.calc.latest;g.replaceChildren();if(!isnum(a?.rsi)){add(g,"small","RSI · oczekiwanie na dane");return}
 const val=Math.max(0,Math.min(100,a.rsi)),r=svg("svg",{viewBox:"0 0 160 94",role:"img","aria-label":"RSI "+fmt(val,1)+" na 100, nie prawdopodobieństwo"});
 const pos=v=>[80+60*Math.cos(Math.PI+Math.PI*v/100),76+60*Math.sin(Math.PI+Math.PI*v/100)];
 for(const [from,to,color] of [[0,30,"#ff303f"],[30,70,"#e5b967"],[70,100,"#00e676"]]){const x=pos(from),y=pos(to);r.append(svg("path",{d:"M"+x.join(",")+" A60 60 0 0 1 "+y.join(","),fill:"none",stroke:color,"stroke-width":9,opacity:.8}))}
 const n=pos(val);r.append(svg("line",{x1:80,y1:76,x2:n[0],y2:n[1],stroke:"#f5f5f5","stroke-width":2.5,"stroke-linecap":"round"}),svg("circle",{cx:80,cy:76,r:4,fill:"#fff"}));g.append(r);const d=add(g,"div");add(d,"small","RSI · momentum");add(d,"strong",fmt(val,1));add(d,"small",val>=70?"Wykupienie":val<=30?"Wyprzedanie":"Zakres neutralny");
}
function renderEventDeck(){
 const p=$("eventDeck");if(!p)return;p.replaceChildren();const news=(state.context?.news?.items||[]).slice(0,4),calendar=(state.context?.calendar?.items||[]).filter(x=>Date.parse(x.utc)>Date.now()).slice(0,3);
 for(const [e,kind] of [...news.map(x=>[x,"NEWS"]),...calendar.map(x=>[x,"MACRO"])]){const f=eventView(e),b=add(p,"button",null,"glass-event "+(f.base.includes("spadku")?"negative":f.base.includes("wzrostu")?"positive":"amber-event"));b.type="button";add(b,"small",kind+" · "+dt(e.published||e.utc));add(b,"strong",e.title);add(b,"span",f.base+" · pewność "+f.confidence);b.onclick=()=>{$("tabs").children[kind==="NEWS"?3:4].click()}}
 if(!p.children.length)add(p,"p","Brak aktualnych publikacji w dostępnych danych.","muted");
}

function renderSide(){renderGlassVisuals();renderPerformance();const a=state.calc.latest,p=$("indicators");p.replaceChildren();$("bias").textContent=a?.trend||"BRAK DANYCH";$("bias").className="bias "+tone(a?.trend);$("biasDetail").textContent=state.interval+" · ostatnia zamknięta świeca · "+(a?.ready?"warunki techniczne":"wymaga 60 kolejnych świec");if(a){meter(p,"RSI 14",a.rsi,"rsi",0,100,["0","30","70","100"]);metric(p,"Wolumen względny",isnum(a.relative)?fmt(a.relative)+"×":"—");metric(p,"Wsparcie",fmt(a.support));metric(p,"Opór",fmt(a.resistance));meter(p,"Agresywny przepływ",a.flow,"flow",-100,100,["Sprzedaż","0","Kupno"])}
 const s=allSignals().at(-1),d=$("signalDetail");d.replaceChildren();const plan=state.calc.active;if($("strategyMode").value!=="legacy"){const fresh=signalState.status==="LIVE"||signalState.status==="REST";$("signalTag").textContent=fresh?(plan?"AKTYWNY":"WAIT"):"ARCHIWUM";$("signalTag").className="tag";if(plan){add(d,"h3",plan.side==="BUY"?"LONG · model":"SHORT · model",tone(plan.side));metric(d,"Cena odniesienia",fmt(plan.price));metric(d,"Ochrona na zamknięciu",fmt(plan.trailing),"gold");metric(d,plan.model==="regime-v4.0"?"Cel modelowy":plan.model==="adaptive-v3"?"Cel 2,5R":"Cel 3R",fmt(plan.target));metric(d,"Zmiana na ostatnim zamknięciu",fmt(plan.lastR)+"R");add(d,"small","Eksperyment — brak potwierdzonej rentowności. To nie Twoja rzeczywista pozycja ani zlecenie.");const b=add(d,"button","Uzasadnienie wejścia");b.onclick=()=>openSignal(plan)}else{add(d,"h3","WSTRZYMAJ SIĘ");add(d,"small","Model eksperymentalny · nie wymuszamy sygnałów.");for(const why of (state.calc.lastDecision||[]).slice(0,3))add(d,"p",why,"muted");if((state.calc.lastDecision||[]).length>3){const more=add(d,"button","Wszystkie warunki ↗");more.onclick=()=>$("tabs").children[1].click()}if(s){add(d,"small","Ostatnia decyzja: "+s.side+" · "+dt(s.confirmed));const b=add(d,"button","Szczegóły ostatniej decyzji");b.onclick=()=>openSignal(s)}}return}$("signalTag").textContent=s?s.side:"WAIT";$("signalTag").className="tag "+tone(s?.side);if(s){add(d,"h3",s.side,tone(s.side));add(d,"small",dt(s.confirmed)+" · "+origin(s));const wave=add(d,"div",null,"signal-wave");const history=sourceBars().filter(b=>b.closed&&b.end+1<=s.confirmed).slice(-24).map(b=>b.c);if(history.length>1){const lo=Math.min(...history),hi=Math.max(...history),pts=history.map((v,i)=>(i*240/(history.length-1))+","+(48-40*(v-lo)/(hi-lo||1))).join(" "),color=s.side==="BUY"?"#00ef79":"#ff3547",r=svg("svg",{viewBox:"0 0 240 52",role:"img","aria-label":"Cena przed sygnałem"});r.append(svg("polygon",{points:"0,52 "+pts+" 240,52",fill:color,opacity:.18}),svg("polyline",{points:pts,stroke:color,fill:"none","stroke-width":2}));wave.append(r)}metric(d,"Cena odniesienia",fmt(s.price));metric(d,"Cel modelowy",fmt(s.target),"green");metric(d,"Poziom ryzyka",fmt(s.stop),"red");add(d,"small","V1 · bez automatycznego EXIT");const b=add(d,"button","Pełne uzasadnienie");b.onclick=()=>openSignal(s)}else{add(d,"h3","WSTRZYMAJ SIĘ");empty(d,"Brak sygnału spełniającego reguły trendu, RSI i wolumenu w dostępnych świecach.")}
}
function tableSignals(p,limit=60){const signals=allSignals().slice(-limit).reverse();if(!signals.length){empty(p,"Brak sygnałów w dostępnych, zweryfikowanych świecach.");return}const table=add(p,"table",null,"signal-table"),thead=add(table,"thead"),hr=add(thead,"tr");for(const k of ["Czas","Sygnał","Kurs USDC","Powód","Status"])add(hr,"th",k);const tbody=add(table,"tbody");for(const s of signals){const tr=add(tbody,"tr");tr.dataset.signal=s.id;tr.tabIndex=0;tr.addEventListener("click",()=>openSignal(s));tr.addEventListener("keydown",e=>{if(e.key==="Enter")openSignal(s)});add(tr,"td",dt(s.confirmed));const c=add(tr,"td");add(c,"span",s.side,"side-badge "+tone(s.side));add(tr,"td",fmt(s.price));add(tr,"td",s.trigger,"signal-reason");const result=resultFor(s);add(tr,"td",result,result==="TP"?"green":result==="STOP"||result==="SL"?"red":"");add(tr.lastChild,"small",origin(s).startsWith("Zaobserwowany")?"LIVE":"Historia","signal-sub")}}
function renderSignalList(){$("signalList").replaceChildren();tableSignals($("signalList"),15);$("signalCount").textContent=allSignals().length+" · źródło "+signalState.interval}
function nextEvent(){return state.context?.calendar?.items?.filter(x=>Date.parse(x.utc)>Date.now()).sort((a,b)=>Date.parse(a.utc)-Date.parse(b.utc))[0]}
function duration(ms){const s=Math.max(0,Math.ceil(ms/1000));return [Math.floor(s/86400),Math.floor(s/3600)%24,Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,"0")).join(":")}
function renderEvent(){renderEventDeck();const p=$("nextEvent"),v=nextEvent();p.replaceChildren();if(!v){empty(p,"Brak potwierdzonego terminu w dostępnych danych");return}add(p,"h3",v.title);add(p,"div",duration(Date.parse(v.utc)-Date.now()),"countdown").id="eventTimer";add(p,"small",dt(v.utc)+(v.tentative?" · termin wstępny":""));eventForecast(p,v,true);link(p,v.source)}
function title(p,t){add(p,"h3",t)}

function deskBlock(p,name,sub){const b=add(p,"section",null,"desk-block"),h=add(b,"div",null,"desk-head");add(h,"h3",name);if(sub)add(h,"small",sub);return add(b,"div",null,"desk-body")}
function deskKpis(p,items){const g=add(p,"div",null,"desk-kpis");for(const [k,v,detail,cl] of items){const c=add(g,"div",null,"desk-kpi");add(c,"small",k);add(c,"strong",v,cl||"");if(detail)add(c,"p",detail)}return g}
function deskRow(p,name,detail,value,cl){const r=add(p,"div",null,"desk-row"),l=add(r,"div");add(l,"h3",name);if(detail)add(l,"small",detail);if(value!=null)add(r,"strong",value,cl||"");return r}
function disclosure(p,label,fn){const d=add(p,"details",null,"desk-details");add(d,"summary",label);const b=add(d,"div");fn(b);return d}
function external(p,label,url){if(typeof url!=="string"||!url.startsWith("https://"))return;const x=add(p,"a",label);x.href=url;x.target="_blank";x.rel="noopener noreferrer";return x}
function researchLink(p){const r=add(p,"section",null,"research-link"),l=add(r,"div");add(l,"h3","Research Lab");add(l,"small","500 wariantów · 24h · cel +10% netto / 30 dni");external(r,"Otwórz badania ↗","https://github.com/Virtuo777/BTCUSDC/actions/runs/50487640400")}

function eventView(e){
 const s=(e.title||"").toLowerCase(),cat=e.category||"";
 let up,down,base="Reakcja mieszana",confidence="Niska",why="Brak danych o niespodziance względem oczekiwań.";
 if(/cpi|ppi|inflac|inflation|consumer price|producer price|pce|personal consumption/.test(s)){
 up="Inflacja poniżej oczekiwań → możliwy wzrost BTC";down="Inflacja powyżej oczekiwań → możliwy spadek BTC";why="Kanał stóp procentowych i dolara.";
 }else if(/fomc|fed |rate cut|rate hike|interest rate|monetary policy|federal funds/.test(s)){
 up="Łagodniejsza polityka niż oczekiwano → możliwy wzrost";down="Bardziej restrykcyjna polityka → możliwy spadek";why="Liczy się zaskoczenie decyzją i komunikatem.";
 }else if(/payroll|nfp|employment|jobless|rynek pracy|unemployment|gdp|pkb/.test(s)){
 up="Łagodniejsze dane bez obaw o recesję → możliwy wzrost";down="Silne dane podnoszące oczekiwania stóp lub obawy o recesję → możliwy spadek";why="Reakcja zależy od stóp i apetytu na ryzyko.";
 }else if(/outflow|hack|exploit|bankruptcy|ban on|sanction|tariff/.test(s)){
 base="Ryzyko spadku";up="Ograniczony wpływ lub szybkie rozwiązanie → odbicie";down="Potwierdzony odpływ kapitału lub eskalacja → presja spadkowa";why="Hipoteza na podstawie tematu nagłówka; treść wymaga weryfikacji.";
 }else if(/inflow|etf approval|rate cut|adoption/.test(s)){
 base="Potencjał wzrostu";up="Potwierdzenie napływu kapitału → wsparcie BTC";down="Rozczarowanie skalą lub realizacja zysków → spadek";why="Hipoteza tematyczna; nie znamy skali ani wyceny w cenie.";
 }else{
 up="Informacja poprawia płynność lub popyt → wzrost";down="Informacja pogarsza płynność lub popyt → spadek";
 }
 return {base,confidence,up,down,why};
}
function eventForecast(p,e,compact=false){const f=eventView(e),b=add(p,"div",null,"forecast-box");const h=add(b,"div",null,"forecast-head");add(h,"strong",f.base,f.base.includes("spadku")?"red":f.base.includes("wzrostu")?"green":"gold");add(h,"small","Pewność: "+f.confidence);if(!compact){const g=add(b,"div",null,"forecast-scenarios");for(const [label,body,cl] of [["↑ Scenariusz wzrostowy",f.up,"green"],["↓ Scenariusz spadkowy",f.down,"red"]]){const x=add(g,"div");add(x,"small",label,cl);add(x,"p",body)}add(b,"small",f.why)}else add(b,"small",f.why)}
function donut(p,items,label){
 const total=items.reduce((n,x)=>n+x[1],0),wrap=add(p,"div",null,"visual-donut"),r=svg("svg",{viewBox:"0 0 120 120",role:"img","aria-label":label+": "+items.map(x=>x[0]+" "+x[1]).join(", ")});r.append(svg("circle",{cx:60,cy:60,r:44,fill:"none",stroke:"#252525","stroke-width":13}));let offset=0;const len=2*Math.PI*44;
 if(total)for(const [name,n,color] of items){if(n>0){const c=svg("circle",{cx:60,cy:60,r:44,fill:"none",stroke:color,"stroke-width":13,"stroke-dasharray":(len*n/total)+" "+len,"stroke-dashoffset":-offset,transform:"rotate(-90 60 60)"});c.append(svg("title",{},name+": "+n));r.append(c);offset+=len*n/total}}
 r.append(svg("text",{x:60,y:58,"text-anchor":"middle",fill:"#fff","font-size":23,"font-weight":700},String(total)),svg("text",{x:60,y:73,"text-anchor":"middle",fill:"#999","font-size":8},label));wrap.append(r);const l=add(wrap,"div",null,"visual-legend");for(const [name,n,color] of items){const row=add(l,"div"),dot=add(row,"i");dot.style.background=color;add(row,"span",name);add(row,"strong",String(n)+(total?" · "+fmt(100*n/total,0)+"%":""))}
}
function signalDonut(p){const s=allSignals();donut(p,[["BUY",s.filter(x=>x.side==="BUY").length,"#00e676"],["SELL",s.filter(x=>x.side==="SELL").length,"#ff303f"],["EXIT",s.filter(x=>x.side==="EXIT").length,"#e5b967"]],"sygnały")}
function signalBars(p){const s=allSignals(),map=new Map();for(const x of s){const day=new Date(x.confirmed).toLocaleDateString("pl-PL",{timeZone:TZ,day:"2-digit",month:"2-digit"});const n=map.get(day)||[0,0,0];n[x.side==="BUY"?0:x.side==="SELL"?1:2]++;map.set(day,n)}const days=[...map].slice(-10);if(!days.length){empty(p,"Brak sygnałów");return}const max=Math.max(1,...days.map(([,n])=>n.reduce((a,b)=>a+b,0))),r=svg("svg",{viewBox:"0 0 420 150",class:"stat-svg",role:"img","aria-label":"Liczba sygnałów według dni z sygnałami"});for(let i=0;i<4;i++){const y=12+i*110/3;r.append(svg("line",{x1:12,x2:408,y1:y,y2:y,stroke:"#272727"}))}days.forEach(([d,n],i)=>{const slot=396/days.length,x=12+i*slot+slot*.2,width=slot*.6;let y=122;n.forEach((v,j)=>{const ht=110*v/max;y-=ht;const q=svg("rect",{x,y,width,height:ht,fill:["#00e676","#ff303f","#e5b967"][j]});q.append(svg("title",{},d+" · "+["BUY","SELL","EXIT"][j]+": "+v));r.append(q)});r.append(svg("text",{x:x+width/2,y:138,"text-anchor":"middle",fill:"#aaa","font-size":9},d))});p.append(r);add(p,"small","Dni z sygnałami · do 10 ostatnich")}

function pageSignals(p){
 const s=allSignals(),c=sourceCalc(),v=E.performance(c,sourceBars(),signalStep());
 deskKpis(p,[["Wejścia",s.filter(x=>x.side!=="EXIT").length,"Źródło "+signalState.interval],["Wyjścia",s.filter(x=>x.side==="EXIT").length],["Plan",c.active?(c.active.side==="BUY"?"LONG":"SHORT"):"WAIT","Model eksperymentalny",tone(c.active?.side)],["Wynik netto",v.net===null?"—":pct(v.net),"Symulacja po kosztach",v.net>0?"green":v.net<0?"red":""]]);
 const visuals=add(p,"div",null,"desk-grid");signalDonut(deskBlock(visuals,"Rozkład decyzji"));signalBars(deskBlock(visuals,"Aktywność w czasie"));const b=deskBlock(p,"Decyzje modelu",s.length+" zdarzeń");const scroll=add(b,"div",null,"table-scroll");scroll.style.maxHeight="540px";tableSignals(scroll,s.length||1);
 disclosure(p,"Dlaczego model czeka? / warunki decyzji",x=>{for(const why of c.lastDecision||[])deskRow(x,why,null,null);if(!c.lastDecision?.length)empty(x,"Brak rozstrzygnięcia")});
 disclosure(p,"Zapis lokalnych obserwacji LIVE",x=>{const model={adaptive:"adaptive-v3",regime:"regime-v4.0",selective:"selective-trend-v2",legacy:"live-ema-breakout-v1"}[sourceMode()];const rows=[...state.observed].reverse().filter(([k,v])=>k.startsWith(signalState.interval+":")&&v.model===model);for(const [,v] of rows){const r=deskRow(x,v.side,dt(v.confirmed),fmt(v.price),tone(v.side));const b=add(r,"button","Szczegóły");b.onclick=()=>openSignal(v)}if(!rows.length)empty(x,"Brak zapisanych obserwacji tego modelu")});
}
function pageAnalysis(p){
 const a=state.calc.latest,book=state.context?.context?.orderbook;
 deskKpis(p,[["Trend "+state.interval,a?.trend||"—","EMA 9 / 21 / 50",tone(a?.trend)],["RSI",fmt(a?.rsi,1),"14 świec"],["Wolumen",isnum(a?.relative)?fmt(a.relative)+"×":"—","Względem średniej"],["ATR",fmt(a?.atr),"Zmienność w USDC"]]);
 const g=add(p,"div",null,"desk-grid"),technical=deskBlock(g,"Poziomy i impet","Wykres "+state.interval);
 deskRow(technical,"Wsparcie",null,fmt(a?.support));deskRow(technical,"Opór",null,fmt(a?.resistance));deskRow(technical,"EMA 50",null,fmt(a?.long));meter(technical,"RSI",a?.rsi,"rsi",0,100,["0","30","70","100"]);meter(technical,"Przepływ transakcji",a?.flow,"flow",-100,100,["Sprzedaż","0","Kupno"]);
 const liquid=deskBlock(g,"Płynność","Ostatnia migawka serwera");deskRow(liquid,"Spread",null,pct(book?.spread_pct));deskRow(liquid,"Przewaga arkusza",book?.coverage_01pct?"Zakres ±0,1%":"Brak pełnego pokrycia",book?.coverage_01pct?pct(book.imbalance_pct):"—");deskRow(liquid,"Kraken",null,fmt(state.context?.kraken?.price));add(liquid,"p","Migawka "+dt(book?.utc)+" · nie bieżący arkusz LIVE.","desk-note");
 const structure=deskBlock(p,"Struktura rynku","Dostępne interwały");const st=state.context?.indicators?.structure||{};for(const [k,v] of Object.entries(st))deskRow(structure,k,"RSI "+fmt(v.rsi14,1)+" · ADX "+fmt(v.adx14,1),v.structure||"—");if(!Object.keys(st).length)empty(structure,"Brak danych struktury");
 disclosure(p,"Prognozy modelu godzinowego — eksperymentalne",x=>{for(const [k,v] of Object.entries(state.context?.forecasts||{})){const r=deskRow(x,k,pct(v.low_pct)+" do "+pct(v.high_pct),v.direction||"—",tone(v.direction));if(v.reason)r.title=v.reason}add(x,"p","Brak gwarancji; odrębny model V11.","desk-note")});
}
function pageNews(p){
 const n=state.context?.news,items=[...(n?.items||[])].sort((a,b)=>Date.parse(b.published)-Date.parse(a.published));
 const g=add(p,"div",null,"desk-grid"),b=deskBlock(g,"Ostatnie publikacje",items.length+" dostępnych"),m=deskBlock(g,"Makroekonomia","Ostatnie odczyty");
 const list=add(b,"div",null,"news-list");for(const i of items){const r=add(list,"article",null,"news-item"),meta=add(r,"div",null,"news-meta");add(meta,"span",i.category||"Rynek");add(meta,"span",i.source||"");add(meta,"span",dt(i.published));const h=add(r,"h3");if(!external(h,i.title||"Publikacja",i.url))h.textContent=i.title||"Publikacja";const d=add(r,"details");add(d,"summary","Kontekst i znaczenie");add(d,"p",i.mechanism||"Wpływ niezweryfikowany");add(d,"p","Ważność tematu: "+(i.importance??"—")+"/10 (heurystyka).");eventForecast(r,i)}
 if(!items.length)empty(b,"Brak aktualnych publikacji w dostępnych źródłach");if(Object.keys(n?.errors||{}).length)add(b,"p","Część źródeł niedostępna.","desk-note");
 for(const v of Object.values(state.context?.macro?.items||{})){const r=deskRow(m,v.name,v.date+" · zmiana "+fmt(v.change),fmt(v.value));external(r.firstChild,"Źródło ↗",v.source)}if(!Object.keys(state.context?.macro?.items||{}).length)empty(m,"Brak odczytów");
 add(m,"p","Odczyty dzienne lub okresowe; nie są cenami LIVE ani automatyczną prognozą BTC.","desk-note");
}
function pageCalendar(p){
 const next=nextEvent(),items=(state.context?.calendar?.items||[]).filter(x=>Date.parse(x.utc)>Date.now()).sort((a,b)=>Date.parse(a.utc)-Date.parse(b.utc));
 if(next){const hero=add(p,"section",null,"event-hero"),l=add(hero,"div");add(l,"small","NAJBLIŻSZE WYDARZENIE");add(l,"h3",next.title);add(l,"p",dt(next.utc)+(next.tentative?" · termin wstępny":""),"muted");const r=add(hero,"div");add(r,"div",duration(Date.parse(next.utc)-Date.now()),"countdown").id="calendarTimer";external(r,"Harmonogram ↗",next.source)}
 const b=deskBlock(p,"Harmonogram","Czas Warszawa / CET–CEST"),days=new Map();for(const i of items){const k=new Date(i.utc).toLocaleDateString("pl-PL",{timeZone:TZ,day:"numeric",month:"short",year:"numeric"});if(!days.has(k))days.set(k,[]);days.get(k).push(i)}
 for(const [k,rows] of days){const d=add(b,"section",null,"timeline-day"),date=add(d,"div",k,"timeline-date");add(date,"small",new Date(rows[0].utc).toLocaleDateString("pl-PL",{timeZone:TZ,weekday:"long"}));const list=add(d,"div");for(const i of rows){const r=add(list,"div",null,"timeline-item");add(r,"div",new Date(i.utc).toLocaleTimeString("pl-PL",{timeZone:TZ,hour:"2-digit",minute:"2-digit"}),"timeline-time");const l=add(r,"div");add(l,"h3",i.title);add(l,"small",i.tentative?"Termin wstępny":"Termin z harmonogramu");eventForecast(l,i);external(l,"Źródło ↗",i.source)}}
 if(!items.length)empty(b,"Brak dostępnych terminów");if(state.context?.calendar?.error)add(b,"p","Kalendarz częściowy; niektóre źródła zastępcze.","desk-note");
}
function equityChart(p,v){
 if(!v.fills.length){empty(p,"Brak rozliczonych planów — wykres pojawi się po rozliczeniu.");return}
 const vals=[100,...v.fills.map(x=>x.equity)],lo=Math.min(...vals),hi=Math.max(...vals),pad=Math.max((hi-lo)*.12,.1),min=lo-pad,max=hi+pad,X=i=>12+576*i/(vals.length-1),Y=y=>12+158*(max-y)/(max-min);
 const root=svg("svg",{viewBox:"0 0 600 190",class:"equity-svg",role:"img","aria-label":"Krzywa zamkniętego kapitału symulacji"});
 for(let i=0;i<4;i++){const y=12+i*158/3;root.append(svg("line",{x1:12,x2:588,y1:y,y2:y,stroke:"#272727"}))}
 root.append(svg("line",{x1:12,x2:588,y1:Y(100),y2:Y(100),stroke:"#777","stroke-dasharray":"4 4"}));
 const color=vals.at(-1)>=100?"#00e676":"#ff303f";root.append(svg("polyline",{points:vals.map((y,i)=>X(i)+","+Y(y)).join(" "),fill:"none",stroke:color,"stroke-width":2.5,"stroke-linejoin":"round"}));p.append(root);const l=add(p,"div",null,"desk-chart-labels");add(l,"span","Start 100 USDC");add(l,"span",v.settled+" rozliczeń");add(l,"span","Koniec "+fmt(vals.at(-1))+" USDC");
}
function frozenDiagnostics(p){title(p,"Cel badawczy: +10% netto / 30 dni");empty(p,"Cel nieosiągnięty. Bramka: +10% netto, 10–20 wejść dziennie, ≥300 rozliczeń, PF ≥1,20, obsunięcie zamknięte ≤10 USDC na każde 100 USDC startu. Wszystkie bieżące modele są eksperymentalne.");title(p,"Walidacja modeli · 30 dni · 5m");const g=add(p,"div",null,"cards");for(const [name,n,rate,net,pf] of [["V3",55,21.8181818,-13.42527456,.39185977],["V4",45,28.88888889,-8.71791967,.47959441]]){const c=card(g,name+" · NIEZALICZONY",fmt(net)+" USDC",n+" wejść · trafność "+fmt(rate,2)+"% · PF "+fmt(pf,2));c.querySelector(".number")?.classList.add("red")}card(g,"V5 · NIEZALICZONY","—","0 wejść · brak dostatecznej przewagi nad kosztami");card(g,"V6 · NIEZALICZONY","—","0 wejść w dwóch okresach: 20.09–19.11.2026 UTC");card(g,"V7 · NIEZALICZONY","—","0 wejść w dwóch okresach: 22.07–20.09.2026 UTC");card(g,"V8 · BADANIA","—","48 z góry zdefiniowanych wariantów. Test końcowy tylko po przejściu bramki rozwojowej.");empty(p,"19.11–19.12.2026 UTC · 8640 świec testowych oraz 1000 rozgrzewających · 100 USDC, 1×, założone koszty 0,10% + 0,05% na stronę. Test techniczny bez pełnego archiwum makro. Żaden model nie wykazał rentowności; to eksperymenty, nie zatwierdzona strategia.");const x=add(p,"a","Log testu GitHub ↗");x.href="https://github.com/Virtuo777/BTCUSDC/actions/runs/50421937099";x.target="_blank";x.rel="noopener noreferrer"}
function pageHistory(p){
 const v=E.performance(sourceCalc(),sourceBars(),signalStep()),legacy=sourceMode()==="legacy";
 deskKpis(p,[["Wynik netto",v.net===null?"—":pct(v.net),"Start 100 USDC",v.net>0?"green":v.net<0?"red":""],["Trafność netto",v.winRate===null?"—":fmt(v.winRate,1)+"%",v.settled+" rozliczeń"],["Zysk / strata",v.wins+" / "+v.losses,"Liczba planów"],["Obsunięcie",v.drawdown===null?"—":fmt(v.drawdown)+"%", "Kapitał zamknięty"]]);
 const g=add(p,"div",null,"desk-grid"),curve=deskBlock(g,"Kapitał modelowy","Rekonstrukcja · "+signalState.interval);equityChart(curve,v);const stats=deskBlock(g,"Jakość planów","Po kosztach");deskRow(stats,"Profit factor",null,fmt(v.profitFactor));deskRow(stats,"Prowizje",null,fmt(v.fees)+" USDC");deskRow(stats,"Średni czas",null,v.settled?fmt(v.fills.reduce((n,x)=>n+(x.exitTime-x.entryTime)/60000,0)/v.settled,0)+" min":"—");deskRow(stats,"Nierozliczone",null,String(v.pending+v.missing+(v.active?1:0)));add(stats,"p","Symulacja 1×. Prowizja 0,10% i poślizg 0,05% na stronę. Nie wynik rachunku.","desk-note");if(legacy)empty(stats,"V1 nie posiada cyklu EXIT.");
 const statsGrid=add(p,"div",null,"desk-grid");signalDonut(deskBlock(statsGrid,"Rozkład sygnałów"));donut(deskBlock(statsGrid,"Wyniki rozliczonych planów"),[["Zysk",v.wins,"#00e676"],["Strata",v.losses,"#ff303f"],["Neutralne",v.breakeven,"#999"]],"plany");researchLink(p);const t=deskBlock(p,"Zakończone plany",v.settled+" rozliczonych");if(!v.fills.length)empty(t,"Brak rozliczonych planów");else for(const f of v.fills.slice().reverse()){const r=deskRow(t,f.side+" · "+dt(f.entryTime),"Wyjście "+dt(f.exitTime), (f.net>=0?"+":"")+fmt(f.net)+" USDC",f.net>=0?"green":"red");const s=allSignals().find(x=>x.id===f.exitId);if(s){const b=add(r,"button","EXIT");b.onclick=()=>openSignal(s)}}
 disclosure(p,"Osobny rejestr przyszłych decyzji LIVE · V4 / 5m",x=>{if(window.ForwardAudit)window.ForwardAudit.render(x);else empty(x,"Brak rejestru")});
 disclosure(p,"Wyniki walidacji modeli V3–V8 i cel +10%",frozenDiagnostics);
 disclosure(p,"Pełny rejestr decyzji BUY / SELL / EXIT",x=>{const s=add(x,"div",null,"table-scroll");tableSignals(s,allSignals().length||1)});
}

function pageSources(p){const g=add(p,"div",null,"cards");card(g,"Live Binance",state.feed==="live"?"WebSocket":state.feed==="rest"?"REST":state.feed==="snapshot"?"Archiwum":"Brak połączenia",state.errors.feed?friendlyStatus(state.errors.feed):"");card(g,"Świece "+state.interval,state.bars.length,!state.bars.length?"Brak danych":contiguous(state.bars,E.intervals[state.interval])?"Bez luk w dostępnej serii":"Niepełna seria");card(g,"Ostatnia oficjalna świeca",state.lastKlineEvent?dt(state.lastKlineEvent):"—","Opóźnienie zdarzenia (szac.) "+(isnum(state.klineLag)?state.klineLag+" ms":"—"));card(g,"Ostatnia transakcja",state.lastTradeTime?dt(state.lastTradeTime):"—","Opóźnienie zdarzenia (szac.) "+(isnum(state.tradeLag)?state.tradeLag+" ms":"—"));card(g,"Synchronizacja",state.overlayGap?"Oczekuje na oficjalne OHLC":"Oficjalne OHLC + kolejne transakcje","Transakcje nakładamy tylko przy zgodnej sekwencji ID; bez interpolacji.");card(g,"Kontekst serwera",dt(state.context?.utc));card(g,"Kraken",state.context?.kraken?"Notowanie dostępne":"Brak notowania","Godzinowy niezależny kontekst");card(g,"Google Sheets",state.context?.sheets?.status?.startsWith("Błąd")?"Synchronizacja niedostępna":state.context?.sheets?.status||"Nieskonfigurowane");card(g,"ECO",isnum(state.context?.eco?.cached)?state.context.eco.cached+" z cache":"—","Godzinowy backend");title(p,"Dostępność źródeł");const labels={feed:"Rynek",context:"Kontekst",ticker:"Statystyki 24H",ws:"Strumień transakcji"};const entries=[...Object.entries(state.errors).map(([k,v])=>[labels[k]||k,v]),...Object.entries(state.context?.derivatives?.errors||{}).map(([k,v])=>["Instrumenty pochodne · "+k,v]),...Object.entries(state.context?.macro?.errors||{}).map(([k,v])=>["Makro · "+k,v]),...Object.entries(state.context?.news?.errors||{}).map(([k,v])=>["Wiadomości · "+k,v]),...Object.entries(state.context?.calendar?.errors||{}).map(([k,v])=>["Kalendarz · "+k,v])];if(entries.length)sourceRows(p,entries);else empty(p,"Brak zgłoszonych problemów w dostępnych danych.");empty(p,"Live działa w otwartej przeglądarce. Po ponownym wejściu świece i historyczne znaczniki są odbudowywane z giełdy; rzeczywiście zaobserwowane sygnały zapisujemy lokalnie w tej przeglądarce (do 500). GitHub nadal aktualizuje makro, rejestr V11 i publikuje stronę co godzinę; nie jest całodobowym serwerem WebSocket. Nie korzystamy z kluczy transakcyjnych.")}
function renderPage(){if(state.tab===0)return;const p=$("panel"),opened=[...p.querySelectorAll("details.desk-details")].filter(x=>x.open).map(x=>x.firstChild.textContent);p.replaceChildren();$("pageTitle").textContent=nav[state.tab];$("pageKicker").textContent=["","DECISION LOG","MARKET STRUCTURE","MARKET DRIVERS","ECONOMIC CALENDAR","PERFORMANCE","DATA HEALTH"][state.tab];$("pageIntro").textContent=["","Wspólny rejestr decyzji niezależnie od interwału wykresu.","Trend, poziomy i płynność w jednym miejscu.","Publikacje i scenariusze wpływu na BTC · ocena jakościowa, nie skalibrowane prawdopodobieństwo.","Nadchodzące publikacje ekonomiczne. Wszystkie godziny w czasie lokalnym Warszawy.","Osobno: rekonstrukcja, rzeczywiste obserwacje i badania.","Dostępność, świeżość i ograniczenia danych."][state.tab];$("contextStamp").textContent="Kontekst "+dt(state.context?.utc);[null,pageSignals,pageAnalysis,pageNews,pageCalendar,pageHistory,pageSources][state.tab](p);for(const d of p.querySelectorAll("details.desk-details"))if(opened.includes(d.firstChild.textContent))d.open=true}
function clocks(){const now=Date.now();const feed=$("feedDetail");if(feed){const kAge=state.lastKlineReceived?fmt((now-state.lastKlineReceived)/1000,1)+" s":"—",tAge=state.lastTradeReceived?fmt((now-state.lastTradeReceived)/1000,1)+" s":"—";feed.textContent="Świeca: "+kAge+" temu · transakcja: "+tAge+" temu · opóźnienie WS: "+(isnum(state.tradeLag)?state.tradeLag+" ms":isnum(state.klineLag)?state.klineLag+" ms":"—")+(state.overlayGap?" · synchronizacja OHLC":"");}$("clock").textContent=tm(now)+" CET/CEST";const next=Math.floor((now-2400000)/3600000)*3600000+6000000; $("contextTime").textContent=(state.errors.context?"Zachowany kontekst: ":"Kontekst: ")+dt(state.context?.completed_utc||state.context?.utc)+" · kolejny planowany "+tm(next);const ev=nextEvent();for(const id of ["eventTimer","calendarTimer"]){const e=$(id);if(e)e.textContent=ev?duration(Date.parse(ev.utc)-now):"—"}if($("eventTimer")&&!ev)renderEvent();if((state.feed==="live"||state.feed==="rest")&&now-state.lastEvent>(state.feed==="live"?8000:25000))setFeed(state.bars.length?"snapshot":"offline","Brak nowych danych w wymaganym czasie");if(state.ws?.readyState===WebSocket.OPEN&&now-state.lastEvent>15000&&state.lastEvent){stopWS();state.reconnectAt=now+1000}if(state.feed!=="live"&&!state.requesting&&now-state.lastAttempt>12000&&now>=state.reconnectAt)loadBars(state.gen);if(!state.ws&&now>=state.reconnectAt)connect(state.gen)}
$("chart").addEventListener("pointermove",e=>{if(!geom)return;const r=$("chart").getBoundingClientRect(),x=(e.clientX-r.left)*geom.w/r.width;if(state.drag){const diff=Math.round((e.clientX-state.drag.x)/geom.dx);state.offset=Math.max(0,Math.min(Math.max(0,state.bars.length-state.window),state.drag.offset+diff));state.hover=null;scheduleDraw();return}const mark=e.target.closest?.("[data-marker]");if(mark){const s=allSignals().find(x=>x.id===mark.dataset.marker);if(s&&state.tooltipSignal!==s.id)showTooltip(s,x,(e.clientY-r.top)*geom.h/r.height);return}if(state.tooltipSignal)hideTooltip();state.hover=Math.max(0,Math.min(geom.bars.length-1,Math.floor((x-geom.L)/geom.dx)));updateOHLC(geom.bars[state.hover]);const line=$("crosshair");if(line){const xx=geom.X(state.hover);line.setAttribute("x1",xx);line.setAttribute("x2",xx)}else scheduleDraw()});
$("chart").addEventListener("pointerdown",e=>{if(e.pointerType==="mouse"&&!e.target.closest?.("[data-marker]")){state.drag={x:e.clientX,offset:state.offset};$("chart").setPointerCapture(e.pointerId)}});
$("chart").addEventListener("pointerup",()=>state.drag=null);$("chart").addEventListener("pointercancel",()=>state.drag=null);$("chart").addEventListener("pointerleave",()=>{state.hover=null;hideTooltip();scheduleDraw()});
function zoom(delta){state.window=Math.max(25,Math.min(350,state.window+delta));state.offset=Math.min(state.offset,Math.max(0,state.bars.length-state.window));state.hover=null;scheduleDraw()}
$("chart").addEventListener("wheel",e=>{e.preventDefault();zoom(e.deltaY>0?15:-15)},{passive:false});
$("lastSignal").onclick=jumpLastSignal;$("zoomIn").onclick=()=>zoom(-20);$("zoomOut").onclick=()=>zoom(20);$("resetView").onclick=()=>{state.offset=0;state.window=100;scheduleDraw()};$("expand").onclick=()=>{$("terminal").classList.toggle("expanded");scheduleDraw()};$("refresh").onclick=()=>{start(state.interval);ticker();context()};$("closeDialog").onclick=closeSignal;$("dialog").onclick=e=>{if(e.target===$("dialog"))closeSignal()};document.addEventListener("keydown",e=>{if(e.key==="Escape")closeSignal()});for(const id of ["toggleEMA","toggleSignals","toggleVolume"])$(id).onchange=scheduleDraw;
new ResizeObserver(scheduleDraw).observe($("chartWrap"));document.addEventListener("visibilitychange",()=>{if(!document.hidden){if(state.ws?.readyState!==WebSocket.OPEN)start(state.interval);else loadBars(state.gen,false);ticker();context();clocks()}});
$("strategyMode").onchange=()=>{hideTooltip();state.offset=0;sourceChanged();if(state.tab!==0)renderPage()};$("signalInterval").onchange=()=>{hideTooltip();startSignalSource($("signalInterval").value)};restoreContext();restoreObserved();drawNav();for(const b of document.querySelectorAll("[data-jump]"))b.onclick=()=>$("tabs").children[Number(b.dataset.jump)].click();$("allEvents").onclick=()=>$("tabs").children[4].click();startSignalSource($("signalInterval").value);context();ticker();start(state.interval);setInterval(tickSignalSource,10000);setInterval(clocks,1000);setInterval(ticker,30000);setInterval(depthSnapshot,30000);depthSnapshot();setInterval(context,60000);
