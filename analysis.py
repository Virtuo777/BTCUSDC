import math
import statistics
from indicators import ema

THRESHOLDS={"1H":.3,"24H":1,"7D":3,"30D":5}

def forecasts(series):
    result={}
    for h,threshold in THRESHOLDS.items():
        s=series.get(h)
        if not s:
            result[h]={"direction":"BRAK PODSTAW"}
            continue
        p=[v for _,v in s["points"]]
        if s["partial"]:p=p[:-1]
        if len(p)<26:
            result[h]={"direction":"BRAK PODSTAW"}
            continue
        returns=[math.log(b/a) for a,b in zip(p,p[1:])]
        vol=statistics.stdev(returns)*math.sqrt(len(returns))*100
        fast,slow=ema(p,12),ema(p,26)
        trend=100*(fast/slow-1)
        momentum=100*(p[-1]/p[0]-1)
        center=.15*momentum+.85*trend
        width=max(vol,threshold)
        direction="WZROST" if center>threshold else "SPADEK" if center< -threshold else "STABILIZACJA"
        ref=p[-1]
        lo=max(-99.99,center-width)
        hi=center+width
        result[h]={"direction":direction,"low_pct":lo,"high_pct":hi,"low_usdc":ref*(1+lo/100),"high_usdc":ref*(1+hi/100),"reference_usdc":ref,"confidence":None,"method":"Eksperymentalna heurystyka trendu EMA i momentum; zakres zmienności, nie przedział ufności","reason":f"Trend EMA12/26: {trend:+.2f}%; momentum: {momentum:+.2f}%","source":s["source"]}
    return result
