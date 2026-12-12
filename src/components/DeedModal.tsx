'use client';

import { BOARD, type StreetData } from '@/lib/engine/catalog';
import { GROUPS } from '@/lib/engine/catalog';
import type { PublicState } from '@/lib/engine/engine';
import { GROUP_COLORS } from './Board';

export function DeedModal({ spaceId, state, onClose }: { spaceId: number; state: PublicState; onClose: () => void }) {
  const s = BOARD[spaceId];
  if (s.type !== 'street' && s.type !== 'railroad' && s.type !== 'utility') return null;
  const prop = state.properties[spaceId];
  const owner = prop?.ownerId != null ? state.players.find((p) => p.id === prop.ownerId) : null;
  const price = 'price' in s ? (s as { price: number }).price : 0;
  const street = s.type === 'street' ? (s as StreetData) : null;
  const groupComplete = street && GROUPS[street.group].every((sid) => state.properties[sid].ownerId === prop?.ownerId && prop?.ownerId !== null);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card rounded-xl border border-line shadow-2xl max-w-sm w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}>
        {/* title */}
        <div className="px-5 py-3 text-center border-b border-line/60">
          <div className="eyebrow text-muted">Title Deed</div>
          <div className="font-display font-semibold text-lg text-ink leading-tight mt-0.5">{s.name.toUpperCase()}</div>
          {street && (
            <div className="mt-1 inline-block px-6 py-0.5 rounded text-[10px] font-bold text-white"
              style={{ background: GROUP_COLORS[street.group] }}>
              {street.group.toUpperCase()}{groupComplete ? ' · COMPLETE GROUP' : ''}
            </div>
          )}
        </div>

        <div className="px-5 py-4 space-y-1 text-sm font-medium text-ink">
          {street && (
            <table className="w-full">
              <tbody>
                {street.rents.map((r, i) => (
                  <tr key={i} className={prop?.houses === i && prop?.ownerId !== null ? 'bg-seed/25 font-bold' : ''}>
                    <td className="py-0.5">{i === 0 ? 'Site rent' : i === 5 ? 'With hotel' : `With ${i} house${i > 1 ? 's' : ''}`}</td>
                    <td className="text-right py-0.5 font-mono">${r}</td>
                  </tr>
                ))}
                <tr><td colSpan={2} className="pt-2 text-xs text-muted">Houses cost <span className="font-mono">${street.houseCost}</span> each · hotels <span className="font-mono">${street.houseCost}</span></td></tr>
              </tbody>
            </table>
          )}
          {s.type === 'railroad' && (
            <table className="w-full"><tbody>
              {[25, 50, 100, 200].map((r, i) => (
                <tr key={i}><td className="py-0.5">{i + 1} line{i ? 's' : ''} owned</td><td className="text-right font-mono">${r}</td></tr>
              ))}
            </tbody></table>
          )}
          {s.type === 'utility' && (
            <p>One utility: rent is 4× the dice roll. Both utilities: 10× the dice roll.</p>
          )}
          <div className="pt-2 border-t border-line/40 text-xs space-y-0.5">
            <div className="flex justify-between"><span className="text-muted">Price</span><span className="font-mono font-bold">${price}</span></div>
            <div className="flex justify-between"><span className="text-muted">Mortgage value</span><span className="font-mono">${Math.floor(price / 2)}</span></div>
            {street && prop?.houses !== undefined && prop?.houses > 0 && (
              <div className="flex justify-between"><span className="text-muted">Buildings</span><span>{prop.houses === 5 ? 'Hotel' : `${prop.houses} house(s)`}</span></div>
            )}
            <div className="flex justify-between items-center">
              <span className="text-muted">Owner</span>
              <span className="font-bold" style={{ color: owner?.color }}>
                {prop?.mortgaged ? 'MORTGAGED' : owner ? owner.name : 'The Bank'}
              </span>
            </div>
          </div>
        </div>

        <button onClick={onClose} className="w-full py-2.5 bg-raised hover:bg-line/60 text-ink font-medium transition-colors border-t border-line/40">
          Close
        </button>
      </div>
    </div>
  );
}
