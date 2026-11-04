import { describe, expect, it } from "vitest";
import { gameStateReducer } from "@/shared/GameState";
import { MAX_PLAYERS } from "@/shared/consts";
import { GameState, Player } from "@/shared/types";
import {
    createGameStateWithPlayers,
    createTestGameState,
    createTestPlayerWithId,
} from "@tests/unit/GameState.test-helpers";

// =============================================================================
// PLAYER MANAGEMENT FUNCTIONS TESTS
// =============================================================================

describe("registerPlayer", () => {
    it("should not mutate the original state", () => {
        const state = createTestGameState();
        const player = createTestPlayerWithId("Player0", "uid0", 0);
        const action = {
            type: "registerPlayer" as const,
            payload: [state, player] as [GameState, Player],
        };

        const originalPlayers = [...state.players];
        gameStateReducer(state, action);
        expect(state.players).toEqual(originalPlayers);
    });
});

describe("addPlayer", () => {
    it("should add a player to the first available seat", () => {
        const state = createTestGameState();
        const player = createTestPlayerWithId("Player0", "uid0");
        const action = {
            type: "addPlayer" as const,
            payload: [state, player] as [GameState, Player],
        };
        const result = gameStateReducer(state, action);
        expect(result.players[0]).toBeDefined();
        expect(result.players[0]?.name).toBe("Player0");
        expect(result.players[0]?.seat).toBe(0);
    });

    it("should add a player to the next available seat", () => {
        const state = createGameStateWithPlayers([
            createTestPlayerWithId("Player0", "uid0", 0),
            null,
            null,
            null,
            null,
        ]);
        const player = createTestPlayerWithId("Player1", "uid1");
        const action = {
            type: "addPlayer" as const,
            payload: [state, player] as [GameState, Player],
        };
        const result = gameStateReducer(state, action);
        expect(result.players[1]).toBeDefined();
        expect(result.players[1]?.name).toBe("Player1");
        expect(result.players[1]?.seat).toBe(1);
    });

    it("should throw error when no seats are available", () => {
        const players = Array(MAX_PLAYERS)
            .fill(null)
            .map((_, i) =>
                createTestPlayerWithId(`Player${i}`, `uid${i}`, i)
            );
        const state = createGameStateWithPlayers(players);
        const player = createTestPlayerWithId("NewPlayer", "new-uid");
        const action = {
            type: "addPlayer" as const,
            payload: [state, player] as [GameState, Player],
        };
        expect(() => gameStateReducer(state, action)).toThrow("No available seat");
    });

    it("should throw error when player name is missing", () => {
        const state = createTestGameState();
        const player = { ...createTestPlayerWithId("", "uid0"), name: "" };
        const action = {
            type: "addPlayer" as const,
            payload: [state, player] as [GameState, Player],
        };
        expect(() => gameStateReducer(state, action)).toThrow("Player name is missing");
    });
});

describe("removePlayer", () => {
    it("should remove a player from the specified seat", () => {
        const state = createGameStateWithPlayers([
            createTestPlayerWithId("Player0", "uid0", 0),
            createTestPlayerWithId("Player1", "uid1", 1),
            null,
            null,
            null,
        ]);
        const playerToRemove = createTestPlayerWithId("Player0", "uid0", 0);
        const action = {
            type: "removePlayer" as const,
            payload: [state, playerToRemove] as [GameState, Player],
        };
        const result = gameStateReducer(state, action);
        expect(result.players[0]).toBeNull();
        expect(result.players[1]).not.toBeNull();
    });

    // todo - this sets to "waiting" instead of "playing". not sure what the correct behaviour should be.
    it("should update connectedPlayers count after removal", () => {
        const state = createGameStateWithPlayers([
            createTestPlayerWithId("Player0", "uid0", 0),
            createTestPlayerWithId("Player1", "uid1", 1),
            null,
            null,
            null,
        ]);
        const playerToRemove = createTestPlayerWithId("Player0", "uid0", 0);
        const action = {
            type: "removePlayer" as const,
            payload: [state, playerToRemove] as [GameState, Player],
        };
        const result = gameStateReducer(state, action);
        expect(result.connectedPlayers).toBe(1);
        // todo: not sure if this should be "waiting", or if the behvaiour
        // should be some thing else but i'll set it to represent how the app is
        // right now
        expect(result.status).toBe("waiting");
    });

    it("should throw error when player seat is undefined", () => {
        const state = createTestGameState();
        const playerWithoutSeat = createTestPlayerWithId("Player0", "uid0");
        const action = {
            type: "removePlayer" as const,
            payload: [state, playerWithoutSeat] as [GameState, Player],
        };
        expect(() => gameStateReducer(state, action)).toThrow("Player UID is undefined");
    });

    it("should not mutate the original state", () => {
        const state = createGameStateWithPlayers([
            createTestPlayerWithId("Player0", "uid0", 0),
            null,
            null,
            null,
            null,
        ]);
        const playerToRemove = createTestPlayerWithId("Player0", "uid0", 0);
        const action = {
            type: "removePlayer" as const,
            payload: [state, playerToRemove] as [GameState, Player],
        };
        gameStateReducer(state, action);
        expect(state.players[0]).not.toBeNull();
    });
});

describe("addPlayerToArray", () => {
    it("should add a player to the specified seat", () => {
        const state = createTestGameState();
        const player = createTestPlayerWithId("Player0", "uid0", 2);
        const action = {
            type: "addPlayerToArray" as const,
            payload: [state, player] as [GameState, Player],
        };
        const result = gameStateReducer(state, action);
        expect(result.players[2]).toBeDefined();
        expect(result.players[2]?.name).toBe("Player0");
        expect(result.players[2]?.seat).toBe(2);
    });

    it("should update uid for player at seat I", () => {
        const SEAT = 1;
        const state = createTestGameState();
        const player = createTestPlayerWithId("Player0", "uid0", SEAT);
        const action = {
            type: "addPlayerToArray" as const,
            payload: [state, player] as [GameState, Player],
        };
        const result = gameStateReducer(state, action);
        const updatedPlayer = result.players[SEAT];
        expect(updatedPlayer).toHaveProperty("uid");
        expect((updatedPlayer as Player).uid).toBe("uid0");
    });

    it("should throw error when player seat is undefined", () => {
        const state = createTestGameState();
        const playerWithoutSeat = createTestPlayerWithId("Player0", "uid0");
        const action = {
            type: "addPlayerToArray" as const,
            payload: [state, playerWithoutSeat] as [GameState, Player],
        };
        expect(() => gameStateReducer(state, action)).toThrow("must have a seat");
    });

    it("should update connectedPlayers count", () => {
        const state = createTestGameState();
        const player = createTestPlayerWithId("Player0", "uid0", 0);
        const action = {
            type: "addPlayerToArray" as const,
            payload: [state, player] as [GameState, Player],
        };
        const result = gameStateReducer(state, action);
        expect(result.connectedPlayers).toBe(1);
    });
});
