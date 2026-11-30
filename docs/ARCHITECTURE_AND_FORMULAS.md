# WealthTerminal — Architecture, Formulas & Data Operations Guide

## 1. System Architecture
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4, ECharts & TradingView Lightweight Charts v5.
- **Backend API**: Express (`server.ts`) running on port 3000 with Firebase Auth ID token verification (`src/middleware/auth.ts`) and Zod schema validation.
- **Database**: Google Cloud SQL PostgreSQL (`asia-southeast1`) managed via Drizzle ORM (`src/db/schema.ts`, 57 normalized tables, all monetary/price/unit columns typed as `NUMERIC`).
- **Quantitative Engine**: Python 3.11 (`python/backtester.py`) invoked asynchronously via Express `POST /api/backtest/run`.
- **AI Research Narrative (Optional)**: Server-side `@google/genai` (`gemini-4-hydrogen`) grounded strictly on verified database snapshots in 5 transparent sections.

## 2. IDX Financial Formulas & Accounting Rules
- **IDX Lot Standard**: 1 Lot = 100 Shares.
- **Cost Basis (`AVG_COST` & `FIFO`)**:
  - `BUY` / `RIGHTS_ISSUE` / `TRANSFER_IN`: `effectiveCostPerShare = (units * price + feeAmount + taxAmount) / units`.
  - `SELL`: `realizedPnl = (units * price - feeAmount - taxAmount) - costBasisSold`.
  - `STOCK_SPLIT` / `REVERSE_SPLIT` / `BONUS_SHARES`: adjusts units by `ratio` and average cost by `1 / ratio` without altering total cost basis.
  - `DIVIDEND`: credited net of final tax (`gross - feeAmount - taxAmount`) to `cashBalance` and `dividendIncome` without double-counting inside equity cost basis.
- **Returns**:
  - `CAGR = ((EndValue / StartValue) ^ (1 / Years) - 1) * 100`.
  - `TWR = (Π (1 + r_i) - 1) * 100`.
  - `XIRR`: solved via Newton-Raphson with bisection fallback on `[-0.95, 5.0]`.
- **Risk Analytics** (252 IDX trading days/year, default BI Rate `6.0%`):
  - Volatility, Beta (`Cov(Rp, Rb) / Var(Rb)`), Jensen's Alpha, Sharpe Ratio, Sortino Ratio, Max Drawdown, Calmar Ratio, Historical VaR 95%/99%, CVaR 95%, Tracking Error, Information Ratio, HHI Concentration.
- **Valuation Models**:
  - DCF: 5-year FCF projection + Gordon Growth terminal value discounted by WACC; explicitly refuses (`INSUFFICIENT_DATA`) when FCF <= 0 or WACC <= terminalGrowth.
  - DDM: Gordon Growth `D1 / (Ke - g)`.

## 3. Data Providers & Freshness Policy
- **Primary Live Feed**: `YahooFinanceIDXProvider` (`*.JK` & `^JKSE`) triggered via `POST /api/market/sync` or the Data Operations Center (`/data-center`).
- **Baseline Reference**: `IDXOfficialReferenceProvider` covering 24 premier IDX issuers across all 11 IDX-IC sectors.
- **No-Fabrication Guarantee**: On provider timeout/failure, existing verified PostgreSQL records are preserved and stale warnings are surfaced clearly to the user.

## 4. Backup & Restore
- Authenticated users can export full portfolio, ledger, thesis, note, and watchlist snapshots in JSON via `/settings` (`GET /api/backup/export`), or export Excel/CSV/PDF reports from `/reports`.

## 5. Quant Research Foundation
The quant research area at `/quant` is an authenticated hub into existing screener, strategy, backtest, portfolio-risk, and research modules. It adds a validated daily OHLCV import/catalog layer without replacing the existing `assets`, `market_prices`, financial-statement, or backtest-run records. The backtest engine remains Python (`python/backtester.py`) and is invoked by the Express API.

