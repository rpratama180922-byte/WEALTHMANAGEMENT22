import React, { useState, useEffect } from 'react';
import { X, AlertCircle } from 'lucide-react';
import { useTerminal } from '../../context/TerminalContext.tsx';
import { formatIDR, type TxType } from '../../lib/finance.ts';
import { NominalInput } from '../ui/NominalInput.tsx';

const TX_TYPE_OPTIONS: Array<{ value: TxType; label: string }> = [
  { value: 'BUY', label: 'BUY — Beli Saham' },
  { value: 'SELL', label: 'SELL — Jual Saham' },
  { value: 'DEPOSIT', label: 'DEPOSIT — Setor Dana RDN' },
  { value: 'WITHDRAWAL', label: 'WITHDRAWAL — Tarik Dana RDN' },
  { value: 'DIVIDEND', label: 'DIVIDEND — Dividen Tunai' },
  { value: 'INTEREST', label: 'INTEREST — Bunga RDN' },
  { value: 'FEE', label: 'FEE — Biaya Tambahan' },
  { value: 'TAX', label: 'TAX — Pajak' },
  { value: 'STOCK_SPLIT', label: 'STOCK_SPLIT — Pemecahan Saham' },
  { value: 'REVERSE_SPLIT', label: 'REVERSE_SPLIT — Penggabungan Saham' },
  { value: 'RIGHTS_ISSUE', label: 'RIGHTS_ISSUE — HMETD / Rights Issue' },
  { value: 'BONUS_SHARES', label: 'BONUS_SHARES — Saham Bonus' },
  { value: 'TRANSFER_IN', label: 'TRANSFER_IN — Transfer Saham Masuk' },
  { value: 'TRANSFER_OUT', label: 'TRANSFER_OUT — Transfer Saham Keluar' },
];

