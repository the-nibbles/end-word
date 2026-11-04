import {
	matchLetterFromWord,
	randomWord,
	validateWord,
	wordStartsWithMatchLetter,
} from "@/app/server/dictionary";
import { resolveKoreanExplanation } from "@/app/server/dictionary/english-korean";
import { broadcastRoomGameState, broadcastRoomWordDefinition } from "@/app/server/game/roomBroadcast";
import {
	buildFreshRoomState,
	fetchRoom,
	fetchRoomByInviteCode,
	generateInviteCode,
	persistRoomState,
	rowToGameState,
} from "@/app/server/game/roomDb";
import { handlePlayerDeath } from "@/app/server/game/playerExitService";
import { resolveGameStatus } from "@/shared/gameStatus";
import type { RoomListItem, RoomRow } from "@/shared/typesRoom";
import {
	addPlayer,
	getPlayerByClientId,
	progressNextTurn,
	setTimerForPlayer,
} from "@/shared/GameState";
import { normalizeEnglishWord, randomUUID } from "@/shared/utils";
import { DEFAULT_HEALTH, ENGLISH_MIN_WORD_LENGTH } from "@/shared/consts";
import type { GameLanguage, GameState, Player, SubmitResult } from "@/shared/types";
import { isWordAlreadyUsed } from "@/shared/usedWords";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger } from "@/app/server/logging";

export type JoinResult =
	| { success: true; roomId: string; gameState: GameState; player: Player }
	| { success: false; reason: string };

function findPlayerByUserId(state: GameState, userId: string): Player | null {
	const fromMap = getPlayerByClientId(state, userId);
	if (fromMap) return fromMap;

	const fromArray = state.players.find(
		(p) => p != null && "uid" in p && p.uid === userId
	);
	if (!fromArray || !("uid" in fromArray) || !fromArray.uid) return null;
	return fromArray as Player;
}

export async function createRoom(
	admin: SupabaseClient,
	hostUserId: string,
	options: {
		roomName: string;
		language: GameLanguage;
		isPrivate: boolean;
		timerDuration?: number;
	}
): Promise<RoomRow> {
	let matchChar: string;
	if (options.language === "en") {
		const letters = "abcdefghijklmnopqrstuvwxyz";
		matchChar = letters.charAt(Math.floor(Math.random() * letters.length));
	} else {
		const word = await randomWord(options.language);
		matchChar = await matchLetterFromWord(word, options.language);
	}
	const state = buildFreshRoomState(options.language, matchChar, options.timerDuration);

	let inviteCode = generateInviteCode();
	for (let attempt = 0; attempt < 5; attempt++) {
		const { data, error } = await admin
			.from("rooms")
			.insert({
				roomid: randomUUID(),
				roomname: options.roomName,
				playercount: 0,
				invite_code: inviteCode,
				is_private: options.isPrivate,
				language: options.language,
				host_user_id: hostUserId,
				status: state.status,
				match_letter: state.matchLetter,
				turn: state.turn,
				players: state.players,
				player_user_map: {},
				connected_players: 0,
				timer_duration: state.timerDuration,
			})
			.select("*")
			.single();

		if (!error && data) {
			logger.info("roomService", "createRoom success", { roomId: data.roomid });
			return data as RoomRow;
		}
		if (error?.code !== "23505") throw error;
		inviteCode = generateInviteCode();
	}
	logger.error("roomService", "createRoom failed to generate unique invite code");
	throw new Error("Failed to generate unique invite code");
}

export async function joinRoom(
	admin: SupabaseClient,
	roomId: string,
	userId: string,
	displayName: string
): Promise<JoinResult> {
	const row = await fetchRoom(admin, roomId);
	if (!row || row.archived_at) {
		logger.info("roomService", "joinRoom room not found", { roomId });
		return { success: false, reason: "Room not found" };
	}

	let state: GameState = { ...rowToGameState(row), language: row.language };
	const existing = findPlayerByUserId(state, userId);
	if (existing) {
		if (existing.seat !== undefined) {
			state.socketPlayerMap?.set(userId, existing.seat);
		}
		logger.info("roomService", "joinRoom existing player", { roomId, userId });
		return {
			success: true,
			roomId,
			gameState: state,
			player: existing,
		};
	}

	if (row.status !== "waiting") {
		logger.info("roomService", "joinRoom game already started", { roomId, status: row.status });
		return { success: false, reason: "Game already started" };
	}

	if (state.connectedPlayers >= 4) {
		logger.info("roomService", "joinRoom room full", { roomId });
		return { success: false, reason: "Room is full" };
	}

	const player: Player = {
		uid: userId,
		name: displayName,
		lastWord: "",
		health: DEFAULT_HEALTH,
	};

	state = { ...addPlayer(state, player), language: row.language };

	const joined = findPlayerByUserId(state, userId);
	if (!joined || joined.seat === undefined) {
		logger.info("roomService", "joinRoom failed to join", { roomId, userId });
		return { success: false, reason: "Failed to join room" };
	}

	state.socketPlayerMap?.set(userId, joined.seat);
	const joinedEmit = state;
	await persistRoomState(admin, roomId, state);
	await broadcastRoomGameState(admin, roomId, joinedEmit);

	logger.info("roomService", "joinRoom success", { roomId, userId, playerCount: state.connectedPlayers });
	return {
		success: true,
		roomId,
		gameState: joinedEmit,
		player: joined,
	};
}

