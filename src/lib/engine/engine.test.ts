/**
 * HIVE — Rules Engine test suite.
 * Spec §7.4: unit base of the pyramid, money invariants included
 * ("the sum of all cash plus the bank is constant across any event sequence").
 */

import { describe, it, expect } from 'vitest';
import {
  createGame, joinGame, applyAction, canBuildOn, canSellHouseOn, publicState,
} from './engine';
import { BOARD, CHANCE_CARDS, CHEST_CARDS, GROUPS, BANK_HOUSES, BANK_HOTELS, STARTING_CASH } from './catalog';
import type { GameAction, GameState } from './types';

function makeGame(playerNamesOrRules: string[] | { freeParkingPot: boolean; doubleGo: boolean; noAuctions: boolean } = ['Alice', 'Ben', 'Cleo']): GameState {
  const rules = Array.isArray(playerNamesOrRules)
    ? { freeParkingPot: false, doubleGo: false, noAuctions: false }
    : playerNamesOrRules;
  const names = Array.isArray(playerNamesOrRules) ? playerNamesOrRules : ['Alice', 'Ben', 'Cleo'];
  const s = createGame(rules, names[0], 't0');
  for (let i = 1; i < names.length; i++) {
    joinGame(s, names[i], `t${i}`);
  }
  return s;
}

function act(s: GameState, a: { type: string } & Record<string, unknown>): { ok: boolean; error?: { code: string; message: string } } {
  const full = { ...a, playerId: a.playerId ?? 1, token: a.token ?? 't0', actionId: a.actionId ?? `a${Math.random()}` } as GameAction;
  return applyAction(s, full);
}

function forceRoll(s: GameState, die1: number, die2: number) {
  s._roller = () => [die1, die2];
}

function startGame(s: GameState) {
  return act(s, { type: 'startGame', playerId: 1, token: 't0' });
}

/**
 * Money invariant (spec \u00a77.4): across any event sequence,
 *   \u03a3 player cash + free-parking pot + net bank absorption = starting total.
 * Net bank absorption is computed from the ledger's counterparty field.
 */
export function moneyInvariant(s: GameState): number {
  const total = STARTING_CASH * s.players.length;
  const cashSum = s.players.reduce((acc, p) => acc + p.cash, 0);
  let bankNet = 0;
  for (const e of s.ledger) {
    if (e.amount === undefined || e.counterparty !== 'bank') continue;
    bankNet += -e.amount; // amount is signed from the player's perspective
  }
  return cashSum + s.freeParkingPot + bankNet - total;
}

describe('catalog', () => {
  it('has 40 spaces with correct corners', () => {
    expect(BOARD).toHaveLength(40);
    expect(BOARD[0].type).toBe('go');
    expect(BOARD[10].type).toBe('jail');
    expect(BOARD[20].type).toBe('freeParking');
    expect(BOARD[30].type).toBe('goToJail');
  });

  it('has 8 color groups with correct sizes', () => {
    expect(Object.values(GROUPS).flat()).toHaveLength(22);
    expect(GROUPS.maroon).toHaveLength(2);
    expect(GROUPS.keplar).toHaveLength(2);
    expect(GROUPS.cyan).toHaveLength(3);
  });

  it('has 16 cards per deck', () => {
    expect(CHANCE_CARDS).toHaveLength(16);
    expect(CHEST_CARDS).toHaveLength(16);
  });

  it('bank pools are classic 32/12', () => {
    expect(BANK_HOUSES).toBe(32);
    expect(BANK_HOTELS).toBe(12);
  });
});

describe('lobby + start', () => {
  it('rejects start with fewer than 2 players', () => {
    const s = createGame({ freeParkingPot: false, doubleGo: false, noAuctions: false }, 'Solo', 't0');
    expect(act(s, { type: 'startGame' }).ok).toBe(false);
  });

  it('host starts; first turn begins with player 1', () => {
    const s = makeGame();
    expect(startGame(s).ok).toBe(true);
    expect(s.phase).toBe('IN_PROGRESS');
    expect(s.turnPlayerId).toBe(1);
    expect(s.fsm).toBe('PRE_ROLL');
  });

  it('non-host cannot start', () => {
    const s = makeGame();
    expect(act(s, { type: 'startGame', playerId: 2, token: 't1' }).ok).toBe(false);
  });
});

