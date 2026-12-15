// Unit test suite for CurveHazard (Node 22 built-in node:test, zero dependencies).

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ceilDiv,
  estimateSellProceeds,
  feeOf,
  grossUpsideToGraduation,
  maxSingleReplyBuyLamports,
  roundTripCurveFeeBps,
  sellQuoteOut,
  spotPrice,
} from '../math.ts';
import {
  createCurveHazardStrategy,
  type BatchMsg,
  type ChainEvent,
  type HelloMsg,
  type TradeEvent,
} from '../strategy.ts';

const BASE_HELLO: HelloMsg = {
  type: 'hello',
  protocol: 'agent-fun/replay/v2',
  seed: '123456789',
  capital: { lamports: '10000000000' },
  caps: {
    max_open_positions: 5,
    max_order_bps_of_real_reserve: 100,
    max_orders_per_batch: 16,
    shorts: false,
    leverage: false,
  },
  latency_slots: 2,
  fees: {
    protocol_bps_fallback: 95,
    creator_bps_fallback: 30,
    base_fee_lamports: '5000',
    priority_fee_lamports: '100000',
    failed_tx_bps: 200,
  },
};

function makeOrganicCoinEvents(
  mint: string,
  startSlot: number,
  feeBps: string,
  creatorFeeBps: string,
  ixName = 'buy_exact_quote_in',
  bundleHeavy = false,
): ChainEvent[] {
  const events: ChainEvent[] = [
    {
      event: 'CreateEvent',
      slot: startSlot,
      block_time: 1_700_000_000,
      mint,
      creator: 'creator_wallet',
      virtual_token_reserves: '1073000000000000',
      virtual_quote_reserves: '30000000000',
      real_token_reserves: '793100000000000',
    },
  ];

  // Build dispersed organic history across slots startSlot+3 .. startSlot+35
  // Reaching rq = 35 SOL with high two-sided turnover (>= 2.0), sellRatio (>= 0.30),
  // >= 14 recent buyers and >= 7 recent sellers in the last 20 slots!
  let rq = 0n;
  let vq = 30_000_000_000n;
  let vt = 1_073_000_000_000_000n;
  let rt = 793_100_000_000_000n;

  if (bundleHeavy) {
    // Launch bundle in startSlot + 1 holding massive share of tokens
    for (let b = 0; b < 5; b++) {
      const q = 5_000_000_000n;
      const t = 40_000_000_000_000n;
      rq += q;
      vq += q;
      vt -= t;
      rt -= t;
      events.push({
        event: 'TradeEvent',
        slot: startSlot + 1,
        block_time: 1_700_000_001,
        mint,
        is_buy: true,
        user: `bundle_${b}`,
        quote_amount: q.toString(),
        token_amount: t.toString(),
        virtual_token_reserves: vt.toString(),
        virtual_quote_reserves: vq.toString(),
        real_token_reserves: rt.toString(),
        real_quote_reserves: rq.toString(),
        fee_basis_points: feeBps,
        creator_fee_basis_points: creatorFeeBps,
        ix_name: ixName,
      });
    }
  }

  // Early phase (slots +4..+18): 18 buys and 10 sells by distinct users to build organic rotation
  for (let i = 0; i < 18; i++) {
    const sl = startSlot + 4 + Math.floor(i / 2);
    const q = bundleHeavy ? 1_000_000_000n : 2_000_000_000n;
    const t = bundleHeavy ? 4_000_000_000_000n : 10_000_000_000_000n;
    rq += q;
    vq += q;
    vt -= t;
    rt -= t;
    events.push({
      event: 'TradeEvent',
      slot: sl,
      block_time: 1_700_000_000 + sl - startSlot,
      mint,
      is_buy: true,
      user: `early_u_${i}`,
      quote_amount: q.toString(),
      token_amount: t.toString(),
      virtual_token_reserves: vt.toString(),
      virtual_quote_reserves: vq.toString(),
      real_token_reserves: rt.toString(),
      real_quote_reserves: rq.toString(),
      fee_basis_points: feeBps,
      creator_fee_basis_points: creatorFeeBps,
      ix_name: ixName,
    });
    if (i < 10) {
      const sq = bundleHeavy ? 800_000_000n : 1_500_000_000n;
      const st = bundleHeavy ? 3_000_000_000_000n : 7_000_000_000_000n;
      rq -= sq;
      vq -= sq;
      vt += st;
      rt += st;
      events.push({
        event: 'TradeEvent',
        slot: sl,
        block_time: 1_700_000_000 + sl - startSlot,
        mint,
        is_buy: false,
        user: `early_u_${i}`,
        quote_amount: sq.toString(),
        token_amount: st.toString(),
        virtual_token_reserves: vt.toString(),
        virtual_quote_reserves: vq.toString(),
        real_token_reserves: rt.toString(),
        real_quote_reserves: rq.toString(),
        fee_basis_points: feeBps,
        creator_fee_basis_points: creatorFeeBps,
        ix_name: 'sell',
      });
    }
  }

  // Hot 20-slot absorption wave at slots +22..+34: 18 distinct buyers + 9 distinct sellers, net positive, rq -> ~35 SOL
  for (let i = 0; i < 18; i++) {
    const sl = startSlot + 22 + Math.floor(i / 2);
    const q = bundleHeavy ? 1_200_000_000n : 2_000_000_000n;
    const t = 5_000_000_000_000n;
    rq += q;
    vq += q;
    vt -= t;
    rt -= t;
    events.push({
      event: 'TradeEvent',
      slot: sl,
      block_time: 1_700_000_000 + sl - startSlot,
      mint,
      is_buy: true,
      user: `hot_b_${i}`,
      quote_amount: q.toString(),
      token_amount: t.toString(),
      virtual_token_reserves: vt.toString(),
      virtual_quote_reserves: vq.toString(),
      real_token_reserves: rt.toString(),
      real_quote_reserves: rq.toString(),
      fee_basis_points: feeBps,
      creator_fee_basis_points: creatorFeeBps,
      ix_name: ixName,
    });
    if (i < 9) {
      const sq = 1_400_000_000n;
      const st = 3_500_000_000_000n;
      rq -= sq;
      vq -= sq;
      vt += st;
      rt += st;
      events.push({
        event: 'TradeEvent',
        slot: sl,
        block_time: 1_700_000_000 + sl - startSlot,
        mint,
        is_buy: false,
        user: `hot_b_${i}`,
        quote_amount: sq.toString(),
        token_amount: st.toString(),
        virtual_token_reserves: vt.toString(),
        virtual_quote_reserves: vq.toString(),
        real_token_reserves: rt.toString(),
        real_quote_reserves: rq.toString(),
        fee_basis_points: feeBps,
        creator_fee_basis_points: creatorFeeBps,
        ix_name: 'sell',
      });
    }
  }
  return events;
}

