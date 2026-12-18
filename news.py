from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
import urllib.request
import xml.etree.ElementTree as ET

FEEDS={"Federal Reserve":"https://www.federalreserve.gov/feeds/press_all.xml","SEC":"https://www.sec.gov/news/pressreleases.rss","CoinDesk":"https://www.coindesk.com/arc/outboundfeeds/rss/"}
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
                    out.append(dict(source=name,title=title,url=link,published=dt.isoformat(),direction="BRAK PODSTAW"))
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
    return {"items":sorted(rows.values(),key=lambda x:x["published"],reverse=True),"errors":errors,"sources":len(FEEDS),"note":"Daty publikacji RSS; wpływ i data zdarzenia niezweryfikowane"}
