const ranges=["1H","24H","7D","30D","1R"],tabs=["Prognoza","Sygnał","Wydarzenia","Kalendarz","Zmiany","Historia","Wiarygodność danych"];let data,range="24H",tab=0;
const el=id=>document.getElementById(id),fmt=n=>Number(n).toLocaleString("pl-PL",{maximumFractionDigits:2});
function buttons(id,items,active,select){el(id).replaceChildren(...items.map((name,i)=>{const b=document.createElement("button");b.textContent=name;b.className=active===i?"active":"";b.onclick=()=>select(i);return b}))}
function draw(){buttons("ranges",ranges,ranges.indexOf(range),i=>{range=ranges[i];draw()});const s=data.series[range];el("chart").replaceChildren();if(!s){el("change").textContent="Brak danych: "+(data.errors[range]||"");el("stats").textContent="";return}const p=s.points,t0=p[0][0],t1=p.at(-1)[0],span=s.high-s.low||1;const line=document.createElementNS("http://www.w3.org/2000/svg","polyline");line.setAttribute("points",p.map(([t,v])=>[10+580*(t-t0)/(t1-t0||1),10+180*(s.high-v)/span].join(",")).join(" "));line.setAttribute("fill","none");line.setAttribute("stroke",s.change>=0?"#22c55e":"#ef4444");line.setAttribute("stroke-width","2");el("chart").append(line);el("change").textContent=range+" · "+fmt(s.change)+"%";el("stats").textContent="MIN "+fmt(s.low)+" · MAX "+fmt(s.high)+" USDC · "+s.source+(s.partial?" · świeca częściowa":"")}
function panel(){buttons("tabs",tabs,tab,i=>{tab=i;panel()});const p=el("panel");p.replaceChildren();const h=document.createElement("h3");h.textContent=tabs[tab];p.append(h);const text=document.createElement("pre");text.textContent=tab===0?Object.entries(data.forecasts).map(([k,v])=>k+" · "+v.direction+(v.low_pct!=null?" · "+fmt(v.low_pct)+"% / "+fmt(v.high_pct)+"%":"")).join("\n"):tab===1?data.signal:tab===2?data.news_status:tab===3?data.calendar_status:tab===5?data.history_status:tab===6?JSON.stringify(data.errors,null,2):"Brak porównania";p.append(text)}
fetch("data.json",{cache:"no-store"}).then(r=>{if(!r.ok)throw Error(r.status);return r.json()}).then(d=>{data=d;el("date").textContent=new Date(d.utc).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"});const s=d.series["1H"];el("price").textContent=s?fmt(s.points.at(-1)[1])+" USDC":"—";draw();panel()}).catch(e=>{el("panel").textContent="Brak aktualnego raportu: "+e.message});

const footer=document.querySelector("main > small:last-child");
const status=document.createElement("div");
footer.before(status);
status.style.cssText="font-size:13px;color:#aaa;line-height:1.8;margin-top:12px";
function updateClock(){
 const now=Date.now(), hour=3600000, next=Math.floor((now-2400000)/hour)*hour+hour+2400000;
 const format=t=>new Date(t).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"});
 const seconds=Math.max(0,Math.ceil((next-now)/1000));
 status.textContent="";
 for(const line of ["Ostatnia aktualizacja: "+(data?format(data.utc):"—"),"Następna planowana aktualizacja: "+format(next),"Do planowanej aktualizacji: "+String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0"),...(data&&now-Date.parse(data.utc)>4500000?["Raport opóźniony — oczekiwanie na nowe dane"]:[])]){
 const div=document.createElement("div");div.textContent=line;status.append(div);
 }
}
updateClock();setInterval(updateClock,1000);
async function refreshReport(){
 try{const r=await fetch("data.json",{cache:"no-store"});if(!r.ok)return;const d=await r.json();if(!data||d.utc!==data.utc){data=d;el("date").textContent=new Date(d.utc).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"});const s=d.series["1H"];el("price").textContent=s?fmt(s.points.at(-1)[1])+" USDC":"—";draw();panel();updateClock()}}catch(e){}
}
setInterval(refreshReport,60000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden){refreshReport();updateClock()}});

const oldPanel=panel;
panel=function(){
 oldPanel();
 const p=el("panel");
 if(tab===0){
 p.querySelector("pre")?.remove();
 const grid=document.createElement("div");grid.style.cssText="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px";
 for(const [h,v] of Object.entries(data.forecasts)){
 const c=document.createElement("div");c.style.cssText="border:1px solid #404040;border-radius:8px;padding:12px";
 const color=v.direction==="WZROST"?"#22c55e":v.direction==="SPADEK"?"#ef4444":"#a3a3a3";
 for(const [str,col] of [[h,"white"],[v.direction,color],[v.low_pct==null?"—":fmt(v.low_pct)+"% / "+fmt(v.high_pct)+"%","white"],["Pewność: nieskalibrowana","#aaa"]]){
 const line=document.createElement("div");line.textContent=str;line.style.color=col;line.style.marginBottom="6px";c.append(line)}
 grid.append(c)}
 p.append(grid)
 }
 if(tab===5&&data.history){p.querySelector("pre")?.remove();for(const [h,v] of Object.entries(data.history.stats)){const row=document.createElement("p");row.textContent=h+" · "+(v.accuracy==null?"—":fmt(v.accuracy)+"%")+" · "+v.correct+"/"+v.settled+" · oczekuje: "+v.pending;p.append(row)}}
 if(tab===6){p.querySelector("pre")?.remove();const rows=["Binance: "+Object.keys(data.series).length+"/5 zakresów","Kraken: "+(data.kraken?"notowanie zweryfikowane":data.kraken_error||"brak danych"),...Object.entries(data.series).map(([h,s])=>h+" · "+s.points.length+" świec · "+s.source),...Object.entries(data.errors).map(([h,e])=>h+" · "+e),...(data.history?.errors||[])];for(const s of rows){const r=document.createElement("p");r.textContent=s;p.append(r)}}
};

const comparisonPanel=panel;
panel=function(){
 comparisonPanel();
 const p=el("panel");
 if(tab===4&&data.changes){
 p.querySelector("pre")?.remove();
 const prev=document.createElement("small");prev.textContent="Poprzedni raport: "+(data.changes.previous_utc?new Date(data.changes.previous_utc).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"}):"—");p.append(prev);
 const grid=document.createElement("div");grid.style.cssText="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px";
 for(const [h,v] of Object.entries(data.changes.forecasts)){const c=document.createElement("div");c.style.cssText="border:1px solid #404040;border-radius:8px;padding:12px";for(const t of [h,v.before+" → "+v.after,v.changed?"Zmiana kierunku":"Bez zmiany kierunku"]){const d=document.createElement("div");d.textContent=t;c.append(d)}grid.append(c)}p.append(grid)
 }
 if(tab===6&&data.source_check){const s=data.source_check;const r=document.createElement("p");r.textContent="Porównanie giełd: "+s.status+(s.difference_pct!=null?" · "+fmt(s.difference_pct)+"%":"");p.append(r);if(s.note){const n=document.createElement("small");n.textContent=s.note;p.append(n)}}
};

const priorPanel=panel;
panel=function(){
 priorPanel();
 const p=el("panel");
 function add(t,tag="p"){const e=document.createElement(tag);e.textContent=t;p.append(e);return e}
 function link(url){if(typeof url==="string"&&url.startsWith("https://")){const a=add("Źródło","a");a.href=url;a.target="_blank";a.rel="noopener noreferrer";a.style.color="#aaa"}}
 if(tab===1&&typeof data.signal==="object"){p.querySelector("pre")?.remove();add(data.signal.direction,"h3");add("100 USDC · 10× · symulacja");add(data.signal.reason);add("Wejście — · TP1 — · TP2 — · SL —");}
 if(tab===2&&data.news){p.querySelector("pre")?.remove();add(data.news.note,"small");for(const i of data.news.items){add(i.title,"h4");add(i.source+" · "+new Date(i.published).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"}),"small");add("Wpływ: "+i.direction);link(i.url)}if(!data.news.items.length)add("Brak zweryfikowanych publikacji w ostatnich 24H");for(const [s,e] of Object.entries(data.news.errors))add(s+": "+e,"small")}
 if(tab===3&&data.calendar){p.querySelector("pre")?.remove();const next=data.calendar.items.find(i=>Date.parse(i.utc)>Date.now());if(next){const timer=add("","h3");timer.id="eventCountdown";timer.dataset.utc=next.utc;timer.dataset.title=next.title;eventClock()}for(const i of data.calendar.items){add(i.title,"h4");add(new Date(i.utc).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"}));link(i.source)}if(data.calendar.error)add(data.calendar.error)}
};
function eventClock(){const e=el("eventCountdown");if(!e)return;let s=Math.max(0,Math.ceil((Date.parse(e.dataset.utc)-Date.now())/1000));if(!s){e.textContent="Termin wydarzenia minął — oczekiwanie na raport";return}const v=[Math.floor(s/86400),Math.floor(s/3600)%24,Math.floor(s/60)%60,s%60];e.textContent=e.dataset.title+" · "+v.map(n=>String(n).padStart(2,"0")).join(":")}
setInterval(eventClock,1000);