function feedBySlot(
  strategy: ReturnType<typeof createCurveHazardStrategy>,
  events: ChainEvent[],
  cash = '10000000000',
): Array<{ slot: number; orders: ReturnType<typeof strategy.onBatch>['orders'] }> {
  const bySlot = new Map<number, ChainEvent[]>();
  for (const e of events) {
    const arr = bySlot.get(e.slot) ?? [];
    arr.push(e);
    bySlot.set(e.slot, arr);
  }
  const slots = [...bySlot.keys()].sort((a, b) => a - b);
  const out: Array<{ slot: number; orders: ReturnType<typeof strategy.onBatch>['orders'] }> = [];
  let seq = 0;
  for (const sl of slots) {
    const batch: BatchMsg = {
      type: 'batch',
      seq: seq++,
      slot: sl,
      events: bySlot.get(sl)!,
      marks: [],
      fills: [],
      account: { cash_lamports: cash, positions: [] },
    };
    const rep = strategy.onBatch(batch);
    if (rep.orders.length > 0) out.push({ slot: sl, orders: rep.orders });
  }
  return out;
}

test('math.ts exact BigInt curve formulas', () => {
  assert.equal(ceilDiv(101n, 100n), 2n);
  assert.equal(ceilDiv(100n, 100n), 1n);
  assert.equal(feeOf(1_000_000n, 95n), 9_500n);
  assert.equal(feeOf(1_000_001n, 95n), 9_501n);
  assert.equal(maxSingleReplyBuyLamports(35_000_000_000n, 100), 350_000_000n);
  assert.equal(roundTripCurveFeeBps({ protocolBps: 95, creatorBps: 30 }), 250);
  assert.equal(roundTripCurveFeeBps({ protocolBps: 195, creatorBps: 30 }), 450);

  const r = {
    vq: 60_000_000_000n,
    vt: 536_500_000_000_000n,
    rq: 30_000_000_000n,
    rt: 256_600_000_000_000n,
  };
  assert.ok(spotPrice(r) > 0);
  const q = sellQuoteOut(1_000_000_000_000n, r);
  assert.ok(q > 0n);
  const net = estimateSellProceeds(1_000_000_000_000n, r, { protocolBps: 95, creatorBps: 30 });
  assert.ok(net < q && net > (q * 98n) / 100n);
  assert.ok(grossUpsideToGraduation(60_000_000_000n) > 2.5);
});

