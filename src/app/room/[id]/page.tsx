import { Suspense } from 'react';
import RoomClient from './RoomClient';

/**
 * The table — lobby → board → game over. Everything renders from the
 * server's authoritative state (spec §4.7: "the client is a renderer,
 * never an authority"). Suspense keeps the dynamic client tree out of
 * the static prerender (Next 16 cacheComponents).
 */
export default function RoomPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen text-ink flex items-center justify-center">
          <div className="text-center">
            <img src="/liluts-hex-mark.svg" alt="" className="h-12 w-12 mx-auto mb-3 animate-pulse" />
            <div className="font-medium text-muted">Setting the table…</div>
          </div>
        </main>
      }
    >
      <RoomClient />
    </Suspense>
  );
}
