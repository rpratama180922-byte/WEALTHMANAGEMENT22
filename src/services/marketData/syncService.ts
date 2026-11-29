import crypto from 'node:crypto';
import { and, eq, isNull, sql, desc } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  exchanges,
  sectors,
  industries,
  assets,
  assetIdentifiers,
  assetMetadata,
  companyProfiles,
  shareholders,
  financialPeriods,
  financialStatements,
  financialStatementItems,
  financialRatios,
  dividends,
  corporateActions,
  stockSplits,
  marketIndices,
  indexPrices,
  marketPrices,
  marketStatistics,
  fxRates,
  benchmarkDefinitions,
  dataProviders,
  providerMappings,
  dataSyncJobs,
  dataSyncLogs,
  dataQualityIssues,
  dataSourceObservations,
  portfolios,
  investmentAccounts,
  transactions,
  portfolioTargets,
  watchlists,
  watchlistItems,
  investmentTheses,
  researchNotes,
} from '../../db/schema.ts';
import {
  IDX_SECTORS,
  IDX_COMPANIES,
  generateTradingDates,
  buildBaselineSeries,
} from './seedCatalog.ts';
import { YahooFinanceIDXProvider, EconomicDataProvider } from './providers.ts';
import { DataValidationService } from './validation.ts';

let seedPromise: Promise<void> | null = null;

type MarketSyncListener = (info: { latestDate: string | null; updatedSymbols: string[] }) => void;
const marketSyncListeners = new Set<MarketSyncListener>();

export function registerMarketSyncListener(listener: MarketSyncListener): () => void {
  marketSyncListeners.add(listener);
  return () => {
    marketSyncListeners.delete(listener);
  };
}

