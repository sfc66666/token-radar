// The farm plans: what a reader does to farm one protocol before or after it issues a token.
//
// Every plan is derived from the protocol's own record: its category picks the primary action, its
// chains pick the wallet and the gas costs, its TVL picks the capital, and its age picks how long to
// hold. Each step says what it costs and how long it takes. No protocol name is special-cased.

import type { BoardRow } from './model.ts';

/** What one chain costs to use and which wallet holds it. */
interface ChainProfile {
  tier: 'high' | 'low' | 'tiny';
  gas: string;
  weekly: string;
  wallet: string;
  native: string;
}

const PROFILES: Record<string, ChainProfile> = {
  Ethereum: { tier: 'high', gas: '$3 to $15 of gas a transaction', weekly: '$5 to $15 of gas a week', wallet: 'MetaMask or Rabby', native: 'ETH' },
  Solana: { tier: 'tiny', gas: 'well under $0.01 of gas a transaction', weekly: 'well under $0.10 of gas a week', wallet: 'Phantom or Solflare', native: 'SOL' },
  Bitcoin: { tier: 'low', gas: 'a few cents to a few dollars a transaction, by mempool', weekly: 'under $2 of fees a week', wallet: 'Sparrow or OKX Wallet', native: 'BTC' },
  Bittensor: { tier: 'tiny', gas: 'a few cents of gas a transaction', weekly: 'under $0.10 of gas a week', wallet: 'Polkadot.js or the Bittensor app', native: 'TAO' },
  Algorand: { tier: 'tiny', gas: 'under $0.01 of gas a transaction', weekly: 'under $0.10 of gas a week', wallet: 'Pera', native: 'ALGO' },
  Stellar: { tier: 'tiny', gas: 'under $0.01 of fees a transaction', weekly: 'under $0.10 of fees a week', wallet: 'Freighter', native: 'XLM' },
  Tron: { tier: 'low', gas: 'cents a transaction with staked energy, otherwise $1 to $3', weekly: 'under $3 of energy a week', wallet: 'TronLink', native: 'TRX' },
  Ripple: { tier: 'tiny', gas: 'under $0.01 of fees a transaction', weekly: 'under $0.10 of fees a week', wallet: 'Xaman', native: 'XRP' },
  Sui: { tier: 'tiny', gas: 'under $0.01 of gas a transaction', weekly: 'under $0.10 of gas a week', wallet: 'Sui Wallet or Slush', native: 'SUI' },
  Noble: { tier: 'tiny', gas: 'under $0.01 of gas a transaction', weekly: 'under $0.10 of gas a week', wallet: 'Keplr or Leap', native: 'USDC' },
  Flare: { tier: 'low', gas: 'under $0.10 of gas a transaction', weekly: 'under $0.50 of gas a week', wallet: 'MetaMask (Flare is EVM)', native: 'FLR' },
};

/** EVM chains whose gas is a few cents: an L2, a sidechain or a newer L1. */
const LOW_GAS_EVM = new Set([
  'Arbitrum', 'Base', 'Optimism', 'Ink', 'Monad', 'Pharos', 'Plasma', 'Binance', 'Avalanche', 'Polygon', 'Berachain',
  'Hyperliquid L1', 'BSquared', 'Mezo', 'Robinhood Chain', 'CORE', 'Babylon Genesis', 'Plume Mainnet', 'Arc',
]);

/** The chain's profile; an unlisted chain is treated as a cheap EVM chain, which most new chains are. */
export function chainProfile(chain: string): ChainProfile {
  const known = PROFILES[chain];
  if (known !== undefined) return known;
  if (LOW_GAS_EVM.has(chain)) {
    return { tier: 'low', gas: 'under $0.50 of gas a transaction', weekly: 'under $1 of gas a week', wallet: 'an EVM wallet such as MetaMask or Rabby', native: `${chain}'s gas token` };
  }
  return { tier: 'low', gas: '$0.10 to $2 of gas a transaction', weekly: 'under $2 of gas a week', wallet: "the chain's official wallet, or an EVM wallet such as MetaMask if it is EVM-compatible", native: `${chain}'s gas token` };
}

