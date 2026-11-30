// The token radar's model, version radar-2: one snapshot of the protocol universe in, one ranked
// board out. Every figure on the board is derived from the snapshot's own records at run time.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and every
// other rankable pre-token protocol the snapshot carries: the early rows the radar exists to find.
// A protocol is pre-token when its record shows no token (no market cap, no CoinGecko id, no symbol);
// the snapshot's live-token protocols are kept apart, shown at the market's own values, and used to
// calibrate the model, never mixed into the ranked board.
//
// Implied value, per protocol:
//
//   multiple   = the median market-cap / TVL ratio of the protocol's live-token peers in the same
//                category, computed from this snapshot (a category with fewer than MIN_PEERS live
//                peers, or no category, falls back to the snapshot-wide median)
//   base       = tvl_usd x multiple
//   growth     = 1 + clamp(change_7d, GROWTH_FLOOR, GROWTH_CAP) / 100 x GROWTH_WEIGHT, floored
//   maturity   = MATURITY_FLOOR + min(age_days, MATURITY_DAYS) / MATURITY_DAYS x MATURITY_RANGE
//   reach      = 1 + REACH_PER_CHAIN x min(chains - 1, REACH_MAX_EXTRA)
//   implied    = max(1, round(base x growth x maturity x reach))
//
// No protocol name is ever special-cased: the same function scores every row, and the dashboard
// shows each row's own derivation, so any reader can re-run the arithmetic from the snapshot.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants: only weights and clamps. Every multiple is measured, never set here. */
export interface ModelConstants {
  min_peers: number;
  growth_weight: number;
  growth_floor_pct: number;
  growth_cap_pct: number;
  growth_min_factor: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  reach_per_chain: number;
  reach_max_extra: number;
}

export const MODEL: ModelConstants = {
  min_peers: 3,
  growth_weight: 0.6,
  growth_floor_pct: -60,
  growth_cap_pct: 150,
  growth_min_factor: 0.55,
  maturity_floor: 0.65,
  maturity_range: 0.35,
  maturity_days: 1095,
  unknown_age_days: 365,
  reach_per_chain: 0.03,
  reach_max_extra: 4,
};

/** The model's version label: the dashboard names it and the board's rows carry it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 40;

/** One category's calibration: how many live peers priced it, and the median multiple they imply. */
export interface CategoryMultiple {
  category: string;
  peers: number;
  median_multiple: number;
}

/** The calibration the model measured from the snapshot's live-token protocols. */
export interface Calibration {
  global_multiple: number;
  live_peers: number;
  categories: CategoryMultiple[];
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    category_peers: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    reach_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one row: the board row's figures, its derivation and its farm plan. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  category_multiple: number;
  category_peers: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  reach_multiplier: number;
  watchlist: boolean;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** Everything the dashboard needs: the board, the live set, the calibration and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  scanned_size: number;
  early_size: number;
  live_size: number;
  set_aside_size: number;
  calibration: Calibration;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/**
 * The board applies the watchlist's own construction rules to the whole snapshot. A record is set
 * aside, never ranked, when it is a wrapped, staked or bridged product of a token that already
 * trades, or an exchange's own product: its category is one of the product categories the
 * watchlist excludes, its name carries the whole word wrapped, staked or staking, or its name
 * begins with an exchange's name. These records may still have a token the snapshot does not
 * carry, so the board says they record no token of their own and leaves them off the ranking.
 */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Whether a protocol is one the board may rank: pre-token, and not a product of a traded token. */
export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !PRODUCT_CATEGORIES.has(p.category ?? '') &&
    !VERSIONED.test(p.name) &&
    !WRAPPED_WORD.test(p.name) &&
    !EXCHANGE_PREFIX.test(p.name)
  );
}

/**
 * Measure the market's own pricing from the snapshot: for every category, the median market-cap /
 * TVL ratio of its live-token protocols, plus the snapshot-wide median as the fallback.
 */
export function calibrate(snapshot: Snapshot): Calibration {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.category === 'CEX') continue;
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    const key = p.category ?? 'Uncategorized';
    const list = byCategory.get(key) ?? [];
    list.push(ratio);
    byCategory.set(key, list);
  }
  const categories: CategoryMultiple[] = [...byCategory.entries()]
    .filter(([, v]) => v.length >= 1)
    .map(([category, v]) => ({ category, peers: v.length, median_multiple: round4(median(v)) }))
    .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  return { global_multiple: round4(all.length > 0 ? median(all) : 0.2), live_peers: all.length, categories };
}

