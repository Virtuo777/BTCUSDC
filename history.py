import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from market import fetch, BASE
from calibration import calibrate

HOURS={"1H":1,"24H":24,"7D":168,"30D":720}
THRESHOLDS={"1H":.3,"24H":1,"7D":3,"30D":5}
def minute_close(t):
    ms=int(t.timestamp()*1000)//60000*60000
    rows=fetch(BASE+f"klines?symbol=BTCUSDC&interval=1m&startTime={ms-60000}&endTime={ms-1}&limit=1")
    if len(rows)!=1 or rows[0][0]!=ms-60000 or rows[0][6]!=ms-1:
        raise ValueError("Missing exact reference candle")
    return float(rows[0][4])

def record(report):
    path=Path("state/history.json")
    path.parent.mkdir(exist_ok=True)
    records=json.loads(path.read_text()) if path.exists() else []
    now=datetime.fromisoformat(report["utc"])
    errors=[]
    production=os.environ.get("GITHUB_EVENT_NAME")=="schedule"
    slot=now.replace(minute=40,second=0,microsecond=0)
    if slot>now:slot-=timedelta(hours=1)
    for r in records:
        if r.get("actual") is not None: continue
        due=datetime.fromisoformat(r["due"])
        if due>now: continue
        try:
            end=minute_close(due)
            change=100*(end/r["reference"]-1)
            threshold=THRESHOLDS[r["horizon"]]
            r.update(end=end,change=change,actual="WZROST" if change>threshold else "SPADEK" if change< -threshold else "STABILIZACJA",settled=now.isoformat())
            r["correct"]=r["actual"]==r["direction"]
        except Exception as e: errors.append(str(e))
    calibrate(report["forecasts"],records,now)
    try:
        ref=report.get("reference") if production else None
        if production and ref is None:raise ValueError("Missing verified reference")
        for h,v in report["forecasts"].items():
            if not production or v["direction"]=="BRAK PODSTAW" or v.get("source")!="Binance BTCUSDC": continue
            key=slot.isoformat()+"/"+h
            if any(r["id"]==key for r in records): continue
            records.append(dict(id=key,horizon=h,due=(now+timedelta(hours=HOURS[h])).isoformat(),reference=ref,direction=v["direction"],source="Binance BTCUSDC",production=True,model=v.get("model","eco-v2"),issued=now.isoformat(),confidence=v.get("confidence"),low_pct=v.get("low_pct"),high_pct=v.get("high_pct"),low_usdc=v.get("low_usdc"),high_usdc=v.get("high_usdc")))
    except Exception as e: errors.append(str(e))
    stats={}
    for h in HOURS:
        group=[r for r in records if r["horizon"]==h and r.get("production") is True]
        done=[r for r in group if "correct" in r]
        hits=sum(r["correct"] for r in done)
        stats[h]=dict(settled=len(done),correct=hits,accuracy=100*hits/len(done) if done else None,pending=len(group)-len(done))
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(records,ensure_ascii=False,allow_nan=False))
    tmp.replace(path)
    return {"stats":stats,"errors":errors,"technical_records":sum(not r.get("production") for r in records),"production_run":production,"source":"Publiczny rejestr prognoz modelu, bez danych osobowych"}
