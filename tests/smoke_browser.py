"""Headless real-browser smoke test against locally served generated report."""
from pathlib import Path
from tempfile import TemporaryDirectory
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
import shutil
import subprocess
import json
import re
def main():
    chrome=next((p for n in ("google-chrome","chromium","chromium-browser") if (p:=shutil.which(n))),None)
    if not chrome:raise RuntimeError("No Chrome on CI runner")
    with TemporaryDirectory() as tmp:
        docs=Path(tmp)/"docs";shutil.copytree("docs",docs)
        report=json.loads((docs/"data.json").read_text())
        names=list(report["series"])
        code="""<script>
        window.addEventListener('error',()=>{document.body.dataset.test='FAIL'});
        const test=setInterval(()=>{
          if(document.querySelector('#price').textContent==='—')return;
          clearInterval(test);
          try{
            const tabs=[...document.querySelectorAll('#tabs button')];
            if(tabs.length!==7)throw Error('tab count');
            for(let i=0;i<tabs.length;i++){
              document.querySelectorAll('#tabs button')[i].click();
              if(!document.querySelector('#panel h2'))throw Error('missing panel '+i);
            }
            const n=document.querySelectorAll('#ranges button').length;
            if(n!==5)throw Error('range count');
            for(let i=0;i<n;i++){
              const b=document.querySelectorAll('#ranges button')[i];
              if(b.disabled)continue;
              b.click();
              if(!document.querySelector('#chart polyline'))throw Error('missing chart '+i);
            }
            if(!document.querySelector('#next').textContent.includes(':'))throw Error('clock');
            if(document.body.dataset.test!=='FAIL')document.body.dataset.test='PASS';
          }catch(e){document.body.dataset.test='FAIL';document.body.dataset.reason=e.message}
        },50);
        </script>"""
        html=(docs/"index.html").read_text().replace("</body>",code+"</body>")
        (docs/"index.html").write_text(html)
        http=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(docs)))
        thread=Thread(target=http.serve_forever,daemon=True);thread.start()
        try:
            r=subprocess.run([chrome,"--headless","--disable-gpu","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking","--virtual-time-budget=8000","--dump-dom","--user-data-dir="+str(Path(tmp)/"chrome"),"http://127.0.0.1:"+str(http.server_port)+"/"],capture_output=True,text=True,timeout=60)
            if r.returncode or 'data-test="PASS"' not in r.stdout:
                reason=re.search(r'data-reason="([^"]*)"',r.stdout)
                raise RuntimeError("Browser smoke failed: "+(reason[1] if reason else r.stderr[-500:]))
            print("Browser smoke PASS: seven tabs, five ranges, clock and real JSON report")
        finally:http.shutdown()
if __name__=="__main__":main()
