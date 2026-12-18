import statistics
def ema(values,n):
    if len(values)<n:return None
    v=statistics.mean(values[:n])
    for x in values[n:]:v+=(x-v)*2/(n+1)
    return v
def indicators(series):
    result={}
    for h,s in series.items():
        p=[v for _,v in s["points"]]
        if s["partial"]:p=p[:-1]
        if len(p)<15:continue
        d=[b-a for a,b in zip(p,p[1:])][-14:]
        gain=sum(max(x,0) for x in d)/14
        loss=sum(max(-x,0) for x in d)/14
        rsi=100-100/(1+gain/loss) if loss else 100 if gain else 50
        a,b=ema(p,12),ema(p,26)
        result[h]={"ema20":ema(p,20),"ema50":ema(p,50),"ema200":ema(p,200),"rsi14_simple":rsi,"macd":a-b if a is not None and b is not None else None}
        rows=s.get("ohlcv",[])
        if s["partial"]:rows=rows[:-1]
        if len(rows)>=15:
            tr=[max(b[2]-b[3],abs(b[2]-a[4]),abs(b[3]-a[4])) for a,b in zip(rows,rows[1:])]
            result[h]["atr14_simple"]=statistics.mean(tr[-14:])
            volume=sum(r[5] for r in rows)
            result[h]["volume_btc"]=volume
            result[h]["vwap_typical"]=sum((r[2]+r[3]+r[4])/3*r[5] for r in rows)/volume if volume>0 else None
    return result
