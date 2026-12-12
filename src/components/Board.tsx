'use client';

/**
 * The Board — 40-space layout in an 11×11 CSS grid, liluts Honeycomb Dark.
 * Spec §4.2 calls for a Canvas 2D layer in production; the prototype renders
 * the same catalog with CSS grid (responsive, no atlas needed). Tile data
 * comes from the typed catalog fixture; ownership state from the server.
 */

import { BOARD, GROUPS, type Group, type SpaceData, type StreetData } from '@/lib/engine/catalog';
import type { PublicState } from '@/lib/engine/engine';
import { useState } from 'react';
import { DeedModal } from './DeedModal';

/** liluts Honeycomb Dark v2 group colors (design-tokens.json). */
export const GROUP_COLORS: Record<Group, string> = {
  maroon: '#A21942', cyan: '#2CC7F4', red: '#E5243B', orange: '#FD6925',
  amber: '#F59E0B', steel: '#9DB9EB', emerald: '#33C481', keplar: '#194AFF',
};

function gridPos(id: number): { row: number; col: number; side: 'bottom' | 'left' | 'top' | 'right' | 'corner' } {
  if (id === 0) return { row: 11, col: 11, side: 'corner' };
  if (id === 10) return { row: 11, col: 1, side: 'corner' };
  if (id === 20) return { row: 1, col: 1, side: 'corner' };
  if (id === 30) return { row: 1, col: 11, side: 'corner' };
  if (id < 10) return { row: 11, col: 10 - (id - 1), side: 'bottom' };
  if (id < 20) return { row: 10 - (id - 11), col: 1, side: 'left' };
  if (id < 30) return { row: 1, col: 2 + (id - 21), side: 'top' };
  return { row: 2 + (id - 31), col: 11, side: 'right' };
}

function CornerContent({ s, state }: { s: SpaceData; state: PublicState }) {
  if (s.type === 'go') {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center text-center">
        <div className="text-[9px] font-bold leading-none text-muted">COLLECT $200</div>
        <div className="text-lg md:text-xl font-display font-semibold text-cyan leading-tight -rotate-12 my-0.5">LAUNCH</div>
        <div className="text-[7px] text-muted">→ PASS</div>
        {state.houseRules.doubleGo && <div className="text-[7px] font-bold text-emerald">×2 RULE ON</div>}
      </div>
    );
  }
  if (s.type === 'jail') {
    return (
      <div className="h-full w-full flex items-center justify-center text-center">
        <div>
          {/* hex cell bars */}
          <svg viewBox="0 0 24 24" className="h-5 w-5 md:h-6 md:w-6 mx-auto mb-0.5">
            <path d="M12 2 L21 7 L21 17 L12 22 L3 17 L3 7 Z" fill="none" stroke="#05307B" strokeWidth="2" />
            <path d="M8.5 7 V17 M12 5.5 V18.5 M15.5 7 V17" stroke="#9DB9EB" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <div className="text-[8px] font-bold leading-tight text-ink">IN JAIL /</div>
          <div className="text-[8px] font-bold leading-tight text-muted">JUST VISITING</div>
        </div>
      </div>
    );
  }
  if (s.type === 'freeParking') {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center text-center">
        <svg viewBox="0 0 24 24" className="h-5 w-5 md:h-6 md:w-6 mb-0.5">
          <path d="M12 2 L21 7 L21 17 L12 22 L3 17 L3 7 Z" fill="none" stroke="#05307B" strokeWidth="2" />
          <circle cx="12" cy="12" r="2.4" fill="#F59E0B" />
        </svg>
        <div className="text-[8px] font-bold text-ink">FREE PERCH</div>
        {state.houseRules.freeParkingPot && state.freeParkingPot > 0 && (
          <div className="text-[9px] font-black font-mono text-emerald">${state.freeParkingPot}</div>
        )}
      </div>
    );
  }
  return (
    <div className="h-full w-full flex flex-col items-center justify-center text-center">
      <svg viewBox="0 0 24 24" className="h-5 w-5 md:h-6 md:w-6 mb-0.5">
        <path d="M12 2 L21 7 L21 17 L12 22 L3 17 L3 7 Z" fill="none" stroke="#E5243B" strokeWidth="2" />
        <path d="M8 8 L16 16 M16 8 L8 16" stroke="#E5243B" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <div className="text-[8px] font-bold leading-tight text-ink">GO TO</div>
      <div className="text-[8px] font-bold leading-tight text-ink">JAIL</div>
    </div>
  );
}

