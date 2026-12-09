// The token radar's value model: one sealed snapshot of the protocol universe in, one ranked board out.
//
// A protocol's "launch" is the token it may issue one day. The board asks what that token would be worth
// if the protocol's record stayed exactly as the snapshot shows it, and ranks the protocols that record
// no token today. Nothing here predicts whether or when a token is issued, and no protocol name is ever
// special-cased: the same function scores every row.
//
// The implied value is built from four things the snapshot carries, multiplied together:
//
//   scale      tvl_usd                                     how much capital already sits in the protocol
//   multiple   the market's own mcap/TVL for the protocol's category, measured on the snapshot's
//              protocols that already have a token (a median in log space, shrunk toward the
//              all-category median when the category has few priced peers)
//   growth     1 + clamp(change_7d, GROWTH_FLOOR, GROWTH_CAP) / 100 * GROWTH_WEIGHT
//   season     SEASON_FLOOR + (1 - SEASON_FLOOR) * min(age_days, SEASON_DAYS) / SEASON_DAYS
//              (age_days: how long the protocol has run with no token; unknown ages count as
//              UNKNOWN_AGE_DAYS)
//   breadth   min(1 + BREADTH_WEIGHT * (chains - 1), BREADTH_CAP)
//
//   implied_value_usd = round(tvl_usd * multiple * growth * season * breadth)
//
// The category multiple is the part that makes the model dynamic: it is measured on this snapshot's
// own priced protocols at run time, so a radar run on a later snapshot prices later categories by
// later data. A vault allocator's TVL is worth a different amount from a perp DEX's, and the market,
// not a hand-kept list, says how much.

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

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  season_floor: number;
  season_days: number;
  unknown_age_days: number;
  breadth_weight: number;
  breadth_cap: number;
  shrink_k: number;
  multiple_floor: number;
  multiple_cap: number;
  airdrop_share: number;
}

export const MODEL: ModelConstants = {
  growth_floor: -50,
  growth_cap: 100,
  growth_weight: 0.5,
  season_floor: 0.75,
  season_days: 365,
  unknown_age_days: 180,
  breadth_weight: 0.05,
  breadth_cap: 1.2,
  shrink_k: 8,
  multiple_floor: 0.01,
  multiple_cap: 20,
  airdrop_share: 0.05,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'peer-multiple-1';

/** The gate's caps on a row, kept here so the program refuses a board the gate would refuse. */
export const VALUE_MAX = 100_000_000_000_000;
export const STEP_MIN = 20;
export const STEP_MAX = 600;

/** One category's measured multiple. */
export interface CategoryMultiple {
  category: string;
  peers: number;
  peer_median: number | null;
  multiple: number;
}

/** The four multipliers and the value one protocol gets under `model`. */
export interface Score {
  implied: number;
  multiple: number;
  peers: number;
  growth_pct: number;
  growth_mult: number;
  age_days: number | null;
  season_mult: number;
  breadth_mult: number;
}

/** One row of board.json. Extra keys are allowed by the gate; the five it checks are first. */
export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  tier: 'watchlist' | 'early';
  model: {
    version: string;
    category_multiple: number;
    priced_peers: number;
    growth_pct: number;
    growth_multiplier: number;
    season_multiplier: number;
    breadth_multiplier: number;
  };
  farmer: { airdrop_share: number; pool_usd: number; per_1000_usd: number };
}

/** A protocol whose token already trades: shown as the market's own value, never ranked by the model. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  counts: { protocols: number; watchlist: number; board: number; early: number; live: number };
  multiples: CategoryMultiple[];
  rows: BoardRow[];
  live: LiveRow[];
}

/** Why the snapshot or the board is not one the gate will take. */
export class RadarError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RadarError';
  }
}

const DAY_MS = 86_400_000;

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all: no market cap, no CoinGecko id, no symbol. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol already has a token the market prices. */
export function hasPricedToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null && p.mcap_usd > 0;
}