describe('turn flow', () => {
  it('roll moves the player and grants GO salary on wrap', () => {
    const s = makeGame();
    startGame(s);
    s.players[0].position = 39;
    forceRoll(s, 3, 4); // 7 → wraps past GO
    const before = s.players[0].cash;
    act(s, { type: 'roll' });
    expect(s.players[0].position).toBe(6); // 39 + 7 = 46 % 40 = 6
    expect(s.players[0].cash).toBe(before + 200);
    expect(moneyInvariant(s)).toBe(0);
  });

  it('three consecutive doubles sends the player to jail', () => {
    const s = makeGame();
    startGame(s);
    forceRoll(s, 2, 2);
    act(s, { type: 'roll' }); // doubles 1 → move
    // player may be in LANDING_* → resolve via decline/decline path
    if (s.fsm === 'LANDING_BUY') act(s, { type: 'decline' });
    forceRoll(s, 3, 3);
    if (s.fsm !== 'PRE_ROLL') act(s, { type: 'endTurn' }); // doubles → roll again
    act(s, { type: 'roll' }); // doubles 2
    if (s.fsm === 'LANDING_BUY') act(s, { type: 'decline' });
    if (s.fsm !== 'PRE_ROLL') act(s, { type: 'endTurn' });
    forceRoll(s, 4, 4);
    act(s, { type: 'roll' }); // doubles 3 → jail
    expect(s.players[0].jail.inJail).toBe(true);
    expect(s.players[0].position).toBe(10);
    expect(s.turnPlayerId).toBe(2); // turn passed
  });

  it('doubles grants another roll', () => {
    const s = makeGame();
    startGame(s);
    forceRoll(s, 1, 1);
    act(s, { type: 'roll' });
    if (s.fsm === 'LANDING_BUY') act(s, { type: 'buy' });
    // doubles → POST_MOVE_ASSETS then endTurn → PRE_ROLL same player
    expect(s.fsm).toBe('POST_MOVE_ASSETS');
    act(s, { type: 'endTurn' });
    expect(s.fsm).toBe('PRE_ROLL');
    expect(s.turnPlayerId).toBe(1);
  });
});

