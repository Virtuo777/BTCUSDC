from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
from market import fetch,BASE,RANGES,kraken_rows,validate
import math

def kraken_validation():
    now=fetch("https://api.kraken.com/0/public/Time")["result"]["unixtime"]*1000
    results={};errors={}
    def one(name,step,count):
        rows=kraken_rows(name,count,step)
        s=validate(rows,count,step,now)
        # Keep full validated arrays, not generated values.
        s["source"]="Kraken XBTUSDC"
        return s
    with ThreadPoolExecutor(max_workers=5) as pool:
        futures={h:pool.submit(one,h,step,count) for h,(_,count,step) in RANGES.items()}
        for h,f in futures.items():
            try:results[h]=f.result()
            except Exception as e:errors[h]=str(e)
    return {"series":results,"errors":errors,"server_utc":datetime.fromtimestamp(now/1000,timezone.utc).isoformat()}
def order_book():
    raw=fetch(BASE+"depth?symbol=BTCUSDC&limit=100")
    bids=[list(map(float,x)) for x in raw["bids"]];asks=[list(map(float,x)) for x in raw["asks"]]
    if not bids or not asks or not 0<bids[0][0]<asks[0][0] or any(not math.isfinite(p) or not math.isfinite(q) or p<=0 or q<0 for p,q in bids+asks):raise ValueError("Invalid book")
    mid=(bids[0][0]+asks[0][0])/2
    b=sum(p*q for p,q in bids if p>=mid*.999)
    a=sum(p*q for p,q in asks if p<=mid*1.001)
    return {"bid":bids[0][0],"ask":asks[0][0],"spread_pct":100*(asks[0][0]-bids[0][0])/mid,"bid_value_01pct":b,"ask_value_01pct":a,"imbalance_pct":100*(b-a)/(b+a) if b+a else None,"coverage_01pct":bids[-1][0]<=mid*.999 and asks[-1][0]>=mid*1.001,"utc":datetime.now(timezone.utc).isoformat(),"source":"Binance BTCUSDC depth 100","note":"Migawka zleceń, nie prognoza; głębokość może być niepełna."}
def network():
    out={};errors={}
    base="https://mempool.space/api/"
    for name,path in [("mempool","mempool"),("difficulty","v1/difficulty-adjustment"),("fees","v1/fees/recommended")]:
        try:
            raw=fetch(base+path)
            if name=="mempool":out[name]={"count":int(raw["count"]),"vsize":int(raw["vsize"]),"total_fee_btc":float(raw["total_fee"])/1e8}
            elif name=="difficulty":out[name]={"progress_pct":float(raw["progressPercent"]),"change_pct":float(raw["difficultyChange"]),"remaining_blocks":int(raw["remainingBlocks"])}
            else:out[name]={"fast_sat_vb":int(raw["fastestFee"]),"hour_sat_vb":int(raw["hourFee"])}
        except Exception as e:errors[name]=str(e)
    return {"items":out,"errors":errors,"source":"mempool.space — sieć Bitcoin, nie kurs BTC","note":"Aktywność sieciowa i opłaty nie wyznaczają samodzielnie kierunku ceny."}
def context():
    out={}
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures={k:pool.submit(fn) for k,fn in [("kraken_candles",kraken_validation),("orderbook",order_book),("network",network)]}
        for k,f in futures.items():
            try:out[k]=f.result()
            except Exception as e:out[k]={"error":str(e)}
    return out
