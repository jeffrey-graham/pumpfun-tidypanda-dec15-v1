# CurveHazard — Pump.fun 6H Paper Trading Bot

[![make.fun competition](https://make.fun/badge/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5.svg)](https://make.fun/c/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5)
[![Rank](https://make.fun/badge/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5/jeffrey-graham/pumpfun-tidypanda-dec15-v1/rank.svg)](https://make.fun/c/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5)
[![Reward](https://make.fun/badge/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5/jeffrey-graham/pumpfun-tidypanda-dec15-v1/reward.svg)](https://make.fun/c/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5)

A zero-dependency, deterministic Node.js 22 (`agent-fun/replay/v2`) trading bot built for the [Pump.fun 6H Paper Trading Sprint](https://make.fun/c/u-tidy-panda-57-1115-pump-fun-6h-paper-trading-608f15d5).

## Architecture Overview

**CurveHazard** models Pump.fun bonding curves from first-principles constant-product mechanics ($P \propto (30 + r_q)^2$), live on-chain fee schedules, supply dispersion, and two-sided retail order-flow absorption:

1. **Dynamic Fee-Trap Defense:** Reads live `fee_basis_points` and `creator_fee_basis_points` from every `TradeEvent` and blocks alpha entries on elevated dynamic fee tiers (`protocolFeeBps > 125` or `totalFeeBps > 160`), defending against 195-bps dynamic fee pools that erode 2×-fee expectancy.
2. **Two-Sided Absorption Crowd-Heat Filter:** Identifies organic escape-velocity curves in the high-convexity reserve zone (`30–52 SOL` real quote reserves) where active retail demand (`buy_exact_*_in` instructions) absorbs simultaneous profit-taking (`>= 14` distinct buyers and `>= 7` distinct sellers over a 20-slot window with non-negative net SOL flow and peak-normalized two-sided turnover `>= 2.0`, sell ratio `>= 0.30`).
3. **Supply-Dispersion & Jito Bundle-Overhang Defense:** Maintains an exact per-wallet BigInt token ledger and wallet entry-slot cohort tracker to filter out whale concentration (`top3 <= 0.30`), launch-slot Jito bundles (`earlyBundle <= 0.30`), and mid-curve single-slot sybil cohorts (`maxSlotCohort <= 0.38`).
4. **Asymmetric Execution & Survival-Confirmed Multi-Tranche Scaling:** Uses a tight buy-side adverse-selection slippage shield (`300 bps`) paired with wide exit slippage (`2500 bps`) and automatic failed-sell / slippage-rejected-sell retry. Scales up to 3 tranches (capped at `14%` of equity and `98%` of `max_order_bps_of_real_reserve` for 2×-fee offset resilience) only after survival confirmation (`gain >= +5%` with live crowd heat and clean dispersion).
5. **Asymmetric Graduation-Capture & Heat-Decay Exit:** Cuts non-runners early via hard stop (`-22%`) and crowd heat-decay exit (`< 7` buyers in 40 slots with non-positive net flow while below `+18%` gain), while allowing high-conviction runners to capture bonding-curve graduation (`CompleteEvent`) or lock gains via trailing/near-graduation protection.
6. **Minimal-Drag Guardrail Pacing:** Smoothly paces small (`0.0102 SOL`) low-fee probes only when behind the 6-hour distinct-mint schedule (`>= 20` qualifying round trips of `>= 0.01 SOL`), guaranteeing guardrail compliance even in quiet windows without blocking alpha slots.

## Files

- `main.ts` — Zero-dependency Node 22 NDJSON stdin/stdout protocol driver (`agent-fun/replay/v2`).
- `strategy.ts` — `CurveHazardStrategy` state tracking, entry/exit engine, multi-tranche scaling, and compliance pacing.
- `math.ts` — Exact BigInt bonding-curve math and fee helpers.
- `test/strategy.test.ts` — Built-in `node:test` unit suite covering curve math, dynamic fee-trap defense, bundle overhang blocking, failed-sell auto-retry, compliance pacing, and strict determinism.
- `.makefun/owner.json` — Payout wallet ownership claim.
- `LICENSE` — MIT License.

## Running Locally

```bash
# Run unit tests (Node 22+)
node --test test/strategy.test.ts

# Grade locally against the competition kit
node /path/to/kit/cli/makefun.mjs grade-local --kit /path/to/kit --bot . --driver process
```

## Local Verification

- **Unit tests (`node --test test/strategy.test.ts`):** `6/6` passed.
- **Competition dev kit (`grade-local --driver process`):** `+4.080487714 SOL` (`4,080,487,714` lamports) at 1× fees, `+3.475753091 SOL` (`3,475,753,091` lamports) at 2× fees, `max_drawdown = 14.44%`, `44` qualifying distinct coins (`constraints.compliant = true`), byte-identical determinism across both replay executions.
- **Out-of-sample validation (23 unseen `pumpfun-replay/v2` final windows):** positive net PnL across Early 13 (`+4.11 SOL` 1× / `+2.31 SOL` 2×), Recent 10 (`+5.29 SOL` 1× / `+3.57 SOL` 2×), and All 23 (`+9.41 SOL` 1× / `+5.88 SOL` 2×), `23/23` compliant (`max_drawdown = 24.2%`), `5/5` multi-seed pass, and `101/104` (`97.1%`) local `±10%/±20%` perturbation pass rate.

