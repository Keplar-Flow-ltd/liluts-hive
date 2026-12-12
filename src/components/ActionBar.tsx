'use client';

/**
 * ActionBar — renders the legal actions for the current FSM state.
 * The server FSM is the authority; this is its remote control (spec §3.12:
 * "illegal actions never mutate the ledger" — the bar simply won't offer them).
 */

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { BOARD } from '@/lib/engine/catalog';
import type { PublicState, PublicPlayer } from '@/lib/engine/engine';

type Act = (action: { type: string } & Record<string, unknown>) => void;

/** Re-renders every 250ms with the current time (React-blessed pattern). */
function useNow(): number {
  return useSyncExternalStore(
    (cb) => {
      const t = setInterval(cb, 250);
      return () => clearInterval(t);
    },
    () => Date.now(),
    () => 0,
  );
}

export function useCountdown(deadline: number | null): number {
  const now = useNow();
  if (deadline == null || now === 0) return 0;
  return Math.max(0, deadline - now);
}

export function ActionBar({
  state, me, isMyTurn, act, onManage, onTrade,
}: {
  state: PublicState;
  me: PublicPlayer | null;
  isMyTurn: boolean;
  act: Act;
  onManage: () => void;
  onTrade: () => void;
}) {
  const turnPlayer = state.players.find((p) => p.id === state.turnPlayerId);
  const remaining = useCountdown(state.turnDeadline);
  const pct = state.turnDeadline ? Math.min(100, (remaining / 45_000) * 100) : 0;

  if (state.phase === 'LOBBY') return <LobbyBar state={state} me={me} act={act} />;

  return (
    <div className="rounded-xl border border-line bg-card shadow-lg overflow-hidden">
      {/* turn strip */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-line/60">
        <span className="w-3 h-3 rounded-full border-2 border-white/80 shadow shrink-0" style={{ background: turnPlayer?.color }} />
        <span className="font-display font-semibold text-sm text-ink truncate">
          {state.phase === 'FINISHED'
            ? 'Game over'
            : turnPlayer
              ? `${turnPlayer.name}${isMyTurn ? ' — that\'s you' : "'s turn"}`
              : '—'}
        </span>
        <span className="ml-auto text-[11px] font-mono font-medium text-muted shrink-0">
          {state.fsm === 'AUCTION' ? 'AUCTION' : state.fsm.replace(/_/g, ' ')}
        </span>
        {state.turnDeadline && state.phase === 'IN_PROGRESS' && (
          <span className={`text-xs font-bold font-mono tabular-nums ${remaining < 10_000 ? 'text-danger animate-pulse' : 'text-emerald'}`}>
            {Math.ceil(remaining / 1000)}s
          </span>
        )}
      </div>
      {/* timer bar */}
      {state.turnDeadline && state.phase === 'IN_PROGRESS' && state.fsm !== 'AUCTION' && (
        <div className="h-1.5 bg-hive">
          <div className={`h-full transition-[width] duration-300 ${remaining < 10_000 ? 'bg-danger' : 'bg-emerald'}`}
            style={{ width: `${pct}%` }} />
        </div>
      )}

      {/* debt banner */}
      {state.pendingDebt && (
        <div className="bg-danger text-white px-3 py-2 flex items-center gap-2">
          <span className="font-bold text-sm">
            {isMyTurn
              ? `You owe $${state.pendingDebt.amount} — sell or mortgage to raise it, or declare bankruptcy`
              : `${turnPlayer?.name} owes $${state.pendingDebt.amount} — resolving`}
          </span>
          {isMyTurn && (
            <button onClick={onManage} className="ml-auto bg-white text-danger font-bold text-xs px-3 py-1.5 rounded-lg">Raise cash</button>
          )}
          {isMyTurn && (
            <button onClick={() => act({ type: 'declareBankruptcy' })}
              className="bg-black/30 hover:bg-black/50 text-white font-bold text-xs px-3 py-1.5 rounded-lg">Bankrupt</button>
          )}
        </div>
      )}

      {/* auction bar */}
      {state.fsm === 'AUCTION' && state.auction && <AuctionBar state={state} me={me} act={act} />}

      {/* context controls */}
      <div className="flex flex-wrap items-center gap-2 p-3">
        {state.phase === 'FINISHED' ? (
          <GameOverBar state={state} />
        ) : !isMyTurn ? (
          <span className="text-sm font-medium text-muted">
            {state.fsm === 'AUCTION' ? '' : 'Waiting…'}
          </span>
        ) : (
          <MyControls state={state} me={me} act={act} onManage={onManage} onTrade={onTrade} />
        )}
      </div>
    </div>
  );
}

function LobbyBar({ state, me, act }: { state: PublicState; me: PublicPlayer | null; act: Act }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl border border-line bg-card shadow-lg p-4 flex flex-wrap items-center gap-3">
      <div className="font-display font-semibold text-ink">
        Lobby · {state.players.length}/6 seated
        <span className="ml-2 text-xs font-medium text-muted">
          need at least 2 to start
        </span>
      </div>
      <button
        onClick={() => {
          navigator.clipboard?.writeText(`${location.origin}/room/${location.pathname.split('/').pop()}`).catch(() => {});
          setCopied(true); setTimeout(() => setCopied(false), 1500);
        }}
        className="ml-auto text-xs font-bold bg-raised hover:bg-line/60 text-ink px-3 py-2 rounded-lg border border-line transition-colors">
        {copied ? 'Link copied!' : 'Copy invite link'}
      </button>
      {me?.id === state.hostPlayerId && (
        <button onClick={() => act({ type: 'startGame' })}
          disabled={state.players.length < 2}
          className="bg-keplar hover:bg-[#2E5CFF] disabled:opacity-40 disabled:cursor-not-allowed text-white font-display font-semibold px-5 py-2 rounded-lg transition-colors">
          Start the game
        </button>
      )}
      {me?.id !== state.hostPlayerId && (
        <span className="text-xs font-medium text-muted">Waiting for the host to start…</span>
      )}
    </div>
  );
}

