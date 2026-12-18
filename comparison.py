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
    s=report.get("series",{}).get("1H")
    if not kraken or not s:
        return {"status":"Brak niezależnego porównania"}
    b=s["points"][-1][1]
    k=kraken["price"]
    spread=100*(k/b-1)
    return {"binance":b,"kraken":k,"difference_pct":spread,"status":"Różnica poniżej 0,5%" if abs(spread)<.5 else "Rozbieżność — wymaga weryfikacji","note":"Orientacyjne porównanie ceny świecy z notowaniem; różne czasy pomiaru"}
