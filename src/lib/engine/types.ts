/**
 * Monopoly Voice — Engine types.
 * Spec: §3.12 (turn FSM), §6 (data model projections).
 * The engine is pure: no framework, no I/O. applyAction is the only mutation
 * entry point and it appends to the ledger before returning.
 */

import type { Group } from './catalog';

/** FSM states (spec §3.12). */
export type FSMState =
  | 'LOBBY'
  | 'TURN_START'
  | 'JAIL_CHOICE'
  | 'PRE_ROLL'
  | 'MOVE_RESOLVE'
  | 'LANDING_BUY'
  | 'LANDING_CARD'
  | 'LANDING_TAX'
  | 'LANDING_RENT'
  | 'LANDING_CORNER'
  | 'AUCTION'
  | 'POST_MOVE_ASSETS'
  | 'TURN_END'
  | 'BANKRUPTCY_RESOLVE'
  | 'GAME_OVER';

export interface HouseRules {
  freeParkingPot: boolean;
  doubleGo: boolean;
  noAuctions: boolean;
}

export interface JailState {
  inJail: boolean;
  /** doubles attempts remaining while in jail (3) */
  attemptsLeft: number;
}

export interface Player {
  id: number;
  name: string;
  token: string;          // secret per-player auth token (prototype identity)
  seat: number;           // 0..5
  cash: number;
  position: number;       // 0..39
  jail: JailState;
  goojfCards: number;     // Get Out of Jail Free count
  connected: boolean;
  bankrupt: boolean;
  color: string;          // token color
}

export interface PropertyState {
  ownerId: number | null;
  /** 0–4 houses, 5 = hotel */
  houses: number;
  mortgaged: boolean;
}

export interface LedgerEntry {
  seq: number;
  /** where the money went: 'bank' | 'pot' | receiving player id */
  counterparty?: 'bank' | 'pot' | number;
  kind:
    | 'start' | 'pass-go' | 'salary' | 'buy' | 'rent' | 'tax' | 'card'
    | 'build' | 'sell-house' | 'mortgage' | 'redeem' | 'auction-win'
    | 'trade' | 'jail-fine' | 'goojf-used' | 'bankrupt' | 'pot-collect'
    | 'pot-deposit' | 'error';
  playerId?: number;
  toPlayerId?: number;
  spaceId?: number;
  amount?: number;
  note?: string;
  at: number;
}

export interface LogEntry {
  seq: number;
  text: string;
  at: number;
}

export interface AuctionBid {
  playerId: number;
  amount: number;
  at: number;
}

export interface AuctionState {
  spaceId: number;
  bids: AuctionBid[];
  /** highest current bid (0 = none) */
  highBid: number;
  highBidderId: number | null;
  /** players who have passed (cannot re-enter per classic open-bid; we allow re-entry
     until close for simplicity — open ascending) */
  startedAt: number;
  lastBidAt: number;
}

export interface TradeItem {
  /** deeds offered by this side */
  spaceIds: number[];
  cash: number;
  goojfCards: number;
}

export interface TradeOffer {
  id: string;
  fromPlayerId: number;
  toPlayerId: number;
  give: TradeItem;   // from -> to
  ask: TradeItem;    // to -> from
  status: 'pending' | 'accepted' | 'declined' | 'expired';
  expiresAt: number;
  createdAt: number;
}

export interface PendingCard {
  deck: 'chance' | 'chest';
  cardId: string;
  text: string;
}

export interface GameState {
  seq: number;
  phase: 'LOBBY' | 'IN_PROGRESS' | 'FINISHED';
  fsm: FSMState;
  houseRules: HouseRules;
  hostPlayerId: number | null;
  players: Player[];
  turnPlayerId: number | null;
  properties: Record<number, PropertyState>;
  bank: { houses: number; hotels: number };
  freeParkingPot: number;
  chanceDeck: string[];    // card ids, draw from front
  chestDeck: string[];
  discardChance: string[];
  discardChest: string[];
  dice: { die1: number; die2: number } | null;
  lastRollTotal: number | null;
  doublesCount: number;
  pendingBuy: { spaceId: number } | null;
  pendingCard: PendingCard | null;
  auction: AuctionState | null;
  trades: TradeOffer[];
  ledger: LedgerEntry[];
  log: LogEntry[];
  winnerPlayerId: number | null;
  turnStartedAt: number | null;
  turnDeadline: number | null;
  createdAt: number;
  // ---- internal (stripped from public projection) ----
  /** open debt during BANKRUPTCY_RESOLVE */
  pendingDebt?: { amount: number; creditorId: number | null; resume: FSMState } | null;
  /** queued deeds to auction after a bank-creditor bankruptcy */
  auctionQueue?: number[];
  /** injectable dice roller for tests + simulator */
  _roller?: () => [number, number];
}

// ---------------------------------------------------------------------------
// Actions — the client -> server contract (spec Table 4, turn:action).
// ---------------------------------------------------------------------------

export type GameAction =
  | { type: 'startGame'; playerId: number; token: string }
  | { type: 'roll'; playerId: number; token: string; actionId: string }
  | { type: 'buy'; playerId: number; token: string; actionId: string }
  | { type: 'decline'; playerId: number; token: string; actionId: string }
  | { type: 'build'; playerId: number; token: string; actionId: string; spaceId: number }
  | { type: 'sellHouse'; playerId: number; token: string; actionId: string; spaceId: number }
  | { type: 'mortgage'; playerId: number; token: string; actionId: string; spaceId: number }
  | { type: 'redeem'; playerId: number; token: string; actionId: string; spaceId: number }
  | { type: 'payJailFine'; playerId: number; token: string; actionId: string }
  | { type: 'useGOOJF'; playerId: number; token: string; actionId: string }
  | { type: 'endTurn'; playerId: number; token: string; actionId: string }
  | { type: 'bid'; playerId: number; token: string; actionId: string; amount: number }
  | { type: 'passBid'; playerId: number; token: string; actionId: string }
  | { type: 'proposeTrade'; playerId: number; token: string; actionId: string; toPlayerId: number; give: TradeItem; ask: TradeItem }
  | { type: 'respondTrade'; playerId: number; token: string; actionId: string; offerId: string; accept: boolean }
  | { type: 'declareBankruptcy'; playerId: number; token: string; actionId: string }
  | { type: 'timeoutRoll' }                                   // server timer: auto-roll
  | { type: 'timeoutDecline' }                                // server timer: auto-decline buy
  | { type: 'timeoutAuction' }                                // server timer: close auction
  | { type: 'timeoutTrade'; offerId: string };                // server timer: expire trade

export interface ActionResult {
  ok: boolean;
  error?: { code: string; message: string };
}

export const PLAYER_COLORS = [
  '#194AFF', // keplar blue
  '#F59E0B', // the liluts seed (amber)
  '#33C481', // emerald
  '#2CC7F4', // cyan
  '#E5243B', // sdg red
  '#FD6925', // sdg orange
];

export const TURN_WINDOW_MS = 45_000;
export const AUCTION_WINDOW_MS = 15_000;
export const TRADE_WINDOW_MS = 60_000;

export type { Group };
