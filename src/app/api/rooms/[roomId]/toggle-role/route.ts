import { getAdmin, getSessionUser } from "@/app/server/auth/session";
import { handleHostToSpectator, handleSpectatorToHost } from "@/app/server/game/hostRoleService";
import { fetchRoom } from "@/app/server/game/roomDb";
import { logger } from "@/app/server/logging";
import { NextResponse } from "next/server";

type Params = { params: Promise<{ roomId: string }> };
type Roles = "player" | "spectator";
type RequestBody = {
    targetRole?: Roles
    userId?: string
};

export async function POST(request: Request, { params }: Params) {
	const user = await getSessionUser();
	if (!user) {
		logger.info("POST /api/rooms/:id/toggle-role", "Unauthorized");
		return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	}

	try {
		const { roomId } = await params;
		const body: RequestBody = await request.json();

		if (body.targetRole !== "player" && body.targetRole !== "spectator") {
			logger.info("POST /api/rooms/:id/toggle-role", "Invalid targetRole", { targetRole: body.targetRole });
			return NextResponse.json({ error: "Invalid targetRole" }, { status: 400 });
		}

		const admin = getAdmin();
		const row = await fetchRoom(admin, roomId);
		if (!row || row.archived_at) {
			logger.info("POST /api/rooms/:id/toggle-role", "Room not found", { roomId });
			return NextResponse.json({ error: "Room not found" }, { status: 404 });
		}

		if (row.host_user_id !== user.id) {
			logger.info("POST /api/rooms/:id/toggle-role", "Forbidden: not host", { callerId: user.id });
			return NextResponse.json({ error: "Forbidden" }, { status: 403 });
		}

		let result;
		if (body.targetRole === "spectator") {
			result = await handleHostToSpectator(admin, roomId, user.id);
		} else {
            const displayName = user.user_metadata?.display_name ?? user.email ?? null;
            if (!displayName) {
                logger.error("POST /api/rooms/:id/toggle-role", "Invalid displayName", { displayName: displayName ?? "undefined" });
                return NextResponse.json({ error: "Invalid displayName" }, { status: 400 });
			}
			result = await handleSpectatorToHost(admin, roomId, user.id, displayName);
		}

		return NextResponse.json(result);
	} catch (e) {
		logger.error("POST /api/rooms/:id/toggle-role", "Toggle failed", { error: String(e) });
		return NextResponse.json({ error: "Toggle failed" }, { status: 500 });
	}
}
