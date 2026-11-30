-- Quantitative research foundation.
-- Core entities (users, assets, exchanges, strategies, backtest_runs, portfolios,
-- data_providers) are created by the existing Drizzle schema deployment.

CREATE TABLE IF NOT EXISTS market_data_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid REFERENCES data_providers(id) ON DELETE SET NULL,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  adapter_type text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  requires_credentials boolean NOT NULL DEFAULT false,
  rate_limit_rpm integer NOT NULL DEFAULT 60,
  health_status text NOT NULL DEFAULT 'HEALTHY',
  last_checked_at timestamptz,
  config jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS market_instruments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid UNIQUE REFERENCES assets(id) ON DELETE CASCADE,
  exchange_id uuid REFERENCES exchanges(id) ON DELETE SET NULL,
  symbol text NOT NULL UNIQUE,
  base_ticker text NOT NULL,
  name text NOT NULL,
  instrument_type text NOT NULL DEFAULT 'EQUITY',
  currency text NOT NULL DEFAULT 'IDR',
  lot_size integer NOT NULL DEFAULT 100,
  sector_name text,
  is_benchmark boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS market_instruments_base_ticker_idx ON market_instruments(base_ticker);
CREATE INDEX IF NOT EXISTS market_instruments_type_idx ON market_instruments(instrument_type);

CREATE TABLE IF NOT EXISTS market_data_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  source_id uuid REFERENCES market_data_sources(id) ON DELETE SET NULL,
  instrument_id uuid REFERENCES market_instruments(id) ON DELETE SET NULL,
  symbol text NOT NULL,
  timeframe text NOT NULL DEFAULT '1d',
  file_name text,
  rows_total integer NOT NULL DEFAULT 0,
  rows_accepted integer NOT NULL DEFAULT 0,
  rows_rejected integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'COMPLETED',
  validation_summary jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS market_data_imports_user_created_idx ON market_data_imports(user_id, created_at);

CREATE TABLE IF NOT EXISTS market_bars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  instrument_id uuid NOT NULL REFERENCES market_instruments(id) ON DELETE CASCADE,
  source_id uuid REFERENCES market_data_sources(id) ON DELETE SET NULL,
  import_id uuid REFERENCES market_data_imports(id) ON DELETE SET NULL,
  timeframe text NOT NULL DEFAULT '1d',
  bar_timestamp timestamptz NOT NULL,
  bar_date date NOT NULL,
  open numeric(20, 4) NOT NULL,
  high numeric(20, 4) NOT NULL,
  low numeric(20, 4) NOT NULL,
  close numeric(20, 4) NOT NULL,
  adj_close numeric(20, 4) NOT NULL,
  volume numeric(22, 0) NOT NULL DEFAULT 0,
  trading_session text NOT NULL DEFAULT 'IDX_REGULAR',
  data_source text NOT NULL,
  data_quality_status text NOT NULL DEFAULT 'VERIFIED',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT market_bars_instrument_timeframe_timestamp_uq UNIQUE (instrument_id, timeframe, bar_timestamp)
);
CREATE INDEX IF NOT EXISTS market_bars_inst_date_idx ON market_bars(instrument_id, bar_date);

CREATE TABLE IF NOT EXISTS quant_strategies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  legacy_strategy_id uuid REFERENCES strategies(id) ON DELETE SET NULL,
  name text NOT NULL,
  slug text NOT NULL,
  category text NOT NULL DEFAULT 'MOMENTUM',
  universe_default text NOT NULL DEFAULT 'LQ45',
  description text,
  entry_rules jsonb NOT NULL DEFAULT '[]'::jsonb,
  exit_rules jsonb NOT NULL DEFAULT '[]'::jsonb,
  risk_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  active_version integer NOT NULL DEFAULT 1,
  is_template boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT quant_strategies_user_slug_uq UNIQUE (user_id, slug)
);
CREATE INDEX IF NOT EXISTS quant_strategies_user_idx ON quant_strategies(user_id);

CREATE TABLE IF NOT EXISTS strategy_parameters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quant_strategy_id uuid NOT NULL REFERENCES quant_strategies(id) ON DELETE CASCADE,
  strategy_version_id uuid REFERENCES strategy_versions(id) ON DELETE SET NULL,
  param_key text NOT NULL,
  param_label text NOT NULL,
  param_type text NOT NULL DEFAULT 'NUMBER',
  default_value text NOT NULL,
  min_value numeric(18, 6),
  max_value numeric(18, 6),
  step_value numeric(18, 6),
  enum_values jsonb DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT strategy_params_strat_key_uq UNIQUE (quant_strategy_id, param_key)
);

CREATE TABLE IF NOT EXISTS research_experiments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quant_strategy_id uuid REFERENCES quant_strategies(id) ON DELETE SET NULL,
  strategy_version_id uuid REFERENCES strategy_versions(id) ON DELETE SET NULL,
  backtest_run_id uuid REFERENCES backtest_runs(id) ON DELETE SET NULL,
  title text NOT NULL,
  hypothesis text NOT NULL,
  universe text NOT NULL DEFAULT 'LQ45',
  start_date date NOT NULL,
  end_date date NOT NULL,
  seed integer NOT NULL DEFAULT 42,
  data_hash text NOT NULL,
  config_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  metrics_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  conclusion text,
  status text NOT NULL DEFAULT 'REGISTERED',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS research_experiments_user_created_idx ON research_experiments(user_id, created_at);

CREATE TABLE IF NOT EXISTS risk_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  portfolio_id uuid REFERENCES portfolios(id) ON DELETE CASCADE,
  backtest_run_id uuid REFERENCES backtest_runs(id) ON DELETE CASCADE,
  scope text NOT NULL DEFAULT 'PORTFOLIO',
  snapshot_at timestamptz NOT NULL DEFAULT now(),
  var_95_pct numeric(14, 4),
  var_99_pct numeric(14, 4),
  cvar_95_pct numeric(14, 4),
  max_drawdown_pct numeric(14, 4),
  annualized_vol_pct numeric(14, 4),
  sharpe_ratio numeric(12, 4),
  beta numeric(12, 4),
  hhi_concentration numeric(12, 4),
  stress_summary jsonb DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS risk_snapshots_user_at_idx ON risk_snapshots(user_id, snapshot_at);

CREATE TABLE IF NOT EXISTS optimization_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quant_strategy_id uuid REFERENCES quant_strategies(id) ON DELETE SET NULL,
  strategy_version_id uuid REFERENCES strategy_versions(id) ON DELETE SET NULL,
  name text NOT NULL,
  universe text NOT NULL DEFAULT 'LQ45',
  start_date date NOT NULL,
  end_date date NOT NULL,
  objective_metric text NOT NULL DEFAULT 'SHARPE_RATIO',
  param_grid jsonb NOT NULL DEFAULT '{}'::jsonb,
  best_params jsonb DEFAULT '{}'::jsonb,
  best_score numeric(14, 6),
  candidates_evaluated integer NOT NULL DEFAULT 0,
  results_summary jsonb DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'COMPLETED',
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS optimization_runs_user_created_idx ON optimization_runs(user_id, created_at);