describe('buying and rent', () => {
  it('buy deducts price and assigns the deed', () => {
    const s = makeGame();
    startGame(s);
    s.players[0].position = 34; // 34 + 3 = 37 Park Place
    forceRoll(s, 1, 2); // 3 → Park Place
    act(s, { type: 'roll' });
    expect(s.fsm).toBe('LANDING_BUY');
    const before = s.players[0].cash;
    expect(act(s, { type: 'buy' }).ok).toBe(true);
    expect(s.players[0].cash).toBe(before - 350);
    expect(s.properties[37].ownerId).toBe(1);
    expect(moneyInvariant(s)).toBe(0);
  });

  it('rent is the title-deed ladder', () => {
    const s = makeGame();
    startGame(s);
    // Ben owns Boardwalk (39) with 3 houses
    s.properties[39].ownerId = 2;
    s.properties[39].houses = 3;
    s.players[0].position = 33; // 33 + 6 = 39
    forceRoll(s, 3, 3);
    const aliceBefore = s.players[0].cash;
    const benBefore = s.players[1].cash;
    act(s, { type: 'roll' });
    expect(s.players[0].cash).toBe(aliceBefore - 1400);
    expect(s.players[1].cash).toBe(benBefore + 1400);
    expect(moneyInvariant(s)).toBe(0);
  });

  it('complete unmortgaged group with no houses doubles site rent', () => {
    const s = makeGame();
    startGame(s);
    // Ben owns both dark blues
    s.properties[37].ownerId = 2;
    s.properties[39].ownerId = 2;
    s.players[0].position = 35; // 35 + 4 = 39
    forceRoll(s, 2, 2);
    const before = s.players[0].cash;
    act(s, { type: 'roll' });
    expect(s.players[0].cash).toBe(before - 100); // Boardwalk base 50 × 2
  });

  it('railroad rent follows the 25/50/100/200 ladder', () => {
    const s = makeGame();
    startGame(s);
    // Ben owns 3 railroads
    s.properties[5].ownerId = 2;
    s.properties[15].ownerId = 2;
    s.properties[25].ownerId = 2;
    s.players[0].position = 31; // 31 + 8 = 39? no — need to land on 5: from 31 + (5-31+40)=14? too far.
    // land on B&O (25): from 19
    s.players[0].position = 19; // 19 + 6 = 25
    forceRoll(s, 3, 3);
    const before = s.players[0].cash;
    act(s, { type: 'roll' });
    expect(s.players[0].cash).toBe(before - 100); // 3 railroads → $100
  });

  it('utility rent is 4x / 10x the dice', () => {
    const s = makeGame();
    startGame(s);
    s.properties[12].ownerId = 2; // Electric Company
    s.properties[28].ownerId = 2; // Water Works
    s.players[0].position = 22; // 22 + 6 = 28
    forceRoll(s, 4, 2); // roll 6, both utilities → 60
    const before = s.players[0].cash;
    act(s, { type: 'roll' });
    expect(s.players[0].cash).toBe(before - 60);
  });

  it('mortgaged property charges no rent', () => {
    const s = makeGame();
    startGame(s);
    s.properties[39].ownerId = 2;
    s.properties[39].mortgaged = true;
    s.players[0].position = 33;
    forceRoll(s, 3, 3);
    const before = s.players[0].cash;
    act(s, { type: 'roll' });
    expect(s.players[0].cash).toBe(before);
  });
});

describe('building rules', () => {
  it('requires the full group, even building, and cash', () => {
    const s = makeGame();
    startGame(s);
    s.fsm = 'POST_MOVE_ASSETS';
    s.turnPlayerId = 1;
    s.properties[37].ownerId = 1; // Park Place only
    expect(canBuildOn(s, 1, 37).ok).toBe(false); // incomplete group
    s.properties[39].ownerId = 1; // both dark blues
    expect(canBuildOn(s, 1, 37).ok).toBe(true);
    act(s, { type: 'build', spaceId: 37 });
    expect(s.properties[37].houses).toBe(1);
    expect(canBuildOn(s, 1, 37).ok).toBe(false); // must build evenly
    expect(canBuildOn(s, 1, 39).ok).toBe(true);
    act(s, { type: 'build', spaceId: 39 });
    expect(s.properties[39].houses).toBe(1);
    expect(s.bank.houses).toBe(BANK_HOUSES - 2);
    expect(moneyInvariant(s)).toBe(0);
  });

  it('mortgage blocks building on the group', () => {
    const s = makeGame();
    startGame(s);
    s.fsm = 'POST_MOVE_ASSETS';
    s.properties[37].ownerId = 1;
    s.properties[39].ownerId = 1;
    s.properties[39].mortgaged = true;
    expect(canBuildOn(s, 1, 37).ok).toBe(false);
  });

  it('hotel consumes a hotel and returns 4 houses to the pool', () => {
    const s = makeGame();
    startGame(s);
    s.fsm = 'POST_MOVE_ASSETS';
    s.properties[37].ownerId = 1;
    s.properties[39].ownerId = 1;
    s.properties[37].houses = 4;
    s.properties[39].houses = 4;
    expect(canBuildOn(s, 1, 37).ok).toBe(true); // 5th building = hotel
    act(s, { type: 'build', spaceId: 37 });
    expect(s.properties[37].houses).toBe(5);
    expect(s.bank.hotels).toBe(BANK_HOTELS - 1);
    expect(s.bank.houses).toBe(BANK_HOUSES + 4);
    expect(moneyInvariant(s)).toBe(0);
  });

  it('selling returns half and must be even', () => {
    const s = makeGame();
    startGame(s);
    s.fsm = 'POST_MOVE_ASSETS';
    s.properties[37].ownerId = 1;
    s.properties[39].ownerId = 1;
    s.properties[37].houses = 2;
    s.properties[39].houses = 1;
    expect(canSellHouseOn(s, 1, 39).ok).toBe(false); // 1 is not max (2)
    expect(canSellHouseOn(s, 1, 37).ok).toBe(true);
    const before = s.players[0].cash;
    act(s, { type: 'sellHouse', spaceId: 37 });
    expect(s.players[0].cash).toBe(before + 100); // half of 200
    expect(s.bank.houses).toBe(BANK_HOUSES + 1);
  });
});

