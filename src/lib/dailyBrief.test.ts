import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailyBriefPrompt,
  extractGroundingSources,
  normalizeMarketTone,
  parseDailyBriefMarkdown,
  parseRssNewsItems,
} from './dailyBrief.ts';

test('parseDailyBriefMarkdown parses structured 5-section brief cleanly', () => {
  const sample = `## Judul Utama
Rupiah Stabil & Suku Bunga Melandai, Saat Tepat Cermati Saham Big Caps Berdividen

## Ringkasan Cepat Pasar
Pasar saham Indonesia hari ini bergerak lebih tenang seiring meredanya tekanan nilai tukar Rupiah dan ekspektasi kebijakan suku bunga yang bersahabat. Bagi investor, kondisi ini membuka ruang untuk menyusun portofolio secara bertahap pada emiten berfundamental kuat.

## Poin Makro Penting
- **Suku Bunga Bank Indonesia**: Sinyal suku bunga yang akomodatif membantu biaya pinjaman perbankan dan properti tetap terjaga.
- **Kurs Rupiah & Arus Asing**: Nilai tukar yang stabil di sekitar Rp 15.850 membuat investor asing lebih nyaman kembali melirik saham unggulan BEI.
- **Harga Komoditas**: Kenaikan harga emas dan stabilnya batu bara menjaga kinerja emiten energi tetap solid.

## Peluang & Langkah Bijak Investor
- **Pantau Sektor Perbankan & Konsumer**: Kedua sektor ini biasanya paling cepat menikmati pemulihan daya beli.
- **Cicil Bertahap (Dollar-Cost Averaging)**: Manfaatkan fluktuasi harian untuk masuk secara disiplin tanpa terburu-buru.

## Nada Pasar
Optimis Terukur: Stabilitas makro dan kinerja laba emiten utama memberi alasan kuat untuk tetap berinvestasi secara selektif.`;

  const parsed = parseDailyBriefMarkdown(sample);
  assert.equal(
    parsed.headline,
    'Rupiah Stabil & Suku Bunga Melandai, Saat Tepat Cermati Saham Big Caps Berdividen'
  );
  assert.match(parsed.summary, /Pasar saham Indonesia hari ini bergerak lebih tenang/);
  assert.equal(parsed.macroPoints.length, 3);
  assert.match(parsed.macroPoints[0], /^Suku Bunga Bank Indonesia:/);
  assert.equal(parsed.actionTakeaways.length, 2);
  assert.equal(parsed.tone, 'Optimis Terukur');
  assert.match(parsed.toneReason, /Stabilitas makro/);
});

test('parseDailyBriefMarkdown gracefully handles unstructured markdown fallback', () => {
  const raw = `IHSG menguat tipis didukung sektor perbankan.\nInflasi terkendali di kisaran target Bank Indonesia.`;
  const parsed = parseDailyBriefMarkdown(raw);
  assert.ok(parsed.headline.length > 0);
  assert.match(parsed.summary, /IHSG menguat tipis/);
  assert.equal(parsed.tone, 'Netral Waspada');
});

test('extractGroundingSources deduplicates web chunks and filters invalid protocols', () => {
  const { sources, searchQueries } = extractGroundingSources({
    webSearchQueries: ['berita makro ekonomi Indonesia IHSG hari ini', 'kurs rupiah BI rate'],
    groundingChunks: [
      { web: { uri: 'https://www.cnbcindonesia.com/market/berita-1', title: 'CNBC Indonesia - BI Rate' } },
      { web: { uri: 'https://www.cnbcindonesia.com/market/berita-1', title: 'Duplicate URL' } },
      { web: { uri: 'javascript:alert(1)', title: 'Unsafe URL' } },
      { web: { uri: 'https://kontan.co.id/news/ihsg-hari-ini', title: 'Kontan - Pergerakan IHSG' } },
    ],
  });

  assert.equal(sources.length, 2);
  assert.equal(sources[0].domain, 'cnbcindonesia.com');
  assert.equal(sources[1].domain, 'kontan.co.id');
  assert.equal(searchQueries.length, 2);
});

test('parseRssNewsItems extracts clean headlines and fallback sources', () => {
  const xml = `<?xml version="1.0"?><rss><channel>
    <item><title>BI Pertahankan Suku Bunga Acuan - Kontan</title><link>https://kontan.co.id/bi-rate</link><pubDate>Wed, 25 Nov 2026 08:00:00 GMT</pubDate><source>Kontan</source></item>
    <item><title>BI Pertahankan Suku Bunga Acuan - Kontan</title><link>https://kontan.co.id/dup</link></item>
    <item><title>Bad Link</title><link>javascript:void(0)</link></item>
    <item><title>Rupiah Menguat Didukung Arus Asing - CNBC</title><link>https://cnbcindonesia.com/rupiah</link><source>CNBC Indonesia</source></item>
  </channel></rss>`;
  const items = parseRssNewsItems(xml, 5);
  assert.equal(items.length, 2);
  assert.equal(items[0].sourceName, 'Kontan');
  assert.equal(items[1].sourceName, 'CNBC Indonesia');

  const { sources } = extractGroundingSources(undefined, items);
  assert.equal(sources.length, 2);
  assert.equal(sources[0].domain, 'Kontan');
});

test('normalizeMarketTone maps Indonesian sentiment cues accurately', () => {
  assert.equal(normalizeMarketTone('Optimis Terukur: aliran modal kembali'), 'Optimis Terukur');
  assert.equal(normalizeMarketTone('Defensif Selektif karena tekanan global'), 'Defensif Selektif');
  assert.equal(normalizeMarketTone('Netral Waspada menanti rilis data inflasi'), 'Netral Waspada');
});

test('buildDailyBriefPrompt embeds verified IDX snapshot, live news, and persuasive Indonesian instruction', () => {
  const { systemInstruction, prompt } = buildDailyBriefPrompt(
    {
      latestDate: '2026-11-25',
      ihsg: { close: 7625.4, changePct: 0.65 },
      lq45: { close: 942.1, changePct: 0.42 },
      usdIdr: { rate: 15890, date: '2026-11-25' },
      topGainers: [{ symbol: 'BBCA', name: 'Bank Central Asia', changePct: 2.1, sector: 'Keuangan' }],
      topLosers: [{ symbol: 'TLKM', name: 'Telkom Indonesia', changePct: -1.1, sector: 'Infrastruktur' }],
      liveNews: [
        {
          title: 'Bank Indonesia Jaga Stabilitas Nilai Tukar',
          url: 'https://www.bi.go.id/press',
          sourceName: 'Bank Indonesia',
          publishedAt: '2026-11-25',
        },
      ],
    },
    '2026-11-25'
  );

  assert.match(systemInstruction, /BAHASA PERSUASIF SEDERHANA/i);
  assert.match(prompt, /BBCA/);
  assert.match(prompt, /Bank Indonesia Jaga Stabilitas Nilai Tukar/);
  assert.match(prompt, /2026-11-25/);
});
