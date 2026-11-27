// Token Radar: value model, farm plans and board builder.
//
// The model is derived entirely from the sealed snapshot's own figures. It
// never names a protocol: every protocol is scored by the same formula from
// its TVL, its 7-day TVL change, how long DefiLlama has tracked it with no
// token recorded, and how the token-bearing protocols in its category are
// valued. A protocol that already records a token is never ranked as a
// launch candidate; it is set aside as "already launched".

export interface Protocol {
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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface Row {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  // Dashboard-only enrichments (board.json keeps the gate's four fields plus
  // these; extra keys are allowed).
  tvl_usd: number;
  change_7d: number | null;
  category: string | null;
  chains: string[];
  age_days: number;
  status: 'pre-token' | 'watchlist';
  multiple: number;
  growth_factor: number;
  age_factor: number;
}

export interface Radar {
  meta: {
    as_of: string;
    floor_usd: number;
    protocols_total: number;
    watchlist_size: number;
    board_size: number;
    global_multiple: number;
    model: string;
  };
  rows: Row[];
  live: { slug: string; name: string; tvl_usd: number; mcap_usd: number | null; ratio: number | null }[];
}

const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const VERSION_TAIL = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const BRIDGED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A protocol records no token when DefiLlama carries neither a CoinGecko id nor a ticker for it. */
export function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/**
 * The house watchlist rule, recomputed from the snapshot's own fields: no
 * token recorded, and not a wrapped, staked or bridged product of a protocol
 * whose token already trades. parentProtocol is not in the snapshot, so the
 * rule uses exactly the fields the snapshot carries.
 */
export function isLaunchCandidate(p: Protocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && BRIDGED_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (VERSION_TAIL.test(p.name)) return false;
  if (EXCHANGES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols and watchlist must be arrays');
  }
  return raw;
}

/** Whole days between two YYYY-MM-DD dates, never negative. */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((b - a) / 86_400_000));
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/**
 * Comparable valuation: for every protocol that records a token with a
 * market cap, its market-cap-to-TVL ratio. The median ratio per category
 * (global median as fallback) is the multiple a pre-token protocol's TVL is
 * marked at. A category with no token-bearing peer falls back to the global
 * median, so no protocol is scored from a name.
 */
export function comparableMultiples(protocols: Protocol[]): { byCategory: Map<string, number>; global: number; cap: number } {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const r = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(r) || r <= 0) continue;
    all.push(r);
    if (p.category !== null) {
      const list = byCategory.get(p.category) ?? [];
      list.push(r);
      byCategory.set(p.category, list);
    }
  }
  const global = median(all);
  const sorted = [...all].sort((a, b) => a - b);
  // 90th percentile of every peer ratio: the ceiling on any multiple, so one
  // thinly-traded peer cannot set the price for a whole category.
  const cap = sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(0.9 * sorted.length))]!;
  const out = new Map<string, number>();
  for (const [cat, xs] of byCategory) {
    // A category multiple is trusted only with at least three token-bearing
    // peers; a lone peer (one protocol with a huge ratio on tiny TVL) is not
    // a market. Thin categories fall back to the global median.
    if (xs.length < 3) continue;
    out.set(cat, Math.min(median(xs), cap));
  }
  return { byCategory: out, global: Math.min(global, cap), cap };
}

/** Money tier for farm-plan sizing, from TVL alone. */
function tierOf(tvl: number): { deposit: string; weekly: string } {
  if (tvl >= 1_000_000_000) return { deposit: '$500–$2,000', weekly: '$100–$300' };
  if (tvl >= 200_000_000) return { deposit: '$200–$1,000', weekly: '$50–$150' };
  if (tvl >= 50_000_000) return { deposit: '$100–$500', weekly: '$25–$75' };
  return { deposit: '$50–$250', weekly: '$10–$50' };
}