/** A dollar amount with thousands separators, independent of the machine's locale. */
export function usd(n: number): string {
  return `$${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

/** How much capital one farm position needs: larger protocols are farmed with more, since the drop is split across more TVL. */
export function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 1_000;
  if (tvl >= 100_000_000) return 500;
  if (tvl >= 50_000_000) return 250;
  return 150;
}

/** How long to hold: a younger protocol has more snapshot windows before a launch, so the position waits longer. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 60;
  if (age < 90) return 90;
  if (age < 365) return 60;
  return 45;
}

/** The category's primary action, in the words a farmer can follow. */
export function primaryAction(category: string | null, name: string, chain: string, capital: number, gas: string): string {
  const c = (category ?? '').toLowerCase();
  const cap = usd(capital);
  const cost = `Cost: ${cap} and ${gas}.`;
  if (c.includes('dex')) return `Swap ${cap} of USDC for the chain's two most traded assets on ${name} and add them as liquidity to its busiest pool; a stable pair keeps impermanent loss near zero. ${cost} Time: 15 minutes.`;
  if (c.includes('lend')) return `Supply ${cap} of a major stablecoin to ${name} on ${chain}, then borrow about 10% of it back so both the supply and the borrow register as activity. ${cost} Time: 15 minutes.`;
  if (c.includes('cdp')) return `Deposit ${cap} of collateral (ETH, BTC or a stablecoin the protocol accepts) into ${name} and mint a small amount of its debt token, keeping the position well above the minimum collateral ratio. ${cost} Time: 20 minutes.`;
  if (c.includes('collateral')) return `Deposit ${cap} into ${name}'s collateral market on ${chain} and keep the deposit receipt; the protocol's curators and vaults allocate from it, so a deposit is the qualifying action. ${cost} Time: 15 minutes.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake ${cap} of ${chain}'s native staking asset through ${name} and hold the receipt token it returns until the window closes, even though the receipt could be reused elsewhere. ${cost} Time: 10 minutes.`;
  if (c.includes('curator')) return `Deposit ${cap} into a ${name} curated vault on ${chain} and hold the vault shares; the curator rebalances the strategy, so no weekly trades are needed beyond the weekly check. ${cost} Time: 15 minutes.`;
  if (c.includes('basis') || c.includes('yield') || c.includes('allocator') || c.includes('liquidity manager') || c.includes('farming') || c === 'farm') {
    return `Deposit ${cap} into ${name}'s main vault on ${chain} and hold the vault shares through the hold period. ${cost} Time: 10 minutes.`;
  }
  if (c.includes('derivative') || c.includes('perp') || c.includes('option') || c.includes('future') || c.includes('interest rate') || c.includes('synthetic')) {
    return `Deposit ${cap} of USDC as margin on ${name} and open one small position at 1x to 2x, closing it within the week; an active trader is the account a drop counts. ${cost} Time: 20 minutes.`;
  }
  if (c.includes('bridge')) return `Bridge ${cap} of USDC to ${chain} through ${name} and leave the funds on the destination chain for the hold period instead of bridging straight back. Cost: ${cap} and the bridge's fee (under $1 on most routes). Time: 10 minutes.`;
  if (c.includes('rwa')) return `Complete ${name}'s onboarding (most RWA protocols ask for KYC), then mint or buy ${cap} of its tokenized asset and hold it; the asset's yield accrues while you wait. Cost: ${cap}; the KYC is free. Time: 20 to 40 minutes.`;
  if (c.includes('insurance')) return `Buy ${cap} of cover from ${name} on ${chain} for a position you already hold elsewhere, and renew it once before the window closes. Cost: the cover's premium, usually 2% to 10% of ${cap} a year. Time: 15 minutes.`;
  if (c.includes('payment')) return `Fund ${cap} through ${name} and make five small transfers a week with it; a payments protocol counts volume, not balances. Cost: ${cap} and network fees. Time: 10 minutes a week.`;
  if (c.includes('stablecoin') || c.includes('stable')) return `Mint or deposit ${cap} of the stable asset through ${name} on ${chain} and keep it in use (lent or swapped), not idle in the wallet. ${cost} Time: 10 minutes.`;
  if (c.includes('governance')) return `Delegate or lock ${cap} worth of the governance asset ${name} works with and vote on every live proposal; a governance-incentive program pays the voters it can see. ${cost} Time: 15 minutes, then 5 minutes per proposal.`;
  if (c === 'chain') return `Bridge ${cap} to ${chain}, the chain ${name} runs, and use two of its native applications every week; a chain's drop rewards activity across its apps, not a parked balance. ${cost} Time: 30 minutes a week.`;
  if (c.includes('prediction')) return `Fund ${cap} and place one small market position on ${name} each week, settling it before the next. ${cost} Time: 15 minutes a week.`;
  if (c.includes('privacy')) return `Shield ${cap} through ${name} and keep it shielded for the hold period, then make one unshielded transfer before the window closes so both directions are on record. ${cost} Time: 15 minutes.`;
  if (c.includes('nft')) return `Buy or list one NFT on ${name} with a budget of ${cap}, and make a second small trade during the hold period. ${cost} Time: 15 minutes.`;
  if (c.includes('launchpad')) return `Commit ${cap} to one launch on ${name} and hold what it allocates until the hold period ends. ${cost} Time: 20 minutes.`;
  if (c.includes('ai')) return `Spend ${cap} on ${name}'s agent or compute service over the hold period, in several small payments rather than one. Cost: ${cap}. Time: 20 minutes.`;
  if (c.includes('otc')) return `Place one quote of ${cap} on ${name}'s OTC market and settle it; a settled quote is the qualifying action. ${cost} Time: 15 minutes.`;
  return `Deposit ${cap} of a major stablecoin into ${name} on ${chain} and keep the position open for the hold period. ${cost} Time: 15 minutes.`;
}

