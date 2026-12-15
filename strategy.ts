// CurveHazard v5: Convexity-Bounded Two-Sided Absorption Heat, Bundle-Overhang & Heat-Decay Strategy.
// Zero external dependencies; deterministic; Node 22 erasable TypeScript.

import {
  SOL_NUM,
  estimateSellProceeds,
  grossUpsideToGraduation,
  maxSingleReplyBuyLamports,
  rqToSol,
  spotPrice,
  type Reserves,
} from './math.ts';

// ---------------------------------------------------------------- protocol types

export interface HelloMsg {
  type: 'hello';
  protocol: string;
  seed: string;
  capital: { lamports: string };
  caps: {
    max_open_positions: number;
    max_order_bps_of_real_reserve: number;
    max_orders_per_batch: number;
    shorts: boolean;
    leverage: boolean;
  };
  latency_slots: number;
  fees: {
    protocol_bps_fallback: number;
    creator_bps_fallback: number;
    base_fee_lamports: string;
    priority_fee_lamports: string;
    failed_tx_bps: number;
  };
}

export interface CreateEvent {
  event: 'CreateEvent';
  slot: number;
  block_time: number | null;
  mint: string;
  creator: string;
  virtual_token_reserves: string;
  virtual_quote_reserves: string;
  real_token_reserves: string;
}

export interface TradeEvent {
  event: 'TradeEvent';
  slot: number;
  block_time: number | null;
  mint: string;
  is_buy: boolean;
  user: string;
  quote_amount: string;
  token_amount: string;
  virtual_token_reserves: string;
  virtual_quote_reserves: string;
  real_token_reserves: string;
  real_quote_reserves: string;
  fee_basis_points: string;
  creator_fee_basis_points: string;
  ix_name?: string;
}

export interface CompleteEvent {
  event: 'CompleteEvent';
  slot: number;
  block_time: number | null;
  mint: string;
}

export type ChainEvent = CreateEvent | TradeEvent | CompleteEvent;

export interface MarkMsg {
  mint: string;
  slot: number;
  virtual_token_reserves: string;
  virtual_quote_reserves: string;
  real_token_reserves: string;
  real_quote_reserves: string;
}

export interface FillMsg {
  client_id: string;
  mint: string;
  side: 'buy' | 'sell';
  status: 'filled' | 'rejected' | 'failed';
  reason: string | null;
  decided_slot: number;
  slot: number;
  quote_lamports: string;
  token_amount: string;
  fee_lamports: string;
  tx_fee_lamports: string;
  fee_fallback: boolean;
}

export interface AccountPosition {
  mint: string;
  token_amount: string;
  cost_lamports: string;
}

export interface BatchMsg {
  type: 'batch';
  seq: number;
  slot: number;
  events: ChainEvent[];
  marks: MarkMsg[];
  fills: FillMsg[];
  account: {
    cash_lamports: string;
    positions: AccountPosition[];
  };
}

export interface BuyOrder {
  client_id: string;
  mint: string;
  side: 'buy';
  quote_lamports: string;
  max_slippage_bps: number;
}

export interface SellOrder {
  client_id: string;
  mint: string;
  side: 'sell';
  token_amount: string;
  max_slippage_bps: number;
}

export type OrderMsg = BuyOrder | SellOrder;

export interface ReplyMsg {
  type: 'reply';
  seq: number;
  orders: OrderMsg[];
}

// ---------------------------------------------------------------- configuration

export interface CurveHazardConfig {
  // Dynamic fee-trap defense (blocks Dec 195-bps dynamic fee pools)
  maxProtocolFeeBps: number;
  maxTotalFeeBps: number;

  // High-convexity curve zone & survival age
  alphaMinRqSol: number;
  alphaMaxRqSol: number;
  minAgeSlots: number;
  maxAgeSlots: number;
  minPeakFrac: number;

  // Two-sided organic rotation normalized by peak reserves (anti-sybil & anti-exhaustion)
  minTurnover: number;
  maxTurnover: number;
  minSellRatio: number;
  maxSellRatio: number;
  minExactInShare: number;

  // Supercritical two-sided absorption crowd-heat signal
  heatWindowSlots: number;
  minHeatBuyers: number;
  minHeatSellers: number;
  minHeatBuyRatio: number;

  // Full anti-rug supply dispersion & Jito launch/single-slot bundle overhang defense
  maxTop1Share: number;
  maxTop3Share: number;
  earlyBundleWindowSlots: number;
  maxEarlyBundleShare: number;
  maxSlotCohortShare: number;

  // Convexity-bounded position sizing, survival-confirmed multi-tranche scaling & slippage
  maxTranches: number;
  trancheMinGain: number;
  trancheMaxRqSol: number;
  maxCoinExposureFrac: number;
  minCashReserveLamports: bigint;
  buySlippageBps: number;
  sellSlippageBps: number;

  // Asymmetric graduation-capture & heat-decay exit controls
  hardStopPct: number;
  trailArmPct: number;
  trailDropPct: number;
  nearGradRqSol: number;
  nearGradTrailPct: number;
  exitHeatWindowSlots: number;
  exitMinHeatBuyers: number;
  minHeatHoldSlots: number;
  decayMaxGain: number;
  decayMaxRqSol: number;
  staleSlots: number;
  maxHoldSlots: number;
  maxAlphaAttemptsPerMint: number;

