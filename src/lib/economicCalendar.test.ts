import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIndonesianEconomicCalendar,
  filterEconomicEvents,
  enrichCalendarWithSectorPerformance,
  describeRelativeDay,
} from './economicCalendar.ts';

test('buildIndonesianEconomicCalendar generates chronological Indonesian macro events with simple explanations', () => {
  const events = buildIndonesianEconomicCalendar('2026-11-25');
  assert.ok(events.length >= 8);

  // Sorted chronologically
  for (let i = 1; i < events.length; i++) {
    assert.ok(events[i].date >= events[i - 1].date);
  }

  // Contains both released and upcoming events with plain Indonesian summaries & sector impacts
  const released = events.filter((e) => e.status === 'SUDAH_RILIS');
  const upcoming = events.filter((e) => e.status === 'MENDATANG');
  assert.ok(released.length >= 2);
  assert.ok(upcoming.length >= 5);

  for (const ev of events) {
    assert.ok(ev.simpleSummary.length > 30);
    assert.ok(ev.sectorImpacts.length >= 2);
    for (const si of ev.sectorImpacts) {
      assert.ok(si.exampleSymbols.length >= 1);
      assert.ok(si.reasonSimple.length > 15);
    }
  }
});

test('filterEconomicEvents filters cleanly by category, impact, window, and sector', () => {
  const events = buildIndonesianEconomicCalendar('2026-11-25');

  const highRateUpcoming = filterEconomicEvents(events, {
    category: 'SUKU_BUNGA',
    impact: 'HIGH',
    window: 'UPCOMING',
  });
  assert.equal(highRateUpcoming.length, 1);
  assert.equal(highRateUpcoming[0].id, 'fed-fomc-des');

  const energyEvents = filterEconomicEvents(events, { sectorName: 'Energi' });
  assert.ok(energyEvents.some((e) => e.id === 'bps-neraca-dagang'));
  assert.ok(energyEvents.some((e) => e.id === 'sp-pmi-manufaktur'));

  const releasedHigh = filterEconomicEvents(events, { impact: 'HIGH', window: 'RELEASED' });
  assert.ok(releasedHigh.every((e) => e.status === 'SUDAH_RILIS' && e.impactLevel === 'HIGH'));
});

test('enrichCalendarWithSectorPerformance attaches live sector averages from IDX stocks', () => {
  const base = buildIndonesianEconomicCalendar('2026-11-25');
  const enriched = enrichCalendarWithSectorPerformance(base, [
    { symbol: 'BBCA', sectorName: 'Keuangan', changePct: 1.5 },
    { symbol: 'BBRI', sectorName: 'Keuangan', changePct: -0.5 },
    { symbol: 'BSDE', sectorName: 'Properti & Real Estat', changePct: 2.2 },
  ]);

  const biEvent = enriched.find((e) => e.id === 'bi-rdg-nov');
  assert.ok(biEvent);
  const finImpact = biEvent.sectorImpacts.find((s) => s.sectorName === 'Keuangan');
  const propImpact = biEvent.sectorImpacts.find((s) => s.sectorName === 'Properti & Real Estat');
  assert.equal(finImpact?.liveAvgChangePct, 0.5);
  assert.equal(propImpact?.liveAvgChangePct, 2.2);
});

test('describeRelativeDay formats relative dates cleanly in Indonesian', () => {
  assert.equal(describeRelativeDay(0), 'Hari Ini');
  assert.equal(describeRelativeDay(1), 'Besok');
  assert.equal(describeRelativeDay(-1), 'Kemarin');
  assert.equal(describeRelativeDay(4), '4 hari lagi');
  assert.equal(describeRelativeDay(-5), '5 hari lalu');
});