// The house's own watchlist rule, as far as the snapshot's ten fields let it be re-applied: a versioned
// pool, a wrapped or staked product, or an exchange's own product is not a protocol waiting for a launch.
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const DERIVATIVE_WORDS = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const DERIVATIVE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Whether a protocol is a wrapped, staked, bridged, versioned or exchange product rather than a launch candidate. */
export function isDerivativeProduct(p: SnapshotProtocol): boolean {
  return (
    VERSIONED.test(p.name) ||
    DERIVATIVE_WORDS.test(p.name) ||
    EXCHANGE_PREFIX.test(p.name) ||
    (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category))
  );
}

/** The median of a list of numbers; null when the list is empty. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * The market's own mcap/TVL multiple per category, measured on the snapshot's priced protocols.
 * A category's multiple is the median of its peers' ratios in log space (robust to one wild peer),
 * shrunk toward the all-category median with pseudo-count `shrink_k`, then clamped. A category with
 * no priced peer takes the all-category median. The key for a protocol with no category is
 * `uncategorized`.
 */
export function categoryMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): Map<string, CategoryMultiple> {
  const priced = snapshot.protocols.filter((p) => hasPricedToken(p) && p.tvl_usd > 0);
  const logOf = (p: SnapshotProtocol): number => Math.log(p.mcap_usd! / p.tvl_usd);
  const allLogs = priced.map(logOf);
  const allMedian = median(allLogs);
  const globalMultiple = allMedian === null ? 1 : Math.exp(allMedian);
  const byCategory = new Map<string, SnapshotProtocol[]>();
  for (const p of priced) {
    const key = p.category ?? 'uncategorized';
    const list = byCategory.get(key);
    if (list === undefined) byCategory.set(key, [p]);
    else list.push(p);
  }
  // Categories that only pre-token protocols hold still need a multiple: the global one.
  for (const p of snapshot.protocols) {
    const key = p.category ?? 'uncategorized';
    if (!byCategory.has(key)) byCategory.set(key, []);
  }
  const out = new Map<string, CategoryMultiple>();
  for (const [category, peers] of byCategory) {
    const logs = peers.map(logOf);
    const peerMedian = logs.length === 0 ? null : Math.exp(median(logs)!);
    let multiple: number;
    if (logs.length === 0 || allMedian === null) {
      multiple = globalMultiple;
    } else {
      const n = logs.length;
      const shrunkLog = (n * Math.log(peerMedian!) + model.shrink_k * allMedian) / (n + model.shrink_k);
      multiple = Math.exp(shrunkLog);
    }
    multiple = Math.min(model.multiple_cap, Math.max(model.multiple_floor, multiple));
    out.set(category, { category, peers: logs.length, peer_median: peerMedian, multiple: round4(multiple) });
  }
  return out;
}

/**
 * The score one protocol gets: its category's multiple and the growth, season and breadth multipliers,
 * combined into an implied token value in whole dollars.
 */