test('dynamic fee-trap defense blocks 195-bps pools and accepts standard 95-bps pools', () => {
  const sNormal = createCurveHazardStrategy();
  sNormal.onHello(BASE_HELLO);
  const normalOrders = feedBySlot(sNormal, makeOrganicCoinEvents('MintNormal111', 100, '95', '30'));
  assert.ok(normalOrders.length >= 1, 'Expected organic 95-bps coin to trigger entry');
  assert.equal(normalOrders[0]!.orders[0]!.side, 'buy');
  // Verify 2% buffer below max_order_bps_of_real_reserve
  const buySpend = BigInt((normalOrders[0]!.orders[0] as { quote_lamports: string }).quote_lamports);
  assert.ok(buySpend >= 10_000_000n && buySpend <= 460_000_000n);

  const sTrap = createCurveHazardStrategy();
  sTrap.onHello(BASE_HELLO);
  const trapOrders = feedBySlot(sTrap, makeOrganicCoinEvents('MintTrap195', 100, '195', '30'));
  assert.equal(trapOrders.length, 0, 'Expected 195-bps dynamic fee-trap pool to be blocked');
});

test('launch-bundle overhang defense blocks bundled rugs and bot-only buy farms', () => {
  const sBundle = createCurveHazardStrategy();
  sBundle.onHello(BASE_HELLO);
  const bundleOrders = feedBySlot(sBundle, makeOrganicCoinEvents('MintBundled', 100, '95', '30', 'buy_exact_quote_in', true));
  assert.equal(bundleOrders.length, 0, 'Expected launch-bundled coin to be rejected');

  const sBot = createCurveHazardStrategy();
  sBot.onHello(BASE_HELLO);
  const botOrders = feedBySlot(sBot, makeOrganicCoinEvents('MintBotFarm', 100, '95', '30', 'buy', false));
  assert.equal(botOrders.length, 0, 'Expected bot-only exact-token buy farm to be rejected');
});

test('failed-sell and slippage-rejected-sell auto-retry widens slippage on next batch', () => {
  const s = createCurveHazardStrategy({ hardStopPct: 0.20, sellSlippageBps: 1000 });
  s.onHello(BASE_HELLO);

  // Create and enter a position via filled buy
  const evs = makeOrganicCoinEvents('MintRetry', 100, '95', '30');
  const firstOrders = feedBySlot(s, evs);
  assert.ok(firstOrders.length >= 1);
  const buyCid = firstOrders[0]!.orders[0]!.client_id;
  const entrySlot = firstOrders[0]!.slot + 2;

  // Deliver buy fill
  const rFill = s.onBatch({
    type: 'batch',
    seq: 100,
    slot: entrySlot,
    events: [],
    marks: [
      {
        mint: 'MintRetry',
        slot: entrySlot,
        virtual_token_reserves: '500000000000000',
        virtual_quote_reserves: '65000000000',
        real_token_reserves: '250000000000000',
        real_quote_reserves: '35000000000',
      },
    ],
    fills: [
      {
        client_id: buyCid,
        mint: 'MintRetry',
        side: 'buy',
        status: 'filled',
        reason: null,
        decided_slot: entrySlot - 2,
        slot: entrySlot,
        quote_lamports: '340000000',
        token_amount: '2600000000000',
        fee_lamports: '4250000',
        tx_fee_lamports: '105000',
        fee_fallback: false,
      },
    ],
    account: {
      cash_lamports: '9659895000',
      positions: [{ mint: 'MintRetry', token_amount: '2600000000000', cost_lamports: '340000000' }],
    },
  });
  assert.equal(rFill.orders.length, 0);

  // Price drops -35% -> triggers urgent stop-loss sell
  const rStop = s.onBatch({
    type: 'batch',
    seq: 101,
    slot: entrySlot + 5,
    events: [],
    marks: [
      {
        mint: 'MintRetry',
        slot: entrySlot + 5,
        virtual_token_reserves: '620000000000000',
        virtual_quote_reserves: '48000000000',
        real_token_reserves: '370000000000000',
        real_quote_reserves: '18000000000',
      },
    ],
    fills: [],
    account: {
      cash_lamports: '9659895000',
      positions: [{ mint: 'MintRetry', token_amount: '2600000000000', cost_lamports: '340000000' }],
    },
  });
  assert.equal(rStop.orders.length, 1);
  assert.equal(rStop.orders[0]!.side, 'sell');
  const sellCid1 = rStop.orders[0]!.client_id;
  const slip1 = rStop.orders[0]!.max_slippage_bps;

  // First sell fails (seeded failed tx) -> strategy MUST auto-retry on next batch with wider slippage
  const rRetry = s.onBatch({
    type: 'batch',
    seq: 102,
    slot: entrySlot + 7,
    events: [],
    marks: [
      {
        mint: 'MintRetry',
        slot: entrySlot + 7,
        virtual_token_reserves: '620000000000000',
        virtual_quote_reserves: '48000000000',
        real_token_reserves: '370000000000000',
        real_quote_reserves: '18000000000',
      },
    ],
    fills: [
      {
        client_id: sellCid1,
        mint: 'MintRetry',
        side: 'sell',
        status: 'failed',
        reason: null,
        decided_slot: entrySlot + 5,
        slot: entrySlot + 7,
        quote_lamports: '0',
        token_amount: '0',
        fee_lamports: '0',
        tx_fee_lamports: '105000',
        fee_fallback: false,
      },
    ],
    account: {
      cash_lamports: '9659790000',
      positions: [{ mint: 'MintRetry', token_amount: '2600000000000', cost_lamports: '340000000' }],
    },
  });
  assert.equal(rRetry.orders.length, 1, 'Expected immediate failed-sell auto-retry');
  assert.equal(rRetry.orders[0]!.side, 'sell');
  assert.ok(rRetry.orders[0]!.max_slippage_bps > slip1, 'Expected retry slippage to widen');
});

