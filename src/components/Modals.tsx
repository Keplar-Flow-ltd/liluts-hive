'use client';

/**
 * ManageModal — build / sell / mortgage / redeem during your turn window.
 * TradeModal — propose a trade (deeds, cash, GOOJF both directions).
 * The server validates everything atomically; this UI just builds the offer.
 */

import { useState } from 'react';
import { BOARD, GROUPS, type Group } from '@/lib/engine/catalog';
import type { PublicState, PublicPlayer } from '@/lib/engine/engine';
import type { TradeItem } from '@/lib/engine/types';
import { GROUP_COLORS } from './Board';

export function ManageModal({
  state, me, act, onClose,
}: {
  state: PublicState; me: PublicPlayer; act: (a: never) => void;
  onClose: () => void;
}) {
  const myStreets = (Object.entries(state.properties) as [string, { ownerId: number | null; houses: number; mortgaged: boolean }][])
    .map(([sid, prop]) => ({ sid: Number(sid), prop, space: BOARD[Number(sid)] }))
    .filter(({ prop, space }) => prop.ownerId === me.id && space.type === 'street')
    .sort((a, b) => a.sid - b.sid);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card rounded-xl border border-line shadow-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-raised border-b border-line text-ink px-5 py-3 flex items-center z-10">
          <span className="font-display font-semibold text-lg">Manage assets</span>
          <span className="ml-auto font-mono font-bold text-seed">${me.cash}</span>
          <button onClick={onClose} className="ml-4 text-xl leading-none text-muted hover:text-ink transition-colors">×</button>
        </div>

        {myStreets.length === 0 && (
          <p className="p-5 text-sm font-medium text-muted">You own no streets yet. Buy some, then come back.</p>
        )}

        <div className="divide-y divide-line/40">
          {myStreets.map(({ sid, prop, space }) => {
            const street = space as { name: string; group: Group; price: number; houseCost: number };
            const group = GROUPS[street.group];
            const groupComplete = group.every((g) => state.properties[g].ownerId === me.id);
            const anyMortgaged = group.some((g) => state.properties[g].mortgaged);
            const minHouses = Math.min(...group.map((g) => state.properties[g].houses));
            const maxHouses = Math.max(...group.map((g) => state.properties[g].houses));
            const canBuildHere = groupComplete && !anyMortgaged && prop.houses < 5 && prop.houses === minHouses && me.cash >= street.houseCost &&
              (prop.houses === 4 ? state.bank.hotels > 0 : state.bank.houses > 0);
            const canSellHere = prop.houses > 0 && prop.houses === maxHouses &&
              (prop.houses === 5 ? state.bank.houses >= 4 : true);
            const redeemCost = Math.ceil(Math.floor(street.price / 2) * 1.1);

            return (
              <div key={sid} className="px-5 py-3 flex flex-wrap items-center gap-2">
                <span className="w-2.5 h-8 rounded" style={{ background: GROUP_COLORS[street.group] }} />
                <div className="min-w-36">
                  <div className="font-semibold text-sm text-ink">{street.name}</div>
                  <div className="text-[11px] font-medium text-muted">
                    {prop.mortgaged ? 'MORTGAGED' : prop.houses === 5 ? 'Hotel' : `${prop.houses} house(s)`}
                    {!groupComplete && ' · group incomplete'}
                  </div>
                </div>
                <div className="ml-auto flex flex-wrap gap-1.5">
                  <MiniBtn color="#33C481" disabled={!canBuildHere} title={prop.houses === 4 ? 'Build hotel' : 'Build house'}
                    onClick={() => act({ type: 'build', spaceId: sid } as never)}>
                    {prop.houses === 4 ? 'Hotel' : 'Build'} −${street.houseCost}
                  </MiniBtn>
                  <MiniBtn color="#FD6925" disabled={!canSellHere} title="Sell building (half price)"
                    onClick={() => act({ type: 'sellHouse', spaceId: sid } as never)}>
                    Sell +${Math.floor(street.houseCost / 2)}
                  </MiniBtn>
                  {!prop.mortgaged ? (
                    <MiniBtn color="#2CC7F4" disabled={prop.houses > 0} title={prop.houses > 0 ? 'Sell buildings first' : 'Mortgage for half price'}
                      onClick={() => act({ type: 'mortgage', spaceId: sid } as never)}>
                      Mortgage +${Math.floor(street.price / 2)}
                    </MiniBtn>
                  ) : (
                    <MiniBtn color="#194AFF" disabled={me.cash < redeemCost} title="Lift mortgage (principal + 10%)"
                      onClick={() => act({ type: 'redeem', spaceId: sid } as never)}>
                      Redeem −${redeemCost}
                    </MiniBtn>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3 text-[11px] font-medium text-muted border-t border-line/40">
          Houses must be built and sold evenly (gap ≤ 1 within a color group) · bank pools: <span className="font-mono text-ink">{state.bank.houses}</span> houses, <span className="font-mono text-ink">{state.bank.hotels}</span> hotels
        </div>
      </div>
    </div>
  );
}

export function TradeModal({
  state, me, act, onClose,
}: {
  state: PublicState; me: PublicPlayer; act: (a: never) => void; onClose: () => void;
}) {
  const partners = state.players.filter((p) => !p.bankrupt && p.id !== me.id);
  const [partnerId, setPartnerId] = useState<number | null>(partners[0]?.id ?? null);
  const partner = partners.find((p) => p.id === partnerId) ?? null;

  const deedsOf = (pid: number) =>
    Object.entries(state.properties)
      .filter(([, pr]) => pr.ownerId === pid)
      .map(([sid, pr]) => ({ sid: Number(sid), mortgaged: pr.mortgaged, houses: pr.houses, space: BOARD[Number(sid)] }))
      .filter((d) => d.houses === 0)
      .sort((a, b) => a.sid - b.sid);

  const [giveDeeds, setGiveDeeds] = useState<Set<number>>(new Set());
  const [askDeeds, setAskDeeds] = useState<Set<number>>(new Set());
  const [giveCash, setGiveCash] = useState(0);
  const [askCash, setAskCash] = useState(0);
  const [giveCards, setGiveCards] = useState(0);
  const [askCards, setAskCards] = useState(0);

  const toggle = (set: Set<number>, sid: number, update: (s: Set<number>) => void) => {
    const next = new Set(set);
    if (next.has(sid)) next.delete(sid); else next.add(sid);
    update(next);
  };

  const submit = () => {
    if (!partner) return;
    const give: TradeItem = { spaceIds: [...giveDeeds], cash: giveCash, goojfCards: giveCards };
    const ask: TradeItem = { spaceIds: [...askDeeds], cash: askCash, goojfCards: askCards };
    act({ type: 'proposeTrade', toPlayerId: partner.id, give, ask } as never);
    onClose();
  };

  const empty = giveDeeds.size === 0 && askDeeds.size === 0 && giveCash === 0 && askCash === 0 && giveCards === 0 && askCards === 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card rounded-xl border border-line shadow-2xl max-w-3xl w-full max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-raised border-b border-line text-ink px-5 py-3 flex items-center z-10">
          <span className="font-display font-semibold text-lg">Propose a trade</span>
          <button onClick={onClose} className="ml-auto text-xl leading-none text-muted hover:text-ink transition-colors">×</button>
        </div>

        <div className="p-5">
          <label className="eyebrow text-muted">Trade with</label>
          <select value={partnerId ?? ''} onChange={(e) => { setPartnerId(Number(e.target.value)); setAskDeeds(new Set()); setAskCash(0); setAskCards(0); }}
            className="w-full mt-1 mb-4 rounded-lg border border-line px-3 py-2 font-medium bg-hive text-ink">
            {partners.map((p) => <option key={p.id} value={p.id}>{p.name} — ${p.cash}</option>)}
          </select>

          <div className="grid md:grid-cols-2 gap-4">
            {/* give */}
            <div className="rounded-xl border border-line/60 p-3 bg-hive/60">
              <div className="font-semibold text-sm mb-2 text-ink">You give</div>
              <DeedList deeds={deedsOf(me.id)} selected={giveDeeds} onToggle={(sid) => toggle(giveDeeds, sid, setGiveDeeds)} />
              <div className="mt-2 flex items-center gap-2">
                <span className="text-xs font-medium text-muted">Cash</span>
                <input type="number" min={0} max={me.cash} value={giveCash}
                  onChange={(e) => setGiveCash(Math.max(0, Math.min(me.cash, Number(e.target.value))))}
                  className="w-24 rounded border border-line px-2 py-1 font-mono font-bold text-sm bg-hive text-ink" />
                {me.goojfCards > 0 && (
                  <>
                    <span className="text-xs font-medium text-muted">GOOJF</span>
                    <input type="number" min={0} max={me.goojfCards} value={giveCards}
                      onChange={(e) => setGiveCards(Math.max(0, Math.min(me.goojfCards, Number(e.target.value))))}
                      className="w-16 rounded border border-line px-2 py-1 font-mono font-bold text-sm bg-hive text-ink" />
                  </>
                )}
              </div>
            </div>
            {/* ask */}
            <div className="rounded-xl border border-line/60 p-3 bg-hive/60">
              <div className="font-semibold text-sm mb-2 text-ink">You ask</div>
              {partner ? (
                <>
                  <DeedList deeds={deedsOf(partner.id)} selected={askDeeds} onToggle={(sid) => toggle(askDeeds, sid, setAskDeeds)} />
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-xs font-medium text-muted">Cash</span>
                    <input type="number" min={0} max={partner.cash} value={askCash}
                      onChange={(e) => setAskCash(Math.max(0, Math.min(partner.cash, Number(e.target.value))))}
                      className="w-24 rounded border border-line px-2 py-1 font-mono font-bold text-sm bg-hive text-ink" />
                    {partner.goojfCards > 0 && (
                      <>
                        <span className="text-xs font-medium text-muted">GOOJF</span>
                        <input type="number" min={0} max={partner.goojfCards} value={askCards}
                          onChange={(e) => setAskCards(Math.max(0, Math.min(partner.goojfCards, Number(e.target.value))))}
                          className="w-16 rounded border border-line px-2 py-1 font-mono font-bold text-sm bg-hive text-ink" />
                      </>
                    )}
                  </div>
                </>
              ) : <p className="text-sm text-muted">No one to trade with.</p>}
            </div>
          </div>

          <button onClick={submit} disabled={empty || !partner}
            className="mt-4 w-full bg-keplar hover:bg-[#2E5CFF] disabled:opacity-40 text-white font-display font-semibold py-3 rounded-xl transition-colors">
            Send offer (60s to respond)
          </button>
          <p className="mt-2 text-[11px] font-medium text-muted">
            Mortgaged deeds can be traded — the recipient pays a 10% transfer fee on receipt.
            Deeds with buildings must be sold back to the bank first.
          </p>
        </div>
      </div>
    </div>
  );
}

function DeedList({
  deeds, selected, onToggle,
}: {
  deeds: { sid: number; mortgaged: boolean; space: { name: string; type: string; group?: Group } }[];
  selected: Set<number>;
  onToggle: (sid: number) => void;
}) {
  if (deeds.length === 0) return <p className="text-xs font-medium text-muted py-1">No tradable deeds</p>;
  return (
    <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
      {deeds.map(({ sid, mortgaged, space }) => (
        <button key={sid} onClick={() => onToggle(sid)}
          className={`w-full flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs font-medium transition-colors
            ${selected.has(sid) ? 'border-keplar bg-keplar/15' : 'border-line/50 hover:border-line bg-hive'}`}>
          {space.group && <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: GROUP_COLORS[space.group] }} />}
          <span className="text-ink truncate">{space.name}</span>
          {mortgaged && <span className="ml-auto text-[9px] text-cyan font-bold">MORTGAGED</span>}
          {!mortgaged && selected.has(sid) && <span className="ml-auto text-keplar">✓</span>}
        </button>
      ))}
    </div>
  );
}

function MiniBtn({ children, onClick, disabled, color, title }: {
  children: React.ReactNode; onClick: () => void; disabled?: boolean; color: string; title?: string;
}) {
  return (
    <button onClick={onClick} disabled={disabled} title={title}
      className="text-[11px] font-bold text-white px-2.5 py-1.5 rounded-lg disabled:opacity-30 disabled:cursor-not-allowed whitespace-nowrap"
      style={{ background: disabled ? 'rgba(157,185,235,0.25)' : color }}>
      {children}
    </button>
  );
}
