import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from market import fetch, BASE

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
    try:
        ref=minute_close(now)
        for h,v in report["forecasts"].items():
            if v["direction"]=="BRAK PODSTAW": continue
            key=now.isoformat()+"/"+h
            if any(r["id"]==key for r in records): continue
            records.append(dict(id=key,horizon=h,due=(now+timedelta(hours=HOURS[h])).isoformat(),reference=ref,direction=v["direction"],source="Binance BTCUSDC"))
    except Exception as e: errors.append(str(e))
    stats={}
    for h in HOURS:
        group=[r for r in records if r["horizon"]==h]
        done=[r for r in group if "correct" in r]
        hits=sum(r["correct"] for r in done)
        stats[h]=dict(settled=len(done),correct=hits,accuracy=100*hits/len(done) if done else None,pending=len(group)-len(done))
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(records,ensure_ascii=False,allow_nan=False))
    tmp.replace(path)
    return {"stats":stats,"errors":errors,"source":"Publiczny rejestr prognoz modelu, bez danych osobowych"}
