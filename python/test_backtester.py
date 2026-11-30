import unittest
from datetime import datetime, timedelta
from backtester import run_backtest, score_asset


class TestBacktester(unittest.TestCase):
    def setUp(self):
        base = datetime(2025, 1, 2)
        dates = [(base + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(60)]
        self.dates = dates
        self.assets = [
            {
                "symbol": "BBCA",
                "sector": "Keuangan",
                "listingDate": "2000-05-31",
                "indicesMembership": ["LQ45", "IDX30"],
                "historicalIndices": [{"index": "LQ45", "from": "2010-01-01", "to": None}],
                "fundamentalsHistory": [{"availableDate": "2024-12-31", "values": {"per": 22.0, "pbv": 4.2, "roePct": 21.0, "dividendYieldPct": 2.8, "netMarginPct": 48.0, "der": 4.5}}],
                "dividends": [{"exDate": dates[30], "dps": 200}],
                "prices": [{"date": d, "close": 9000 + i * 25, "volume": 50_000_000} for i, d in enumerate(dates)],
            },
            {
                "symbol": "ASII",
                "sector": "Perindustrian",
                "listingDate": "1990-04-04",
                "indicesMembership": ["LQ45", "IDX30"],
                "historicalIndices": [{"index": "LQ45", "from": "2010-01-01", "to": None}],
                "fundamentalsHistory": [{"availableDate": "2024-12-31", "values": {"per": 7.5, "pbv": 1.1, "roePct": 16.5, "dividendYieldPct": 7.2, "netMarginPct": 10.5, "der": 0.9}}],
                "dividends": [],
                "prices": [{"date": d, "close": 5000 + i * 10, "volume": 30_000_000} for i, d in enumerate(dates)],
            },
            {
                "symbol": "DELISTED_CO",
                "sector": "Konsumer",
                "listingDate": "2015-01-01",
                "delistingDate": dates[25],
                "indicesMembership": ["LQ45"],
                "historicalIndices": [{"index": "LQ45", "from": "2020-01-01", "to": dates[25]}],
                "fundamentalsHistory": [{"availableDate": "2024-12-31", "values": {"per": 5.0, "pbv": 0.8, "roePct": 12.0, "dividendYieldPct": 1.0, "netMarginPct": 5.0, "der": 1.2}}],
                "dividends": [],
                "prices": [{"date": d, "close": 1000, "volume": 1_000_000} for d in dates[:26]],
            },
        ]
        self.bench = [{"date": d, "close": 7000 + i * 8} for i, d in enumerate(dates)]

    def test_reproducible_momentum_backtest_with_delisting(self):
        payload = {
            "strategyType": "MOMENTUM",
            "universe": "LQ45",
            "startDate": self.dates[0],
            "endDate": self.dates[-1],
            "initialCapital": 100_000_000,
            "rebalancingFrequency": "MONTHLY",
            "maxPositions": 2,
            "buyFeePct": 0.0015,
            "sellFeePct": 0.0025,
            "slippagePct": 0.001,
            "seed": 42,
            "assets": self.assets,
            "benchmarkPrices": self.bench,
        }
        res1 = run_backtest(payload)
        res2 = run_backtest(payload)
        self.assertEqual(res1["metrics"]["totalReturnPct"], res2["metrics"]["totalReturnPct"])
        self.assertEqual(res1["monteCarlo"]["p50FinalValue"], res2["monteCarlo"]["p50FinalValue"])
        self.assertGreater(res1["metrics"]["numTrades"], 0)
        self.assertEqual(len(res1["equityCurve"]), len(self.dates))
        self.assertIn("walkForward", res1)
        self.assertIn("disclaimer", res1)

    def test_value_strategy_selects_low_per_pbv(self):
        payload = {
            "strategyType": "VALUE_INVESTING",
            "universe": "ALL_IDX",
            "startDate": self.dates[0],
            "endDate": self.dates[-1],
            "initialCapital": 100_000_000,
            "rebalancingFrequency": "MONTHLY",
            "maxPositions": 1,
            "assets": self.assets[:2],
            "benchmarkPrices": self.bench,
        }
        res = run_backtest(payload)
        bought = [t["symbol"] for t in res["trades"] if t["side"] == "BUY"]
        self.assertIn("ASII", bought)

    def test_fundamental_score_uses_only_data_published_by_as_of_date(self):
        asset = {
            "fundamentalsHistory": [
                {"availableDate": "2025-02-01", "values": {"per": 20.0, "pbv": 3.0}},
                {"availableDate": "2025-03-01", "values": {"per": 5.0, "pbv": 1.0}},
            ]
        }
        history = [100.0, 101.0, 102.0]
        before_publication = score_asset("VALUE_INVESTING", asset, history, {}, "2025-02-28")
        after_publication = score_asset("VALUE_INVESTING", asset, history, {}, "2025-03-01")
        self.assertAlmostEqual(before_publication or 0, (100 / 20) + (10 / 3))
        self.assertAlmostEqual(after_publication or 0, (100 / 5) + (10 / 1))

    def test_backtest_does_not_use_static_latest_fundamentals_when_point_in_time_history_is_requested(self):
        asset = {
            "fundamentals": {"per": 1.0, "pbv": 0.1},
            "fundamentalsHistory": [],
        }
        self.assertIsNone(score_asset("VALUE_INVESTING", asset, [10.0, 11.0], {}, None))

    def test_momentum_signal_does_not_use_the_execution_day_close(self):
        dates = [(datetime(2024, 11, 26) + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(6)]
        prices = [100.0] * 5 + [200.0]
        asset = {
            "symbol": "SPIKE",
            "listingDate": "2000-01-01",
            "prices": [{"date": date, "close": close, "volume": 1_000_000} for date, close in zip(dates, prices)],
        }
        result = run_backtest({
            "strategyType": "MOMENTUM",
            "universe": "ALL_IDX",
            "startDate": dates[0],
            "endDate": dates[-1],
            "initialCapital": 10_000_000,
            "rebalancingFrequency": "MONTHLY",
            "maxPositions": 1,
            "assets": [asset],
            "benchmarkPrices": [{"date": date, "close": 100.0} for date in dates],
        })
        self.assertFalse(any(trade["side"] == "BUY" for trade in result["trades"]))


if __name__ == "__main__":
    unittest.main()
