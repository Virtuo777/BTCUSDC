"""Read-only public market observations. Never import main or paper runner."""
import sys,json,time,os
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from news import collect_news
from macro_calendar import collect_calendar
from macro import collect_macro
from derivatives import collect_derivatives
from context_data import order_book,network
from kraken import collect_kraken
DIR=Path(os.environ.get("LAB_DIR","lab-output"))
def sample():
    started=int(time.time()*1000)
    functions={"news":collect_news,"calendar":collect_calendar,"macro":collect_macro,"derivatives":collect_derivatives,"orderbook":order_book,"network":network,"kraken":collect_kraken}
    data={}
    def one(name,fn):
        try:return name,{"value":fn(),"received":int(time.time()*1000)}
        except Exception as e:return name,{"error":str(e),"received":int(time.time()*1000)}
    with ThreadPoolExecutor(max_workers=7) as pool:
        for f in [pool.submit(one,k,v) for k,v in functions.items()]:
            k,v=f.result();data[k]=v
    record={"started":started,"observed":int(time.time()*1000),"data":data}
    with (DIR/"snapshots.jsonl").open("a",encoding="utf-8") as f:f.write(json.dumps(record,ensure_ascii=False,allow_nan=False)+"\n")
    print("LAB SNAPSHOT",record["observed"],{k:"received" if "value" in v else "unavailable" for k,v in data.items()},flush=True)
def main():
    DIR.mkdir(exist_ok=True,parents=True)
    meta=json.loads((DIR/"session.json").read_text())
    stop=min(meta["deadline"]/1000,time.time()+5*3600)
    while time.time()<stop:
        before=time.time()
        try:sample()
        except Exception as e:print("LAB collection issue",str(e),flush=True)
        time.sleep(max(0,min(300-(time.time()-before),stop-time.time())))
if __name__=="__main__":main()
