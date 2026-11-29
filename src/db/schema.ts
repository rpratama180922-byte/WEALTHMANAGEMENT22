import {
  pgTable,
  uuid,
  text,
  numeric,
  integer,
  boolean,
  timestamp,
  date,
  jsonb,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

// ============================================================================
// 1. USER & SETTINGS
// ============================================================================

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('owner'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const userSettings = pgTable('user_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  baseCurrency: text('base_currency').notNull().default('IDR'),
  costBasisMethod: text('cost_basis_method').notNull().default('AVG_COST'), // AVG_COST | FIFO
  allowShortPositions: boolean('allow_short_positions').notNull().default(false),
  defaultBuyFeePct: numeric('default_buy_fee_pct', { precision: 10, scale: 6 }).notNull().default('0.001500'),
  defaultSellFeePct: numeric('default_sell_fee_pct', { precision: 10, scale: 6 }).notNull().default('0.002500'),
  dividendTaxPct: numeric('dividend_tax_pct', { precision: 10, scale: 6 }).notNull().default('0.100000'),
  riskMaxVolatilityPct: numeric('risk_max_volatility_pct', { precision: 10, scale: 4 }).notNull().default('25.0000'),
  riskMaxSingleStockPct: numeric('risk_max_single_stock_pct', { precision: 10, scale: 4 }).notNull().default('25.0000'),
  riskMaxSectorPct: numeric('risk_max_sector_pct', { precision: 10, scale: 4 }).notNull().default('40.0000'),
  riskMaxDrawdownPct: numeric('risk_max_drawdown_pct', { precision: 10, scale: 4 }).notNull().default('20.0000'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const userPreferences = pgTable('user_preferences', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  theme: text('theme').notNull().default('dark'),
  language: text('language').notNull().default('id'),
  dashboardLayout: jsonb('dashboard_layout').$type<Record<string, unknown>>().default({}),
  technicalConfigs: jsonb('technical_configs').$type<Record<string, unknown>>().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const userSecrets = pgTable(
  'user_secrets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    providerCode: text('provider_code').notNull(),
    encryptedPayload: text('encrypted_payload').notNull(),
    keyHint: text('key_hint'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('user_secrets_user_provider_idx').on(t.userId, t.providerCode)]
);

// ============================================================================
// 2. MARKET MASTER DATA
// ============================================================================

export const exchanges = pgTable('exchanges', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(), // IDX
  name: text('name').notNull(),
  country: text('country').notNull().default('ID'),
  currency: text('currency').notNull().default('IDR'),
  timezone: text('timezone').notNull().default('Asia/Jakarta'),
  lotSize: integer('lot_size').notNull().default(100),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const sectors = pgTable('sectors', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(), // IDX-IC sector code
  name: text('name').notNull(),
  nameId: text('name_id').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const industries = pgTable('industries', {
  id: uuid('id').defaultRandom().primaryKey(),
  sectorId: uuid('sector_id')
    .references(() => sectors.id, { onDelete: 'cascade' })
    .notNull(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  nameId: text('name_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const assets = pgTable(
  'assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    exchangeId: uuid('exchange_id')
      .references(() => exchanges.id)
      .notNull(),
    sectorId: uuid('sector_id').references(() => sectors.id),
    industryId: uuid('industry_id').references(() => industries.id),
    symbol: text('symbol').notNull().unique(), // e.g., BBCA
    yahooSymbol: text('yahoo_symbol').notNull(), // e.g., BBCA.JK
    name: text('name').notNull(),
    assetType: text('asset_type').notNull().default('EQUITY'),
    board: text('board').notNull().default('MAIN'), // MAIN | DEVELOPMENT | ACCELERATION
    currency: text('currency').notNull().default('IDR'),
    lotSize: integer('lot_size').notNull().default(100),
    listingDate: date('listing_date'),
    delistingDate: date('delisting_date'),
    listingStatus: text('listing_status').notNull().default('ACTIVE'), // ACTIVE | SUSPENDED | DELISTED
    isSyariah: boolean('is_syariah').notNull().default(false),
    indicesMembership: jsonb('indices_membership').$type<string[]>().default([]),
    sharesOutstanding: numeric('shares_outstanding', { precision: 22, scale: 0 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('assets_symbol_idx').on(t.symbol), index('assets_sector_idx').on(t.sectorId)]
);

export const assetIdentifiers = pgTable(
  'asset_identifiers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    scheme: text('scheme').notNull(), // ISIN | YAHOO | IDX | BLOOMBERG
    value: text('value').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('asset_identifiers_scheme_val_idx').on(t.scheme, t.value)]
);

export const assetMetadata = pgTable('asset_metadata', {
  id: uuid('id').defaultRandom().primaryKey(),
  assetId: uuid('asset_id')
    .references(() => assets.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  website: text('website'),
  headquarters: text('headquarters'),
  employees: integer('employees'),
  extra: jsonb('extra').$type<Record<string, unknown>>().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tradingCalendars = pgTable(
  'trading_calendars',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    exchangeId: uuid('exchange_id')
      .references(() => exchanges.id, { onDelete: 'cascade' })
      .notNull(),
    tradeDate: date('trade_date').notNull(),
    isOpen: boolean('is_open').notNull().default(true),
    sessionNote: text('session_note'),
  },
  (t) => [uniqueIndex('trading_calendars_exch_date_idx').on(t.exchangeId, t.tradeDate)]
);

// ============================================================================
// 3. PORTFOLIO MANAGEMENT
// ============================================================================

export const portfolios = pgTable(
  'portfolios',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description'),
    strategyType: text('strategy_type').notNull().default('CORE'),
    baseCurrency: text('base_currency').notNull().default('IDR'),
    costBasisMethod: text('cost_basis_method').notNull().default('AVG_COST'),
    benchmarkSymbol: text('benchmark_symbol').notNull().default('^JKSE'),
    isDefault: boolean('is_default').notNull().default(false),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('portfolios_user_idx').on(t.userId)]
);

export const investmentAccounts = pgTable(
  'investment_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    portfolioId: uuid('portfolio_id')
      .references(() => portfolios.id, { onDelete: 'cascade' })
      .notNull(),
    brokerName: text('broker_name').notNull(), // e.g., Stockbit, Mirae Asset, Mandiri Sekuritas, IPOT
    accountCode: text('account_code'),
    rdnBank: text('rdn_bank'), // BCA, Mandiri, BRI, BNI
    buyFeePct: numeric('buy_fee_pct', { precision: 10, scale: 6 }).notNull().default('0.001500'),
    sellFeePct: numeric('sell_fee_pct', { precision: 10, scale: 6 }).notNull().default('0.002500'),
    isSyariah: boolean('is_syariah').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('investment_accounts_portfolio_idx').on(t.portfolioId)]
);

export const portfolioAssets = pgTable(
  'portfolio_assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    portfolioId: uuid('portfolio_id')
      .references(() => portfolios.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    units: numeric('units', { precision: 20, scale: 4 }).notNull().default('0'),
    avgCost: numeric('avg_cost', { precision: 20, scale: 4 }).notNull().default('0'),
    realizedPnl: numeric('realized_pnl', { precision: 22, scale: 4 }).notNull().default('0'),
    dividendReceived: numeric('dividend_received', { precision: 22, scale: 4 }).notNull().default('0'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('portfolio_assets_port_asset_idx').on(t.portfolioId, t.assetId)]
);

export const transactions = pgTable(
  'transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    portfolioId: uuid('portfolio_id')
      .references(() => portfolios.id, { onDelete: 'cascade' })
      .notNull(),
    accountId: uuid('account_id').references(() => investmentAccounts.id, { onDelete: 'set null' }),
    assetId: uuid('asset_id').references(() => assets.id, { onDelete: 'restrict' }),
    txType: text('tx_type').notNull(), // BUY | SELL | DEPOSIT | WITHDRAWAL | DIVIDEND | INTEREST | FEE | TAX | STOCK_SPLIT | RIGHTS_ISSUE | TRANSFER_IN | TRANSFER_OUT
    txDate: timestamp('tx_date', { withTimezone: true }).notNull(),
    units: numeric('units', { precision: 20, scale: 4 }).notNull().default('0'), // shares (1 lot = 100)
    price: numeric('price', { precision: 20, scale: 4 }).notNull().default('0'),
    grossAmount: numeric('gross_amount', { precision: 22, scale: 4 }).notNull().default('0'),
    feeAmount: numeric('fee_amount', { precision: 20, scale: 4 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 20, scale: 4 }).notNull().default('0'),
    netAmount: numeric('net_amount', { precision: 22, scale: 4 }).notNull().default('0'),
    currency: text('currency').notNull().default('IDR'),
    splitRatio: numeric('split_ratio', { precision: 12, scale: 6 }),
    referenceCode: text('reference_code'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('transactions_portfolio_date_idx').on(t.portfolioId, t.txDate),
    index('transactions_user_idx').on(t.userId),
  ]
);

export const transactionFees = pgTable('transaction_fees', {
  id: uuid('id').defaultRandom().primaryKey(),
  transactionId: uuid('transaction_id')
    .references(() => transactions.id, { onDelete: 'cascade' })
    .notNull(),
  feeType: text('fee_type').notNull(), // BROKER | LEVY | VAT | PPH_FINAL | DIVIDEND_TAX
  amount: numeric('amount', { precision: 20, scale: 4 }).notNull(),
});

export const cashMovements = pgTable(
  'cash_movements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    portfolioId: uuid('portfolio_id')
      .references(() => portfolios.id, { onDelete: 'cascade' })
      .notNull(),
    accountId: uuid('account_id').references(() => investmentAccounts.id, { onDelete: 'set null' }),
    transactionId: uuid('transaction_id').references(() => transactions.id, { onDelete: 'cascade' }),
    movementType: text('movement_type').notNull(), // CREDIT | DEBIT
    amount: numeric('amount', { precision: 22, scale: 4 }).notNull(),
    currency: text('currency').notNull().default('IDR'),
    movementDate: timestamp('movement_date', { withTimezone: true }).notNull(),
    description: text('description'),
  },
  (t) => [index('cash_movements_portfolio_idx').on(t.portfolioId, t.movementDate)]
);

export const holdingsSnapshots = pgTable(
  'holdings_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    portfolioId: uuid('portfolio_id')
      .references(() => portfolios.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    snapshotDate: date('snapshot_date').notNull(),
    units: numeric('units', { precision: 20, scale: 4 }).notNull(),
    avgCost: numeric('avg_cost', { precision: 20, scale: 4 }).notNull(),
    marketPrice: numeric('market_price', { precision: 20, scale: 4 }).notNull(),
    marketValue: numeric('market_value', { precision: 22, scale: 4 }).notNull(),
    unrealizedPnl: numeric('unrealized_pnl', { precision: 22, scale: 4 }).notNull(),
  },
  (t) => [uniqueIndex('holdings_snap_port_asset_date_idx').on(t.portfolioId, t.assetId, t.snapshotDate)]
);

export const portfolioSnapshots = pgTable(
  'portfolio_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    portfolioId: uuid('portfolio_id')
      .references(() => portfolios.id, { onDelete: 'cascade' })
      .notNull(),
    snapshotDate: date('snapshot_date').notNull(),
    equityValue: numeric('equity_value', { precision: 22, scale: 4 }).notNull(),
    cashBalance: numeric('cash_balance', { precision: 22, scale: 4 }).notNull(),
    totalValue: numeric('total_value', { precision: 22, scale: 4 }).notNull(),
    investedCapital: numeric('invested_capital', { precision: 22, scale: 4 }).notNull(),
    dailyReturnPct: numeric('daily_return_pct', { precision: 14, scale: 6 }),
    cumulativeReturnPct: numeric('cumulative_return_pct', { precision: 14, scale: 6 }),
  },
  (t) => [uniqueIndex('portfolio_snap_port_date_idx').on(t.portfolioId, t.snapshotDate)]
);

// ============================================================================
// 4. MARKET DATA
// ============================================================================

export const marketPrices = pgTable(
  'market_prices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    priceDate: date('price_date').notNull(),
    open: numeric('open', { precision: 20, scale: 4 }).notNull(),
    high: numeric('high', { precision: 20, scale: 4 }).notNull(),
    low: numeric('low', { precision: 20, scale: 4 }).notNull(),
    close: numeric('close', { precision: 20, scale: 4 }).notNull(),
    adjClose: numeric('adj_close', { precision: 20, scale: 4 }).notNull(),
    volume: numeric('volume', { precision: 22, scale: 0 }).notNull().default('0'),
    tradingValue: numeric('trading_value', { precision: 24, scale: 2 }).notNull().default('0'),
    sourceProvider: text('source_provider').notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('market_prices_asset_date_idx').on(t.assetId, t.priceDate),
    index('market_prices_date_idx').on(t.priceDate),
  ]
);

export const intradayPrices = pgTable(
  'intraday_prices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    timestampUtc: timestamp('timestamp_utc', { withTimezone: true }).notNull(),
    interval: text('interval').notNull().default('15m'),
    open: numeric('open', { precision: 20, scale: 4 }).notNull(),
    high: numeric('high', { precision: 20, scale: 4 }).notNull(),
    low: numeric('low', { precision: 20, scale: 4 }).notNull(),
    close: numeric('close', { precision: 20, scale: 4 }).notNull(),
    volume: numeric('volume', { precision: 22, scale: 0 }).notNull().default('0'),
    sourceProvider: text('source_provider').notNull(),
  },
  (t) => [uniqueIndex('intraday_asset_ts_interval_idx').on(t.assetId, t.timestampUtc, t.interval)]
);

export const marketIndices = pgTable('market_indices', {
  id: uuid('id').defaultRandom().primaryKey(),
  symbol: text('symbol').notNull().unique(), // ^JKSE, ^JKLQ45, IDX30, IDX80
  name: text('name').notNull(),
  description: text('description'),
  currency: text('currency').notNull().default('IDR'),
});

export const indexPrices = pgTable(
  'index_prices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    indexId: uuid('index_id')
      .references(() => marketIndices.id, { onDelete: 'cascade' })
      .notNull(),
    priceDate: date('price_date').notNull(),
    open: numeric('open', { precision: 20, scale: 4 }).notNull(),
    high: numeric('high', { precision: 20, scale: 4 }).notNull(),
    low: numeric('low', { precision: 20, scale: 4 }).notNull(),
    close: numeric('close', { precision: 20, scale: 4 }).notNull(),
    volume: numeric('volume', { precision: 22, scale: 0 }).notNull().default('0'),
    sourceProvider: text('source_provider').notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('index_prices_idx_date').on(t.indexId, t.priceDate)]
);

export const fxRates = pgTable(
  'fx_rates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    baseCurrency: text('base_currency').notNull(),
    quoteCurrency: text('quote_currency').notNull(),
    rateDate: date('rate_date').notNull(),
    rate: numeric('rate', { precision: 20, scale: 6 }).notNull(),
    sourceProvider: text('source_provider').notNull(),
  },
  (t) => [uniqueIndex('fx_rates_pair_date_idx').on(t.baseCurrency, t.quoteCurrency, t.rateDate)]
);

export const marketStatistics = pgTable(
  'market_statistics',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    statDate: date('stat_date').notNull(),
    marketCap: numeric('market_cap', { precision: 24, scale: 2 }),
    avgVolume30d: numeric('avg_volume_30d', { precision: 22, scale: 0 }),
    high52w: numeric('high_52w', { precision: 20, scale: 4 }),
    low52w: numeric('low_52w', { precision: 20, scale: 4 }),
    beta1y: numeric('beta_1y', { precision: 10, scale: 4 }),
    sourceProvider: text('source_provider').notNull(),
  },
  (t) => [uniqueIndex('market_stats_asset_date_idx').on(t.assetId, t.statDate)]
);

export const priceAdjustments = pgTable('price_adjustments', {
  id: uuid('id').defaultRandom().primaryKey(),
  assetId: uuid('asset_id')
    .references(() => assets.id, { onDelete: 'cascade' })
    .notNull(),
  effectiveDate: date('effective_date').notNull(),
  adjustmentFactor: numeric('adjustment_factor', { precision: 16, scale: 8 }).notNull(),
  reason: text('reason').notNull(),
});

// ============================================================================
// 5. FUNDAMENTAL DATA
// ============================================================================

export const companyProfiles = pgTable('company_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  assetId: uuid('asset_id')
    .references(() => assets.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  overview: text('overview').notNull(),
  businessSegments: jsonb('business_segments').$type<Array<{ name: string; revenueSharePct: number }>>().default([]),
  management: jsonb('management').$type<Array<{ name: string; role: string }>>().default([]),
  competitiveLandscape: text('competitive_landscape'),
  auditor: text('auditor'),
  sourceProvider: text('source_provider').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const financialPeriods = pgTable(
  'financial_periods',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fiscalYear: integer('fiscal_year').notNull(),
    fiscalQuarter: integer('fiscal_quarter').notNull(), // 0 = Annual, 1-4 = Quarterly
    periodType: text('period_type').notNull(), // ANNUAL | QUARTERLY | TTM
    periodEndDate: date('period_end_date').notNull(),
    label: text('label').notNull(),
  },
  (t) => [uniqueIndex('financial_periods_yr_q_type_idx').on(t.fiscalYear, t.fiscalQuarter, t.periodType)]
);

export const financialStatements = pgTable(
  'financial_statements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    periodId: uuid('period_id')
      .references(() => financialPeriods.id, { onDelete: 'cascade' })
      .notNull(),
    statementType: text('statement_type').notNull(), // INCOME | BALANCE | CASHFLOW
    currency: text('currency').notNull().default('IDR'),
    publicationDate: date('publication_date').notNull(),
    sourceProvider: text('source_provider').notNull(),
    isAudited: boolean('is_audited').notNull().default(true),
  },
  (t) => [uniqueIndex('fin_stmt_asset_period_type_idx').on(t.assetId, t.periodId, t.statementType)]
);

export const financialStatementItems = pgTable(
  'financial_statement_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    statementId: uuid('statement_id')
      .references(() => financialStatements.id, { onDelete: 'cascade' })
      .notNull(),
    lineCode: text('line_code').notNull(),
    lineName: text('line_name').notNull(),
    amount: numeric('amount', { precision: 24, scale: 2 }).notNull(),
    displayOrder: integer('display_order').notNull().default(0),
  },
  (t) => [uniqueIndex('fin_stmt_items_stmt_code_idx').on(t.statementId, t.lineCode)]
);

export const financialRatios = pgTable(
  'financial_ratios',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    periodId: uuid('period_id')
      .references(() => financialPeriods.id, { onDelete: 'cascade' })
      .notNull(),
    asOfDate: date('as_of_date').notNull(),
    per: numeric('per', { precision: 14, scale: 4 }),
    pbv: numeric('pbv', { precision: 14, scale: 4 }),
    peg: numeric('peg', { precision: 14, scale: 4 }),
    evEbitda: numeric('ev_ebitda', { precision: 14, scale: 4 }),
    roePct: numeric('roe_pct', { precision: 12, scale: 4 }),
    roaPct: numeric('roa_pct', { precision: 12, scale: 4 }),
    roicPct: numeric('roic_pct', { precision: 12, scale: 4 }),
    der: numeric('der', { precision: 12, scale: 4 }),
    currentRatio: numeric('current_ratio', { precision: 12, scale: 4 }),
    grossMarginPct: numeric('gross_margin_pct', { precision: 12, scale: 4 }),
    operatingMarginPct: numeric('operating_margin_pct', { precision: 12, scale: 4 }),
    netMarginPct: numeric('net_margin_pct', { precision: 12, scale: 4 }),
    revenueGrowthPct: numeric('revenue_growth_pct', { precision: 12, scale: 4 }),
    epsGrowthPct: numeric('eps_growth_pct', { precision: 12, scale: 4 }),
    netIncomeGrowthPct: numeric('net_income_growth_pct', { precision: 12, scale: 4 }),
    dividendYieldPct: numeric('dividend_yield_pct', { precision: 12, scale: 4 }),
    payoutRatioPct: numeric('payout_ratio_pct', { precision: 12, scale: 4 }),
    eps: numeric('eps', { precision: 16, scale: 4 }),
    bvps: numeric('bvps', { precision: 16, scale: 4 }),
    freeCashFlow: numeric('free_cash_flow', { precision: 24, scale: 2 }),
    sourceProvider: text('source_provider').notNull(),
  },
  (t) => [uniqueIndex('fin_ratios_asset_period_idx').on(t.assetId, t.periodId)]
);

export const shareholders = pgTable('shareholders', {
  id: uuid('id').defaultRandom().primaryKey(),
  assetId: uuid('asset_id')
    .references(() => assets.id, { onDelete: 'cascade' })
    .notNull(),
  holderName: text('holder_name').notNull(),
  holderType: text('holder_type').notNull(), // CONTROLLING | INSTITUTIONAL | PUBLIC | TREASURY
  shares: numeric('shares', { precision: 22, scale: 0 }).notNull(),
  ownershipPct: numeric('ownership_pct', { precision: 8, scale: 4 }).notNull(),
  asOfDate: date('as_of_date').notNull(),
});

export const earningsEvents = pgTable('earnings_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  assetId: uuid('asset_id')
    .references(() => assets.id, { onDelete: 'cascade' })
    .notNull(),
  eventDate: date('event_date').notNull(),
  fiscalPeriod: text('fiscal_period').notNull(),
  epsActual: numeric('eps_actual', { precision: 16, scale: 4 }),
  epsEstimate: numeric('eps_estimate', { precision: 16, scale: 4 }),
  revenueActual: numeric('revenue_actual', { precision: 24, scale: 2 }),
});

// ============================================================================
// 6. DIVIDEND & CORPORATE ACTIONS
// ============================================================================

export const dividends = pgTable(
  'dividends',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    fiscalYear: integer('fiscal_year').notNull(),
    dividendType: text('dividend_type').notNull().default('FINAL'), // INTERIM | FINAL | SPECIAL
    dps: numeric('dps', { precision: 16, scale: 4 }).notNull(),
    currency: text('currency').notNull().default('IDR'),
    cumDate: date('cum_date'),
    exDate: date('ex_date').notNull(),
    recordingDate: date('recording_date'),
    paymentDate: date('payment_date'),
    sourceProvider: text('source_provider').notNull(),
  },
  (t) => [uniqueIndex('dividends_asset_ex_type_idx').on(t.assetId, t.exDate, t.dividendType)]
);

