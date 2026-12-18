from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
import urllib.request
import xml.etree.ElementTree as ET

FEEDS={"Federal Reserve":"https://www.federalreserve.gov/feeds/press_all.xml","SEC":"https://www.sec.gov/news/pressreleases.rss","CoinDesk":"https://www.coindesk.com/arc/outboundfeeds/rss/"}
def classify(title,description):
    text=(title+" "+description).lower()
    categories=[
      (("fomc","interest rate","federal funds","monetary policy","rate cut","rate hike"),"Polityka pieniężna",9,"Zmiana oczekiwań stóp może wpływać na dolara, płynność i popyt na ryzyko."),
      (("consumer price","inflation","nonfarm","payroll","employment","gdp","personal consumption"),"Makroekonomia",8,"Zaskoczenie względem konsensusu może zmienić wycenę stóp i aktywów ryzykownych."),
      (("bitcoin","btc","crypto","digital asset","stablecoin","usdc","spot etf"),"Kryptowaluty",7,"Potencjalny wpływ na przepływy kapitału, płynność lub ryzyko regulacyjne; wymaga oceny treści."),
      (("sanction","tariff","geopolitical","bank failure","liquidity"),"Ryzyko globalne",7,"Zmiana apetytu na ryzyko może oddziaływać na BTC.")]
    for words,cat,score,mechanism in categories:
        if any(w in text for w in words):return {"category":cat,"importance":score,"mechanism":mechanism,"horizon":"1H–7D (orientacyjnie)","priced_in":"Niezweryfikowane"}
    return None

def read_feed(item):
    name,url=item
    try:
        req=urllib.request.Request(url,headers={"User-Agent":"BTCUSDC research dashboard contact via github.com/Virtuo777/BTCUSDC"})
        with urllib.request.urlopen(req,timeout=12) as r:
            root=ET.fromstring(r.read(2000000))
        out=[]
        for i in root.findall(".//item"):
            try:
                dt=parsedate_to_datetime(i.findtext("pubDate")).astimezone(timezone.utc)
                title=i.findtext("title") or ""
                link=i.findtext("link") or ""
                if not link.startswith("https://"):continue
                if datetime.now(timezone.utc)-timedelta(days=1)<=dt<=datetime.now(timezone.utc):
                    info=classify(title,i.findtext("description") or "")
                    if info:out.append(dict(source=name,title=title,url=link,published=dt.isoformat(),direction="BRAK PODSTAW",**info))
            except (ValueError,TypeError):continue
        return out,None
    except Exception as e:return [],str(e)
def collect_news():
    with ThreadPoolExecutor(max_workers=3) as pool:
        results=list(pool.map(read_feed,FEEDS.items()))
    rows={}
    errors={}
    for name,(items,error) in zip(FEEDS,results):
        if error:errors[name]=error
        for item in items:rows[item["url"]]=item
    return {"items":sorted(rows.values(),key=lambda x:x["published"],reverse=True),"errors":errors,"sources":len(FEEDS),"note":"Daty publikacji RSS; ważność heurystyczna według tematu, nie prognoza wpływu. Data zdarzenia, konsensus i priced-in niezweryfikowane"}