function Tile({ s, state, onOpen }: { s: SpaceData; state: PublicState; onOpen: (id: number) => void }) {
  const pos = gridPos(s.id);
  const prop = state.properties[s.id];
  const owner = prop?.ownerId !== null && prop?.ownerId !== undefined
    ? state.players.find((p) => p.id === prop.ownerId) : null;
  const tokens = state.players.filter((p) => p.position === s.id && !p.bankrupt);
  const street = s.type === 'street' ? (s as StreetData) : null;
  const isPendingBuy = state.pendingBuy?.spaceId === s.id;
  const auctionHere = state.auction?.spaceId === s.id;

  const barPlacement =
    pos.side === 'bottom' ? 'top-0 left-0 right-0 h-[22%] border-b' :
    pos.side === 'top' ? 'bottom-0 left-0 right-0 h-[22%] border-t' :
    pos.side === 'left' ? 'right-0 top-0 bottom-0 w-[22%] border-l' :
    'left-0 top-0 bottom-0 w-[22%] border-r';

  const barRow =
    pos.side === 'left' || pos.side === 'right'
      ? 'flex-col'
      : 'flex-row';

  const houses = prop?.houses ?? 0;

  return (
    <button
      onClick={() => onOpen(s.id)}
      style={{
        gridRow: pos.row, gridColumn: pos.col,
        outline: owner ? `2.5px solid ${owner.color}` : undefined,
        outlineOffset: -2.5,
      }}
      className={`relative bg-hive border border-line overflow-hidden
        ${isPendingBuy || auctionHere ? 'ring-2 ring-cyan shadow-[0_0_10px_rgba(44,199,244,0.5)] animate-pulse' : ''}
        hover:bg-raised transition-colors`}
    >
      {/* color bar */}
      {street && (
        <div className={`absolute ${barPlacement} ${barRow} flex items-center justify-center gap-[2px] border-line/60`}
          style={{ background: GROUP_COLORS[street.group] }}>
          {houses > 0 && houses < 5 && Array.from({ length: houses }).map((_, i) => (
            <span key={i} className="w-[7px] h-[7px] md:w-2 md:h-2 bg-emerald border border-[#02291a] rounded-[1px]" />
          ))}
          {houses === 5 && <span className="w-3 h-3 md:w-3.5 md:h-3.5 bg-seed border border-[#7a4d05] rounded-[1px] flex items-center justify-center text-[6px] font-black text-[#3d2703]">H</span>}
        </div>
      )}

      {/* body */}
      <div className={
        pos.side === 'bottom' ? 'absolute inset-x-0 bottom-0 top-[22%] p-[2px] flex flex-col items-center justify-between' :
        pos.side === 'top' ? 'absolute inset-x-0 top-0 bottom-[22%] p-[2px] flex flex-col items-center justify-between' :
        pos.side === 'left' ? 'absolute inset-y-0 left-0 right-[22%] p-[2px] flex flex-col items-center justify-between' :
        pos.side === 'right' ? 'absolute inset-y-0 right-0 left-[22%] p-[2px] flex flex-col items-center justify-between' :
        'absolute inset-0'
      }>
        {pos.side !== 'corner' && (
          <>
            <div className={`text-[6.5px] md:text-[8px] font-medium leading-[1.1] text-center text-ink overflow-hidden ${pos.side === 'left' || pos.side === 'right' ? 'max-h-full' : 'line-clamp-2'}`}>
              {s.name.toUpperCase()}
            </div>
            <div className="text-[6.5px] md:text-[8px] font-bold font-mono text-muted">
              {'price' in s ? `$${(s as { price: number }).price}` : s.type === 'tax' ? `PAY $${s.amount}` : ''}
            </div>
          </>
        )}
        {pos.side === 'corner' && <CornerContent s={s} state={state} />}
      </div>

      {/* mortgage clip */}
      {prop?.mortgaged && (
        <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none"
          style={{ background: 'repeating-linear-gradient(45deg, rgba(5,48,123,0.75) 0 6px, rgba(2,16,41,0.55) 6px 12px)' }}>
          <span className="text-[7px] font-black text-muted bg-hive/90 border border-line px-1 rounded rotate-[-20deg]">MORTGAGED</span>
        </div>
      )}

      {/* owner chip */}
      {owner && (
        <span className="absolute z-20 w-2.5 h-2.5 md:w-3 md:h-3 rounded-full border border-hive shadow"
          style={{
            background: owner.color,
            [pos.side === 'left' ? 'left' : 'right']: 2,
            [pos.side === 'top' ? 'top' : 'bottom']: 2,
          } as React.CSSProperties}
        />
      )}

      {/* tokens */}
      <span className="absolute inset-0 z-20 flex flex-wrap items-center justify-center gap-[1px] pointer-events-none p-[2px]">
        {tokens.map((p) => (
          <span key={p.id}
            className={`w-3 h-3 md:w-3.5 md:h-3.5 rounded-full border border-white/90 shadow text-[6px] font-black text-white flex items-center justify-center
              ${state.turnPlayerId === p.id ? 'ring-2 ring-cyan animate-pulse' : ''}`}
            style={{ background: p.color }}>
            {p.name[0]?.toUpperCase()}
          </span>
        ))}
      </span>
    </button>
  );
}

