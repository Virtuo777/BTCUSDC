from pathlib import Path
from tempfile import TemporaryDirectory
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
import shutil,subprocess,re
def main():
    chrome=next((p for n in ("google-chrome","chromium","chromium-browser") if (p:=shutil.which(n))),None)
    if not chrome:raise RuntimeError("No Chrome on CI runner")
    with TemporaryDirectory() as tmp:
        docs=Path(tmp)/"docs";shutil.copytree("docs",docs)
        # Explicitly exercise real generated snapshot, independently of external browser CORS.
        code="""<script>
        const nativeFetch=window.fetch;
        window.fetch=(url,opts)=>String(url).startsWith('https:')?Promise.reject(new Error('CI external stream disabled')):nativeFetch(url,opts);
        window.WebSocket=class {constructor(){this.readyState=3}close(){}};
        window.WebSocket.OPEN=1;
        window.addEventListener('error',e=>{document.body.dataset.test='FAIL';document.body.dataset.reason=e.message});
        </script>"""
        check="""<script>
        const timer=setInterval(()=>{
          if(!document.querySelector('#chart [data-candle]'))return;
          clearInterval(timer);
          try{
            if(document.querySelectorAll('#tabs button').length!==7)throw Error('tab count');
            if(document.querySelectorAll('#ranges button').length!==7)throw Error('interval count');
            for(let i=1;i<7;i++){
              document.querySelectorAll('#tabs button')[i].click();
              if(document.querySelector('#secondary').hidden||!document.querySelector('#panel').children.length)throw Error('empty view '+i);
            }
            document.querySelectorAll('#tabs button')[0].click();
            document.querySelector('#zoomIn').click();
            document.querySelector('#toggleEMA').click();
            if(!document.querySelector('#feedStatus').textContent.includes('ARCHIWALNE'))throw Error('snapshot mislabeled');
            if(document.body.dataset.test!=='FAIL')document.body.dataset.test='PASS';
          }catch(e){document.body.dataset.test='FAIL';document.body.dataset.reason=e.message}
        },50);
        </script>"""
        html=(docs/"index.html").read_text().replace("<script src=\"engine.js",code+"<script src=\"engine.js").replace("</body>",check+"</body>")
        (docs/"index.html").write_text(html)
        http=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(docs)))
        Thread(target=http.serve_forever,daemon=True).start()
        try:
            r=subprocess.run([chrome,"--headless","--disable-gpu","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking","--virtual-time-budget=10000","--dump-dom","--user-data-dir="+str(Path(tmp)/"chrome"),"http://127.0.0.1:"+str(http.server_port)+"/"],capture_output=True,text=True,timeout=60)
            if r.returncode or 'data-test="PASS"' not in r.stdout:
                reason=re.search(r'data-reason="([^"]*)"',r.stdout)
                raise RuntimeError("Browser smoke failed: "+(reason[1] if reason else r.stderr[-500:]))
            print("Browser smoke PASS: real snapshot, candlesticks, seven pages, controls, offline labeling")
        finally:http.shutdown()
if __name__=="__main__":main()