  // Minimal-drag compliance pacing (min_distinct_mints = 20, min_buy = 0.01 SOL)
  targetDistinctMints: number;
  minQualifyingBuyLamports: bigint;
  probeBuyLamports: bigint;
  probeHoldSlots: number;
  paceStartSec: number;
  paceEndSec: number;
  probeMinRqSol: number;
}

export const DEFAULT_CONFIG: CurveHazardConfig = {
  maxProtocolFeeBps: 125,
  maxTotalFeeBps: 160,

  alphaMinRqSol: 30.0,
  alphaMaxRqSol: 52.0,
  minAgeSlots: 20,
  maxAgeSlots: 750,
  minPeakFrac: 0.88,

  minTurnover: 2.0,
  maxTurnover: 999.0,
  minSellRatio: 0.30,
  maxSellRatio: 999.0,
  minExactInShare: 0.25,

  heatWindowSlots: 20,
  minHeatBuyers: 14,
  minHeatSellers: 7,
  minHeatBuyRatio: 1.0,

  maxTop1Share: 1.0,
  maxTop3Share: 0.30,
  earlyBundleWindowSlots: 2,
  maxEarlyBundleShare: 0.30,
  maxSlotCohortShare: 0.38,

  maxTranches: 3,
  trancheMinGain: 0.05,
  trancheMaxRqSol: 56.0,
  maxCoinExposureFrac: 0.14,
  minCashReserveLamports: 400_000_000n,
  buySlippageBps: 300,
  sellSlippageBps: 2500,

  hardStopPct: 0.22,
  trailArmPct: 0.60,
  trailDropPct: 0.25,
  nearGradRqSol: 76.0,
  nearGradTrailPct: 0.18,
  exitHeatWindowSlots: 40,
  exitMinHeatBuyers: 7,
  minHeatHoldSlots: 25,
  decayMaxGain: 0.18,
  decayMaxRqSol: 60.0,
  staleSlots: 360,
  maxHoldSlots: 1000,
  maxAlphaAttemptsPerMint: 1,

  targetDistinctMints: 21,
  minQualifyingBuyLamports: 10_000_000n,
  probeBuyLamports: 10_200_000n,
  probeHoldSlots: 4,
  paceStartSec: 900,
  paceEndSec: 17_400,
  probeMinRqSol: 3.0,
};

// ---------------------------------------------------------------- internal state

interface RecentTrade {
  slot: number;
  isBuy: boolean;
  qSol: number;
  user: string;
}

interface MintTrack {
  mint: string;
  createSlot: number;
  creator: string;
  reserves: Reserves;
  markReserves: Reserves | null;
  peakRq: bigint;
  peakSlot: number;
  lastTradeSlot: number;
  complete: boolean;
  seenRealFee: boolean;
  protocolFeeBps: number;
  creatorFeeBps: number;
  buyVol: bigint;
  sellVol: bigint;
  totalBuys: number;
  exactInBuys: number;
  buyers: Set<string>;
  netTokens: Map<string, bigint>;
  firstBuySlot: Map<string, number>;
  circTokens: bigint;
  recent: RecentTrade[];
  recentHead: number;
  alphaAttempts: number;
  probeAttempted: boolean;
}

interface ActivePosition {
  mint: string;
  kind: 'alpha' | 'probe';
  entrySlot: number;
  lastBuySlot: number;
  tranches: number;
  avgEntryPrice: number;
  entryRqSol: number;
  peakPrice: number;
  peakRqSol: number;
  peakPriceSlot: number;
  boughtLamports: bigint;
  mustExit: boolean;
  sellRetries: number;
}

interface PendingOrderMeta {
  mint: string;
  side: 'buy' | 'sell';
  kind: 'alpha' | 'probe';
  decidedSlot: number;
  decidedPrice: number;
  decidedRqSol: number;
}

interface DispersionMetrics {
  top1: number;
  top3: number;
  earlyBundle: number;
  maxSlotCohort: number;
}

// ---------------------------------------------------------------- helpers

function computeDispersion(m: MintTrack, earlyWindowSlots: number): DispersionMetrics {
  if (m.circTokens <= 0n || m.netTokens.size === 0) {
    return { top1: 1.0, top3: 1.0, earlyBundle: 1.0, maxSlotCohort: 1.0 };
  }
  let b1 = 0n;
  let b2 = 0n;
  let b3 = 0n;
  let earlySum = 0n;
  const earlyCutoff = m.createSlot + earlyWindowSlots;
  const slotCohorts = new Map<number, bigint>();

  for (const [user, bal] of m.netTokens) {
    if (bal <= 0n) continue;
    if (bal >= b1) {
      b3 = b2;
      b2 = b1;
      b1 = bal;
    } else if (bal >= b2) {
      b3 = b2;
      b2 = bal;
    } else if (bal > b3) {
      b3 = bal;
    }
    const fs = m.firstBuySlot.get(user);
    if (fs !== undefined) {
      if (fs <= earlyCutoff) earlySum += bal;
      slotCohorts.set(fs, (slotCohorts.get(fs) ?? 0n) + bal);
    }
  }

  let maxCohort = 0n;
  for (const c of slotCohorts.values()) {
    if (c > maxCohort) maxCohort = c;
  }

  const circ = Number(m.circTokens);
  return {
    top1: Number(b1) / circ,
    top3: Number(b1 + b2 + b3) / circ,
    earlyBundle: Number(earlySum) / circ,
    maxSlotCohort: Number(maxCohort) / circ,
  };
}

