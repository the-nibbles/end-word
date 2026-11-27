import { DEFAULT_TIMER_DURATION } from "@/shared/consts";
import type { RoomRow } from "@/shared/typesRoom";
import { buildMatchLetterForLanguage } from "@/shared/utils";
import { GameState } from "./types";

export function rowToGameState(row: RoomRow): GameState {
    const map = new Map<string, number>(
        Object.entries(row.player_user_map ?? {}).map(([k, v]) => [
            k,
            Number(v),
        ]),
    );
    const players = row.players;
    const matchLetter =
        row.match_letter ??
        buildMatchLetterForLanguage(
            row.language === "en" ? "a" : "다",
            row.language,
        );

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
