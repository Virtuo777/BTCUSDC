from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from html.parser import HTMLParser
import urllib.request
import re
from concurrent.futures import ThreadPoolExecutor

NY=ZoneInfo("America/New_York")
BLS="https://www.bls.gov/schedule/news_release/bls.ics"
BEA="https://www.bea.gov/news/schedule"
FED="https://www.federalreserve.gov/newsevents/pressreleases/monetary20261112a.htm"
def download(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Mozilla/5.0"}),timeout=15) as r:
        return r.read(3000000).decode("utf-8")
def item(title,dt,url,**extra):
    return dict(title=title,utc=dt.astimezone(timezone.utc).isoformat(),source=url,direction="BRAK PODSTAW",**extra)
def bls():
    text=re.sub(r"\r?\n[ \t]","",download(BLS))
    items=[]
    for event in text.split("BEGIN:VEVENT")[1:]:
        title=re.search(r"^SUMMARY:(.+)",event,re.M)
        date=re.search(r"^DTSTART(?:;TZID=([^:;]+))?:(\d{8}T\d{6}Z?)\s*$",event,re.M)
        if not title or not date:continue
        raw=date.group(2)
        if raw.endswith("Z"):dt=datetime.strptime(raw,"%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
        elif date.group(1):dt=datetime.strptime(raw,"%Y%m%dT%H%M%S").replace(tzinfo=ZoneInfo(date.group(1)))
        else:continue
        items.append(item(title.group(1).strip(),dt,BLS))
    if not items:raise ValueError("No BLS events parsed")
    return items
class Rows(HTMLParser):
    def __init__(self):
        super().__init__();self.rows=[];self.row=None;self.cell=None
    def handle_starttag(self,tag,attrs):
        if tag=="tr":self.row=[]
        if tag in ("td","th") and self.row is not None:self.cell=[]
    def handle_data(self,data):
        if self.cell is not None:self.cell.append(data)
    def handle_endtag(self,tag):
        if tag in ("td","th") and self.cell is not None:
            self.row.append(" ".join(" ".join(self.cell).split()));self.cell=None
        if tag=="tr" and self.row is not None:
            self.rows.append(self.row);self.row=None
def parse_bea(html,year,url):
    p=Rows();p.feed(html);out=[]
    for row in p.rows:
        if len(row)<2:continue
        m=re.search(r"([A-Z][a-z]+\s+\d{1,2})\s+(\d{1,2}:\d{2}\s*[AP]M)",row[0],re.I)
        if not m:continue
        try:dt=datetime.strptime(f"{year} {m[1]} {m[2]}","%Y %B %d %I:%M %p").replace(tzinfo=NY)
        except ValueError:continue
        out.append(item(row[-1],dt,url))
    if not out:raise ValueError("No BEA events parsed")
    return out
def bea():
    year=datetime.now(NY).year
    return parse_bea(download(BEA),year,BEA)+parse_bea(download(BEA+"/next-year"),year+1,BEA+"/next-year")
def fed():
    # Official revised schedule, published 2026-11-12. Dates tentative.
    return [item("FOMC — decyzja (termin wstępny)",datetime(2027,m,d,14,tzinfo=NY),FED,tentative=True,note="Standardowa godzina 14:00 ET; sprawdź komunikat Fed") for m,d in [(1,27),(3,17),(4,28),(6,9),(7,28),(9,15),(11,17)]]
def bls_backup():
    # Published official 2027 dates, verified 2026-12-19. Not a live feed.
    days={
        "CPI USA":("cpi",[13,11,10,13,12,10,14,11,14,14,10,10]),
        "NFP / rynek pracy USA":("empsit",[8,5,5,2,7,4,2,6,3,8,5,3]),
        "PPI USA":("ppi",[14,12,12,14,13,11,15,10,10,15,12,15])
    }
    out=[]
    for title,(slug,dates) in days.items():
        url="https://www.bls.gov/schedule/news_release/"+slug+".htm"
        for month,day in enumerate(dates,1):
            out.append(item(title,datetime(2027,month,day,8,30,tzinfo=NY),url,tentative=True,note="Oficjalny harmonogram zapisany 19.12.2026; źródło live niedostępne, termin może się zmienić."))
    return out

def collect_calendar():
    now=datetime.now(timezone.utc);out=[];errors={}
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures={name:pool.submit(fn) for name,fn in [("BLS",bls),("BEA",bea),("Fed (harmonogram zweryfikowany 19.12.2026)",fed)]}
        for name,f in futures.items():
            try:out.extend(f.result())
            except Exception as e:errors[name]=str(e)
    if "BLS" in errors:out.extend(bls_backup())
    # Verified fallback only; never generate imaginary dates.
    if "BEA" in errors:
        for title in ["PKB USA — III kwartał 2026","Dochody i wydatki osobiste USA (PCE) — listopad 2026"]:
            out.append(item(title,datetime(2026,12,23,8,30,tzinfo=NY),BEA,note="Zapis harmonogramu zweryfikowanego 19.12.2026; aktualność wymaga potwierdzenia"))
    unique={(x["utc"],x["title"]):x for x in out if datetime.fromisoformat(x["utc"])>now}
    return {"items":sorted(unique.values(),key=lambda x:x["utc"])[:30],"errors":errors,"error":"; ".join(k+": "+v for k,v in errors.items()) or None}
