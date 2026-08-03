import { DEFAULT_TIMER_DURATION } from "@/shared/consts";
import type { GameStateServer, ServerPlayers } from "@/shared/types";
import { buildMatchLetterForLanguage } from "@/shared/utils";
import type { RoomRow } from "@/shared/roomTypes";

function normalizePlayersArray(players: ServerPlayers): ServerPlayers {
  const base = Array(4).fill(null) as ServerPlayers;
  players.forEach((p, i) => {
    if (i < 4) base[i] = p;
  });
  return base;
}

export function rowToGameState(row: RoomRow): GameStateServer {
  const map = new Map<string, number>(
    Object.entries(row.player_user_map ?? {}).map(([k, v]) => [k, Number(v)])
  );
  const players = normalizePlayersArray(row.players);
  const matchLetter =
    row.match_letter ??
    buildMatchLetterForLanguage(row.language === "en" ? "a" : "다", row.language);

  return {
    matchLetter,
    status: row.status,
    players,
    connectedPlayers: row.connected_players,
    turn: row.turn,
    timerDuration: row.timer_duration ?? DEFAULT_TIMER_DURATION,
    usedWords: Array.isArray(row.used_words) ? row.used_words : [],
    socketPlayerMap: map,
    language: row.language,
  };
}

/** True when the room was archived after a normal match (at least one survivor or a draw with no survivors). */
export function isCompletedGameRow(row: RoomRow): boolean {
  return row.status === "finished" && !!row.archived_at;
}

const GAME_STATE_COLUMNS = [
  "status",
  "match_letter",
  "turn",
  "players",
  "player_user_map",
  "connected_players",
  "used_words",
  "timer_duration",
  "archived_at",
] as const;

function columnEquals(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * True when a rooms-row UPDATE changed any game-state column. Partial writes
 * (e.g. spectator-list or metadata updates) fire postgres_changes too; clients
 * must ignore those, since rebuilding state from them applies a stale row.
 */
export function roomRowGameStateChanged(oldRow: Partial<RoomRow>, newRow: RoomRow): boolean {
  return GAME_STATE_COLUMNS.some((col) => !columnEquals(oldRow[col], newRow[col]));
}