/** The step a plan must fit in: the gate's 20 to 600 characters once trimmed. */
const STEP_MAX = 600;

/** A step within the gate's length: never padded, cut only on a word boundary if a name ran long. */
function step(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= STEP_MAX) return trimmed;
  const cut = trimmed.slice(0, STEP_MAX - 1);
  return `${cut.slice(0, cut.lastIndexOf(' '))}.`;
}

/**
 * A protocol's farm plan: eight steps, each an action with what it costs and how long it takes, derived
 * from the protocol's category, chains, TVL and age.
 */
export function farmPlan(row: Omit<BoardRow, 'rank' | 'farm_steps'>): string[] {
  const chain = row.chains.length > 0 ? row.chains[0]! : 'its main chain';
  const profile = chainProfile(chain);
  const capital = capitalFor(row.tvl_usd);
  const hold = holdDaysFor(row.age_days);
  const cap = usd(capital);
  // A stable-native chain pays gas in the asset the farmer already holds, so there is nothing to swap.
  const gasStep =
    profile.native === 'USDC'
      ? `Keep about $25 of the USDC unspent, because on ${chain} USDC itself pays gas (${profile.gas}), so every later step can pay its fee. Cost: nothing beyond the $25 kept for fees. Time: 1 minute.`
      : `Swap about $25 of it for ${profile.native}, the token that pays gas on ${chain}, so every later step can pay its fee (${profile.gas}). Cost: about $1 of swap fee. Time: 2 minutes.`;
  return [
    step(`Set up a fresh wallet for this farm only: ${profile.wallet} on ${chain}. Keep the seed phrase offline and never reuse the wallet you farm other protocols with, so one drop never tangles with another. Cost: nothing. Time: 10 minutes.`),
    step(`Fund it with ${cap} plus gas money: buy USDC or USDT on an exchange you already use and withdraw to the new wallet. Cost: ${cap} of capital plus the exchange's withdrawal fee (usually $1 to $5). Time: 15 to 60 minutes, depending on the exchange.`),
    step(gasStep),
    step(primaryAction(row.category, row.name, chain, capital, profile.gas)),
    step(`Keep the account active every week: repeat one qualifying action (a deposit, a borrow, a swap, a vote or a re-deposit) rather than parking the funds once. Cost: ${profile.weekly}. Time: 10 minutes a week.`),
    step(`Hold the position for at least ${hold} days so the activity lands in more than one monthly snapshot: a protocol measures its users over time, and a position opened and closed within a week is usually invisible to it. Cost: the ${cap} stays in the position, under the protocol's own risk. Time: ${hold} days.`),
    step(`Every fortnight, check ${row.name}'s own docs and rewards page for a points, quest or testnet program and complete what it lists. Claim only from links the official site publishes, and never pay to claim. Cost: nothing. Time: 15 minutes a fortnight.`),
    step(`When the window ends or a token launches, unwind in reverse order (close the position, swap the gas token back, withdraw to the exchange) and record the wallet address, dates and transaction hashes in a farm log so the position can be repeated or disputed. Cost: ${profile.gas}. Time: 20 minutes.`),
  ];
}
