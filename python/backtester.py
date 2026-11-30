#!/usr/bin/env python3
"""
WealthTerminal — Quantitative Backtesting Engine (IDX/BEI)
Pure Python 3.11+ engine supporting point-in-time universe filtering,
look-ahead bias prevention, corporate action/dividend handling, IDX lot sizing (100 shares),
IDX transaction fees & PPh final tax, Walk-Forward OOS validation, and Monte Carlo simulation.
"""

import json
import math
import random
import statistics
import sys
from collections import defaultdict
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple


ENGINE_VERSION = "py-quant-1.0.0"


def parse_date(s: str) -> datetime:
    return datetime.strptime(s[:10], "%Y-%m-%d")


def compute_rsi(closes: List[float], period: int = 14) -> Optional[float]:
    if len(closes) <= period:
        return None
    gains = 0.0
    losses = 0.0
    for i in range(1, period + 1):
        diff = closes[i] - closes[i - 1]
        if diff >= 0:
            gains += diff
        else:
            losses += abs(diff)
    avg_gain = gains / period
    avg_loss = losses / period
    for i in range(period + 1, len(closes)):
        diff = closes[i] - closes[i - 1]
        gain = diff if diff > 0 else 0.0
        loss = abs(diff) if diff < 0 else 0.0
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period
    if avg_loss == 0:
        return 100.0
    rs = avg_gain / avg_loss
    return 100.0 - (100.0 / (1.0 + rs))


def compute_sma(closes: List[float], period: int) -> Optional[float]:
    if len(closes) < period:
        return None
    return sum(closes[-period:]) / period


def compute_metrics_from_curve(
    dates: List[str],
    equity_values: List[float],
    bench_values: List[float],
    risk_free_annual: float = 0.06,
) -> Dict[str, Any]:
    n = len(equity_values)
    if n < 2 or equity_values[0] <= 0:
        return {
            "totalReturnPct": 0.0,
            "cagrPct": 0.0,
            "annualReturnPct": 0.0,
            "benchmarkReturnPct": 0.0,
            "excessReturnPct": 0.0,
            "volatilityPct": 0.0,
            "sharpeRatio": 0.0,
            "sortinoRatio": 0.0,
            "maxDrawdownPct": 0.0,
            "calmarRatio": 0.0,
        }

    daily_returns: List[float] = []
    bench_returns: List[float] = []
    for i in range(1, n):
        prev_e = equity_values[i - 1]
        curr_e = equity_values[i]
        daily_returns.append((curr_e / prev_e - 1.0) if prev_e > 0 else 0.0)
        prev_b = bench_values[i - 1]
        curr_b = bench_values[i]
        bench_returns.append((curr_b / prev_b - 1.0) if prev_b > 0 else 0.0)

    total_ret = (equity_values[-1] / equity_values[0] - 1.0) * 100.0
    bench_ret = (bench_values[-1] / bench_values[0] - 1.0) * 100.0 if bench_values[0] > 0 else 0.0

    days = max(1, (parse_date(dates[-1]) - parse_date(dates[0])).days)
    years = max(days / 365.25, 1.0 / 252.0)
    cagr = ((equity_values[-1] / equity_values[0]) ** (1.0 / years) - 1.0) * 100.0 if equity_values[-1] > 0 else -100.0
    bench_cagr = (
        ((bench_values[-1] / bench_values[0]) ** (1.0 / years) - 1.0) * 100.0
        if bench_values[0] > 0 and bench_values[-1] > 0
        else 0.0
    )

    # Approximate trading observations/year from actual sample frequency
    obs_per_year = max(12.0, len(daily_returns) / years)
    rf_period = risk_free_annual / obs_per_year

    mean_r = statistics.mean(daily_returns) if daily_returns else 0.0
    std_r = statistics.stdev(daily_returns) if len(daily_returns) >= 2 else 0.0
    ann_vol = std_r * math.sqrt(obs_per_year) * 100.0
    ann_ret = mean_r * obs_per_year * 100.0

    sharpe = ((mean_r - rf_period) / std_r) * math.sqrt(obs_per_year) if std_r > 1e-12 else 0.0

    downside = [min(0.0, r - rf_period) ** 2 for r in daily_returns]
    down_dev = math.sqrt(sum(downside) / max(1, len(downside)))
    sortino = ((mean_r - rf_period) / down_dev) * math.sqrt(obs_per_year) if down_dev > 1e-12 else 0.0

    peak = equity_values[0]
    max_dd = 0.0
    for v in equity_values:
        if v > peak:
            peak = v
        dd = ((v - peak) / peak) * 100.0 if peak > 0 else 0.0
        if dd < max_dd:
            max_dd = dd

    calmar = (cagr / abs(max_dd)) if abs(max_dd) > 1e-6 else 0.0

    return {
        "totalReturnPct": round(total_ret, 4),
        "cagrPct": round(cagr, 4),
        "annualReturnPct": round(ann_ret, 4),
        "benchmarkReturnPct": round(bench_ret, 4),
        "excessReturnPct": round(total_ret - bench_ret, 4),
        "benchmarkCagrPct": round(bench_cagr, 4),
        "volatilityPct": round(ann_vol, 4),
        "sharpeRatio": round(sharpe, 4),
        "sortinoRatio": round(sortino, 4),
        "maxDrawdownPct": round(max_dd, 4),
        "calmarRatio": round(calmar, 4),
        "dailyReturns": daily_returns,
    }