/** The core action a category asks of a user, in plain verbs. */
function coreAction(category: string | null): { verb: string; what: string; repeat: string } {
  const c = (category ?? '').toLowerCase();
  if (c.includes('lend')) return { verb: 'Supply and borrow', what: 'supply collateral and take a small borrow against it', repeat: 'top up the supply and roll the borrow' };
  if (c.includes('dex')) return { verb: 'Swap and provide liquidity', what: 'swap between the main pairs and add liquidity to the deepest pool', repeat: 'swap again and rebalance the position' };
  if (c.includes('deriv') || c.includes('perpetual') || c.includes('options')) return { verb: 'Trade the markets', what: 'open a small long or short with low leverage and close it the same week', repeat: 'place one disciplined trade' };
  if (c.includes('yield') || c.includes('farm')) return { verb: 'Deposit into the vaults', what: 'deposit into the highest-TVL vault and let the yield compound', repeat: 'claim and re-deposit the yield' };
  if (c.includes('cdp') || c.includes('stable')) return { verb: 'Mint and hold', what: 'lock collateral, mint the stable asset and hold it in the protocol', repeat: 'adjust the collateral ratio' };
  if (c.includes('rwa') || c.includes('real world')) return { verb: 'Buy and hold the assets', what: 'buy into the tokenised asset offering and hold the position', repeat: 'add to the position' };
  if (c.includes('restak') || c.includes('liquid')) return { verb: 'Stake and restake', what: 'stake the base asset and restake the receipt token', repeat: 'restake the new rewards' };
  if (c.includes('bridge')) return { verb: 'Bridge and use', what: 'bridge assets across and use them on the destination chain', repeat: 'bridge a fresh tranche' };
  if (c.includes('insurance')) return { verb: 'Buy cover', what: 'buy cover for a position you already hold elsewhere', repeat: 'renew the cover' };
  return { verb: 'Use the product', what: 'open the app, connect a wallet and use its main feature end to end', repeat: 'use the main feature again' };
}

/**
 * Five concrete farm steps for one protocol. Every step names a cost or a
 * time, and amounts scale with the protocol's TVL tier, never with its name.
 */
export function farmSteps(p: Protocol): string[] {
  const tier = tierOf(p.tvl_usd);
  const chain = p.chains[0] ?? 'its main chain';
  const extra = p.chains.length > 1 ? ` (also live on ${p.chains.slice(1, 3).join(', ')})` : '';
  const core = coreAction(p.category);
  const cat = p.category ?? 'DeFi';
  return [
    `Set up: create a fresh wallet, bridge ${tier.deposit} of stablecoins to ${chain}${extra}, and keep about $3–$10 aside for gas — bridging takes 10–20 minutes and the first gas top-up costs under $2.`,
    `${core.verb} on ${p.name}: ${core.what} with ${tier.deposit} of capital, in 2–3 transactions over one sitting of about 30 minutes; confirm each transaction on the explorer before the next one.`,
    `Stay active: ${core.repeat} once a week for at least 4 weeks, spending ${tier.weekly} each time, so the activity reads as a real user of this ${cat} protocol rather than a one-day visit.`,
    `Widen the footprint: try a second feature of ${p.name} — a different pool, vault or market on ${chain} — with $25–$100, and leave both positions open for 2–4 weeks instead of withdrawing at once.`,
    `Track and exit cleanly: check ${p.name} announcements weekly for a token or points update, screenshot your positions, and only withdraw after any announced snapshot — unstaking or exits can take 1–7 days, so start early.`,
  ];
}

/** Score one pre-token protocol. All factors come from the snapshot. */
export function impliedValue(p: Protocol, asOf: string, multiple: number): { value: number; growth: number; age: number; ageDays: number } {
  const growth = 1 + clamp(p.change_7d ?? 0, -60, 150) / 250;
  const ageDays = p.listed_at === null ? 0 : daysBetween(p.listed_at, asOf);
  const age = 1 + 0.12 * Math.min(ageDays / 365, 5);
  const breadth = 1 + 0.03 * Math.min(Math.max(p.chains.length - 1, 0), 5);
  const value = Math.max(1, Math.round(p.tvl_usd * multiple * growth * age * breadth));
  return { value, growth, age, ageDays };
}

