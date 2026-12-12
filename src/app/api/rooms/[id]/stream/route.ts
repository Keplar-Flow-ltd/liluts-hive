import { NextRequest } from 'next/server';
import { roomManager } from '@/lib/rooms/roomManager';

/**
 * GET /api/rooms/:id/stream — SSE realtime channel.
 * Carries seq-ordered authoritative state (the state:sync / state:delta
 * contract from spec Table 4, sandbox transport). WebSocket upgrade lands
 * with the Socket.IO gateway in the production port; event semantics are
 * identical, so the client hook does not change.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const room = roomManager.getRoom(id);
  if (!room) return new Response('Room not found', { status: 404 });
  roomManager.touch(room);

  const playerIdRaw = req.nextUrl.searchParams.get('playerId');
  const playerId = playerIdRaw ? Number(playerIdRaw) : null;

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch { /* closed */ }
      };

      unsubscribe = roomManager.subscribe(room, (payload) => send('state', payload));
      heartbeat = setInterval(() => {
        try { controller.enqueue(encoder.encode(': ping\n\n')); } catch { /* closed */ }
      }, 25_000);

      req.signal.addEventListener('abort', () => {
        if (unsubscribe) unsubscribe();
        if (heartbeat) clearInterval(heartbeat);
        if (playerId !== null) roomManager.markDisconnected(room, playerId);
        try { controller.close(); } catch { /* already closed */ }
      });
    },
    cancel() {
      if (unsubscribe) unsubscribe();
      if (heartbeat) clearInterval(heartbeat);
      if (playerId !== null) roomManager.markDisconnected(room, playerId);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
