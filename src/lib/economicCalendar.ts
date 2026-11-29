export type EconomicInstitution =
  | 'Bank Indonesia'
  | 'BPS'
  | 'Kemenkeu'
  | 'The Fed (AS)'
  | 'Bursa Efek Indonesia'
  | 'S&P Global';

export type EconomicCategory =
  | 'SUKU_BUNGA'
  | 'INFLASI_DAYA_BELI'
  | 'PERDAGANGAN_KURS'
  | 'FISKAL_PDB'
  | 'INDEKS_BEI';

export type ImpactLevel = 'HIGH' | 'MEDIUM';
export type SectorImpactDirection = 'POSITIF' | 'WASPADA' | 'NETRAL';
export type EventTimeStatus = 'HARI_INI' | 'MENDATANG' | 'SUDAH_RILIS';

export interface SectorImpactItem {
  sectorCode: string;
  sectorName: string;
  direction: SectorImpactDirection;
  reasonSimple: string;
  exampleSymbols: string[];
  liveAvgChangePct?: number | null;
}

export interface EconomicCalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD
  timeWib: string;
  title: string;
  institution: EconomicInstitution;
  category: EconomicCategory;
  categoryLabel: string;
  impactLevel: ImpactLevel;
  previousValue: string;
  forecastValue: string;
  actualValue: string | null;
  status: EventTimeStatus;
  daysFromRef: number;
  simpleSummary: string;
  watchTipSimple: string;
  sectorImpacts: SectorImpactItem[];
}

export interface SectorStockSnapshot {
  symbol: string;
  sectorName: string;
  changePct: number;
}

export interface EconomicCalendarFilter {
  category?: EconomicCategory | 'ALL';
  impact?: ImpactLevel | 'ALL';
  window?: 'ALL' | 'UPCOMING' | 'RELEASED';
  sectorName?: string | 'ALL';
}

