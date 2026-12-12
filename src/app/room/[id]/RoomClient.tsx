'use client';

/**
 * The table — lobby → board → game over.
 * Everything renders from the server's authoritative state (spec §4.7:
 * "the client is a renderer, never an authority").
 */

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useGame } from '@/lib/client/useGame';
import { Board } from '@/components/Board';
import { PlayerRail, LogPanel } from '@/components/Panels';
import { ActionBar, useCountdown } from '@/components/ActionBar';
import { ManageModal, TradeModal } from '@/components/Modals';
import { BOARD } from '@/lib/engine/catalog';
import type { PublicState } from '@/lib/engine/engine';
import type { TradeItem } from '@/lib/engine/types';

export default function RoomClient() {
  const routeParams = useParams<{ id: string }>();
  const roomId = (routeParams?.id ?? '').toUpperCase();
  const { state, identity, identityLoaded, connected, roomMissing, lastError, join, act, me, isMyTurn } = useGame(roomId);
  const [manageOpen, setManageOpen] = useState(false);
  const [tradeOpen, setTradeOpen] = useState(false);
  const [joinName, setJoinName] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

  if (roomMissing) {
    return (
      <main className="min-h-screen text-ink flex items-center justify-center p-4">
        <div className="text-center">
          <img src="/liluts-hex-mark.svg" alt="" className="h-16 w-16 mx-auto mb-4" />
          <h1 className="font-display font-semibold text-2xl">Table {roomId} not found</h1>
          <p className="text-muted mt-2">It may have gone idle and archived. Open a new one.</p>
          <Link href="/" className="inline-block mt-6 bg-keplar hover:bg-[#2E5CFF] text-white font-display font-semibold px-6 py-3 rounded-xl transition-colors">Back to the lobby</Link>
        </div>
      </main>
    );
  }

  // join screen
  if (identityLoaded && !identity) {
    return (
      <main className="min-h-screen text-ink flex items-center justify-center p-4">
        <div className="bg-card rounded-2xl p-8 shadow-2xl border border-line w-full max-w-sm">
          <div className="text-center mb-6">
            <img src="/liluts-hex-mark.svg" alt="liluts" className="h-14 w-14 mx-auto mb-3" />
            <div className="font-display font-semibold text-3xl">HIVE<span className="text-seed">.</span></div>
            <div className="eyebrow text-muted mt-2">Table <span className="font-bold tracking-[0.3em] text-ink">{roomId}</span></div>
          </div>
          {joinError && <div className="mb-4 text-sm font-bold text-danger text-center">{joinError}</div>}
          <input
            value={joinName} onChange={(e) => setJoinName(e.target.value)}
            placeholder="Your name" maxLength={24} autoFocus
            onKeyDown={async (e) => {
              if (e.key === 'Enter') {
                const res = await join(joinName || 'Player');
                if (!res.ok) setJoinError(res.error ?? 'Could not join');
              }
            }}
            className="w-full rounded-lg border border-line px-4 py-3 mb-4 bg-hive text-ink placeholder:text-muted/50 focus:outline-none focus:border-keplar font-medium transition-colors"
          />
          <button
            onClick={async () => {
              const res = await join(joinName || 'Player');
              if (!res.ok) setJoinError(res.error ?? 'Could not join');
            }}
            className="w-full bg-keplar hover:bg-[#2E5CFF] text-white font-display font-semibold text-lg py-3 rounded-xl transition-colors">
            Take a seat
          </button>
        </div>
      </main>
    );
  }

  if (!state) {
    return (
      <main className="min-h-screen text-ink flex items-center justify-center">
        <div className="text-center">
          <img src="/liluts-hex-mark.svg" alt="" className="h-12 w-12 mx-auto mb-3 animate-pulse" />
          <div className="font-medium text-muted">Connecting to table {roomId}…</div>
        </div>
      </main>
    );
  }

  const pendingOfferToMe = state.trades.find(
    (t) => t.status === 'pending' && t.toPlayerId === identity?.playerId,
  );

  return (
    <main className="min-h-screen text-ink p-3 md:p-5">
      <div className="max-w-7xl mx-auto">

        {/* header */}
        <header className="flex flex-wrap items-center gap-3 mb-4">
          <img src="/liluts-hex-mark.svg" alt="liluts" className="h-8 w-8" />
          <div className="font-display font-semibold text-lg md:text-xl tracking-tight">
            HIVE<span className="text-seed">.</span>
            <span className="ml-2 text-[10px] font-mono font-medium text-muted/70 align-middle border border-line/60 rounded px-1.5 py-0.5">by liluts</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-bold">
            <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald shadow-[0_0_6px_#33C481]' : 'bg-danger animate-pulse'}`} />
            <span className="text-muted">{connected ? 'live' : 'reconnecting…'}</span>
          </div>
          <div className="ml-auto flex items-center gap-2 text-[11px] font-bold">
            <span className="text-muted eyebrow">code</span>
            <span className="tracking-[0.35em] bg-raised text-ink rounded px-2 py-1 font-mono font-bold border border-line">{roomId}</span>
            {state.houseRules.freeParkingPot && <RuleChip label="POT" />}
            {state.houseRules.doubleGo && <RuleChip label="LAUNCH ×2" />}
            {state.houseRules.noAuctions && <RuleChip label="NO AUCTION" />}
          </div>
        </header>

        {/* error toast */}
        {lastError && (
          <div className="mb-3 bg-danger/15 border border-danger/50 text-[#ffb4b3] rounded-lg px-4 py-2 text-sm font-bold">
            {lastError.message}
          </div>
        )}

        {/* pending trade offer addressed to me */}
        {pendingOfferToMe && <TradeOfferBanner offer={pendingOfferToMe} state={state} act={act} />}

        {/* main layout */}
        <div className="flex flex-col lg:flex-row gap-4">
          {/* board column */}
          <div className="flex-1 min-w-0">
            <div className="rounded-2xl border border-line bg-card p-2 md:p-3 shadow-2xl"
              style={{ backgroundImage: 'linear-gradient(145deg, #042052 0%, #03183E 60%, #02122f 100%)' }}>
              <Board state={state} />
            </div>
          </div>

          {/* sidebar */}
          <aside className="w-full lg:w-80 shrink-0 flex flex-col gap-4">
            <ActionBar
              state={state} me={me} isMyTurn={isMyTurn}
              act={act}
              onManage={() => setManageOpen(true)}
              onTrade={() => setTradeOpen(true)}
            />
            <PlayerRail state={state} myId={identity?.playerId ?? null} />
            <LogPanel state={state} />
          </aside>
        </div>

        <footer className="text-center mt-5 text-[11px] text-muted/70">
          <div>Server-authoritative · every action FSM-validated · event-sourced ledger</div>
          <div className="mt-0.5">HIVE is a community initiative of Keplar Flow Limited</div>
        </footer>
      </div>

      {/* modals */}
      {manageOpen && me && !me.bankrupt && state.fsm !== 'AUCTION' && state.phase === 'IN_PROGRESS' && (
        <ManageModal state={state} me={me} act={act as never} onClose={() => setManageOpen(false)} />
      )}
      {tradeOpen && me && !me.bankrupt && state.fsm !== 'AUCTION' && state.phase === 'IN_PROGRESS' && (
        <TradeModal state={state} me={me} act={act as never} onClose={() => setTradeOpen(false)} />
      )}
    </main>
  );
}

function RuleChip({ label }: { label: string }) {
  return (
    <span className="text-seed border border-seed/40 rounded px-1.5 py-0.5 font-mono">{label}</span>
  );
}

function TradeOfferBanner({ offer, state, act }: {
  offer: { id: string; fromPlayerId: number; give: TradeItem; ask: TradeItem; expiresAt: number };
  state: PublicState;
  act: (a: never) => void;
}) {
  const remaining = useCountdown(offer.expiresAt);
  const from = state.players.find((p) => p.id === offer.fromPlayerId);
  const fmt = (item: TradeItem) => {
    const parts: string[] = [];
    if (item.spaceIds.length) parts.push(item.spaceIds.map((s) => BOARD[s].name).join(', '));
    if (item.cash > 0) parts.push(`$${item.cash}`);
    if (item.goojfCards > 0) parts.push(`${item.goojfCards} GOOJF`);
    return parts.join(' + ') || 'nothing';
  };

  return (
    <div className="mb-3 rounded-xl border border-seed bg-seed/10 px-4 py-3 flex flex-wrap items-center gap-3">
      <span className="font-display font-semibold text-sm text-seed">Trade from {from?.name}</span>
      <span className="text-xs font-medium text-muted">
        You receive: <b className="text-emerald">{fmt(offer.give)}</b> · You give: <b className="text-danger">{fmt(offer.ask)}</b>
      </span>
      <span className="ml-auto text-xs font-bold tabular-nums font-mono text-seed">{Math.ceil(remaining / 1000)}s</span>
      <button onClick={() => act({ type: 'respondTrade', offerId: offer.id, accept: true } as never)}
        className="bg-emerald hover:bg-[#41d493] text-[#02291a] font-bold text-xs px-3 py-1.5 rounded-lg">Accept</button>
      <button onClick={() => act({ type: 'respondTrade', offerId: offer.id, accept: false } as never)}
        className="bg-raised hover:bg-line/60 text-ink font-bold text-xs px-3 py-1.5 rounded-lg border border-line">Decline</button>
    </div>
  );
}