test('compliance pacer deploys qualifying minimal-drag probe when behind schedule', () => {
  const s = createCurveHazardStrategy();
  s.onHello(BASE_HELLO);

  // Start clock at t0
  s.onBatch({
    type: 'batch',
    seq: 0,
    slot: 1000,
    events: [
      {
        event: 'CreateEvent',
        slot: 1000,
        block_time: 1_700_000_000,
        mint: 'MintProbe1',
        creator: 'c1',
        virtual_token_reserves: '1073000000000000',
        virtual_quote_reserves: '30000000000',
        real_token_reserves: '793100000000000',
      },
    ],
    marks: [],
    fills: [],
    account: { cash_lamports: '10000000000', positions: [] },
  });

  // Advance elapsed time past paceStartSec (e.g. +1800s) with 10 distinct buyers & rq = 5 SOL
  const trades: TradeEvent[] = [];
  for (let i = 0; i < 10; i++) {
    trades.push({
      event: 'TradeEvent',
      slot: 5500,
      block_time: 1_700_001_800,
      mint: 'MintProbe1',
      is_buy: true,
      user: `p_user_${i}`,
      quote_amount: '500000000',
      token_amount: '1000000000000',
      virtual_token_reserves: '900000000000000',
      virtual_quote_reserves: '35000000000',
      real_token_reserves: '600000000000000',
      real_quote_reserves: '5000000000',
      fee_basis_points: '95',
      creator_fee_basis_points: '30',
      ix_name: 'buy_exact_quote_in',
    });
  }
  const rep = s.onBatch({
    type: 'batch',
    seq: 1,
    slot: 5500,
    events: trades,
    marks: [],
    fills: [],
    account: { cash_lamports: '10000000000', positions: [] },
  });
  assert.equal(rep.orders.length, 1, 'Expected compliance probe order when behind schedule');
  assert.equal(rep.orders[0]!.side, 'buy');
  assert.equal((rep.orders[0] as { quote_lamports: string }).quote_lamports, '10200000');
});

test('strict determinism across independent instances', () => {
  const evs = makeOrganicCoinEvents('MintDeterm', 500, '95', '30');
  const s1 = createCurveHazardStrategy();
  const s2 = createCurveHazardStrategy();
  s1.onHello(BASE_HELLO);
  s2.onHello(BASE_HELLO);
  const o1 = feedBySlot(s1, evs);
  const o2 = feedBySlot(s2, evs);
  assert.deepEqual(o1, o2);
});