describe('jail', () => {
  it('pay fine leaves jail, then roll moves', () => {
    const s = makeGame();
    startGame(s);
    s.players[0].jail = { inJail: true, attemptsLeft: 3 };
    s.fsm = 'JAIL_CHOICE';
    const before = s.players[0].cash;
    act(s, { type: 'payJailFine' });
    expect(s.players[0].cash).toBe(before - 50);
    expect(s.players[0].jail.inJail).toBe(false);
    expect(s.fsm).toBe('PRE_ROLL');
    forceRoll(s, 2, 3);
    act(s, { type: 'roll' });
    expect(s.players[0].position).toBe(5);
  });

  it('rolling doubles leaves jail without an extra turn', () => {
    const s = makeGame();
    startGame(s);
    s.players[0].jail = { inJail: true, attemptsLeft: 3 };
    s.fsm = 'JAIL_CHOICE';
    forceRoll(s, 3, 3);
    act(s, { type: 'roll' });
    expect(s.players[0].jail.inJail).toBe(false);
    // landing resolved; doubles from jail do not grant another roll
    const fsm: string = s.fsm;
    if (fsm === 'POST_MOVE_ASSETS') {
      act(s, { type: 'endTurn' });
      expect(s.turnPlayerId).toBe(2);
    } else if (fsm === 'LANDING_BUY') {
      act(s, { type: 'buy' });
      act(s, { type: 'endTurn' });
      expect(s.turnPlayerId).toBe(2);
    }
  });

  it('third failed attempt forces the $50 payment and the move', () => {
    const s = makeGame();
    startGame(s);
    s.players[0].position = 10; // in jail
    s.players[0].jail = { inJail: true, attemptsLeft: 1 };
    s.fsm = 'JAIL_CHOICE';
    forceRoll(s, 1, 2); // no doubles → third failure
    const before = s.players[0].cash;
    act(s, { type: 'roll' });
    expect(s.players[0].cash).toBe(before - 50);
    expect(s.players[0].jail.inJail).toBe(false);
    expect(s.players[0].position).toBe(13); // 10 + 3
  });
});

describe('mortgages', () => {
  it('mortgage pays half; redeem costs principal + 10%', () => {
    const s = makeGame();
    startGame(s);
    s.fsm = 'POST_MOVE_ASSETS';
    s.properties[37].ownerId = 1;
    const before = s.players[0].cash;
    act(s, { type: 'mortgage', spaceId: 37 });
    expect(s.players[0].cash).toBe(before + 175); // half of 350
    act(s, { type: 'redeem', spaceId: 37 });
    // redeem = ceil(175 × 1.1) = 193
    expect(s.players[0].cash).toBe(before + 175 - 193);
    expect(s.properties[37].mortgaged).toBe(false);
    expect(moneyInvariant(s)).toBe(0);
  });

  it('cannot mortgage a property with buildings', () => {
    const s = makeGame();
    startGame(s);
    s.fsm = 'POST_MOVE_ASSETS';
    s.properties[37].ownerId = 1;
    s.properties[39].ownerId = 1;
    s.properties[37].houses = 1;
    expect(act(s, { type: 'mortgage', spaceId: 37 }).ok).toBe(false);
  });
});

