// Farm plans: concrete per-protocol steps composed from category playbooks and the protocol's own
// snapshot facts (chains, TVL tier, tenure, implied value). A plan says what to do, where, what it
// costs in capital and time, what it likely earns if a launch allocates to users, and what can go
// wrong. Allocation language is marked speculative: no snapshot field promises an airdrop.

import type { Protocol } from './model.ts';

export interface FarmContext {
  ageYears: number | null;
  watchlist: boolean;
  parentFlag: boolean;
  implied: number;
}

const usd = (n: number): string =>
  n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}K`;

/** Capital guidance scaled to the protocol's size: small protocols notice small money. */
function capitalTier(tvl: number): string {
  if (tvl < 25_000_000) return 'a $250–$2,000 test position, already visible at this size';
  if (tvl < 100_000_000) return 'a $1,000–$10,000 position, enough to register without dominating the pool';
  if (tvl < 1_000_000_000) return 'a $5,000–$50,000 position, a meaningful but ordinary size here';
  return '$10,000 or more to register among this much capital; scale to your risk budget';
}

function tenureLine(ctx: FarmContext): string {
  if (ctx.ageYears === null)
    return 'Its listing date is unreported, so tenure is unverified: keep dated records of your own usage from day one, since retroactive programs are scored from on-chain history.';
  if (ctx.ageYears >= 2)
    return `It has run about ${ctx.ageYears.toFixed(1)} years with no token. Retroactive allocations usually weight early, sustained, single-wallet usage over late size, so start now and keep the history clean rather than splitting across wallets.`;
  if (ctx.ageYears >= 0.5)
    return `It has run about ${ctx.ageYears.toFixed(1)} years with no token: early enough that sustained usage still separates you from late arrivals, old enough that the product has survived its first stress.`;
  return 'It listed only recently. Early users are usually weighted most, but the protocol is unproven: size small, verify contracts and audits, and be ready to exit.';
}

function allocationLine(ctx: FarmContext): string {
  const lo = ctx.implied * 0.05;
  const hi = ctx.implied * 0.1;
  return `At this board's implied value of ${usd(ctx.implied)}, a 5–10% community allocation would be ${usd(lo)}–${usd(hi)} split across all farmers (speculative: no allocation is promised). Your share scales with sustained, non-sybil usage, not with a single large deposit.`;
}

interface Playbook {
  /** The core earning action, naming the product surface. */
  core: string;
  /** A second surface that compounds the first. */
  second: string;
  /** The family's characteristic risk, stated plainly. */
  risk: string;
  /** Weekly time the plan asks for, in words. */
  cadence: string;
}

