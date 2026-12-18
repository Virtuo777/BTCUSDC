import json
import time
import urllib.request
from datetime import datetime, timezone

BASE = "https://data-api.binance.vision/api/v3/"
RANGES = {"1H": ("1m",60,60000), "24H": ("5m",288,300000), "7D": ("1h",168,3600000), "30D": ("6h",120,21600000), "1R": ("1d",365,86400000)}

def fetch(url):
    for attempt in range(3):
        try:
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
        if not (0 < l <= min(o,c) <= max(o,c) <= h):
            raise ValueError("Invalid OHLC")
        if i and r[0]-rows[i-1][0] != step:
            raise ValueError("Gap or duplicate")
    if not 0 <= now-rows[-1][0] < 2*step:
        raise ValueError("Stale candles")
    return {"points":[[r[0],float(r[4])] for r in rows], "low":min(float(r[3]) for r in rows), "high":max(float(r[2]) for r in rows), "change":100*(float(rows[-1][4])/float(rows[0][1])-1), "partial":rows[-1][6]>=now,"source":"Binance BTCUSDC"}

def collect():
    now=fetch(BASE+"time")["serverTime"]
    result={"utc":datetime.fromtimestamp(now/1000,timezone.utc).isoformat(),"pair":"BTC/USDC","series":{},"errors":{}}
    for name,(interval,count,step) in RANGES.items():
        try:
            rows=fetch(BASE+f"klines?symbol=BTCUSDC&interval={interval}&limit={count}")
            result["series"][name]=validate(rows,count,step,now)
        except Exception as e:
            result["errors"][name]=str(e)
    return result

if __name__=="__main__":
    print(json.dumps(collect(),allow_nan=False))
