import { NextRequest, NextResponse } from 'next/server';
import { roomManager } from '@/lib/rooms/roomManager';

/**
 * POST /api/rooms/:id/join — take a seat, or reconnect to an existing seat.
 * Body: { name: string, playerId?: number, token?: string }
 * In the Discord build, identity arrives via the Embedded App SDK OAuth2 flow
 * and the room key is the SDK instanceId; the seam is the same shape.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const room = roomManager.getRoom(id);
  if (!room) return NextResponse.json({ ok: false, error: 'Room not found' }, { status: 404 });

  try {
    const body = await req.json();
    const name = String(body.name ?? '').slice(0, 24).trim();

    // reconnect path
    if (typeof body.playerId === 'number' && typeof body.token === 'string') {
      const ok = roomManager.reconnect(room, body.playerId, body.token);
      if (ok) {
        if (name) {
          const p = room.state.players.find((x) => x.id === body.playerId);
          if (p) p.name = name;
        }
        return NextResponse.json({ ok: true, roomId: room.id, playerId: body.playerId, token: body.token });
      }
      return NextResponse.json({ ok: false, error: 'Invalid seat credentials' }, { status: 401 });
    }

    // new seat
    const res = roomManager.join(room, name || `Player ${room.state.players.length + 1}`);
    if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 409 });
    return NextResponse.json({ ok: true, roomId: room.id, playerId: res.playerId, token: res.token });
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid body' }, { status: 400 });
  }
}