export function TransactionModal({
  open,
  onClose,
  defaultSymbol = '',
  defaultType = 'BUY',
}: {
  open: boolean;
  onClose: () => void;
  defaultSymbol?: string;
  defaultType?: TxType;
}) {
  const { activePortfolio, portfolios, stocks, settings, addTransaction } = useTerminal();

  const [portfolioId, setPortfolioId] = useState(activePortfolio?.id ?? '');
  const [accountId, setAccountId] = useState('');
  const [txType, setTxType] = useState<TxType>(defaultType);
  const [symbol, setSymbol] = useState(defaultSymbol || 'BBCA');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [inputMode, setInputMode] = useState<'LOTS' | 'SHARES'>('LOTS');
  const [qtyInput, setQtyInput] = useState('10');
  const [price, setPrice] = useState('');
  const [splitRatio, setSplitRatio] = useState('2');
  const [feeAmount, setFeeAmount] = useState('0');
  const [taxAmount, setTaxAmount] = useState('0');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPortfolioId(activePortfolio?.id ?? portfolios[0]?.id ?? '');
      setTxType(defaultType);
      const sym = defaultSymbol || 'BBCA';
      setSymbol(sym);
      const equityDefault = ['BUY', 'SELL', 'RIGHTS_ISSUE', 'TRANSFER_IN', 'TRANSFER_OUT'].includes(defaultType);
      const st = stocks.find((s) => s.symbol === sym.toUpperCase());
      setPrice(equityDefault && st ? String(st.close) : '');
      setNotes('');
      setErrorMsg(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultSymbol, defaultType]);

  const selectedPortfolio = portfolios.find((p) => p.id === portfolioId) ?? activePortfolio;
  const selectedStock = stocks.find((s) => s.symbol === symbol.toUpperCase());

  const needsSymbol = ![
    'DEPOSIT',
    'WITHDRAWAL',
    'INTEREST',
    'FEE',
    'TAX',
  ].includes(txType);

  const isEquityTrade = ['BUY', 'SELL', 'RIGHTS_ISSUE', 'TRANSFER_IN', 'TRANSFER_OUT'].includes(txType);
  const isCashEvent = ['DEPOSIT', 'WITHDRAWAL', 'INTEREST', 'FEE', 'TAX'].includes(txType);
  const isSplitAction = ['STOCK_SPLIT', 'REVERSE_SPLIT', 'BONUS_SHARES'].includes(txType);

  // Sync market price if stocks finish loading while modal is open and price is empty
  useEffect(() => {
    if (open && selectedStock && isEquityTrade && !price) {
      setPrice(String(selectedStock.close));
    }
  }, [open, selectedStock, isEquityTrade, price]);

  // Auto-calculate IDX broker fee when qty/price changes
  useEffect(() => {
    const qtyNum = Number(qtyInput) || 0;
    const shares = inputMode === 'LOTS' ? qtyNum * 100 : qtyNum;
    const px = Number(price) || 0;
    const gross = shares * px;
    if (txType === 'BUY' || txType === 'RIGHTS_ISSUE') {
      setFeeAmount(String(Math.round(gross * settings.defaultBuyFeePct)));
      setTaxAmount('0');
    } else if (txType === 'SELL') {
      setFeeAmount(String(Math.round(gross * settings.defaultSellFeePct)));
      setTaxAmount('0');
    } else if (txType === 'DIVIDEND') {
      setFeeAmount('0');
      setTaxAmount(String(Math.round(gross * settings.dividendTaxPct)));
    }
  }, [qtyInput, inputMode, price, txType, settings.defaultBuyFeePct, settings.defaultSellFeePct, settings.dividendTaxPct]);

  if (!open) return null;

  const parsedQty = Number(qtyInput) || 0;
  const units = isEquityTrade || txType === 'DIVIDEND' ? (inputMode === 'LOTS' ? parsedQty * 100 : parsedQty) : 1;
  const numericPrice = Number(price) || 0;
  const numericFee = Number(feeAmount) || 0;
  const numericTax = Number(taxAmount) || 0;
  const grossEst = isCashEvent ? numericPrice : units * numericPrice;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await addTransaction({
        portfolioId,
        accountId: accountId || null,
        symbol: needsSymbol ? symbol.toUpperCase() : null,
        txType,
        txDate: new Date(`${txDate}T09:00:00Z`).toISOString(),
        units: isSplitAction ? 0 : units,
        price: isSplitAction ? 0 : numericPrice,
        feeAmount: numericFee,
        taxAmount: numericTax,
        splitRatio: isSplitAction ? Number(splitRatio) || 1 : null,
        notes: notes.trim() || null,
      });
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan transaksi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B0D13]/65 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4 wt-safe-bottom"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
    >
      <div className="w-full max-w-xl max-h-[calc(100dvh-1.5rem)] flex flex-col bg-white dark:bg-[#141824] border border-[#E2E7F0] dark:border-[#232A3B] rounded-lg shadow-xl overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-[#E2E7F0] dark:border-[#232A3B]">
          <h2 id="tx-modal-title" className="font-heading text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
            Catat Transaksi Portofolio (BEI / IDR)
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal transaksi"
            className="w-9 h-9 flex items-center justify-center rounded-md text-[#475569] dark:text-[#8C95AA] hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-3 sm:p-4 space-y-3 text-xs overflow-y-auto flex-1">
          {errorMsg && (
            <div className="flex items-start gap-2 p-2.5 rounded-md border border-[#D63C49]/50 dark:border-[#F05A66]/50 bg-[#F05A66]/10 text-[#D63C49] dark:text-[#F05A66]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="tx-portfolio" className="block font-medium mb-1">
                Portofolio
              </label>
              <select
                id="tx-portfolio"
                value={portfolioId}
                onChange={(e) => setPortfolioId(e.target.value)}
                className="wt-select w-full !h-9"
              >
                {portfolios.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="tx-account" className="block font-medium mb-1">
                Akun Sekuritas / RDN (Opsional)
              </label>
              <select
                id="tx-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="wt-select w-full !h-9"
              >
                <option value="">-- Akun Umum Portofolio --</option>
                {(selectedPortfolio?.accounts ?? []).map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.brokerName} ({acc.rdnBank ?? 'RDN'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="tx-type" className="block font-medium mb-1">
                Tipe Transaksi
              </label>
              <select
                id="tx-type"
                value={txType}
                onChange={(e) => {
                  const nextType = e.target.value as TxType;
                  setTxType(nextType);
                  const nextIsEquity = ['BUY', 'SELL', 'RIGHTS_ISSUE', 'TRANSFER_IN', 'TRANSFER_OUT'].includes(nextType);
                  const nextIsCash = ['DEPOSIT', 'WITHDRAWAL', 'INTEREST', 'FEE', 'TAX'].includes(nextType);
                  if (nextIsCash) {
                    setPrice('');
                    setFeeAmount('0');
                    setTaxAmount('0');
                  } else if (nextIsEquity) {
                    setPrice(selectedStock ? String(selectedStock.close) : '');
                  } else {
                    setPrice('');
                  }
                }}
                className="wt-select w-full !h-9"
              >
                {TX_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="tx-date" className="block font-medium mb-1">
                Tanggal Eksekusi
              </label>
              <input
                id="tx-date"
                type="date"
                required
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="wt-input w-full !h-9 font-mono"
              />
            </div>
          </div>

          {needsSymbol && (
            <div>
              <label htmlFor="tx-symbol" className="block font-medium mb-1">
                Emiten BEI
              </label>
              <select
                id="tx-symbol"
                value={symbol}
                onChange={(e) => {
                  const sym = e.target.value;
                  setSymbol(sym);
                  const found = stocks.find((s) => s.symbol === sym);
                  if (found && isEquityTrade) {
                    setPrice(String(found.close));
                  }
                }}
                className="wt-select w-full !h-9"
              >
                {stocks.map((s) => (
                  <option key={s.symbol} value={s.symbol}>
                    {s.symbol} — {s.name} ({formatIDR(s.close)})
                  </option>
                ))}
              </select>
            </div>
          )}

          {isSplitAction ? (
            <div>
              <label htmlFor="tx-split-ratio" className="block font-medium mb-1">
                Rasio Saham Baru / Saham Lama (contoh: 5 untuk 1:5 Split, 0.2 untuk 5:1 Reverse)
              </label>
              <input
                id="tx-split-ratio"
                type="number"
                step="0.0001"
                min="0.01"
                required
                value={splitRatio}
                onChange={(e) => setSplitRatio(e.target.value)}
                className="wt-input w-full !h-9 font-mono"
              />
            </div>
          ) : isCashEvent ? (
            <div>
              <label htmlFor="tx-cash-amount" className="block font-medium mb-1">
                Nominal Dana (IDR)
              </label>
              <NominalInput
                id="tx-cash-amount"
                min={1}
                required
                value={price}
                onValueChange={(_, raw) => setPrice(raw)}
                placeholder="10.000.000"
                className="wt-input w-full !h-9 font-mono"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="tx-qty" className="font-medium">
                    Kuantitas ({inputMode === 'LOTS' ? 'Lot' : 'Lembar'})
                  </label>
                  <button
                    type="button"
                    onClick={() => setInputMode((m) => (m === 'LOTS' ? 'SHARES' : 'LOTS'))}
                    className="text-[10px] text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline"
                  >
                    Ubah ke {inputMode === 'LOTS' ? 'Lembar' : 'Lot'}
                  </button>
                </div>
                <NominalInput
                  id="tx-qty"
                  allowDecimal
                  min={0.01}
                  required
                  value={qtyInput}
                  onValueChange={(_, raw) => setQtyInput(raw)}
                  placeholder="10"
                  className="wt-input w-full !h-9 font-mono"
                />
                <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5 font-mono">
                  = {units.toLocaleString('id-ID')} lembar
                </div>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="tx-price" className="block font-medium mb-1">
                  {txType === 'DIVIDEND' ? 'Dividen per Saham (DPS / IDR)' : 'Harga Eksekusi per Saham (IDR)'}
                </label>
                <NominalInput
                  id="tx-price"
                  allowDecimal={txType === 'DIVIDEND'}
                  min={0}
                  required
                  value={price}
                  onValueChange={(_, raw) => setPrice(raw)}
                  placeholder={txType === 'DIVIDEND' ? '250' : '9.350'}
                  className="wt-input w-full !h-9 font-mono"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="tx-fee" className="block font-medium mb-1">
                Biaya Broker / Komisi (IDR)
              </label>
              <NominalInput
                id="tx-fee"
                allowDecimal={false}
                min={0}
                value={feeAmount}
                onValueChange={(_, raw) => setFeeAmount(raw || '0')}
                className="wt-input w-full !h-9 font-mono"
              />
            </div>
            <div>
              <label htmlFor="tx-tax" className="block font-medium mb-1">
                Pajak Final / PPh (IDR)
              </label>
              <NominalInput
                id="tx-tax"
                allowDecimal={false}
                min={0}
                value={taxAmount}
                onValueChange={(_, raw) => setTaxAmount(raw || '0')}
                className="wt-input w-full !h-9 font-mono"
              />
            </div>
          </div>

          <div>
            <label htmlFor="tx-notes" className="block font-medium mb-1">
              Catatan Transaksi
            </label>
            <input
              id="tx-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Akumulasi kuartal IV"
              className="wt-input w-full !h-9"
            />
          </div>

          {!isSplitAction && (
            <div className="p-2.5 rounded-md bg-[#F1F4F9] dark:bg-[#0B0D13] border border-[#E2E7F0] dark:border-[#232A3B] flex items-center justify-between">
              <span className="text-[#475569] dark:text-[#8C95AA]">Estimasi Nilai Kotor:</span>
              <span className="font-mono tabular-nums font-semibold">{formatIDR(grossEst)}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="wt-btn-secondary !h-9 !px-4"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="wt-btn-primary !h-9 !px-4"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Transaksi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
