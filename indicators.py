import statistics
def ema(values,n):
    if len(values)<n:return None
    v=statistics.mean(values[:n])
    for x in values[n:]:v+=(x-v)*2/(n+1)
    return v
def ema_series(values,n):
    if len(values)<n:return []
    out=[statistics.mean(values[:n])]
    for x in values[n:]:out.append(out[-1]+(x-out[-1])*2/(n+1))
    return out
def wilder(values,n):
    if len(values)<n:return []
    out=[statistics.mean(values[:n])]
    for x in values[n:]:out.append((out[-1]*(n-1)+x)/n)
    return out
def technical(rows,points):
    p=[v for _,v in points]
    if len(p)<15:return {}
    dif=[b-a for a,b in zip(p,p[1:])]
    gain=wilder([max(0,d) for d in dif],14)[-1]
    loss=wilder([max(0,-d) for d in dif],14)[-1]
    rsi=100-100/(1+gain/loss) if loss else 100 if gain else 50
    e12,e26=ema_series(p,12),ema_series(p,26)
    macds=[a-b for a,b in zip(e12[-len(e26):],e26)] if e26 else []
    sig=ema(macds,9)
    result={"ema20":ema(p,20),"ema50":ema(p,50),"ema200":ema(p,200),"rsi14":rsi,"macd":macds[-1] if macds else None,"macd_signal":sig,"macd_hist":macds[-1]-sig if sig is not None else None}
    if len(rows)>=15:
        tr=[];plus=[];minus=[]
        for a,b in zip(rows,rows[1:]):
            tr.append(max(b[2]-b[3],abs(b[2]-a[4]),abs(b[3]-a[4])))
            up=b[2]-a[2];down=a[3]-b[3]
            plus.append(up if up>down and up>0 else 0)
            minus.append(down if down>up and down>0 else 0)
        atr=wilder(tr,14);ps=wilder(plus,14);ms=wilder(minus,14)
        dx=[]
        for t,x,y in zip(atr,ps,ms):
            a=100*x/t if t else 0;b=100*y/t if t else 0
            dx.append(100*abs(a-b)/(a+b) if a+b else 0)
        adx=wilder(dx,14)
        result["adx14"]=adx[-1] if adx else None
        result["atr14"]=atr[-1];result["atr14_simple"]=statistics.mean(tr[-14:])
        volume=sum(r[5] for r in rows);result["volume_btc"]=volume
        result["vwap_typical"]=sum((r[2]+r[3]+r[4])/3*r[5] for r in rows)/volume if volume>0 else None
        window=rows[-21:-1]
        support=min(r[3] for r in window);resistance=max(r[2] for r in window);last=rows[-1]
        result.update(support=support,resistance=resistance,structure="Wybicie w górę" if last[4]>resistance else "Wybicie w dół" if last[4]<support else "W zakresie",sweep="Górne naruszenie bez potwierdzenia" if last[2]>resistance and last[4]<=resistance else "Dolne naruszenie bez potwierdzenia" if last[3]<support and last[4]>=support else None)
    return result
def closed(s):
    rows=s.get("ohlcv",[]);points=s["points"]
    return (rows[:-1],points[:-1]) if s.get("partial") else (rows,points)
def aggregate(rows,source_step,target_step):
    buckets={};offset=3*86400000 if target_step==604800000 else 0
    for r in rows:
        t=(r[0]+offset)//target_step*target_step-offset
        buckets.setdefault(t,[]).append(r)
    out=[];n=target_step//source_step
    for t,g in sorted(buckets.items()):
        if len(g)!=n or any(r[0]!=t+i*source_step for i,r in enumerate(g)):continue
        out.append([t,g[0][1],max(r[2] for r in g),min(r[3] for r in g),g[-1][4],sum(r[5] for r in g)])
    return out
def indicators(series):
    result={}
    for h,s in series.items():
        rows,p=closed(s);v=technical(rows,p)
        if not v:continue
        if s.get("aggressive_buy_btc") is not None:
            v["cvd_btc"]=s["aggressive_buy_btc"]-s["aggressive_sell_btc"]
        result[h]=v
    structures={}
    for label,source,step,target in [("15M","24H",300000,900000),("1H","7D",3600000,3600000),("4H","7D",3600000,14400000),("1D","1R",86400000,86400000),("1W","1R",86400000,604800000)]:
        s=series.get(source)
        if not s:continue
        rows,_=closed(s);rows=aggregate(rows,step,target)
        v=technical(rows,[[r[0],r[4]] for r in rows])
        if v:structures[label]={**v,"source":s["source"],"count":len(rows)}
    result["structure"]=structures
    return result
