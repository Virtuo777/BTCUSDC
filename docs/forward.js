/* Forward-only audit: no replayed entry is allowed into the live ledger.
   Runs in an open browser on 5m, independently of chart selection. */
(function(){
"use strict";
const E=window.BTCSignal,step=300000,KEY="BTCUSDC-forward-regime-v4.0",API="https://data-api.binance.vision/api/v3/";
let lastTradeId=-1,db={version:"regime-v4.0",started:Date.now(),last:null,active:null,lastExit:null,rows:[],pending:null,gaps:0,checks:0},bars=[],ws=null,busy=false,ready=false,storageOK=true,lastMsg=0,offset=0,feed="Łączenie",lastReasons=[];
try{const old=JSON.parse(localStorage.getItem(KEY)||"null");if(old?.version===db.version&&Array.isArray(old.rows)&&Number.isFinite(old.started))db=old}catch{storageOK=false}
function save(){try{localStorage.setItem(KEY,JSON.stringify(db));storageOK=true}catch{storageOK=false}}
function refreshAudit(){try{renderPerformance();if(state.tab===5)renderPage()}catch{}}
const get=async p=>{const r=await fetch(API+p,{cache:"no-store",signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("Źródło niedostępne");return r.json()};
function ctx(){try{return typeof contextArchive!=="undefined"?contextArchive:[]}catch{return []}}
function event(s){return {id:s.id,side:s.side,t:s.t,confirmed:s.confirmed,price:s.price,observed:Date.now(),reasons:s.reasons,setup:s.setup,reason:s.reason,model:s.model}}
function append(s){if(db.rows.some(x=>x.id===s.id))return;db.rows.push(s);save();refreshAudit()}
function markGap(b){if(db.last!==null&&b.t>db.last+step){db.gaps++;if(db.active||db.pending){append({id:"gap:"+b.t,side:"GAP",confirmed:b.t,observed:Date.now(),entryId:db.active?.id||db.pending?.entryId});db.active=null;db.pending=null;db.lastExit=b.t}save()}}
function decision(b){
 if(!ready||!storageOK||!b.closed||b.t<= (db.last??-Infinity))return;
 const now=Date.now()+offset;markGap(b);
 // Never publish historical catch-up decisions as live.
 if(now-(b.end+1)>15000||now<b.end+1-1000){db.last=b.t;save();refreshAudit();return}
 const closed=bars.filter(x=>x.closed&&x.t<=b.t);
 const calc=E.regime(closed,step,{onlyLast:true,seed:{active:db.active,lastExit:db.lastExit??-Infinity},context:ctx(),requireContextAfter:db.started});
 db.last=b.t;db.checks++;lastReasons=calc.lastDecision;db.active=calc.active;db.lastExit=Number.isFinite(calc.lastExit)?calc.lastExit:null;
 for(const s of calc.signals){
  if(db.rows.some(x=>x.id===s.id))continue;
  append({...event(s),entryId:s.entryId||s.id,risk:s.risk});
  // Fill only on a real subsequent transaction received after the decision.
  if(db.pending){append({id:"unfilled:"+db.pending.id,side:"UNFILLED",entryId:db.pending.entryId,confirmed:s.confirmed,observed:Date.now()});db.pending=null}
  db.pending={id:s.id,side:s.side,entryId:s.entryId||s.id,after:now,deadline:now+30000};
 }
 save();refreshAudit();
}
function trade(m){
 const id=+m.t;if(!Number.isSafeInteger(id)||id<=lastTradeId)return;lastTradeId=id;
 if(!db.pending||!Number.isFinite(+m.T)||+m.T<=db.pending.after)return;
 const q=db.pending;if(+m.T>q.deadline){append({id:"unfilled:"+q.id,side:"UNFILLED",entryId:q.entryId,confirmed:q.after,observed:Date.now()});db.pending=null;save();return}
 const price=+m.p;if(!(price>0&&Number.isFinite(price)))return;
 append({id:"fill:"+q.id,side:"FILL",decisionId:q.id,entryId:q.entryId,confirmed:+m.T,price,observed:Date.now(),direction:q.side});db.pending=null;save()
}
async function bootstrap(){
 if(busy)return;busy=true;ready=false;
 try{const t=Date.now(),clock=await get("time");offset=clock.serverTime-(t+Date.now())/2;
 if(!Number.isFinite(offset)||Math.abs(offset)>300000)throw Error("Zegar");
 const raw=await get("klines?symbol=BTCUSDC&interval=5m&limit=1000"),now=Date.now()+offset;
 bars=raw.map(x=>E.fromREST(x,step,now));
 if(bars.length<100||bars.some((b,i)=>i&&b.t!==bars[i-1].t+step)||now-bars.at(-1).t>step+30000)throw Error("Historia");
 const latest=bars.filter(x=>x.closed).at(-1);if(!latest)throw Error("Brak zamkniętych świec");
 if(db.last!==null&&latest.t>db.last){db.gaps+=Math.round((latest.t-db.last)/step);if(db.active||db.pending){append({id:"gap:"+latest.t,side:"GAP",confirmed:latest.t,observed:Date.now(),entryId:db.active?.id||db.pending?.entryId});db.active=null;db.pending=null;db.lastExit=latest.t}}
 db.last=latest.t;save();ready=true;feed="Gotowy · oczekuje na zamknięcie";connect()
 }catch{feed="Dane chwilowo niedostępne"}finally{busy=false}
}
function connect(){if(ws||!ready)return;const w=new WebSocket("wss://data-stream.binance.vision/stream?streams=btcusdc@kline_5m/btcusdc@trade");ws=w;w.onopen=()=>{lastMsg=Date.now();feed="Połączono · 5m";refreshAudit()};w.onmessage=e=>{if(ws!==w)return;try{const m=JSON.parse(e.data).data;if(m?.s!=="BTCUSDC"||!Number.isFinite(m.E)||Math.abs(Date.now()+offset-m.E)>30000)return;lastMsg=Date.now();if(m.e==="trade"){trade(m);return}if(m.k?.i!=="5m"||m.k.s!=="BTCUSDC")return;const b=E.fromWS(m.k,step);if(b.t<bars.at(-1).t)return;bars=E.merge(bars,b,step);if(b.closed)decision(b)}catch{feed="Ponowna synchronizacja";ready=false;w.close()}};w.onclose=()=>{if(ws===w){ws=null;ready=false;feed="Ponawianie połączenia"}};w.onerror=()=>w.close()}
function stats(){let eq=100,w=0,l=0,z=0,peak=100,dd=0;const fills=new Map(db.rows.filter(x=>x.side==="FILL").map(x=>[x.decisionId,x])),entries=new Map(db.rows.filter(x=>x.side==="BUY"||x.side==="SELL").map(x=>[x.id,x])),unresolved=new Set();for(const x of db.rows.filter(x=>x.side==="GAP"||x.side==="UNFILLED"))if(x.entryId)unresolved.add(x.entryId);
 for(const x of db.rows.filter(x=>x.side==="EXIT")){const s=entries.get(x.entryId),a=fills.get(x.entryId),b=fills.get(x.id);if(!s||!a||!b||unresolved.has(x.entryId)||eq<=0){unresolved.add(x.entryId);continue}const dir=s.side==="BUY"?1:-1,entry=a.price*(1+dir*.0005),exit=b.price*(1-dir*.0005),qty=eq/entry,net=dir*qty*(exit-entry)-.001*qty*(entry+exit);eq+=net;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq);if(net>1e-8)w++;else if(net< -1e-8)l++;else z++}
 return {w,l,z,settled:w+l+z,net:eq-100,dd,unresolved:unresolved.size,open:!!db.active||!!db.pending,entries:entries.size}
}
function render(p,compact=false){const box=add(p,"section",null,"forward-summary"),v=stats();add(box,"h3","Test przyszłości LIVE · V4 / 5m");add(box,"small",feed+" · od "+dt(db.started)+" · "+db.checks+" sprawdzonych zamknięć · przerwy: "+db.gaps);const g=add(box,"div",null,"performance-grid");for(const [k,n] of [["Trafność netto",v.settled?fmt(100*v.w/v.settled,1)+"%":"—"],["Wynik netto",v.settled?fmt(v.net)+" USDC":"—"],["Zyskowne / stratne",v.w+" / "+v.l],["Wejścia",v.entries],["Przerwane / otwarte",v.unresolved+" / "+(v.open?1:0)],["Obsunięcie zamknięte",v.settled?fmt(v.dd)+" USDC":"—"]]){const c=add(g,"div",null,"performance-cell");add(c,"small",k);add(c,"strong",n,k==="Wynik netto"?(v.net>0?"green":v.net<0?"red":""):"")}
 empty(box,"Osobny rejestr tej przeglądarki; symulacja 100 USDC, 1×, pierwsza odebrana transakcja po decyzji, prowizja 0,10% i poślizg 0,05% na stronę. Nie są to realne zlecenia. Przerwy nie są liczone jako sukcesy.");
 if(!storageOK)empty(box,"Nie udało się zapisać lokalnego rejestru. Wyniki mogą zniknąć po zamknięciu.");
 if(!compact){empty(box,"Ostatnia decyzja: "+(lastReasons.join(" · ")||"oczekiwanie"));const scroll=add(box,"div",null,"table-scroll"),table=add(scroll,"table"),hr=add(add(table,"thead"),"tr");for(const x of ["Czas obserwacji","Decyzja","Cena odniesienia"])add(hr,"th",x);const tb=add(table,"tbody");for(const x of db.rows.slice().reverse()){const tr=add(tb,"tr");add(tr,"td",dt(x.observed));add(tr,"td",x.side,tone(x.side));add(tr,"td",fmt(x.price))}}
}
window.ForwardAudit={render,stats,events:()=>db.rows.filter(x=>["BUY","SELL","EXIT"].includes(x.side)),active:()=>db.active,started:()=>db.started};refreshAudit();
if(typeof WebSocket!=="undefined"){bootstrap();setInterval(()=>{if(ws&&Date.now()-lastMsg>20000&&lastMsg)ws.close();if(!ws&&!busy)bootstrap();if(db.pending&&Date.now()+offset>db.pending.deadline){append({id:"unfilled:"+db.pending.id,side:"UNFILLED",entryId:db.pending.entryId,confirmed:db.pending.after,observed:Date.now()});db.pending=null;save()}},10000)}
})();