describe('auctions', () => {
  it('decline opens the auction; highest legal bid wins', () => {
    const s = makeGame();
    startGame(s);
    s.players[0].position = 36; // 36 + 3 = 39 Boardwalk
    forceRoll(s, 1, 2);
    act(s, { type: 'roll' });
    expect(s.fsm).toBe('LANDING_BUY');
    act(s, { type: 'decline' });
    expect(s.fsm).toBe('AUCTION');
    expect(act(s, { type: 'bid', playerId: 2, token: 't1', amount: 400 }).ok).toBe(true);
    expect(act(s, { type: 'bid', playerId: 1, token: 't0', amount: 300 }).ok).toBe(false); // underbid
    expect(act(s, { type: 'bid', playerId: 3, token: 't2', amount: 5000 }).ok).toBe(false); // > cash
    expect(act(s, { type: 'bid', playerId: 1, token: 't0', amount: 450 }).ok).toBe(true);
    applyAction(s, { type: 'timeoutAuction' });
    expect(s.properties[39].ownerId).toBe(1);
    expect(s.players[0].cash).toBe(STARTING_CASH - 450);
    expect(s.fsm).toBe('POST_MOVE_ASSETS');
    expect(moneyInvariant(s)).toBe(0);
  });

  it('no-auction house rule leaves the property with the bank', () => {
    const s = makeGame({ freeParkingPot: false, doubleGo: false, noAuctions: true });
    startGame(s);
    s.players[0].position = 36;
    forceRoll(s, 1, 2);
    act(s, { type: 'roll' });
    act(s, { type: 'decline' });
    expect(s.fsm).toBe('POST_MOVE_ASSETS');
    expect(s.properties[39].ownerId).toBe(null);
  });
});

describe('trades', () => {
  it('executes an atomic two-way trade', () => {
    const s = makeGame();
    startGame(s);
    s.fsm = 'POST_MOVE_ASSETS';
    s.properties[37].ownerId = 1; // Alice's Park Place
    s.properties[31].ownerId = 2; // Ben's Pacific
    const aliceCash = s.players[0].cash;
    const benCash = s.players[1].cash;
    expect(act(s, {
      type: 'proposeTrade', toPlayerId: 2,
      give: { spaceIds: [37], cash: 100, goojfCards: 0 },
      ask: { spaceIds: [31], cash: 0, goojfCards: 0 },
    }).ok).toBe(true);
    const offer = s.trades[0];
    expect(act(s, { type: 'respondTrade', playerId: 2, token: 't1', offerId: offer.id, accept: true }).ok).toBe(true);
    expect(s.properties[31].ownerId).toBe(1);
    expect(s.properties[37].ownerId).toBe(2);
    expect(s.players[0].cash).toBe(aliceCash - 100);
    expect(s.players[1].cash).toBe(benCash + 100);
    expect(moneyInvariant(s)).toBe(0);
  });

  it('only the addressed player may respond', () => {
    const s = makeGame();
    startGame(s);
    s.fsm = 'POST_MOVE_ASSETS';
    s.properties[37].ownerId = 1;
    act(s, { type: 'proposeTrade', toPlayerId: 2, give: { spaceIds: [37], cash: 0, goojfCards: 0 }, ask: { spaceIds: [], cash: 50, goojfCards: 0 } });
    const offer = s.trades[0];
    expect(act(s, { type: 'respondTrade', playerId: 3, token: 't2', offerId: offer.id, accept: true }).ok).toBe(false);
  });

  it('mortgaged deeds transfer with a 10% fee to the recipient', () => {
    const s = makeGame();
    startGame(s);
    s.fsm = 'POST_MOVE_ASSETS';
    s.properties[37].ownerId = 1;
    s.properties[37].mortgaged = true;
    const benCash = s.players[1].cash;
    act(s, { type: 'proposeTrade', toPlayerId: 2, give: { spaceIds: [37], cash: 0, goojfCards: 0 }, ask: { spaceIds: [], cash: 0, goojfCards: 0 } });
    const offer = s.trades[0];
    act(s, { type: 'respondTrade', playerId: 2, token: 't1', offerId: offer.id, accept: true });
    // fee = ceil(175 / 10) = 18
    expect(s.players[1].cash).toBe(benCash - 18);
    expect(s.properties[37].ownerId).toBe(2);
    expect(moneyInvariant(s)).toBe(0);
  });
});