const PLAYBOOKS: Record<string, Playbook> = {
  'Risk Curators': {
    core: 'deposit into the curator’s vaults (stablecoin and blue-chip collateral vaults first) and leave the deposit working; curators allocate to lending markets, so your balance is the usage that counts',
    second: 'spread across two or three of the curator’s vaults on different chains rather than one vault, and vote or comment in the curator’s risk forums when parameters change',
    risk: 'curated vaults carry the underlying lending markets’ bad-debt and oracle risk; a curator can also change allocations — check vault composition monthly and exit vaults whose collateral you would not hold directly',
    cadence: 'about 30 minutes a week to check vault composition and yields',
  },
  'Onchain Capital Allocator': {
    core: 'deposit into its allocator vaults and let the strategy run; allocators measure deposit duration and size, so a steady balance beats churn',
    second: 'use its cross-chain or auto-compounding features where offered, and keep a second, smaller deposit in a different strategy so your history spans products',
    risk: 'allocator strategies stack smart-contract risk across every venue they route into; read the strategy list, avoid leveraged loops you cannot unwind yourself, and size as if the weakest venue could fail',
    cadence: 'about 30 minutes a week to review strategy changes',
  },
  'Yield Aggregator': {
    core: 'deposit into its auto-compounding vaults and keep the position through at least one full reward cycle instead of harvesting daily',
    second: 'route a second position through its zap or migration tools so your usage covers the aggregator’s own surfaces, not only the underlying farms',
    risk: 'aggregators inherit every underlying farm’s contract and reward-token risk; a vault APY that depends on a farm token can halve overnight — track the underlying, not just the headline APY',
    cadence: 'about 20 minutes a week to check vault health',
  },
  Yield: {
    core: 'deposit into its yield-bearing product (its savings or yield token) and hold the yield token rather than wrapping it elsewhere, so the balance is attributed to you',
    second: 'use the yield token as collateral or liquidity on a connected venue where the protocol tracks it, and join its points or loyalty program if one is running',
    risk: 'yield tokens can depeg from their underlying in stress; check redemption mechanics and exit liquidity before sizing, and never loop leverage on a yield token you cannot redeem directly',
    cadence: 'about 20 minutes a week to check peg and redemption queues',
  },
  'Basis Trading': {
    core: 'hold its delta-neutral dollar product (the basis-trade stablecoin or vault) as your base position; basis products reward sticky balances through funding cycles',
    second: 'provide liquidity for its stablecoin pairs on its main DEX venues so your usage covers both the product and its market',
    risk: 'basis trades lose when funding flips negative for long stretches and depend on exchange margin staying solvent; monitor the funding regime and treat the product as a trade, not a savings account',
    cadence: 'about 30 minutes a week to check funding and peg',
  },
  Dexs: {
    core: 'trade on it weekly and provide liquidity to its deepest pairs; DEXs weight volume, liquidity duration and fee generation, so real two-sided flow counts more than wash volume',
    second: 'add liquidity to one long-tail pair the protocol is incentivizing and keep it through a full incentive epoch instead of rotating daily',
    risk: 'liquidity provision carries impermanent loss and the DEX’s own contract risk; avoid pairs you would not hold outright, and never wash-trade — sybil and wash filters are the first thing retroactive programs apply',
    cadence: 'two or three short sessions a week',
  },
  Derivatives: {
    core: 'trade perpetuals with real directional flow and deposit into its liquidity or market-making vault if one exists; perps venues weight volume, open interest held, and vault share',
    second: 'keep a position open across funding settlements rather than only scalping, and use its referral or points dashboard to track how your volume is scored',
    risk: 'leverage liquidates: size positions so a 20% adverse move cannot margin-call you, and remember vault deposits share trader PnL — the vault can lose when traders win',
    cadence: 'daily sessions while positions are open; never leave leverage unattended',
  },
  'Prediction Market': {
    core: 'trade its markets with genuine forecasts across several categories (politics, crypto, sports) and hold positions to resolution; prediction venues weight volume, market diversity and holding to settlement',
    second: 'provide liquidity to thin markets you have a view on, and use its comments or market-creation surfaces if open to users',
    risk: 'prediction positions can go to zero at resolution and some jurisdictions restrict access; only trade where legal for you, size as entertainment-grade risk, and verify resolution rules before entering',
    cadence: 'a few sessions a week around events you follow',
  },
  Lending: {
    core: 'supply a blue-chip asset and borrow a smaller amount against it, keeping a healthy collateral ratio; lending markets weight supplied balance, borrow balance and duration on both sides',
    second: 'supply a second asset on another of its markets or chains, and vote in its risk-parameter discussions where open',
    risk: 'borrowing liquidates: keep your health factor comfortably above 1.5, watch oracle and collateral changes, and never borrow against an asset you cannot top up within an hour',
    cadence: 'about 15 minutes a week to check health factors',
  },
  CDP: {
    core: 'open a collateralized position: lock collateral, mint a modest amount of its stablecoin, and put the minted stablecoin to work in its own savings or liquidity products',
    second: 'provide liquidity for its stablecoin pairs and keep the vault through a full market swing, topping up collateral before liquidation ranges',
    risk: 'CDPs liquidate in crashes and stablecoins can depeg; keep collateralization well above the minimum, set alerts, and hold a stablecoin exit route you have tested with a small trade',
    cadence: 'about 15 minutes a week, plus alerts on collateral ratio',
  },
  'CDP Manager': {
    core: 'manage a real CDP or lending position through its automation (auto-repay, leverage or stop-loss recipes) and keep the automation armed through volatility',
    second: 'use its portfolio dashboard weekly and try one advanced recipe on a small position so your history covers the product’s depth',
    risk: 'automation acts on oracle prices and can sell into a crash exactly as configured; test recipes on small positions first and re-check trigger levels after every market move',
    cadence: 'about 20 minutes a week to review automations',
  },
  'Uncollateralized Lending': {
    core: 'supply to its uncollateralized pools only after reading its underwriting model, and start at the smallest size that registers',
    second: 'borrow only if you are an eligible, verified borrower; otherwise keep to the supply side and its governance or credit forums',
    risk: 'uncollateralized lending is credit risk, not collateral risk: defaults are socialized across suppliers. Treat deposits as venture exposure, never as savings',
    cadence: 'about 30 minutes a week to monitor pool defaults',
  },
  RWA: {
    core: 'complete its onboarding (KYC where required) and buy or deposit into its tokenized real-world asset product; RWA platforms weight verified, funded accounts and holding duration',
    second: 'reinvest distributions inside the platform where offered and hold through at least one full distribution cycle',
    risk: 'RWA products carry issuer, custodian and regulatory risk and often have lockups or redemption windows; read the offering terms, confirm you are eligible in your jurisdiction, and never size beyond what you can leave locked',
    cadence: 'about 15 minutes a month once funded, plus onboarding time upfront',
  },
  'Stablecoin Wrapper': {
    core: 'mint or hold its wrapped stablecoin and use it in the venues the wrapper is built for (its native chain’s DeFi), keeping balances there rather than bridging back immediately',
    second: 'provide liquidity for its stablecoin pairs on its home chain so your usage supports the wrapper’s peg',
    risk: 'wrapped stablecoins add bridge and issuer risk on top of the underlying dollar; check what backs the wrapper, how redemption works, and keep an unwrapped exit route tested',
    cadence: 'about 15 minutes a week to check peg and backing reports',
  },
  'Dual-Token Stablecoin': {
    core: 'hold both sides of its dual-token design as intended (the stablecoin and its volatile companion in the protocol’s own pools) rather than only the stable side',
    second: 'provide liquidity to its stablecoin pair and participate in its stability or governance mechanisms where open',
    risk: 'dual-token designs can death-spiral when the volatile token falls; understand the reflexive loop before sizing and cap exposure at what a total loss would not change your life',
    cadence: 'about 20 minutes a week to watch the volatile leg',
  },
  Chain: {
    core: 'use the chain itself: bridge a working balance in, transact weekly on its native applications, and stake or delegate if the chain has a staking surface',
    second: 'deploy or use its testnet and developer surfaces if open, and provide liquidity to its native DEX pairs',
    risk: 'young chains carry bridge, sequencer and validator risk; keep only working balances on-chain, verify bridge contracts, and never bridge more than you can afford to have stuck',
    cadence: 'a couple of short sessions a week',
  },
  Restaking: {
    core: 'restake ETH or its liquid staking tokens into its restaking contracts and delegate to an operator; restaking protocols weight restaked balance, duration and operator delegation',
    second: 'opt into its actively validated services or points program where offered, and keep the position through at least one full rewards epoch',
    risk: 'restaking adds slashing risk on top of staking: your collateral can be penalized for operator faults. Read slashing conditions, diversify operators, and size as risk capital',
    cadence: 'about 20 minutes a week to check operator and slashing news',
  },
  'Collateral Markets': {
    core: 'deposit collateral into its collateral markets and delegate or vault it as the protocol directs; collateral protocols weight deposited balance and how long it stays',
    second: 'use its vault or points surfaces and spread collateral across more than one vault or network where the design allows',
    risk: 'collateral deposited here secures other systems and can be slashed or locked in disputes; read withdrawal delays and slashing terms before depositing, and keep an exit timeline you can live with',
    cadence: 'about 20 minutes a week to check vault and network status',
  },
  'Staking Pool': {
    core: 'stake through its pool and keep the stake delegated across epochs; staking pools weight staked balance and delegation duration',
    second: 'claim and restake rewards inside the pool where offered, and vote with any governance surface the pool exposes',
    risk: 'pooled staking carries validator slashing and smart-contract risk; check the pool’s validator set and withdrawal queue before sizing',
    cadence: 'about 10 minutes a week to check validator performance',
  },
  Insurance: {
    core: 'buy cover for a position you actually hold, sized to that position; insurance protocols weight premium paid and cover duration, and real cover is the usage that counts',
    second: 'stake in its underwriting or claims-assessment surfaces if open to users, and file or assess a claim only when a genuine event occurs',
    risk: 'cover pays only under its exact terms and exclusions; read what is covered, how claims are decided, and the payout asset before relying on it — never treat cover as a guarantee',
    cadence: 'about 15 minutes a month to renew and review terms',
  },
  Payments: {
    core: 'route real payments through it: open channels or balances, pay and receive weekly, and keep a working balance in the network',
    second: 'provide liquidity where the network rewards it (routing channels, liquidity leases) and keep nodes or channels online consistently',
    risk: 'payment networks reward uptime and penalize neglect: channels can be force-closed and liquidity locked. Start small, learn the tooling on test amounts, and monitor channel health',
    cadence: 'about 20 minutes a week to keep channels healthy',
  },
  'Governance Incentives': {
    core: 'use the incentive surface it runs (vote escrow, gauges or bribe markets) with a real position: lock, vote weekly, and claim rewards inside the system',
    second: 'direct votes toward pools you actually use, and join its governance forum discussions with substantive proposals or analysis',
    risk: 'vote-locking illiquid governance exposure can trap capital through drawdowns; lock only what you can leave for the full term and read unlock penalties first',
    cadence: 'one voting session a week',
  },
  CeDeFi: {
    core: 'fund its account or product after completing its onboarding, and use its yield or trading surface with a steady balance; CeDeFi platforms weight funded, verified, active accounts',
    second: 'use its card, earn or structured products where eligible, keeping activity on-platform rather than only depositing once',
    risk: 'CeDeFi adds counterparty and custody risk: your assets sit with a company. Verify licensing, custody arrangements and withdrawal terms, and cap exposure at counterparty-risk size',
    cadence: 'about 15 minutes a week to review statements and terms changes',
  },
  'Cross Chain Bridge': {
    core: 'bridge real balances across its routes in both directions and keep working balances on the chains it connects; bridges weight volume, route diversity and repeat use',
    second: 'use its liquidity or messaging surfaces where offered, and complete transfers on more than one route so your history is not a single hop',
    risk: 'bridges are the most exploited contracts in DeFi; verify contract addresses from official sources, test with a small transfer first, and never bridge more than you can afford to have stuck or lost',
    cadence: 'a few transfers a month, each verified before signing',
  },
  'Liquidity Manager': {
    core: 'deposit into its managed liquidity vaults and let positions run through full fee cycles; liquidity managers weight deposited capital and duration',
    second: 'add a second position in a different pair or range strategy so your usage spans the manager’s strategies',
    risk: 'managed liquidity still carries impermanent loss and range risk; a strategy can sit out of range earning nothing — check range status weekly and understand the rebalance rules',
    cadence: 'about 20 minutes a week to check ranges and fees',
  },
  Farm: {
    core: 'stake in its farms with a position you intend to hold through the reward schedule, harvesting and restaking inside the farm',
    second: 'join its highest-incentive pool only if you would hold the underlying pair anyway, and use its boost or lock surfaces where offered',
    risk: 'farm rewards are usually paid in the farm’s own token and can collapse; value the position on the underlying pair, treat rewards as a bonus, and exit farms whose emissions you cannot sell',
    cadence: 'about 20 minutes a week to harvest and review pools',
  },
  'Leveraged Farming': {
    core: 'open a small leveraged farm position only after simulating its liquidation price, and keep leverage at the lowest setting that registers usage',
    second: 'manage the position actively through one full volatility cycle, adding margin before liquidation ranges rather than after',
    risk: 'leveraged farming liquidates fast in both directions; this is the riskiest surface on the board — size it as tuition, never as savings, and close it before unattended weekends',
    cadence: 'daily checks while the position is open',
  },
  'Anchor BTC': {
    core: 'deposit BTC into its anchored BTC product and use the receipt token in its native venues; BTC-anchor protocols weight BTC deposited and duration',
    second: 'provide liquidity for its BTC pairs and keep the receipt token working rather than idle',
    risk: 'anchored BTC depends on bridge and custodian security; verify how the BTC is held, test redemption with a small amount, and treat the receipt token as bridge exposure, not BTC itself',
    cadence: 'about 15 minutes a week to check peg and reserves',
  },
  'Decentralized BTC': {
    core: 'mint or hold its decentralized BTC and use it across the venues that accept it, keeping balances on its home chain',
    second: 'provide liquidity for its BTC pairs and participate in its signer or governance surfaces where open',
    risk: 'decentralized BTC designs rely on signer sets and collateral ratios; read how redemption works under stress and cap exposure until the mechanism has survived a crash',
    cadence: 'about 15 minutes a week to check collateral and peg',
  },
  'Interest Rate Derivatives': {
    core: 'trade its rate markets with small, real positions on both sides over time; rate venues weight volume and open interest held to settlement',
    second: 'provide liquidity to its rate pools and hold one position to maturity so your history includes settlement, not only entry',
    risk: 'rate derivatives are complex and can lose on curve moves you did not model; trade only sizes whose payoff you can compute by hand, and read settlement mechanics first',
    cadence: 'a few sessions a week around rate events',
  },
};