export const dividendPayments = pgTable('dividend_payments', {
  id: uuid('id').defaultRandom().primaryKey(),
  portfolioId: uuid('portfolio_id')
    .references(() => portfolios.id, { onDelete: 'cascade' })
    .notNull(),
  dividendId: uuid('dividend_id')
    .references(() => dividends.id, { onDelete: 'cascade' })
    .notNull(),
  transactionId: uuid('transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
  eligibleUnits: numeric('eligible_units', { precision: 20, scale: 4 }).notNull(),
  grossAmount: numeric('gross_amount', { precision: 22, scale: 4 }).notNull(),
  taxAmount: numeric('tax_amount', { precision: 22, scale: 4 }).notNull(),
  netAmount: numeric('net_amount', { precision: 22, scale: 4 }).notNull(),
  paidAt: date('paid_at').notNull(),
});

export const corporateActions = pgTable('corporate_actions', {
  id: uuid('id').defaultRandom().primaryKey(),
  assetId: uuid('asset_id')
    .references(() => assets.id, { onDelete: 'cascade' })
    .notNull(),
  actionType: text('action_type').notNull(), // STOCK_SPLIT | REVERSE_SPLIT | RIGHTS_ISSUE | BONUS_SHARES | CASH_DIVIDEND
  announcementDate: date('announcement_date'),
  effectiveDate: date('effective_date').notNull(),
  ratioNumerator: numeric('ratio_numerator', { precision: 14, scale: 4 }),
  ratioDenominator: numeric('ratio_denominator', { precision: 14, scale: 4 }),
  exercisePrice: numeric('exercise_price', { precision: 20, scale: 4 }),
  description: text('description').notNull(),
  sourceProvider: text('source_provider').notNull(),
});

export const stockSplits = pgTable('stock_splits', {
  id: uuid('id').defaultRandom().primaryKey(),
  assetId: uuid('asset_id')
    .references(() => assets.id, { onDelete: 'cascade' })
    .notNull(),
  effectiveDate: date('effective_date').notNull(),
  oldShares: numeric('old_shares', { precision: 12, scale: 4 }).notNull(),
  newShares: numeric('new_shares', { precision: 12, scale: 4 }).notNull(),
  isReverse: boolean('is_reverse').notNull().default(false),
});

export const rightsIssues = pgTable('rights_issues', {
  id: uuid('id').defaultRandom().primaryKey(),
  assetId: uuid('asset_id')
    .references(() => assets.id, { onDelete: 'cascade' })
    .notNull(),
  cumDate: date('cum_date'),
  exDate: date('ex_date').notNull(),
  oldShares: numeric('old_shares', { precision: 12, scale: 4 }).notNull(),
  newRights: numeric('new_rights', { precision: 12, scale: 4 }).notNull(),
  exercisePrice: numeric('exercise_price', { precision: 20, scale: 4 }).notNull(),
});

// ============================================================================
// 7. RESEARCH
// ============================================================================

export const watchlists = pgTable('watchlists', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const watchlistItems = pgTable(
  'watchlist_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    watchlistId: uuid('watchlist_id')
      .references(() => watchlists.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    targetBuyPrice: numeric('target_buy_price', { precision: 20, scale: 4 }),
    targetSellPrice: numeric('target_sell_price', { precision: 20, scale: 4 }),
    note: text('note'),
    addedAt: timestamp('added_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('watchlist_items_wl_asset_idx').on(t.watchlistId, t.assetId)]
);

export const investmentTheses = pgTable('investment_theses', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  assetId: uuid('asset_id').references(() => assets.id, { onDelete: 'set null' }),
  portfolioId: uuid('portfolio_id').references(() => portfolios.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  conviction: text('conviction').notNull().default('MEDIUM'), // HIGH | MEDIUM | LOW
  horizon: text('horizon').notNull().default('1-3 Tahun'),
  targetPrice: numeric('target_price', { precision: 20, scale: 4 }),
  entryRationale: text('entry_rationale').notNull(),
  exitRationale: text('exit_rationale'),
  riskFactors: text('risk_factors').notNull(),
  catalysts: text('catalysts'),
  status: text('status').notNull().default('ACTIVE'), // ACTIVE | CLOSED | WATCHING
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const researchNotes = pgTable('research_notes', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  thesisId: uuid('thesis_id').references(() => investmentTheses.id, { onDelete: 'set null' }),
  assetId: uuid('asset_id').references(() => assets.id, { onDelete: 'set null' }),
  portfolioId: uuid('portfolio_id').references(() => portfolios.id, { onDelete: 'set null' }),
  transactionId: uuid('transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
  backtestRunId: uuid('backtest_run_id'),
  title: text('title').notNull(),
  category: text('category').notNull().default('RESEARCH'), // RESEARCH | ENTRY | EXIT | POST_MORTEM | CATALYST
  content: text('content').notNull(),
  tags: jsonb('tags').$type<string[]>().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const customScreeners = pgTable('custom_screeners', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description'),
  logicOperator: text('logic_operator').notNull().default('AND'), // AND | OR
  conditions: jsonb('conditions').$type<Array<Record<string, unknown>>>().notNull(),
  customFormula: text('custom_formula'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const alerts = pgTable('alerts', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  assetId: uuid('asset_id')
    .references(() => assets.id, { onDelete: 'cascade' })
    .notNull(),
  conditionType: text('condition_type').notNull(), // PRICE_ABOVE | PRICE_BELOW | RSI_BELOW | RSI_ABOVE
  thresholdValue: numeric('threshold_value', { precision: 20, scale: 4 }).notNull(),
  isTriggered: boolean('is_triggered').notNull().default(false),
  triggeredAt: timestamp('triggered_at', { withTimezone: true }),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const portfolioAlertRules = pgTable(
  'portfolio_alert_rules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    portfolioId: uuid('portfolio_id')
      .references(() => portfolios.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    direction: text('direction').notNull(), // DROP_BELOW | TARGET_PROFIT_ABOVE
    metric: text('metric').notNull(), // PRICE | PNL_PCT
    thresholdValue: numeric('threshold_value', { precision: 20, scale: 4 }).notNull(),
    cooldownMinutes: integer('cooldown_minutes').notNull().default(60),
    isActive: boolean('is_active').notNull().default(true),
    lastTriggeredAt: timestamp('last_triggered_at', { withTimezone: true }),
    lastEvaluatedAt: timestamp('last_evaluated_at', { withTimezone: true }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('portfolio_alert_rules_user_port_idx').on(t.userId, t.portfolioId)]
);

export const portfolioNotifications = pgTable(
  'portfolio_notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    portfolioId: uuid('portfolio_id')
      .references(() => portfolios.id, { onDelete: 'cascade' })
      .notNull(),
    ruleId: uuid('rule_id')
      .references(() => portfolioAlertRules.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    symbol: text('symbol').notNull(),
    direction: text('direction').notNull(), // DROP_BELOW | TARGET_PROFIT_ABOVE
    metric: text('metric').notNull(), // PRICE | PNL_PCT
    thresholdValue: numeric('threshold_value', { precision: 20, scale: 4 }).notNull(),
    observedPrice: numeric('observed_price', { precision: 20, scale: 4 }).notNull(),
    observedPnlPct: numeric('observed_pnl_pct', { precision: 12, scale: 4 }),
    severity: text('severity').notNull(), // warning | positive
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    readAt: timestamp('read_at', { withTimezone: true }),
    triggeredAt: timestamp('triggered_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('portfolio_notifications_user_triggered_idx').on(t.userId, t.triggeredAt)]
);

export const portfolioTargets = pgTable(
  'portfolio_targets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    portfolioId: uuid('portfolio_id')
      .references(() => portfolios.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    targetWeightPct: numeric('target_weight_pct', { precision: 8, scale: 4 }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('portfolio_targets_port_asset_idx').on(t.portfolioId, t.assetId)]
);

export const benchmarkDefinitions = pgTable('benchmark_definitions', {
  id: uuid('id').defaultRandom().primaryKey(),
  symbol: text('symbol').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  indexId: uuid('index_id').references(() => marketIndices.id, { onDelete: 'set null' }),
});

// ============================================================================
// 8. BACKTESTING
// ============================================================================

export const strategies = pgTable('strategies', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  strategyType: text('strategy_type').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const strategyVersions = pgTable('strategy_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  strategyId: uuid('strategy_id')
    .references(() => strategies.id, { onDelete: 'cascade' })
    .notNull(),
  versionNumber: integer('version_number').notNull().default(1),
  parameters: jsonb('parameters').$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const backtestRuns = pgTable('backtest_runs', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  strategyId: uuid('strategy_id').references(() => strategies.id, { onDelete: 'set null' }),
  strategyVersionId: uuid('strategy_version_id').references(() => strategyVersions.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  strategyType: text('strategy_type').notNull(),
  universe: text('universe').notNull(),
  startDate: date('start_date').notNull(),
  endDate: date('end_date').notNull(),
  initialCapital: numeric('initial_capital', { precision: 22, scale: 2 }).notNull(),
  engineVersion: text('engine_version').notNull().default('py-quant-1.0.0'),
  parameters: jsonb('parameters').$type<Record<string, unknown>>().notNull(),
  dataReferences: jsonb('data_references').$type<Record<string, unknown>>().notNull().default({}),
  status: text('status').notNull().default('COMPLETED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const backtestMetrics = pgTable('backtest_metrics', {
  id: uuid('id').defaultRandom().primaryKey(),
  runId: uuid('run_id')
    .references(() => backtestRuns.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  totalReturnPct: numeric('total_return_pct', { precision: 14, scale: 4 }).notNull(),
  cagrPct: numeric('cagr_pct', { precision: 14, scale: 4 }).notNull(),
  annualReturnPct: numeric('annual_return_pct', { precision: 14, scale: 4 }).notNull(),
  benchmarkReturnPct: numeric('benchmark_return_pct', { precision: 14, scale: 4 }).notNull(),
  excessReturnPct: numeric('excess_return_pct', { precision: 14, scale: 4 }).notNull(),
  volatilityPct: numeric('volatility_pct', { precision: 14, scale: 4 }).notNull(),
  sharpeRatio: numeric('sharpe_ratio', { precision: 12, scale: 4 }).notNull(),
  sortinoRatio: numeric('sortino_ratio', { precision: 12, scale: 4 }).notNull(),
  maxDrawdownPct: numeric('max_drawdown_pct', { precision: 14, scale: 4 }).notNull(),
  calmarRatio: numeric('calmar_ratio', { precision: 12, scale: 4 }).notNull(),
  winRatePct: numeric('win_rate_pct', { precision: 12, scale: 4 }).notNull(),
  profitFactor: numeric('profit_factor', { precision: 12, scale: 4 }).notNull(),
  numTrades: integer('num_trades').notNull(),
  turnoverPct: numeric('turnover_pct', { precision: 14, scale: 4 }).notNull(),
  extendedAnalytics: jsonb('extended_analytics').$type<Record<string, unknown>>().default({}),
});

export const backtestEquityCurves = pgTable(
  'backtest_equity_curves',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    runId: uuid('run_id')
      .references(() => backtestRuns.id, { onDelete: 'cascade' })
      .notNull(),
    curveDate: date('curve_date').notNull(),
    portfolioValue: numeric('portfolio_value', { precision: 22, scale: 2 }).notNull(),
    benchmarkValue: numeric('benchmark_value', { precision: 22, scale: 2 }).notNull(),
    drawdownPct: numeric('drawdown_pct', { precision: 12, scale: 4 }).notNull(),
  },
  (t) => [uniqueIndex('bt_equity_run_date_idx').on(t.runId, t.curveDate)]
);

export const backtestTrades = pgTable('backtest_trades', {
  id: uuid('id').defaultRandom().primaryKey(),
  runId: uuid('run_id')
    .references(() => backtestRuns.id, { onDelete: 'cascade' })
    .notNull(),
  tradeDate: date('trade_date').notNull(),
  symbol: text('symbol').notNull(),
  side: text('side').notNull(),
  units: numeric('units', { precision: 20, scale: 4 }).notNull(),
  price: numeric('price', { precision: 20, scale: 4 }).notNull(),
  fee: numeric('fee', { precision: 20, scale: 4 }).notNull(),
  pnl: numeric('pnl', { precision: 22, scale: 4 }),
});

export const backtestPositions = pgTable('backtest_positions', {
  id: uuid('id').defaultRandom().primaryKey(),
  runId: uuid('run_id')
    .references(() => backtestRuns.id, { onDelete: 'cascade' })
    .notNull(),
  symbol: text('symbol').notNull(),
  units: numeric('units', { precision: 20, scale: 4 }).notNull(),
  marketValue: numeric('market_value', { precision: 22, scale: 2 }).notNull(),
  weightPct: numeric('weight_pct', { precision: 10, scale: 4 }).notNull(),
});

export const backtestLogs = pgTable('backtest_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  runId: uuid('run_id')
    .references(() => backtestRuns.id, { onDelete: 'cascade' })
    .notNull(),
  logLevel: text('log_level').notNull().default('INFO'),
  message: text('message').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// ============================================================================
// 9. DATA OPERATIONS
// ============================================================================

export const dataProviders = pgTable('data_providers', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(), // YAHOO_IDX | IDX_OFFICIAL | FUNDAMENTAL_FEED | BI_MACRO
  name: text('name').notNull(),
  providerType: text('provider_type').notNull(),
  priority: integer('priority').notNull().default(1),
  capabilities: jsonb('capabilities').$type<string[]>().notNull(),
  isEnabled: boolean('is_enabled').notNull().default(true),
  healthStatus: text('health_status').notNull().default('HEALTHY'), // HEALTHY | DEGRADED | DOWN
  lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
  lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
  lastError: text('last_error'),
});

export const providerMappings = pgTable(
  'provider_mappings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    providerId: uuid('provider_id')
      .references(() => dataProviders.id, { onDelete: 'cascade' })
      .notNull(),
    assetId: uuid('asset_id')
      .references(() => assets.id, { onDelete: 'cascade' })
      .notNull(),
    externalSymbol: text('external_symbol').notNull(),
  },
  (t) => [uniqueIndex('provider_mappings_prov_asset_idx').on(t.providerId, t.assetId)]
);

export const dataSyncJobs = pgTable('data_sync_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  providerCode: text('provider_code').notNull(),
  jobType: text('job_type').notNull(), // DAILY_PRICES | UNIVERSE | INDICES | DIVIDENDS | FUNDAMENTALS
  status: text('status').notNull(), // RUNNING | SUCCESS | PARTIAL | FAILED
  recordsProcessed: integer('records_processed').notNull().default(0),
  recordsRejected: integer('records_rejected').notNull().default(0),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  errorSummary: text('error_summary'),
});

export const dataSyncLogs = pgTable('data_sync_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  jobId: uuid('job_id')
    .references(() => dataSyncJobs.id, { onDelete: 'cascade' })
    .notNull(),
  level: text('level').notNull(),
  symbol: text('symbol'),
  message: text('message').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const dataQualityIssues = pgTable('data_quality_issues', {
  id: uuid('id').defaultRandom().primaryKey(),
  assetId: uuid('asset_id').references(() => assets.id, { onDelete: 'set null' }),
  providerCode: text('provider_code').notNull(),
  issueType: text('issue_type').notNull(), // STALE_DATA | MISSING_VALUE | OUTLIER | INVALID_PRICE | DUPLICATE | SYMBOL_ERROR
  severity: text('severity').notNull().default('WARNING'),
  description: text('description').notNull(),
  detectedAt: timestamp('detected_at', { withTimezone: true }).defaultNow().notNull(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
});

export const dataSourceObservations = pgTable('data_source_observations', {
  id: uuid('id').defaultRandom().primaryKey(),
  providerCode: text('provider_code').notNull(),
  entityType: text('entity_type').notNull(),
  entityKey: text('entity_key').notNull(),
  observedAt: timestamp('observed_at', { withTimezone: true }).defaultNow().notNull(),
  payloadHash: text('payload_hash').notNull(),
  isValid: boolean('is_valid').notNull().default(true),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('audit_logs_user_created_idx').on(t.userId, t.createdAt)]
);

// ============================================================================
// 10. QUANTITATIVE RESEARCH INFRASTRUCTURE
// ============================================================================

export const marketDataSources = pgTable('market_data_sources', {
  id: uuid('id').defaultRandom().primaryKey(),
  providerId: uuid('provider_id').references(() => dataProviders.id, { onDelete: 'set null' }),
  code: text('code').notNull().unique(), // YAHOO_FINANCE | IDX_OFFICIAL | CSV_IMPORT | HISTORICAL_DB
  name: text('name').notNull(),
  adapterType: text('adapter_type').notNull(), // API | VENDOR_FEED | CSV | DATABASE
  isActive: boolean('is_active').notNull().default(true),
  requiresCredentials: boolean('requires_credentials').notNull().default(false),
  rateLimitRpm: integer('rate_limit_rpm').notNull().default(60),
  healthStatus: text('health_status').notNull().default('HEALTHY'), // HEALTHY | DEGRADED | STANDBY | DOWN
  lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
  config: jsonb('config').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const marketInstruments = pgTable(
  'market_instruments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assetId: uuid('asset_id').references(() => assets.id, { onDelete: 'cascade' }).unique(),
    exchangeId: uuid('exchange_id').references(() => exchanges.id, { onDelete: 'set null' }),
    symbol: text('symbol').notNull().unique(), // e.g., BBCA.JK or ^JKSE
    baseTicker: text('base_ticker').notNull(), // e.g., BBCA
    name: text('name').notNull(),
    instrumentType: text('instrument_type').notNull().default('EQUITY'), // EQUITY | INDEX | ETF | FX
    currency: text('currency').notNull().default('IDR'),
    lotSize: integer('lot_size').notNull().default(100),
    sectorName: text('sector_name'),
    isBenchmark: boolean('is_benchmark').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('market_instruments_base_ticker_idx').on(t.baseTicker),
    index('market_instruments_type_idx').on(t.instrumentType),
  ]
);

export const marketDataImports = pgTable(
  'market_data_imports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    sourceId: uuid('source_id').references(() => marketDataSources.id, { onDelete: 'set null' }),
    instrumentId: uuid('instrument_id').references(() => marketInstruments.id, { onDelete: 'set null' }),
    symbol: text('symbol').notNull(),
    timeframe: text('timeframe').notNull().default('1d'),
    fileName: text('file_name'),
    rowsTotal: integer('rows_total').notNull().default(0),
    rowsAccepted: integer('rows_accepted').notNull().default(0),
    rowsRejected: integer('rows_rejected').notNull().default(0),
    status: text('status').notNull().default('COMPLETED'), // COMPLETED | PARTIAL | FAILED
    validationSummary: jsonb('validation_summary').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('market_data_imports_user_created_idx').on(t.userId, t.createdAt)]
);

export const marketBars = pgTable(
  'market_bars',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    instrumentId: uuid('instrument_id')
      .references(() => marketInstruments.id, { onDelete: 'cascade' })
      .notNull(),
    sourceId: uuid('source_id').references(() => marketDataSources.id, { onDelete: 'set null' }),
    importId: uuid('import_id').references(() => marketDataImports.id, { onDelete: 'set null' }),
    timeframe: text('timeframe').notNull().default('1d'), // 1d | 1w | 15m
    barTimestamp: timestamp('bar_timestamp', { withTimezone: true }).notNull(),
    barDate: date('bar_date').notNull(),
    open: numeric('open', { precision: 20, scale: 4 }).notNull(),
    high: numeric('high', { precision: 20, scale: 4 }).notNull(),
    low: numeric('low', { precision: 20, scale: 4 }).notNull(),
    close: numeric('close', { precision: 20, scale: 4 }).notNull(),
    adjClose: numeric('adj_close', { precision: 20, scale: 4 }).notNull(),
    volume: numeric('volume', { precision: 22, scale: 0 }).notNull().default('0'),
    tradingSession: text('trading_session').notNull().default('IDX_REGULAR'), // IDX_REGULAR | IDX_SESSION_1 | IDX_SESSION_2 | INDEX_CLOSE
    dataSource: text('data_source').notNull(),
    dataQualityStatus: text('data_quality_status').notNull().default('VERIFIED'), // VERIFIED | ADJUSTED | OUTLIER_FLAGGED | IMPORTED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('market_bars_inst_tf_ts_idx').on(t.instrumentId, t.timeframe, t.barTimestamp),
    index('market_bars_inst_date_idx').on(t.instrumentId, t.barDate),
  ]
);

export const quantStrategies = pgTable(
  'quant_strategies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    legacyStrategyId: uuid('legacy_strategy_id').references(() => strategies.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    category: text('category').notNull().default('MOMENTUM'), // TREND | MOMENTUM | MEAN_REVERSION | VALUE | QUALITY | MULTI_FACTOR
    universeDefault: text('universe_default').notNull().default('LQ45'),
    description: text('description'),
    entryRules: jsonb('entry_rules').$type<Array<Record<string, unknown>>>().notNull().default([]),
    exitRules: jsonb('exit_rules').$type<Array<Record<string, unknown>>>().notNull().default([]),
    riskRules: jsonb('risk_rules').$type<Record<string, unknown>>().notNull().default({}),
    activeVersion: integer('active_version').notNull().default(1),
    isTemplate: boolean('is_template').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('quant_strategies_user_idx').on(t.userId),
    uniqueIndex('quant_strategies_user_slug_idx').on(t.userId, t.slug),
  ]
);

export const strategyParameters = pgTable(
  'strategy_parameters',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    quantStrategyId: uuid('quant_strategy_id')
      .references(() => quantStrategies.id, { onDelete: 'cascade' })
      .notNull(),
    strategyVersionId: uuid('strategy_version_id').references(() => strategyVersions.id, { onDelete: 'set null' }),
    paramKey: text('param_key').notNull(),
    paramLabel: text('param_label').notNull(),
    paramType: text('param_type').notNull().default('NUMBER'), // NUMBER | INTEGER | BOOLEAN | ENUM
    defaultValue: text('default_value').notNull(),
    minValue: numeric('min_value', { precision: 18, scale: 6 }),
    maxValue: numeric('max_value', { precision: 18, scale: 6 }),
    stepValue: numeric('step_value', { precision: 18, scale: 6 }),
    enumValues: jsonb('enum_values').$type<string[]>().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('strategy_params_strat_key_idx').on(t.quantStrategyId, t.paramKey)]
);

export const researchExperiments = pgTable(
  'research_experiments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    quantStrategyId: uuid('quant_strategy_id').references(() => quantStrategies.id, { onDelete: 'set null' }),
    strategyVersionId: uuid('strategy_version_id').references(() => strategyVersions.id, { onDelete: 'set null' }),
    backtestRunId: uuid('backtest_run_id').references(() => backtestRuns.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    hypothesis: text('hypothesis').notNull(),
    universe: text('universe').notNull().default('LQ45'),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    seed: integer('seed').notNull().default(42),
    dataHash: text('data_hash').notNull(),
    configSnapshot: jsonb('config_snapshot').$type<Record<string, unknown>>().notNull().default({}),
    metricsSnapshot: jsonb('metrics_snapshot').$type<Record<string, unknown>>().notNull().default({}),
    conclusion: text('conclusion'),
    status: text('status').notNull().default('REGISTERED'), // REGISTERED | RUNNING | COMPLETED | ARCHIVED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('research_experiments_user_created_idx').on(t.userId, t.createdAt)]
);

export const riskSnapshots = pgTable(
  'risk_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    portfolioId: uuid('portfolio_id').references(() => portfolios.id, { onDelete: 'cascade' }),
    backtestRunId: uuid('backtest_run_id').references(() => backtestRuns.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull().default('PORTFOLIO'), // PORTFOLIO | BACKTEST | STRATEGY
    snapshotAt: timestamp('snapshot_at', { withTimezone: true }).defaultNow().notNull(),
    var95Pct: numeric('var_95_pct', { precision: 14, scale: 4 }),
    var99Pct: numeric('var_99_pct', { precision: 14, scale: 4 }),
    cvar95Pct: numeric('cvar_95_pct', { precision: 14, scale: 4 }),
    maxDrawdownPct: numeric('max_drawdown_pct', { precision: 14, scale: 4 }),
    annualizedVolPct: numeric('annualized_vol_pct', { precision: 14, scale: 4 }),
    sharpeRatio: numeric('sharpe_ratio', { precision: 12, scale: 4 }),
    beta: numeric('beta', { precision: 12, scale: 4 }),
    hhiConcentration: numeric('hhi_concentration', { precision: 12, scale: 4 }),
    stressSummary: jsonb('stress_summary').$type<Record<string, unknown>>().default({}),
  },
  (t) => [index('risk_snapshots_user_at_idx').on(t.userId, t.snapshotAt)]
);

export const optimizationRuns = pgTable(
  'optimization_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    quantStrategyId: uuid('quant_strategy_id').references(() => quantStrategies.id, { onDelete: 'set null' }),
    strategyVersionId: uuid('strategy_version_id').references(() => strategyVersions.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    universe: text('universe').notNull().default('LQ45'),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    objectiveMetric: text('objective_metric').notNull().default('SHARPE_RATIO'), // SHARPE_RATIO | CAGR | CALMAR_RATIO | SORTINO_RATIO
    paramGrid: jsonb('param_grid').$type<Record<string, unknown>>().notNull().default({}),
    bestParams: jsonb('best_params').$type<Record<string, unknown>>().default({}),
    bestScore: numeric('best_score', { precision: 14, scale: 6 }),
    candidatesEvaluated: integer('candidates_evaluated').notNull().default(0),
    resultsSummary: jsonb('results_summary').$type<Array<Record<string, unknown>>>().default([]),
    status: text('status').notNull().default('COMPLETED'), // QUEUED | RUNNING | COMPLETED | FAILED | CANCELLED
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [index('optimization_runs_user_created_idx').on(t.userId, t.createdAt)]
);