function pruneRecent(m: MintTrack, curSlot: number, maxWindow: number): void {
  const cutoff = curSlot - maxWindow;
  while (m.recentHead < m.recent.length && m.recent[m.recentHead]!.slot < cutoff) {
    m.recentHead++;
  }
  if (m.recentHead > 64 && m.recentHead * 2 >= m.recent.length) {
    m.recent = m.recent.slice(m.recentHead);
    m.recentHead = 0;
  }
}

function windowHeatStats(
  m: MintTrack,
  curSlot: number,
  windowSlots: number,
  maxKeepWindow: number,
): {
  uniqueBuyers: number;
  uniqueSellers: number;
  buyVolSol: number;
  sellVolSol: number;
  netFlowSol: number;
} {
  pruneRecent(m, curSlot, maxKeepWindow);
  const cutoff = curSlot - windowSlots;
  let buyVolSol = 0;
  let sellVolSol = 0;
  const buyers = new Set<string>();
  const sellers = new Set<string>();
  for (let i = m.recentHead; i < m.recent.length; i++) {
    const tr = m.recent[i]!;
    if (tr.slot < cutoff) continue;
    if (tr.isBuy) {
      buyVolSol += tr.qSol;
      buyers.add(tr.user);
    } else {
      sellVolSol += tr.qSol;
      sellers.add(tr.user);
    }
  }
  return {
    uniqueBuyers: buyers.size,
    uniqueSellers: sellers.size,
    buyVolSol,
    sellVolSol,
    netFlowSol: buyVolSol - sellVolSol,
  };
}

// ---------------------------------------------------------------- strategy engine

export class CurveHazardStrategy {
  private readonly cfg: CurveHazardConfig;
  private readonly maxRecentWindow: number;
  private hello: HelloMsg | null = null;
  private readonly mints = new Map<string, MintTrack>();
  private readonly active = new Map<string, ActivePosition>();
  private readonly pendingById = new Map<string, PendingOrderMeta>();
  private readonly pendingBuyMints = new Set<string>();
  private readonly pendingSellMints = new Set<string>();
  private readonly countedMints = new Set<string>();
  private orderSeq = 0;
  private firstSlot: number | null = null;
  private firstBlockTime: number | null = null;
  private lastBlockTime: number | null = null;
  private txFeeLamports = 105_000n;

  constructor(overrides: Partial<CurveHazardConfig> = {}) {
    this.cfg = { ...DEFAULT_CONFIG, ...overrides };
    this.maxRecentWindow = Math.max(this.cfg.heatWindowSlots, this.cfg.exitHeatWindowSlots, 45);
  }

  onHello(msg: HelloMsg): void {
    this.hello = msg;
    this.txFeeLamports = BigInt(msg.fees.base_fee_lamports) + BigInt(msg.fees.priority_fee_lamports);
  }

  private nextClientId(prefix: string): string {
    this.orderSeq++;
    return `${prefix}${this.orderSeq}`;
  }

  private elapsedSeconds(slot: number): number {
    if (this.firstBlockTime !== null && this.lastBlockTime !== null && this.lastBlockTime >= this.firstBlockTime) {
      return this.lastBlockTime - this.firstBlockTime;
    }
    if (this.firstSlot !== null) {
      return Math.max(0, (slot - this.firstSlot) * 0.4);
    }
    return 0;
  }

