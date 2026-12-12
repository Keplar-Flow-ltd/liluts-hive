'use client';

/**
 * Monopoly Voice — client realtime hook.
 * SSE subscribe (state events), snapshot resync on gap/reconnect (spec §5.2),
 * idempotent action dispatch (actionId, spec Table 4).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PublicState } from '@/lib/engine/engine';
import type { GameAction } from '@/lib/engine/types';

export interface Identity {
  roomId: string;
  playerId: number;
  token: string;
  name: string;
}

function loadIdentity(roomId: string): Identity | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`mv:${roomId}`);
    return raw ? (JSON.parse(raw) as Identity) : null;
  } catch { return null; }
}

function saveIdentity(identity: Identity) {
  try { localStorage.setItem(`mv:${identity.roomId}`, JSON.stringify(identity)); } catch { /* private mode */ }
}

export function useGame(roomId: string) {
  const [state, setState] = useState<PublicState | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [identityLoaded, setIdentityLoaded] = useState(false);
  const [connected, setConnected] = useState(false);
  const [roomMissing, setRoomMissing] = useState(false);
  const [lastError, setLastError] = useState<{ code: string; message: string } | null>(null);
  const identityRef = useRef<Identity | null>(null);

  useEffect(() => {
    identityRef.current = identity;
  }, [identity]);

  useEffect(() => {
    // localStorage is client-only; hydrating identity after mount avoids
    // SSR mismatch — this effect runs exactly once per roomId.
    const id = loadIdentity(roomId);
    if (id) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIdentity(id);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIdentityLoaded(true);
  }, [roomId]);

  // reconnect or join
  const join = useCallback(async (name: string): Promise<{ ok: boolean; error?: string }> => {
    const stored = loadIdentity(roomId);
    const body = stored
      ? { name, playerId: stored.playerId, token: stored.token }
      : { name };
    try {
      const res = await fetch(`/api/rooms/${roomId}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!data.ok) return { ok: false, error: data.error };
      const id: Identity = { roomId, playerId: data.playerId, token: data.token, name };
      saveIdentity(id);
      setIdentity(id);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Network error' };
    }
  }, [roomId]);

  // SSE subscribe once identity exists
  useEffect(() => {
    if (!identity) return;
    let es: EventSource | null = null;
    let stopped = false;
    let retry = 0;

    const refetchSnapshot = async () => {
      try {
        const res = await fetch(`/api/rooms/${roomId}/snapshot`);
        if (res.status === 404) { setRoomMissing(true); return; }
        const data = await res.json();
        if (data.ok) setState(data.state);
      } catch { /* offline */ }
    };

    const connect = () => {
      if (stopped) return;
      es = new EventSource(`/api/rooms/${roomId}/stream?playerId=${identity.playerId}`);
      es.addEventListener('state', (ev) => {
        try {
          const payload = JSON.parse((ev as MessageEvent).data);
          setState(payload.state);
          setConnected(true);
          retry = 0;
        } catch { /* bad frame */ }
      });
      es.onerror = () => {
        setConnected(false);
        es?.close();
        if (stopped) return;
        retry += 1;
        if (retry > 3) refetchSnapshot();
        setTimeout(connect, Math.min(1000 * 2 ** retry, 8000));
      };
    };
    connect();

    return () => {
      stopped = true;
      es?.close();
      setConnected(false);
    };
  }, [identity, roomId]);

  // dispatch an action (auto-fills identity + actionId)
  const act = useCallback(async (action: { type: string } & Record<string, unknown>) => {
    const id = identityRef.current;
    if (!id) return;
    const full = {
      ...action,
      playerId: action.playerId ?? id.playerId,
      token: action.token ?? id.token,
      actionId: action.actionId ?? crypto.randomUUID(),
    } as GameAction;
    try {
      const res = await fetch(`/api/rooms/${roomId}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(full),
      });
      const data = await res.json();
      if (!data.ok && data.error) {
        setLastError(data.error);
        setTimeout(() => setLastError(null), 4000);
      }
    } catch {
      setLastError({ code: 'NET', message: 'Network error — try again' });
      setTimeout(() => setLastError(null), 4000);
    }
  }, [roomId]);

  return {
    state, identity, identityLoaded, connected, roomMissing, lastError,
    join, act,
    me: identity && state ? state.players.find((p) => p.id === identity.playerId) ?? null : null,
    isMyTurn: identity && state ? state.turnPlayerId === identity.playerId : false,
  };
}