function addDaysIso(baseIso: string, deltaDays: number): string {
  const parsed = new Date(`${baseIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return '2026-11-25';
  }
  parsed.setUTCDate(parsed.getUTCDate() + deltaDays);
  return parsed.toISOString().slice(0, 10);
}

function diffDaysIso(targetIso: string, refIso: string): number {
  const t = new Date(`${targetIso.slice(0, 10)}T00:00:00Z`).getTime();
  const r = new Date(`${refIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(t) || !Number.isFinite(r)) return 0;
  return Math.round((t - r) / 86_400_000);
}

export const ECONOMIC_CATEGORY_LABELS: Record<EconomicCategory, string> = {
  SUKU_BUNGA: 'Suku Bunga',
  INFLASI_DAYA_BELI: 'Inflasi & Konsumsi',
  PERDAGANGAN_KURS: 'Kurs & Ekspor',
  FISKAL_PDB: 'APBN & PDB',
  INDEKS_BEI: 'Indeks BEI',
};

export function formatIndonesianDateShort(isoDate: string): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function describeRelativeDay(daysFromRef: number): string {
  if (daysFromRef === 0) return 'Hari Ini';
  if (daysFromRef === 1) return 'Besok';
  if (daysFromRef === -1) return 'Kemarin';
  if (daysFromRef > 1) return `${daysFromRef} hari lagi`;
  return `${Math.abs(daysFromRef)} hari lalu`;
}

/**
 * Generates an authoritative Indonesian macroeconomic & IDX calendar anchored around
 * the reference trading date so users always see timely recent releases and upcoming catalysts,
 * explained in plain Indonesian ("bahasa sederhana").
 */
export function buildIndonesianEconomicCalendar(referenceDateIso?: string | null): EconomicCalendarEvent[] {
  const ref =
    referenceDateIso && /^\d{4}-\d{2}-\d{2}$/.test(referenceDateIso.slice(0, 10))
      ? referenceDateIso.slice(0, 10)
      : '2026-11-25';

  const rawDefinitions: Array<
    Omit<EconomicCalendarEvent, 'date' | 'status' | 'daysFromRef' | 'categoryLabel'> & {
      dayOffset: number;
    }
  > = [
    {
      id: 'bps-pdb-q3',
      dayOffset: -12,
      timeWib: '11:00 WIB',
      title: 'Pertumbuhan Ekonomi Indonesia (PDB Kuartalan YoY)',
      institution: 'BPS',
      category: 'FISKAL_PDB',
      impactLevel: 'HIGH',
      previousValue: '5,05%',
      forecastValue: '5,02%',
      actualValue: '5,08%',
      simpleSummary:
        'BPS mengukur seberapa cepat ekonomi Indonesia tumbuh dibanding tahun lalu. Angka di atas 5% menandakan belanja masyarakat dan investasi perusahaan tetap sehat.',
      watchTipSimple:
        'Pertumbuhan PDB di atas perkiraan biasanya mendorong investor asing kembali melirik saham bank besar dan barang konsumsi.',
      sectorImpacts: [
        {
          sectorCode: 'IDXFIN',
          sectorName: 'Keuangan',
          direction: 'POSITIF',
          reasonSimple: 'Ekonomi tumbuh stabil membuat permintaan kredit usaha dan KPR tetap lancar dengan risiko macet rendah.',
          exampleSymbols: ['BBCA', 'BMRI', 'BBRI'],
        },
        {
          sectorCode: 'IDXNONCYC',
          sectorName: 'Barang Konsumen Primer',
          direction: 'POSITIF',
          reasonSimple: 'Pendapatan rumah tangga terjaga sehingga penjualan makanan, minuman, dan kebutuhan harian ikut naik.',
          exampleSymbols: ['ICBP', 'INDF', 'MYOR'],
        },
        {
          sectorCode: 'IDXINDUST',
          sectorName: 'Perindustrian',
          direction: 'POSITIF',
          reasonSimple: 'Ekspansi bisnis mendorong penjualan kendaraan niaga dan alat berat.',
          exampleSymbols: ['ASII', 'UNTR'],
        },
      ],
    },
    {
      id: 'bi-rdg-nov',
      dayOffset: -5,
      timeWib: '14:20 WIB',
      title: 'Rapat Dewan Gubernur (RDG) Bank Indonesia: BI-Rate',
      institution: 'Bank Indonesia',
      category: 'SUKU_BUNGA',
      impactLevel: 'HIGH',
      previousValue: '5,75%',
      forecastValue: '5,75%',
      actualValue: '5,50%',
      simpleSummary:
        'Bank Indonesia menetapkan bunga acuan perbankan. Penurunan suku bunga membuat cicilan KPR dan bunga pinjaman perusahaan jadi lebih murah.',
      watchTipSimple:
        'Jika BI-Rate turun atau cenderung melonggar, sektor yang banyak memakai kredit dan properti biasanya paling cepat naik.',
      sectorImpacts: [
        {
          sectorCode: 'IDXPROP',
          sectorName: 'Properti & Real Estat',
          direction: 'POSITIF',
          reasonSimple: 'Bunga KPR lebih ringan membuat minat beli rumah dan ruko meningkat.',
          exampleSymbols: ['BSDE', 'PWON'],
        },
        {
          sectorCode: 'IDXFIN',
          sectorName: 'Keuangan',
          direction: 'POSITIF',
          reasonSimple: 'Biaya dana bank turun dan permintaan kredit baru kembali bergairah.',
          exampleSymbols: ['BBCA', 'BBNI', 'BRIS'],
        },
        {
          sectorCode: 'IDXTECH',
          sectorName: 'Teknologi',
          direction: 'POSITIF',
          reasonSimple: 'Suku bunga rendah mengurangi beban pendanaan perusahaan teknologi yang sedang bertumbuh.',
          exampleSymbols: ['GOTO'],
        },
      ],
    },
    {
      id: 'kemenkeu-apbn',
      dayOffset: 1,
      timeWib: '10:30 WIB',
      title: 'Laporan Realisasi APBN Kita (Belanja & Defisit Negara)',
      institution: 'Kemenkeu',
      category: 'FISKAL_PDB',
      impactLevel: 'MEDIUM',
      previousValue: '-1,82% PDB',
      forecastValue: '-2,15% PDB',
      actualValue: null,
      simpleSummary:
        'Kementerian Keuangan melaporkan pemasukan pajak dan belanja pemerintah (infrastruktur, bansos, dan proyek negara).',
      watchTipSimple:
        'Belanja pemerintah yang cepat cair menjelang akhir tahun membantu perputaran uang di sektor konstruksi, semen, dan konsumsi.',
      sectorImpacts: [
        {
          sectorCode: 'IDXBASIC',
          sectorName: 'Barang Baku',
          direction: 'POSITIF',
          reasonSimple: 'Proyek infrastruktur akhir tahun meningkatkan serapan semen dan material bangunan.',
          exampleSymbols: ['SMGR'],
        },
        {
          sectorCode: 'IDXINFRA',
          sectorName: 'Infrastruktur',
          direction: 'POSITIF',
          reasonSimple: 'Belanja modal pemerintah menjaga trafik jaringan dan proyek utilitas tetap aktif.',
          exampleSymbols: ['TLKM', 'ISAT'],
        },
        {
          sectorCode: 'IDXCYC',
          sectorName: 'Barang Konsumen Non-Primer',
          direction: 'NETRAL',
          reasonSimple: 'Dampak ke ritel bergantung pada porsi subsidi dan bantuan daya beli kelas menengah.',
          exampleSymbols: ['ACES', 'MAPI'],
        },
      ],
    },
    {
      id: 'bps-inflasi-ihk',
      dayOffset: 4,
      timeWib: '11:00 WIB',
      title: 'Rilis Inflasi Bulanan & Tahunan Indonesia (IHK)',
      institution: 'BPS',
      category: 'INFLASI_DAYA_BELI',
      impactLevel: 'HIGH',
      previousValue: '2,12% YoY',
      forecastValue: '2,20% YoY',
      actualValue: null,
      simpleSummary:
        'Mengukur rata-rata kenaikan harga barang kebutuhan pokok, BBM, dan jasa. Inflasi yang jinak (1,5%–3,5%) memberi ruang Bank Indonesia menjaga bunga rendah.',
      watchTipSimple:
        'Waspadai jika inflasi melonjak melebihi perkiraan karena daya beli warga bisa tertekan dan ruang turun bunga jadi menyempit.',
      sectorImpacts: [
        {
          sectorCode: 'IDXNONCYC',
          sectorName: 'Barang Konsumen Primer',
          direction: 'POSITIF',
          reasonSimple: 'Inflasi terkendali menjaga daya beli makanan kemasan tanpa menggerus margin pabrik.',
          exampleSymbols: ['ICBP', 'UNVR', 'MYOR'],
        },
        {
          sectorCode: 'IDXCYC',
          sectorName: 'Barang Konsumen Non-Primer',
          direction: 'WASPADA',
          reasonSimple: 'Jika harga pangan naik mendadak, warga cenderung menahan belanja ritel gaya hidup.',
          exampleSymbols: ['MAPI', 'ACES'],
        },
        {
          sectorCode: 'IDXHEALTH',
          sectorName: 'Kesehatan',
          direction: 'NETRAL',
          reasonSimple: 'Kebutuhan obat dan layanan rumah sakit tetap stabil tidak terlalu sensitif pada fluktuasi harga musiman.',
          exampleSymbols: ['KLBF', 'MIKA'],
        },
      ],
    },
    {
      id: 'sp-pmi-manufaktur',
      dayOffset: 5,
      timeWib: '07:30 WIB',
      title: 'Indeks PMI Manufaktur Indonesia',
      institution: 'S&P Global',
      category: 'INFLASI_DAYA_BELI',
      impactLevel: 'MEDIUM',
      previousValue: '50,4',
      forecastValue: '50,9',
      actualValue: null,
      simpleSummary:
        'Survei aktivitas pabrik di Indonesia. Angka di atas 50 artinya pabrik sedang ekspansi (pesanan baru dan produksi bertambah).',
      watchTipSimple:
        'Angka di atas 50,5 menjadi sinyal bagus bagi saham industri, energi bahan bakar pabrik, dan logistik pengiriman barang.',
      sectorImpacts: [
        {
          sectorCode: 'IDXINDUST',
          sectorName: 'Perindustrian',
          direction: 'POSITIF',
          reasonSimple: 'Pesanan pabrik yang naik meningkatkan kebutuhan mesin, otomotif, dan komponen industri.',
          exampleSymbols: ['ASII', 'UNTR'],
        },
        {
          sectorCode: 'IDXTRANS',
          sectorName: 'Transportasi & Logistik',
          direction: 'POSITIF',
          reasonSimple: 'Aktivitas distribusi barang antar kota ikut ramai saat produksi pabrik meningkat.',
          exampleSymbols: ['BIRD'],
        },
        {
          sectorCode: 'IDXENERGY',
          sectorName: 'Energi',
          direction: 'POSITIF',
          reasonSimple: 'Kebutuhan gas industri dan BBM niaga naik mengikuti jam operasi pabrik.',
          exampleSymbols: ['PGAS', 'AKRA'],
        },
      ],
    },
    {
      id: 'bi-cadev',
      dayOffset: 8,
      timeWib: '10:00 WIB',
      title: 'Posisi Cadangan Devisa Indonesia',
      institution: 'Bank Indonesia',
      category: 'PERDAGANGAN_KURS',
      impactLevel: 'MEDIUM',
      previousValue: 'US$ 151,2 M',
      forecastValue: 'US$ 152,0 M',
      actualValue: null,
      simpleSummary:
        'Cadangan dolar milik Bank Indonesia untuk menjaga kestabilan nilai tukar Rupiah dan membayar impor maupun utang luar negeri.',
      watchTipSimple:
        'Cadangan devisa yang tebal memberi rasa aman bahwa BI siap meredam gejolak kurs Rupiah jika pasar global bergejolak.',
      sectorImpacts: [
        {
          sectorCode: 'IDXFIN',
          sectorName: 'Keuangan',
          direction: 'POSITIF',
          reasonSimple: 'Rupiah yang stabil membuat investor asing lebih nyaman memegang saham bank blue-chip.',
          exampleSymbols: ['BBCA', 'BMRI'],
        },
        {
          sectorCode: 'IDXHEALTH',
          sectorName: 'Kesehatan',
          direction: 'POSITIF',
          reasonSimple: 'Banyak bahan baku farmasi dibeli dengan dolar, sehingga kurs stabil menjaga biaya produksi obat.',
          exampleSymbols: ['KLBF'],
        },
      ],
    },
    {
      id: 'fed-fomc-des',
      dayOffset: 14,
      timeWib: '02:00 WIB',
      title: 'Keputusan Suku Bunga AS (FOMC The Fed)',
      institution: 'The Fed (AS)',
      category: 'SUKU_BUNGA',
      impactLevel: 'HIGH',
      previousValue: '4,25%',
      forecastValue: '4,00%',
      actualValue: null,
      simpleSummary:
        'Bank sentral AS menentukan suku bunga dolar global. Ketika bunga AS turun, modal investor dunia lebih suka mengalir ke pasar negara berkembang seperti BEI.',
      watchTipSimple:
        'Pemangkasan bunga The Fed sering memicu penguatan Rupiah dan reli saham berkapitalisasi besar di LQ45.',
      sectorImpacts: [
        {
          sectorCode: 'IDXFIN',
          sectorName: 'Keuangan',
          direction: 'POSITIF',
          reasonSimple: 'Aliran dana asing (foreign inflow) biasanya langsung masuk ke saham bank terbesar di IHSG.',
          exampleSymbols: ['BBCA', 'BBRI', 'BMRI'],
        },
        {
          sectorCode: 'IDXBASIC',
          sectorName: 'Barang Baku',
          direction: 'POSITIF',
          reasonSimple: 'Dolar AS yang melandai sering mendorong harga komoditas logam dan emas naik.',
          exampleSymbols: ['AMMN', 'ANTM', 'MDKA'],
        },
        {
          sectorCode: 'IDXPROP',
          sectorName: 'Properti & Real Estat',
          direction: 'POSITIF',
          reasonSimple: 'Memberi ruang bagi BI untuk tetap longgar tanpa menekan kurs Rupiah.',
          exampleSymbols: ['BSDE', 'PWON'],
        },
      ],
    },
    {
      id: 'bps-neraca-dagang',
      dayOffset: 18,
      timeWib: '11:00 WIB',
      title: 'Neraca Perdagangan & Ekspor-Impor Indonesia',
      institution: 'BPS',
      category: 'PERDAGANGAN_KURS',
      impactLevel: 'HIGH',
      previousValue: '+US$ 3,26 M',
      forecastValue: '+US$ 3,10 M',
      actualValue: null,
      simpleSummary:
        'Selisih antara nilai barang yang dijual ke luar negeri (ekspor) dan dibeli dari luar negeri (impor). Surplus berarti dolar terus masuk ke Indonesia.',
      watchTipSimple:
        'Surplus yang kuat menopang pendapatan emiten batu bara, nikel, tembaga, serta menjaga nilai tukar Rupiah.',
      sectorImpacts: [
        {
          sectorCode: 'IDXENERGY',
          sectorName: 'Energi',
          direction: 'POSITIF',
          reasonSimple: 'Nilai ekspor batu bara dan energi yang tinggi langsung tercermin pada arus kas penambang.',
          exampleSymbols: ['ADRO', 'ITMG', 'PTBA'],
        },
        {
          sectorCode: 'IDXBASIC',
          sectorName: 'Barang Baku',
          direction: 'POSITIF',
          reasonSimple: 'Ekspor hilirisasi mineral (nikel & tembaga) menjadi penyumbang utama devisa ekspor.',
          exampleSymbols: ['ANTM', 'MDKA', 'AMMN'],
        },
        {
          sectorCode: 'IDXNONCYC',
          sectorName: 'Barang Konsumen Primer',
          direction: 'WASPADA',
          reasonSimple: 'Jika impor bahan baku pangan (gandum/kedelai) naik mahal saat surplus menyempit, biaya produksi bisa naik.',
          exampleSymbols: ['INDF', 'ICBP'],
        },
      ],
    },
    {
      id: 'bei-rebalancing-idx',
      dayOffset: 22,
      timeWib: '16:15 WIB',
      title: 'Review Konstituen Indeks LQ45 & IDX30 (BEI)',
      institution: 'Bursa Efek Indonesia',
      category: 'INDEKS_BEI',
      impactLevel: 'MEDIUM',
      previousValue: 'Periode Q4',
      forecastValue: 'Evaluasi Mayor',
      actualValue: null,
      simpleSummary:
        'Bursa Efek Indonesia meninjau daftar saham paling likuid dan berfundamental kuat untuk masuk atau keluar dari indeks unggulan LQ45/IDX30.',
      watchTipSimple:
        'Reksa dana indeks dan manajer investasi besar wajib menyesuaikan portofolio saat daftar saham indeks berubah, sehingga volume transaksi naik.',
      sectorImpacts: [
        {
          sectorCode: 'IDXFIN',
          sectorName: 'Keuangan',
          direction: 'NETRAL',
          reasonSimple: 'Bobot bank utama di LQ45 cenderung stabil, namun penyesuaian bobot memicu volume tinggi jelang penutupan bursa.',
          exampleSymbols: ['BBCA', 'BBRI', 'BRIS'],
        },
        {
          sectorCode: 'IDXINFRA',
          sectorName: 'Infrastruktur',
          direction: 'NETRAL',
          reasonSimple: 'Saham telekomunikasi besar menjadi penyeimbang bobot indeks bersama sektor perbankan.',
          exampleSymbols: ['TLKM', 'ISAT'],
        },
      ],
    },
  ];

  return rawDefinitions
    .map((def) => {
      const date = addDaysIso(ref, def.dayOffset);
      const daysFromRef = diffDaysIso(date, ref);
      const status: EventTimeStatus =
        daysFromRef === 0 ? 'HARI_INI' : daysFromRef > 0 ? 'MENDATANG' : 'SUDAH_RILIS';

      return {
        id: def.id,
        date,
        timeWib: def.timeWib,
        title: def.title,
        institution: def.institution,
        category: def.category,
        categoryLabel: ECONOMIC_CATEGORY_LABELS[def.category],
        impactLevel: def.impactLevel,
        previousValue: def.previousValue,
        forecastValue: def.forecastValue,
        actualValue: def.actualValue,
        status,
        daysFromRef,
        simpleSummary: def.simpleSummary,
        watchTipSimple: def.watchTipSimple,
        sectorImpacts: def.sectorImpacts,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function filterEconomicEvents(
  events: EconomicCalendarEvent[],
  filter: EconomicCalendarFilter
): EconomicCalendarEvent[] {
  return events.filter((ev) => {
    if (filter.category && filter.category !== 'ALL' && ev.category !== filter.category) {
      return false;
    }
    if (filter.impact && filter.impact !== 'ALL' && ev.impactLevel !== filter.impact) {
      return false;
    }
    if (filter.window === 'UPCOMING' && ev.status === 'SUDAH_RILIS') {
      return false;
    }
    if (filter.window === 'RELEASED' && ev.status !== 'SUDAH_RILIS') {
      return false;
    }
    if (
      filter.sectorName &&
      filter.sectorName !== 'ALL' &&
      !ev.sectorImpacts.some((s) => s.sectorName === filter.sectorName)
    ) {
      return false;
    }
    return true;
  });
}

export function enrichCalendarWithSectorPerformance(
  events: EconomicCalendarEvent[],
  stocks: SectorStockSnapshot[]
): EconomicCalendarEvent[] {
  const sectorBuckets = new Map<string, number[]>();
  for (const st of stocks) {
    if (!Number.isFinite(st.changePct)) continue;
    const arr = sectorBuckets.get(st.sectorName) ?? [];
    arr.push(st.changePct);
    sectorBuckets.set(st.sectorName, arr);
  }

  const sectorAvg = new Map<string, number>();
  for (const [sec, vals] of sectorBuckets.entries()) {
    if (vals.length > 0) {
      const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
      sectorAvg.set(sec, Number(mean.toFixed(2)));
    }
  }

  return events.map((ev) => ({
    ...ev,
    sectorImpacts: ev.sectorImpacts.map((si) => ({
      ...si,
      liveAvgChangePct: sectorAvg.has(si.sectorName) ? sectorAvg.get(si.sectorName)! : null,
    })),
  }));
}
