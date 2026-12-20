"""Real Chromium tests: generated snapshot and controlled live feed/marker interactions."""
from pathlib import Path
from tempfile import TemporaryDirectory
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
import shutil,subprocess,re,json
def main():
    chrome=next((p for n in ("google-chrome","chromium","chromium-browser") if (p:=shutil.which(n))),None)
    if not chrome:raise RuntimeError("No Chrome on CI runner")
    with TemporaryDirectory() as tmp:
        docs=Path(tmp)/"docs";shutil.copytree("docs",docs)
        report=json.loads((docs/"data.json").read_text())
        data=json.dumps(report,ensure_ascii=True).replace("<","\\u003c")
        setup="""<script>
        window.__testReport=REPORT;
        window.__mode='offline';
        window.addEventListener('error',e=>{document.body.dataset.test='FAIL';document.body.dataset.reason=e.message||'browser error'});
        window.addEventListener('unhandledrejection',e=>{document.body.dataset.test='FAIL';document.body.dataset.reason=String(e.reason)});
        const step=60000, boundary=Math.floor(Date.now()/step)*step+step, server=boundary-1000, baseTime=boundary-81*step;
        function make(i,o,c,v=1){return [baseTime+i*step,o,Math.max(o,c)+.2,Math.min(o,c)-.2,c,v,baseTime+(i+1)*step-1,0,0,v*.6]}
        const fixture=Array.from({length:80},(_,i)=>{const b=100+Math.floor(i/2)*.08;return make(i,b,b+(i%2===0?.12:-.04))});
        const hi=Math.max(...fixture.slice(-20).map(x=>x[2]));
        const finalBar=make(80,fixture.at(-1)[4],hi+.05,3);
        fixture.push(finalBar);
        window.fetch=(url,opts)=>{
          url=String(url);
          if(url==='data.json')return Promise.resolve({ok:true,json:()=>Promise.resolve(window.__testReport)});
          if(window.__mode==='offline')return Promise.reject(new Error('CI external stream disabled'));
          if(url.includes('/time'))return Promise.resolve({ok:true,json:()=>Promise.resolve({serverTime:server})});
          if(url.includes('/klines'))return Promise.resolve({ok:true,json:()=>Promise.resolve(fixture)});
          if(url.includes('/depth'))return Promise.resolve({ok:true,json:()=>Promise.resolve({bids:[[100,2],[99,3]],asks:[[100.01,2],[101,3]]})});
          if(url.includes('/ticker/24hr'))return Promise.resolve({ok:true,json:()=>Promise.resolve({symbol:'BTCUSDC',lastPrice:finalBar[4],highPrice:110,lowPrice:90,volume:100,priceChangePercent:1,closeTime:Date.now()})});
          return Promise.reject(Error('unexpected URL'));
        };
        window.WebSocket=class {
          constructor(url){this.readyState=window.__mode==='live'?1:3;if(this.readyState===1)setTimeout(()=>{
            this.onopen?.();const r=finalBar;this.onmessage?.({data:JSON.stringify({s:'BTCUSDC',E:boundary+10,k:{s:'BTCUSDC',i:'1m',t:r[0],T:r[6],o:r[1],h:r[2],l:r[3],c:r[4],v:r[5],V:r[9],x:true}})});
          },100)}
          close(){this.readyState=3}
        };window.WebSocket.OPEN=1;
        </script>""".replace("REPORT",data)
        check="""<script>
        let stage='offline';
        const deadline=setTimeout(()=>{if(!document.body.dataset.test){document.body.dataset.test='FAIL';document.body.dataset.reason='timeout '+stage+' feed='+document.querySelector('#feedStatus').textContent+' status='+document.querySelector('#status').textContent+' bars='+(typeof state!=='undefined'?state.bars.length:'undefined')}},8000);
        const timer=setInterval(()=>{
          if(document.body.dataset.test==='FAIL'){clearInterval(timer);return}
          try{
            if(stage==='offline'){
              if(typeof state==='undefined'||!state.bars.length)return;
              drawChart();
              if(!document.querySelector('#chart [data-candle]'))throw Error('snapshot candles missing');if(state.interval!=='1h'||signalState.interval!=='5m')throw Error('reference display interval must not change signal source');
              if(document.querySelector('#strategyMode').value!=='legacy')throw Error('default V1 model not restored');
              if(!document.querySelector('#markerStatus').textContent)throw Error('marker state missing');if(!document.querySelector('#eventDeck')||!document.querySelector('#quoteSpark svg'))throw Error('glass terminal visuals missing');if(innerWidth<=650&&getComputedStyle(document.querySelector('.phone-nav')).position!=='fixed')throw Error('mobile bottom navigation missing');if(!document.querySelector('#signalStrength svg'))throw Error('signal ring missing');if(!document.querySelector('.nav-market')||!document.querySelector('.overview-details')||!document.querySelector('.shell > .topbar')||document.querySelectorAll('link[rel=stylesheet]').length!==1||!document.querySelector('link[href^="terminal.css"]'))throw Error('standalone frontend missing');const art=document.querySelector('.orbital-art img');if(!art||!art.complete||!art.naturalWidth)throw Error('reference illustration missing');if(innerWidth>1250){const event=document.querySelector('.event-deck').getBoundingClientRect();if(event.bottom>innerHeight+8)throw Error('event dock not fully visible '+event.bottom+' / '+innerHeight);const cards=[...document.querySelectorAll('.analysis-side section')].map(e=>e.getBoundingClientRect());if(getComputedStyle(document.querySelector('.terminal-grid')).display!=='grid'||cards.some(x=>x.width<200||Math.abs(x.x-cards[0].x)>2))throw Error('desktop right rail is not stacked');}if(innerWidth<=650){const price=document.querySelector('#price').getBoundingClientRect(),spark=document.querySelector('#quoteSpark').getBoundingClientRect();if(spark.width&&price.right>spark.left+2)throw Error('mobile quote overlaps sparkline');document.querySelector('#mobileSettings').click();document.querySelector('#chartSettings').click();if(!document.querySelector('#chartOptions').classList.contains('show-options'))throw Error('mobile chart settings missing');document.querySelector('#chartSettings').click();document.querySelector('#mobileSettings').click();const chart=document.querySelector('.chart-panel').getBoundingClientRect(),dock=document.querySelector('.phone-nav').getBoundingClientRect();if(chart.bottom>dock.top)throw Error('mobile chart obscured');}
              if(!window.ForwardAudit)throw Error('forward audit script missing');
              
              if(window.ForwardAudit.stats().entries!==0)throw Error('historical entries entered forward audit');
              if(!document.querySelector('#performanceStrip').textContent.includes('BUY')||!document.querySelector('#performanceStrip').textContent.includes('SELL'))throw Error('V1 signal counts missing');if(allSignals().some(s=>s.side==='EXIT'))throw Error('V1 must not generate EXIT');
              if(document.documentElement.scrollWidth>innerWidth+2)throw Error('horizontal page overflow '+innerWidth+' / '+document.documentElement.scrollWidth);
              if(!document.querySelector('#ohlc .ohlc-item')||!document.querySelector('#emaLegend span'))throw Error('structured chart readout missing');
              if(document.querySelectorAll('#tabs button').length!==7||document.querySelectorAll('#ranges button').length!==7)throw Error('navigation count');
              state.errors.ticker='HTTP 404';
              state.context.news=state.context.news||{};state.context.news.errors={test:'HTTP 404'};
              state.context.calendar=state.context.calendar||{items:[]};state.context.calendar.error='HTTP 403';
              for(let i=1;i<7;i++){
                document.querySelectorAll('#tabs button')[i].click();
                if(document.querySelector('#secondary').hidden||!document.querySelector('#panel').children.length)throw Error('empty view '+i);
                if(/HTTP (403|404|451|429)|Traceback|Failed to fetch/.test(document.querySelector('#panel').textContent))throw Error('raw technical error visible '+i);
                if(document.documentElement.scrollWidth>innerWidth+2)throw Error('view overflow '+i);
                if(i===2&&!document.querySelector('.desk-kpis'))throw Error('analysis redesign missing');
                if(i===3&&!document.querySelector('.news-list'))throw Error('news redesign missing');if(i===3&&state.context.news?.items?.length&&!document.querySelector('.forecast-box'))throw Error('news forecast missing');if(i===1&&!document.querySelector('.visual-donut'))throw Error('signal donut missing');
                if(i===4&&!document.querySelector('.desk-block'))throw Error('calendar redesign missing');if(i===4&&nextEvent()&&!document.querySelector('.forecast-box'))throw Error('calendar forecast missing');
                if(i===5&&(!document.querySelector('.research-link')||!document.querySelector('.forward-summary')))throw Error('history redesign missing');
              }
              document.querySelectorAll('#tabs button')[0].click();
              document.querySelector('#zoomIn').click();document.querySelector('#toggleEMA').click();
              if(!document.querySelector('#feedStatus').textContent.includes('ARCHIWALNE'))throw Error('snapshot mislabeled');
              document.querySelector('#strategyMode').value='legacy';document.querySelector('#signalInterval').value='1m';window.__mode='live';stage='live';startSignalSource('1m');start('1m');
            }else if(stage==='live'){
              if(state.feed!=='live'||!allSignals().length)return;
              drawChart();
              const marker=document.querySelector('#chart [data-marker]');
              if(!marker)throw Error('live marker missing');
              if(!['B','S'].includes(marker.textContent.trim()))throw Error('marker contains redundant price/time text');
              const signal=state.calc.signals.find(x=>x.id===marker.dataset.marker);
              if(+marker.dataset.signalTime!==signal.confirmed||+marker.dataset.signalPrice!==signal.price||!marker.querySelector('[data-signal-anchor]'))throw Error('exact signal anchor missing');
              const next=make(81,finalBar[4],finalBar[4],1);
              state.ws.onmessage({data:JSON.stringify({data:{s:'BTCUSDC',E:boundary+20,k:{s:'BTCUSDC',i:'1m',t:next[0],T:next[6],o:next[1],h:next[2],l:next[3],c:next[4],v:next[5],V:next[9],L:100,x:false}}})});
              state.ws.onmessage({data:JSON.stringify({data:{e:'trade',s:'BTCUSDC',E:boundary+25,t:101,p:next[4]+.5,q:.2,T:boundary+24,m:false}})});
              drawChart();
              if(Math.abs(+document.querySelector('#chart [data-candle]:last-child')?.dataset.close-(next[4]+.5))>1e-8||state.price!==next[4]+.5||visible().bars.at(-1).c!==next[4]+.5)throw Error('trade update not reflected in candle');
              const freshMarker=document.querySelector('#chart [data-marker]');
              state.ws.onmessage({data:JSON.stringify({data:{s:'BTCUSDC',E:boundary+30,k:{s:'BTCUSDC',i:'1m',t:next[0],T:next[6],o:next[1],h:next[4]+1.5,l:next[3],c:next[4]+1.5,v:next[5]+.5,V:next[9]+.5,L:104,x:false}}})});
              const newer=state.price;
              state.ws.onmessage({data:JSON.stringify({data:{e:'trade',s:'BTCUSDC',E:boundary+31,t:102,p:next[4]+.6,q:.1,T:boundary+28,m:false}})});
              if(state.price!==newer)throw Error('out-of-order trade regressed quote');
              freshMarker.dispatchEvent(new PointerEvent('pointerenter'));
              if(document.querySelector('#chartTooltip').hidden)throw Error('tooltip missing');
              freshMarker.dispatchEvent(new MouseEvent('click',{bubbles:true}));
              if(document.querySelector('#dialog').hidden||!document.querySelector('#dialogBody').textContent.includes('Dlaczego'))throw Error('signal dialog missing');
              if(!state.observed.size)throw Error('live observation not recorded');
              document.querySelector('#closeDialog').click();
              document.querySelector('#strategyMode').value='selective';document.querySelector('#strategyMode').dispatchEvent(new Event('change'));
              if(!document.querySelector('#signalDetail').textContent.includes('WSTRZYMAJ')&&!state.calc.active)throw Error('selective wait missing');
              const step2=60000,base2=boundary-105*step2;
              const make2=(i,o,c,v=1)=>({t:base2+i*step2,o,c,h:Math.max(o,c)+.2,l:Math.min(o,c)-.2,v,buy:v*.6,end:base2+(i+1)*step2-1,closed:true});
              const rr=Array.from({length:100},(_,i)=>{const b=100+Math.floor(i/2)*.16;return make2(i,b,b+(i%2===0?.12:-.04))});
              const top2=Math.max(...rr.slice(-20).map(b=>b.h)),br=make2(100,rr.at(-1).c,top2+.13,3);br.h=br.c+.04;br.l=br.o-.04;rr.push(br);
              state.bars=rr;signalState.bars=rr;state.offset=0;state.window=100;sourceChanged();drawChart();
              if(!state.calc.active||!document.querySelector('#signalDetail').textContent.includes('Ochrona na zamknięciu'))throw Error('active plan missing');
              const plan2=state.calc.active;state.bars=[...rr,make2(101,plan2.price,plan2.stop-.1,2)];signalState.bars=state.bars;sourceChanged();drawChart();
              const exitMarker=[...document.querySelectorAll('#chart [data-marker]')].find(x=>x.textContent.trim()==='EXIT');
              if(!exitMarker||state.calc.active)throw Error('EXIT marker or lifecycle missing');
              exitMarker.dispatchEvent(new MouseEvent('click',{bubbles:true}));
              if(!document.querySelector('#dialogBody').textContent.includes('zamknął plan'))throw Error('EXIT explanation missing');
              document.querySelector('#closeDialog').click();
              document.querySelector('#strategyMode').value='adaptive';
              const zz=Array.from({length:160},(_,i)=>{const b=100+Math.floor(i/2)*.08;return make2(i,b,b+(i%2===0?.12:-.04))});
              const top3=Math.max(...zz.slice(-20).map(b=>b.h)),b3=make2(160,zz.at(-1).c,top3+.13,3);b3.h=b3.c+.04;b3.l=b3.o-.04;zz.push(b3);
              // Keep fixture historical relative to the browser's observation time.
              const shift=1000*step2;for(const b of zz){b.t-=shift;b.end-=shift}
              state.bars=zz;signalState.bars=zz;state.offset=0;state.window=100;sourceChanged();drawChart();
              if(!state.calc.active||!document.querySelector('#chart [data-marker]'))throw Error('V3 BUY missing');
              const p3=state.calc.active,exit3=make2(161,p3.price,p3.stop-.1,2);exit3.t-=shift;exit3.end-=shift;
              state.bars=[...zz,exit3];signalState.bars=state.bars;sourceChanged();drawChart();
              if(![...document.querySelectorAll('#chart [data-marker]')].some(x=>x.textContent.trim()==='EXIT'))throw Error('V3 EXIT missing');
              state.window=25;state.offset=100;drawChart();
              if(document.querySelector('#chart [data-marker]'))throw Error('unexpected offscreen marker');
              document.querySelector('#lastSignal').click();drawChart();
              if(![...document.querySelectorAll('#chart [data-marker]')].some(x=>x.textContent.trim()==='EXIT'))throw Error('jump to last signal failed');
              if(!document.querySelector('#markerStatus').textContent.includes('EXIT 1'))throw Error('marker count wrong');
              const saved=JSON.stringify(allSignals()),before=JSON.stringify(E.performance(sourceCalc(),sourceBars(),signalStep()));
              const source=signalState.bars;
              for(const range of ['5m','15m','1h']){
                const ms=E.intervals[range],group=new Map();
                for(const b of source){const t=Math.floor(b.t/ms)*ms,old=group.get(t);if(!old)group.set(t,{...b,t,end:t+ms-1});else{old.h=Math.max(old.h,b.h);old.l=Math.min(old.l,b.l);old.c=b.c;old.v+=b.v;old.buy+=b.buy}}
                state.interval=range;state.bars=[...group.values()];state.window=100;state.offset=0;recalc();drawChart();
                if(JSON.stringify(allSignals())!==saved||JSON.stringify(E.performance(sourceCalc(),sourceBars(),signalStep()))!==before)throw Error('chart range changed decisions or profit');
                for(const s of allSignals()){const marker=[...document.querySelectorAll('#chart [data-marker]')].find(x=>x.dataset.marker===s.id);if(!marker||+marker.dataset.signalTime!==s.confirmed||+marker.dataset.signalPrice!==s.price)throw Error('universal marker missing or changed '+range)}
              }
              clearInterval(timer);clearTimeout(deadline);
              document.body.dataset.test='PASS';
            }
          }catch(e){document.body.dataset.test='FAIL';document.body.dataset.reason=e.message;clearInterval(timer)}
        },100);
        </script>"""
        html=(docs/"index.html").read_text()
        # Inline scripts and fixture eliminate virtual-time/network races without changing production files.
        for filename in ("engine.js","app.js","forward.js"):
            pattern=r'<script src="'+re.escape(filename)+r'[^"]*"></script>'
            code=(docs/filename).read_text().replace("</script","<\\/script")
            html=re.sub(pattern,lambda m:"<script>"+code+"</script>",html)
        html=html.replace("<script>",setup+"<script>",1)
        (docs/"preview.html").write_text(html)
        html=html.replace("</body>",check+"</body>")
        (docs/"index.html").write_text(html)
        http=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(docs)))
        Thread(target=http.serve_forever,daemon=True).start()
        try:
            for size in ("1440,900","390,844","360,800"):
                r=subprocess.run([chrome,"--window-size="+size,"--headless","--disable-gpu","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking","--virtual-time-budget=12000","--dump-dom","--user-data-dir="+str(Path(tmp)/("chrome-"+size)),"http://127.0.0.1:"+str(http.server_port)+"/"],capture_output=True,text=True,timeout=75)
                if r.returncode or 'data-test="PASS"' not in r.stdout:
                    reason=re.search(r'data-reason="([^"]*)"',r.stdout)
                    body=re.search(r'<body[^>]*>',r.stdout)
                    raise RuntimeError("Browser smoke failed "+size+": "+(reason[1] if reason else str(body.group(0) if body else "no body"))+" / "+r.stderr[-300:])
                print("Browser smoke PASS "+size+": responsive layout, generated snapshot, seven pages, live fixture, marker and dialog")
                if size in ("1440,900","390,844"):
                    out=Path.cwd()/"visual-review";out.mkdir(exist_ok=True)
                    shot=out/("desktop.png" if size=="1440,900" else "mobile.png")
                    subprocess.run([chrome,"--window-size="+size,"--headless","--disable-gpu","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking","--virtual-time-budget=3000","--screenshot="+str(shot),"--user-data-dir="+str(Path(tmp)/("preview-"+size)),"http://127.0.0.1:"+str(http.server_port)+"/preview.html"],capture_output=True,timeout=60,check=True)
                    if not shot.exists():raise RuntimeError("Missing visual preview "+size)
                    print("Visual review screenshot saved "+shot.name)
        finally:http.shutdown()
if __name__=="__main__":main()