export function Board({ state }: { state: PublicState }) {
  const [deedSpace, setDeedSpace] = useState<number | null>(null);
  const deed = deedSpace !== null ? BOARD[deedSpace] : null;

  return (
    <div className="relative w-full aspect-square select-none"
      style={{ gridTemplateColumns: '1.35fr repeat(9, 1fr) 1.35fr', gridTemplateRows: '1.35fr repeat(9, 1fr) 1.35fr', display: 'grid' }}>

      {/* tiles */}
      {BOARD.map((s) => (
        <Tile key={s.id} s={s} state={state} onOpen={setDeedSpace} />
      ))}

      {/* center — the hive */}
      <div style={{ gridRow: '2 / 11', gridColumn: '2 / 11' }}
        className="relative bg-hive border border-line/60 flex flex-col items-center justify-between p-2 md:p-4 overflow-hidden">

        {/* honeycomb texture */}
        <div className="absolute inset-0 opacity-60"
          style={{ backgroundImage: 'url(/honeycomb-pattern.svg)' }} />
        {/* glow */}
        <div className="absolute inset-0 pointer-events-none"
          style={{ background: 'radial-gradient(ellipse at 50% 38%, rgba(25,74,255,0.22) 0%, transparent 62%)' }} />

        {/* logo plate */}
        <div className="relative mt-1 md:mt-3 flex flex-col items-center">
          <img src="/liluts-hex-mark.svg" alt="liluts" className="h-8 w-8 md:h-12 md:w-12 mb-1 drop-shadow-[0_0_10px_rgba(25,74,255,0.6)]" />
          <div className="font-display font-semibold tracking-tight text-xl md:text-4xl leading-none text-ink">HIVE<span className="text-seed">.</span></div>
          <div className="eyebrow text-muted mt-0.5 hidden md:block">little, useful things</div>
        </div>

        {/* decks */}
        <div className="relative flex gap-2 md:gap-6 items-center justify-center">
          <div className="w-14 h-18 md:w-20 md:h-28 rounded-md border-2 flex flex-col items-center justify-center gap-1 shadow-lg"
            style={{ borderColor: '#2CC7F4', background: 'linear-gradient(160deg, #042052, #03183E)' }}>
            <svg viewBox="0 0 24 24" className="h-4 w-4 md:h-6 md:w-6">
              <path d="M12 2 L21 7 L21 17 L12 22 L3 17 L3 7 Z" fill="none" stroke="#2CC7F4" strokeWidth="2" />
              <path d="M9 13 C10 10, 14 15, 15 12" stroke="#2CC7F4" strokeWidth="1.6" fill="none" strokeLinecap="round" />
            </svg>
            <span className="text-[7px] md:text-[9px] font-bold tracking-wider text-cyan">WANDER</span>
          </div>
          <div className="w-14 h-18 md:w-20 md:h-28 rounded-md border-2 flex flex-col items-center justify-center gap-1 shadow-lg"
            style={{ borderColor: '#F59E0B', background: 'linear-gradient(160deg, #042052, #03183E)' }}>
            <svg viewBox="0 0 24 24" className="h-4 w-4 md:h-6 md:w-6">
              <path d="M12 2 L21 7 L21 17 L12 22 L3 17 L3 7 Z" fill="none" stroke="#F59E0B" strokeWidth="2" />
              <path d="M12 8 L14.6 10.9 L14 14.2 L12 13 L10 14.2 L9.4 10.9 Z" fill="#F59E0B" />
            </svg>
            <span className="text-[7px] md:text-[9px] font-bold tracking-wider text-seed text-center leading-tight">HIVE<br />CHEST</span>
          </div>
        </div>

        {/* dice + roll info */}
        <div className="relative mb-1 md:mb-3 flex flex-col items-center gap-1">
          {state.dice ? (
            <div className="flex gap-2">
              <Die face={state.dice.die1} />
              <Die face={state.dice.die2} />
            </div>
          ) : (
            <div className="text-[10px] md:text-xs font-medium text-muted">— waiting for the roll —</div>
          )}
          {state.pendingCard && (
            <div className="max-w-[85%] bg-card border border-line rounded-lg px-2 py-1 text-[8px] md:text-[10px] font-medium text-center text-ink shadow">
              <span className={state.pendingCard.deck === 'chance' ? 'text-cyan' : 'text-seed'}>
                {state.pendingCard.deck === 'chance' ? 'WANDER' : 'HIVE CHEST'}
              </span>{' '}{state.pendingCard.text}
            </div>
          )}
        </div>
      </div>

      {deed && <DeedModal spaceId={deed.id} state={state} onClose={() => setDeedSpace(null)} />}
    </div>
  );
}

const PIPS: Record<number, number[]> = {
  1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
};

export function Die({ face }: { face: number }) {
  return (
    <div className="w-8 h-8 md:w-10 md:h-10 bg-[#E6EEFA] rounded-lg shadow-md border border-line/40 grid grid-cols-3 grid-rows-3 p-1 gap-0">
      {Array.from({ length: 9 }).map((_, i) => (
        <span key={i} className={`rounded-full ${PIPS[face]?.includes(i) ? 'bg-hive' : ''}`} />
      ))}
    </div>
  );
}
