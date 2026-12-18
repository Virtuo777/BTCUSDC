"""Optional private Google Sheets mirror; never exposes credentials or reads private user data into public output."""
import os
import json
from pathlib import Path
from datetime import datetime,timezone
from urllib.parse import quote

MAX_ROWS=200000
def iso(t):return datetime.fromtimestamp(t/1000,timezone.utc).isoformat()
def sync(report):
    sid=os.environ.get("BTCUSDC_SHEET_ID")
    credentials=os.environ.get("BTCUSDC_SHEETS_SERVICE_ACCOUNT")
    if not sid or not credentials:return {"status":"Nieskonfigurowane","written":0}
    try:
        from google.oauth2.service_account import Credentials
        from google.auth.transport.requests import AuthorizedSession
        cred=Credentials.from_service_account_info(json.loads(credentials),scopes=["https://www.googleapis.com/auth/spreadsheets"])
        session=AuthorizedSession(cred)
        base="https://sheets.googleapis.com/v4/spreadsheets/"+quote(sid,safe="")
        def call(method,path,**kwargs):
            response=session.request(method,base+path,timeout=25,**kwargs)
            if not response.ok:raise RuntimeError("HTTP "+str(response.status_code))
            return response.json()
        metadata=call("GET","",params={"fields":"sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)) )".replace(" ","")})
        props={x["properties"]["title"]:x["properties"] for x in metadata["sheets"]}
        def values(tab,range_="A:A"):
            return call("GET","/values/"+quote("'"+tab+"'!"+range_,safe="")).get("values",[])
        def append(tab,rows):
            if not rows:return 0
            info=props[tab];existing=values(tab)
            if not existing:raise ValueError("Missing sheet header")
            seen={str(x[0]) for x in existing if x}
            todo=[]
            for row in rows:
                if str(row[0]) not in seen:
                    todo.append(["" if v is None else v for v in row]);seen.add(str(row[0]))
            if not todo:return 0
            required=len(existing)+len(todo)+1
            if required>MAX_ROWS:raise ValueError("Mirror row cap")
            grid=info["gridProperties"]
            if required>grid["rowCount"]:
                target=min(MAX_ROWS,max(required,grid["rowCount"]+1000))
                total=sum(x["gridProperties"]["rowCount"]*x["gridProperties"]["columnCount"] for x in props.values())+(target-grid["rowCount"])*grid["columnCount"]
                if total>9500000:raise ValueError("Spreadsheet cell cap")
                call("POST",":batchUpdate",json={"requests":[{"updateSheetProperties":{"properties":{"sheetId":info["sheetId"],"gridProperties":{"rowCount":target}},"fields":"gridProperties.rowCount"}}]})
                grid["rowCount"]=target
            for i in range(0,len(todo),500):
                batch=todo[i:i+500]
                call("POST","/values/"+quote("'"+tab+"'!A1",safe="")+":append",params={"valueInputOption":"RAW","insertDataOption":"OVERWRITE"},json={"values":batch})
            confirmed={str(x[0]) for x in values(tab) if x}
            if not all(str(x[0]) in confirmed for x in todo):raise RuntimeError("Write not verified")
            return len(todo)
        # Read headers only to validate the mirror schema.
        expected={"RAPORTY":"report_id","PROGNOZY":"forecast_id","ROZLICZENIA":"forecast_id","TRANSAKCJE":"plan_id","ŚWIECE":"candle_id","STATYSTYKI":"horizon"}
        for tab,header in expected.items():
            first=values(tab,"A1:A1")
            if not first or first[0][0]!=header:raise ValueError("Wrong mirror schema")
        if not report["history"]["production_run"]:return {"status":"Odczyt OK; zapis tylko w cyklu godzinowym","written":0}
        now=report["utc"];q=report.get("kraken") or report.get("binance") or {}
        signal=report.get("signal",{});records=json.loads(Path("state/history.json").read_text())
        production=[r for r in records if r.get("production") is True]
        total=append("RAPORTY",[[now,now,"BTC/USDC",q.get("price"),q.get("source"),q.get("trade_utc"),report.get("reference"),datetime.fromisoformat(now).replace(second=0,microsecond=0).isoformat(),signal.get("direction"),"OK" if not report.get("errors") else "CZĘŚCIOWE"]])
        total+=append("PROGNOZY",[[r["id"],r.get("issued"),r["horizon"],r["due"],r["direction"],r.get("confidence"),r.get("low_pct"),r.get("high_pct"),r.get("low_usdc"),r.get("high_usdc"),r["reference"],r["source"]] for r in production])
        total+=append("ROZLICZENIA",[[r["id"],r["settled"],r["end"],datetime.fromisoformat(r["due"]).replace(second=0,microsecond=0).isoformat(),r["source"],r["change"],r["actual"],r["correct"],"Zweryfikowana świeca 1m"] for r in production if "correct" in r])
        candles=[]
        intervals={"1H":"1m","24H":"5m","7D":"1h","30D":"6h","1R":"1d"}
        for h,s in report["series"].items():
            rows=s["ohlcv"][:-1] if s["partial"] else s["ohlcv"]
            for t,o,hi,lo,c,v in rows:
                exchange=s["source"].split()[0];interval=intervals[h]
                candles.append([f"{exchange}/BTCUSDC/{interval}/{t//1000}",exchange,"BTC/USDC",interval,iso(t),o,hi,lo,c,v,True])
        total+=append("ŚWIECE",candles)
        state=json.loads(Path("state/paper.json").read_text())
        total+=append("TRANSAKCJE",[[r["id"],r.get("report_id"),r.get("direction"),r.get("entry"),r.get("tp1"),r.get("tp2"),r.get("sl"),"ZAMKNIĘTA — SYMULACJA SPOT ×10",r.get("cost"),r["net"],r["utc"]] for r in state["closed"] if r.get("id")])
        stats=[[h,s["settled"],s["correct"],s["accuracy"] if s["accuracy"] is not None else "","Produkcja"] for h,s in report["history"]["stats"].items()]
        call("PUT","/values/"+quote("'STATYSTYKI'!A2:E5",safe=""),params={"valueInputOption":"RAW"},json={"values":stats})
        actual=values("STATYSTYKI","A2:E5")
        if len(actual)!=4 or any(a[0]!=b[0] or int(a[1])!=b[1] or int(a[2])!=b[2] for a,b in zip(actual,stats)):raise RuntimeError("Stats not verified")
        return {"status":"Odczyt i zapis potwierdzone","written":total}
    except Exception as e:
        # Never publish exception text, URLs, credential content or sheet identifiers.
        return {"status":"Błąd synchronizacji ("+type(e).__name__+")","written":None}
