/**
 * Monopoly Voice — Room Manager (sandbox tier).
 * Spec §4.4: binds rooms, locks seats, sweeps turn timers, drains idle rooms.
 *
 * Production port note: this module implements the same interface the Redis-
 * backed Room Manager would (per-game lock, TTL timers, cross-node pub/sub).
 * In the sandbox: in-memory Map + Node timers + SSE fan-out, single process.
 */

import { applyAction, createGame, joinGame, publicState } from '@/lib/engine/engine';
import { AUCTION_WINDOW_MS, TRADE_WINDOW_MS, TURN_WINDOW_MS } from '@/lib/engine/types';
import type { GameAction, GameState, HouseRules } from '@/lib/engine/types';
import type { PublicState } from '@/lib/engine/engine';

const IDLE_SWEEP_MS = 60_000;
const IDLE_ROOM_TTL_MS = 10 * 60_000; // spec §3.11: idle 10 minutes → archive

// unambiguous alphabet (no 0/O/1/I)
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface Room {
  id: string;
  state: GameState;
  subscribers: Set<(payload: { seq: number; state: PublicState }) => void>;
  processedActions: Set<string>;
  turnTimer: ReturnType<typeof setTimeout> | null;
  auctionTimer: ReturnType<typeof setTimeout> | null;
  tradeTimers: Map<string, ReturnType<typeof setTimeout>>;
  lastActivity: number;
}

