import math
from datetime import datetime, timedelta
MIN_SAMPLE=30
HOURS={"1H":1,"24H":24,"7D":168,"30D":720}
def calibrate(forecasts,records,now):
    # Non-overlapping observations reduce (not eliminate) serial dependence.
    for h,v in forecasts.items():
        direction=v.get("direction")
        eligible=[r for r in records if r.get("production") is True and r.get("model")==v.get("model","eco-v2") and r["horizon"]==h and r["direction"]==direction and isinstance(r.get("correct"),bool) and datetime.fromisoformat(r["due"])<=now and r.get("issued")]
        selected=[];end=None
        for r in sorted(eligible,key=lambda r:r["issued"]):
            start=datetime.fromisoformat(r["issued"])
            if end is None or start>=end:
                selected.append(r);end=datetime.fromisoformat(r["due"])
        n=len(selected);hits=sum(r["correct"] for r in selected)
        v["calibration_n"]=n
        v["confidence"]=None
        if n>=MIN_SAMPLE:
            p=hits/n;z=1.96
            lower=(p+z*z/(2*n)-z*math.sqrt((p*(1-p)+z*z/(4*n))/n))/(1+z*z/n)
            v["confidence"]=round(100*p)
            v["confidence_lower"]=round(100*lower)
        v["confidence_note"]="Historyczna trafność kierunku dla tego modelu, nie gwarancja ani skalibrowane prawdopodobieństwo przyszłości; min. 30 niepokrywających się obserwacji."
    return forecasts
