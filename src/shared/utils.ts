import { buildSyllableSteps } from "@/app/hangul-decomposer";
import { createClient } from "@/lib/supabase/client";
import { InvalidSyllableError } from "@/shared/errors";
import {
    GameState,
    MatchLetter,
    Player,
    PlayersArray,
} from "@/shared/types";
// ============================================================================
// Core Utilities
// ============================================================================

/**
 * Salt for the client self-identification marker. Not a secret: uids are
 * high-entropy (auth UUIDs), so a plain SHA-256 commitment is sufficient to
 * keep them hidden from other room members.
 */
export const SELF_ID_SALT = "end-word:player-self-id";

const SHA256_K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5,
	0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
	0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
	0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
	0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
	0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
	0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
	0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
	0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
	0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
	0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
	0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
	return (x >>> n) | (x << (32 - n));
}

/**
 * SHA-256 of `input` as lowercase hex. Pure JS so it behaves identically on
 * the server (Node) and the client (browser).
 */
export function sha256Hex(input: string): string {
	const msg = new TextEncoder().encode(input);
	const len = msg.length;
	const paddedLen = Math.ceil((len + 9) / 64) * 64;
	const padded = new Uint8Array(paddedLen);
	padded.set(msg, 0);
	padded[len] = 0x80;
	const dv = new DataView(padded.buffer);
	const bitLen = len * 8;
	dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
	dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

	const h = new Uint32Array([
		0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
		0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
	]);
	const w = new Uint32Array(64);

	for (let i = 0; i < paddedLen; i += 64) {
		for (let j = 0; j < 16; j++) {
			w[j] = dv.getUint32(i + j * 4, false);
		}
		for (let j = 16; j < 64; j++) {
			const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
			const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
			w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
		}

		let a = h[0], b = h[1], c = h[2], d = h[3];
		let e = h[4], f = h[5], g = h[6], hh = h[7];

		for (let j = 0; j < 64; j++) {
			const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
			const ch = (e & f) ^ (~e & g);
			const t1 = (hh + S1 + ch + SHA256_K[j] + w[j]) >>> 0;
			const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
			const maj = (a & b) ^ (a & c) ^ (b & c);
			const t2 = (S0 + maj) >>> 0;
			hh = g; g = f; f = e; e = (d + t1) >>> 0;
			d = c; c = b; b = a; a = (t1 + t2) >>> 0;
		}

		h[0] = (h[0] + a) >>> 0;
		h[1] = (h[1] + b) >>> 0;
		h[2] = (h[2] + c) >>> 0;
		h[3] = (h[3] + d) >>> 0;
		h[4] = (h[4] + e) >>> 0;
		h[5] = (h[5] + f) >>> 0;
		h[6] = (h[6] + g) >>> 0;
		h[7] = (h[7] + hh) >>> 0;
	}

	let out = "";
	for (let j = 0; j < 8; j++) {
		out += h[j].toString(16).padStart(8, "0");
	}
	return out;
}

/**
 * One-way commitment of a player uid. Lets a client recognize its own player
 * object in a broadcast emit without exposing the uid itself.
 */
export function playerSelfId(uid: string): string {
	return sha256Hex(`${SELF_ID_SALT}:${uid}`);
}


/**
 * Pretty-prints an object as formatted JSON string.
 * Useful for debugging and logging.
 *
 * @param obj - The object to stringify
 * @returns Formatted JSON string with tab indentation
 */
export function pp(obj: any): string {
    // if (isSuppress()) return "[SUPPRESS=TRUE]";
    // return "[SUPPRESS=TRUE]";
    return JSON.stringify(obj, null, "\t");
}

export const isObject = (
    value: unknown,
): value is Record<PropertyKey, unknown> =>
    typeof value === "object" && value !== null;

// ============================================================================
// Player Utilities
// ============================================================================
/**
 * Converts server-side player data to client-side player data.
 * Replaces the `uid` field with a one-way `selfId` commitment so a client can
 * identify its own player without exposing any uid to other room members.
 *
 * @param players - Array of server player objects (may include nulls)
 * @returns Array of client player objects with uid replaced by selfId
 */


/**
 * Gets the index of the current player based on the turn number and number of connected players.
 * Uses modulo arithmetic to cycle through players.
 *
 * @param turn - The current turn number
 * @param connectedPlayers - The number of connected players
 * @returns The index of the current player (0-based)
 */
export function turnToPlayerIndex(
    turn: number,
    connectedPlayers: number,
): number {
    return turn % connectedPlayers;
}

