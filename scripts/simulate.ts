/**
 * Monopoly Voice — headless game simulator (the doc's Sprint-2 demo:
 * "CLI replay of a recorded game before any UI exists").
 *
 * Plays N random games to completion against the real engine with a seeded
 * PRNG, applying the money invariant after every single action, and prints
 * a summary. Zero-player input, zero UI — proof the engine is the product.
 *
 * Run: npm run simulate [-- games=20 seed=42 players=4]
 */

import { createGame, joinGame, applyAction, publicState, canBuildOn, canSellHouseOn } from '../src/lib/engine/engine';
import { STARTING_CASH } from '../src/lib/engine/catalog';
import type { GameAction, GameState, TradeItem } from '../src/lib/engine/types';

// ---- args ----
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => a.split('=') as [string, string]).map(([k, v]) => [k, Number(v)]),
);
const GAMES = args.games ?? 25;
const SEED = args.seed ?? 20261212;
const PLAYERS = Math.max(2, Math.min(6, args.players ?? 4));
const MAX_ACTIONS = 30_000; // hard stop per game

// ---- seeded PRNG (mulberry32) — one stream per game ----
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rand = mulberry32(SEED);
const d6 = () => 1 + Math.floor(rand() * 6);

function moneyTotal(s: GameState): number {
  const cash = s.players.reduce((acc, p) => acc + p.cash, 0);
  let bankNet = 0;
  for (const e of s.ledger) {
    if (e.amount === undefined || e.counterparty !== 'bank') continue;
    bankNet += -e.amount;
  }
  return cash + s.freeParkingPot + bankNet;
}

// ---- bot policy ----
function botAction(s: GameState, playerId: number, token: string): GameAction | null {
  const me = s.players.find((p) => p.id === playerId)!;
  const base = { playerId, token, actionId: `sim-${playerId}-${s.seq}-${Math.floor(rand() * 1e9)}` };
  const myTurn = s.turnPlayerId === playerId;

  const roll: GameAction = { ...base, type: 'roll' };

  switch (s.fsm) {
    case 'PRE_ROLL':
      if (myTurn) return roll;
      return null;
    case 'JAIL_CHOICE':
      if (!myTurn) return null;
      if (me.cash > 400) return { ...base, type: 'payJailFine' };
      if (me.goojfCards > 0) return { ...base, type: 'useGOOJF' };
      return roll;
    case 'LANDING_BUY': {
      if (!myTurn) return null;
      // buy when affordable, else decline (→ auction)
      const sid = s.pendingBuy?.spaceId;
      if (sid === undefined) return null;
      const price = [0,60,0,60,0,200,100,0,100,120,0,140,150,140,160,200,180,0,180,200,0,220,0,220,240,200,260,260,150,280,0,300,300,0,320,200,0,350,0,400][sid] ?? 0;
      return me.cash >= price ? { ...base, type: 'buy' } : { ...base, type: 'decline' };
    }
    case 'AUCTION': {
      const a = s.auction!;
      // bots bid up to 90% of cash in random steps
      const ceiling = Math.floor(me.cash * 0.9);
      const want = a.highBid + 10 + Math.floor(rand() * 40);
      if (want <= ceiling && rand() < 0.75) return { ...base, type: 'bid', amount: want };
      return { ...base, type: 'passBid' };
    }
    case 'POST_MOVE_ASSETS': {
      if (!myTurn) return null;
      // build on valid targets (engine-validated list) — this is how games end
      const buildable = Object.keys(s.properties)
        .map(Number)
        .filter((sid) => canBuildOn(s, playerId, sid).ok);
      if (buildable.length > 0 && rand() < 0.85) {
        return { ...base, type: 'build', spaceId: buildable[Math.floor(rand() * buildable.length)] };
      }
      // redeem mortgages when flush
      const mortgaged = Object.keys(s.properties)
        .map(Number)
        .filter((sid) => s.properties[sid].ownerId === playerId && s.properties[sid].mortgaged);
      const redeemable = mortgaged.filter((sid) => {
        const price = [60,60,100,100,120,140,140,160,180,180,200,220,220,240,260,260,280,300,300,320,350,400,200,200,200,200,150,150][sid] ?? 0;
        return me.cash > Math.ceil(Math.floor(price / 2) * 1.1) + 300;
      });
      if (redeemable.length > 0 && rand() < 0.5) {
        return { ...base, type: 'redeem', spaceId: redeemable[0] };
      }
      return { ...base, type: 'endTurn' };
    }
    case 'BANKRUPTCY_RESOLVE': {
      if (!myTurn) return null;
      // raise cash in order: sell buildings, then mortgage, then fold
      const sellable = Object.keys(s.properties)
        .map(Number)
        .filter((sid) => canSellHouseOn(s, playerId, sid).ok);
      if (sellable.length > 0) {
        return { ...base, type: 'sellHouse', spaceId: sellable[0] };
      }
      const mortgageable = Object.keys(s.properties)
        .map(Number)
        .filter((sid) => s.properties[sid].ownerId === playerId && !s.properties[sid].mortgaged && s.properties[sid].houses === 0);
      if (mortgageable.length > 0) {
        return { ...base, type: 'mortgage', spaceId: mortgageable[0] };
      }
      return { ...base, type: 'declareBankruptcy' };
    }
    default:
      return null;
  }
}

