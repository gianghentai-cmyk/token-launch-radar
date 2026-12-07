// Token Launch Radar — model.
//
// Reads the sealed DefiLlama snapshot and derives, for every protocol that records no token and is
// not a wrapped/staked/bridged product of a token that already trades, an implied launch value:
//
//   implied = TVL × multiple × momentum × seasoning × breadth
//
// The multiple is the market-cap-to-TVL ratio that comparable launched protocols in the same
// snapshot actually trade at, taken per category and shrunk toward its family and the global
// median so thin categories borrow strength instead of inventing precision. Momentum damps the
// noisy 7-day TVL change; seasoning rewards protocols that have run longer with no token;
// breadth credits multi-chain reach. Every input is carried into the dashboard data so a reader
// can recompute each row by hand.

import { farmSteps } from './farm.ts';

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

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface AuditRow {
  slug: string;
  name: string;
  category: string;
  family: string;
  chains: string[];
  tvl: number;
  change7d: number | null;
  listedAt: string | null;
  ageYears: number | null;
  watchlist: boolean;
  parentFlag: boolean;
  multiple: number;
  multipleLo: number;
  multipleHi: number;
  catN: number;
  famN: number;
  catMedian: number | null;
  famMedian: number;
  fMom: number;
  fAge: number;
  fCh: number;
  implied: number;
  impliedLo: number;
  impliedHi: number;
  rank: number;
  steps: string[];
  note: string | null;
}

export interface FamilyStat {
  name: string;
  n: number;
  median: number;
  p25: number;
  p75: number;
  examples: { name: string; category: string; tvl: number; mcap: number; multiple: number }[];
}

export interface RadarData {
  asOf: string;
  source: string;
  floorUsd: number;
  counts: {
    protocols: number;
    tokenized: number;
    comparables: number;
    noToken: number;
    derivativesExcluded: number;
    board: number;
    watchlist: number;
    parentFlagged: number;
  };
  global: { n: number; median: number; p25: number; p75: number };
  families: FamilyStat[];
  categories: { name: string; family: string; n: number; median: number | null; applied: number }[];
  rows: AuditRow[];
  excludedTop: { name: string; category: string; tvl: number; reason: string }[];
  tokenizedTop: { name: string; category: string; tvl: number; mcap: number | null }[];
  totalImplied: number;
}

// ------------------------------------------------------------------ families

/** Comparable families: categories whose launched tokens price alike. */
const FAMILY: Record<string, string> = {
  Dexs: 'Trading venues',
  Derivatives: 'Trading venues',
  'Prediction Market': 'Trading venues',
  'OTC Marketplace': 'Trading venues',
  'Interest Rate Derivatives': 'Trading venues',
  Lending: 'Credit',
  CDP: 'Credit',
  'CDP Manager': 'Credit',
  'Uncollateralized Lending': 'Credit',
  Yield: 'Yield & curation',
  'Yield Aggregator': 'Yield & curation',
  'Risk Curators': 'Yield & curation',
  'Onchain Capital Allocator': 'Yield & curation',
  'Liquidity Manager': 'Yield & curation',
  Farm: 'Yield & curation',
  'Leveraged Farming': 'Yield & curation',
  'Basis Trading': 'Yield & curation',
  'Options Vault': 'Yield & curation',
  RWA: 'Tokenized assets',
  'Anchor BTC': 'Tokenized assets',
  'Decentralized BTC': 'Tokenized assets',
  'Stablecoin Wrapper': 'Tokenized assets',
  'Dual-Token Stablecoin': 'Tokenized assets',
  Indexes: 'Tokenized assets',
  // Staking tokens price against staked principal, not protocol-owned value, so their multiples
  // run far below trading venues; restaking belongs with them economically.
  'Liquid Staking': 'Staking & restaking',
  'Liquid Restaking': 'Staking & restaking',
  'Restaked BTC': 'Staking & restaking',
  Restaking: 'Staking & restaking',
  'Staking Pool': 'Staking & restaking',
  Chain: 'Infrastructure',
  'Collateral Markets': 'Infrastructure',
  Insurance: 'Infrastructure',
  Payments: 'Infrastructure',
  'Governance Incentives': 'Infrastructure',
  CeDeFi: 'Infrastructure',
  'Cross Chain Bridge': 'Infrastructure',
  Privacy: 'Infrastructure',
  'Crypto Card Issuer': 'Infrastructure',
};

const familyOf = (category: string | null): string => FAMILY[category ?? ''] ?? 'Infrastructure';

