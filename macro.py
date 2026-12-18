import csv
import io
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
import xml.etree.ElementTree as ET

SERIES={"DFF":"Stopa Fed (%)","DGS10":"Rentowność obligacji USA 10Y (%)","DTWEXBGS":"Szeroki indeks dolara","SP500":"S&P 500","VIXCLS":"VIX","WALCL":"Aktywa Fed (mln USD)"}
def one(code):
    url="https://fred.stlouisfed.org/graph/fredgraph.csv?id="+code+"&cosd="+(datetime.now(timezone.utc)-timedelta(days=60)).date().isoformat()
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
def treasury():
    year=datetime.now(timezone.utc).year
    url="https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value="+str(year)
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Mozilla/5.0"}),timeout=15) as r:
        root=ET.fromstring(r.read(6000000))
    out={}
    rows=[]
    for e in root.iter():
        if e.tag.split("}")[-1]!="properties":continue
        row={x.tag.split("}")[-1]:x.text for x in e}
        if row.get("NEW_DATE"):rows.append(row)
    for code,label,field in [("DGS10","Rentowność obligacji USA 10Y (%)","BC_10YEAR"),("DGS2","Rentowność obligacji USA 2Y (%)","BC_2YEAR")]:
        values=[]
        for row in rows:
            try:values.append((row["NEW_DATE"][:10],float(row[field])))
            except (TypeError,ValueError,KeyError):continue
        values.sort()
        if len(values)>=2:out[code]={"name":label,"date":values[-1][0],"value":values[-1][1],"change":values[-1][1]-values[-2][1],"source":url}
    if not out:raise ValueError("Treasury XML: no parsed yields")
    return out

def nyfed():
    out={}
    from market import fetch
    for code,path,label in [("DFF","unsecured/effr","Efektywna stopa Fed (%)"),("SOFR","secured/sofr","SOFR (%)")]:
        url="https://markets.newyorkfed.org/api/rates/"+path+"/last/10.json"
        try:
            raw=fetch(url)
            vals=sorted((r["effectiveDate"],float(r["percentRate"])) for r in raw["refRates"] if r.get("percentRate") is not None)
            if len(vals)>=2:out[code]={"name":label,"date":vals[-1][0],"value":vals[-1][1],"change":vals[-1][1]-vals[-2][1],"source":url}
        except Exception:continue
    return out

def collect_macro():
    result={};errors={}
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures={k:pool.submit(one,k) for k in SERIES}
        for k,f in futures.items():
            try:result[k]=f.result()
            except Exception as e:errors[k]=str(e)
    try:
        fallback=treasury()
        for k,v in fallback.items():
            if k not in result:result[k]=v
    except Exception as e:errors["US Treasury"]=str(e)
    try:
        fallback=nyfed()
        for k,v in fallback.items():
            if k not in result:result[k]=v
        if not fallback:errors["New York Fed"]="No parsed rates"
    except Exception as e:errors["New York Fed"]=str(e)
    return {"items":result,"errors":errors,"note":"Ostatnie dostępne obserwacje FRED / US Treasury / New York Fed; nie są notowaniami na żywo ani automatycznym dowodem kierunku BTC."}
