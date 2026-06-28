import {
  archiveRoom,
  dissolveRoom,
  fetchRoom,
  persistRoomState,
  removeRoomSpectator,
  rowToGameState,
} from "@/app/server/game/roomDb";
import { broadcastRoomGameState, broadcastRoomSpectators } from "@/app/server/game/roomBroadcast";
import { logger } from "@/app/server/logging";
import {
  compactActivePlayers,
  decreasePlayerHealth,
  endGame,
  getPlayerByClientId,
  killPlayer,
  markPlayerLeft,
  nextTurn,
  removePlayer,
  toGameStateEmit,
} from "@/shared/GameState";
import { resolveGameStatus } from "@/shared/gameStatus";
import { getAlivePlayerCount, isActivePlayer, shouldEndGameOnPlayerDeath } from "@/shared/utils";
import type { GameState, GameStateEmit, SubmitResult } from "@/shared/types";
import type { PlayerExitEvent, PlayerExitResult } from "@/shared/playerExit";
import type { SupabaseClient } from "@supabase/supabase-js";

export async function handlePlayerDeath(
  admin: SupabaseClient,
  roomId: string,
  state: GameState,
  userId: string,
  reason: string
): Promise<SubmitResult> {
  const player = getPlayerByClientId(state, userId);
  if (!player || player.seat === undefined) {
    logger.info("playerExitService", "handlePlayerDeath player not found", { roomId, userId, reason });
    return { success: false, reason };
  }

  const playerDead = player.health === 1;
  const shouldEndGame = shouldEndGameOnPlayerDeath(state, player.health);

  let nextState = decreasePlayerHealth(state, player.health, player.seat);
  if (shouldEndGame) {
    nextState = endGame(nextState);
    const emit = toGameStateEmit(nextState);
    await persistRoomState(admin, roomId, nextState);
    await broadcastRoomGameState(admin, roomId, emit);
    await archiveRoom(admin, roomId, "finished");
    logger.info("playerExitService", "handlePlayerDeath game ended", { roomId, userId, reason });
    return {
      success: false,
      reason,
      gameState: emit,
    };
  }

  if (playerDead) {
    nextState = nextTurn(nextState);
  }

  await persistRoomState(admin, roomId, nextState);
  logger.info("playerExitService", "handlePlayerDeath health decreased", { roomId, userId, reason, playerDead });
  return {
    success: false,
    reason,
    gameState: toGameStateEmit(nextState),
  };
}

export async function handlePlayerLeave(
  admin: SupabaseClient,
  roomId: string,
  userId: string
): Promise<PlayerExitResult> {
  const row = await fetchRoom(admin, roomId);
  if (!row) {
    logger.info("playerExitService", "handlePlayerLeave room not found", { roomId });
    return { dissolved: false, gameState: null };
  }

  if (row.host_user_id === userId) {
    logger.info("playerExitService", "handlePlayerLeave host dissolved", { roomId, userId });
    await dissolveRoom(admin, roomId);
    return { dissolved: true, gameState: null };
  }

  let state: GameState = { ...rowToGameState(row), language: row.language };
  const player = getPlayerByClientId(state, userId);
  if (!player) {
    logger.info("playerExitService", "handlePlayerLeave player not found", { roomId, userId });
    return { dissolved: false, gameState: toGameStateEmit(state) };
  }

  const activeBeforeLeave = state.players.filter((p) => isActivePlayer(p)).length;

  if (activeBeforeLeave <= 2) {
    state = removePlayer(state, player);
    state = compactActivePlayers(state);
  } else {
    state = markPlayerLeft(state, player);
  }

  state = { ...state, language: row.language };
  if (state.connectedPlayers === 0) {
    state = { ...state, turn: 0 };
  }

  const emit = toGameStateEmit(state);
  await persistRoomState(admin, roomId, state);
  await broadcastRoomGameState(admin, roomId, emit);

  const updated = await removeRoomSpectator(admin, roomId, userId);
  if (updated.length > 0 || row.spectators?.some((s) => s.uid === userId)) {
    await broadcastRoomSpectators(roomId, updated);
  }

  logger.info("playerExitService", "handlePlayerLeave success", { roomId, userId, activeBeforeLeave });
  return { dissolved: false, gameState: emit };
}