class RoomManager {
  private rooms = new Map<string, Room>();
  private sweeper: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.sweeper = setInterval(() => this.sweepIdle(), IDLE_SWEEP_MS);
  }

  createRoom(houseRules: HouseRules, hostName: string): { room: Room; hostToken: string; playerId: number } {
    const hostToken = crypto.randomUUID();
    let id = '';
    do {
      id = Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
    } while (this.rooms.has(id));
    const state = createGame(houseRules, hostName, hostToken);
    const room: Room = {
      id, state,
      subscribers: new Set(),
      processedActions: new Set(),
      turnTimer: null, auctionTimer: null, tradeTimers: new Map(),
      lastActivity: Date.now(),
    };
    this.rooms.set(id, room);
    return { room, hostToken, playerId: 1 };
  }

  getRoom(id: string): Room | null {
    return this.rooms.get(id.toUpperCase()) ?? null;
  }

  join(room: Room, name: string): { ok: boolean; error?: string; token?: string; playerId?: number } {
    // reconnect with existing token handled by caller; new seat here
    const token = crypto.randomUUID();
    const res = joinGame(room.state, name, token);
    if (!res.ok) return { ok: false, error: res.error };
    room.lastActivity = Date.now();
    this.broadcast(room);
    return { ok: true, token, playerId: res.playerId };
  }

  reconnect(room: Room, playerId: number, token: string): boolean {
    const p = room.state.players.find((x) => x.id === playerId && x.token === token);
    if (!p) return false;
    p.connected = true;
    room.lastActivity = Date.now();
    this.broadcast(room);
    return true;
  }

  applyRoomAction(room: Room, action: GameAction): { ok: boolean; error?: { code: string; message: string } } {
    // idempotency per actionId (spec Table 4: a double-tapped Roll is one roll)
    const actionId = (action as { actionId?: string }).actionId;
    if (actionId) {
      if (room.processedActions.has(actionId)) return { ok: true };
      room.processedActions.add(actionId);
      if (room.processedActions.size > 500) {
        const it = room.processedActions.values().next();
        if (!it.done) room.processedActions.delete(it.value);
      }
    }
    const result = applyAction(room.state, action);
    room.lastActivity = Date.now();
    if (result.ok) {
      this.broadcast(room);
      this.syncTimers(room);
    } else if (actionId) {
      // failed actions are not consumed — allow retry
      room.processedActions.delete(actionId);
    }
    return result;
  }

  subscribe(room: Room, cb: (payload: { seq: number; state: PublicState }) => void): () => void {
    room.subscribers.add(cb);
    // initial sync (spec: state:sync on join)
    cb({ seq: room.state.seq, state: publicState(room.state) });
    return () => room.subscribers.delete(cb);
  }

  broadcast(room: Room) {
    const payload = { seq: room.state.seq, state: publicState(room.state) };
    for (const cb of room.subscribers) {
      try { cb(payload); } catch { room.subscribers.delete(cb); }
    }
  }

  /** Schedule server-side timers (Redis TTL keys in production, §5.2). */
  syncTimers(room: Room) {
    const s = room.state;

    // --- turn timer ---
    const turnStates = ['PRE_ROLL', 'JAIL_CHOICE', 'LANDING_BUY', 'POST_MOVE_ASSETS', 'BANKRUPTCY_RESOLVE'];
    if (room.turnTimer) { clearTimeout(room.turnTimer); room.turnTimer = null; }
    if (s.phase === 'IN_PROGRESS' && turnStates.includes(s.fsm) && s.turnDeadline) {
      let deadline = s.turnDeadline;
      if (s.fsm === 'BANKRUPTCY_RESOLVE') deadline += 60_000; // debt-settlement grace
      const delay = Math.max(0, deadline - Date.now());
      room.turnTimer = setTimeout(() => {
        this.applyRoomAction(room, { type: 'timeoutRoll' });
      }, delay);
    }

    // --- auction timer ---
    if (room.auctionTimer) { clearTimeout(room.auctionTimer); room.auctionTimer = null; }
    if (s.fsm === 'AUCTION' && s.auction) {
      const delay = Math.max(0, (s.auction.lastBidAt + AUCTION_WINDOW_MS) - Date.now());
      room.auctionTimer = setTimeout(() => {
        this.applyRoomAction(room, { type: 'timeoutAuction' });
      }, delay);
    }

    // --- trade expiry timers ---
    const pending = s.trades.filter((t) => t.status === 'pending');
    for (const t of pending) {
      if (!room.tradeTimers.has(t.id)) {
        const delay = Math.max(0, (t.expiresAt || (t.createdAt + TRADE_WINDOW_MS)) - Date.now());
        const timer = setTimeout(() => {
          room.tradeTimers.delete(t.id);
          this.applyRoomAction(room, { type: 'timeoutTrade', offerId: t.id });
        }, delay);
        room.tradeTimers.set(t.id, timer);
      }
    }
    // clear timers for settled trades
    for (const [id, timer] of room.tradeTimers) {
      if (!pending.some((t) => t.id === id)) {
        clearTimeout(timer);
        room.tradeTimers.delete(id);
      }
    }
  }

  markDisconnected(room: Room, playerId: number) {
    const p = room.state.players.find((x) => x.id === playerId);
    if (p) p.connected = false;
    this.broadcast(room);
  }

  touch(room: Room) {
    room.lastActivity = Date.now();
  }

  private sweepIdle() {
    const now = Date.now();
    for (const [id, room] of this.rooms) {
      const everyoneGone = room.subscribers.size === 0;
      const stale = now - room.lastActivity > IDLE_ROOM_TTL_MS;
      if (everyoneGone && stale && room.state.phase !== 'IN_PROGRESS') {
        this.destroyRoom(id);
      } else if (everyoneGone && stale && room.state.phase === 'IN_PROGRESS') {
        // spec §3.11: every seat empty → idle 10 min → archive, no winner
        room.state.phase = 'FINISHED';
        room.state.fsm = 'GAME_OVER';
        room.state.winnerPlayerId = null;
        this.destroyRoom(id);
      }
    }
  }

  destroyRoom(id: string) {
    const room = this.rooms.get(id);
    if (!room) return;
    if (room.turnTimer) clearTimeout(room.turnTimer);
    if (room.auctionTimer) clearTimeout(room.auctionTimer);
    for (const t of room.tradeTimers.values()) clearTimeout(t);
    room.subscribers.clear();
    this.rooms.delete(id);
  }

  stats() {
    return {
      rooms: this.rooms.size,
      active: [...this.rooms.values()].filter((r) => r.state.phase === 'IN_PROGRESS').length,
    };
  }
}

/** Survive dev-mode module reloads. */
const globalForRooms = globalThis as unknown as { __monopolyRooms?: RoomManager };
export const roomManager: RoomManager = globalForRooms.__monopolyRooms ?? new RoomManager();
globalForRooms.__monopolyRooms = roomManager;

export { TURN_WINDOW_MS };
