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
