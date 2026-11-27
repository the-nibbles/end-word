import { describe, expect, it } from "vitest";
import {
    buildInitialGameState,
    clonePlayersArray,
    GameState,
    isRequiredGameState,
    makePlayersArray,
} from "@/shared/GameState";
import { MAX_PLAYERS } from "@/shared/consts";
import {
    createGameStateWithPlayers,
    createTestGameState,
    createTestPlayerWithId,
} from "@tests/unit/GameState.test-helpers";
import {
    getWinnerPlayer,
    shouldEndGameOnPlayerDeath,
} from "@/shared/utils";

// =============================================================================
// UTILITY FUNCTIONS TESTS
// =============================================================================

describe("makePlayersArray", () => {
    it("should create an array of MAX_PLAYERS length", () => {
        const array = makePlayersArray();
        expect(array).toHaveLength(MAX_PLAYERS);
    });

    it("should create an array filled with null values", () => {
        const array = makePlayersArray();
        array.forEach((player) => {
            expect(player).toBeNull();
        });
    });

    it("should work with ServerPlayers type", () => {
        const array = makePlayersArray();
        expect(array).toHaveLength(MAX_PLAYERS);
        array.forEach((player) => {
            expect(player).toBeNull();
        });
    });
});

describe("clonePlayersArray", () => {
    it("should create a new array with the same length", () => {
        const original = makePlayersArray();
        const cloned = clonePlayersArray(original);
        expect(cloned).toHaveLength(MAX_PLAYERS);
        expect(cloned).not.toBe(original);
    });

    it("should clone players correctly", () => {
        const original = makePlayersArray();
        const player = createTestPlayerWithId("Player0", "uid0");
        original[0] = player;
        const cloned = clonePlayersArray(original);
        expect(cloned[0]).toEqual(player);
        expect(cloned[0]).not.toBe(player); // Different object reference
    });

    it("should preserve null values", () => {
        const original = makePlayersArray();
        original[0] = createTestPlayerWithId("Player0", "uid0");
        const cloned = clonePlayersArray(original);
        expect(cloned[0]).not.toBeNull();
        expect(cloned[1]).toBeNull();
    });

    it("should not mutate the original array", () => {
        const original = makePlayersArray();
        const player = createTestPlayerWithId("Player0", "uid0");
        original[0] = player;
        const cloned = clonePlayersArray(original);
        cloned[1] = createTestPlayerWithId("Player1", "uid1", 1);
        expect(original[1]).toBeNull();
    });
});

describe("buildInitialGameState", () => {
    it("should create a game state with default values", () => {
        const state = buildInitialGameState();
        expect(state.status).toBe("waiting");
        expect(state.turn).toBe(0);
        expect(state.connectedPlayers).toBe(0);
        expect(state.players).toHaveLength(MAX_PLAYERS);
        expect(state.matchLetter).toBeDefined();
        // expect(state.matchLetter.block).toBe("가");
    });

    it("should create server game state when server option is true", () => {
        const state = buildInitialGameState();
        expect(state.players).toHaveLength(MAX_PLAYERS);
    });

    it("should create client game state when server option is false or undefined", () => {
        const clientState1 = buildInitialGameState();
        const clientState2 = buildInitialGameState();
        expect(clientState1.players).toHaveLength(MAX_PLAYERS);
        expect(clientState2.players).toHaveLength(MAX_PLAYERS);
    });
});

// describe("isRequiredGameState", () => {});

describe("shouldEndGameOnPlayerDeath", () => {
    it("is true when the hit is lethal and at most two players are alive", () => {
        const solo = createGameStateWithPlayers([
            createTestPlayerWithId("a", "1", 0),
            null,
            null,
            null,
        ]);
        expect(shouldEndGameOnPlayerDeath(solo, 1)).toBe(true);
        expect(shouldEndGameOnPlayerDeath(solo, 2)).toBe(false);

        const twoAlive = createGameStateWithPlayers([
            createTestPlayerWithId("a", "1", 0),
            createTestPlayerWithId("b", "2", 1),
            null,
            null,
        ]);
        expect(shouldEndGameOnPlayerDeath(twoAlive, 1)).toBe(true);
        expect(shouldEndGameOnPlayerDeath(twoAlive, 2)).toBe(false);

        const threeAlive = createGameStateWithPlayers([
            createTestPlayerWithId("a", "1", 0),
            createTestPlayerWithId("b", "2", 1),
            createTestPlayerWithId("c", "3", 2),
            null,
        ]);
        expect(shouldEndGameOnPlayerDeath(threeAlive, 1)).toBe(false);
    });
});

describe("getWinnerPlayer", () => {
    it("returns the sole player with health above zero", () => {
        const players = createGameStateWithPlayers([
            { ...createTestPlayerWithId("loser", "1", 0), health: 0 },
            createTestPlayerWithId("winner", "2", 1),
            null,
            null,
        ]).players;
        expect(getWinnerPlayer(players)?.name).toBe("winner");
    });

    it("returns null when everyone is eliminated", () => {
        const players = createGameStateWithPlayers([
            { ...createTestPlayerWithId("solo", "1", 0), health: 0 },
            null,
            null,
            null,
        ]).players;
        expect(getWinnerPlayer(players)).toBeNull();
    });
});
