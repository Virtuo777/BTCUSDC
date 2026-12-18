# BTCUSDC V11 ECO

Dashboard: https://virtuo777.github.io/BTCUSDC/

The public GitHub Actions workflow collects BTC/USDC data hourly at minute 40 UTC, runs tests, and deploys GitHub Pages. Display timezone Europe/Warsaw. Scheduled runs are best effort; GitHub can delay or omit runs. Source pushes also trigger tests/deployment. The page polls every minute and displays actual report time, next scheduled time, and stale-data warnings.

- Market: Binance spot BTCUSDC, independently verified Kraken XBTUSDC quotes and candles; five ranges, partial candles labeled; no BTCUSD or BTCUSDT substitution.
- ECO: reuse only closed, aligned candles; reject malformed or incomplete ranges.
- Analysis: experimental transparent trend/ADX/ATR model, actual historical directional accuracy when sufficient non-overlapping samples exist. News and macro context are not fabricated directional signals.
- Paper trading: hypothetical spot proxy with 100 USDC margin, 10x nominal, no actual orders; fees assumed, no genuine futures funding or liquidation model. No real-account advice or guaranteed fills.
- Ledger: public model history and paper simulation only. Technical deployments excluded from production accuracy. Optional private Sheets mirror requires service-account secrets (see SHEETS_SETUP.md).
- External providers can block requests; unavailable data are explicitly flagged. The verified calendar snapshots expire and require new official dates if live access remains blocked.

Tests: `python -m unittest discover -s tests -v`, `node --check docs/app.js`; browser smoke test on code pushes checks all seven tabs, five ranges, and the clock. No paid API is required by default. Never add keys or private data to this public repository.