function MyControls({
  state, me, act, onManage, onTrade,
}: {
  state: PublicState; me: PublicPlayer | null; act: Act; onManage: () => void; onTrade: () => void;
}) {
  const s = (id: number) => BOARD[id];
  const buySpace = state.pendingBuy ? s(state.pendingBuy.spaceId) : null;
  const buyPrice = buySpace && 'price' in buySpace ? (buySpace as { price: number }).price : 0;

  switch (state.fsm) {
    case 'PRE_ROLL':
      return (
        <>
          <button onClick={() => act({ type: 'roll' })}
            className="bg-keplar hover:bg-[#2E5CFF] text-white font-display font-semibold px-6 py-2.5 rounded-lg shadow text-base transition-colors">
            Roll dice
          </button>
          <GhostButton onClick={onManage}>Manage</GhostButton>
          <GhostButton onClick={onTrade}>Trade</GhostButton>
        </>
      );
    case 'JAIL_CHOICE':
      return (
        <>
          <span className="text-xs font-medium text-muted mr-1">In Jail · {me?.jailAttemptsLeft} attempt(s) left</span>
          <button onClick={() => act({ type: 'roll' })} className="bg-keplar hover:bg-[#2E5CFF] text-white font-display font-semibold px-4 py-2 rounded-lg transition-colors">
            Roll for doubles
          </button>
          <GhostButton onClick={() => act({ type: 'payJailFine' })} disabled={me ? me.cash < 50 : true}>Pay $50</GhostButton>
          <GhostButton onClick={() => act({ type: 'useGOOJF' })} disabled={me ? me.goojfCards < 1 : true}>
            Use GOOJF{me && me.goojfCards > 0 ? ` (${me.goojfCards})` : ''}
          </GhostButton>
          <GhostButton onClick={onManage}>Manage</GhostButton>
          <GhostButton onClick={onTrade}>Trade</GhostButton>
        </>
      );
    case 'LANDING_BUY':
      return (
        <>
          <span className="text-sm font-semibold text-ink">{buySpace?.name} — <span className="font-mono">${buyPrice}</span></span>
          <button onClick={() => act({ type: 'buy' })} disabled={me ? me.cash < buyPrice : true}
            className="bg-emerald hover:bg-[#41d493] disabled:opacity-40 text-[#02291a] font-display font-semibold px-5 py-2.5 rounded-lg shadow transition-colors">
            Buy ${buyPrice}
          </button>
          <GhostButton onClick={() => act({ type: 'decline' })}>
            {state.houseRules.noAuctions ? 'Leave it' : 'Decline → auction'}
          </GhostButton>
        </>
      );
    case 'POST_MOVE_ASSETS':
      return (
        <>
          <button onClick={() => act({ type: 'endTurn' })}
            className="bg-raised hover:bg-line/60 border border-line text-ink font-display font-semibold px-6 py-2.5 rounded-lg shadow transition-colors">
            End turn
          </button>
          <GhostButton onClick={onManage}>Manage</GhostButton>
          <GhostButton onClick={onTrade}>Trade</GhostButton>
        </>
      );
    case 'BANKRUPTCY_RESOLVE':
      return (
        <>
          <GhostButton onClick={onManage}>Sell / mortgage</GhostButton>
          <button onClick={() => act({ type: 'declareBankruptcy' })}
            className="bg-danger/80 hover:bg-danger text-white font-bold px-4 py-2 rounded-lg transition-colors">
            Declare bankruptcy
          </button>
        </>
      );
    default:
      return <span className="text-sm font-medium text-muted">Resolving…</span>;
  }
}

