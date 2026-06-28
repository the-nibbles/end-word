import { NextResponse } from "next/server";
import { getSessionUser, getAdmin } from "@/app/server/auth/session";
import { handlePlayerExit } from "@/app/server/game/playerExitService";
import { fetchRoom } from "@/app/server/game/roomDb";
import { roomAccessCookie } from "@/shared/site-lock";
import type { PlayerExitEvent } from "@/shared/playerExit";
import { logger } from "@/app/server/logging";

type Params = { params: Promise<{ roomId: string }> };

export async function POST(request: Request, { params }: Params) {
  const user = await getSessionUser();
  if (!user) {
    logger.info("POST /api/rooms/:id/player-exit", "Unauthorized");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { roomId } = await params;
    const body: PlayerExitEvent & { targetUserId?: string } = await request.json();

    // Determine the effective userId for the action.
    // Proxy actions (DISCONNECT on behalf of another player) require the caller to be the host.
    const targetUserId = body.targetUserId ?? user.id;
    if (body.targetUserId && body.targetUserId !== user.id) {
      const row = await fetchRoom(getAdmin(), roomId);
      if (!row || row.host_user_id !== user.id) {
        logger.info("POST /api/rooms/:id/player-exit", "Forbidden proxy action", { callerId: user.id, targetUserId: body.targetUserId });
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      logger.info("POST /api/rooms/:id/player-exit", "Proxy exit", { callerId: user.id, targetUserId: body.targetUserId });
    }

    const admin = getAdmin();
    const result = await handlePlayerExit(admin, roomId, { type: body.type, userId: targetUserId });

    const response = NextResponse.json(result);
    if (result.dissolved || body.type !== "TIMEOUT") {
      response.cookies.delete(roomAccessCookie(roomId));
    }
    return response;
  } catch (e) {
    logger.error("POST /api/rooms/:id/player-exit", "Exit failed", { error: String(e) });
    return NextResponse.json({ error: "Exit failed" }, { status: 500 });
  }
}