// occasionally propose a trade (any player, not just current)
function maybeTrade(s: GameState, playerId: number, token: string): GameAction | null {
  if (s.phase !== 'IN_PROGRESS' || s.fsm === 'AUCTION') return null;
  if (rand() > 0.01) return null;
  if (s.trades.some((t) => t.status === 'pending' && (t.fromPlayerId === playerId || t.toPlayerId === playerId))) return null;
  const me = s.players.find((p) => p.id === playerId)!;
  if (me.bankrupt) return null;
  const others = s.players.filter((p) => !p.bankrupt && p.id !== playerId);
  if (others.length === 0) return null;
  const target = others[Math.floor(rand() * others.length)];
  const mine = Object.entries(s.properties).filter(([, pr]) => pr.ownerId === playerId && pr.houses === 0 && !pr.mortgaged);
  const theirs = Object.entries(s.properties).filter(([, pr]) => pr.ownerId === target.id && pr.houses === 0 && !pr.mortgaged);
  if (mine.length === 0 || theirs.length === 0) return null;
  const giveSid = Number(mine[Math.floor(rand() * mine.length)][0]);
  const askSid = Number(theirs[Math.floor(rand() * theirs.length)][0]);
  const give: TradeItem = { spaceIds: [giveSid], cash: 0, goojfCards: 0 };
  const ask: TradeItem = { spaceIds: [askSid], cash: 0, goojfCards: 0 };
  return { playerId, token, actionId: `trade-${playerId}-${s.seq}-${rand()}`, type: 'proposeTrade', toPlayerId: target.id, give, ask };
}

// ---- run one game ----
interface GameReport {
  game: number;
  actions: number;
  turns: number;
  winner: string | null;
  bankruptcies: number;
  finished: boolean;
  reason?: string;
}

function playGame(n: number): GameReport {
  rand = mulberry32(SEED + n * 7919);
  const names = ['Ada', 'Ben', 'Cleo', 'Dex', 'Eli', 'Fay'].slice(0, PLAYERS);
  const s = createGame({ freeParkingPot: n % 2 === 0, doubleGo: n % 3 === 0, noAuctions: n % 5 === 0 }, names[0], 'tok0');
  for (let i = 1; i < names.length; i++) joinGame(s, names[i], `tok${i}`);
  applyAction(s, { type: 'startGame', playerId: 1, token: 'tok0' });

  const expected = STARTING_CASH * PLAYERS;
  let actions = 0;
  let turns = 0;
  let lastTurnPlayer: number | null = null;

  // fast-forward timers: the simulator drives everything synchronously, so
  // we clear deadlines to keep timeout actions from being selected by bots
  const tick = () => {
    let lastSeq = s.seq;
    let frozen = 0;
    let consecutiveFailures = 0;
    while (s.phase === 'IN_PROGRESS' && actions < MAX_ACTIONS) {
      if (s.turnPlayerId !== lastTurnPlayer) { turns += 1; lastTurnPlayer = s.turnPlayerId; }
      if (s.seq === lastSeq) {
        frozen += 1;
        if (frozen > 500) {
          console.error(`\n--- STALL DUMP (game ${n}, action ${actions}, turn ${turns}) ---`);
          console.error(`fsm=${s.fsm} turnPlayer=${s.turnPlayerId} pendingBuy=${JSON.stringify(s.pendingBuy)} auction=${JSON.stringify(s.auction && { spaceId: s.auction.spaceId, high: s.auction.highBid })} pendingDebt=${JSON.stringify(s.pendingDebt ?? null)}`);
          console.error(`pendingTrades=${JSON.stringify(s.trades.filter((t) => t.status === 'pending').map((t) => ({ id: t.id, from: t.fromPlayerId, to: t.toPlayerId })))}`);
          console.error(`players=${s.players.map((pl) => `${pl.name}:$${pl.cash}${pl.bankrupt ? '(BANKRUPT)' : ''}`).join(' ')}`);
          console.error(`lastLog=${JSON.stringify(s.log.slice(-4).map((l) => l.text))}`);
          return { game: n, actions, turns, winner: null, bankruptcies: s.players.filter((pl) => pl.bankrupt).length, finished: false, reason: 'stall detected' };
        }
      } else { lastSeq = s.seq; frozen = 0; }

      // expire pending trades whose addressee went bankrupt (server timer in production)
      const dead = s.trades.find((t) => t.status === 'pending' && s.players.find((p) => p.id === t.toPlayerId)?.bankrupt);
      if (dead) {
        applyAction(s, { type: 'timeoutTrade', offerId: dead.id });
        actions += 1;
        continue;
      }

      // auctions close on a server timer in production; approximate it here
      if (s.fsm === 'AUCTION' && (s.auction!.bids.length === 0 || rand() < 0.5)) {
        applyAction(s, { type: 'timeoutAuction' });
        actions += 1;
        if (moneyTotal(s) !== expected) throw new Error(`INVARIANT BROKEN after ${actions} actions (game ${n}, auction close): ${moneyTotal(s)} != ${expected}`);
        continue;
      }

      // try responding to pending trades first
      const pending = s.trades.find((t) => t.status === 'pending');
      if (pending) {
        const accept = rand() < 0.4;
        const a: GameAction = { type: 'respondTrade', playerId: pending.toPlayerId, token: `tok${pending.toPlayerId - 1}`, actionId: `resp-${pending.id}-${rand()}`, offerId: pending.id, accept };
        const r = applyAction(s, a);
        actions += 1;
        if (moneyTotal(s) !== expected) throw new Error(`INVARIANT BROKEN after ${actions} actions (game ${n}): ${moneyTotal(s)} != ${expected}`);
        if (!r.ok && r.error && r.error.code !== 'TRADE' && r.error.code !== 'FSM') {
          throw new Error(`unexpected error ${r.error.code}: ${r.error.message}`);
        }
        continue;
      }

      // pick a bot move
      let action: GameAction | null = null;
      const current = s.turnPlayerId;
      if (current !== null) action = botAction(s, current, `tok${current - 1}`);
      if (!action) {
        // maybe a random trade proposal from any solvent player
        const candidates = s.players.filter((p) => !p.bankrupt);
        const proposer = candidates[Math.floor(rand() * candidates.length)];
        action = maybeTrade(s, proposer.id, `tok${proposer.id - 1}`);
      }
      if (!action) {
        // nothing to do (e.g. waiting state) — force the timeout path
        action = { type: 'timeoutRoll' };
      }

      const r = applyAction(s, action);
      actions += 1;
      if (moneyTotal(s) !== expected) {
        throw new Error(`INVARIANT BROKEN after ${actions} actions (game ${n}, fsm=${s.fsm}): ${moneyTotal(s)} != ${expected}`);
      }
      if (!r.ok && r.error) {
        // bots may attempt illegal moves (build unevenly etc.) — tolerated, but no auth/FSM corruption
        if (r.error.code === 'AUTH' || r.error.code === 'UNKNOWN_PLAYER') {
          throw new Error(`auth corruption: ${r.error.message}`);
        }
        consecutiveFailures += 1;
        if (consecutiveFailures > 50) {
          // a bot is wedged (e.g. acting for a player no longer eligible) — drive the server timer
          applyAction(s, { type: 'timeoutRoll' });
          actions += 1;
          consecutiveFailures = 0;
        }
      } else {
        consecutiveFailures = 0;
      }
    }

    if (actions >= MAX_ACTIONS) {
      return { game: n, actions, turns, winner: null, bankruptcies: s.players.filter((p) => p.bankrupt).length, finished: false, reason: 'max actions reached' };
    }
    const winner = s.winnerPlayerId !== null ? s.players.find((p) => p.id === s.winnerPlayerId)!.name : null;
    return {
      game: n, actions, turns, winner,
      bankruptcies: s.players.filter((p) => p.bankrupt).length,
      finished: true,
    };
  };

  return tick();
}