### Data model
```mermaid
erDiagram
  DATA_PROVIDERS ||--o{ MARKET_DATA_SOURCES : supplies
  ASSETS ||--o| MARKET_INSTRUMENTS : represents
  EXCHANGES ||--o{ MARKET_INSTRUMENTS : lists
  MARKET_INSTRUMENTS ||--o{ MARKET_DATA_IMPORTS : receives
  USERS ||--o{ MARKET_DATA_IMPORTS : uploads
  MARKET_INSTRUMENTS ||--o{ MARKET_BARS : has
  MARKET_DATA_IMPORTS ||--o{ MARKET_BARS : records
  USERS ||--o{ QUANT_STRATEGIES : owns
  QUANT_STRATEGIES ||--o{ STRATEGY_PARAMETERS : configures
  USERS ||--o{ RESEARCH_EXPERIMENTS : registers
  BACKTEST_RUNS ||--o{ RESEARCH_EXPERIMENTS : evaluates
  USERS ||--o{ RISK_SNAPSHOTS : owns
  USERS ||--o{ OPTIMIZATION_RUNS : owns
```

`market_bars` preserves unadjusted `close` and provider-supplied `adj_close` separately. Daily bars are uniquely keyed by instrument, timeframe, and timestamp. Imports retain source filename, row counts, status, and validation summary. Strategy, experiment, risk, and optimization tables are an extensible persistence foundation; not every table currently has a dedicated CRUD endpoint.

### API surface
All listed quant routes require authenticated workspace access. Errors use JSON with a stable `error` code and user-facing `message`.

| Method and path | Purpose |
| --- | --- |
| `GET /api/quant/instruments` | Search/list registered quant instruments |
| `GET /api/quant/market-data` | Read daily history for an instrument and date range |
| `GET /api/quant/market-data/validate` | Validate stored market bars and return issues |
| `GET /api/quant/market-data/providers` | Report provider health/configuration |
| `POST /api/quant/market-data/import` | Validate and transactionally import a bounded OHLCV CSV |
| `GET /api/quant/benchmarks` | List supported benchmark series |
| `GET /api/quant/corporate-actions` | Read corporate actions for an instrument |
| `POST /api/backtest/run` | Validate parameters, load historical data, execute and persist a backtest |
| `GET /api/backtests` / `GET /api/backtests/:id` | List and inspect the caller's saved backtests |

CSV import accepts daily date/open/high/low/close/adjusted-close/volume data. Rows with invalid OHLCV values, duplicate dates, or disallowed timestamps are rejected; only the exact rows accepted by validation are written. Upload size and row count are capped by the route schema/parser. Import and bar insertion occur in one database transaction.

### Backtest data integrity and limitations
Signals use price observations known before the current close used for execution. The engine selects the latest fundamental ratio whose period statements' latest `publication_date` is on or before the prior trading date; ratios without a corresponding statement publication date are not used. This avoids applying a current/latest ratio to earlier years. Dividend cash is recognized on ex-date and taxed at the engine's configured 10% assumption.

The existing backtest feed still reads the legacy `market_prices` table; CSV-imported `market_bars` are not yet automatically merged into that engine's input. Adjusted close is retained in the quant data layer, but corporate-action handling and split-adjusted execution prices in the legacy engine are not complete. Results are research estimates, not investment advice or a guarantee of executable prices. Historical index membership is only as complete as stored metadata; incomplete membership can still introduce survivorship bias. Confirm provider licensing, date coverage, corporate-action quality, and fees before relying on results.

### Migration and deployment
`drizzle/0003_quant_research_foundation.sql` creates the quant extension tables/indexes with `IF NOT EXISTS` and references existing `users`, `assets`, `exchanges`, `data_providers`, `strategies`, `strategy_versions`, `backtest_runs`, and `portfolios`. Apply it through the repository's approved Drizzle/PostgreSQL migration process after backup and review; it has not been run automatically by the application. Check the target PostgreSQL version supports `gen_random_uuid()` and that referenced tables have already been deployed. Do not treat a successful app build as proof the schema exists.

Deployment checklist:
1. Apply the reviewed SQL migration to the target database and verify the nine quant tables and indexes exist.
2. Deploy the application with Python 3 available to the server process and the existing DB/auth environment configured.
3. Sign in, verify instrument/history/provider endpoints, import a small known CSV, then confirm accepted/rejected counts and stored bars.
4. Run an authenticated backtest and inspect date coverage, point-in-time fundamentals, benchmark alignment, and saved-run ownership.
5. Monitor API logs and provider status; never describe unavailable database/provider checks as healthy.

Rollback is an operator-controlled database change: stop quant writes and take a backup before dropping any extension tables. Do not drop legacy market or backtest tables, since the current product uses them.