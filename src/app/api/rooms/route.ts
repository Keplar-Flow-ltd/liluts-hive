import { NextRequest, NextResponse } from 'next/server';
import { roomManager } from '@/lib/rooms/roomManager';

/** POST /api/rooms — create a table (the "Activity launch" in the Discord build). */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const hostName = String(body.hostName ?? 'Host').slice(0, 24).trim() || 'Host';
    const houseRules = {
      freeParkingPot: body.houseRules?.freeParkingPot === true,
      doubleGo: body.houseRules?.doubleGo === true,
      noAuctions: body.houseRules?.noAuctions === true,
    };
    const { room, hostToken, playerId } = roomManager.createRoom(houseRules, hostName);
    return NextResponse.json({ ok: true, roomId: room.id, playerId, token: hostToken });
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid body' }, { status: 400 });
  }
}

/** GET /api/rooms — lobby stats. */
export async function GET() {
  return NextResponse.json(roomManager.stats());
}