  private ingestEvents(batch: BatchMsg): Set<string> {
    const touched = new Set<string>();
    const protoFallback = this.hello?.fees.protocol_bps_fallback ?? 95;
    const creatorFallback = this.hello?.fees.creator_bps_fallback ?? 30;

    if (this.firstSlot === null) this.firstSlot = batch.slot;

    for (let i = 0; i < batch.events.length; i++) {
      const ev = batch.events[i]!;
      if (ev.block_time !== null && ev.block_time !== undefined) {
        if (this.firstBlockTime === null || ev.block_time < this.firstBlockTime) {
          this.firstBlockTime = ev.block_time;
        }
        if (this.lastBlockTime === null || ev.block_time > this.lastBlockTime) {
          this.lastBlockTime = ev.block_time;
        }
      }

      if (ev.event === 'CreateEvent') {
        const res: Reserves = {
          vq: BigInt(ev.virtual_quote_reserves),
          vt: BigInt(ev.virtual_token_reserves),
          rq: 0n,
          rt: BigInt(ev.real_token_reserves),
        };
        this.mints.set(ev.mint, {
          mint: ev.mint,
          createSlot: ev.slot,
          creator: ev.creator,
          reserves: res,
          markReserves: null,
          peakRq: 0n,
          peakSlot: ev.slot,
          lastTradeSlot: ev.slot,
          complete: false,
          seenRealFee: false,
          protocolFeeBps: protoFallback,
          creatorFeeBps: creatorFallback,
          buyVol: 0n,
          sellVol: 0n,
          totalBuys: 0,
          exactInBuys: 0,
          buyers: new Set<string>(),
          netTokens: new Map<string, bigint>(),
          firstBuySlot: new Map<string, number>(),
          circTokens: 0n,
          recent: [],
          recentHead: 0,
          alphaAttempts: 0,
          probeAttempted: false,
        });
        touched.add(ev.mint);
      } else if (ev.event === 'TradeEvent') {
        const m = this.mints.get(ev.mint);
        if (!m) continue;
        const rq = BigInt(ev.real_quote_reserves);
        m.reserves = {
          vq: BigInt(ev.virtual_quote_reserves),
          vt: BigInt(ev.virtual_token_reserves),
          rq,
          rt: BigInt(ev.real_token_reserves),
        };
        if (rq > m.peakRq) {
          m.peakRq = rq;
          m.peakSlot = ev.slot;
        }
        m.lastTradeSlot = ev.slot;
        const fb = Number(ev.fee_basis_points);
        if (fb > 0) {
          m.protocolFeeBps = fb;
          m.creatorFeeBps = Number(ev.creator_fee_basis_points);
          m.seenRealFee = true;
        }
        const q = BigInt(ev.quote_amount);
        const t = BigInt(ev.token_amount);
        if (ev.is_buy) {
          m.buyVol += q;
          m.totalBuys++;
          if (ev.ix_name && ev.ix_name.includes('exact')) m.exactInBuys++;
          m.buyers.add(ev.user);
          if (!m.firstBuySlot.has(ev.user)) {
            m.firstBuySlot.set(ev.user, ev.slot);
          }
          const prev = m.netTokens.get(ev.user) ?? 0n;
          m.netTokens.set(ev.user, prev + t);
          m.circTokens += t;
        } else {
          m.sellVol += q;
          const prev = m.netTokens.get(ev.user) ?? 0n;
          if (prev > 0n) {
            const sub = prev > t ? t : prev;
            if (prev <= t) m.netTokens.delete(ev.user);
            else m.netTokens.set(ev.user, prev - t);
            m.circTokens -= sub;
          }
        }
        m.recent.push({
          slot: ev.slot,
          isBuy: ev.is_buy,
          qSol: Number(q) / SOL_NUM,
          user: ev.user,
        });
        touched.add(ev.mint);
      } else if (ev.event === 'CompleteEvent') {
        const m = this.mints.get(ev.mint);
        if (m) {
          m.complete = true;
          m.buyers.clear();
          m.netTokens.clear();
          m.firstBuySlot.clear();
          m.recent = [];
          m.recentHead = 0;
        }
      }
    }

    for (let i = 0; i < batch.marks.length; i++) {
      const mk = batch.marks[i]!;
      const m = this.mints.get(mk.mint);
      if (!m) continue;
      m.markReserves = {
        vq: BigInt(mk.virtual_quote_reserves),
        vt: BigInt(mk.virtual_token_reserves),
        rq: BigInt(mk.real_quote_reserves),
        rt: BigInt(mk.real_token_reserves),
      };
    }

    return touched;
  }

  private ingestFills(batch: BatchMsg, acctPosMap: Map<string, AccountPosition>): void {
    for (let i = 0; i < batch.fills.length; i++) {
      const f = batch.fills[i]!;
      const meta = this.pendingById.get(f.client_id);
      if (meta) {
        this.pendingById.delete(f.client_id);
        if (meta.side === 'buy') this.pendingBuyMints.delete(meta.mint);
        else this.pendingSellMints.delete(meta.mint);
      }

      const isHarnessClose = f.client_id.startsWith('_');
      if (isHarnessClose) {
        const pos = this.active.get(f.mint);
        if (pos && pos.boughtLamports >= this.cfg.minQualifyingBuyLamports) {
          this.countedMints.add(f.mint);
        }
        this.active.delete(f.mint);
        continue;
      }

      if (f.side === 'buy') {
        if (f.status === 'filled') {
          const paid = BigInt(f.quote_lamports);
          const toks = BigInt(f.token_amount);
          const fillPrice = toks > 0n ? Number(paid) / Number(toks) : meta?.decidedPrice ?? 0;
          const m = this.mints.get(f.mint);
          const curRes = m ? m.markReserves ?? m.reserves : null;
          const curRqSol = curRes ? rqToSol(curRes.rq) : meta?.decidedRqSol ?? 0;
          const curSpot = curRes ? spotPrice(curRes) : fillPrice;
          const existing = this.active.get(f.mint);
          if (!existing) {
            this.active.set(f.mint, {
              mint: f.mint,
              kind: meta?.kind ?? 'alpha',
              entrySlot: f.slot,
              lastBuySlot: f.slot,
              tranches: 1,
              avgEntryPrice: curSpot > 0 ? curSpot : fillPrice,
              entryRqSol: curRqSol,
              peakPrice: curSpot > 0 ? curSpot : fillPrice,
              peakRqSol: curRqSol,
              peakPriceSlot: f.slot,
              boughtLamports: paid,
              mustExit: false,
              sellRetries: 0,
            });
            if (m && (meta?.kind ?? 'alpha') === 'alpha') {
              m.alphaAttempts++;
            }
          } else {
            const acct = acctPosMap.get(f.mint);
            const totalCost = acct ? BigInt(acct.cost_lamports) : existing.boughtLamports + paid;
            const totalToks = acct ? BigInt(acct.token_amount) : toks;
            existing.boughtLamports += paid;
            existing.tranches++;
            existing.lastBuySlot = f.slot;
            if (totalToks > 0n) existing.avgEntryPrice = Number(totalCost) / Number(totalToks);
          }
        }
      } else {
        const pos = this.active.get(f.mint);
        if (f.status === 'filled') {
          const acct = acctPosMap.get(f.mint);
          if (!acct || BigInt(acct.token_amount) === 0n) {
            if (pos && pos.boughtLamports >= this.cfg.minQualifyingBuyLamports) {
              this.countedMints.add(f.mint);
            }
            this.active.delete(f.mint);
          } else if (pos) {
            pos.sellRetries = 0;
          }
        } else if (f.status === 'failed' || f.status === 'rejected') {
          const acct = acctPosMap.get(f.mint);
          if (acct && BigInt(acct.token_amount) > 0n && pos) {
            pos.mustExit = true;
            pos.sellRetries++;
          } else {
            this.active.delete(f.mint);
          }
        }
      }
    }

    for (const mint of [...this.active.keys()]) {
      const acct = acctPosMap.get(mint);
      if (!acct || BigInt(acct.token_amount) === 0n) {
        const pos = this.active.get(mint)!;
        if (pos.boughtLamports >= this.cfg.minQualifyingBuyLamports) {
          this.countedMints.add(mint);
        }
        this.active.delete(mint);
      }
    }
  }