/** Active in the match (connected, not departed). */
export function isActivePlayer(player: Player | null): player is Player {
    return player != null && !player.left;
}

/**
 * Get the player whose turn it is.
 */
export function getCurrentTurnPlayer(state: GameState) {
    const playerI = turnToPlayerIndex(state.turn, state.connectedPlayers);
    const player = state.players[playerI];
    return player;
}

export function getAlivePlayerCount(state: GameState): number {
    return state.players.reduce(
        (count, player) =>
            isActivePlayer(player) && player.health > 0 ? count + 1 : count,
        0,
    );
}

/** True when a hit at 1 HP leaves at most one survivor (solo or final duel). */
export function shouldEndGameOnPlayerDeath(
    state: GameState,
    healthBeforeHit: number,
): boolean {
    return healthBeforeHit === 1 && getAlivePlayerCount(state) <= 2;
}

export function getWinnerPlayer(players: PlayersArray): Player | null {
    return players.find((p) => isActivePlayer(p) && p.health > 0) ?? null;
}

/**
 * Checks if it's a specific player's turn.
 *
 * @param gameState - The current game state
 * @param playerSeat - The seat/index of the player to check
 * @returns True if it's the specified player's turn, false otherwise
 */
export function isPlayerTurn(
    gameState: { turn: number; connectedPlayers: number },
    playerSeat: number,
): boolean {
    return (
        turnToPlayerIndex(gameState.turn, gameState.connectedPlayers) ===
        playerSeat
    );
}

// ============================================================================
// Match/Game Utilities
// ============================================================================

/**
 * Builds a MatchLetter object from a single syllable block.
 * Decomposes the syllable into steps for matching logic.
 *
 * @param block - A single syllable string (must be length 1)
 * @returns A MatchLetter object with the syllable and its decomposition steps
 * @throws Error if block length is greater than 1
 */
export function buildMatchLetter(block: string): MatchLetter {
    if (block.length > 1) {
        throw new InvalidSyllableError();
    }

    const arr = buildSyllableSteps(block);
    return {
        block,
        steps: [...arr],
        value: block,
        next: 0,
    } satisfies MatchLetter;
}

/** English: single-letter match (no Hangul decomposition). */
export function buildEnglishMatchLetter(letter: string): MatchLetter {
    const block = letter.toLowerCase().slice(0, 1);
    return {
        block,
        steps: [block],
        value: block,
        next: 0,
    };
}

export function buildMatchLetterForLanguage(
    block: string,
    language: "en" | "ko",
): MatchLetter {
    return language === "en"
        ? buildEnglishMatchLetter(block)
        : buildMatchLetter(block);
}

// ============================================================================
// Environment Utilities
// ============================================================================

/**
 * Returns true if SUPPRESS is set to true.
 */
export function isSuppress(): boolean {
    return process.env["SUPPRESS"] === "true";
}

// ============================================================================
// Typing Utilities
// ============================================================================
/**
 * Creates a mapped type from an array of string.
 */
export function arrayToMapped<T extends readonly string[]>(arr: T) {
    return Object.fromEntries(arr.map((name) => [name, name])) as {
        [K in T[number]]: K;
    };
}

export function normalizeEnglishWord(word: string): string {
    return word.trim().toLowerCase();
}

export function numberToSeconds(seconds: number): Date {
    const d = new Date();
    d.setSeconds(d.getSeconds() + seconds);
    return d;
}

// ============================================================================
// Etc
// ============================================================================
/**
 * Generates a (pseudo-)random UUID (v4-like).
 * This is not cryptographically secure, but provides a UUID string in the same format as crypto.randomUUID().
 */
export function randomUUID(): string {
    // Generate 16 random bytes using Math.random (not cryptographically secure)
    const bytes = Array.from({ length: 16 }, () =>
        Math.floor(Math.random() * 256),
    );

    // Per RFC4122, set bits for version and variant
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10

    const hex = (n: number) => n.toString(16).padStart(2, "0");
    return [
        hex(bytes[0]),
        hex(bytes[1]),
        hex(bytes[2]),
        hex(bytes[3]),
        "-",
        hex(bytes[4]),
        hex(bytes[5]),
        "-",
        hex(bytes[6]),
        hex(bytes[7]),
        "-",
        hex(bytes[8]),
        hex(bytes[9]),
        "-",
        hex(bytes[10]),
        hex(bytes[11]),
        hex(bytes[12]),
        hex(bytes[13]),
        hex(bytes[14]),
        hex(bytes[15]),
    ].join("");
}

export async function getUser() {
    return createClient().auth.getUser();
}
