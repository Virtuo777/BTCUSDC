import json
from pathlib import Path
from market import collect
from analysis import forecasts
from history import record
from indicators import indicators
from kraken import collect_kraken

def main():
    report=collect()
    if not report["series"]:
        raise RuntimeError("No verified market series")
    try:
        report["kraken"]=collect_kraken()
    except Exception as e:
        report["kraken_error"]=str(e)
    report["forecasts"]=forecasts(report["series"])
    report["signal"]="WSTRZYMAJ SIĘ"
    report["indicators"]=indicators(report["series"])
    report["history"]=record(report)
    report["history_status"]="Rejestr prognoz modelu aktywny"
    report["news_status"]="Nie skonfigurowano źródeł"
    report["calendar_status"]="Nie skonfigurowano źródeł"
    path=Path("docs/data.json")
    path.parent.mkdir(exist_ok=True)
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(report,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    tmp.replace(path)

if __name__=="__main__":
    main()
