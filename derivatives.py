from market import fetch
from concurrent.futures import ThreadPoolExecutor
BASE="https://fapi.binance.com/fapi/v1/"
SYMBOL="BTCUSDC"
def collect_derivatives():
    paths={"instrument":"exchangeInfo","funding":"premiumIndex?symbol="+SYMBOL,"oi":"openInterest?symbol="+SYMBOL}
    out={};errors={}
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures={k:pool.submit(fetch,BASE+v) for k,v in paths.items()}
        for k,f in futures.items():
            try:
                raw=f.result()
                if k=="instrument":
                    i=next(x for x in raw["symbols"] if x["symbol"]==SYMBOL and x["quoteAsset"]=="USDC" and x["baseAsset"]=="BTC" and x["marginAsset"]=="USDC" and x["contractType"]=="PERPETUAL")
                    if i["status"]!="TRADING":raise ValueError("Not trading")
                    out[k]={"symbol":i["symbol"],"status":i["status"],"contractType":i["contractType"]}
                elif raw["symbol"]!=SYMBOL:raise ValueError("Wrong pair")
                elif k=="funding":
                    out[k]={"mark":float(raw["markPrice"]),"rate":float(raw["lastFundingRate"]),"next_utc_ms":raw["nextFundingTime"],"time_ms":raw["time"]}
                else:out[k]={"btc":float(raw["openInterest"]),"time_ms":raw["time"]}
            except Exception as e:errors[k]=str(e)
    source="Binance USDⓈ-M BTCUSDC perpetual (wyłącznie jeśli zweryfikowano)"
    if not all(k in out for k in ("instrument","funding","oi")):
        try:
            base="https://api.bybit.com/v5/market/"
            raw=fetch(base+"instruments-info?category=linear&baseCoin=BTC")
            if raw["retCode"]!=0:raise ValueError("Bybit API error")
            i=next(x for x in raw["result"]["list"] if x.get("baseCoin")=="BTC" and x.get("quoteCoin")=="USDC" and x.get("settleCoin")=="USDC" and x.get("contractType")=="LinearPerpetual" and x.get("status")=="Trading")
            sym=i["symbol"]
            raw=fetch(base+"tickers?category=linear&symbol="+sym)
            if raw["retCode"]!=0:raise ValueError("Bybit ticker error")
            t=next(x for x in raw["result"]["list"] if x["symbol"]==sym)
            out={"instrument":{"symbol":sym,"status":"Trading","contractType":"LinearPerpetual","max_leverage":float(i["leverageFilter"]["maxLeverage"])},"funding":{"mark":float(t["markPrice"]),"rate":float(t["fundingRate"]),"next_utc_ms":int(t["nextFundingTime"]),"time_ms":raw["time"]},"oi":{"btc":float(t["openInterest"]),"time_ms":raw["time"]}}
            source="Bybit "+sym+" (BTC/USDC, quote i settle USDC zweryfikowane)"
        except Exception as e:errors["Bybit"]=str(e)
    return {"items":out,"errors":errors,"source":source,"note":"Dostępność kontraktu nie oznacza dostępności dla użytkownika. Nie używamy BTCUSDT."}
