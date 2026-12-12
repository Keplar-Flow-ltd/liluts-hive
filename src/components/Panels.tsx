'use client';

import type { PublicState } from '@/lib/engine/engine';
import { BOARD } from '@/lib/engine/catalog';

export function PlayerRail({ state, myId }: { state: PublicState; myId: number | null }) {
  const ordered = [...state.players].sort((a, b) => a.seat - b.seat);
  return (
    <div className="space-y-2">
      {ordered.map((p) => {
        const isTurn = state.turnPlayerId === p.id;
        const deeds = Object.entries(state.properties).filter(([, pr]) => pr.ownerId === p.id).length;
        return (
          <div key={p.id}
            className={`rounded-xl px-3 py-2 border transition-all
              ${p.bankrupt ? 'opacity-40 grayscale border-line/40 bg-card/50' :
                isTurn ? 'border-keplar bg-raised shadow-[0_0_14px_rgba(25,74,255,0.35)] scale-[1.02]' :
                'border-line/70 bg-card'}`}>
            <div className="flex items-center gap-2">
              <span className="w-4 h-4 rounded-full border-2 border-white/80 shadow shrink-0" style={{ background: p.color }} />
              <span className="font-display font-semibold text-sm text-ink truncate">
                {p.name}{p.id === myId ? ' (you)' : ''}
              </span>
              {isTurn && <span className="ml-auto text-[10px] font-bold text-cyan animate-pulse">● TURN</span>}
              {p.bankrupt && <span className="ml-auto text-[10px] font-bold text-muted">BANKRUPT</span>}
              {!p.connected && !p.bankrupt && <span className="ml-auto text-[10px] font-medium text-muted" title="disconnected">◌</span>}
            </div>
            <div className="mt-1 flex items-center gap-3 text-[11px] font-medium text-muted">
              <span className="font-mono font-bold text-emerald">${p.cash}</span>
              <span className="font-mono">{deeds} deeds</span>
              {p.goojfCards > 0 && <span className="font-mono text-seed">{p.goojfCards} GOOJF</span>}
              {p.inJail && <span className="text-danger font-bold">JAIL {p.jailAttemptsLeft}</span>}
              <span className="ml-auto text-right truncate">{BOARD[p.position].name}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function LogPanel({ state }: { state: PublicState }) {
  const entries = [...state.log].reverse();
  return (
    <div className="rounded-xl border border-line/70 bg-card p-3 h-56 lg:h-auto lg:flex-1 overflow-y-auto">
      <div className="eyebrow text-muted mb-2">Table log</div>
      <div className="space-y-1">
        {entries.map((e) => (
          <div key={e.seq} className="text-[11px] leading-snug text-muted font-medium border-b border-line/30 pb-1">
            {e.text}
          </div>
        ))}
        {entries.length === 0 && <div className="text-[11px] text-muted/60">The hive is quiet…</div>}
      </div>
    </div>
  );
}