// ------------------------------------------------------------------ statistics

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

interface Dist {
  n: number;
  median: number;
  p25: number;
  p75: number;
}

function dist(values: number[]): Dist {
  const s = [...values].sort((a, b) => a - b);
  return { n: s.length, median: quantile(s, 0.5), p25: quantile(s, 0.25), p75: quantile(s, 0.75) };
}

/** Shrink a thin sample's statistic toward a prior: (n·sample + k·prior) / (n + k). */
const shrink = (n: number, sample: number, prior: number, k = 3): number => (n * sample + k * prior) / (n + k);

// ------------------------------------------------------------------ the filter

const DERIVATIVE_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_MARKER = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const DERIVATIVE_WORD = /\b(wrapped|staked|staking)\b/i;

const recordsNoToken = (p: Protocol): boolean => p.gecko_id === null && p.symbol === null;

/** Why a no-token protocol is set aside as a product of a token that already trades, or null. */
function derivativeReason(p: Protocol): string | null {
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return `${p.category} product`;
  if (DERIVATIVE_WORD.test(p.name)) return 'wrapped/staked product (name)';
  if (VERSION_MARKER.test(p.name)) return 'versioned entry of a launched protocol';
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return 'exchange product';
  return null;
}

/**
 * Analyst caveats for rows whose snapshot record needs a reader's caution. Judgment, not snapshot
 * fact: each says what to verify before treating the implied value as a clean pre-token claim.
 */
const NOTES: Record<string, string> = {
  'bittensor-dtao':
    'Ecosystem caution: Bittensor’s TAO already trades. This entry records no token of its own, so the implied value prices a distinct dTAO token if one were issued — verify whether subnet value accrues to TAO instead.',
  'lightning-network':
    'Infrastructure caution: the Lightning Network is Bitcoin payment infrastructure, not a company awaiting a token. The implied value is the model’s price for a hypothetical network token; treat any allocation as speculative.',
  usdd:
    'Product caution: USDD is itself a stablecoin. A launch here would be a governance or fee token around it, not the stablecoin; the implied value prices that governance claim.',
  'hive-protocol':
    'Namesake caution: the Hive blockchain’s HIVE token trades. This entry records no token, so verify whether this protocol is distinct from the Hive chain before treating the implied value as pre-token.',
  noble:
    'Infrastructure caution: Noble is a Cosmos chain built for native USDC issuance. A chain token is plausible but the chain’s value sits largely with its issuer partnerships; verify the token design before farming.',
  saturn:
    'Product caution: Saturn issues a dollar product (USDat). A launch would be a governance/fee token around the stablecoin, priced here as that claim.',
  'polymarket-international':
    'Parent caution: the house list omits this entry (parent grouping, inferred). Polymarket’s main venue may issue instead of, or alongside, this international arm; farm the venue you can actually access and treat allocation as speculative.',
  'circle-gateway':
    'Parent caution: Circle Gateway is a Circle product. Any token would be Circle’s decision, and Circle is a public company; treat a launch as unlikely and the implied value as a model exercise.',
  usdcx:
    'Parent caution: USDCx is a USDC wrapper product. A distinct token launch is unlikely; the implied value prices a hypothetical governance claim only.',
  'figure-markets-prime':
    'Parent caution: Figure is a regulated, publicly traded company. Value may accrue to equity rather than a token; verify the instrument before farming.',
  'figure-markets-exchange':
    'Parent caution: Figure is a regulated, publicly traded company. Value may accrue to equity rather than a token; verify the instrument before farming.',
  'sentora-curator':
    'House-list note: the house watchlist omits this entry (parent grouping, inferred from the snapshot’s visible rules). It is included here as a curator in its own right; verify the curator entity behind the vaults before depositing.',
  // Ecosystem cases: a same-brand token already trades elsewhere; this entry records none of its
  // own, so the implied value prices a distinct token only if the ecosystem issues one.
  'gmx-solana':
    'Ecosystem caution: GMX’s token already trades on its Arbitrum/Avalanche deployments. This Solana entry records no token of its own; verify whether value accrues to GMX instead before farming it as pre-token.',
  'apex-omni':
    'Ecosystem caution: ApeX Protocol’s APEX token already trades. Omni records no token of its own; verify whether a distinct token is planned or value accrues to APEX.',
  'xrpl-dex':
    'Infrastructure caution: this is the XRP Ledger’s built-in exchange, and XRP already trades. A distinct DEX token is implausible; the implied value is a model exercise, not a farm target.',
  'plume-vaults':
    'Ecosystem caution: Plume Network’s PLUME token already trades. The vaults entry records no token of its own; verify whether vault activity is rewarded in PLUME rather than a new token.',
  'solv-strategies':
    'Ecosystem caution: Solv Protocol’s SOLV token already trades. This strategies entry records no token of its own; verify whether value accrues to SOLV instead.',
  'manta-cedefi':
    'Ecosystem caution: Manta Network’s MANTA token already trades. This CeDeFi entry records no token of its own; verify the reward instrument before farming.',
  'plasma-one':
    'Ecosystem caution: Plasma’s XPL token already trades. This card product records no token of its own; verify whether rewards accrue in XPL.',
  'plasma-saving-vaults':
    'Ecosystem caution: Plasma’s XPL token already trades. These vaults record no token of their own; verify whether rewards accrue in XPL.',
  'xion-finance':
    'Ecosystem caution: XION’s token already trades. This finance entry records no token of its own; verify whether value accrues to XION instead.',
  tydro:
    'Ecosystem caution: Tydro is Aave’s lending deployment on the Ink chain, and AAVE already trades. Verify whether any reward would be a distinct token or accrue to AAVE governance.',
  'ipor-fusion':
    'Ecosystem caution: IPOR Protocol’s IPOR token already trades. Fusion vaults record no token of their own; verify whether value accrues to IPOR instead.',
  b14g:
    'Ecosystem caution: b14g is restaking in the Core chain ecosystem, whose CORE token already trades. Verify whether b14g points convert to a distinct token or to CORE-denominated rewards.',
  'reti-pooling':
    'Infrastructure caution: Reti is Algorand staking infrastructure, and ALGO already trades. A distinct token is possible but not implied; verify before treating this as a launch farm.',
  'adrastea-validator':
    'Infrastructure caution: a Solana validator staking pool, and SOL already trades. The implied value prices a hypothetical pool token; validator economics usually accrue to SOL staking yield instead.',
  'chain-fusion':
    'Ecosystem caution: Chain Fusion is Internet Computer infrastructure, and ICP already trades. Verify whether any distinct token is planned before farming.',
  'rif-on-chain':
    'Ecosystem caution: RIF already trades as Rootstock’s token. This entry records no token of its own; verify what a farm here would actually earn.',
  'stellar-defi-hub':
    'Infrastructure caution: Stellar ecosystem infrastructure, and XLM already trades. The implied value prices a hypothetical hub token; verify the reward instrument before farming.',
};