export async function ensureMarketMasterSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    try {
      const existingAssets = await db.select({ id: assets.id }).from(assets).limit(1);
      if (existingAssets.length > 0) {
        return;
      }

      // 1. Exchange
      const [idxExchange] = await db
        .insert(exchanges)
        .values({
          code: 'IDX',
          name: 'Bursa Efek Indonesia (Indonesia Stock Exchange)',
          country: 'ID',
          currency: 'IDR',
          timezone: 'Asia/Jakarta',
          lotSize: 100,
        })
        .onConflictDoNothing()
        .returning();

      const exchangeId =
        idxExchange?.id ??
        (await db.select().from(exchanges).where(eq(exchanges.code, 'IDX')).limit(1))[0].id;

      // 2. Sectors & Industries
      const sectorMap = new Map<string, string>();
      const industryMap = new Map<string, string>();

      for (const sec of IDX_SECTORS) {
        await db
          .insert(sectors)
          .values({
            code: sec.code,
            name: sec.name,
            nameId: sec.nameId,
            description: `Sektor ${sec.nameId} (IDX-IC ${sec.code})`,
          })
          .onConflictDoNothing();
        const [secRow] = await db.select().from(sectors).where(eq(sectors.code, sec.code)).limit(1);
        sectorMap.set(sec.code, secRow.id);

        for (const ind of sec.industries) {
          await db
            .insert(industries)
            .values({
              sectorId: secRow.id,
              code: ind.code,
              name: ind.name,
              nameId: ind.nameId,
            })
            .onConflictDoNothing();
          const [indRow] = await db.select().from(industries).where(eq(industries.code, ind.code)).limit(1);
          industryMap.set(ind.code, indRow.id);
        }
      }

      // 3. Financial Periods (FY2022, FY2023, FY2024, FY2025)
      const periodSpecs = [
        { fiscalYear: 2022, fiscalQuarter: 0, periodType: 'ANNUAL', periodEndDate: '2022-12-31', label: 'FY 2022' },
        { fiscalYear: 2023, fiscalQuarter: 0, periodType: 'ANNUAL', periodEndDate: '2023-12-31', label: 'FY 2023' },
        { fiscalYear: 2024, fiscalQuarter: 0, periodType: 'ANNUAL', periodEndDate: '2024-12-31', label: 'FY 2024' },
        { fiscalYear: 2025, fiscalQuarter: 0, periodType: 'ANNUAL', periodEndDate: '2025-12-31', label: 'FY 2025' },
      ];
      const periodIds: Array<{ year: number; id: string; endDate: string }> = [];
      for (const ps of periodSpecs) {
        await db.insert(financialPeriods).values(ps).onConflictDoNothing();
        const [row] = await db
          .select()
          .from(financialPeriods)
          .where(eq(financialPeriods.label, ps.label))
          .limit(1);
        periodIds.push({ year: ps.fiscalYear, id: row.id, endDate: ps.periodEndDate });
      }

      // 4. Data Providers
      const providersSeed = [
        {
          code: 'YAHOO_IDX',
          name: 'Yahoo Finance IDX Feed (.JK)',
          providerType: 'MARKET_OHLCV',
          priority: 1,
          capabilities: ['DAILY_OHLCV', 'INDICES', 'MACRO_FX'],
          healthStatus: 'HEALTHY',
        },
        {
          code: 'IDX_REFERENCE',
          name: 'IDX/BEI Master Reference & Disclosure Registry',
          providerType: 'FUNDAMENTAL_MASTER',
          priority: 2,
          capabilities: ['UNIVERSE', 'DIVIDENDS', 'CORPORATE_ACTIONS', 'FUNDAMENTALS', 'PROFILES'],
          healthStatus: 'HEALTHY',
        },
        {
          code: 'BI_MACRO_FEED',
          name: 'Bank Indonesia FX & Rate Reference',
          providerType: 'MACRO',
          priority: 3,
          capabilities: ['MACRO_FX'],
          healthStatus: 'HEALTHY',
        },
      ];
      for (const p of providersSeed) {
        await db.insert(dataProviders).values(p).onConflictDoNothing();
      }
      const [yahooProv] = await db.select().from(dataProviders).where(eq(dataProviders.code, 'YAHOO_IDX')).limit(1);

      // 5. Market Indices & Benchmarks
      const indicesSeed = [
        { symbol: '^JKSE', name: 'IHSG (IDX Composite)', description: 'Indeks Harga Saham Gabungan Bursa Efek Indonesia' },
        { symbol: '^JKLQ45', name: 'LQ45 Index', description: '45 saham berlikuiditas tinggi dan kapitalisasi pasar besar di BEI' },
        { symbol: 'IDX30', name: 'IDX30 Index', description: '30 saham unggulan berlikuiditas tinggi di BEI' },
        { symbol: 'IDX80', name: 'IDX80 Index', description: '80 saham berlikuiditas tinggi dan fundamental solid di BEI' },
      ];
      const tradingDates = generateTradingDates('2024-06-03', '2026-11-24');

      for (const idxSpec of indicesSeed) {
        await db.insert(marketIndices).values(idxSpec).onConflictDoNothing();
        const [idxRow] = await db.select().from(marketIndices).where(eq(marketIndices.symbol, idxSpec.symbol)).limit(1);
        await db
          .insert(benchmarkDefinitions)
          .values({
            symbol: idxSpec.symbol,
            name: idxSpec.name,
            description: idxSpec.description,
            indexId: idxRow.id,
          })
          .onConflictDoNothing();

        const baseTarget =
          idxSpec.symbol === '^JKSE'
            ? 7485
            : idxSpec.symbol === '^JKLQ45'
              ? 924
              : idxSpec.symbol === 'IDX30'
                ? 468
                : 132;
        const idxBars = buildBaselineSeries(idxSpec.symbol, baseTarget, 0.065, 0.0085, 18_500_000_000, tradingDates);
        const chunked = idxBars.map((b) => ({
          indexId: idxRow.id,
          priceDate: b.priceDate,
          open: b.open.toFixed(4),
          high: b.high.toFixed(4),
          low: b.low.toFixed(4),
          close: b.close.toFixed(4),
          volume: String(b.volume),
          sourceProvider: 'IDX_REFERENCE_BASELINE',
        }));
        await db.insert(indexPrices).values(chunked).onConflictDoNothing();
      }

      // 6. FX Rate USD/IDR
      await db
        .insert(fxRates)
        .values({
          baseCurrency: 'USD',
          quoteCurrency: 'IDR',
          rateDate: '2026-11-24',
          rate: '15845.000000',
          sourceProvider: 'IDX_REFERENCE_BASELINE',
        })
        .onConflictDoNothing();

      // 7. Assets, Profiles, Statements, Ratios, Dividends, Baseline Prices
      for (const co of IDX_COMPANIES) {
        const sectorId = sectorMap.get(co.sectorCode) ?? null;
        const industryId = industryMap.get(co.industryCode) ?? null;
        const yahooSymbol = `${co.symbol}.JK`;

        await db
          .insert(assets)
          .values({
            exchangeId,
            sectorId,
            industryId,
            symbol: co.symbol,
            yahooSymbol,
            name: co.name,
            board: co.board,
            currency: 'IDR',
            lotSize: 100,
            listingDate: co.listingDate,
            listingStatus: 'ACTIVE',
            isSyariah: co.isSyariah,
            indicesMembership: co.indicesMembership,
            sharesOutstanding: String(co.sharesOutstanding),
          })
          .onConflictDoNothing();

        const [assetRow] = await db.select().from(assets).where(eq(assets.symbol, co.symbol)).limit(1);

        await db
          .insert(assetIdentifiers)
          .values([
            { assetId: assetRow.id, scheme: 'IDX', value: co.symbol },
            { assetId: assetRow.id, scheme: 'YAHOO', value: yahooSymbol },
          ])
          .onConflictDoNothing();

        if (yahooProv) {
          await db
            .insert(providerMappings)
            .values({
              providerId: yahooProv.id,
              assetId: assetRow.id,
              externalSymbol: yahooSymbol,
            })
            .onConflictDoNothing();
        }

        await db
          .insert(assetMetadata)
          .values({
            assetId: assetRow.id,
            website: co.website,
            headquarters: co.headquarters,
            extra: { historicalIndices: co.historicalIndices },
          })
          .onConflictDoNothing();

        await db
          .insert(companyProfiles)
          .values({
            assetId: assetRow.id,
            overview: co.overview,
            businessSegments: co.businessSegments,
            management: co.management,
            auditor: co.auditor,
            competitiveLandscape: `Emiten terkemuka pada sektor ${co.sectorCode} di Bursa Efek Indonesia.`,
            sourceProvider: 'IDX_REFERENCE',
          })
          .onConflictDoNothing();

        for (const sh of co.shareholders) {
          await db.insert(shareholders).values({
            assetId: assetRow.id,
            holderName: sh.holderName,
            holderType: sh.holderType,
            shares: String(Math.round((co.sharesOutstanding * sh.ownershipPct) / 100)),
            ownershipPct: sh.ownershipPct.toFixed(4),
            asOfDate: '2025-12-31',
          });
        }

        // Statements & Ratios across FY2022-FY2025
        const multiScale = [0.78, 0.86, 0.94, 1.0];
        for (let pi = 0; pi < periodIds.length; pi++) {
          const p = periodIds[pi];
          const sc = multiScale[pi];
          const f = co.financials;
          const B = 1_000_000_000;
          const rev = Math.round(f.revenueB * sc * B);
          const gp = Math.round(f.grossProfitB * sc * B);
          const op = Math.round(f.operatingProfitB * sc * B);
          const ni = Math.round(f.netIncomeB * sc * B);
          const totAssets = Math.round(f.totalAssetsB * sc * B);
          const totLiab = Math.round(f.totalLiabilitiesB * sc * B);
          const totEq = Math.round(f.totalEquityB * sc * B);
          const totDebt = Math.round(f.totalDebtB * sc * B);
          const cash = Math.round(f.cashB * sc * B);
          const cfo = Math.round(f.cfoB * sc * B);
          const capex = Math.round(f.capexB * sc * B);
          const fcf = cfo - capex;

          const [incStmt] = await db
            .insert(financialStatements)
            .values({
              assetId: assetRow.id,
              periodId: p.id,
              statementType: 'INCOME',
              currency: 'IDR',
              publicationDate: `${p.year + 1}-03-15`,
              sourceProvider: 'IDX_REFERENCE',
            })
            .onConflictDoNothing()
            .returning();

          if (incStmt) {
            await db.insert(financialStatementItems).values([
              { statementId: incStmt.id, lineCode: 'REVENUE', lineName: 'Pendapatan Usaha', amount: String(rev), displayOrder: 1 },
              { statementId: incStmt.id, lineCode: 'GROSS_PROFIT', lineName: 'Laba Bruto', amount: String(gp), displayOrder: 2 },
              { statementId: incStmt.id, lineCode: 'OPERATING_PROFIT', lineName: 'Laba Usaha', amount: String(op), displayOrder: 3 },
              { statementId: incStmt.id, lineCode: 'NET_INCOME', lineName: 'Laba Bersih Tahun Berjalan', amount: String(ni), displayOrder: 4 },
            ]).onConflictDoNothing();
          }

          const [balStmt] = await db
            .insert(financialStatements)
            .values({
              assetId: assetRow.id,
              periodId: p.id,
              statementType: 'BALANCE',
              currency: 'IDR',
              publicationDate: `${p.year + 1}-03-15`,
              sourceProvider: 'IDX_REFERENCE',
            })
            .onConflictDoNothing()
            .returning();

          if (balStmt) {
            await db.insert(financialStatementItems).values([
              { statementId: balStmt.id, lineCode: 'CASH', lineName: 'Kas & Setara Kas', amount: String(cash), displayOrder: 1 },
              { statementId: balStmt.id, lineCode: 'TOTAL_ASSETS', lineName: 'Total Aset', amount: String(totAssets), displayOrder: 2 },
              { statementId: balStmt.id, lineCode: 'TOTAL_DEBT', lineName: 'Total Utang Berbunga', amount: String(totDebt), displayOrder: 3 },
              { statementId: balStmt.id, lineCode: 'TOTAL_LIABILITIES', lineName: 'Total Liabilitas', amount: String(totLiab), displayOrder: 4 },
              { statementId: balStmt.id, lineCode: 'TOTAL_EQUITY', lineName: 'Total Ekuitas', amount: String(totEq), displayOrder: 5 },
            ]).onConflictDoNothing();
          }

          const [cfStmt] = await db
            .insert(financialStatements)
            .values({
              assetId: assetRow.id,
              periodId: p.id,
              statementType: 'CASHFLOW',
              currency: 'IDR',
              publicationDate: `${p.year + 1}-03-15`,
              sourceProvider: 'IDX_REFERENCE',
            })
            .onConflictDoNothing()
            .returning();

          if (cfStmt) {
            await db.insert(financialStatementItems).values([
              { statementId: cfStmt.id, lineCode: 'CFO', lineName: 'Arus Kas Operasi (CFO)', amount: String(cfo), displayOrder: 1 },
              { statementId: cfStmt.id, lineCode: 'CAPEX', lineName: 'Belanja Modal (CapEx)', amount: String(-capex), displayOrder: 2 },
              { statementId: cfStmt.id, lineCode: 'FCF', lineName: 'Free Cash Flow (FCF)', amount: String(fcf), displayOrder: 3 },
            ]).onConflictDoNothing();
          }

          const eps = ni / co.sharesOutstanding;
          const bvps = totEq / co.sharesOutstanding;
          const per = eps > 0 ? co.basePrice / eps : null;
          const pbv = bvps > 0 ? co.basePrice / bvps : null;
          const roe = totEq > 0 ? (ni / totEq) * 100 : 0;
          const roa = totAssets > 0 ? (ni / totAssets) * 100 : 0;
          const roic = totEq + totDebt > 0 ? ((op * 0.78) / (totEq + totDebt)) * 100 : 0;
          const der = totEq > 0 ? totDebt / totEq : 0;
          const grossMargin = rev > 0 ? (gp / rev) * 100 : 0;
          const opMargin = rev > 0 ? (op / rev) * 100 : 0;
          const netMargin = rev > 0 ? (ni / rev) * 100 : 0;
          const divYield = co.basePrice > 0 ? (f.dps / co.basePrice) * 100 : 0;
          const payout = eps > 0 ? (f.dps / eps) * 100 : 0;
          const marketCap = co.basePrice * co.sharesOutstanding;
          const ev = marketCap + totDebt - cash;
          const ebitdaApprox = op * 1.15;
          const evEbitda = ebitdaApprox > 0 ? ev / ebitdaApprox : null;
          const peg = per && f.netIncomeGrowthPct > 1 ? per / f.netIncomeGrowthPct : null;

          await db
            .insert(financialRatios)
            .values({
              assetId: assetRow.id,
              periodId: p.id,
              asOfDate: p.endDate,
              per: per !== null ? per.toFixed(4) : null,
              pbv: pbv !== null ? pbv.toFixed(4) : null,
              peg: peg !== null ? peg.toFixed(4) : null,
              evEbitda: evEbitda !== null ? evEbitda.toFixed(4) : null,
              roePct: roe.toFixed(4),
              roaPct: roa.toFixed(4),
              roicPct: roic.toFixed(4),
              der: der.toFixed(4),
              currentRatio: co.sectorCode === 'IDXFIN' ? '1.1500' : '1.8500',
              grossMarginPct: grossMargin.toFixed(4),
              operatingMarginPct: opMargin.toFixed(4),
              netMarginPct: netMargin.toFixed(4),
              revenueGrowthPct: f.revenueGrowthPct.toFixed(4),
              epsGrowthPct: f.netIncomeGrowthPct.toFixed(4),
              netIncomeGrowthPct: f.netIncomeGrowthPct.toFixed(4),
              dividendYieldPct: divYield.toFixed(4),
              payoutRatioPct: payout.toFixed(4),
              eps: eps.toFixed(4),
              bvps: bvps.toFixed(4),
              freeCashFlow: fcf.toFixed(2),
              sourceProvider: 'IDX_REFERENCE',
            })
            .onConflictDoNothing();
        }

        // Dividends & Corporate Actions
        for (const dv of co.dividends) {
          await db
            .insert(dividends)
            .values({
              assetId: assetRow.id,
              fiscalYear: dv.fiscalYear,
              dividendType: dv.dividendType,
              dps: dv.dps.toFixed(4),
              currency: 'IDR',
              cumDate: dv.cumDate,
              exDate: dv.exDate,
              recordingDate: dv.recordingDate,
              paymentDate: dv.paymentDate,
              sourceProvider: 'IDX_REFERENCE',
            })
            .onConflictDoNothing();
        }

        for (const ca of co.corporateActions ?? []) {
          await db.insert(corporateActions).values({
            assetId: assetRow.id,
            actionType: ca.actionType,
            effectiveDate: ca.effectiveDate,
            ratioNumerator: ca.ratioNumerator ? String(ca.ratioNumerator) : null,
            ratioDenominator: ca.ratioDenominator ? String(ca.ratioDenominator) : null,
            description: ca.description,
            sourceProvider: 'IDX_REFERENCE',
          });
          if (ca.actionType === 'STOCK_SPLIT' && ca.ratioNumerator && ca.ratioDenominator) {
            await db.insert(stockSplits).values({
              assetId: assetRow.id,
              effectiveDate: ca.effectiveDate,
              oldShares: String(ca.ratioDenominator),
              newShares: String(ca.ratioNumerator),
              isReverse: false,
            });
          }
        }

        // Baseline historical prices
        const series = buildBaselineSeries(
          co.symbol,
          co.basePrice,
          co.annualDrift,
          co.dailyVol,
          co.avgVolume,
          tradingDates
        );

        const priceRows = series.map((b) => ({
          assetId: assetRow.id,
          priceDate: b.priceDate,
          open: b.open.toFixed(4),
          high: b.high.toFixed(4),
          low: b.low.toFixed(4),
          close: b.close.toFixed(4),
          adjClose: b.adjClose.toFixed(4),
          volume: String(b.volume),
          tradingValue: b.tradingValue.toFixed(2),
          sourceProvider: 'IDX_REFERENCE_BASELINE',
        }));

        await db.insert(marketPrices).values(priceRows).onConflictDoNothing();

        const closes = series.map((s) => s.close);
        const latest = series[series.length - 1];
        const high52w = Math.max(...closes.slice(-252));
        const low52w = Math.min(...closes.slice(-252));
        await db
          .insert(marketStatistics)
          .values({
            assetId: assetRow.id,
            statDate: latest.priceDate,
            marketCap: (latest.close * co.sharesOutstanding).toFixed(2),
            avgVolume30d: String(Math.round(series.slice(-30).reduce((s, x) => s + x.volume, 0) / 30)),
            high52w: high52w.toFixed(4),
            low52w: low52w.toFixed(4),
            beta1y: (0.7 + co.dailyVol * 22).toFixed(4),
            sourceProvider: 'IDX_REFERENCE_BASELINE',
          })
          .onConflictDoNothing();
      }
    } finally {
      seedPromise = null;
    }
  })();

  return seedPromise;
}

