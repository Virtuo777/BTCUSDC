import json
import os
from pathlib import Path
from datetime import datetime,timezone
from market import fetch,BASE
FEE=.0006 # illustrative each side, NOT verified exchange fee
def close_part(p,price,qty):
    side=1 if p["direction"]=="LONG" else -1
    fee=price*qty*FEE
    p["cost"]=p.get("cost",1000*FEE)+fee
    p["net"]+=side*(price-p["entry"])*qty-fee
    p["remaining"]-=qty
def advance(p,rows):
    for r in rows:
        t,o,h,l,c,*_=r
        if t<p["cursor"]:continue
        if p.get("pending"):
            shift=o-p["entry"]
            p["entry"]=o
            for k in ("tp1","tp2","sl"):p[k]+=shift
            p["qty"]=p["remaining"]=1000/o
            p["pending"]=False
        side=p["direction"]=="LONG"
        stop=l<=p["sl"] if side else h>=p["sl"]
        if stop:
            fill=min(o,p["sl"]) if side else max(o,p["sl"])
            close_part(p,fill,p["remaining"])
        else:
            if not p["tp1_hit"] and (h>=p["tp1"] if side else l<=p["tp1"]):
                close_part(p,p["tp1"],p["qty"]/2);p["tp1_hit"]=True
            if h>=p["tp2"] if side else l<=p["tp2"]:
                close_part(p,p["tp2"],p["remaining"])
        p["cursor"]=t+60000
        if p["remaining"]<=1e-10:break
    return p
def run(report):
    path=Path("state/paper.json");path.parent.mkdir(exist_ok=True)
    state=json.loads(path.read_text()) if path.exists() else {"balance":100.0,"open":None,"closed":[],"initial":100.0,"peak":100.0,"max_drawdown":0.0}
    error=None;now=datetime.fromisoformat(report["utc"]);end=int(now.timestamp()*1000)//60000*60000
    p=state["open"]
    try:
        if p:
            while p["cursor"]<end:
                start=p["cursor"]
                raw=fetch(BASE+f"klines?symbol=BTCUSDC&interval=1m&startTime={start}&endTime={end-1}&limit=1000")
                if not raw or any(r[0]!=start+i*60000 or r[6]>=end for i,r in enumerate(raw)):raise ValueError("Paper ledger missing candles")
                advance(p,[[r[0],*map(float,r[1:5])] for r in raw])
                if p["remaining"]<=1e-10:
                    net=max(-100,-state["balance"],p["net"])
                    state["balance"]+=net
                    state["closed"].append({**{k:p.get(k) for k in ("id","report_id","direction","entry","tp1","tp2","sl","cost")},"net":net,"utc":datetime.fromtimestamp(p["cursor"]/1000,timezone.utc).isoformat()})
                    state["open"]=None;break
        signal=report["signal"]
        # Enter only on scheduled runs; fixed 100 USDC margin, no top-ups.
        if not state["open"] and state["balance"]>=100 and os.environ.get("GITHUB_EVENT_NAME")=="schedule" and signal["direction"] in ("LONG","SHORT"):
            # Start at the first whole minute after signal issuance, not a past price.
            # Pending order uses next minute open, adjusts TP/SL by the original distances.
            # No retroactive fill; store pending until that candle closes.
            state["open"]={**{k:signal[k] for k in ("direction","entry","tp1","tp2","sl")},"qty":signal["quantity"],"remaining":signal["quantity"],"net":-1000*FEE,"tp1_hit":False,"cursor":end+60000,"proxy":True,"pending":True,"id":"PAPER-"+report["utc"],"report_id":report["utc"]}
    except Exception as e:error=str(e)
    # This is a hypothetical spot proxy, not a futures backtest.
    # Open positions valued at the latest observed spot price if available.
    equity=state["balance"]
    p=state["open"]
    s=report.get("series",{}).get("1H")
    if p and p.get("pending"):pass
    elif p and s and s["source"]=="Binance BTCUSDC":
        last=s["points"][-1][1]
        equity=max(0,equity+p["net"]+(last-p["entry"])*p["remaining"]*(1 if p["direction"]=="LONG" else -1)-last*p["remaining"]*FEE)
    elif p:equity=None
    if equity is not None:
        state["peak"]=max(state["peak"],equity)
        state["max_drawdown"]=max(state["max_drawdown"],state["peak"]-equity)
    tmp=path.with_suffix(".tmp");tmp.write_text(json.dumps(state,allow_nan=False));tmp.replace(path)
    cutoff=now.timestamp()-30*86400
    closed=[r for r in state["closed"] if datetime.fromisoformat(r["utc"]).timestamp()>=cutoff]
    wins=[r["net"] for r in closed if r["net"]>0];losses=[r["net"] for r in closed if r["net"]<0]
    ref=report.get("reference")
    if "started_utc" not in state and ref:
        state["started_utc"]=report["utc"];state["started_price"]=ref
    marks=state.setdefault("marks",[])
    if ref and equity is not None:
        marks.append({"utc":report["utc"],"equity":equity,"spot":ref})
        marks[:]=[m for m in marks if datetime.fromisoformat(m["utc"]).timestamp()>=cutoff-7200]
    benchmark=None;drawdown=None
    eligible=[m for m in marks if datetime.fromisoformat(m["utc"]).timestamp()>=cutoff]
    if len(eligible)>=2:
        first,last=eligible[0],eligible[-1]
        benchmark=100*(last["spot"]/first["spot"]-1)
        peak=first["equity"];drawdown=0
        for m in eligible:
            peak=max(peak,m["equity"]);drawdown=max(drawdown,peak-m["equity"])
    tmp.write_text(json.dumps(state,allow_nan=False));tmp.replace(path)
    return {"benchmark_30d":benchmark,"benchmark_start":eligible[0]["utc"] if eligible else None,"max_drawdown_30d":drawdown,"net_30d":sum(r["net"] for r in closed),"wins":len(wins),"losses":len(losses),"closed":len(closed),"profit_factor":sum(wins)/-sum(losses) if losses else None,"equity":equity,"max_drawdown":state["max_drawdown"],"open":state["open"],"error":error,"note":"Hipotetyczna symulacja spot ×10, wejście po otwarciu następnej pełnej świecy. Opłata modelowa 0,06% za stronę. Strata pojedynczej pozycji ograniczona w modelu do 100 USDC; brak rzeczywistej likwidacji i finansowania; nie jest wynikiem handlu futures."}
