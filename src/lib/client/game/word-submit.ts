import { CustomDispatch, GameStateDispatch } from "@/shared/GameState";
import { GameState, Player } from "@/shared/types";
import { shouldEndGameOnPlayerDeath } from "@/shared/utils";
import { ConsoleTransport, LogLayer } from "loglayer";
import { Files, isLoggingEnabled } from "../logging-manager";

const L: Files = "word-submit";
const logger = new LogLayer({
    transport: new ConsoleTransport({
        logger: console,
        enabled: isLoggingEnabled(L),
        appendObjectData: true,
    }),
}).withPrefix(L);

export type SubmitWordResponse =
    | { success: true; gameState: GameState }
    | { success: false; reason: string; gameState?: GameState };

/**
 * This function is ran after the player submits a word to the server, and gets a response.
 * @param response
 * @param word
 */
export function submitWordCallback(
    gameState: GameState,
    currentPlayer: Player,
    dispatch: GameStateDispatch,
    setInputError: (error: boolean, message?: string) => void,
    response: SubmitWordResponse,
    word: string,
) {
    logger
        .withMetadata({
            word,
            success: response.success,
            reason: !response.success ? response.reason : undefined,
        })
        .info("submitWordCallback");
    if (response.success) {
        return correctWord(
            gameState,
            currentPlayer,
            dispatch,
            response.gameState,
            word,
        );
    } else {
        return wrongWord(
            gameState,
            currentPlayer,
            dispatch,
            response.gameState ?? null,
            setInputError,
            response.reason,
        );
    }
}

export function correctWord(
    gameState: GameState,
    currentPlayer: Player,
    dispatch: GameStateDispatch,
    responseGameState: GameState,
    word: string,
): CustomDispatch {
    const state = { ...responseGameState };
    if (currentPlayer) {
        return {
            type: "custom",
            payload: [
                state,
                ["setPlayerLastWord", "gameStateUpdateClient"],
                [[word], [currentPlayer, state]],
            ],
        };
    } else {
        return {
            type: "custom",
            payload: [
                responseGameState,
                ["gameStateUpdateClient"],
                [[currentPlayer, state]]
            ],
        };
    }
}

export function wrongWord(
    gameState: GameState,
    currentPlayer: Player,
    dispatch: GameStateDispatch,
    responseGameState: null | GameState,
    setInputError: (error: boolean, message?: string) => void,
    reason: string | undefined,
): CustomDispatch {
    setInputError(true, reason);

    if (responseGameState) {
        // if the server has ended the game (i.e. because other players died, or this player died.)
        return {
            type: "custom",
            payload: [
                responseGameState,
                ["gameStateUpdateClient"],
                [[currentPlayer, gameState]],
            ],
        };
    }

    const health = currentPlayer.health;
    const seat = currentPlayer.seat;
    if (shouldEndGameOnPlayerDeath(gameState, health)) {
        return {
            type: "custom",
            payload: [
                gameState,
                ["decreasePlayerHealth", "endGame"],
                [[health, seat], []],
            ],
        };
    } else {
        return {
            type: "custom",
            payload: [gameState, ["decreasePlayerHealth"], [[health, seat]]],
        };
    }
}
