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
    return {"items":out,"errors":errors,"source":"Binance USDⓈ-M BTCUSDC perpetual (wyłącznie jeśli zweryfikowano)","note":"Dostępność kontraktu nie oznacza dostępności dla użytkownika. Nie używamy BTCUSDT."}
