// Exact BigInt bonding-curve math and fee helpers for Pump.fun constant-product curves.
// Zero external dependencies; erasable TypeScript compatible with Node 22 strip-types.

export const BPS = 10_000n;
export const LAMPORTS_PER_SOL = 1_000_000_000n;
export const SOL_NUM = 1_000_000_000;

export interface Reserves {
  vq: bigint;
  vt: bigint;
  rq: bigint;
  rt: bigint;
}

export interface FeeSchedule {
  protocolBps: number;
  creatorBps: number;
}

/** Integer ceiling division for non-negative BigInts. */
export function ceilDiv(a: bigint, b: bigint): bigint {
  if (a <= 0n) return 0n;
  return (a + b - 1n) / b;
}

/** Curve fee = ceil(amount * bps / 10_000). */
export function feeOf(amount: bigint, bps: bigint): bigint {
  return ceilDiv(amount * bps, BPS);
}

/** Spot marginal price in SOL per base token unit (floating point, safe for ratios). */
export function spotPrice(r: Reserves): number {
  if (r.vt <= 0n || r.vq <= 0n) return 0;
  return Number(r.vq) / Number(r.vt);
}

/** Real quote reserves in SOL (floating point). */
export function rqToSol(rq: bigint): number {
  return Number(rq) / SOL_NUM;
}

/** Exact maximum buy spend (lamports) allowed in a single reply under max_order_bps_of_real_reserve. */
export function maxSingleReplyBuyLamports(rq: bigint, maxOrderBps: number): bigint {
  if (rq <= 0n || maxOrderBps <= 0) return 0n;
  return (rq * BigInt(maxOrderBps)) / BPS;
}

/** Exact curve-quote sell output before fees: floor(tokens * vq / (vt + tokens)). */
export function sellQuoteOut(tokens: bigint, r: Reserves): bigint {
  if (tokens <= 0n || r.vt + tokens <= 0n) return 0n;
  return (tokens * r.vq) / (r.vt + tokens);
}

/** Exact net SOL proceeds (lamports) from selling tokens against reserves r at given fee schedule. */
export function estimateSellProceeds(tokens: bigint, r: Reserves, fees: FeeSchedule): bigint {
  const rawQ = sellQuoteOut(tokens, r);
  const q = rawQ > r.rq ? r.rq : rawQ;
  const proto = feeOf(q, BigInt(fees.protocolBps));
  const creator = feeOf(q, BigInt(fees.creatorBps));
  const net = q - proto - creator;
  return net > 0n ? net : 0n;
}

/** Round-trip curve fee drag in basis points (approximate sum of entry + exit curve fees). */
export function roundTripCurveFeeBps(fees: FeeSchedule): number {
  return 2 * (fees.protocolBps + fees.creatorBps);
}

/** Theoretical gross price multiple from current rq to graduation (~85 SOL real quote, ~115 SOL virtual). */
export function grossUpsideToGraduation(vq: bigint): number {
  const vqSol = Number(vq) / SOL_NUM;
  if (vqSol <= 0) return 0;
  const targetVqSol = 115.0;
  if (vqSol >= targetVqSol) return 0;
  const ratio = targetVqSol / vqSol;
  return ratio * ratio - 1.0;
}
