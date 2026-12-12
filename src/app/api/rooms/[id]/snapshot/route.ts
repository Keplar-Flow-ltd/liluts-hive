import { NextRequest, NextResponse } from 'next/server';
import { roomManager } from '@/lib/rooms/roomManager';
import { publicState } from '@/lib/engine/engine';

/**
 * GET /api/rooms/:id/snapshot — authoritative full-state recovery
 * (spec §5.2: reconnect refetches the snapshot, never client replay memory).
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const room = roomManager.getRoom(id);
  if (!room) return NextResponse.json({ ok: false, error: 'Room not found' }, { status: 404 });
  roomManager.touch(room);
  return NextResponse.json({ ok: true, seq: room.state.seq, state: publicState(room.state) });
}
