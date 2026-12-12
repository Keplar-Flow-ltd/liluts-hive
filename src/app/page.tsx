'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export default function LandingPage() {
  const router = useRouter();
  const [hostName, setHostName] = useState('');
  const [joinName, setJoinName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [rules, setRules] = useState({ freeParkingPot: false, doubleGo: false, noAuctions: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createTable = async () => {
    setBusy(true); setError(null);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostName: hostName || 'Host', houseRules: rules }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
      // store host identity, then route
      localStorage.setItem(`mv:${data.roomId}`, JSON.stringify({
        roomId: data.roomId, playerId: data.playerId, token: data.token,
        name: hostName || 'Host',
      }));
      router.push(`/room/${data.roomId}`);
    } catch {
      setError('Could not create the table. Try again.');
      setBusy(false);
    }
  };

  const joinTable = async () => {
    const code = joinCode.trim().toUpperCase();
    if (code.length !== 4) { setError('Room codes are 4 characters.'); return; }
    setBusy(true); setError(null);
    try {
      const res = await fetch(`/api/rooms/${code}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: joinName || 'Player' }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
      localStorage.setItem(`mv:${code}`, JSON.stringify({
        roomId: code, playerId: data.playerId, token: data.token,
        name: joinName || 'Player',
      }));
      router.push(`/room/${code}`);
    } catch {
      setError('Room not found or full. Check the code.');
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen text-ink flex items-center justify-center p-4">
      <div className="w-full max-w-5xl">

        {/* Header */}
        <div className="text-center mb-10">
          <img src="/liluts-logo-lockup.svg" alt="liluts" className="h-12 md:h-14 mx-auto mb-6" />
          <h1 className="font-display font-semibold text-5xl md:text-7xl tracking-tight leading-none">
            HIVE<span className="text-seed">.</span>
          </h1>
          <p className="mt-3 text-muted max-w-xl mx-auto text-sm md:text-base">
            The little property game for voice channels — zero-install game night.
            A server-authoritative rules engine and networked rooms running on the
            same contracts the production Discord build ships.
          </p>
          {/* SDG badges — the liluts causes */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {[
              ['SDG 1', '#E5243B'], ['SDG 4', '#C51942'],
              ['SDG 8', '#A21942'], ['SDG 9', '#FD6925'],
            ].map(([label, color]) => (
              <span key={label} className="text-[10px] font-bold tracking-wide text-white/95 rounded-full px-3 py-1"
                style={{ background: color }}>
                {label}
              </span>
            ))}
          </div>
        </div>

        {error && (
          <div className="max-w-md mx-auto mb-6 bg-danger/15 border border-danger/50 text-[#ffb4b3] rounded-lg px-4 py-2 text-sm text-center">
            {error}
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-6">
          {/* Create */}
          <section className="bg-card rounded-2xl p-6 shadow-2xl border border-line">
            <h2 className="font-display font-semibold text-2xl mb-1">Create a table</h2>
            <p className="text-sm text-muted mb-4">You become the host. Share the 4-letter code.</p>
            <input
              value={hostName} onChange={(e) => setHostName(e.target.value)}
              placeholder="Your name" maxLength={24}
              className="w-full rounded-lg border border-line px-4 py-3 mb-4 bg-hive text-ink placeholder:text-muted/50 focus:outline-none focus:border-keplar font-medium transition-colors"
            />
            <div className="space-y-2 mb-5">
              <p className="eyebrow text-muted">House rules</p>
              <RuleToggle label="Free Perch pot" desc="Taxes and fees pile up; landing on Free Perch collects" checked={rules.freeParkingPot} onChange={(v) => setRules({ ...rules, freeParkingPot: v })} />
              <RuleToggle label="Double LAUNCH salary" desc="Passing or landing on LAUNCH pays $400" checked={rules.doubleGo} onChange={(v) => setRules({ ...rules, doubleGo: v })} />
              <RuleToggle label="No auctions" desc="Declined properties stay with the bank" checked={rules.noAuctions} onChange={(v) => setRules({ ...rules, noAuctions: v })} />
            </div>
            <button onClick={createTable} disabled={busy}
              className="w-full bg-keplar hover:bg-[#2E5CFF] disabled:opacity-50 text-white font-display font-semibold text-lg py-3 rounded-xl transition-colors">
              Open the table
            </button>
          </section>

          {/* Join */}
          <section className="bg-card rounded-2xl p-6 shadow-2xl border border-line">
            <h2 className="font-display font-semibold text-2xl mb-1">Join a table</h2>
            <p className="text-sm text-muted mb-4">Enter the code from a friend who opened one.</p>
            <input
              value={joinName} onChange={(e) => setJoinName(e.target.value)}
              placeholder="Your name" maxLength={24}
              className="w-full rounded-lg border border-line px-4 py-3 mb-3 bg-hive text-ink placeholder:text-muted/50 focus:outline-none focus:border-keplar font-medium transition-colors"
            />
            <input
              value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="CODE (e.g. KQX7)" maxLength={4}
              className="w-full rounded-lg border border-line px-4 py-3 mb-5 bg-hive text-ink placeholder:text-muted/50 focus:outline-none focus:border-keplar font-mono font-bold text-2xl tracking-[0.4em] text-center uppercase"
            />
            <button onClick={joinTable} disabled={busy}
              className="w-full bg-emerald hover:bg-[#41d493] disabled:opacity-50 text-[#02291a] font-display font-semibold text-lg py-3 rounded-xl transition-colors">
              Take a seat
            </button>
          </section>
        </div>

        <footer className="text-center mt-10 text-xs text-muted/70">
          <div className="text-muted">little, useful things</div>
          <div className="mt-1">
            Classic ruleset · server-authoritative · event-sourced ledger · 2–6 players ·
            HIVE is a community initiative of Keplar Flow Limited
          </div>
        </footer>
      </div>
    </main>
  );
}

function RuleToggle({ label, desc, checked, onChange }: { label: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" onClick={() => onChange(!checked)}
      className={`w-full flex items-start gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${checked ? 'border-keplar bg-keplar/10' : 'border-line/60 hover:border-line hover:bg-raised/50'}`}>
      <span className={`mt-0.5 h-5 w-5 shrink-0 rounded border flex items-center justify-center transition-colors ${checked ? 'bg-keplar border-keplar' : 'border-line bg-hive'}`}>
        {checked && <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 fill-white"><path d="M7.6 14.2 3.9 10.5l1.4-1.4 2.3 2.3 6.1-6.1 1.4 1.4z" /></svg>}
      </span>
      <span>
        <span className="block font-medium text-sm text-ink">{label}</span>
        <span className="block text-xs text-muted">{desc}</span>
      </span>
    </button>
  );
}
