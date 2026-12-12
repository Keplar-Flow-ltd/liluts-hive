/**
 * Monopoly Voice — Authoritative Rules Engine.
 * Spec: §3 (rulebook), §3.12 (turn FSM), §4.4 (engine service).
 *
 * Pure TypeScript: no framework, no I/O. The room manager calls applyAction;
 * illegal actions never mutate the ledger and return a typed error.
 * Every money movement appends to the ledger before returning (§4.5).
 */

import {
  BOARD, GROUPS, RAILROAD_IDS, UTILITY_IDS, CHANCE_CARDS, CHEST_CARDS,
  BANK_HOUSES, BANK_HOTELS, STARTING_CASH, JAIL_FINE, GO_SALARY, SALARY_DOUBLE,
  railroadRent, utilityMultiplier,
  type SpaceData, type StreetData, type Card, type CardEffect, type Group,
} from './catalog';
import {
  PLAYER_COLORS, TURN_WINDOW_MS, AUCTION_WINDOW_MS, TRADE_WINDOW_MS,
  type GameState, type Player, type GameAction, type ActionResult,
  type FSMState, type HouseRules, type TradeItem, type PropertyState,
  type LedgerEntry, type LogEntry,
} from './types';

// ---------------------------------------------------------------------------
// RNG (injectable for tests + simulator)
// ---------------------------------------------------------------------------

export type DiceRoller = () => [number, number];
export const cryptoDice: DiceRoller = () => {
  const r = (n: number) => Math.floor(Math.random() * n);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const buf = new Uint32Array(2);
    globalThis.crypto.getRandomValues(buf);
    return [1 + (buf[0] % 6), 1 + (buf[1] % 6)];
  }
  return [1 + r(6), 1 + r(6)];
};

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

export function emptyProperties(): Record<number, PropertyState> {
  const props: Record<number, PropertyState> = {};
  for (const s of BOARD) {
    if (s.type === 'street' || s.type === 'railroad' || s.type === 'utility') {
      props[s.id] = { ownerId: null, houses: 0, mortgaged: false };
    }
  }
  return props;
}

export function createGame(houseRules: HouseRules, hostName: string, hostToken: string): GameState {
  const host: Player = {
    id: 1, name: hostName, token: hostToken, seat: 0, cash: STARTING_CASH,
    position: 0, jail: { inJail: false, attemptsLeft: 0 }, goojfCards: 0,
    connected: true, bankrupt: false, color: PLAYER_COLORS[0],
  };
  const now = Date.now();
  return {
    seq: 0,
    phase: 'LOBBY',
    fsm: 'LOBBY',
    houseRules,
    hostPlayerId: host.id,
    players: [host],
    turnPlayerId: null,
    properties: emptyProperties(),
    bank: { houses: BANK_HOUSES, hotels: BANK_HOTELS },
    freeParkingPot: 0,
    chanceDeck: shuffled(CHANCE_CARDS.map((c) => c.id)),
    chestDeck: shuffled(CHEST_CARDS.map((c) => c.id)),
    discardChance: [],
    discardChest: [],
    dice: null,
    lastRollTotal: null,
    doublesCount: 0,
    pendingBuy: null,
    pendingCard: null,
    auction: null,
    trades: [],
    ledger: [{ seq: 1, kind: 'start', note: 'Table created', at: now }],
    log: [],
    winnerPlayerId: null,
    turnStartedAt: null,
    turnDeadline: null,
    createdAt: now,
  };
}

