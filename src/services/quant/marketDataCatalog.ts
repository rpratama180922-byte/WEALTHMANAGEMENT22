import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  assets,
  marketIndices,
  marketInstruments,
  sectors,
} from '../../db/schema.ts';
import { ensureMarketMasterSeeded } from '../marketData/syncService.ts';

export function normalizeQuantSymbol(value: string): string {
  return value.trim().toUpperCase().replace(/\.JK$/, '');
}

export async function ensureQuantInstrumentCatalog() {
  await ensureMarketMasterSeeded();

  const [assetRows, sectorRows, indexRows, instrumentRows] = await Promise.all([
    db.select().from(assets),
    db.select().from(sectors),
    db.select().from(marketIndices),
    db.select().from(marketInstruments),
  ]);
  const knownAssetIds = new Set(instrumentRows.map((instrument) => instrument.assetId).filter(Boolean));
  const knownSymbols = new Set(instrumentRows.map((instrument) => instrument.symbol));
  const sectorNames = new Map(sectorRows.map((sector) => [sector.id, sector.nameId]));

  const missingAssets = assetRows
    .filter((asset) => !knownAssetIds.has(asset.id))
    .map((asset) => ({
      assetId: asset.id,
      exchangeId: asset.exchangeId,
      symbol: asset.yahooSymbol,
      baseTicker: asset.symbol,
      name: asset.name,
      instrumentType: asset.assetType,
      currency: asset.currency,
      lotSize: asset.lotSize,
      sectorName: asset.sectorId ? sectorNames.get(asset.sectorId) ?? null : null,
      isBenchmark: false,
      isActive: asset.listingStatus !== 'DELISTED',
      metadata: {
        listingDate: asset.listingDate,
        delistingDate: asset.delistingDate,
        listingStatus: asset.listingStatus,
      },
    }));

  const missingIndices = indexRows
    .filter((index) => !knownSymbols.has(index.symbol))
    .map((index) => ({
      symbol: index.symbol,
      baseTicker: index.symbol,
      name: index.name,
      instrumentType: 'INDEX',
      currency: index.currency,
      lotSize: 1,
      isBenchmark: true,
      isActive: true,
      metadata: { description: index.description },
    }));

  if (missingAssets.length > 0) {
    await db.insert(marketInstruments).values(missingAssets).onConflictDoNothing();
  }
  if (missingIndices.length > 0) {
    await db.insert(marketInstruments).values(missingIndices).onConflictDoNothing();
  }

  return db.select().from(marketInstruments).where(eq(marketInstruments.isActive, true));
}