export type TimerExpiryResult =
  | { success: true; gameState: GameStateEmit }
  | { success: false; reason: string };

export async function handleTimerExpiry(
  admin: SupabaseClient,
  roomId: string,
  userId: string
): Promise<TimerExpiryResult> {
  const row = await fetchRoom(admin, roomId);
  if (!row || row.archived_at) {
    logger.info("playerExitService", "handleTimerExpiry room not found", { roomId });
    return { success: false, reason: "Room not found" };
  }

  const state: GameState = { ...rowToGameState(row), language: row.language };

  if (state.status !== "playing") {
    logger.info("playerExitService", "handleTimerExpiry not playing", { roomId });
    return { success: false, reason: "Game is not in progress" };
  }

  const player = getPlayerByClientId(state, userId);
  if (!player || player.seat === undefined) {
    logger.info("playerExitService", "handleTimerExpiry player not in room", { roomId, userId });
    return { success: false, reason: "Player not in room" };
  }

  let nextState: GameState = killPlayer(state, player.seat);

  const aliveCount = getAlivePlayerCount(nextState);
  if (aliveCount <= 1) {
    nextState = endGame(nextState);
    await persistRoomState(admin, roomId, nextState);
    await broadcastRoomGameState(admin, roomId, toGameStateEmit(nextState));
    await archiveRoom(admin, roomId, "finished");
    logger.info("playerExitService", "handleTimerExpiry game ended", { roomId, userId, aliveCount });
    return { success: true, gameState: toGameStateEmit(nextState) };
  }

  nextState = nextTurn(nextState);
  await persistRoomState(admin, roomId, nextState);
  await broadcastRoomGameState(admin, roomId, toGameStateEmit(nextState));
  logger.info("playerExitService", "handleTimerExpiry turn advanced", { roomId, userId, aliveCount });
  return { success: true, gameState: toGameStateEmit(nextState) };
}

export async function dissolveRoomAsMember(
  admin: SupabaseClient,
  roomId: string,
  userId: string
): Promise<{ dissolved: boolean }> {
  const row = await fetchRoom(admin, roomId);
  if (!row || row.archived_at) {
    logger.info("playerExitService", "dissolveRoomAsMember room not found or archived", { roomId });
    return { dissolved: false };
  }
  if (row.host_user_id === userId) {
    logger.info("playerExitService", "dissolveRoomAsMember is host, skip", { roomId, userId });
    return { dissolved: false };
  }

  if (row.player_user_map[userId] === undefined) {
    logger.info("playerExitService", "dissolveRoomAsMember not a player", { roomId, userId });
    return { dissolved: false };
  }

  const dissolved = await dissolveRoom(admin, roomId);
  logger.info("playerExitService", "dissolveRoomAsMember success", { roomId, userId });
  return { dissolved };
}

export async function handlePlayerExit(
  admin: SupabaseClient,
  roomId: string,
  event: PlayerExitEvent
): Promise<PlayerExitResult> {
  logger.info("playerExitService", "handlePlayerExit", { roomId, type: event.type, userId: event.userId });

  switch (event.type) {
    case "LEAVE":
    case "DISCONNECT":
      return handlePlayerLeave(admin, roomId, event.userId);

    case "TIMEOUT": {
      const result = await handleTimerExpiry(admin, roomId, event.userId);
      return {
        dissolved: result.success ? result.gameState?.status === "finished" : false,
        gameState: result.success ? result.gameState : null,
      };
    }

    case "DISSOLVE": {
      const dissolvedResult = await dissolveRoomAsMember(admin, roomId, event.userId);
      return { dissolved: dissolvedResult.dissolved, gameState: null };
    }

    case "CONVERT_TO_SPECTATOR":
      return handlePlayerLeave(admin, roomId, event.userId);
  }
}
