import {
	fetchRoom,
	persistRoomState,
	addRoomSpectator,
	removeRoomSpectator,
	rowToGameState,
} from "@/app/server/game/roomDb";
import { broadcastRoomGameState, broadcastRoomSpectators } from "@/app/server/game/roomBroadcast";
import { logger } from "@/app/server/logging";
import {
	addPlayer,
	compactActivePlayers,
	getPlayerByClientId,
	removePlayer,
    toGameStateEmit,
} from "@/shared/GameState";
import { DEFAULT_HEALTH, MAX_PLAYERS } from "@/shared/consts";
import { isPlayerWithId, type GameState, type GameStateEmit, type PlayerWithId, type Spectator } from "@/shared/types";
import type { SupabaseClient } from "@supabase/supabase-js";

export type ToggleRoleResult =
	| { success: true; gameState: GameStateEmit; spectators: Spectator[]; player?: PlayerWithId }
	| { success: false; reason: string };

export async function handleHostToSpectator(
	admin: SupabaseClient,
	roomId: string,
	userId: string,
): Promise<ToggleRoleResult> {
    /*  HOST > SPECTATOR */
    
	const row = await fetchRoom(admin, roomId);
	if (!row || row.archived_at) {
		logger.info("hostRoleService", "handleHostToSpectator room not found", { roomId });
		return { success: false, reason: "Room not found" };
	}

	const state: GameState = { ...rowToGameState(row), language: row.language };
	// -----------------------------------------------------------------------------------------------------------------
	logger.debug("hostRoleService", "before HOST > SPECTATOR", { state })
	// -----------------------------------------------------------------------------------------------------------------
	const player = getPlayerByClientId(state, userId);
	if (!player) {
		logger.info("hostRoleService", "handleHostToSpectator player not found", { roomId, userId });
		return { success: false, reason: "You are not a player in this room" };
	}

	if (state.connectedPlayers <= 1) {
		logger.info("hostRoleService", "handleHostToSpectator last player", { roomId, userId });
		return { success: false, reason: "Cannot spectate as the only player" };
	}

	const cleaned = removePlayer(state, player, true);
	// FIXME
	// this function repopulates the socket map with "activePlayers", which removes the host...
	const compacted = compactActivePlayers(cleaned);

	const displayName = player.name;
	const updatedSpectators = await addRoomSpectator(admin, roomId, {
		uid: userId,
		name: displayName,
	});

	compacted.socketPlayerMap?.delete(userId);
	await persistRoomState(admin, roomId, compacted);
	const emit = toGameStateEmit(compacted);
	await broadcastRoomGameState(admin, roomId, emit);
	await broadcastRoomSpectators(roomId, updatedSpectators);

	// -----------------------------------------------------------------------------------------------------------------
	logger.debug("hostRoleService", "after HOST > SPECTATOR", { compacted })
	// -----------------------------------------------------------------------------------------------------------------

	logger.info("hostRoleService", "handleHostToSpectator success", { roomId, userId });
	return { success: true, gameState: emit, spectators: updatedSpectators };
}

export async function handleSpectatorToHost(
	admin: SupabaseClient,
	roomId: string,
	userId: string,
	displayName: string,
): Promise<ToggleRoleResult> {
    /*  SPECTATOR > HOST */
	const row = await fetchRoom(admin, roomId);
	if (!row || row.archived_at) {
		logger.info("hostRoleService", "handleSpectatorToHost room not found", { roomId });
		return { success: false, reason: "Room not found" };
	}

	const state: GameState = { ...rowToGameState(row), language: row.language };
	// -----------------------------------------------------------------------------------------------------------------
	logger.debug("hostRoleService", "before SPECTATOR > HOST", { state })
	// -----------------------------------------------------------------------------------------------------------------
	const existing = getPlayerByClientId(state, userId);
	if (existing) {
		logger.info("hostRoleService", "handleSpectatorToHost already a player", { roomId, userId });
		return { success: false, reason: "You are already a player" };
	}

	if (state.connectedPlayers >= MAX_PLAYERS) {
		logger.info("hostRoleService", "handleSpectatorToHost room full", { roomId, connectedPlayers: state.connectedPlayers });
		return { success: false, reason: "Room is full" };
	}

	const player: PlayerWithId = {
		uid: userId,
		name: displayName,
		lastWord: "",
		health: DEFAULT_HEALTH,
	};
    logger.info(`player --------------------`, `${JSON.stringify(player)}`);
	
    const newState = addPlayer(state, player);
    const joinedPlayer = newState.players.filter(p => p && "uid" in p && p.uid == userId)[0];
    if (!joinedPlayer) {
        logger.debug("handleSpectatorToHost", "addPlayer did not add host to players array properly", { newState, joinedPlayer });
        return { success: false, reason: "Failed to join as player" };
    }

    if (!isPlayerWithId(joinedPlayer)) {
        logger.debug("handleSpectatorToHost", "joinedPlayer is not a PlayerWithId", { joinedPlayer });
        return { success: false, reason: "Failed to join as player" };
    }
    
    if (!joinedPlayer.seat) {
        logger.debug("handleSpectatorToHost", "joinedPlayer does not have seat", { joinedPlayer });
        return { success: false, reason: "Failed to join as player" };
    }
    logger.info(`joinedPlayer --------------------`, `${JSON.stringify(joinedPlayer)}`);
	
	// const joined = getPlayerByClientId(withPlayer, userId);
    //    logger.info(`joined --------------------`, `${joined}`);
	
	// if (!joined || joined.seat === undefined) {
	// 	logger.info("hostRoleService", "handleSpectatorToHost join failed", { roomId, userId });
	// 	return { success: false, reason: "Failed to join as player" };
	// }
	
	newState.socketPlayerMap?.set(userId, joinedPlayer.seat);
	const updatedSpectators = await removeRoomSpectator(admin, roomId, userId);

	await persistRoomState(admin, roomId, newState);
	const emit = toGameStateEmit(newState);
	await broadcastRoomGameState(admin, roomId, emit);
	await broadcastRoomSpectators(roomId, updatedSpectators);

	// -----------------------------------------------------------------------------------------------------------------
	logger.debug("hostRoleService", "after SPECTATOR > HOST", { withPlayer: newState })
	// -----------------------------------------------------------------------------------------------------------------

	logger.info("hostRoleService", "handleSpectatorToHost success", { roomId, userId, seat: joinedPlayer.seat });
	return { success: true, gameState: emit, spectators: updatedSpectators, player: joinedPlayer };
}