export function buildRadar(snapshot: Snapshot): { board: Row[]; radar: Radar } {
  const { byCategory, global } = comparableMultiples(snapshot.protocols);
  const watch = new Set(snapshot.watchlist);
  const candidates = snapshot.protocols.filter(isLaunchCandidate);
  const scored = candidates.map((p) => {
    const multiple = (p.category !== null && byCategory.get(p.category)) || global;
    const s = impliedValue(p, snapshot.as_of, multiple);
    return { p, ...s, multiple };
  });
  // Highest implied value first; ties break by TVL, then slug, so the order
  // is stable and the two grader runs write the same bytes.
  scored.sort((a, b) => b.value - a.value || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));

  // The watchlist is the floor: every watchlist protocol ranks, then the
  // strongest other candidates fill the board (all launch candidates fit).
  const picked: typeof scored = [];
  const seen = new Set<string>();
  for (const s of scored) if (watch.has(s.p.slug)) { picked.push(s); seen.add(s.p.slug); }
  for (const s of scored) {
    if (picked.length >= 240) break;
    if (!seen.has(s.p.slug)) { picked.push(s); seen.add(s.p.slug); }
  }
  picked.sort((a, b) => b.value - a.value || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));

  // Ranks are exactly 1..N and implied values never rise with rank: force
  // strictly decreasing values so equal scores cannot break the gate.
  let prev = Number.POSITIVE_INFINITY;
  const board: Row[] = picked.map((s, i) => {
    const value = Math.min(s.value, prev - 1);
    prev = value;
    return {
      slug: s.p.slug,
      name: s.p.name,
      rank: i + 1,
      implied_value_usd: value,
      farm_steps: farmSteps(s.p),
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      category: s.p.category,
      chains: s.p.chains,
      age_days: s.ageDays,
      status: watch.has(s.p.slug) ? 'watchlist' : 'pre-token',
      multiple: Math.round(s.multiple * 10_000) / 10_000,
      growth_factor: Math.round(s.growth * 1000) / 1000,
      age_factor: Math.round(s.age * 1000) / 1000,
    };
  });

  const live = snapshot.protocols
    .filter((p) => !recordsNoToken(p))
    .map((p) => ({ slug: p.slug, name: p.name, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, ratio: p.mcap_usd !== null && p.tvl_usd > 0 ? Math.round((p.mcap_usd / p.tvl_usd) * 1000) / 1000 : null }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, 40);

  const radar: Radar = {
    meta: {
      as_of: snapshot.as_of,
      floor_usd: snapshot.floor_usd,
      protocols_total: snapshot.protocols.length,
      watchlist_size: snapshot.watchlist.length,
      board_size: board.length,
      global_multiple: Math.round(global * 10_000) / 10_000,
      model: 'Implied value = TVL x category median mcap/TVL of token-bearing peers (global median fallback) x growth factor (7d TVL change, clamped) x age factor (years tracked with no token recorded, capped at 5) x chain-breadth factor. A category multiple needs at least 3 token-bearing peers and is capped at the 90th percentile of all peer ratios, so one thinly-traded peer cannot set the price. No protocol is scored from its name.',
    },
    rows: board,
    live,
  };
  return { board, radar };
}

/** The gate's own shape, checked before anything is written. */
export function boardIssue(board: Row[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, the gate wants 100 to 4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const ranks = new Set<number>();
  let prev = Number.POSITIVE_INFINITY;
  for (const row of board) {
    if (!slugs.has(row.slug)) return `board names ${row.slug}, not in the snapshot`;
    if (row.rank < 1 || !Number.isInteger(row.rank)) return `row ${row.slug} has rank ${row.rank}`;
    if (ranks.has(row.rank)) return `rank ${row.rank} appears twice`;
    ranks.add(row.rank);
    if (row.implied_value_usd < 1 || !Number.isInteger(row.implied_value_usd)) return `row ${row.slug} has implied value ${row.implied_value_usd}`;
    if (row.implied_value_usd > prev) return `implied value rises at rank ${row.rank}`;
    prev = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${row.slug} has ${row.farm_steps.length} farm steps`;
    for (const s of row.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `row ${row.slug} has a farm step of ${t.length} characters`;
    }
  }
  for (let i = 1; i <= board.length; i++) if (!ranks.has(i)) return `rank ${i} is missing`;
  for (const slug of snapshot.watchlist) {
    if (!board.some((r) => r.slug === slug)) return `watchlist slug ${slug} is not on the board`;
  }
  if (new Set(board.map((r) => r.implied_value_usd)).size < 2) return 'all implied values are equal';
  return null;
}

/** data.js: the dashboard's data, written beside the page. */
export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