def is_eligible_at_date(asset: Dict[str, Any], dt_str: str, universe: str) -> bool:
    listing = asset.get("listingDate")
    delisting = asset.get("delistingDate")
    if listing and dt_str < listing:
        return False
    if delisting and dt_str >= delisting:
        return False
    if universe in ("LQ45", "IDX30", "IDX80", "BLUE_CHIP"):
        hist_windows = asset.get("historicalIndices") or []
        if hist_windows:
            matched = False
            for w in hist_windows:
                if w.get("index") == universe:
                    start = w.get("from", "1900-01-01")
                    end = w.get("to") or "2999-12-31"
                    if start <= dt_str <= end:
                        matched = True
                        break
            if not matched:
                return False
        else:
            membership = asset.get("indicesMembership") or []
            if universe not in membership:
                return False
    return True


def score_asset(
    strategy_type: str,
    asset: Dict[str, Any],
    price_history: List[float],
    custom_weights: Dict[str, float],
    as_of_date: Optional[str] = None,
) -> Optional[float]:
    if len(price_history) < 2:
        return None
    available = [
        item for item in (asset.get("fundamentalsHistory") or [])
        if as_of_date and item.get("availableDate") and item["availableDate"] <= as_of_date
    ]
    latest = max(available, key=lambda item: item["availableDate"], default=None)
    fund = (latest.get("values") or {}) if latest else {}
    per = fund.get("per")
    pbv = fund.get("pbv")
    roe = fund.get("roePct")
    div_yield = fund.get("dividendYieldPct")
    net_margin = fund.get("netMarginPct")
    der = fund.get("der")

    if strategy_type in ("BUY_AND_HOLD", "EQUAL_WEIGHT"):
        return 1.0

    if strategy_type == "VALUE_INVESTING":
        if per is None or per <= 0 or pbv is None or pbv <= 0:
            return None
        return (100.0 / max(per, 1.0)) + (10.0 / max(pbv, 0.2))

    if strategy_type == "DIVIDEND_INVESTING":
        if div_yield is None or div_yield <= 0:
            return None
        return float(div_yield) + (0.05 * float(roe or 0.0))

    if strategy_type == "QUALITY_INVESTING":
        if roe is None:
            return None
        debt_penalty = float(der or 1.0) * 3.0
        return float(roe) + float(net_margin or 0.0) - debt_penalty

    if strategy_type == "MOMENTUM":
        lookback = min(len(price_history) - 1, 60)
        if lookback < 5 or price_history[-1 - lookback] <= 0:
            return None
        return (price_history[-1] / price_history[-1 - lookback] - 1.0) * 100.0

    if strategy_type == "MA_CROSSOVER":
        sma_fast = compute_sma(price_history, min(20, len(price_history)))
        sma_slow = compute_sma(price_history, min(50, len(price_history)))
        if sma_fast is None or sma_slow is None or sma_slow <= 0:
            return None
        if sma_fast <= sma_slow:
            return None
        return ((sma_fast / sma_slow) - 1.0) * 100.0

    if strategy_type == "RSI_MEAN_REVERSION":
        rsi = compute_rsi(price_history, min(14, len(price_history) - 1))
        if rsi is None or rsi > 45.0:
            return None
        return 100.0 - rsi

    # MULTI_FACTOR or CUSTOM
    w_val = float(custom_weights.get("value", 0.35))
    w_mom = float(custom_weights.get("momentum", 0.30))
    w_qual = float(custom_weights.get("quality", 0.35))
    val_score = (10.0 / max(float(per or 15.0), 1.0)) if (per and per > 0) else 0.0
    qual_score = float(roe or 10.0) / 10.0
    lookback = min(len(price_history) - 1, 60)
    mom_score = ((price_history[-1] / price_history[-1 - lookback] - 1.0) * 10.0) if lookback >= 5 else 0.0
    return w_val * val_score + w_qual * qual_score + w_mom * mom_score