describe('bankruptcy', () => {
  it('transfers everything to a player creditor and ends with one winner', () => {
    const s = makeGame(['Alice', 'Ben']); // two players
    startGame(s);
    // Ben owns Boardwalk with a hotel
    s.properties[39].ownerId = 2;
    s.properties[39].houses = 5;
    // Alice buys Park Place (recorded as a real ledger entry) then mortgages it
    s.fsm = 'POST_MOVE_ASSETS';
    s.turnPlayerId = 1;
    s.properties[37].ownerId = 1;
    s.players[0].cash -= 350;
    s.ledger.push({ seq: ++s.seq, kind: 'buy', counterparty: 'bank', playerId: 1, spaceId: 37, amount: -350, at: Date.now() });
    act(s, { type: 'mortgage', spaceId: 37 });
    // Alice: 1500 - 350 + 175 = 1325 cash, mortgaged Park Place
    expect(s.players[0].cash).toBe(1325);
    // land on Boardwalk (39): from 33 with roll 6 → hotel rent 2000 > 1325
    s.fsm = 'PRE_ROLL';
    s.turnPlayerId = 1;
    s.players[0].position = 33;
    forceRoll(s, 3, 3);
    const benCash = s.players[1].cash;
    act(s, { type: 'roll' });
    expect(s.fsm).toBe('BANKRUPTCY_RESOLVE');
    act(s, { type: 'declareBankruptcy' });
    expect(s.players[0].bankrupt).toBe(true);
    // Ben receives Alice's cash (1325) and pays the 10% fee on the mortgaged deed (ceil(175/10)=18)
    expect(s.players[1].cash).toBe(benCash + 1325 - 18);
    expect(s.properties[37].ownerId).toBe(2);
    expect(s.phase).toBe('FINISHED');
    expect(s.winnerPlayerId).toBe(2);
    expect(moneyInvariant(s)).toBe(0);
  });
});

describe('house rules', () => {
  it('free parking pot accumulates taxes and pays out', () => {
    const s = makeGame();
    s.houseRules.freeParkingPot = true;
    startGame(s);
    s.players[0].position = 2; // 2 + 2 = 4 Income Tax
    forceRoll(s, 1, 1);
    act(s, { type: 'roll' });
    expect(s.freeParkingPot).toBe(200);
    // now land Alice on Free Parking (20): from 18
    s.fsm = 'POST_MOVE_ASSETS';
    act(s, { type: 'endTurn' });
    s.turnPlayerId = 1;
    s.players[0].position = 18;
    s.fsm = 'PRE_ROLL';
    forceRoll(s, 1, 1); // 2 → 20
    const before = s.players[0].cash;
    act(s, { type: 'roll' });
    expect(s.players[0].position).toBe(20);
    expect(s.players[0].cash).toBe(before + 200);
    expect(s.freeParkingPot).toBe(0);
    expect(moneyInvariant(s)).toBe(0);
  });

  it('double GO pays $400', () => {
    const s = makeGame();
    s.houseRules.doubleGo = true;
    startGame(s);
    s.players[0].position = 39;
    forceRoll(s, 3, 4);
    const before = s.players[0].cash;
    act(s, { type: 'roll' });
    expect(s.players[0].cash).toBe(before + 400);
  });
});

describe('security model', () => {
  it('rejects actions with a bad token', () => {
    const s = makeGame();
    startGame(s);
    expect(act(s, { type: 'roll', token: 'wrong' }).ok).toBe(false);
  });

  it('rejects acting out of turn', () => {
    const s = makeGame();
    startGame(s);
    expect(act(s, { type: 'roll', playerId: 2, token: 't1' }).ok).toBe(false);
  });

  it('public state never leaks tokens', () => {
    const s = makeGame();
    startGame(s);
    const pub = JSON.stringify(publicState(s));
    expect(pub).not.toContain('t0');
    expect(pub).not.toContain('"token"');
  });
});
