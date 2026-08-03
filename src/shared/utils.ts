import { buildSyllableSteps } from "@/app/hangul-decomposer";
import { DEFAULT_HEALTH } from "@/shared/consts";
import { InvalidSyllableError } from "@/shared/errors";
import {
    ClientPlayers,
    GameState,
    MatchLetter,
    Player,
    PlayerWithId,
    PlayerWithoutId,
    PlayersArray,
    RunExclusive,
    ServerPlayers,
} from "@/shared/types";

// ============================================================================
// Core Utilities
// ============================================================================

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
 * Removes the `uid` field from each player object since clients don't need it.
 *
 * @param players - Array of server player objects (may include nulls)
 * @returns Array of client player objects with uid removed
 */
export function cloneServerPlayersToClientPlayers(
    players: ServerPlayers,
): ClientPlayers {
    return players.map((player) => {
        if (player == null) return null;
        const { uid: _uid, ...rest } = player;
        return rest;
    }) as ClientPlayers;
}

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
