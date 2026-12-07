import { PaperOrder, PaperPortfolioState, PaperPosition } from './types';

export interface TechnicalIndicators {
  latestClose: number;
  sma5: number | null;
  sma20: number | null;
  ema12: number | null;
  rsi14: number | null;
  maxDrawdownPct: number;
  annualizedVolatilityPct: number;
}

export function calculateSMA(prices: number[], period: number): number | null {
  if (prices.length < period || period <= 0) return null;
  const slice = prices.slice(-period);
  const sum = slice.reduce((acc, v) => acc + v, 0);
  return Number((sum / period).toFixed(2));
}

export function calculateEMA(prices: number[], period: number): number | null {
  if (prices.length < period || period <= 0) return null;
  const k = 2 / (period + 1);
  let ema = prices.slice(0, period).reduce((acc, v) => acc + v, 0) / period;
  for (let i = period; i < prices.length; i += 1) {
    ema = prices[i] * k + ema * (1 - k);
  }
  return Number(ema.toFixed(2));
}

export function calculateRSI(prices: number[], period = 14): number | null {
  if (prices.length <= period || period <= 0) return null;
  let gains = 0;
  let losses = 0;
  for (let i = prices.length - period; i < prices.length; i += 1) {
    const diff = prices[i] - prices[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(2));
}

export function calculateMaxDrawdownPct(prices: number[]): number {
  if (prices.length < 2) return 0;
  let peak = prices[0];
  let maxDd = 0;
  for (const p of prices) {
    if (p > peak) peak = p;
    const dd = peak > 0 ? ((peak - p) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }
  return Number(maxDd.toFixed(2));
}

export function computeTechnicalIndicators(prices: number[]): TechnicalIndicators {
  const sma5 = calculateSMA(prices, 5);
  const sma20 = calculateSMA(prices, 20);
  const ema12 = calculateEMA(prices, 12);
  const rsi14 = calculateRSI(prices, 14);
  const maxDrawdownPct = calculateMaxDrawdownPct(prices);

  let annualizedVolatilityPct = 0;
  if (prices.length >= 2) {
    const returns: number[] = [];
    for (let i = 1; i < prices.length; i += 1) {
      if (prices[i - 1] > 0) {
        returns.push((prices[i] - prices[i - 1]) / prices[i - 1]);
      }
    }
    if (returns.length > 1) {
      const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
      const variance =
        returns.reduce((acc, r) => acc + Math.pow(r - mean, 2), 0) / (returns.length - 1);
      annualizedVolatilityPct = Number((Math.sqrt(variance) * Math.sqrt(252) * 100).toFixed(2));
    }
  }

  const latestClose = prices.length > 0 ? Number(prices[prices.length - 1].toFixed(2)) : 0;
  return { latestClose, sma5, sma20, ema12, rsi14, maxDrawdownPct, annualizedVolatilityPct };
}

export function executePaperOrder(
  portfolio: PaperPortfolioState,
  input: {
    symbol: string;
    exchange: 'NSE' | 'BSE';
    side: 'BUY' | 'SELL';
    quantity: number;
    priceInr: number;
    note?: string;
  }
): { portfolio: PaperPortfolioState; order: PaperOrder } {
  const symbol = input.symbol.trim().toUpperCase();
  if (!symbol || !/^[A-Z0-9.-]{1,20}$/.test(symbol)) {
    throw new Error('Valid NSE/BSE stock symbol is required.');
  }
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    throw new Error('Quantity must be a positive whole number.');
  }
  if (!Number.isFinite(input.priceInr) || input.priceInr <= 0) {
    throw new Error('Reference price in INR must be greater than zero.');
  }

  const totalInr = Number((input.quantity * input.priceInr).toFixed(2));
  const nextPositions: PaperPosition[] = portfolio.positions.map((p) => ({ ...p }));
  let nextCash = portfolio.cashBalanceInr;

  const idx = nextPositions.findIndex(
    (p) => p.symbol === symbol && p.exchange === input.exchange
  );

  if (input.side === 'BUY') {
    if (totalInr > nextCash) {
      throw new Error(
        `Insufficient simulated cash balance (₹${nextCash.toFixed(2)} available, ₹${totalInr.toFixed(2)} required).`
      );
    }
    nextCash = Number((nextCash - totalInr).toFixed(2));
    if (idx === -1) {
      nextPositions.push({
        symbol,
        exchange: input.exchange,
        quantity: input.quantity,
        avgPriceInr: input.priceInr,
        lastReferencePriceInr: input.priceInr,
      });
    } else {
      const existing = nextPositions[idx];
      const newQty = existing.quantity + input.quantity;
      const newAvg =
        (existing.avgPriceInr * existing.quantity + totalInr) / newQty;
      nextPositions[idx] = {
        ...existing,
        quantity: newQty,
        avgPriceInr: Number(newAvg.toFixed(2)),
        lastReferencePriceInr: input.priceInr,
      };
    }
  } else {
    if (idx === -1 || nextPositions[idx].quantity < input.quantity) {
      const held = idx === -1 ? 0 : nextPositions[idx].quantity;
      throw new Error(`Cannot sell ${input.quantity} shares of ${symbol}; only ${held} held.`);
    }
    nextCash = Number((nextCash + totalInr).toFixed(2));
    const remaining = nextPositions[idx].quantity - input.quantity;
    if (remaining === 0) {
      nextPositions.splice(idx, 1);
    } else {
      nextPositions[idx] = {
        ...nextPositions[idx],
        quantity: remaining,
        lastReferencePriceInr: input.priceInr,
      };
    }
  }

  const order: PaperOrder = {
    id: `paper-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    symbol,
    exchange: input.exchange,
    side: input.side,
    quantity: input.quantity,
    priceInr: Number(input.priceInr.toFixed(2)),
    totalInr,
    note: input.note?.trim() || 'Simulated educational paper trade',
    simulated: true,
    createdAt: new Date().toISOString(),
  };

  return {
    order,
    portfolio: {
      ...portfolio,
      cashBalanceInr: nextCash,
      positions: nextPositions,
      orders: [order, ...portfolio.orders].slice(0, 200),
    },
  };
}

export function computePortfolioSummary(portfolio: PaperPortfolioState): {
  investedValueInr: number;
  currentValueInr: number;
  totalEquityInr: number;
  unrealizedPnlInr: number;
  totalReturnPct: number;
} {
  let investedValueInr = 0;
  let currentValueInr = 0;
  for (const pos of portfolio.positions) {
    investedValueInr += pos.avgPriceInr * pos.quantity;
    currentValueInr += pos.lastReferencePriceInr * pos.quantity;
  }
  const totalEquityInr = portfolio.cashBalanceInr + currentValueInr;
  const unrealizedPnlInr = currentValueInr - investedValueInr;
  const totalReturnPct =
    portfolio.initialCapitalInr > 0
      ? ((totalEquityInr - portfolio.initialCapitalInr) / portfolio.initialCapitalInr) * 100
      : 0;

  return {
    investedValueInr: Number(investedValueInr.toFixed(2)),
    currentValueInr: Number(currentValueInr.toFixed(2)),
    totalEquityInr: Number(totalEquityInr.toFixed(2)),
    unrealizedPnlInr: Number(unrealizedPnlInr.toFixed(2)),
    totalReturnPct: Number(totalReturnPct.toFixed(2)),
  };
}