export function joinGame(state: GameState, name: string, token: string): { ok: boolean; error?: string; playerId?: number } {
  if (state.phase !== 'LOBBY') return { ok: false, error: 'Game already started' };
  if (state.players.length >= 6) return { ok: false, error: 'Table is full (6 seats)' };
  // reconnect: same token resumes the seat
  const existing = state.players.find((p) => p.token === token);
  if (existing) {
    existing.connected = true;
    if (name) existing.name = name;
    return { ok: true, playerId: existing.id };
  }
  const id = Math.max(...state.players.map((p) => p.id)) + 1;
  const seat = state.players.length;
  const player: Player = {
    id, name: name || `Player ${seat + 1}`, token, seat, cash: STARTING_CASH,
    position: 0, jail: { inJail: false, attemptsLeft: 0 }, goojfCards: 0,
    connected: true, bankrupt: false, color: PLAYER_COLORS[seat],
  };
  state.players.push(player);
  log(state, `${player.name} took seat ${seat + 1}`);
  return { ok: true, playerId: id };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function P(state: GameState, id: number): Player {
  const p = state.players.find((x) => x.id === id);
  if (!p) throw new Error(`unknown player ${id}`);
  return p;
}

function space(id: number): SpaceData {
  const s = BOARD[id];
  if (!s) throw new Error(`unknown space ${id}`);
  return s;
}

function priceOf(s: SpaceData): number {
  return (s as { price?: number }).price ?? 0;
}

function ledger(state: GameState, entry: Partial<LedgerEntry> & { kind: LedgerEntry['kind'] }) {
  state.seq += 1;
  state.ledger.push({
    seq: state.seq, at: Date.now(), ...entry,
  } as LedgerEntry);
}

function log(state: GameState, text: string) {
  state.seq += 1;
  state.log.push({ seq: state.seq, text, at: Date.now() });
  if (state.log.length > 120) state.log.splice(0, state.log.length - 120);
}

function auth(state: GameState, playerId: number, token: string): ActionResult | null {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return { ok: false, error: { code: 'UNKNOWN_PLAYER', message: 'Player not found' } };
  if (p.token !== token) return { ok: false, error: { code: 'AUTH', message: 'Invalid player token' } };
  return null;
}

function err(code: string, message: string): ActionResult {
  return { ok: false, error: { code, message } };
}

function ownsGroup(state: GameState, playerId: number, group: Group): boolean {
  return GROUPS[group].every((sid) => state.properties[sid].ownerId === playerId);
}

function countOwned(state: GameState, playerId: number, ids: number[]): number {
  return ids.filter((sid) => state.properties[sid].ownerId === playerId).length;
}

function solventPlayers(state: GameState): Player[] {
  return state.players.filter((p) => !p.bankrupt);
}

function streetRentFor(state: GameState, street: StreetData, owner: Player): number {
  const prop = state.properties[street.id];
  if (prop.houses > 0) return street.rents[prop.houses];
  // doubled site rent on complete unmortgaged group with no houses
  if (ownsGroup(state, owner.id, street.group) &&
      GROUPS[street.group].every((sid) => !state.properties[sid].mortgaged)) {
    return street.rents[0] * 2;
  }
  return street.rents[0];
}

/** Money movement. Returns false if debt opened (only current player can open). */
function charge(state: GameState, playerId: number, amount: number, creditorId: number | null, kind: LedgerEntry['kind'], spaceId?: number, note?: string): boolean {
  const payer = P(state, playerId);
  if (payer.cash >= amount) {
    payer.cash -= amount;
    let counterparty: 'bank' | 'pot' | number;
    if (creditorId !== null) {
      P(state, creditorId).cash += amount;
      counterparty = creditorId;
    } else if (state.houseRules.freeParkingPot) {
      state.freeParkingPot += amount;
      counterparty = 'pot';
    } else {
      counterparty = 'bank';
    }
    ledger(state, { kind, playerId, toPlayerId: creditorId ?? undefined, counterparty, spaceId, amount: -amount, note });
    return true;
  }
  // open debt window (spec §3.9: liquidate or go bankrupt)
  state.pendingDebt = { amount, creditorId, resume: 'POST_MOVE_ASSETS' };
  state.fsm = 'BANKRUPTCY_RESOLVE';
  ledger(state, { kind, playerId, toPlayerId: creditorId ?? undefined, spaceId, note: `DEBT OPENED: owes $${amount}` });
  return false;
}

function credit(state: GameState, playerId: number, amount: number, kind: LedgerEntry['kind'], note?: string) {
  P(state, playerId).cash += amount;
  const counterparty: 'bank' | 'pot' = kind === 'pot-collect' ? 'pot' : 'bank';
  ledger(state, { kind, playerId, counterparty, amount, note });
}

function salaryFor(state: GameState): number {
  return state.houseRules.doubleGo ? SALARY_DOUBLE : GO_SALARY;
}

function goToJail(state: GameState, playerId: number) {
  const p = P(state, playerId);
  p.position = 10;
  p.jail = { inJail: true, attemptsLeft: 3 };
  state.doublesCount = 0;
  log(state, `${p.name} was sent to Jail`);
}

function beginTurn(state: GameState) {
  if (state.phase !== 'IN_PROGRESS') return;
  const solvent = solventPlayers(state);
  if (solvent.length <= 1) { endGame(state); return; }
  // advance to next solvent player after current
  let idx = 0;
  if (state.turnPlayerId !== null) {
    const order = state.players.slice().sort((a, b) => a.seat - b.seat);
    const curIdx = order.findIndex((p) => p.id === state.turnPlayerId);
    for (let step = 1; step <= order.length; step++) {
      const cand = order[(curIdx + step) % order.length];
      if (!cand.bankrupt) { idx = state.players.indexOf(cand); break; }
    }
  }
  const p = state.players[idx];
  state.turnPlayerId = p.id;
  state.doublesCount = 0;
  state.dice = null;
  state.lastRollTotal = null;
  state.pendingBuy = null;
  state.pendingCard = null;
  state.fsm = p.jail.inJail ? 'JAIL_CHOICE' : 'PRE_ROLL';
  state.turnStartedAt = Date.now();
  state.turnDeadline = Date.now() + TURN_WINDOW_MS;
  log(state, `— ${p.name}'s turn —`);
}

function endTurn(state: GameState) {
  // cancel pending trades addressed to/from anyone? keep trades alive (spec: any player, any time)
  const current = state.turnPlayerId;
  if (current !== null && P(state, current).jail.inJail) {
    // staying in jail: turn passes
    beginTurn(state);
    return;
  }
  // doubles → roll again (spec §3.3), unless turn was ended from jail-leave move
  if (state.doublesCount > 0 && state.dice) {
    const p = P(state, current!);
    state.fsm = 'PRE_ROLL';
    state.turnDeadline = Date.now() + TURN_WINDOW_MS;
    log(state, `${p.name} rolled doubles — rolls again`);
    return;
  }
  beginTurn(state);
}

function endGame(state: GameState) {
  state.phase = 'FINISHED';
  state.fsm = 'GAME_OVER';
  const solvent = solventPlayers(state);
  state.winnerPlayerId = solvent.length === 1 ? solvent[0].id : null;
  state.turnDeadline = null;
  if (state.winnerPlayerId !== null) {
    log(state, `🏆 ${P(state, state.winnerPlayerId).name} wins the game!`);
  } else {
    log(state, 'Game ended with no solvent players.');
  }
}

function checkGameOver(state: GameState): boolean {
  if (solventPlayers(state).length <= 1) { endGame(state); return true; }
  return false;
}

// ---------------------------------------------------------------------------
// Movement + landing
// ---------------------------------------------------------------------------

function advanceTo(state: GameState, playerId: number, target: number, collectGo: boolean) {
  const p = P(state, playerId);
  if (collectGo && target < p.position) {
    credit(state, playerId, salaryFor(state), 'pass-go');
    log(state, `${p.name} passed LAUNCH and collected $${salaryFor(state)}`);
  }
  p.position = target;
}

function moveByDice(state: GameState, playerId: number, total: number) {
  const p = P(state, playerId);
  const from = p.position;
  const to = (from + total) % 40;
  if (to < from) { // wrapped past LAUNCH
    credit(state, playerId, salaryFor(state), 'pass-go');
    log(state, `${p.name} passed LAUNCH and collected $${salaryFor(state)}`);
  }
  p.position = to;
}

function drawCard(state: GameState, deck: 'chance' | 'chest'): Card {
  const queue = deck === 'chance' ? state.chanceDeck : state.chestDeck;
  const discard = deck === 'chance' ? state.discardChance : state.discardChest;
  if (queue.length === 0) {
    const source = deck === 'chance' ? state.discardChance : state.discardChest;
    const reshuffled = shuffled(source.splice(0));
    queue.push(...reshuffled);
  }
  const cardId = queue.shift()!;
  const card = (deck === 'chance' ? CHANCE_CARDS : CHEST_CARDS).find((c) => c.id === cardId)!;
  discard.push(cardId);
  return card;
}

/** Resolve landing on the player's current position. Sets fsm appropriately. */
function resolveLanding(state: GameState, playerId: number) {
  const p = P(state, playerId);
  const s = space(p.position);

  switch (s.type) {
    case 'go':
    case 'jail':
      state.fsm = 'POST_MOVE_ASSETS';
      return;
    case 'freeParking': {
      if (state.houseRules.freeParkingPot && state.freeParkingPot > 0) {
        const pot = state.freeParkingPot;
        state.freeParkingPot = 0;
        credit(state, playerId, pot, 'pot-collect');
        log(state, `${p.name} landed on Free Perch and collected the $${pot} pot`);
      } else {
        log(state, `${p.name} landed on Free Perch`);
      }
      state.fsm = 'POST_MOVE_ASSETS';
      return;
    }
    case 'goToJail':
      goToJail(state, playerId);
      // turn ends immediately
      state.turnPlayerId = playerId;
      beginTurn(state);
      return;
    case 'tax': {
      const amount = s.amount ?? 0;
      log(state, `${p.name} landed on ${s.name} — owes $${amount}`);
      const paid = charge(state, playerId, amount, null, 'tax', s.id);
      if (paid) state.fsm = 'POST_MOVE_ASSETS';
      // else fsm stays BANKRUPTCY_RESOLVE; resume handled by settleDebt
      return;
    }
    case 'chance':
    case 'chest': {
      state.fsm = 'LANDING_CARD';
      const card = drawCard(state, s.type === 'chance' ? 'chance' : 'chest');
      state.pendingCard = { deck: s.type === 'chance' ? 'chance' : 'chest', cardId: card.id, text: card.text };
      log(state, `${p.name} drew: ${card.text}`);
      resolveCardEffect(state, playerId, card.effect, card.text);
      return;
    }
    case 'street':
    case 'railroad':
    case 'utility': {
      const prop = state.properties[s.id];
      if (prop.ownerId === null) {
        state.pendingBuy = { spaceId: s.id };
        state.fsm = 'LANDING_BUY';
        return;
      }
      if (prop.ownerId === playerId) { state.fsm = 'POST_MOVE_ASSETS'; return; }
      if (prop.mortgaged) {
        log(state, `${p.name} landed on ${s.name} — mortgaged, no rent`);
        state.fsm = 'POST_MOVE_ASSETS';
        return;
      }
      // rent owed
      const owner = P(state, prop.ownerId);
      let rent = 0;
      if (s.type === 'street') rent = streetRentFor(state, s, owner);
      else if (s.type === 'railroad') rent = railroadRent(countOwned(state, owner.id, RAILROAD_IDS));
      else rent = utilityMultiplier(countOwned(state, owner.id, UTILITY_IDS)) * (state.lastRollTotal ?? 7);
      log(state, `${p.name} owes ${owner.name} $${rent} rent for ${s.name}`);
      const paid = charge(state, playerId, rent, owner.id, 'rent', s.id);
      if (paid) state.fsm = 'POST_MOVE_ASSETS';
      return;
    }
  }
}

function resolveCardEffect(state: GameState, playerId: number, effect: CardEffect, text: string) {
  const p = P(state, playerId);
  switch (effect.kind) {
    case 'advanceTo': {
      advanceTo(state, playerId, effect.spaceId, effect.collectGo === true);
      state.pendingCard = null;
      log(state, `${p.name} advances to ${space(effect.spaceId).name}`);
      resolveLanding(state, playerId);
      return;
    }
    case 'nearestUtility': {
      const target = p.position < 12 || p.position >= 28 ? 12 : 28;
      advanceTo(state, playerId, target, true);
      state.pendingCard = null;
      log(state, `${p.name} advances to ${space(target).name}`);
      // if owned: pay 10x a fresh roll (classic); use last roll as the roll
      const prop = state.properties[target];
      if (prop.ownerId !== null && prop.ownerId !== playerId && !prop.mortgaged) {
        const roll = rollDiceNow(state);
        const rent = 10 * roll;
        log(state, `${p.name} pays 10× roll ($${roll}) = $${rent} to ${P(state, prop.ownerId).name}`);
        const paid = charge(state, playerId, rent, prop.ownerId, 'rent', target, 'card: utility 10x');
        if (paid) state.fsm = 'POST_MOVE_ASSETS';
      } else {
        resolveLanding(state, playerId);
      }
      return;
    }
    case 'nearestRailroad': {
      let target = 5;
      if (p.position >= 35 || p.position < 5) target = 5;
      else if (p.position < 15) target = 15;
      else if (p.position < 25) target = 25;
      else target = 35;
      advanceTo(state, playerId, target, true);
      state.pendingCard = null;
      log(state, `${p.name} advances to ${space(target).name}`);
      const prop = state.properties[target];
      if (prop.ownerId !== null && prop.ownerId !== playerId && !prop.mortgaged) {
        const owner = P(state, prop.ownerId);
        const rent = railroadRent(countOwned(state, owner.id, RAILROAD_IDS)) * 2;
        log(state, `${p.name} pays double railroad rent $${rent} to ${owner.name}`);
        const paid = charge(state, playerId, rent, owner.id, 'rent', target, 'card: railroad 2x');
        if (paid) state.fsm = 'POST_MOVE_ASSETS';
      } else {
        resolveLanding(state, playerId);
      }
      return;
    }
    case 'goBack': {
      p.position = (p.position - effect.spaces + 40) % 40;
      state.pendingCard = null;
      resolveLanding(state, playerId);
      return;
    }
    case 'goToJail': {
      state.pendingCard = null;
      goToJail(state, playerId);
      beginTurn(state);
      return;
    }
    case 'money': {
      if (effect.amount >= 0) {
        credit(state, playerId, effect.amount, 'card', text);
        state.fsm = 'POST_MOVE_ASSETS';
      } else {
        const paid = charge(state, playerId, -effect.amount, null, 'card', undefined, text);
        if (paid) state.fsm = 'POST_MOVE_ASSETS';
      }
      return;
    }
    case 'collectFromEach': {
      state.fsm = 'POST_MOVE_ASSETS';
      for (const other of solventPlayers(state)) {
        if (other.id === playerId) continue;
        if (other.cash >= effect.amount) {
          other.cash -= effect.amount;
          p.cash += effect.amount;
          ledger(state, { kind: 'card', playerId: other.id, toPlayerId: playerId, amount: effect.amount, note: text });
        } else {
          // other can't pay: they owe the current player; simplify — pay what they have and open their debt
          // (prototype simplification: pay what they have)
          const part = other.cash;
          other.cash = 0;
          p.cash += part;
          ledger(state, { kind: 'card', playerId: other.id, toPlayerId: playerId, amount: part, note: `${text} (partial)` });
          log(state, `${other.name} could only pay $${part} of $${effect.amount}`);
        }
      }
      return;
    }
    case 'payEach': {
      for (const other of solventPlayers(state)) {
        if (other.id === playerId) continue;
        if (p.cash >= effect.amount) {
          p.cash -= effect.amount;
          other.cash += effect.amount;
          ledger(state, { kind: 'card', playerId, toPlayerId: other.id, amount: -effect.amount, note: text });
        } else {
          state.pendingDebt = { amount: effect.amount, creditorId: other.id, resume: 'POST_MOVE_ASSETS' };
          state.fsm = 'BANKRUPTCY_RESOLVE';
          ledger(state, { kind: 'card', playerId, note: `DEBT OPENED: owes $${effect.amount} to ${other.name}` });
          return;
        }
      }
      state.fsm = 'POST_MOVE_ASSETS';
      return;
    }
    case 'repairs': {
      let houses = 0, hotels = 0;
      for (const [, prop] of Object.entries(state.properties)) {
        if (prop.ownerId === playerId) {
          if (prop.houses > 0 && prop.houses < 5) houses += prop.houses;
          else if (prop.houses === 5) hotels += 1;
        }
      }
      const total = houses * effect.perHouse + hotels * effect.perHotel;
      if (total === 0) { state.fsm = 'POST_MOVE_ASSETS'; return; }
      log(state, `${p.name} pays repairs: ${houses} houses + ${hotels} hotels = $${total}`);
      const paid = charge(state, playerId, total, null, 'card', undefined, text);
      if (paid) state.fsm = 'POST_MOVE_ASSETS';
      return;
    }
    case 'goojf': {
      p.goojfCards += 1;
      ledger(state, { kind: 'card', playerId, note: 'Get Out of Jail Free' });
      state.fsm = 'POST_MOVE_ASSETS';
      return;
    }
  }
}

function rollDiceNow(state: GameState): number {
  const [die1, die2] = state._roller ? state._roller() : cryptoDice();
  state.dice = { die1, die2 };
  state.lastRollTotal = die1 + die2;
  return die1 + die2;
}

// ---------------------------------------------------------------------------
// Auctions
// ---------------------------------------------------------------------------

function startAuction(state: GameState, spaceId: number, queue: number[] = []) {
  state.auction = {
    spaceId, bids: [], highBid: 0, highBidderId: null,
    startedAt: Date.now(), lastBidAt: Date.now(),
  };
  state.auctionQueue = queue;
  state.fsm = 'AUCTION';
  log(state, `🔨 Auction opened for ${space(spaceId).name} — starting at $1`);
}

function closeAuction(state: GameState) {
  const auction = state.auction;
  if (!auction) return;
  const s = space(auction.spaceId);
  if (auction.highBidderId !== null && auction.highBid > 0) {
    const winner = P(state, auction.highBidderId);
    winner.cash -= auction.highBid;
    state.properties[auction.spaceId].ownerId = winner.id;
    ledger(state, { kind: 'auction-win', playerId: winner.id, counterparty: 'bank', spaceId: auction.spaceId, amount: -auction.highBid });
    log(state, `${winner.name} won ${s.name} at auction for $${auction.highBid}`);
  } else {
    log(state, `No bids — ${s.name} stays with the bank`);
  }
  state.auction = null;
  // continue bankruptcy auction queue if any
  const queue = state.auctionQueue ?? [];
  if (queue.length > 0) {
    const next = queue.shift()!;
    state.auctionQueue = queue;
    startAuction(state, next, queue);
    return;
  }
  state.auctionQueue = [];
  if (state.phase === 'FINISHED') return;
  if (checkGameOver(state)) return;
  // auction arose from a declined buy during current player's landing → resume their asset phase
  if (state.pendingDebt) { state.fsm = 'BANKRUPTCY_RESOLVE'; return; }
  if (state.turnPlayerId !== null && P(state, state.turnPlayerId).bankrupt) {
    // the turn player went bankrupt to the bank mid-auction-chain → advance to the next solvent player
    beginTurn(state);
    return;
  }
  state.fsm = 'POST_MOVE_ASSETS';
  if (state.turnPlayerId !== null) {
    // give the resuming player a fresh asset window
    state.turnDeadline = Date.now() + 20_000;
  }
}

// ---------------------------------------------------------------------------
// Bankruptcy
// ---------------------------------------------------------------------------

function liquidateAll(state: GameState, playerId: number): number {
  // greedy auto-liquidation: sell all buildings, then mortgage everything (prototype §3.11 autopilot)
  const p = P(state, playerId);
  let raised = 0;
  // sell buildings (repeat until none possible)
  let sold = true;
  while (sold) {
    sold = false;
    for (const [sidStr, prop] of Object.entries(state.properties)) {
      const sid = Number(sidStr);
      if (prop.ownerId !== playerId || prop.houses === 0) continue;
      const st = space(sid) as StreetData;
      const groupIds = GROUPS[st.group];
      const maxHouses = Math.max(...groupIds.map((g) => state.properties[g].houses));
      if (prop.houses !== maxHouses) continue;
      if (prop.houses === 5) {
        if (state.bank.houses < 4) continue;
        state.bank.houses -= 4;
        state.bank.hotels += 1;
        prop.houses = 0;
      } else {
        state.bank.houses += 1;
        prop.houses -= 1;
      }
      const refund = Math.floor(st.houseCost / 2);
      p.cash += refund;
      raised += refund;
      ledger(state, { kind: 'sell-house', playerId, counterparty: 'bank', spaceId: sid, amount: refund, note: 'bankruptcy liquidation' });
      sold = true;
    }
  }
  // mortgage everything unmortgaged
  for (const [sidStr, prop] of Object.entries(state.properties)) {
    const sid = Number(sidStr);
    if (prop.ownerId !== playerId || prop.mortgaged) continue;
    const st = space(sid);
    const value = Math.floor(priceOf(st) / 2);
    prop.mortgaged = true;
    p.cash += value;
    raised += value;
    ledger(state, { kind: 'mortgage', playerId, counterparty: 'bank', spaceId: sid, amount: value, note: 'bankruptcy liquidation' });
  }
  return raised;
}

function declareBankruptcy(state: GameState, playerId: number, creditorId: number | null) {
  const p = P(state, playerId);
  const wasCurrentTurn = state.turnPlayerId === playerId;

  // return remaining buildings to bank pool (no compensation)
  for (const [, prop] of Object.entries(state.properties)) {
    if (prop.ownerId !== playerId) continue;
    if (prop.houses > 0) {
      if (prop.houses === 5) { state.bank.hotels += 1; }
      else { state.bank.houses += prop.houses; }
      prop.houses = 0;
    }
  }

  if (creditorId !== null) {
    const creditor = P(state, creditorId);
    // transfer cash + deeds; creditor pays 10% fee on mortgaged deeds received (spec §3.9)
    let feeTotal = 0;
    for (const [sidStr, prop] of Object.entries(state.properties)) {
      if (prop.ownerId !== playerId) continue;
      const sid = Number(sidStr);
      prop.ownerId = creditorId;
      if (prop.mortgaged) {
        const st = space(sid);
        const fee = Math.ceil(priceOf(st) / 2 / 10);
        feeTotal += fee;
      }
    }
    creditor.cash += p.cash;
    ledger(state, { kind: 'bankrupt', playerId, toPlayerId: creditorId, counterparty: creditorId, amount: p.cash, note: 'assets transferred' });
    p.cash = 0;
    if (feeTotal > 0) {
      if (creditor.cash >= feeTotal) {
        creditor.cash -= feeTotal;
        if (state.houseRules.freeParkingPot) state.freeParkingPot += feeTotal;
        ledger(state, { kind: 'mortgage', playerId: creditorId, counterparty: state.houseRules.freeParkingPot ? 'pot' : 'bank', amount: -feeTotal, note: '10% transfer fees on received mortgaged deeds' });
      } else {
        // creditor also can't pay fees (deep edge): fees go unpaid, noted
        ledger(state, { kind: 'error', playerId: creditorId, note: `could not pay $${feeTotal} mortgage transfer fees` });
      }
    }
    creditor.goojfCards += p.goojfCards;
    p.goojfCards = 0;
    p.bankrupt = true;
    p.connected = false;
    state.pendingDebt = null;
    log(state, `${p.name} is bankrupt — assets transferred to ${creditor.name}`);
    if (checkGameOver(state)) return;
    if (wasCurrentTurn) beginTurn(state);
    else state.fsm = 'POST_MOVE_ASSETS';
    return;
  }
  // bank creditor: all deeds auctioned to remaining players (spec §3.9)
  const deedIds = Object.entries(state.properties)
    .filter(([, prop]) => prop.ownerId === playerId)
    .map(([sid]) => Number(sid));
  for (const sid of deedIds) state.properties[sid].ownerId = null;
  if (state.houseRules.freeParkingPot) state.freeParkingPot += p.cash;
  ledger(state, { kind: 'bankrupt', playerId, counterparty: state.houseRules.freeParkingPot ? 'pot' : 'bank', amount: -p.cash, note: 'bankrupt to the bank' });
  p.cash = 0;
  p.goojfCards = 0;
  p.bankrupt = true;
  p.connected = false;
  state.pendingDebt = null;
  log(state, `${p.name} is bankrupt to the bank — ${deedIds.length} deed(s) will be auctioned`);
  if (checkGameOver(state)) return;
  if (deedIds.length > 0 && solventPlayers(state).length > 1) {
    startAuction(state, deedIds[0], deedIds.slice(1));
    return;
  }
  if (wasCurrentTurn) beginTurn(state);
  else state.fsm = 'POST_MOVE_ASSETS';
}

// ---------------------------------------------------------------------------
// Settle debt after manual/auto liquidation
// ---------------------------------------------------------------------------

function settleDebtIfPossible(state: GameState) {
  const debt = state.pendingDebt;
  if (!debt) return;
  const debtor = state.turnPlayerId !== null ? P(state, state.turnPlayerId) : null;
  if (!debtor || debtor.bankrupt) { state.pendingDebt = null; return; }
  if (debtor.cash >= debt.amount) {
    debtor.cash -= debt.amount;
    if (debt.creditorId !== null) {
      P(state, debt.creditorId).cash += debt.amount;
    } else if (state.houseRules.freeParkingPot) {
      state.freeParkingPot += debt.amount;
    }
    const cp: 'bank' | 'pot' | number = debt.creditorId !== null ? debt.creditorId : (state.houseRules.freeParkingPot ? 'pot' : 'bank');
    ledger(state, { kind: 'rent', playerId: debtor.id, toPlayerId: debt.creditorId ?? undefined, counterparty: cp, amount: -debt.amount, note: 'debt settled' });
    log(state, `${debtor.name} settled the $${debt.amount} debt`);
    state.pendingDebt = null;
    state.fsm = debt.resume;
    // short asset window after settling
    if (state.phase === 'IN_PROGRESS') state.turnDeadline = Date.now() + 20_000;
    return;
  }
  // still short: stays in BANKRUPTCY_RESOLVE
}

// ---------------------------------------------------------------------------
// Asset actions availability + helpers
// ---------------------------------------------------------------------------

export function canBuildOn(state: GameState, playerId: number, spaceId: number): { ok: boolean; why?: string } {
  const s = space(spaceId);
  if (s.type !== 'street') return { ok: false, why: 'Not a street' };
  const prop = state.properties[spaceId];
  if (prop.ownerId !== playerId) return { ok: false, why: 'Not yours' };
  if (prop.mortgaged) return { ok: false, why: 'Mortgaged' };
  if (prop.houses >= 5) return { ok: false, why: 'Hotel already built' };
  if (!ownsGroup(state, playerId, s.group)) return { ok: false, why: 'You do not own the full color group' };
  if (GROUPS[s.group].some((sid) => state.properties[sid].mortgaged)) return { ok: false, why: 'A property in the group is mortgaged' };
  const minHouses = Math.min(...GROUPS[s.group].map((sid) => state.properties[sid].houses));
  if (prop.houses !== minHouses) return { ok: false, why: 'Must build evenly' };
  if (prop.houses === 4) {
    if (state.bank.hotels < 1) return { ok: false, why: 'No hotels left in the bank' };
  } else {
    if (state.bank.houses < 1) return { ok: false, why: 'No houses left in the bank' };
  }
  const cost = s.houseCost;
  if (P(state, playerId).cash < cost) return { ok: false, why: `Need $${cost}` };
  return { ok: true };
}

export function canSellHouseOn(state: GameState, playerId: number, spaceId: number): { ok: boolean; why?: string } {
  const s = space(spaceId);
  if (s.type !== 'street') return { ok: false, why: 'Not a street' };
  const prop = state.properties[spaceId];
  if (prop.ownerId !== playerId) return { ok: false, why: 'Not yours' };
  if (prop.houses === 0) return { ok: false, why: 'Nothing to sell' };
  const groupIds = GROUPS[s.group];
  const maxHouses = Math.max(...groupIds.map((sid) => state.properties[sid].houses));
  if (prop.houses !== maxHouses) return { ok: false, why: 'Must sell evenly' };
  if (prop.houses === 5 && state.bank.houses < 4) return { ok: false, why: 'Bank has fewer than 4 houses (hotel cannot be split)' };
  return { ok: true };
}

function assetWindow(state: GameState, playerId: number): boolean {
  // asset management allowed during own PRE_ROLL, POST_MOVE_ASSETS, BANKRUPTCY_RESOLVE, and in jail (JAIL_CHOICE)
  if (state.turnPlayerId !== playerId) return false;
  return state.fsm === 'PRE_ROLL' || state.fsm === 'POST_MOVE_ASSETS' || state.fsm === 'BANKRUPTCY_RESOLVE' || state.fsm === 'JAIL_CHOICE';
}

// ---------------------------------------------------------------------------
// MAIN: applyAction — the FSM validation authority (spec §3.12)
// ---------------------------------------------------------------------------

export function applyAction(state: GameState, action: GameAction): ActionResult {
  // Timer actions bypass auth (server-generated)
  switch (action.type) {
    case 'timeoutRoll': return timeoutRoll(state);
    case 'timeoutDecline': return timeoutDecline(state);
    case 'timeoutAuction': return timeoutAuction(state);
    case 'timeoutTrade': return timeoutTrade(state, action.offerId);
  }

  const authErr = auth(state, action.playerId, action.token);
  if (authErr) return authErr;
  const player = P(state, action.playerId);
  if (player.bankrupt) return err('BANKRUPT', 'You are bankrupt — spectating only');

  switch (action.type) {
    // ------------------------------------------------------------- lobby ---
    case 'startGame': {
      if (state.phase !== 'LOBBY') return err('PHASE', 'Game already started');
      if (state.hostPlayerId !== action.playerId) return err('HOST', 'Only the host can start the game');
      if (state.players.length < 2) return err('PLAYERS', 'Need at least 2 players');
      state.phase = 'IN_PROGRESS';
      state.players.forEach((p) => { p.cash = STARTING_CASH; });
      log(state, 'The hive awakens — classic rules' +
        (state.houseRules.freeParkingPot ? ' · Free Perch pot' : '') +
        (state.houseRules.doubleGo ? ' · Double LAUNCH salary' : '') +
        (state.houseRules.noAuctions ? ' · No auctions' : ''));
      ledger(state, { kind: 'start', note: `game started with ${state.players.length} players` });
      state.turnPlayerId = null;
      beginTurn(state);
      return { ok: true };
    }

    // ------------------------------------------------------------- turns ---
    case 'roll': {
      if (state.turnPlayerId !== action.playerId) return err('TURN', 'Not your turn');
      if (state.fsm === 'JAIL_CHOICE') return jailRoll(state);
      if (state.fsm !== 'PRE_ROLL') return err('FSM', `Cannot roll in state ${state.fsm}`);
      return doRoll(state);
    }
    case 'buy': {
      if (state.fsm !== 'LANDING_BUY' || !state.pendingBuy) return err('FSM', 'Nothing to buy');
      if (state.turnPlayerId !== action.playerId) return err('TURN', 'Not your turn');
      const sid = state.pendingBuy.spaceId;
      const s = space(sid);
      if (player.cash < priceOf(s)) return err('CASH', `Need $${priceOf(s)} — you have $${player.cash}`);
      player.cash -= priceOf(s);
      state.properties[sid].ownerId = action.playerId;
      ledger(state, { kind: 'buy', playerId: action.playerId, counterparty: 'bank', spaceId: sid, amount: -priceOf(s) });
      log(state, `${player.name} bought ${s.name} for $${priceOf(s)}`);
      state.pendingBuy = null;
      state.fsm = 'POST_MOVE_ASSETS';
      return { ok: true };
    }
    case 'decline': {
      if (state.fsm !== 'LANDING_BUY' || !state.pendingBuy) return err('FSM', 'Nothing to decline');
      if (state.turnPlayerId !== action.playerId) return err('TURN', 'Not your turn');
      const sid = state.pendingBuy.spaceId;
      const s = space(sid);
      state.pendingBuy = null;
      log(state, `${player.name} declined ${s.name} at $${priceOf(s)}`);
      if (state.houseRules.noAuctions) {
        log(state, `${s.name} stays with the bank (no-auction rule)`);
        state.fsm = 'POST_MOVE_ASSETS';
        return { ok: true };
      }
      startAuction(state, sid);
      return { ok: true };
    }
    case 'payJailFine': {
      if (state.fsm !== 'JAIL_CHOICE') return err('FSM', 'Not in the jail decision window');
      if (state.turnPlayerId !== action.playerId) return err('TURN', 'Not your turn');
      if (player.cash < JAIL_FINE) return err('CASH', 'Cannot afford the $50 fine');
      player.cash -= JAIL_FINE;
      if (state.houseRules.freeParkingPot) state.freeParkingPot += JAIL_FINE;
      ledger(state, { kind: 'jail-fine', playerId: action.playerId, counterparty: state.houseRules.freeParkingPot ? 'pot' : 'bank', amount: -JAIL_FINE });
      player.jail = { inJail: false, attemptsLeft: 0 };
      log(state, `${player.name} paid the $50 fine and left Jail`);
      state.fsm = 'PRE_ROLL';
      state.turnDeadline = Date.now() + TURN_WINDOW_MS;
      return { ok: true };
    }
    case 'useGOOJF': {
      if (state.fsm !== 'JAIL_CHOICE') return err('FSM', 'Not in the jail decision window');
      if (state.turnPlayerId !== action.playerId) return err('TURN', 'Not your turn');
      if (player.goojfCards < 1) return err('GOOJF', 'No Get Out of Jail Free card');
      player.goojfCards -= 1;
      ledger(state, { kind: 'goojf-used', playerId: action.playerId });
      player.jail = { inJail: false, attemptsLeft: 0 };
      log(state, `${player.name} used a Get Out of Jail Free card`);
      state.fsm = 'PRE_ROLL';
      state.turnDeadline = Date.now() + TURN_WINDOW_MS;
      return { ok: true };
    }
    case 'endTurn': {
      if (state.turnPlayerId !== action.playerId) return err('TURN', 'Not your turn');
      if (state.fsm !== 'POST_MOVE_ASSETS') return err('FSM', 'Turn cannot end yet');
      if (state.pendingDebt) return err('DEBT', 'Settle your debt first (sell, mortgage, or declare bankruptcy)');
      endTurn(state);
      return { ok: true };
    }

    // ----------------------------------------------------------- auction ---
    case 'bid': {
      if (state.fsm !== 'AUCTION' || !state.auction) return err('FSM', 'No auction running');
      if (action.amount < 1) return err('BID', 'Minimum bid is $1');
      if (action.amount <= state.auction.highBid) return err('BID', `Bid must exceed $${state.auction.highBid}`);
      if (action.amount > player.cash) return err('BID', 'Bid exceeds your cash (the bank does not extend credit)');
      state.auction.bids.push({ playerId: action.playerId, amount: action.amount, at: Date.now() });
      state.auction.highBid = action.amount;
      state.auction.highBidderId = action.playerId;
      state.auction.lastBidAt = Date.now();
      log(state, `${player.name} bids $${action.amount} for ${space(state.auction.spaceId).name}`);
      return { ok: true };
    }
    case 'passBid': {
      if (state.fsm !== 'AUCTION' || !state.auction) return err('FSM', 'No auction running');
      log(state, `${player.name} passes on ${space(state.auction.spaceId).name}`);
      return { ok: true };
    }

    // ------------------------------------------------------------ assets ---
    case 'build': {
      if (!assetWindow(state, action.playerId)) return err('FSM', 'Build during your own turn window');
      const check = canBuildOn(state, action.playerId, action.spaceId);
      if (!check.ok) return err('BUILD', check.why ?? 'Cannot build here');
      const s = space(action.spaceId) as StreetData;
      const prop = state.properties[action.spaceId];
      if (prop.houses === 4) {
        state.bank.hotels -= 1;
        state.bank.houses += 4;
        prop.houses = 5;
        log(state, `${player.name} built a hotel on ${s.name}`);
      } else {
        state.bank.houses -= 1;
        prop.houses += 1;
        log(state, `${player.name} built a house on ${s.name} (${prop.houses})`);
      }
      player.cash -= s.houseCost;
      ledger(state, { kind: 'build', playerId: action.playerId, counterparty: 'bank', spaceId: action.spaceId, amount: -s.houseCost });
      settleDebtIfPossible(state);
      return { ok: true };
    }
    case 'sellHouse': {
      if (!assetWindow(state, action.playerId)) return err('FSM', 'Sell during your own turn window');
      const check = canSellHouseOn(state, action.playerId, action.spaceId);
      if (!check.ok) return err('SELL', check.why ?? 'Cannot sell here');
      const s = space(action.spaceId) as StreetData;
      const prop = state.properties[action.spaceId];
      const refund = Math.floor(s.houseCost / 2);
      if (prop.houses === 5) {
        state.bank.houses -= 4;
        state.bank.hotels += 1;
        prop.houses = 0;
        log(state, `${player.name} sold the hotel on ${s.name} (+$${refund})`);
      } else {
        state.bank.houses += 1;
        prop.houses -= 1;
        log(state, `${player.name} sold a house on ${s.name} (+$${refund})`);
      }
      player.cash += refund;
      ledger(state, { kind: 'sell-house', playerId: action.playerId, counterparty: 'bank', spaceId: action.spaceId, amount: refund });
      settleDebtIfPossible(state);
      return { ok: true };
    }
    case 'mortgage': {
      if (!assetWindow(state, action.playerId)) return err('FSM', 'Mortgage during your own turn window');
      const prop = state.properties[action.spaceId];
      if (!prop || prop.ownerId !== action.playerId) return err('OWN', 'Not yours');
      if (prop.mortgaged) return err('MORTGAGE', 'Already mortgaged');
      if (prop.houses > 0) return err('MORTGAGE', 'Sell the buildings first');
      const value = Math.floor(priceOf(space(action.spaceId)) / 2);
      prop.mortgaged = true;
      player.cash += value;
      ledger(state, { kind: 'mortgage', playerId: action.playerId, counterparty: 'bank', spaceId: action.spaceId, amount: value });
      log(state, `${player.name} mortgaged ${space(action.spaceId).name} for $${value}`);
      settleDebtIfPossible(state);
      return { ok: true };
    }
    case 'redeem': {
      if (!assetWindow(state, action.playerId)) return err('FSM', 'Redeem during your own turn window');
      const prop = state.properties[action.spaceId];
      if (!prop || prop.ownerId !== action.playerId) return err('OWN', 'Not yours');
      if (!prop.mortgaged) return err('MORTGAGE', 'Not mortgaged');
      const principal = Math.floor(priceOf(space(action.spaceId)) / 2);
      const cost = Math.ceil(principal * 1.1);
      if (player.cash < cost) return err('CASH', `Redeeming costs $${cost} (principal + 10%)`);
      player.cash -= cost;
      if (state.houseRules.freeParkingPot) state.freeParkingPot += cost;
      prop.mortgaged = false;
      ledger(state, { kind: 'redeem', playerId: action.playerId, counterparty: state.houseRules.freeParkingPot ? 'pot' : 'bank', spaceId: action.spaceId, amount: -cost });
      log(state, `${player.name} lifted the mortgage on ${space(action.spaceId).name} for $${cost}`);
      return { ok: true };
    }

    // ------------------------------------------------------------- trade ---
    case 'proposeTrade': {
      if (state.phase !== 'IN_PROGRESS') return err('PHASE', 'No trading outside a running game');
      if (state.fsm === 'AUCTION') return err('FSM', 'No trading during an auction');
      // spec §3.7: any player may propose at any time; validated atomically
      const target = state.players.find((p) => p.id === action.toPlayerId);
      if (!target || target.bankrupt || target.id === action.playerId) return err('TRADE', 'Invalid trade partner');
      if (state.trades.some((t) => t.status === 'pending' && (t.fromPlayerId === action.playerId || t.toPlayerId === action.playerId))) {
        return err('TRADE', 'You already have a pending offer');
      }
      const v = validateTradeItems(state, action.playerId, action.give, action.ask, target.id);
      if (!v.ok) return err('TRADE', v.why!);
      const offer = {
        id: `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`,
        fromPlayerId: action.playerId, toPlayerId: action.toPlayerId,
        give: action.give, ask: action.ask,
        status: 'pending' as const,
        expiresAt: Date.now() + TRADE_WINDOW_MS,
        createdAt: Date.now(),
      };
      state.trades.push(offer);
      log(state, `${player.name} proposed a trade to ${target.name} (60s to respond)`);
      return { ok: true };
    }
    case 'respondTrade': {
      const offer = state.trades.find((t) => t.id === action.offerId && t.status === 'pending');
      if (!offer) return err('TRADE', 'No such pending offer');
      if (offer.toPlayerId !== action.playerId) return err('TRADE', 'Only the addressed player may respond');
      if (Date.now() > offer.expiresAt) { offer.status = 'expired'; return err('TRADE', 'Offer expired'); }
      if (!action.accept) {
        offer.status = 'declined';
        log(state, `${player.name} declined the trade`);
        return { ok: true };
      }
      // re-validate atomically (things may have changed)
      const from = P(state, offer.fromPlayerId);
      const v1 = validateTradeItems(state, offer.fromPlayerId, offer.give, offer.ask, action.playerId);
      if (!v1.ok) { offer.status = 'expired'; return err('TRADE', `Offer no longer valid: ${v1.why}`); }
      // recipient must afford 10% fees on received mortgaged deeds
      let feeTotal = 0;
      for (const sid of offer.give.spaceIds) {
        if (state.properties[sid].mortgaged) {
          feeTotal += Math.ceil(priceOf(space(sid)) / 2 / 10);
        }
      }
      if (feeTotal > 0 && player.cash + offer.give.cash < feeTotal) {
        return err('TRADE', `You need $${feeTotal} liquid for mortgage transfer fees`);
      }
      // execute atomically (give flows from -> to; ask flows to -> from)
      from.cash += offer.ask.cash - offer.give.cash;
      player.cash += offer.give.cash - offer.ask.cash;
      for (const sid of offer.give.spaceIds) {
        state.properties[sid].ownerId = player.id;
        if (state.properties[sid].mortgaged) {
          const fee = Math.ceil(priceOf(space(sid)) / 2 / 10);
          player.cash -= fee;
          if (state.houseRules.freeParkingPot) state.freeParkingPot += fee;
          ledger(state, { kind: 'trade', playerId: player.id, counterparty: state.houseRules.freeParkingPot ? 'pot' : 'bank', spaceId: sid, amount: -fee, note: '10% mortgage transfer fee' });
        }
      }
      for (const sid of offer.ask.spaceIds) {
        state.properties[sid].ownerId = from.id;
        if (state.properties[sid].mortgaged) {
          const fee = Math.ceil(priceOf(space(sid)) / 2 / 10);
          from.cash -= fee;
          if (state.houseRules.freeParkingPot) state.freeParkingPot += fee;
          ledger(state, { kind: 'trade', playerId: from.id, counterparty: state.houseRules.freeParkingPot ? 'pot' : 'bank', spaceId: sid, amount: -fee, note: '10% mortgage transfer fee' });
        }
      }
      const giveCards = offer.give.goojfCards;
      const askCards = offer.ask.goojfCards;
      from.goojfCards += askCards - giveCards;
      player.goojfCards += giveCards - askCards;
      offer.status = 'accepted';
      ledger(state, { kind: 'trade', playerId: from.id, toPlayerId: player.id, note: 'trade executed' });
      log(state, `Trade accepted: ${from.name} ↔ ${player.name}`);
      settleDebtIfPossible(state);
      return { ok: true };
    }

    // --------------------------------------------------------- bankruptcy ---
    case 'declareBankruptcy': {
      if (state.fsm !== 'BANKRUPTCY_RESOLVE') return err('FSM', 'Not in a debt settlement');
      if (state.turnPlayerId !== action.playerId) return err('TURN', 'Not your settlement');
      const debt = state.pendingDebt;
      declareBankruptcy(state, action.playerId, debt ? debt.creditorId : null);
      return { ok: true };
    }
  }
}

// ---------------------------------------------------------------------------
// Roll internals
// ---------------------------------------------------------------------------

function doRoll(state: GameState): ActionResult {
  const player = P(state, state.turnPlayerId!);
  const total = rollDiceNow(state);
  const die1 = state.dice!.die1, die2 = state.dice!.die2;
  const isDoubles = die1 === die2;
  log(state, `${player.name} rolled ${die1} + ${die2} = ${total}${isDoubles ? ' (doubles!)' : ''}`);

  if (isDoubles) {
    state.doublesCount += 1;
    if (state.doublesCount >= 3) {
      log(state, `${player.name} rolled three consecutive doubles — off to Jail`);
      goToJail(state, player.id);
      beginTurn(state);
      return { ok: true };
    }
  } else {
    state.doublesCount = 0;
  }

  state.fsm = 'MOVE_RESOLVE';
  moveByDice(state, player.id, total);
  log(state, `${player.name} moved to ${space(player.position).name}`);
  resolveLanding(state, player.id);
  return { ok: true };
}

function jailRoll(state: GameState): ActionResult {
  const player = P(state, state.turnPlayerId!);
  const total = rollDiceNow(state);
  const die1 = state.dice!.die1, die2 = state.dice!.die2;
  const isDoubles = die1 === die2;
  log(state, `${player.name} rolled ${die1} + ${die2} = ${total} trying to leave Jail`);

  if (isDoubles) {
    // leave jail and move; doubles leaving jail do NOT grant another roll (classic)
    player.jail = { inJail: false, attemptsLeft: 0 };
    state.doublesCount = 0; // no extra turn
    state.fsm = 'MOVE_RESOLVE';
    moveByDice(state, player.id, total);
    log(state, `${player.name} rolled doubles and left Jail — no extra turn`);
    resolveLanding(state, player.id);
    return { ok: true };
  }
  player.jail.attemptsLeft -= 1;
  if (player.jail.attemptsLeft <= 0) {
    // third failed attempt: pay $50 and move (spec §3.5)
    log(state, `Third failed doubles attempt — ${player.name} must pay $50`);
    if (player.cash < JAIL_FINE) {
      // can't cover the fine: auto-liquidate; if still short, bankrupt to the bank
      liquidateAll(state, player.id);
    }
    if (player.cash >= JAIL_FINE) {
      player.cash -= JAIL_FINE;
      if (state.houseRules.freeParkingPot) state.freeParkingPot += JAIL_FINE;
      ledger(state, { kind: 'jail-fine', playerId: player.id, counterparty: state.houseRules.freeParkingPot ? 'pot' : 'bank', amount: -JAIL_FINE });
      player.jail = { inJail: false, attemptsLeft: 0 };
      state.fsm = 'MOVE_RESOLVE';
      moveByDice(state, player.id, total);
      resolveLanding(state, player.id);
    } else {
      declareBankruptcy(state, player.id, null);
    }
    return { ok: true };
  }
  log(state, `No doubles — ${player.jail.attemptsLeft} attempt(s) left`);
  beginTurn(state); // turn passes
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Timeout actions (server timers, spec §3.11 graceful degradation)
// ---------------------------------------------------------------------------

function timeoutRoll(state: GameState): ActionResult {
  if (state.phase !== 'IN_PROGRESS') return { ok: true };
  if (state.fsm === 'PRE_ROLL' || state.fsm === 'JAIL_CHOICE') {
    log(state, `⏱ Turn timer expired — auto-playing for ${P(state, state.turnPlayerId!).name}`);
    return state.fsm === 'JAIL_CHOICE' ? jailRoll(state) : doRoll(state);
  }
  if (state.fsm === 'POST_MOVE_ASSETS' && !state.pendingDebt) {
    log(state, '⏱ Turn timer expired — turn passes');
    endTurn(state);
    return { ok: true };
  }
  if (state.fsm === 'BANKRUPTCY_RESOLVE' && state.pendingDebt) {
    log(state, '⏱ Debt timer expired — auto-liquidation');
    liquidateAll(state, state.turnPlayerId!);
    settleDebtIfPossible(state);
    if (state.pendingDebt) {
      declareBankruptcy(state, state.turnPlayerId!, state.pendingDebt.creditorId);
    }
    return { ok: true };
  }
  if (state.fsm === 'LANDING_BUY') return timeoutDecline(state);
  return { ok: true };
}

function timeoutDecline(state: GameState): ActionResult {
  if (state.fsm !== 'LANDING_BUY' || !state.pendingBuy) return { ok: true };
  const sid = state.pendingBuy.spaceId;
  const player = P(state, state.turnPlayerId!);
  log(state, `⏱ Buy timer expired for ${player.name} — declining ${space(sid).name}`);
  state.pendingBuy = null;
  if (state.houseRules.noAuctions) {
    state.fsm = 'POST_MOVE_ASSETS';
    return { ok: true };
  }
  startAuction(state, sid);
  return { ok: true };
}

function timeoutAuction(state: GameState): ActionResult {
  if (state.fsm !== 'AUCTION' || !state.auction) return { ok: true };
  log(state, '⏱ Auction closed — no new bids');
  closeAuction(state);
  return { ok: true };
}

function timeoutTrade(state: GameState, offerId: string): ActionResult {
  const offer = state.trades.find((t) => t.id === offerId && t.status === 'pending');
  if (!offer) return { ok: true };
  offer.status = 'expired';
  log(state, '⏱ Trade offer expired');
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Trade validation
// ---------------------------------------------------------------------------

function validateTradeItems(state: GameState, fromId: number, give: TradeItem, ask: TradeItem, toId: number): { ok: boolean; why?: string } {
  const from = P(state, fromId);
  const to = P(state, toId);
  const allDeeds = [...give.spaceIds, ...ask.spaceIds];
  if (new Set(allDeeds).size !== allDeeds.length) return { ok: false, why: 'Duplicate deed in offer' };
  if (give.spaceIds.length === 0 && ask.spaceIds.length === 0 && give.cash === 0 && ask.cash === 0 && give.goojfCards === 0 && ask.goojfCards === 0) {
    return { ok: false, why: 'Empty offer' };
  }
  for (const sid of give.spaceIds) {
    const prop = state.properties[sid];
    if (!prop) return { ok: false, why: `Unknown deed ${sid}` };
    if (prop.ownerId !== fromId) return { ok: false, why: `${space(sid).name} is not yours` };
    if (prop.houses > 0) return { ok: false, why: `${space(sid).name} has buildings — sell them first` };
  }
  for (const sid of ask.spaceIds) {
    const prop = state.properties[sid];
    if (!prop) return { ok: false, why: `Unknown deed ${sid}` };
    if (prop.ownerId !== toId) return { ok: false, why: `${space(sid).name} is not theirs` };
    if (prop.houses > 0) return { ok: false, why: `${space(sid).name} has buildings` };
  }
  if (give.cash < 0 || ask.cash < 0) return { ok: false, why: 'Negative cash' };
  if (give.cash > from.cash) return { ok: false, why: 'You cannot cover the offered cash' };
  if (ask.cash > to.cash) return { ok: false, why: 'They cannot cover the requested cash' };
  if (give.goojfCards > from.goojfCards || ask.goojfCards > to.goojfCards) return { ok: false, why: 'Not enough GOOJF cards' };
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Public projection (what clients see — no tokens)
// ---------------------------------------------------------------------------

export interface PublicPlayer {
  id: number; name: string; seat: number; cash: number; position: number;
  inJail: boolean; jailAttemptsLeft: number; goojfCards: number;
  connected: boolean; bankrupt: boolean; color: string;
}

export interface PublicState {
  seq: number;
  phase: GameState['phase'];
  fsm: FSMState;
  houseRules: HouseRules;
  hostPlayerId: number | null;
  players: PublicPlayer[];
  turnPlayerId: number | null;
  properties: Record<number, PropertyState>;
  bank: { houses: number; hotels: number };
  freeParkingPot: number;
  dice: { die1: number; die2: number } | null;
  doublesCount: number;
  pendingBuy: { spaceId: number } | null;
  pendingCard: GameState['pendingCard'];
  auction: (GameState['auction'] & { closesAt: number }) | null;
  trades: GameState['trades'];
  log: LogEntry[];
  winnerPlayerId: number | null;
  turnDeadline: number | null;
  pendingDebt: { amount: number; creditorId: number | null } | null;
}

export function publicState(state: GameState): PublicState {
  return {
    seq: state.seq,
    phase: state.phase,
    fsm: state.fsm,
    houseRules: state.houseRules,
    hostPlayerId: state.hostPlayerId,
    players: state.players.map((p) => ({
      id: p.id, name: p.name, seat: p.seat, cash: p.cash, position: p.position,
      inJail: p.jail.inJail, jailAttemptsLeft: p.jail.attemptsLeft,
      goojfCards: p.goojfCards, connected: p.connected, bankrupt: p.bankrupt, color: p.color,
    })),
    turnPlayerId: state.turnPlayerId,
    properties: state.properties,
    bank: state.bank,
    freeParkingPot: state.freeParkingPot,
    dice: state.dice,
    doublesCount: state.doublesCount,
    pendingBuy: state.pendingBuy,
    pendingCard: state.pendingCard,
    auction: state.auction
      ? { ...state.auction, closesAt: state.auction.lastBidAt + AUCTION_WINDOW_MS }
      : null,
    trades: state.trades,
    log: state.log.slice(-40),
    winnerPlayerId: state.winnerPlayerId,
    turnDeadline: state.turnDeadline,
    pendingDebt: state.pendingDebt
      ? { amount: state.pendingDebt.amount, creditorId: state.pendingDebt.creditorId }
      : null,
  };
}