const GENERIC: Playbook = {
  core: 'use its main product with a real position and keep that usage steady week to week; protocols weight sustained, genuine usage over one-off deposits',
  second: 'use a second surface of the same protocol (its other product, testnet, or governance forum) so your history is not a single transaction',
  risk: 'every pre-token protocol carries smart-contract and team risk; verify contract addresses from official channels, start small, and never deposit more than you can afford to lose entirely',
  cadence: 'about 20 minutes a week',
};

/** Protocol-specific core actions where the generic playbook would miss the real surface. */
const SPECIFIC_CORE: Record<string, string> = {
  symbiotic:
    'restake collateral (ETH, wstETH or supported assets) into Symbiotic vaults and delegate to operators and networks; Symbiotic’s points have historically weighted restaked balance, duration and network opt-ins',
  gauntlet:
    'deposit into Gauntlet-curated Morpho vaults (its USDC and ETH vaults are the flagship surfaces) and keep deposits through Gauntlet’s risk-parameter changes; curated-vault balance is the usage a curator can measure',
  'steakhouse-financial':
    'deposit into Steakhouse-curated Morpho vaults and hold through full rate cycles; Steakhouse is a curator, so vault balance and duration are its measurable usage',
  'sentora-curator':
    'deposit into Sentora-curated vaults and keep balances steady; as a curator, its measurable usage is curated vault balance and duration',
  'polymarket-international':
    'trade prediction markets on the international venue across several categories and hold positions to resolution; volume, diversity and holding to settlement are what a prediction venue can weight',
  veda:
    'deposit into Veda-powered vaults (its boring-vault infrastructure runs strategies for other protocols); vault balance and duration are the usage Veda can attribute',
  upshift:
    'deposit into Upshift’s yield vaults and keep positions through full strategy cycles; Upshift weights vault balance, duration and cross-chain usage',
  usdd:
    'mint or hold USDD and supply it on Tron lending venues where USDD is integrated; stablecoin usage — balances held and supplied — is what a stablecoin issuer can weight',
  'bittensor-dtao':
    'stake TAO into subnets and trade subnet alpha tokens through the dTAO mechanism; subnet staking balance and trading activity are the usage this entry can measure (note the ecosystem caution in the detail view)',
  'lightning-network':
    'run a Lightning node, open funded channels to well-connected peers, and route payments weekly; routing volume and channel uptime are the only usage this network can measure',
  noble:
    'bridge USDC through Noble and hold or use it on Cosmos chains Noble serves; issuance and bridge volume are the usage a USDC chain can weight',
  'extended-perps':
    'trade perpetuals on Extended with real flow and keep positions across funding settlements; perps venues weight volume, open interest and vault share',
  curvance:
    'supply collateral and borrow on Curvance’s money markets, keeping a healthy ratio; its points-era usage is supplied and borrowed balance over time',
  tydro:
    'supply and borrow on Tydro’s lending markets on Ink; supplied balance, borrow balance and duration are the measurable usage',
  infinifi:
    'deposit into infiniFi’s liquid-locked yield products and hold through lock periods; locked duration is exactly what its design rewards',
  onre:
    'complete OnRe’s onboarding and allocate to its reinsurance-backed yield product; funded, verified holding through distribution cycles is the usage',
  'plume-vaults':
    'deposit into Plume’s RWA vaults after onboarding and hold through distribution cycles; RWA vault balance and duration are the measurable usage',
  'b14g':
    'stake BTC through b14g’s restaking products and keep the position delegated; BTC restaked balance and duration are the usage',
  lagoon:
    'deposit into Lagoon vaults across its chains and keep balances through strategy cycles; multi-chain vault usage is what an allocator can attribute',
  'mellow-core':
    'deposit into Mellow’s restaking vaults and keep collateral delegated through epochs; restaked balance and duration are the usage',
};