// ------------------------------------------------------------------ factors

const MOM_WEIGHT = 0.4;
const MOM_CLAMP = 50;
const AGE_FLOOR = 0.95;
const AGE_SPAN = 0.29;
const AGE_FULL_YEARS = 4;
const CHAIN_STEP = 0.02;
const CHAIN_CAP = 10;
const MULT_MIN = 0.02;
const MULT_MAX = 2.5;

const momentumFactor = (change7d: number | null): number =>
  1 + (MOM_WEIGHT * clamp(change7d ?? 0, -MOM_CLAMP, MOM_CLAMP)) / 100;

const seasoningFactor = (ageYears: number | null): number =>
  ageYears === null ? 1 : AGE_FLOOR + (AGE_SPAN * Math.min(ageYears, AGE_FULL_YEARS)) / AGE_FULL_YEARS;

const breadthFactor = (chains: number): number => 1 + CHAIN_STEP * Math.min(Math.max(chains - 1, 0), CHAIN_CAP);

function ageYearsOf(p: Protocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  const ms = Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${p.listed_at}T00:00:00Z`);
  return Math.max(0, ms / (365.25 * 24 * 3600 * 1000));
}

// ------------------------------------------------------------------ build

export function parseSnapshot(text: string): Snapshot {
  const s = JSON.parse(text) as Snapshot;
  if (!Array.isArray(s.protocols) || !Array.isArray(s.watchlist)) throw new Error('snapshot: protocols/watchlist missing');
  return s;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; data: RadarData } {
  const watch = new Set(snapshot.watchlist);

  // Comparables: launched protocols whose token trades with a recorded market cap.
  const comparable = snapshot.protocols.filter(
    (p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const multipleOf = (p: Protocol): number => clamp(p.mcap_usd! / p.tvl_usd, 0.002, 10);

  const globalDist = dist(comparable.map(multipleOf));
  const catValues = new Map<string, number[]>();
  const famValues = new Map<string, number[]>();
  for (const p of comparable) {
    const cat = p.category ?? 'Uncategorized';
    catValues.set(cat, [...(catValues.get(cat) ?? []), multipleOf(p)]);
    const fam = familyOf(p.category);
    famValues.set(fam, [...(famValues.get(fam) ?? []), multipleOf(p)]);
  }
  const catDist = new Map([...catValues].map(([k, v]) => [k, dist(v)]));
  const famDist = new Map([...famValues].map(([k, v]) => [k, dist(v)]));

  /**
   * Applied multiple and band for a category: category shrunk to family, family shrunk to global.
   * A category needs three launched comparables before its own median moves the multiple at all —
   * below that, one protocol's idiosyncratic ratio would price a whole category, so the family
   * median applies and the thin category median is shown for transparency only. Category quartiles
   * set the band only from five comparables up.
   */
  function multiplesFor(category: string | null): { m: number; lo: number; hi: number; catN: number; famN: number; catMedian: number | null; famMedian: number } {
    const fam = famDist.get(familyOf(category));
    const famMedian = fam ? shrink(fam.n, fam.median, globalDist.median) : globalDist.median;
    const famLo = fam ? shrink(fam.n, fam.p25, globalDist.p25) : globalDist.p25;
    const famHi = fam ? shrink(fam.n, fam.p75, globalDist.p75) : globalDist.p75;
    const cat = catDist.get(category ?? 'Uncategorized');
    const m = cat && cat.n >= 3 ? shrink(cat.n, cat.median, famMedian) : famMedian;
    const lo = cat && cat.n >= 5 ? shrink(cat.n, cat.p25, famLo) : famLo;
    const hi = cat && cat.n >= 5 ? shrink(cat.n, cat.p75, famHi) : famHi;
    return {
      m: clamp(m, MULT_MIN, MULT_MAX),
      lo: clamp(Math.min(lo, m), MULT_MIN, MULT_MAX),
      hi: clamp(Math.max(hi, m), MULT_MIN, MULT_MAX),
      catN: cat?.n ?? 0,
      famN: fam?.n ?? 0,
      catMedian: cat ? cat.median : null,
      famMedian,
    };
  }

  // The board: every protocol that records no token and is not a derivative product.
  const noToken = snapshot.protocols.filter(recordsNoToken);
  const eligible = noToken.filter((p) => derivativeReason(p) === null);
  const excluded = noToken.filter((p) => derivativeReason(p) !== null);

  const scored = eligible.map((p) => {
    const mm = multiplesFor(p.category);
    const ageYears = ageYearsOf(p, snapshot.as_of);
    const fMom = momentumFactor(p.change_7d);
    const fAge = seasoningFactor(ageYears);
    const fCh = breadthFactor(p.chains.length);
    const value = (mult: number): number => Math.max(1, Math.round(p.tvl_usd * mult * fMom * fAge * fCh));
    const parentFlag =
      p.tvl_usd >= snapshot.floor_usd && !watch.has(p.slug) && derivativeReason(p) === null;
    return {
      p,
      ageYears,
      mm,
      fMom,
      fAge,
      fCh,
      implied: value(mm.m),
      impliedLo: value(mm.lo),
      impliedHi: value(mm.hi),
      parentFlag,
    };
  });

  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
  // Enforce a strict ranking: equal rounded values step down by a dollar (documented tie-break).
  for (let i = 1; i < scored.length; i++) {
    if (scored[i]!.implied >= scored[i - 1]!.implied) scored[i]!.implied = scored[i - 1]!.implied - 1;
  }

  const rows: AuditRow[] = scored.map((s, i) => ({
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category ?? 'Uncategorized',
    family: familyOf(s.p.category),
    chains: s.p.chains,
    tvl: s.p.tvl_usd,
    change7d: s.p.change_7d,
    listedAt: s.p.listed_at,
    ageYears: s.ageYears,
    watchlist: watch.has(s.p.slug),
    parentFlag: s.parentFlag,
    // Full precision: the dashboard recomputes each row from these inputs and checks the board.
    multiple: s.mm.m,
    multipleLo: s.mm.lo,
    multipleHi: s.mm.hi,
    catN: s.mm.catN,
    famN: s.mm.famN,
    catMedian: s.mm.catMedian,
    famMedian: s.mm.famMedian,
    fMom: s.fMom,
    fAge: s.fAge,
    fCh: s.fCh,
    implied: s.implied,
    impliedLo: Math.min(s.impliedLo, s.implied),
    impliedHi: Math.max(s.impliedHi, s.implied),
    rank: i + 1,
    steps: farmSteps(s.p, {
      ageYears: s.ageYears,
      watchlist: watch.has(s.p.slug),
      parentFlag: s.parentFlag,
      implied: s.implied,
    }),
    note: NOTES[s.p.slug] ?? null,
  }));

  const board: BoardRow[] = rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied,
    farm_steps: r.steps,
  }));

  const families: FamilyStat[] = [...famDist.entries()]
    .map(([name, d]) => ({
      name,
      n: d.n,
      median: Math.round(d.median * 1000) / 1000,
      p25: Math.round(d.p25 * 1000) / 1000,
      p75: Math.round(d.p75 * 1000) / 1000,
      examples: comparable
        .filter((p) => familyOf(p.category) === name)
        .sort((a, b) => Math.abs(multipleOf(a) - d.median) - Math.abs(multipleOf(b) - d.median))
        .slice(0, 4)
        .map((p) => ({
          name: p.name,
          category: p.category ?? 'Uncategorized',
          tvl: p.tvl_usd,
          mcap: p.mcap_usd!,
          multiple: Math.round(multipleOf(p) * 1000) / 1000,
        })),
    }))
    .sort((a, b) => b.n - a.n);

  const categories = [...new Set(rows.map((r) => r.category))]
    .map((name) => {
      const mm = multiplesFor(name === 'Uncategorized' ? null : name);
      return {
        name,
        family: familyOf(name === 'Uncategorized' ? null : name),
        n: mm.catN,
        median: mm.catMedian === null ? null : Math.round(mm.catMedian * 1000) / 1000,
        applied: Math.round(mm.m * 1000) / 1000,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const data: RadarData = {
    asOf: snapshot.as_of,
    source: snapshot.source,
    floorUsd: snapshot.floor_usd,
    counts: {
      protocols: snapshot.protocols.length,
      tokenized: snapshot.protocols.length - noToken.length,
      comparables: comparable.length,
      noToken: noToken.length,
      derivativesExcluded: excluded.length,
      board: rows.length,
      watchlist: snapshot.watchlist.length,
      parentFlagged: rows.filter((r) => r.parentFlag).length,
    },
    global: {
      n: globalDist.n,
      median: Math.round(globalDist.median * 1000) / 1000,
      p25: Math.round(globalDist.p25 * 1000) / 1000,
      p75: Math.round(globalDist.p75 * 1000) / 1000,
    },
    families,
    categories,
    rows,
    excludedTop: [...excluded]
      .sort((a, b) => b.tvl_usd - a.tvl_usd)
      .slice(0, 14)
      .map((p) => ({ name: p.name, category: p.category ?? 'Uncategorized', tvl: p.tvl_usd, reason: derivativeReason(p)! })),
    tokenizedTop: snapshot.protocols
      .filter((p) => !recordsNoToken(p))
      .sort((a, b) => b.tvl_usd - a.tvl_usd)
      .slice(0, 10)
      .map((p) => ({ name: p.name, category: p.category ?? 'Uncategorized', tvl: p.tvl_usd, mcap: p.mcap_usd })),
    totalImplied: rows.reduce((n, r) => n + r.implied, 0),
  };

  return { board, data };
}

// ------------------------------------------------------------------ gate self-check

/** Why a board is not one the gate will take, or null. Mirrors the seven gate rows that touch it. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const seen = new Set<string>();
  for (const r of board) {
    if (!slugs.has(r.slug)) return `slug ${r.slug} is not a snapshot protocol`;
    if (seen.has(r.slug)) return `slug ${r.slug} appears twice`;
    seen.add(r.slug);
    if (!r.name.trim()) return `row ${r.slug} has an empty name`;
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 100_000_000_000_000)
      return `row ${r.slug} implied value out of range`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `row ${r.slug} holds ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `row ${r.slug} farm step is ${t.length} characters`;
    }
  }
  for (const w of snapshot.watchlist) if (!seen.has(w)) return `watchlist slug ${w} is missing from the board`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 0; i < byRank.length; i++) if (byRank[i]!.rank !== i + 1) return `rank ${i + 1} is ${byRank[i]!.rank}`;
  for (let i = 1; i < byRank.length; i++)
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `rank ${i + 1} outranks rank ${i} on value`;
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd)
    return 'every implied value is the same';
  return null;
}

/** The dashboard's data script: window.RADAR, written beside dashboard/ by main.ts. */
export function dataScript(data: RadarData): string {
  return `window.RADAR = ${JSON.stringify(data)};\n`;
}
