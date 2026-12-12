import { NextRequest, NextResponse } from 'next/server';
import { roomManager } from '@/lib/rooms/roomManager';
import type { GameAction } from '@/lib/engine/types';

/**
 * POST /api/rooms/:id/actions — the turn:action contract (spec Table 4).
 * Idempotent per actionId; FSM-validated; illegal actions never mutate the
 * ledger and return a typed error the UI renders inline.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const room = roomManager.getRoom(id);
  if (!room) return NextResponse.json({ ok: false, error: { code: 'ROOM', message: 'Room not found' } }, { status: 404 });

  try {
    const body = (await req.json()) as GameAction;
    if (!body || typeof body.type !== 'string') {
      return NextResponse.json({ ok: false, error: { code: 'BODY', message: 'Invalid action' } }, { status: 400 });
    }
    const result = roomManager.applyRoomAction(room, body);
    if (!result.ok) {
      return NextResponse.json(result, { status: 200 }); // typed errors are 200s: business as usual
    }
    return NextResponse.json(result);
  } catch {
    return NextResponse.json({ ok: false, error: { code: 'BODY', message: 'Invalid JSON' } }, { status: 400 });
  }
}