export async function joinRoomByInviteCode(
	admin: SupabaseClient,
	inviteCode: string,
	userId: string,
	displayName: string
): Promise<JoinResult> {
	const row = await fetchRoomByInviteCode(admin, inviteCode);
	if (!row) return { success: false, reason: "Invalid invite code" };
	return joinRoom(admin, row.roomid, userId, displayName);
}

export async function startGame(
	admin: SupabaseClient,
	roomId: string,
	hostUserId: string
): Promise<{ success: boolean; reason?: string; gameState?: GameState }> {
	const row = await fetchRoom(admin, roomId);
	if (!row) {
		logger.info("roomService", "startGame room not found", { roomId });
		return { success: false, reason: "Room not found" };
	}
	if (row.host_user_id !== hostUserId) {
		logger.info("roomService", "startGame not host", { roomId, hostUserId });
		return { success: false, reason: "Only the host can start the game" };
	}

	let state: GameState = { ...rowToGameState(row), language: row.language };

	if (state.status === "playing") {
		logger.info("roomService", "startGame already playing", { roomId });
		const emit = state;
		await broadcastRoomGameState(admin, roomId, emit);
		return { success: true, gameState: emit };
	}

	state = { ...state, status: resolveGameStatus(state.status, { type: "GAME_STARTED" }) };
	const startedEmit = state;
	await persistRoomState(admin, roomId, state);
	await broadcastRoomGameState(admin, roomId, startedEmit);
	logger.info("roomService", "startGame success", { roomId });
	return { success: true, gameState: startedEmit };
}

/**
 * Validates the word, advances the turn, then persists and broadcasts.
 *
 * A: validates: room is playing + player is seated + submitted word is unused
 *    (failures go to handlePlayerDeath).
 * 
 * B: runs `progressNextTurn`
 * 
 * C: updates game state in supabase with `persistRoomState` and broadcasts
 *    the definition and the new gameState using:
 *      - `broadcastRoomGameState`
 *      - `broadcastRoomWordDefinition`
 */
export async function submitWord(
	admin: SupabaseClient,
	roomId: string,
	userId: string,
	word: string,
	timeRemaining?: number
): Promise<SubmitResult> {
	logger.info("roomService", "submitWord", { word, timeRemaining });
	const row = await fetchRoom(admin, roomId);
	if (!row || row.archived_at) {
		logger.info("roomService", "submitWord room not found", { roomId, userId });
		return { success: false, reason: "Room not found" };
	}

	const language = row.language;
	const state: GameState = { ...rowToGameState(row), language: row.language };

	if (state.status !== "playing") {
		logger.info("roomService", "submitWord not playing", { roomId, userId });
		return { success: false, reason: "Game is not in progress" };
	}

	// TODO: this function eventualyl queries socketPlayerMap
	//       is even necessary?
	// const player = getPlayerByClientId(state, userId);
    const player = state.players.find(p => p?.uid == userId);
	if (!player || player.seat === undefined) {
		logger.info("roomService", "submitWord player not in room", { roomId, userId });
		return { success: false, reason: "Player not in room" };
	}

	const currentMatchLetter = state.matchLetter.block;
	if (!wordStartsWithMatchLetter(word, currentMatchLetter, language)) {
		return handlePlayerDeath(admin, roomId, state, userId, `Word must start with "${currentMatchLetter}"`);
	}

	if (isWordAlreadyUsed(state, word)) {
		return handlePlayerDeath(admin, roomId, state, userId, "Word already used");
	}

	if (language === "en" && normalizeEnglishWord(word).length < ENGLISH_MIN_WORD_LENGTH) {
		return handlePlayerDeath(
			admin,
			roomId,
			state,
			userId,
			`Word must be at least ${ENGLISH_MIN_WORD_LENGTH} letters`,
		);
	}

	const valid = await validateWord(word, language);
	if (!valid) {
		return handlePlayerDeath(admin, roomId, state, userId, `Word is not valid`);
	}
	const definition = valid[1];
	if (language === "en") {
		const korean = await resolveKoreanExplanation(admin, word);
		definition.data = definition.data.map((entry) => ({
			...entry,
			koreanDefinition: korean.definition,
			koreanDefinitionUrl: korean.linkUrl,
		}));
	}
	const block =
		language === "en"
			? await matchLetterFromWord(word, language)
			: word.slice(-1);

	const stateWithTimer =
		timeRemaining !== undefined
			? setTimerForPlayer(state, timeRemaining, player.seat)
			: state;
	const nextState = progressNextTurn(stateWithTimer, block, word);
	await persistRoomState(admin, roomId, nextState);
	await broadcastRoomWordDefinition(admin, roomId, definition);
    await broadcastRoomGameState(admin, roomId, nextState);
	
	logger.info("roomService", "submitWord success", { roomId, userId, word });
	return {
		success: true,
		gameState: nextState,
		definition,
	};
}

export { handlePlayerDeath } from "@/app/server/game/playerExitService";
export { handlePlayerLeave as leaveRoom } from "@/app/server/game/playerExitService";
export { handleTimerExpiry as timerExpired, dissolveRoomAsMember } from "@/app/server/game/playerExitService";
export type { TimerExpiryResult } from "@/app/server/game/playerExitService";

export { listPublicRooms } from "@/app/server/game/roomDb";
export type { RoomListItem };
