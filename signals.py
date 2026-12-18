def signal(report):
    result={"direction":"WSTRZYMAJ SIĘ","reason":"Brak spójnego kierunku i wiarygodnych danych do symulacji.","capital_usdc":100,"leverage":10,"nominal_usdc":1000,"entry":None,"tp1":None,"tp2":None,"sl":None,"simulation":True}
    f=report.get("forecasts",{});s=report.get("series",{}).get("1H",{});ind=report.get("indicators",{}).get("1H",{})
    direction=f.get("1H",{}).get("direction")
    if direction not in ("WZROST","SPADEK") or f.get("24H",{}).get("direction")!=direction:return result
    if s.get("source")!="Binance BTCUSDC" or not ind.get("atr14_simple"):return result
    rows=s.get("ohlcv",[]);rows=rows[:-1] if s.get("partial") else rows
    if not rows:return result
    entry=rows[-1][4];distance=max(2*ind["atr14_simple"],entry*.003)
    if distance>entry*.02:return result
    side=1 if direction=="WZROST" else -1
    qty=1000/entry
    result.update(direction="LONG" if side==1 else "SHORT",entry=entry,tp1=entry+side*distance*1.5,tp2=entry+side*distance*2.5,sl=entry-side*distance,quantity=qty,rr=2.0,gain_usdc=qty*distance*2,loss_usdc=qty*distance,reason="Hipotetyczny plan na cenie spot BTC/USDC; zgodność 1H i 24H, SL oparty na ATR. Nie jest zleceniem ani rekomendacją realnego kontraktu.",source="Binance BTCUSDC spot proxy",cost_note="Przed kosztami; realne finansowanie, poślizg i likwidacja nie są odwzorowane przez samą cenę spot.")
    return result
