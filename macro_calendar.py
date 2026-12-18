from datetime import datetime, timezone
import urllib.request
import re
def collect_calendar():
    url="https://www.bls.gov/schedule/news_release/bls.ics"
    try:
        with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Mozilla/5.0"}),timeout=15) as r:
            text=r.read(2000000).decode("utf-8")
        from zoneinfo import ZoneInfo
        text=re.sub(r"\r?\n[ \t]","",text)
        items=[]
        for event in text.split("BEGIN:VEVENT")[1:]:
            title=re.search(r"^SUMMARY:(.+)",event,re.M)
            date=re.search(r"^DTSTART(?:;TZID=([^:;]+))?:(\d{8}T\d{6}Z?)\s*$",event,re.M)
            if not title or not date:continue
            raw=date.group(2)
            if raw.endswith("Z"):dt=datetime.strptime(raw,"%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
            elif date.group(1):dt=datetime.strptime(raw,"%Y%m%dT%H%M%S").replace(tzinfo=ZoneInfo(date.group(1)))
            else:continue
            if dt>datetime.now(timezone.utc):
                items.append({"title":title.group(1).strip(),"utc":dt.astimezone(timezone.utc).isoformat(),"source":url,"direction":"BRAK PODSTAW"})
        return {"items":sorted(items,key=lambda x:x["utc"])[:20],"error":None if items else "Brak rozpoznanych przyszłych wydarzeń"}
    except Exception as e:return {"items":[],"error":str(e)}
