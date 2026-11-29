-- WealthTerminal PostgreSQL Analytical Views & Row-Level Security Reference
-- Note: Base tables are managed by Drizzle ORM (src/db/schema.ts) and pushed via cloudsql.UpdateSchema.

CREATE OR REPLACE VIEW v_portfolio_holdings AS
SELECT
  t.user_id,
  t.portfolio_id,
  a.symbol,
  a.name AS asset_name,
  SUM(
    CASE
      WHEN t.tx_type IN ('BUY', 'RIGHTS_ISSUE', 'TRANSFER_IN') THEN t.units
      WHEN t.tx_type IN ('SELL', 'TRANSFER_OUT') THEN -t.units
      ELSE 0
    END
  ) AS net_units,
  SUM(
    CASE
      WHEN t.tx_type = 'DIVIDEND' THEN (t.net_amount)
      ELSE 0
    END
  ) AS net_dividend_idr
FROM transactions t
INNER JOIN assets a ON a.id = t.asset_id
WHERE t.asset_id IS NOT NULL
GROUP BY t.user_id, t.portfolio_id, a.symbol, a.name
HAVING SUM(
  CASE
    WHEN t.tx_type IN ('BUY', 'RIGHTS_ISSUE', 'TRANSFER_IN') THEN t.units
    WHEN t.tx_type IN ('SELL', 'TRANSFER_OUT') THEN -t.units
    ELSE 0
  END
) > 0;

CREATE OR REPLACE VIEW v_portfolio_summary AS
SELECT
  p.id AS portfolio_id,
  p.user_id,
  p.name AS portfolio_name,
  p.cost_basis_method,
  COUNT(DISTINCT t.id) AS transaction_count,
  COALESCE(SUM(CASE WHEN cm.movement_type = 'CREDIT' THEN cm.amount ELSE -cm.amount END), 0) AS cash_balance_idr
FROM portfolios p
LEFT JOIN transactions t ON t.portfolio_id = p.id
LEFT JOIN cash_movements cm ON cm.portfolio_id = p.id
GROUP BY p.id, p.user_id, p.name, p.cost_basis_method;

-- Row-Level Security (RLS) Policy Template for Multi-User PostgreSQL Deployment
ALTER TABLE portfolios ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE watchlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE investment_theses ENABLE ROW LEVEL SECURITY;
ALTER TABLE research_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE backtest_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_isolation_portfolios ON portfolios;
CREATE POLICY user_isolation_portfolios ON portfolios
  USING (user_id::text = current_setting('app.current_user_id', true));

DROP POLICY IF EXISTS user_isolation_transactions ON transactions;
CREATE POLICY user_isolation_transactions ON transactions
  USING (user_id::text = current_setting('app.current_user_id', true));
