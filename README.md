# BTCUSDC — Market Terminal

https://virtuo777.github.io/BTCUSDC/

The terminal connects directly from the browser to the public Binance BTCUSDC spot market-data WebSocket and REST API. Seven candle intervals, OHLCV, EMA 9/21/50, volume, zoom, pan, hover/click BUY/SELL reasons, live trend and seven views. Signals are experimental rules based on **closed** candles; historic markers are a causal reconstruction, not historic live alerts. No trade orders, secrets or paid API required. When no live feed is available, the terminal explicitly labels cached hourly data as archival.

GitHub Actions continues to update the broader context, news, calendar, and V11 model ledger hourly at minute 40 and deploys changes automatically. Live calculations occur when the terminal is open; on return the browser rebuilds the latest history from exchange candles and preserves up to 500 genuinely observed signals locally in that browser. GitHub is not an always-on signal server.

Tests: `python -m unittest discover -s tests -v`; `node tests/test_live_engine.js`; `python tests/smoke_browser.py` (Chrome and a generated docs/data.json needed). The paper simulation is a hypothetical spot proxy, not actual futures trading. Optional private Sheets setup is documented in SHEETS_SETUP.md.