export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  multiples: Map<string, CategoryMultiple>,
  model: ModelConstants = MODEL,
): Score {
  const measured = multiples.get(p.category ?? 'uncategorized')?.multiple ?? 1;
  const rawGrowth = p.change_7d ?? 0;
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = Math.max(age ?? model.unknown_age_days, 0);
  const seasonMult = model.season_floor + (1 - model.season_floor) * (Math.min(ageForModel, model.season_days) / model.season_days);
  const breadthMult = Math.min(1 + model.breadth_weight * Math.max(p.chains.length - 1, 0), model.breadth_cap);
  const implied = Math.max(1, Math.round(p.tvl_usd * measured * growthMult * seasonMult * breadthMult));
  const peers = multiples.get(p.category ?? 'uncategorized')?.peers ?? 0;
  return {
    implied: Math.min(VALUE_MAX, implied),
    multiple: measured,
    peers,
    growth_pct: growthPct,
    growth_mult: growthMult,
    age_days: age,
    season_mult: seasonMult,
    breadth_mult: breadthMult,
  };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The farmer's arithmetic the detail view shows: an assumed airdrop share of the implied value, and what $1,000 of TVL would meet of it. */
function farmerMath(tvl: number, implied: number, share: number): BoardRow['farmer'] {
  const pool = Math.round(implied * share);
  const shares = Math.max(tvl, 1) / 1000;
  return { airdrop_share: share, pool_usd: pool, per_1000_usd: Math.round((pool / shares) * 100) / 100 };
}

/**
 * The board: every watchlist slug (the floor, never a ceiling) plus every other pre-token protocol that
 * is not a derivative product, each scored by the same function and ranked by implied value. Ties go
 * to the slug in code-unit order, so two runs of one snapshot write the same bytes.
 */
export function buildBoard(
  snapshot: Snapshot,
  plan: (row: Omit<BoardRow, 'rank' | 'farm_steps'>) => string[],
  model: ModelConstants = MODEL,
): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const multiples = categoryMultiples(snapshot, model);
  const onWatchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (chosen.has(p.slug) || !recordsNoToken(p) || isDerivativeProduct(p)) continue;
    chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => {
    const s = scoreProtocol(p, snapshot.as_of, multiples, model);
    const draft: Omit<BoardRow, 'rank' | 'farm_steps'> = {
      slug: p.slug,
      name: p.name,
      implied_value_usd: s.implied,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: s.age_days,
      tier: onWatchlist.has(p.slug) ? 'watchlist' : 'early',
      model: {
        version: MODEL_VERSION,
        category_multiple: s.multiple,
        priced_peers: s.peers,
        growth_pct: s.growth_pct,
        growth_multiplier: round4(s.growth_mult),
        season_multiplier: round4(s.season_mult),
        breadth_multiplier: round4(s.breadth_mult),
      },
      farmer: farmerMath(p.tvl_usd, s.implied, model.airdrop_share),
    };
    return { p, draft };
  });
  scored.sort((a, b) => b.draft.implied_value_usd - a.draft.implied_value_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map(({ draft }, i) => ({ ...draft, rank: i + 1, farm_steps: plan(draft) }));
}

/** The priced protocols, by market cap, for the dashboard's reference view. */
export function liveRows(snapshot: Snapshot, count: number): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !recordsNoToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, count)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}

/** Everything the dashboard renders, from the snapshot and the board. */
export function buildRadar(snapshot: Snapshot, board: BoardRow[], liveCount = 30, model: ModelConstants = MODEL): RadarData {
  const multiples = [...categoryMultiples(snapshot, model).values()].sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : 1));
  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    counts: {
      protocols: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      board: board.length,
      early: board.filter((r) => r.tier === 'early').length,
      live: snapshot.protocols.filter((p) => !recordsNoToken(p)).length,
    },
    multiples,
    rows: board,
    live: liveRows(snapshot, liveCount),
  };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new RadarError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new RadarError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new RadarError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new RadarError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new RadarError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new RadarError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new RadarError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new RadarError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new RadarError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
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
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/**
 * Why a board is not one the gate will take, or null: the snapshot's slugs, the watchlist's coverage,
 * ranks 1..N in value order, one value shared by all, positive whole values under the cap, and farm
 * steps of 3 to 12 strings of 20 to 600 characters.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot, model: ModelConstants = MODEL): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, and the gate takes 100 to 4,000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const slugs = new Set<string>();
  for (const r of board) {
    if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
    if (slugs.has(r.slug)) return `${r.slug} appears twice`;
    slugs.add(r.slug);
    if (typeof r.name !== 'string' || r.name.length === 0) return `${r.slug} has no name`;
  }
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) if (board[i]!.rank !== i + 1) return `row ${i + 1} carries rank ${board[i]!.rank}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return `all ${board.length} rows share one implied value: a board that ranks nothing by value is not a ranking`;
  for (const r of board) {
    const v = r.implied_value_usd;
    if (!Number.isSafeInteger(v) || v <= 0 || v > VALUE_MAX) return `${r.slug} has implied value ${v}`;
    if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps?.length} farm steps`;
    for (const s of r.farm_steps) {
      const length = typeof s === 'string' ? s.trim().length : -1;
      if (length < STEP_MIN || length > STEP_MAX) return `${r.slug} has a farm step of ${length} characters`;
    }
  }
  for (const r of board) {
    const m = r.model;
    if (m.growth_multiplier < 1 + (model.growth_floor / 100) * model.growth_weight - 1e-9) return `${r.slug} carries a growth multiplier outside the model's band`;
    if (m.season_multiplier < model.season_floor - 1e-9 || m.season_multiplier > 1 + 1e-9) return `${r.slug} carries a season multiplier outside the model's band`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
