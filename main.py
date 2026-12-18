import json
import hashlib
from pathlib import Path
from datetime import datetime,timezone
from concurrent.futures import ThreadPoolExecutor
from market import collect,minute_reference,request_count
from analysis import forecasts
from history import record
from indicators import indicators
from kraken import collect_kraken
from comparison import compare,source_check
from news import collect_news
from macro_calendar import collect_calendar
from macro import collect_macro
from derivatives import collect_derivatives
from calibration import calibrate
from signals import signal
from paper import run as paper_run
from sheets_sync import sync as sheets_sync
from context_data import context

def main():
    with ThreadPoolExecutor(max_workers=7) as pool:
        futures={k:pool.submit(fn) for k,fn in [("market",collect),("kraken",collect_kraken),("news",collect_news),("calendar",collect_calendar),("macro",collect_macro),("derivatives",collect_derivatives),("context",context)]}
        report=futures["market"].result()
        if not report["series"]:raise RuntimeError("No verified market series")
        for k,f in futures.items():
            if k=="market":continue
            try:report[k]=f.result()
            except Exception as e:report[k+"_error"]=str(e)
    now=datetime.fromisoformat(report["utc"])
    report["forecasts"]=forecasts(report["series"])
    report["indicators"]=indicators(report["series"])
    try:
        ref=minute_reference(now)
        report["reference"]=ref
        for v in report["forecasts"].values():
            if v.get("source")=="Binance BTCUSDC" and v.get("low_pct") is not None:
                v.update(reference_usdc=ref,low_usdc=ref*(1+v["low_pct"]/100),high_usdc=ref*(1+v["high_pct"]/100))
    except Exception as e:report["reference_error"]=str(e)
    report["history"]=record(report)
    ledger=Path("state/history.json")
    calibrate(report["forecasts"],json.loads(ledger.read_text()) if ledger.exists() else [],now)
    report["signal"]=signal(report)
    report["paper"]=paper_run(report)
    if report["paper"].get("open") and not report["paper"]["open"].get("pending"):
        report["signal"]["active_plan"]=report["paper"]["open"]
    report["history_status"]="Rejestr prognoz modelu"
    report["news_status"]="Źródła RSS"
    report["calendar_status"]="BLS / BEA / Fed"
    path=Path("docs/data.json")
    previous=json.loads(path.read_text()) if path.exists() else {}
    report["changes"]=compare(report,previous)
    report["source_check"]=source_check(report)
    report["independent_candles"]=report.get("context",{}).get("kraken_candles",{})
    report["sheets"]=sheets_sync(report)
    report["market_requests"]=request_count()
    report["eco"]={"cached":sum(s.get("cached_count",0) for s in report["series"].values()),"new":sum(s.get("new_count",len(s["points"])) for s in report["series"].values())}
    report["completed_utc"]=datetime.now(timezone.utc).isoformat()
    report["ui_version"]=hashlib.sha256(b"".join(Path("docs",x).read_bytes() for x in ("index.html","app.js","style.css") if Path("docs",x).exists())).hexdigest()[:16]
    path.parent.mkdir(exist_ok=True)
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(report,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    tmp.replace(path)

if __name__=="__main__":
    main()
