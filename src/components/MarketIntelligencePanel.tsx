import React, { useMemo, useState } from 'react';
import {
  Activity,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  TrendingUp,
} from 'lucide-react';
import { computePortfolioSummary } from '../engine/marketEngine';
import { GroundingSource, PaperPortfolioState, PermissionSettings } from '../engine/types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface MarketIntelligencePanelProps {
  permissions: PermissionSettings;
  paperPortfolio: PaperPortfolioState;
  onRefreshState: () => Promise<void>;
}

interface IndicatorResult {
  latestClose: number;
  sma5: number | null;
  sma20: number | null;
  ema12: number | null;
  rsi14: number | null;
  maxDrawdownPct: number;
  annualizedVolatilityPct: number;
}

const formatInr = (value: number) =>
  `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function MarketIntelligencePanel({
  permissions,
  paperPortfolio,
  onRefreshState,
}: MarketIntelligencePanelProps) {
  const [researchQuery, setResearchQuery] = useState('');
  const [researching, setResearching] = useState(false);
  const [researchReport, setResearchReport] = useState<{
    query: string;
    timestamp: string;
    report: string;
    sources: GroundingSource[];
    grounded: boolean;
  } | null>(null);

  // Indicators
  const [priceSeriesInput, setPriceSeriesInput] = useState(
    '3890, 3912, 3905, 3940, 3955, 3930, 3965, 3988, 4010, 3992, 4025, 4040, 4015, 4052, 4070'
  );
  const [indicators, setIndicators] = useState<IndicatorResult | null>(null);

  // Paper Trading Form
  const [symbol, setSymbol] = useState('TCS');
  const [exchange, setExchange] = useState<'NSE' | 'BSE'>('NSE');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [quantity, setQuantity] = useState(5);
  const [priceInr, setPriceInr] = useState(4000);
  const [orderNote, setOrderNote] = useState('Simulated strategy practice');
  const [newWatchSymbol, setNewWatchSymbol] = useState('');
  const [error, setError] = useState<string | null>(null);

  const summary = useMemo(() => computePortfolioSummary(paperPortfolio), [paperPortfolio]);

  const handleResearch = async (q: string) => {
    if (!q.trim() || researching) return;
    setResearching(true);
    setError(null);
    try {
      const res = await fetch('/api/market/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Market research failed.');
      setResearchReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Market research failed.');
    } finally {
      setResearching(false);
    }
  };

  const handleComputeIndicators = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const prices = priceSeriesInput
      .split(/[,\s]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0);
    const res = await fetch('/api/market/indicators', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prices }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Failed to compute indicators.');
      return;
    }
    setIndicators(data);
  };

  const handlePlacePaperOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await fetch('/api/market/paper-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: symbol.trim().toUpperCase(),
        exchange,
        side,
        quantity: Number(quantity),
        priceInr: Number(priceInr),
        note: orderNote.trim(),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Simulated order rejected.');
      return;
    }
    await onRefreshState();
  };

  const handleResetPortfolio = async () => {
    await fetch('/api/market/paper-reset', { method: 'POST' });
    await onRefreshState();
  };

  const handleAddWatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWatchSymbol.trim()) return;
    await fetch('/api/market/watchlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: newWatchSymbol.trim().toUpperCase() }),
    });
    setNewWatchSymbol('');
    await onRefreshState();
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            Indian Stock Market Research & Paper Trading Simulator
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Grounded NSE/BSE research with explicit source timestamps, technical indicator calculators, and simulated virtual-INR portfolio practice.
          </p>
        </div>

        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <strong>Educational Research & Simulated Paper Trading Only:</strong> No real money or live brokerage orders are placed. OMEGAX does not provide guaranteed returns or SEBI-registered investment advice.
        </div>

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}

        {/* Watchlist Strip */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-semibold text-slate-600 dark:text-slate-400">
              Watchlist:
            </span>
            {paperPortfolio.watchlist.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => {
                  setSymbol(sym);
                  setResearchQuery(`${sym} NSE India latest fundamentals and risks`);
                }}
                className="rounded-lg border border-slate-200 px-2.5 py-1 font-mono text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {sym}
              </button>
            ))}
          </div>
          <form onSubmit={handleAddWatch} className="flex items-center gap-2">
            <input
              type="text"
              value={newWatchSymbol}
              onChange={(e) => setNewWatchSymbol(e.target.value)}
              placeholder="Add symbol (e.g. LT)"
              aria-label="Add watchlist symbol"
              className="w-36 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs uppercase dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Watch</span>
            </button>
          </form>
        </section>

        {/* Grounded Market Research + Technical Indicator Calculator */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Grounded NSE / BSE Market Research
                </h3>
              </div>
              <span className="text-xs text-slate-500">
                {permissions.webSearchGrounding ? 'Search Grounded' : 'Offline Mode'}
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleResearch(researchQuery);
              }}
              className="flex flex-col gap-2 sm:flex-row"
            >
              <input
                type="text"
                value={researchQuery}
                onChange={(e) => setResearchQuery(e.target.value)}
                placeholder="Ask about NIFTY 50, BANKNIFTY, SENSEX, or an NSE/BSE equity..."
                aria-label="Market research query"
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <button
                type="submit"
                disabled={!researchQuery.trim() || researching}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Search className="h-3.5 w-3.5" />
                <span>{researching ? 'Researching...' : 'Analyze Market'}</span>
              </button>
            </form>

            {researchReport && (
              <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  Timestamp: {new Date(researchReport.timestamp).toLocaleString()} ·{' '}
                  {researchReport.grounded ? 'Google Search Grounded' : 'Model Context'}
                </div>
                <MarkdownRenderer content={researchReport.report} />
                {researchReport.sources.length > 0 && (
                  <div className="space-y-1 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">Sources</div>
                    {researchReport.sources.map((src, i) => (
                      <a
                        key={i}
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1 text-xs text-blue-600 hover:underline dark:text-blue-400"
                      >
                        <span className="truncate">{src.title}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Deterministic Indicator Calculator
              </h3>
            </div>
            <form onSubmit={handleComputeIndicators} className="space-y-2.5">
              <label htmlFor="price-series" className="block text-xs text-slate-600 dark:text-slate-400">
                Closing Prices (comma-separated chronological order)
              </label>
              <textarea
                id="price-series"
                rows={3}
                value={priceSeriesInput}
                onChange={(e) => setPriceSeriesInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-blue-600"
              >
                Compute SMA, EMA, RSI & Risk Metrics
              </button>
            </form>

            {indicators && (
              <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                <div>
                  <div className="text-slate-500">Latest Close</div>
                  <div className="font-mono font-semibold tabular-nums">{formatInr(indicators.latestClose)}</div>
                </div>
                <div>
                  <div className="text-slate-500">RSI (14)</div>
                  <div className="font-mono font-semibold tabular-nums">{indicators.rsi14 ?? 'N/A'}</div>
                </div>
                <div>
                  <div className="text-slate-500">SMA (5) / EMA (12)</div>
                  <div className="font-mono font-semibold tabular-nums">
                    {indicators.sma5 ?? 'N/A'} / {indicators.ema12 ?? 'N/A'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Max Drawdown</div>
                  <div className="font-mono font-semibold tabular-nums">{indicators.maxDrawdownPct}%</div>
                </div>
                <div>
                  <div className="text-slate-500">Annualized Volatility</div>
                  <div className="font-mono font-semibold tabular-nums">{indicators.annualizedVolatilityPct}%</div>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Simulated Paper Trading Portfolio */}
        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Simulated INR Paper Trading Simulator
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                <span>
                  Available Cash:{' '}
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {formatInr(paperPortfolio.cashBalanceInr)}
                  </strong>
                </span>
                <span>
                  Holdings Value:{' '}
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {formatInr(summary.currentValueInr)}
                  </strong>
                </span>
                <span>
                  Total Equity:{' '}
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {formatInr(summary.totalEquityInr)}
                  </strong>
                </span>
                <span>
                  Unrealized P&L:{' '}
                  <strong
                    className={`font-mono ${
                      summary.unrealizedPnlInr >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatInr(summary.unrealizedPnlInr)} ({summary.totalReturnPct}%)
                  </strong>
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleResetPortfolio}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reset Virtual ₹10,00,000</span>
            </button>
          </div>

          <form onSubmit={handlePlacePaperOrder} className="grid grid-cols-2 gap-3 sm:grid-cols-6">
            <div>
              <label htmlFor="paper-symbol" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Symbol
              </label>
              <input
                id="paper-symbol"
                type="text"
                required
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs uppercase dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="paper-exchange" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Exchange
              </label>
              <select
                id="paper-exchange"
                value={exchange}
                onChange={(e) => setExchange(e.target.value as 'NSE' | 'BSE')}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="NSE">NSE</option>
                <option value="BSE">BSE</option>
              </select>
            </div>
            <div>
              <label htmlFor="paper-side" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Side
              </label>
              <select
                id="paper-side"
                value={side}
                onChange={(e) => setSide(e.target.value as 'BUY' | 'SELL')}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="BUY">BUY (Simulated)</option>
                <option value="SELL">SELL (Simulated)</option>
              </select>
            </div>
            <div>
              <label htmlFor="paper-qty" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Quantity
              </label>
              <input
                id="paper-qty"
                type="number"
                min={1}
                required
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="paper-price" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Price (₹ INR)
              </label>
              <input
                id="paper-price"
                type="number"
                min={0.05}
                step="0.05"
                required
                value={priceInr}
                onChange={(e) => setPriceInr(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="w-full rounded-lg bg-blue-600 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                Place Paper Order
              </button>
            </div>
            <div className="col-span-2 sm:col-span-6">
              <input
                type="text"
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="Trade rationale note..."
                aria-label="Trade note"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </form>

          {/* Positions & Order History */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div>
              <h4 className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Open Simulated Positions ({paperPortfolio.positions.length})
              </h4>
              {paperPortfolio.positions.length === 0 ? (
                <p className="text-xs text-slate-500">No simulated positions held.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                      <tr>
                        <th className="px-3 py-2">Symbol</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Avg Price</th>
                        <th className="px-3 py-2 text-right">Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {paperPortfolio.positions.map((pos) => (
                        <tr key={`${pos.exchange}-${pos.symbol}`}>
                          <td className="px-3 py-2 font-mono font-medium">
                            {pos.symbol} ({pos.exchange})
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">{pos.quantity}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatInr(pos.avgPriceInr)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatInr(pos.quantity * pos.lastReferencePriceInr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Simulated Order Ledger ({paperPortfolio.orders.length})
              </h4>
              {paperPortfolio.orders.length === 0 ? (
                <p className="text-xs text-slate-500">No simulated orders recorded yet.</p>
              ) : (
                <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                      <tr>
                        <th className="px-3 py-2">Order</th>
                        <th className="px-3 py-2 text-right">Price</th>
                        <th className="px-3 py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {paperPortfolio.orders.map((ord) => (
                        <tr key={ord.id}>
                          <td className="px-3 py-2">
                            <span
                              className={`font-semibold ${
                                ord.side === 'BUY'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {ord.side}
                            </span>{' '}
                            <span className="font-mono">
                              {ord.quantity} {ord.symbol}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatInr(ord.priceInr)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatInr(ord.totalInr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