  private estimateEquityLamports(cash: bigint, acctPosMap: Map<string, AccountPosition>): bigint {
    let eq = cash;
    for (const [mint, ap] of acctPosMap) {
      const m = this.mints.get(mint);
      if (!m) continue;
      const r = m.markReserves ?? m.reserves;
      const net = estimateSellProceeds(BigInt(ap.token_amount), r, {
        protocolBps: m.protocolFeeBps,
        creatorBps: m.creatorFeeBps,
      });
      if (net > this.txFeeLamports) eq += net - this.txFeeLamports;
    }
    return eq;
  }

  private passesAlphaEntry(m: MintTrack, slot: number): { ok: boolean; score: number } {
    const cfg = this.cfg;
    if (m.complete || !m.seenRealFee) return { ok: false, score: 0 };

    // 1. Dynamic fee-trap defense (blocks Dec 195-bps dynamic fee pools)
    const totalFeeBps = m.protocolFeeBps + m.creatorFeeBps;
    if (m.protocolFeeBps > cfg.maxProtocolFeeBps || totalFeeBps > cfg.maxTotalFeeBps) {
      return { ok: false, score: 0 };
    }

    // 2. High-convexity curve zone & survival age
    const r = m.markReserves ?? m.reserves;
    const rqSol = rqToSol(r.rq);
    if (rqSol < cfg.alphaMinRqSol || rqSol > cfg.alphaMaxRqSol) return { ok: false, score: 0 };
    const age = slot - m.createSlot;
    if (age < cfg.minAgeSlots || age > cfg.maxAgeSlots) return { ok: false, score: 0 };

    // 3. Peak proximity (prevents catching dead-cat bounces off collapsed peaks)
    const peakRqSol = rqToSol(m.peakRq);
    if (peakRqSol <= 0 || rqSol < cfg.minPeakFrac * peakRqSol) return { ok: false, score: 0 };

    // 4. Two-sided organic rotation normalized by PEAK reserves (anti-sybil & anti-exhaustion)
    const buyVolSol = Number(m.buyVol) / SOL_NUM;
    const sellVolSol = Number(m.sellVol) / SOL_NUM;
    if (buyVolSol <= 0) return { ok: false, score: 0 };
    const turnoverOnPeak = (buyVolSol + sellVolSol) / Math.max(0.01, peakRqSol);
    const sellRatio = sellVolSol / buyVolSol;
    if (turnoverOnPeak < cfg.minTurnover || turnoverOnPeak > cfg.maxTurnover) {
      return { ok: false, score: 0 };
    }
    if (sellRatio < cfg.minSellRatio || sellRatio > cfg.maxSellRatio) {
      return { ok: false, score: 0 };
    }
    if (m.totalBuys > 0 && m.exactInBuys / m.totalBuys < cfg.minExactInShare) {
      return { ok: false, score: 0 };
    }

    // 5. Supercritical two-sided absorption crowd-heat signal
    const heat = windowHeatStats(m, slot, cfg.heatWindowSlots, this.maxRecentWindow);
    if (heat.uniqueBuyers < cfg.minHeatBuyers || heat.uniqueSellers < cfg.minHeatSellers) {
      return { ok: false, score: 0 };
    }
    if (heat.netFlowSol < 0 || heat.buyVolSol < cfg.minHeatBuyRatio * heat.sellVolSol) {
      return { ok: false, score: 0 };
    }

    // 6. Full anti-rug supply dispersion & Jito launch/single-slot bundle overhang defense
    const disp = computeDispersion(m, cfg.earlyBundleWindowSlots);
    if (
      disp.top1 > cfg.maxTop1Share ||
      disp.top3 > cfg.maxTop3Share ||
      disp.earlyBundle > cfg.maxEarlyBundleShare ||
      disp.maxSlotCohort > cfg.maxSlotCohortShare
    ) {
      return { ok: false, score: 0 };
    }

    const heatIntensity = heat.uniqueBuyers + heat.uniqueSellers;
    const dispersionQuality = Math.max(0.1, (1.0 - disp.top3) * (1.0 - disp.earlyBundle));
    const upside = grossUpsideToGraduation(r.vq);
    return { ok: true, score: heatIntensity * dispersionQuality * rqSol * upside };
  }

