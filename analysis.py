import math
import statistics
from indicators import ema

THRESHOLDS={"1H":.3,"24H":1,"7D":3,"30D":5}

MODEL="eco-v2"

def forecasts(series,technical=None):
    technical=technical or {}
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
        # EMA and momentum are one correlated trend family, not independent votes.
        base=.15*momentum+.85*trend
        i=technical.get(h,{})
        adx=i.get("adx14")
        regime=.7 if adx is not None and adx<20 else 1.0
        center=base*regime
        atr=i.get("atr14")
        width=max(vol,threshold,(100*atr/p[-1]) if atr is not None else 0)
        flow=i.get("cvd_btc");volume=i.get("volume_btc")
        # Flow is diagnostic only: avoid arbitrary extra directional score.
        flow_note=f"; CVD {flow:+.2f} BTC" if flow is not None else ""
        adx_note=f"; ADX {adx:.1f}" if adx is not None else ""
        direction="WZROST" if center>threshold else "SPADEK" if center< -threshold else "STABILIZACJA"
        ref=p[-1]
        lo=max(-99.99,center-width)
        hi=center+width
        result[h]={"direction":direction,"low_pct":lo,"high_pct":hi,"low_usdc":ref*(1+lo/100),"high_usdc":ref*(1+hi/100),"reference_usdc":ref,"confidence":None,"model":MODEL,"method":"Eksperymentalny model trendu z filtrem ADX i zakresem ATR/zmienności; nie przedział ufności","reason":f"Trend EMA12/26: {trend:+.2f}%; momentum: {momentum:+.2f}%"+adx_note+flow_note,"source":s["source"]}
    return result
