import csv
import io
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

SERIES={"DFF":"Stopa Fed (%)","DGS10":"Rentowność obligacji USA 10Y (%)","DTWEXBGS":"Szeroki indeks dolara","SP500":"S&P 500","VIXCLS":"VIX","WALCL":"Aktywa Fed (mln USD)"}
def one(code):
    url="https://fred.stlouisfed.org/graph/fredgraph.csv?id="+code
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"BTCUSDC/11"}),timeout=10) as r:
        rows=list(csv.reader(io.StringIO(r.read(3000000).decode())))
    vals=[]
    for row in rows[1:]:
        try:
            v=float(row[1]);dt=datetime.fromisoformat(row[0])
            if dt.date()<=datetime.now(timezone.utc).date():vals.append((row[0],v))
        except (ValueError,IndexError):continue
    if len(vals)<2:raise ValueError("Insufficient observations")
    day,value=vals[-1];previous=vals[-2][1]
    return {"name":SERIES[code],"date":day,"value":value,"change":value-previous,"source":"https://fred.stlouisfed.org/series/"+code}
def collect_macro():
    result={};errors={}
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures={k:pool.submit(one,k) for k in SERIES}
        for k,f in futures.items():
            try:result[k]=f.result()
            except Exception as e:errors[k]=str(e)
    return {"items":result,"errors":errors,"note":"Ostatnie dostępne obserwacje FRED; nie są notowaniami na żywo ani automatycznym dowodem kierunku BTC."}
