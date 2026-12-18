def compare(report, previous):
    current=report.get("forecasts",{})
    old=previous.get("forecasts",{})
    result={"previous_utc":previous.get("utc"),"forecasts":{}}
    for h,v in current.items():
        p=old.get(h)
        if p:
            result["forecasts"][h]={"before":p.get("direction"),"after":v.get("direction"),"changed":p.get("direction")!=v.get("direction"),"before_confidence":p.get("confidence"),"after_confidence":v.get("confidence")}
    return result

def source_check(report):
    kraken=report.get("kraken")
    s=report.get("binance")
    if not kraken or not s:
        return {"status":"Brak niezależnego porównania"}
    from datetime import datetime
    skew=abs((datetime.fromisoformat(kraken["trade_utc"])-datetime.fromisoformat(s["trade_utc"])).total_seconds())
    if skew>120:return {"status":"Różne czasy transakcji — porównanie odrzucone","time_skew_s":skew}
    b=s["price"]
    k=kraken["price"]
    spread=100*(k/b-1)
    return {"binance":b,"kraken":k,"difference_pct":spread,"status":"Różnica poniżej 0,5%" if abs(spread)<.5 else "Rozbieżność — wymaga weryfikacji","time_skew_s":skew,"note":"Porównanie ostatnich transakcji z obu giełd, nie gwarantuje identycznego kursu."}