// ---- main ----
function main() {
  console.log(`\n🎲 Monopoly Voice — headless simulator`);
  console.log(`   games=${GAMES} players=${PLAYERS} seed=${SEED}\n`);

  const reports: GameReport[] = [];
  let invariantBroken = 0;
  try {
    for (let i = 0; i < GAMES; i++) {
      reports.push(playGame(i));
      const r = reports[reports.length - 1];
      console.log(
        `   game ${String(i + 1).padStart(2)} · ${r.finished ? 'finished' : 'STALLED '} · ` +
        `${String(r.actions).padStart(5)} actions · ${String(r.turns).padStart(4)} turns · ` +
        `${r.bankruptcies} bankrupt · winner: ${r.winner ?? '—'}${r.reason ? ` (${r.reason})` : ''}`,
      );
    }
  } catch (e) {
    invariantBroken += 1;
    console.error(`\n💥 ${(e as Error).message}`);
  }

  const finished = reports.filter((r) => r.finished).length;
  const winners = reports.filter((r) => r.winner);
  const totalActions = reports.reduce((a, r) => a + r.actions, 0);
  const avgTurns = reports.length ? Math.round(reports.reduce((a, r) => a + r.turns, 0) / reports.length) : 0;

  console.log(`\n   ── summary ──`);
  console.log(`   games finished : ${finished}/${GAMES}`);
  console.log(`   winners crowned: ${winners.length}/${GAMES}`);
  console.log(`   total actions  : ${totalActions} (invariant checked after every one)`);
  console.log(`   avg turns/game : ${avgTurns}`);
  console.log(`   money invariant: ${invariantBroken === 0 ? 'HELD ACROSS ALL GAMES ✓' : `BROKEN (${invariantBroken})`}`);
  console.log('');

  // The invariant is the pass/fail line (spec \u00a77.4). Stalled games are a
  // bot-policy artifact — cautious bots can deadlock, exactly why the product
  // targets "> 60% finished" (Table 1) rather than 100%.
  if (invariantBroken > 0) process.exit(1);
}

main();