const userSeedPromises = new Map<string, Promise<void>>();

export async function ensureUserWorkspaceSeeded(userId: string): Promise<void> {
  const inflight = userSeedPromises.get(userId);
  if (inflight) return inflight;

  const run = (async () => {
    const existing = await db.select({ id: portfolios.id }).from(portfolios).where(eq(portfolios.userId, userId)).limit(1);
    if (existing.length > 0) return;

    await ensureMarketMasterSeeded();

    // Double-check after awaiting market master seed
    const existingAfter = await db.select({ id: portfolios.id }).from(portfolios).where(eq(portfolios.userId, userId)).limit(1);
    if (existingAfter.length > 0) return;

  const [corePort] = await db
    .insert(portfolios)
    .values({
      userId,
      name: 'Portofolio Inti BEI',
      description: 'Alokasi jangka panjang saham blue-chip dan dividen Bursa Efek Indonesia',
      strategyType: 'CORE_VALUE_DIVIDEND',
      baseCurrency: 'IDR',
      costBasisMethod: 'AVG_COST',
      benchmarkSymbol: '^JKSE',
      isDefault: true,
      notes: 'Fokus emiten LQ45 dengan ROE > 15% dan konsistensi dividen.',
    })
    .returning();

  const [stockbitAcc] = await db
    .insert(investmentAccounts)
    .values({
      userId,
      portfolioId: corePort.id,
      brokerName: 'Stockbit Sekuritas (XL)',
      accountCode: 'XL-884102',
      rdnBank: 'BCA',
      buyFeePct: '0.001500',
      sellFeePct: '0.002500',
    })
    .returning();

  await db.insert(investmentAccounts).values({
    userId,
    portfolioId: corePort.id,
    brokerName: 'Mandiri Sekuritas (CC)',
    accountCode: 'CC-309214',
    rdnBank: 'Mandiri',
    buyFeePct: '0.001800',
    sellFeePct: '0.002800',
  });

  const targetSymbols = ['BBCA', 'BBRI', 'BMRI', 'TLKM', 'ASII', 'ICBP'];
  const assetRows = await db.select().from(assets);
  const symToId = new Map(assetRows.map((a) => [a.symbol, a.id]));

  const starterTxs = [
    { symbol: null, txType: 'DEPOSIT', txDate: new Date('2025-01-10T03:00:00Z'), units: '1', price: '150000000', gross: '150000000', fee: '0', tax: '0', net: '150000000', notes: 'Setoran modal awal RDN BCA' },
    { symbol: 'BBCA', txType: 'BUY', txDate: new Date('2025-01-15T04:00:00Z'), units: '3500', price: '9250', gross: '32375000', fee: '48562.5', tax: '0', net: '32423562.5', notes: 'Akumulasi inti perbankan CASA tinggi' },
    { symbol: 'BBRI', txType: 'BUY', txDate: new Date('2025-02-05T04:00:00Z'), units: '6000', price: '4350', gross: '26100000', fee: '39150', tax: '0', net: '26139150', notes: 'Value entry di PBV < 2.1x' },
    { symbol: 'BMRI', txType: 'BUY', txDate: new Date('2025-03-10T04:00:00Z'), units: '4000', price: '5900', gross: '23600000', fee: '35400', tax: '0', net: '23635400', notes: 'Wholesale banking leader' },
    { symbol: 'TLKM', txType: 'BUY', txDate: new Date('2025-04-02T04:00:00Z'), units: '7000', price: '2850', gross: '19950000', fee: '29925', tax: '0', net: '19979925', notes: 'Defensive yield + data center catalyst' },
    { symbol: 'ICBP', txType: 'BUY', txDate: new Date('2025-05-12T04:00:00Z'), units: '1500', price: '10800', gross: '16200000', fee: '24300', tax: '0', net: '16224300', notes: 'Consumer staple defensif' },
    { symbol: 'BBCA', txType: 'DIVIDEND', txDate: new Date('2025-04-11T04:00:00Z'), units: '3500', price: '250', gross: '875000', fee: '0', tax: '87500', net: '787500', notes: 'Dividen Tunai Final FY2024' },
    { symbol: 'BMRI', txType: 'DIVIDEND', txDate: new Date('2025-04-25T04:00:00Z'), units: '4000', price: '466', gross: '1864000', fee: '0', tax: '186400', net: '1677600', notes: 'Dividen Tunai Final FY2024' },
  ];

  for (const t of starterTxs) {
    await db.insert(transactions).values({
      userId,
      portfolioId: corePort.id,
      accountId: stockbitAcc.id,
      assetId: t.symbol ? symToId.get(t.symbol) ?? null : null,
      txType: t.txType,
      txDate: t.txDate,
      units: t.units,
      price: t.price,
      grossAmount: t.gross,
      feeAmount: t.fee,
      taxAmount: t.tax,
      netAmount: t.net,
      notes: t.notes,
    });
  }

  const targetWeights: Record<string, string> = {
    BBCA: '25.0000',
    BBRI: '20.0000',
    BMRI: '20.0000',
    TLKM: '15.0000',
    ASII: '10.0000',
    ICBP: '10.0000',
  };
  for (const sym of targetSymbols) {
    const aid = symToId.get(sym);
    if (aid) {
      await db
        .insert(portfolioTargets)
        .values({ portfolioId: corePort.id, assetId: aid, targetWeightPct: targetWeights[sym] })
        .onConflictDoNothing();
    }
  }

  // Default Watchlist
  const [wl] = await db
    .insert(watchlists)
    .values({ userId, name: 'LQ45 Pantauan Utama', description: 'Saham berkualitas tinggi siap akumulasi saat koreksi' })
    .returning();

  for (const sym of ['BBCA', 'BMRI', 'UNTR', 'MIKA', 'ACES']) {
    const aid = symToId.get(sym);
    if (aid) {
      await db.insert(watchlistItems).values({ watchlistId: wl.id, assetId: aid, note: 'Kualitas neraca kuat' }).onConflictDoNothing();
    }
  }

  // Default Thesis & Research Note
  const bbcaId = symToId.get('BBCA');
  if (bbcaId) {
    const [thesis] = await db
      .insert(investmentTheses)
      .values({
        userId,
        assetId: bbcaId,
        portfolioId: corePort.id,
        title: 'Tesis Akumulasi Jangka Panjang BBCA — Dominasi CASA & Kualitas Aset',
        conviction: 'HIGH',
        horizon: '3-5 Tahun',
        targetPrice: '11500',
        entryRationale: 'CASA di atas 80% menjaga Cost of Fund terendah di industri; ROE > 20% konsisten.',
        exitRationale: 'Evaluasi ulang jika NPL naik di atas 2.5% atau PBV melampaui 5.5x tanpa akselerasi pertumbuhan laba.',
        riskFactors: 'Perlambatan kredit korporasi nasional dan arus keluar modal asing.',
        catalysts: 'Pertumbuhan transaksi digital myBCA & ekspansi margin bunga bersih.',
      })
      .returning();

    await db.insert(researchNotes).values({
      userId,
      thesisId: thesis.id,
      assetId: bbcaId,
      portfolioId: corePort.id,
      title: 'Catatan Tinjauan Kinerja Kuartalan BBCA',
      category: 'RESEARCH',
      content: 'Rasio efisiensi (BOPO) terjaga rendah; pertumbuhan kredit korporasi dan konsumer seimbang dengan pencadangan solid.',
      tags: ['banking', 'core', 'lq45'],
    });
  }
  })();

  userSeedPromises.set(userId, run);
  try {
    await run;
  } finally {
    if (userSeedPromises.get(userId) === run) {
      userSeedPromises.delete(userId);
    }
  }
}