  onBatch(batch: BatchMsg): ReplyMsg {
    const caps = this.hello?.caps ?? {
      max_open_positions: 5,
      max_order_bps_of_real_reserve: 100,
      max_orders_per_batch: 16,
      shorts: false,
      leverage: false,
    };

    const acctPosMap = new Map<string, AccountPosition>();
    for (let i = 0; i < batch.account.positions.length; i++) {
      const ap = batch.account.positions[i]!;
      if (BigInt(ap.token_amount) > 0n) acctPosMap.set(ap.mint, ap);
    }

    const touched = this.ingestEvents(batch);
    this.ingestFills(batch, acctPosMap);

    let cash = BigInt(batch.account.cash_lamports);
    const equity = this.estimateEquityLamports(cash, acctPosMap);
    const orders: OrderMsg[] = [];
    const maxOrders = caps.max_orders_per_batch;

    // -------------------------------------------------------- STEP 1: EXITS & FAILED-SELL AUTO-RETRY

    const heldMints = [...acctPosMap.keys()].sort();
    for (let i = 0; i < heldMints.length; i++) {
      if (orders.length >= maxOrders) break;
      const mint = heldMints[i]!;
      const ap = acctPosMap.get(mint)!;
      const m = this.mints.get(mint);
      const pos = this.active.get(mint);
      if (!m || m.complete || !pos) continue;
      if (this.pendingSellMints.has(mint)) continue;

      const r = m.markReserves ?? m.reserves;
      const curPrice = spotPrice(r);
      const curRqSol = rqToSol(r.rq);

      if (curPrice > pos.peakPrice) {
        pos.peakPrice = curPrice;
        pos.peakPriceSlot = batch.slot;
      }
      if (curRqSol > pos.peakRqSol) {
        pos.peakRqSol = curRqSol;
      }

      let shouldExit = pos.mustExit;
      let urgent = pos.sellRetries > 0;

      if (!shouldExit && pos.kind === 'probe') {
        const heldSlots = batch.slot - pos.entrySlot;
        const ret = pos.avgEntryPrice > 0 ? curPrice / pos.avgEntryPrice - 1 : 0;
        if (heldSlots >= this.cfg.probeHoldSlots || ret <= -0.06 || ret >= 0.06) {
          shouldExit = true;
        }
      } else if (!shouldExit && pos.kind === 'alpha') {
        const gain = pos.avgEntryPrice > 0 ? curPrice / pos.avgEntryPrice - 1 : 0;
        const ddFromPeak = pos.peakPrice > 0 ? 1 - curPrice / pos.peakPrice : 0;
        const heldSlots = batch.slot - pos.entrySlot;
        const staleSlots = batch.slot - pos.peakPriceSlot;

        if (gain <= -this.cfg.hardStopPct) {
          shouldExit = true;
          urgent = true;
        } else if (pos.peakRqSol >= this.cfg.nearGradRqSol && ddFromPeak >= this.cfg.nearGradTrailPct) {
          shouldExit = true;
        } else if (
          pos.peakPrice >= pos.avgEntryPrice * (1 + this.cfg.trailArmPct) &&
          ddFromPeak >= this.cfg.trailDropPct
        ) {
          shouldExit = true;
        } else if (
          heldSlots >= this.cfg.minHeatHoldSlots &&
          gain < this.cfg.decayMaxGain &&
          curRqSol < this.cfg.decayMaxRqSol
        ) {
          const exitHeat = windowHeatStats(m, batch.slot, this.cfg.exitHeatWindowSlots, this.maxRecentWindow);
          if (exitHeat.uniqueBuyers < this.cfg.exitMinHeatBuyers && exitHeat.netFlowSol <= 0) {
            shouldExit = true;
          }
        }
        if (!shouldExit && staleSlots >= this.cfg.staleSlots && curRqSol < this.cfg.nearGradRqSol) {
          shouldExit = true;
        }
        if (!shouldExit && heldSlots >= this.cfg.maxHoldSlots && curRqSol < 76.0) {
          shouldExit = true;
        }
      }

      if (shouldExit) {
        if (cash < this.txFeeLamports) continue;
        const retryMult = Math.min(12, 1 << Math.min(3, pos.sellRetries));
        const baseSlip = urgent ? Math.max(this.cfg.sellSlippageBps, 1400) : this.cfg.sellSlippageBps;
        const slipBps = Math.min(8500, baseSlip * retryMult);
        const cid = this.nextClientId('s');
        orders.push({
          client_id: cid,
          mint,
          side: 'sell',
          token_amount: ap.token_amount,
          max_slippage_bps: slipBps,
        });
        this.pendingById.set(cid, {
          mint,
          side: 'sell',
          kind: pos.kind,
          decidedSlot: batch.slot,
          decidedPrice: curPrice,
          decidedRqSol: curRqSol,
        });
        this.pendingSellMints.add(mint);
        cash -= this.txFeeLamports;
      }
    }

    // -------------------------------------------------------- STEP 2A: SURVIVAL-CONFIRMED MULTI-TRANCHE SCALING

    const maxCoinExposure = BigInt(Math.floor(Number(equity) * this.cfg.maxCoinExposureFrac));
    if (this.cfg.maxTranches > 1) {
      for (let i = 0; i < heldMints.length; i++) {
        if (orders.length >= maxOrders) break;
        const mint = heldMints[i]!;
        const pos = this.active.get(mint);
        const ap = acctPosMap.get(mint)!;
        const m = this.mints.get(mint);
        if (!pos || !m || m.complete || pos.kind !== 'alpha') continue;
        if (pos.mustExit || this.pendingSellMints.has(mint) || this.pendingBuyMints.has(mint)) continue;
        if (pos.tranches >= this.cfg.maxTranches) continue;
        if (!touched.has(mint)) continue;

        // Fee-trap defense & curve ceiling
        const totalFeeBps = m.protocolFeeBps + m.creatorFeeBps;
        if (m.protocolFeeBps > this.cfg.maxProtocolFeeBps || totalFeeBps > this.cfg.maxTotalFeeBps) continue;

        const r = m.markReserves ?? m.reserves;
        const curRqSol = rqToSol(r.rq);
        const curPrice = spotPrice(r);
        if (curRqSol < this.cfg.alphaMinRqSol || curRqSol > this.cfg.trancheMaxRqSol) continue;

        // Require survival confirmation (non-negative gain & positive live crowd heat & clean dispersion)
        const gain = pos.avgEntryPrice > 0 ? curPrice / pos.avgEntryPrice - 1 : -1;
        if (gain < this.cfg.trancheMinGain) continue;
        const heat = windowHeatStats(m, batch.slot, this.cfg.heatWindowSlots, this.maxRecentWindow);
        if (heat.uniqueBuyers < this.cfg.minHeatBuyers || heat.netFlowSol < 0) continue;
        const disp = computeDispersion(m, this.cfg.earlyBundleWindowSlots);
        if (disp.top3 > this.cfg.maxTop3Share || disp.earlyBundle > this.cfg.maxEarlyBundleShare) continue;

        const currentCost = BigInt(ap.cost_lamports);
        if (currentCost >= maxCoinExposure) continue;
        const remainingExposure = maxCoinExposure - currentCost;
        // Keep a 2% buffer below max_order_bps_of_real_reserve so multi-tranche buys remain valid under 2x fee offset shifts
        const capByReserve = (maxSingleReplyBuyLamports(r.rq, caps.max_order_bps_of_real_reserve) * 98n) / 100n;
        const availableCash = cash > this.cfg.minCashReserveLamports + this.txFeeLamports
          ? cash - this.cfg.minCashReserveLamports - this.txFeeLamports
          : 0n;

        let spend = capByReserve;
        if (spend > remainingExposure) spend = remainingExposure;
        if (spend > availableCash) spend = availableCash;
        if (spend < this.cfg.minQualifyingBuyLamports) continue;

        const cid = this.nextClientId('a');
        orders.push({
          client_id: cid,
          mint,
          side: 'buy',
          quote_lamports: spend.toString(),
          max_slippage_bps: this.cfg.buySlippageBps,
        });
        this.pendingById.set(cid, {
          mint,
          side: 'buy',
          kind: 'alpha',
          decidedSlot: batch.slot,
          decidedPrice: curPrice,
          decidedRqSol: curRqSol,
        });
        this.pendingBuyMints.add(mint);
        cash -= spend + this.txFeeLamports;
      }
    }

    // -------------------------------------------------------- STEP 2B: NEW ALPHA CORE ENTRIES

    const occupiedMints = new Set<string>(acctPosMap.keys());
    for (const pm of this.pendingBuyMints) occupiedMints.add(pm);
    let openSlotsLeft = caps.max_open_positions - occupiedMints.size;

    if (openSlotsLeft > 0 && orders.length < maxOrders) {
      const candidates: Array<{ mint: string; m: MintTrack; score: number }> = [];
      for (const mint of touched) {
        if (occupiedMints.has(mint)) continue;
        const m = this.mints.get(mint);
        if (!m || m.complete) continue;
        if (m.alphaAttempts >= this.cfg.maxAlphaAttemptsPerMint) continue;
        const health = this.passesAlphaEntry(m, batch.slot);
        if (!health.ok) continue;
        candidates.push({ mint, m, score: health.score });
      }
      candidates.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.mint < b.mint ? -1 : 1));

