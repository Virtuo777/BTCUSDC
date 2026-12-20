"""Read-only, finite live observation session with checkpoint handoff."""
import os,sys,time,json,subprocess
from pathlib import Path
os.environ["LAB_DIR"]=os.environ.get("ADAPTIVE_DIR","adaptive-output")
import lab_collect
DIR=Path(os.environ["LAB_DIR"])
def main():
    meta=json.loads((DIR/"session.json").read_text())
    stop=min(meta["deadline"]/1000,time.time()+5*3600)
    while time.time()<stop:
        before=time.time()
        try:lab_collect.sample()
        except Exception as e:print("CONTEXT unavailable",str(e),flush=True)
        try:
            subprocess.run(["node","research/adaptive_run.js","tick"],timeout=100,check=True)
        except Exception as e:print("OBSERVATION missed",str(e),flush=True)
        time.sleep(max(0,min(300-(time.time()-before),stop-time.time())))
if __name__=="__main__":main()