const INDEX_YAHOO_MAP: Record<string, string> = {
  '^JKSE': '^JKSE',
  '^JKLQ45': '^JKLQ45',
  IDX30: 'IDX30.JK',
  IDX80: 'IDX80.JK',
};

let liveSyncPromise: Promise<void> | null = null;
let lastLiveSyncMs = 0;
let liveDataVerifiedInDb = false;
const LIVE_SYNC_TTL_MS = 5 * 60 * 1000;

export async function ensureLivePricesFresh(force = false): Promise<void> {
  if (force) {
    if (liveSyncPromise) return liveSyncPromise;
  } else {
    const now = Date.now();
    if (liveDataVerifiedInDb && now - lastLiveSyncMs < LIVE_SYNC_TTL_MS) {
      return;
    }

    // Never block read requests behind an already-running background sync once DB has live data
    if (liveSyncPromise && liveDataVerifiedInDb) {
      return;
    }

    try {
      await ensureMarketMasterSeeded();
      const idxCheck = await db.execute(sql`
        SELECT mi.symbol, ip.source_provider, ip.fetched_at, ip.price_date::text AS price_date
        FROM market_indices mi
        LEFT JOIN LATERAL (
          SELECT source_provider, fetched_at, price_date
          FROM index_prices
          WHERE index_id = mi.id
          ORDER BY price_date DESC
          LIMIT 1
        ) ip ON true
      `);
      const baselineCountRes = await db.execute(sql`
        SELECT COUNT(*)::int AS cnt
        FROM (
          SELECT DISTINCT ON (asset_id) source_provider
          FROM market_prices
          ORDER BY asset_id, price_date DESC
        ) latest
        WHERE latest.source_provider = 'IDX_REFERENCE_BASELINE'
      `);

      const rows = idxCheck.rows as Array<{ symbol: string; source_provider: string | null; fetched_at: string | null }>;
      const hasBaselineIndex = rows.some((r) => !r.source_provider || r.source_provider === 'IDX_REFERENCE_BASELINE');
      const hasBaselineStock = Number((baselineCountRes.rows[0] as { cnt?: number })?.cnt ?? 0) > 0;
      const ihsgRow = rows.find((r) => r.symbol === '^JKSE');
      const ihsgFetchedMs = ihsgRow?.fetched_at ? new Date(ihsgRow.fetched_at).getTime() : 0;
      const isStaleWindow = !ihsgFetchedMs || now - ihsgFetchedMs > LIVE_SYNC_TTL_MS;

      if (!hasBaselineIndex && !hasBaselineStock) {
        liveDataVerifiedInDb = true;
        if (!isStaleWindow) {
          lastLiveSyncMs = ihsgFetchedMs;
          return;
        }
        // Serve existing live PostgreSQL rows immediately while refreshing stale quotes in the background
        if (!liveSyncPromise) {
          const bgRun = (async () => {
            try {
              const svc = new DataSynchronizationService();
              await svc.syncLivePrices();
            } catch (err) {
              console.warn('Background live market sync warning:', err instanceof Error ? err.message : err);
            } finally {
              lastLiveSyncMs = Date.now();
              liveSyncPromise = null;
            }
          })();
          liveSyncPromise = bgRun;
        }
        return;
      }
    } catch {
      // Proceed to sync attempt if freshness inspection fails
    }
  }

  if (liveSyncPromise) {
    if (!force) {
      await Promise.race([
        liveSyncPromise,
        new Promise<void>((resolve) => setTimeout(resolve, 15_000)),
      ]);
      return;
    }
    return liveSyncPromise;
  }

  const run = (async () => {
    try {
      const svc = new DataSynchronizationService();
      await svc.syncLivePrices();
      liveDataVerifiedInDb = true;
    } catch (err) {
      console.warn('Auto live market sync warning:', err instanceof Error ? err.message : err);
    } finally {
      lastLiveSyncMs = Date.now();
      liveSyncPromise = null;
    }
  })();

  liveSyncPromise = run;
  if (!force) {
    await Promise.race([
      run,
      new Promise<void>((resolve) => setTimeout(resolve, 15_000)),
    ]);
    return;
  }
  return run;
}

