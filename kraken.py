from market import fetch
from datetime import datetime, timezone

def collect_kraken():
    base="https://api.kraken.com/0/public/"
    def get(path):
        d=fetch(base+path)
        if d["error"]:
            raise ValueError(str(d["error"]))
        return d["result"]
    server=get("Time")["unixtime"]
    ticker=next(iter(get("Ticker?pair=XBTUSDC").values()))
    trades=get("Trades?pair=XBTUSDC")
    rows=next(v for k,v in trades.items() if k!="last")
    trade=max(rows,key=lambda r:float(r[2]))
    price=float(ticker["c"][0])
    age=server-float(trade[2])
    if not price>0 or not -5<=age<=120:
        raise ValueError("Invalid or stale Kraken quote")
    return {"price":price,"trade_price":float(trade[0]),"trade_utc":datetime.fromtimestamp(float(trade[2]),timezone.utc).isoformat(),"server_utc":datetime.fromtimestamp(server,timezone.utc).isoformat(),"source":"Kraken XBTUSDC"}
