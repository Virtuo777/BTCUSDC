import math
import statistics

def forecasts(series):
    result={}
    for h,threshold in (("1H",.3),("24H",1),("7D",3),("30D",5)):
        s=series.get(h)
        if not s:
            result[h]={"direction":"BRAK PODSTAW"}
            continue
        p=[v for _,v in s["points"]]
        if s["partial"]: p=p[:-1]
        returns=[math.log(b/a) for a,b in zip(p,p[1:])]
        if len(returns)<2:
            result[h]={"direction":"BRAK PODSTAW"}
            continue
        vol=statistics.stdev(returns)*math.sqrt(len(returns))*100
        momentum=100*(p[-1]/p[0]-1)
        center=momentum*.25
        width=max(vol,threshold)
        direction="WZROST" if center>threshold else "SPADEK" if center< -threshold else "STABILIZACJA"
        result[h]={"direction":direction,"low_pct":center-width,"high_pct":center+width,"confidence":None,"method":"Heurystyka momentum i zmienności; bez kalibracji"}
    return result