export class DataSynchronizationService {
  private yahoo = new YahooFinanceIDXProvider();
  private fxProvider = new EconomicDataProvider();

  async syncLivePrices(requestedSymbols?: string[]): Promise<{
    jobId: string;
    status: 'SUCCESS' | 'PARTIAL' | 'FAILED';
    processed: number;
    rejected: number;
    updatedSymbols: string[];
    errors: string[];
  }> {
    await ensureMarketMasterSeeded();

    const [job] = await db
      .insert(dataSyncJobs)
      .values({
        providerCode: this.yahoo.code,
        jobType: 'DAILY_PRICES',
        status: 'RUNNING',
      })
      .returning();

    let processed = 0;
    let rejected = 0;
    const updatedSymbols: string[] = [];
    const errors: string[] = [];

    try {
      // 1. Sync all IDX indices (^JKSE, ^JKLQ45, IDX30, IDX80) & USD/IDR politely to avoid Yahoo 429 bursts
      const idxRows = await db.select().from(marketIndices);
      // Sort so ^JKSE runs first (used as prevDate reference for 1-bar indices like IDX30/IDX80)
      idxRows.sort((a, b) => (a.symbol === '^JKSE' ? -1 : b.symbol === '^JKSE' ? 1 : a.symbol.localeCompare(b.symbol)));
      const indexResults: Array<{ idx: (typeof idxRows)[number]; res: Awaited<ReturnType<YahooFinanceIDXProvider['fetchDailyPrices']>> }> = [];
      for (const idx of idxRows) {
        const yahooSym = INDEX_YAHOO_MAP[idx.symbol] ?? idx.symbol;
        const res = await this.yahoo.fetchDailyPrices(idx.symbol, yahooSym, '2y');
        indexResults.push({ idx, res });
        await new Promise((r) => setTimeout(r, 90));
      }
      const fxRes = await this.fxProvider.fetchUsdIdrRate();

      const ihsgEntry = indexResults.find((x) => x.idx.symbol === '^JKSE');
      const ihsgBars = ihsgEntry?.res.data ?? [];
      const referencePrevDate = ihsgBars.length >= 2 ? ihsgBars[ihsgBars.length - 2].priceDate : null;

      for (const { idx, res } of indexResults) {
        if (!res.ok || res.data.length === 0) {
          if (res.error) errors.push(`${idx.symbol}: ${res.error}`);
          continue;
        }

        const candidateBars = [...res.data];
        if (
          candidateBars.length === 1 &&
          res.meta?.previousClose &&
          Number.isFinite(res.meta.previousClose) &&
          res.meta.previousClose > 0 &&
          referencePrevDate &&
          referencePrevDate < candidateBars[0].priceDate
        ) {
          const prevPx = Number(res.meta.previousClose.toFixed(4));
          candidateBars.unshift({
            symbol: idx.symbol,
            priceDate: referencePrevDate,
            open: prevPx,
            high: prevPx,
            low: prevPx,
            close: prevPx,
            adjClose: prevPx,
            volume: 0,
            tradingValue: 0,
            sourceProvider: 'YAHOO_IDX',
          });
        }

        const validation = DataValidationService.validateBars(candidateBars);
        rejected += validation.rejectedCount;

        if (validation.validBars.length > 0) {
          await db
            .delete(indexPrices)
            .where(and(eq(indexPrices.indexId, idx.id), eq(indexPrices.sourceProvider, 'IDX_REFERENCE_BASELINE')));

          const now = new Date();
          for (let i = 0; i < validation.validBars.length; i += 250) {
            const chunk = validation.validBars.slice(i, i + 250).map((bar) => ({
              indexId: idx.id,
              priceDate: bar.priceDate,
              open: bar.open.toFixed(4),
              high: bar.high.toFixed(4),
              low: bar.low.toFixed(4),
              close: bar.close.toFixed(4),
              volume: String(bar.volume),
              sourceProvider: 'YAHOO_IDX',
              fetchedAt: now,
            }));
            await db
              .insert(indexPrices)
              .values(chunk)
              .onConflictDoUpdate({
                target: [indexPrices.indexId, indexPrices.priceDate],
                set: {
                  open: sql`excluded.open`,
                  high: sql`excluded.high`,
                  low: sql`excluded.low`,
                  close: sql`excluded.close`,
                  volume: sql`excluded.volume`,
                  sourceProvider: sql`excluded.source_provider`,
                  fetchedAt: sql`excluded.fetched_at`,
                },
              });
          }
          processed += validation.validBars.length;
          updatedSymbols.push(idx.symbol);
        }
      }

      // 2. Sync USD/IDR FX rate
      if (fxRes.ok && fxRes.rate !== null) {
        await db
          .delete(fxRates)
          .where(
            and(
              eq(fxRates.baseCurrency, 'USD'),
              eq(fxRates.quoteCurrency, 'IDR'),
              eq(fxRates.sourceProvider, 'IDX_REFERENCE_BASELINE')
            )
          );
        await db
          .insert(fxRates)
          .values({
            baseCurrency: 'USD',
            quoteCurrency: 'IDR',
            rateDate: fxRes.date,
            rate: fxRes.rate.toFixed(6),
            sourceProvider: fxRes.source,
          })
          .onConflictDoUpdate({
            target: [fxRates.baseCurrency, fxRates.quoteCurrency, fxRates.rateDate],
            set: { rate: fxRes.rate.toFixed(6), sourceProvider: fxRes.source },
          });
        processed++;
        updatedSymbols.push('USD/IDR');
      } else if (fxRes.error) {
        errors.push(`USD/IDR: ${fxRes.error}`);
      }

      // 3. Sync ALL requested or catalog IDX Stocks politely in pairs with small delay
      const allAssets = await db.select().from(assets);
      const targets = requestedSymbols?.length
        ? allAssets.filter((a) => requestedSymbols.includes(a.symbol))
        : allAssets;

      const BATCH_SIZE = 2;
      for (let b = 0; b < targets.length; b += BATCH_SIZE) {
        const batch = targets.slice(b, b + BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map(async (asset) => ({
            asset,
            res: await this.yahoo.fetchDailyPrices(asset.symbol, asset.yahooSymbol, '2y'),
          }))
        );
        if (b + BATCH_SIZE < targets.length) {
          await new Promise((r) => setTimeout(r, 120));
        }

        for (const { asset, res } of batchResults) {
          if (!res.ok) {
            errors.push(`${asset.symbol}: ${res.error}`);
            await db.insert(dataSyncLogs).values({
              jobId: job.id,
              level: 'WARN',
              symbol: asset.symbol,
              message: res.error ?? 'Provider gagal merespons',
            });
            await db.insert(dataQualityIssues).values({
              assetId: asset.id,
              providerCode: this.yahoo.code,
              issueType: 'STALE_DATA',
              severity: 'WARNING',
              description: `Sinkronisasi gagal untuk ${asset.symbol}: ${res.error}. Data historis sebelumnya dipertahankan.`,
            });
            continue;
          }

          const validation = DataValidationService.validateBars(res.data);
          rejected += validation.rejectedCount;

          for (const issue of validation.issues) {
            await db.insert(dataQualityIssues).values({
              assetId: asset.id,
              providerCode: this.yahoo.code,
              issueType: issue.issueType,
              severity: issue.severity,
              description: issue.description,
            });
          }

          if (validation.validBars.length > 0) {
            await db
              .delete(marketPrices)
              .where(and(eq(marketPrices.assetId, asset.id), eq(marketPrices.sourceProvider, 'IDX_REFERENCE_BASELINE')));

            const now = new Date();
            for (let i = 0; i < validation.validBars.length; i += 250) {
              const chunk = validation.validBars.slice(i, i + 250).map((bar) => ({
                assetId: asset.id,
                priceDate: bar.priceDate,
                open: bar.open.toFixed(4),
                high: bar.high.toFixed(4),
                low: bar.low.toFixed(4),
                close: bar.close.toFixed(4),
                adjClose: bar.adjClose.toFixed(4),
                volume: String(bar.volume),
                tradingValue: bar.tradingValue.toFixed(2),
                sourceProvider: 'YAHOO_IDX',
                fetchedAt: now,
              }));
              await db
                .insert(marketPrices)
                .values(chunk)
                .onConflictDoUpdate({
                  target: [marketPrices.assetId, marketPrices.priceDate],
                  set: {
                    open: sql`excluded.open`,
                    high: sql`excluded.high`,
                    low: sql`excluded.low`,
                    close: sql`excluded.close`,
                    adjClose: sql`excluded.adj_close`,
                    volume: sql`excluded.volume`,
                    tradingValue: sql`excluded.trading_value`,
                    sourceProvider: sql`excluded.source_provider`,
                    fetchedAt: sql`excluded.fetched_at`,
                  },
                });
            }
            processed += validation.validBars.length;

            // Refresh derived 52W & 30d market_statistics from live bars
            const recent252 = validation.validBars.slice(-252);
            const recent30 = validation.validBars.slice(-30);
            const latestBar = validation.validBars[validation.validBars.length - 1];
            const high52w = Math.max(...recent252.map((x) => x.high));
            const low52w = Math.min(...recent252.map((x) => x.low));
            const avgVol30d =
              recent30.length > 0
                ? Math.round(recent30.reduce((sum, x) => sum + x.volume, 0) / recent30.length)
                : 0;
            const shares = asset.sharesOutstanding ? Number(asset.sharesOutstanding) : 0;
            const marketCap = shares > 0 ? latestBar.close * shares : null;

            await db
              .delete(marketStatistics)
              .where(
                and(eq(marketStatistics.assetId, asset.id), eq(marketStatistics.sourceProvider, 'IDX_REFERENCE_BASELINE'))
              );
            await db
              .insert(marketStatistics)
              .values({
                assetId: asset.id,
                statDate: latestBar.priceDate,
                marketCap: marketCap !== null ? marketCap.toFixed(2) : null,
                avgVolume30d: String(avgVol30d),
                high52w: high52w.toFixed(4),
                low52w: low52w.toFixed(4),
                sourceProvider: 'YAHOO_IDX',
              })
              .onConflictDoUpdate({
                target: [marketStatistics.assetId, marketStatistics.statDate],
                set: {
                  marketCap: sql`excluded.market_cap`,
                  avgVolume30d: sql`excluded.avg_volume_30d`,
                  high52w: sql`excluded.high_52w`,
                  low52w: sql`excluded.low_52w`,
                  sourceProvider: sql`excluded.source_provider`,
                },
              });

            const payloadHash = crypto
              .createHash('sha256')
              .update(JSON.stringify(validation.validBars.slice(-5)))
              .digest('hex')
              .slice(0, 16);

            await db.insert(dataSourceObservations).values({
              providerCode: 'YAHOO_IDX',
              entityType: 'DAILY_OHLCV',
              entityKey: asset.symbol,
              payloadHash,
              isValid: true,
            });

            await db
              .update(dataQualityIssues)
              .set({ resolvedAt: now })
              .where(
                and(
                  eq(dataQualityIssues.assetId, asset.id),
                  eq(dataQualityIssues.issueType, 'STALE_DATA'),
                  isNull(dataQualityIssues.resolvedAt)
                )
              );

            updatedSymbols.push(asset.symbol);
            await db.insert(dataSyncLogs).values({
              jobId: job.id,
              level: 'INFO',
              symbol: asset.symbol,
              message: `Berhasil menyinkronkan ${validation.validBars.length} bar OHLCV (ditolak: ${validation.rejectedCount}).`,
            });
          }
        }
      }

      const finalStatus =
        updatedSymbols.length === 0 ? 'FAILED' : errors.length > 0 ? 'PARTIAL' : 'SUCCESS';

      await db
        .update(dataProviders)
        .set({
          healthStatus: finalStatus === 'FAILED' ? 'DEGRADED' : 'HEALTHY',
          lastCheckedAt: new Date(),
          lastSuccessAt: updatedSymbols.length > 0 ? new Date() : undefined,
          lastError: errors.length > 0 ? errors[0] : null,
        })
        .where(eq(dataProviders.code, 'YAHOO_IDX'));

      await db
        .update(dataSyncJobs)
        .set({
          status: finalStatus,
          recordsProcessed: processed,
          recordsRejected: rejected,
          finishedAt: new Date(),
          errorSummary: errors.length > 0 ? errors.slice(0, 5).join('; ') : null,
        })
        .where(eq(dataSyncJobs.id, job.id));

      if (updatedSymbols.length > 0) {
        const latestDateRes = await getLatestPricesMap().catch(() => ({ latestDate: null }));
        for (const listener of marketSyncListeners) {
          try {
            listener({ latestDate: latestDateRes.latestDate, updatedSymbols });
          } catch (listenerErr) {
            console.warn('Market sync listener error:', listenerErr);
          }
        }
      }

      return { jobId: job.id, status: finalStatus, processed, rejected, updatedSymbols, errors };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error tidak terduga pada sinkronisasi';
      await db
        .update(dataSyncJobs)
        .set({ status: 'FAILED', finishedAt: new Date(), errorSummary: msg })
        .where(eq(dataSyncJobs.id, job.id));
      throw err;
    }
  }
}