export function farmSteps(p: Protocol, ctx: FarmContext): string[] {
  const pb = PLAYBOOKS[p.category ?? ''] ?? GENERIC;
  const chain = p.chains[0] ?? 'its main chain';
  const chainPhrase =
    p.chains.length > 1 ? `${chain} first (it also runs on ${p.chains.slice(1, 4).join(', ')}${p.chains.length > 4 ? ` and ${p.chains.length - 4} more chains` : ''})` : chain;
  const frame = ctx.watchlist
    ? 'It is on the house watchlist: at or above the $50M floor with no token recorded.'
    : ctx.parentFlag
      ? 'It clears the watchlist’s visible rules but sits off the house list — an early find with a parent-grouping question to settle first (step 5).'
      : 'It sits below the house watchlist floor — an early find, where smaller TVL makes your usage weigh more and failure risk runs higher.';
  const core = SPECIFIC_CORE[p.slug] ?? pb.core;

  const steps = [
    `Set up on ${chainPhrase}: fund a fresh wallet you will keep for this protocol, verify every contract address from the protocol’s official channels, and start with ${capitalTier(p.tvl_usd)}. ${frame} Cost: gas and bridge fees only; time: under an hour.`,
    `Core position: ${core}. Keep the position in one wallet under your control — retroactive programs are scored per wallet, and splitting or sybil patterns are filtered first.`,
    `Second surface: ${pb.second}. Budget ${pb.cadence}; consistency over two to three months usually outweighs a single large week.`,
    `${tenureLine(ctx)} ${allocationLine(ctx)}`,
    `Risk discipline: ${pb.risk}. Set calendar reminders for unlocks, epoch ends and parameter changes, and re-check this plan monthly against the protocol’s actual product — farm plans decay as programs change.`,
  ];
  if (ctx.parentFlag) {
    steps.splice(
      4,
      0,
      'Parent check first: the house watchlist omits this entry, apparently through DefiLlama parent grouping (inferred from the snapshot’s visible rules). Before sizing up, verify which entity would issue a token — the parent, this product, or neither — and farm the surface that entity actually measures.',
    );
  }
  return steps.map((s) => s.trim());
}
