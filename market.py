import json
import time
import math
from threading import Lock
_count=0
_lock=Lock()
def request_count():
    with _lock:return _count
import urllib.request
from datetime import datetime, timezone

BASE = "https://data-api.binance.vision/api/v3/"
RANGES = {"1H": ("1m",60,60000), "24H": ("5m",288,300000), "7D": ("1h",168,3600000), "30D": ("6h",120,21600000), "1R": ("1d",365,86400000)}

def fetch(url):
    global _count
    for attempt in range(3):
        try:
            with _lock:_count+=1
            with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"BTCUSDC/11"}),timeout=20) as response:
                return json.load(response)
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2**attempt)

def validate(rows, count, step, now):
    if len(rows) != count:
        raise ValueError("Incorrect candle count")
    for i,r in enumerate(rows):
        o,h,l,c = map(float,r[1:5])
        if not all(math.isfinite(x) for x in (o,h,l,c)) or not (0 < l <= min(o,c) <= max(o,c) <= h):
            raise ValueError("Invalid OHLC")
        if i and r[0]-rows[i-1][0] != step:
            raise ValueError("Gap or duplicate")
    if not 0 <= now-rows[-1][0] < 2*step:
        raise ValueError("Stale candles")
    return {"ohlcv":[[r[0],*map(float,r[1:6])] for r in rows], "points":[[r[0],float(r[4])] for r in rows], "low":min(float(r[3]) for r in rows), "high":max(float(r[2]) for r in rows), "change":100*(float(rows[-1][4])/float(rows[0][1])-1), "partial":rows[-1][6]>=now,"source":"Binance BTCUSDC"}

def kraken_rows(name,count,step):
    minutes=step//60000
    interval=60 if minutes==360 else minutes
    raw=fetch("https://api.kraken.com/0/public/OHLC?pair=XBTUSDC&interval="+str(interval))
    if raw["error"]:raise ValueError(str(raw["error"]))
    rows=next(v for k,v in raw["result"].items() if k!="last")
    if minutes!=360:
        return [[int(r[0])*1000,r[1],r[2],r[3],r[4],r[6],int(r[0])*1000+step-1] for r in rows[-count:]]
    buckets={}
    for r in rows:
        t=int(r[0])*1000
        buckets.setdefault(t//step*step,[]).append(r)
    out=[]
    for t,group in sorted(buckets.items()):
        expected=[t+i*3600000 for i in range(len(group))]
        if [int(r[0])*1000 for r in group]!=expected:continue
        if len(group)!=6 and t!=max(buckets):continue
        out.append([t,group[0][1],max(float(r[2]) for r in group),min(float(r[3]) for r in group),group[-1][4],sum(float(r[6]) for r in group),t+step-1])
    return out[-count:]

def minute_reference(t):
    ms=int(t.timestamp()*1000)//60000*60000
    rows=fetch(BASE+f"klines?symbol=BTCUSDC&interval=1m&startTime={ms-60000}&endTime={ms-1}&limit=1")
    if len(rows)!=1 or rows[0][0]!=ms-60000 or rows[0][6]!=ms-1:raise ValueError("Missing exact reference candle")
    price=float(rows[0][4])
    if not math.isfinite(price) or price<=0:raise ValueError("Invalid reference price")
    return price

def collect():
    try:now=fetch(BASE+"time")["serverTime"]
    except Exception:now=fetch("https://api.kraken.com/0/public/Time")["result"]["unixtime"]*1000
    result={"utc":datetime.fromtimestamp(now/1000,timezone.utc).isoformat(),"pair":"BTC/USDC","series":{},"errors":{}}
    try:
        ticker=fetch(BASE+"ticker/24hr?symbol=BTCUSDC")
        if ticker["symbol"]!="BTCUSDC":raise ValueError("Wrong ticker pair")
        trades=fetch(BASE+"trades?symbol=BTCUSDC&limit=1")
        t=trades[-1]
        price=float(t["price"])
        age=now-int(t["time"])
        if not math.isfinite(price) or price<=0 or not -30000<=age<=120000:raise ValueError("Stale trade")
        result["binance"]={"price":price,"trade_utc":datetime.fromtimestamp(t["time"]/1000,timezone.utc).isoformat(),"source":"Binance BTCUSDC","ticker_price":float(ticker["lastPrice"])}
    except Exception as e:result["binance_error"]=str(e)
    for name,(interval,count,step) in RANGES.items():
        try:
            rows=fetch(BASE+f"klines?symbol=BTCUSDC&interval={interval}&limit={count}")
            result["series"][name]=validate(rows,count,step,now)
        except Exception as e:
            result["errors"][name]="Binance: "+str(e)
            try:
                s=validate(kraken_rows(name,count,step),count,step,now)
                s["source"]="Kraken XBTUSDC"
                result["series"][name]=s
            except Exception as backup:
                result["errors"][name]+="; Kraken: "+str(backup)
    return result

if __name__=="__main__":
    print(json.dumps(collect(),allow_nan=False))