export async function getLatestPricesMap(): Promise<{
  prices: Record<string, { close: number; prevClose: number; priceDate: string; sourceProvider: string; fetchedAt: string; volume: number }>;
  latestDate: string | null;
}> {
  await ensureMarketMasterSeeded();
  const rows = await db.execute(sql`
    WITH ranked AS (
      SELECT
        a.symbol,
        mp.close::float8 AS close,
        mp.price_date::text AS price_date,
        mp.source_provider,
        mp.fetched_at,
        mp.volume::float8 AS volume,
        ROW_NUMBER() OVER (PARTITION BY a.id ORDER BY mp.price_date DESC) AS rn
      FROM market_prices mp
      JOIN assets a ON a.id = mp.asset_id
    )
    SELECT
      r1.symbol,
      r1.close,
      COALESCE(r2.close, r1.close) AS prev_close,
      r1.price_date,
      r1.source_provider,
      r1.fetched_at,
      r1.volume
    FROM ranked r1
    LEFT JOIN ranked r2 ON r1.symbol = r2.symbol AND r2.rn = 2
    WHERE r1.rn = 1
  `);

  const prices: Record<string, { close: number; prevClose: number; priceDate: string; sourceProvider: string; fetchedAt: string; volume: number }> = {};
  let latestDate: string | null = null;
  for (const r of rows.rows as Array<Record<string, unknown>>) {
    const sym = String(r.symbol);
    const pd = String(r.price_date);
    if (!latestDate || pd > latestDate) latestDate = pd;
    prices[sym] = {
      close: Number(r.close),
      prevClose: Number(r.prev_close),
      priceDate: pd,
      sourceProvider: String(r.source_provider),
      fetchedAt: new Date(String(r.fetched_at)).toISOString(),
      volume: Number(r.volume),
    };
  }
  return { prices, latestDate };
}