function AuctionBar({ state, me, act }: { state: PublicState; me: PublicPlayer | null; act: Act }) {
  const auction = state.auction!;
  const space = BOARD[auction.spaceId];
  const remaining = useCountdown(auction.closesAt);
  const pct = Math.min(100, (remaining / 15_000) * 100);
  const [amount, setAmount] = useState(auction.highBid + 10);
  const highBidder = state.players.find((p) => p.id === auction.highBidderId);

  return (
    <div className="bg-seed/10 border-b border-line/60 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-display font-semibold text-sm text-seed">Auction · {space.name}</span>
        <span className="text-xs font-medium text-muted">
          High bid: {auction.highBid > 0 ? `$${auction.highBid} (${highBidder?.name})` : 'none — starts at $1'}
        </span>
        <span className={`ml-auto text-xs font-bold font-mono tabular-nums ${remaining < 5000 ? 'text-danger animate-pulse' : 'text-ink'}`}>
          {Math.ceil(remaining / 1000)}s
        </span>
      </div>
      <div className="h-1.5 mt-1 bg-hive rounded overflow-hidden">
        <div className="h-full bg-seed transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <input
          type="number" min={Math.max(1, auction.highBid + 1)} max={me?.cash ?? 0}
          value={amount}
          onChange={(e) => setAmount(Number(e.target.value))}
          className="w-24 rounded-lg border border-line px-2 py-1.5 font-mono font-bold text-sm bg-hive text-ink"
        />
        {[10, 50, 100].map((inc) => (
          <button key={inc} onClick={() => setAmount(auction.highBid + inc)}
            className="text-[11px] font-bold bg-raised hover:bg-line/60 px-2 py-1.5 rounded-lg text-ink border border-line transition-colors">
            +${inc}
          </button>
        ))}
        <button onClick={() => act({ type: 'bid', amount })}
          disabled={!me || amount <= auction.highBid || amount > me.cash}
          className="bg-emerald hover:bg-[#41d493] disabled:opacity-40 text-[#02291a] font-display font-semibold text-sm px-4 py-1.5 rounded-lg transition-colors">
          Bid ${amount}
        </button>
        <GhostButton onClick={() => act({ type: 'passBid' })}>Pass</GhostButton>
        <span className="text-[11px] font-medium text-muted">your cash: <span className="font-mono text-emerald">${me?.cash}</span></span>
      </div>
    </div>
  );
}

function GameOverBar({ state }: { state: PublicState }) {
  const winner = state.players.find((p) => p.id === state.winnerPlayerId);
  return (
    <div className="w-full flex items-center gap-3">
      {winner ? (
        <>
          <span className="w-4 h-4 rounded-full border-2 border-white/80 shadow" style={{ background: winner.color }} />
          <span className="font-display font-semibold text-lg text-ink">
            {winner.name} keeps the hive — winner!
          </span>
        </>
      ) : (
        <span className="font-display font-semibold text-lg text-ink">Game archived</span>
      )}
      <Link href="/" className="ml-auto bg-emerald hover:bg-[#41d493] text-[#02291a] font-display font-semibold px-4 py-2 rounded-lg transition-colors">
        New table
      </Link>
    </div>
  );
}

function GhostButton({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className="bg-raised/60 hover:bg-raised disabled:opacity-40 disabled:cursor-not-allowed text-ink font-medium text-sm px-4 py-2 rounded-lg border border-line/70 transition-colors">
      {children}
    </button>
  );
}
