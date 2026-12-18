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
    return result