def should_rebalance(
    idx: int,
    date_str: str,
    prev_date_str: Optional[str],
    freq: str,
) -> bool:
    if idx == 0:
        return True
    if freq == "NONE":
        return False
    if prev_date_str is None:
        return True
    d_curr = parse_date(date_str)
    d_prev = parse_date(prev_date_str)
    if freq == "MONTHLY":
        return (d_curr.year, d_curr.month) != (d_prev.year, d_prev.month)
    if freq == "QUARTERLY":
        return (d_curr.year, (d_curr.month - 1) // 3) != (d_prev.year, (d_prev.month - 1) // 3)
    if freq == "SEMI_ANNUAL":
        return (d_curr.year, 0 if d_curr.month <= 6 else 1) != (d_prev.year, 0 if d_prev.month <= 6 else 1)
    if freq == "ANNUAL":
        return d_curr.year != d_prev.year
    return False


def run_backtest(payload: Dict[str, Any]) -> Dict[str, Any]:
    logs: List[Dict[str, str]] = []
    strategy_type = payload.get("strategyType", "MOMENTUM")
    universe = payload.get("universe", "LQ45")
    start_date = payload.get("startDate", "2023-01-01")
    end_date = payload.get("endDate", "2026-11-01")
    initial_capital = float(payload.get("initialCapital", 100_000_000))
    monthly_contribution = float(payload.get("monthlyContribution", 0.0))
    rebalance_freq = payload.get("rebalancingFrequency", "MONTHLY")
    max_positions = int(payload.get("maxPositions", 8))
    position_sizing = payload.get("positionSizing", "EQUAL")
    buy_fee_pct = float(payload.get("buyFeePct", 0.0015))
    sell_fee_pct = float(payload.get("sellFeePct", 0.0025))
    slippage_pct = float(payload.get("slippagePct", 0.0010))
    dividend_reinvest = bool(payload.get("dividendReinvestment", True))
    walk_forward_split = float(payload.get("walkForwardSplit", 0.7))
    monte_carlo_runs = int(payload.get("monteCarloRuns", 200))
    seed = int(payload.get("seed", 42))
    custom_weights = payload.get("customWeights") or {}
    lot_size = int(payload.get("lotSize", 100))

    assets = payload.get("assets") or []
    benchmark_prices = payload.get("benchmarkPrices") or []

    logs.append({"level": "INFO", "message": f"Memulai mesin backtest {ENGINE_VERSION} | Strategi: {strategy_type} | Semesta: {universe}"})

    # Build aligned date axis from benchmark + asset prices
    date_set = set()
    asset_price_map: Dict[str, Dict[str, float]] = {}
    asset_vol_map: Dict[str, Dict[str, float]] = {}
    asset_div_map: Dict[str, Dict[str, float]] = defaultdict(dict)
    asset_by_symbol: Dict[str, Dict[str, Any]] = {}

    for a in assets:
        sym = a["symbol"].upper()
        asset_by_symbol[sym] = a
        pm: Dict[str, float] = {}
        vm: Dict[str, float] = {}
        for p in a.get("prices", []):
            d = p["date"][:10]
            if start_date <= d <= end_date and float(p["close"]) > 0:
                pm[d] = float(p["close"])
                vm[d] = float(p.get("volume", 0.0))
                date_set.add(d)
        asset_price_map[sym] = pm
        asset_vol_map[sym] = vm
        for div in a.get("dividends", []):
            ex_d = div["exDate"][:10]
            if start_date <= ex_d <= end_date:
                asset_div_map[sym][ex_d] = float(div["dps"])

    bench_map: Dict[str, float] = {}
    for bp in benchmark_prices:
        d = bp["date"][:10]
        if start_date <= d <= end_date and float(bp["close"]) > 0:
            bench_map[d] = float(bp["close"])
            date_set.add(d)

    dates = sorted(date_set)
    if len(dates) < 5:
        raise ValueError("Data historis tidak mencukupi pada rentang tanggal yang dipilih (minimal 5 hari bursa).")

    # Forward fill missing prices within window ONLY from past observations (no look-ahead)
    last_known_price: Dict[str, float] = {}
    last_bench: Optional[float] = None
    first_bench: Optional[float] = None

    cash = initial_capital
    total_contributed = initial_capital
    holdings: Dict[str, float] = {} # symbol -> shares
    avg_costs: Dict[str, float] = {} # symbol -> cost basis/share
    sector_pnl: Dict[str, float] = defaultdict(float)
    sector_weight_sum: Dict[str, float] = defaultdict(float)

    trades: List[Dict[str, Any]] = []
    equity_curve: List[Dict[str, Any]] = []
    equity_values: List[float] = []
    bench_values: List[float] = []

    gross_profit = 0.0
    gross_loss = 0.0
    win_trades = 0
    closed_trades = 0
    total_traded_notional = 0.0

    # Keep rolling close histories strictly up to t (anti look-ahead)
    rolling_closes: Dict[str, List[float]] = defaultdict(list)

    peak_value = initial_capital
    prev_date: Optional[str] = None
    last_contrib_ym: Optional[Tuple[int, int]] = None

    for idx, dt_str in enumerate(dates):
        d_obj = parse_date(dt_str)
        ym = (d_obj.year, d_obj.month)

        # Monthly capital injection on first trading day of new month
        if idx > 0 and monthly_contribution > 0 and last_contrib_ym is not None and ym != last_contrib_ym:
            cash += monthly_contribution
            total_contributed += monthly_contribution
        last_contrib_ym = ym

        # Update known prices up to dt_str
        for sym, pm in asset_price_map.items():
            if dt_str in pm:
                last_known_price[sym] = pm[dt_str]
                rolling_closes[sym].append(pm[dt_str])

        if dt_str in bench_map:
            last_bench = bench_map[dt_str]
        if first_bench is None and last_bench is not None:
            first_bench = last_bench

        # Process cash dividends on ex-date (10% PPh Final tax)
        for sym, shares in list(holdings.items()):
            if shares > 0 and dt_str in asset_div_map[sym]:
                dps = asset_div_map[sym][dt_str]
                net_div = shares * dps * 0.90
                cash += net_div
                sector = asset_by_symbol[sym].get("sector", "Lainnya")
                sector_pnl[sector] += net_div
                if not dividend_reinvest:
                    pass  # stays in cash; if True, reinvested at next rebalance or immediately if cash allows

        # Handle delisted stock liquidation at last known price
        for sym in list(holdings.keys()):
            if holdings[sym] > 0:
                a = asset_by_symbol[sym]
                delist = a.get("delistingDate")
                if delist and dt_str >= delist and sym in last_known_price:
                    px = last_known_price[sym] * (1.0 - slippage_pct)
                    proceeds = holdings[sym] * px
                    fee = proceeds * sell_fee_pct
                    net = proceeds - fee
                    pnl = net - holdings[sym] * avg_costs.get(sym, px)
                    cash += net
                    trades.append({
                        "date": dt_str,
                        "symbol": sym,
                        "side": "SELL_DELIST",
                        "units": holdings[sym],
                        "price": round(px, 2),
                        "fee": round(fee, 2),
                        "pnl": round(pnl, 2),
                    })
                    del holdings[sym]
                    logs.append({"level": "WARN", "message": f"{dt_str}: Likuidasi paksa saham delisted {sym} @ Rp {px:,.0f}"})

        # Rebalance check
        if should_rebalance(idx, dt_str, prev_date, rebalance_freq):
            # Evaluate universe strictly at dt_str
            candidates: List[Tuple[str, float, float]] = []
            for sym, a in asset_by_symbol.items():
                if not is_eligible_at_date(a, dt_str, universe):
                    continue
                if sym not in last_known_price:
                    continue
                # Liquidity check: skip if zero price
                px = last_known_price[sym]
                if px <= 0:
                    continue
                # Generate signals from data known before today's closing execution price.
                known_closes = rolling_closes[sym][:-1]
                sc = score_asset(
                    strategy_type,
                    a,
                    known_closes,
                    custom_weights,
                    as_of_date=prev_date,
                )
                if sc is not None:
                    # Estimate inverse vol for INV_VOL sizing
                    hist = known_closes[-21:]
                    vol = 0.02
                    if len(hist) >= 5:
                        rets = [(hist[k] / hist[k - 1] - 1.0) for k in range(1, len(hist)) if hist[k - 1] > 0]
                        if len(rets) >= 2:
                            vol = max(0.005, statistics.stdev(rets))
                    candidates.append((sym, sc, vol))

            candidates.sort(key=lambda x: x[1], reverse=True)
            selected = candidates[:max_positions]

            if selected:
                # Compute current equity value
                cur_equity = sum(holdings.get(s, 0.0) * last_known_price.get(s, 0.0) for s in holdings)
                total_nav = cash + cur_equity

                # Target weights
                target_weights: Dict[str, float] = {}
                if position_sizing == "INV_VOL":
                    inv_vols = [1.0 / c[2] for c in selected]
                    tot_iv = sum(inv_vols)
                    for c, iv in zip(selected, inv_vols):
                        target_weights[c[0]] = iv / tot_iv
                elif position_sizing == "SCORE_WEIGHTED":
                    min_sc = min(c[1] for c in selected)
                    pos_scores = [max(0.01, c[1] - min_sc + 1.0) for c in selected]
                    tot_ps = sum(pos_scores)
                    for c, ps in zip(selected, pos_scores):
                        target_weights[c[0]] = ps / tot_ps
                else:
                    w = 1.0 / len(selected)
                    for c in selected:
                        target_weights[c[0]] = w

                # Step A: Sell positions not selected or overweight
                for sym in list(holdings.keys()):
                    shares = holdings[sym]
                    if shares <= 0:
                        continue
                    px = last_known_price.get(sym, 0.0)
                    if px <= 0:
                        continue
                    target_val = total_nav * target_weights.get(sym, 0.0)
                    cur_val = shares * px
                    if sym not in target_weights or cur_val > target_val * 1.05:
                        sell_val = cur_val if sym not in target_weights else (cur_val - target_val)
                        sell_lots = int(sell_val // (px * lot_size))
                        if sym not in target_weights:
                            sell_shares = shares
                        else:
                            sell_shares = min(shares, sell_lots * lot_size)
                        if sell_shares >= lot_size or (sym not in target_weights and sell_shares > 0):
                            exec_px = px * (1.0 - slippage_pct)
                            gross = sell_shares * exec_px
                            fee = gross * sell_fee_pct
                            net = gross - fee
                            cost = sell_shares * avg_costs.get(sym, exec_px)
                            pnl = net - cost
                            cash += net
                            holdings[sym] -= sell_shares
                            if holdings[sym] <= 0:
                                del holdings[sym]
                            total_traded_notional += gross
                            closed_trades += 1
                            if pnl >= 0:
                                gross_profit += pnl
                                win_trades += 1
                            else:
                                gross_loss += abs(pnl)
                            sec = asset_by_symbol[sym].get("sector", "Lainnya")
                            sector_pnl[sec] += pnl
                            trades.append({
                                "date": dt_str,
                                "symbol": sym,
                                "side": "SELL",
                                "units": sell_shares,
                                "price": round(exec_px, 2),
                                "fee": round(fee, 2),
                                "pnl": round(pnl, 2),
                            })

                # Step B: Buy underweight/new positions rounded to IDX lots
                for sym, w in target_weights.items():
                    px = last_known_price.get(sym, 0.0)
                    if px <= 0:
                        continue
                    target_val = total_nav * w * 0.995  # leave tiny fee buffer
                    cur_val = holdings.get(sym, 0.0) * px
                    if target_val > cur_val:
                        needed = min(target_val - cur_val, cash / (1.0 + buy_fee_pct + slippage_pct))
                        exec_px = px * (1.0 + slippage_pct)
                        lots = int(needed // (exec_px * lot_size))
                        buy_shares = lots * lot_size
                        if buy_shares >= lot_size:
                            gross = buy_shares * exec_px
                            fee = gross * buy_fee_pct
                            total_cost = gross + fee
                            if total_cost <= cash:
                                prev_sh = holdings.get(sym, 0.0)
                                prev_cost = prev_sh * avg_costs.get(sym, 0.0)
                                new_sh = prev_sh + buy_shares
                                avg_costs[sym] = (prev_cost + total_cost) / new_sh
                                holdings[sym] = new_sh
                                cash -= total_cost
                                total_traded_notional += gross
                                trades.append({
                                    "date": dt_str,
                                    "symbol": sym,
                                    "side": "BUY",
                                    "units": buy_shares,
                                    "price": round(exec_px, 2),
                                    "fee": round(fee, 2),
                                    "pnl": None,
                                })

        # End-of-day portfolio valuation
        equity_val = 0.0
        for sym, shares in holdings.items():
            px = last_known_price.get(sym, 0.0)
            mv = shares * px
            equity_val += mv
        total_val = cash + equity_val
        if total_val > peak_value:
            peak_value = total_val
        dd_pct = ((total_val - peak_value) / peak_value) * 100.0 if peak_value > 0 else 0.0

        for sym, shares in holdings.items():
            if total_val > 0:
                sec = asset_by_symbol[sym].get("sector", "Lainnya")
                sector_weight_sum[sec] += (shares * last_known_price.get(sym, 0.0)) / total_val

        # Normalized benchmark to initial capital
        b_norm = initial_capital * (last_bench / first_bench) if (first_bench and last_bench) else initial_capital

        equity_values.append(total_val)
        bench_values.append(b_norm)
        equity_curve.append({
            "date": dt_str,
            "portfolioValue": round(total_val, 2),
            "benchmarkValue": round(b_norm, 2),
            "drawdownPct": round(dd_pct, 4),
        })
        prev_date = dt_str

    summary = compute_metrics_from_curve(dates, equity_values, bench_values)

    # Monthly & Annual Returns
    month_groups: Dict[Tuple[int, int], List[float]] = defaultdict(list)
    year_groups: Dict[int, List[Tuple[float, float]]] = defaultdict(list)
    for dt_str, ev, bv in zip(dates, equity_values, bench_values):
        d_obj = parse_date(dt_str)
        month_groups[(d_obj.year, d_obj.month)].append(ev)
        year_groups[d_obj.year].append((ev, bv))

    monthly_returns: List[Dict[str, Any]] = []
    sorted_months = sorted(month_groups.keys())
    prev_m_end: Optional[float] = None
    for ym in sorted_months:
        vals = month_groups[ym]
        start_v = prev_m_end if prev_m_end is not None else vals[0]
        ret = ((vals[-1] / start_v) - 1.0) * 100.0 if start_v > 0 else 0.0
        monthly_returns.append({"year": ym[0], "month": ym[1], "returnPct": round(ret, 2)})
        prev_m_end = vals[-1]

    annual_returns: List[Dict[str, Any]] = []
    prev_y_end: Optional[Tuple[float, float]] = None
    for yr in sorted(year_groups.keys()):
        pairs = year_groups[yr]
        s_e = prev_y_end[0] if prev_y_end else pairs[0][0]
        s_b = prev_y_end[1] if prev_y_end else pairs[0][1]
        p_ret = ((pairs[-1][0] / s_e) - 1.0) * 100.0 if s_e > 0 else 0.0
        b_ret = ((pairs[-1][1] / s_b) - 1.0) * 100.0 if s_b > 0 else 0.0
        annual_returns.append({
            "year": yr,
            "portfolioPct": round(p_ret, 2),
            "benchmarkPct": round(b_ret, 2),
        })
        prev_y_end = pairs[-1]

    # Rolling 20-obs Volatility & Sharpe
    daily_rets = summary.pop("dailyReturns", [])
    rolling_metrics: List[Dict[str, Any]] = []
    window = min(20, max(5, len(daily_rets) // 4))
    if len(daily_rets) >= window:
        for i in range(window, len(daily_rets) + 1):
            sl = daily_rets[i - window : i]
            m = statistics.mean(sl)
            s = statistics.stdev(sl) if len(sl) >= 2 else 0.0
            r_vol = s * math.sqrt(252) * 100.0
            r_sh = ((m - 0.06 / 252.0) / s) * math.sqrt(252) if s > 1e-10 else 0.0
            rolling_metrics.append({
                "date": dates[i],
                "rollingVolatilityPct": round(r_vol, 2),
                "rollingSharpe": round(r_sh, 2),
            })

    # Walk-Forward Out-of-Sample Split
    split_idx = max(2, min(len(dates) - 2, int(len(dates) * walk_forward_split)))
    is_metrics = compute_metrics_from_curve(dates[:split_idx], equity_values[:split_idx], bench_values[:split_idx])
    oos_metrics = compute_metrics_from_curve(dates[split_idx:], equity_values[split_idx:], bench_values[split_idx:])
    walk_forward = {
        "splitDate": dates[split_idx],
        "inSampleReturnPct": is_metrics["totalReturnPct"],
        "outOfSampleReturnPct": oos_metrics["totalReturnPct"],
        "inSampleSharpe": is_metrics["sharpeRatio"],
        "outOfSampleSharpe": oos_metrics["sharpeRatio"],
    }

    # Monte Carlo Bootstrap Simulation on daily returns
    rng = random.Random(seed)
    mc_finals: List[float] = []
    if daily_rets:
        horizon = len(daily_rets)
        for _ in range(max(50, min(monte_carlo_runs, 500))):
            val = initial_capital
            for _step in range(horizon):
                r = rng.choice(daily_rets)
                val *= (1.0 + r)
            mc_finals.append(val)
        mc_finals.sort()
        p10 = mc_finals[int(0.10 * len(mc_finals))]
        p50 = mc_finals[int(0.50 * len(mc_finals))]
        p90 = mc_finals[int(0.90 * len(mc_finals)) - 1]
        prob_loss = (sum(1 for v in mc_finals if v < initial_capital) / len(mc_finals)) * 100.0
    else:
        p10 = p50 = p90 = initial_capital
        prob_loss = 0.0

    monte_carlo = {
        "runs": len(mc_finals),
        "p10FinalValue": round(p10, 2),
        "p50FinalValue": round(p50, 2),
        "p90FinalValue": round(p90, 2),
        "probLossPct": round(prob_loss, 2),
    }

    # Final Positions & Sector Contribution
    final_nav = equity_values[-1]
    final_positions: List[Dict[str, Any]] = []
    for sym, sh in holdings.items():
        mv = sh * last_known_price.get(sym, 0.0)
        final_positions.append({
            "symbol": sym,
            "units": sh,
            "marketValue": round(mv, 2),
            "weightPct": round((mv / final_nav) * 100.0, 2) if final_nav > 0 else 0.0,
        })
    final_positions.sort(key=lambda x: x["marketValue"], reverse=True)

    # Add unrealized sector PnL
    for sym, sh in holdings.items():
        px = last_known_price.get(sym, 0.0)
        sec = asset_by_symbol[sym].get("sector", "Lainnya")
        sector_pnl[sec] += sh * (px - avg_costs.get(sym, px))

    sector_contribution: List[Dict[str, Any]] = []
    for sec in set(list(sector_pnl.keys()) + list(sector_weight_sum.keys())):
        sector_contribution.append({
            "sector": sec,
            "contributionPct": round((sector_pnl[sec] / initial_capital) * 100.0, 2),
            "avgWeightPct": round((sector_weight_sum[sec] / len(dates)) * 100.0, 2),
        })

    win_rate = (win_trades / closed_trades) * 100.0 if closed_trades > 0 else (100.0 if summary["totalReturnPct"] > 0 else 0.0)
    profit_factor = (gross_profit / gross_loss) if gross_loss > 1e-6 else (99.0 if gross_profit > 0 else 1.0)
    avg_nav = statistics.mean(equity_values) if equity_values else initial_capital
    turnover_pct = (total_traded_notional / avg_nav) * 100.0 if avg_nav > 0 else 0.0

    logs.append({
        "level": "INFO",
        "message": f"Backtest selesai: {len(dates)} hari observasi, {len(trades)} eksekusi transaksi, Return {summary['totalReturnPct']:.2f}% vs IHSG {summary['benchmarkReturnPct']:.2f}%.",
    })

    return {
        "engineVersion": ENGINE_VERSION,
        "metrics": {
            **summary,
            "winRatePct": round(win_rate, 2),
            "profitFactor": round(min(profit_factor, 99.99), 2),
            "numTrades": len(trades),
            "turnoverPct": round(turnover_pct, 2),
            "finalValue": round(final_nav, 2),
            "totalContributed": round(total_contributed, 2),
        },
        "equityCurve": equity_curve,
        "monthlyReturns": monthly_returns,
        "annualReturns": annual_returns,
        "rollingMetrics": rolling_metrics,
        "sectorContribution": sector_contribution,
        "trades": trades,
        "finalPositions": final_positions,
        "walkForward": walk_forward,
        "monteCarlo": monte_carlo,
        "logs": logs,
        "disclaimer": "Simulasi historis berbasis data masa lalu bukan jaminan kinerja masa depan. Hasil sudah memperhitungkan asumsi biaya transaksi dan pajak penjualan BEI.",
    }


def main():
    raw = sys.stdin.read()
    if not raw.strip():
        print(json.dumps({"error": "Empty input payload"}))
        sys.exit(1)
    payload = json.loads(raw)
    result = run_backtest(payload)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