/** The multiple one protocol is priced with: its category's median when enough peers priced it. */
function multipleFor(p: SnapshotProtocol, calibration: Calibration, model: ModelConstants): { multiple: number; peers: number } {
  const key = p.category ?? 'Uncategorized';
  const entry = calibration.categories.find((c) => c.category === key);
  if (entry !== undefined && entry.peers >= model.min_peers) return { multiple: entry.median_multiple, peers: entry.peers };
  return { multiple: calibration.global_multiple, peers: 0 };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The factors and the implied value one protocol gets under `model` and `calibration`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  calibration: Calibration,
): { implied: number; multiple: number; peers: number; growthPct: number; growthMult: number; maturityMult: number; reachMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const { multiple, peers } = multipleFor(protocol, calibration, model);
  const growthPct = Math.min(model.growth_cap_pct, Math.max(model.growth_floor_pct, finite(protocol.change_7d, 0)));
  const growthMult = Math.max(model.growth_min_factor, 1 + (growthPct / 100) * model.growth_weight);
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const reachMult = 1 + model.reach_per_chain * Math.min(Math.max(protocol.chains.length - 1, 0), model.reach_max_extra);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult * reachMult));
  return { implied, multiple, peers, growthPct, growthMult, maturityMult, reachMult, age };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const calibration = calibrate(snapshot);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug is on the board, whatever the ranking rules say.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The radar proper: every other rankable pre-token protocol in the snapshot, at any TVL.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, snapshot.as_of, model, calibration) }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      category_multiple: s.multiple,
      category_peers: s.peers,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      reach_multiplier: round4(s.reachMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A rough per-transaction network fee for a chain, in dollars, from the chain's fee tier. */
function gasFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 8;
  if (c === 'solana') return 1;
  if (c.includes('bnb') || c.includes('binance')) return 1;
  if (['arbitrum', 'base', 'optimism', 'zksync era', 'linea', 'scroll', 'mantle', 'blast', 'mode', 'taiko', 'starknet'].includes(c)) return 1;
  return 3;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  if (p.tvl_usd >= 10_000_000) return 75;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category family's core action and its standing risk, in the words a farmer can follow. */
function familyFor(p: SnapshotProtocol, capital: number, chain: string): { action: string; weekly: string; risk: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return {
      action: `Supply $${capital} of USDC as collateral in ${name} on ${chain}, then borrow about 40% against it and re-supply the borrowed amount once.`,
      weekly: `Rebalance the position once a week so the health factor stays above 1.6, and borrow or repay a small amount to keep the account active.`,
      risk: `Watch liquidation risk: if the collateral's price falls fast, top up or repay before the health factor nears 1.1.`,
    };
  }
  if (c.includes('dex') || c.includes('amm') || c.includes('orderbook')) {
    return {
      action: `Add $${capital} of liquidity to ${name}'s highest-volume stable or blue-chip pool on ${chain}, split evenly on both sides.`,
      weekly: `Make two or three swaps a week through ${name}'s own interface and re-centre the position if it drifts out of range.`,
      risk: `Expect impermanent loss if the pair's prices separate; a stable pair keeps that risk small while the volume still counts.`,
    };
  }
  if (c.includes('bridge')) {
    return {
      action: `Bridge $${capital} of USDC from Ethereum to ${chain} through ${name}, then put the bridged funds to work in one app on the far side.`,
      weekly: `Bridge a smaller amount back or across once a week, varying the route and the amount so the pattern reads as real use.`,
      risk: `Bridge contracts are a standing attack target: keep only the amount you are actively farming on the far side.`,
    };
  }
  if (c.includes('staking') || c.includes('restak')) {
    return {
      action: `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and hold the liquid receipt token in the same wallet.`,
      weekly: `Use the receipt token in one paired app each week, such as a lending market or a liquidity pool, so the position earns and stays visible.`,
      risk: `Unstaking can take days and the receipt can trade below the underlying; do not farm with funds you may need this month.`,
    };
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) {
    return {
      action: `Deposit $${capital} of USDC as margin on ${name} and open one small hedged pair, long and short of similar size, so the volume is real but the price risk is near zero.`,
      weekly: `Roll or resize the hedge once a week to keep trading volume steady without letting one leg run away.`,
      risk: `A hedge that drifts is a position, not a hedge: check the two legs together, and never add leverage to chase volume.`,
    };
  }
  if (c.includes('yield') || c.includes('farm') || c.includes('aggregator') || c.includes('curator') || c.includes('allocator')) {
    return {
      action: `Deposit $${capital} of USDC into a ${name} vault on ${chain} and keep the vault shares in the farming wallet.`,
      weekly: `Move a small part of the position between two vaults once a week, or top up by $10-20, so deposits land in more than one weekly snapshot.`,
      risk: `A vault is only as safe as the strategy under it: read what the vault holds before the deposit grows beyond the starter amount.`,
    };
  }
  if (c.includes('stable') || c.includes('rwa') || c.includes('basis')) {
    return {
      action: `Mint or deposit $${capital} of the yield-bearing asset ${name} issues on ${chain} and hold it in the farming wallet.`,
      weekly: `Transfer or use a small amount of the asset each week, in a pool or a payment, so the holding reads as use and not a parked balance.`,
      risk: `The yield comes from somewhere: check what backs the asset and how redemptions work before holding a larger amount.`,
    };
  }
  if (c.includes('prediction')) {
    return {
      action: `Fund $${capital} on ${name} and take small positions in three liquid markets, on both sides across the week.`,
      weekly: `Settle finished markets and re-enter two or three new ones each week so volume and history build steadily.`,
      risk: `Prediction positions can go to zero; size each market as a fee for the activity record, never as an investment.`,
    };
  }
  if (c.includes('insurance')) {
    return {
      action: `Buy $${capital} of cover from ${name} on ${chain} for a position you actually hold, and keep the policy to term.`,
      weekly: `Renew or extend one policy a week and vote or stake in the pool if the protocol offers it.`,
      risk: `Cover pays only on the events the policy names; read the exclusions before counting on it.`,
    };
  }
  return {
    action: `Deposit $${capital} of USDC into ${name} on ${chain} through its own app and keep the position open.`,
    weekly: `Make one qualifying action each week in ${name}'s app, such as a deposit, a swap, a claim or a vote.`,
    risk: `Keep the position sized as an experiment until the protocol publishes how it rewards users.`,
  };
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time, derived from the
 * protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const gas = gasFor(chain);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const fam = familyFor(p, capital, chain);
  const steps: FarmStep[] = [
    {
      text: `Set up one fresh wallet for ${p.name} alone, fund it from your main wallet, and keep its seed phrase offline.`,
      cost: 'about $3 to fund and test',
      time: '10 minutes',
    },
    {
      text: fam.action,
      cost: `$${capital} of capital plus about $${gas} of network fees`,
      time: '20 minutes to set up',
    },
    {
      text: fam.weekly,
      cost: `about $${Math.max(1, gas / 2)} of network fees a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity lands in more than one weekly snapshot of the protocol's books.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: fam.risk,
      cost: 'no fee to check',
      time: '5 minutes a week',
    },
    {
      text: `Log the wallet, the dates and every transaction, and claim any reward only from a link the protocol itself publishes.`,
      cost: 'nothing but the log; never pay anyone to claim for you',
      time: '5 minutes',
    },
  ];
  if (p.chains.length > 1) {
    steps.splice(3, 0, {
      text: `${p.name} runs on ${p.chains.length} chains: repeat the core position on ${p.chains[1]} with half the capital, since multi-chain users are the ones points programs usually weight most.`,
      cost: `about $${Math.round(capital / 2)} more capital plus about $${gasFor(p.chains[1]!)} of network fees`,
      time: '15 minutes',
    });
  }
  return steps;
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** A board row's form for data.js: the figures, the derivation and the farm plan, as the board states them. */
export function radarRow(row: BoardRow, watchlist: Set<string>): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    category_multiple: row.model.category_multiple,
    category_peers: row.model.category_peers,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    reach_multiplier: row.model.reach_multiplier,
    watchlist: watchlist.has(row.slug),
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const early = board.filter((r) => !watchlist.has(r.slug)).length;
  const onBoard = new Set(board.map((r) => r.slug));
  const setAside = snapshot.protocols.filter((p) => isPreToken(p) && !onBoard.has(p.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    scanned_size: snapshot.protocols.length,
    early_size: early,
    live_size: live.length,
    set_aside_size: setAside,
    calibration: calibrate(snapshot),
    rows: board.map((r) => radarRow(r, watchlist)),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