      for (let i = 0; i < candidates.length && openSlotsLeft > 0 && orders.length < maxOrders; i++) {
        const c = candidates[i]!;
        const r = c.m.markReserves ?? c.m.reserves;
        // Keep a 2% buffer below max_order_bps_of_real_reserve so multi-tranche buys remain valid under 2x fee offset shifts
        const capByReserve = (maxSingleReplyBuyLamports(r.rq, caps.max_order_bps_of_real_reserve) * 98n) / 100n;
        const availableCash = cash > this.cfg.minCashReserveLamports + this.txFeeLamports
          ? cash - this.cfg.minCashReserveLamports - this.txFeeLamports
          : 0n;

        let spend = capByReserve;
        if (spend > maxCoinExposure) spend = maxCoinExposure;
        if (spend > availableCash) spend = availableCash;
        if (spend < this.cfg.minQualifyingBuyLamports) continue;

        const cid = this.nextClientId('b');
        orders.push({
          client_id: cid,
          mint: c.mint,
          side: 'buy',
          quote_lamports: spend.toString(),
          max_slippage_bps: this.cfg.buySlippageBps,
        });
        this.pendingById.set(cid, {
          mint: c.mint,
          side: 'buy',
          kind: 'alpha',
          decidedSlot: batch.slot,
          decidedPrice: spotPrice(r),
          decidedRqSol: rqToSol(r.rq),
        });
        this.pendingBuyMints.add(c.mint);
        occupiedMints.add(c.mint);
        openSlotsLeft--;
        cash -= spend + this.txFeeLamports;
      }
    }

    // -------------------------------------------------------- STEP 3: MINIMAL-DRAG COMPLIANCE PACING

    const effectiveQualified = new Set<string>(this.countedMints);
    let activeProbes = 0;
    for (const [mint, pos] of this.active) {
      if (pos.boughtLamports >= this.cfg.minQualifyingBuyLamports) effectiveQualified.add(mint);
      if (pos.kind === 'probe') activeProbes++;
    }
    for (const meta of this.pendingById.values()) {
      if (meta.side === 'buy') {
        effectiveQualified.add(meta.mint);
        if (meta.kind === 'probe') activeProbes++;
      }
    }

    const elapsedSec = this.elapsedSeconds(batch.slot);
    let targetByNow = 0;
    if (elapsedSec >= this.cfg.paceStartSec) {
      const frac = Math.min(1.0, (elapsedSec - this.cfg.paceStartSec) / Math.max(1, this.cfg.paceEndSec - this.cfg.paceStartSec));
      targetByNow = Math.min(this.cfg.targetDistinctMints, Math.ceil(frac * this.cfg.targetDistinctMints));
    }

    const urgentCompliance = elapsedSec >= 15_600 && effectiveQualified.size < this.cfg.targetDistinctMints;
    const minFreeSlotsForAlpha = urgentCompliance ? 0 : 1;
    const maxConcurrentProbes = urgentCompliance ? 2 : 1;

    if (
      effectiveQualified.size < targetByNow &&
      activeProbes < maxConcurrentProbes &&
      openSlotsLeft > minFreeSlotsForAlpha &&
      orders.length < maxOrders &&
      cash >= this.cfg.probeBuyLamports + this.txFeeLamports + 50_000_000n
    ) {
      const minProbeRq = urgentCompliance ? 1.15 : this.cfg.probeMinRqSol;
      const maxProbeProtoFee = urgentCompliance ? 220 : this.cfg.maxProtocolFeeBps;
      const maxProbeTotalFee = urgentCompliance ? 260 : this.cfg.maxTotalFeeBps;

      let bestProbe: { mint: string; m: MintTrack; score: number } | null = null;
      for (const mint of touched) {
        if (occupiedMints.has(mint) || effectiveQualified.has(mint)) continue;
        const m = this.mints.get(mint);
        if (!m || m.complete || m.probeAttempted || !m.seenRealFee) continue;
        if (m.protocolFeeBps > maxProbeProtoFee || m.protocolFeeBps + m.creatorFeeBps > maxProbeTotalFee) continue;
        const r = m.markReserves ?? m.reserves;
        const rqSol = rqToSol(r.rq);
        if (rqSol < minProbeRq) continue;
        const cap = maxSingleReplyBuyLamports(r.rq, caps.max_order_bps_of_real_reserve);
        if (cap < this.cfg.probeBuyLamports) continue;
        const age = batch.slot - m.createSlot;
        if (!urgentCompliance && (age < 10 || m.buyers.size < 8)) continue;
        const heat = windowHeatStats(m, batch.slot, 30, this.maxRecentWindow);
        if (!urgentCompliance && heat.netFlowSol < -0.5) continue;
        const feePenalty = (m.protocolFeeBps + m.creatorFeeBps) / 100.0;
        const score = rqSol * 0.2 + Math.min(3.0, Math.max(-1.0, heat.netFlowSol)) - feePenalty * 4.0;
        if (!bestProbe || score > bestProbe.score || (score === bestProbe.score && mint < bestProbe.mint)) {
          bestProbe = { mint, m, score };
        }
      }

      if (bestProbe) {
        const r = bestProbe.m.markReserves ?? bestProbe.m.reserves;
        const cid = this.nextClientId('p');
        orders.push({
          client_id: cid,
          mint: bestProbe.mint,
          side: 'buy',
          quote_lamports: this.cfg.probeBuyLamports.toString(),
          max_slippage_bps: 600,
        });
        bestProbe.m.probeAttempted = true;
        this.pendingById.set(cid, {
          mint: bestProbe.mint,
          side: 'buy',
          kind: 'probe',
          decidedSlot: batch.slot,
          decidedPrice: spotPrice(r),
          decidedRqSol: rqToSol(r.rq),
        });
        this.pendingBuyMints.add(bestProbe.mint);
        occupiedMints.add(bestProbe.mint);
      }
    }

    return { type: 'reply', seq: batch.seq, orders };
  }
}

export function createCurveHazardStrategy(overrides: Partial<CurveHazardConfig> = {}): CurveHazardStrategy {
  return new CurveHazardStrategy(overrides);
}
