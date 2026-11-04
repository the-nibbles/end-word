import { describe, expect, it } from "vitest";
import {
    buildInitialGameState,
    compactActivePlayers,
    makePlayersArray,
} from "@/shared/GameState";
import { playerSelfId, sha256Hex } from "@/shared/utils";
import type {GameState } from "@/shared/types";
import { createTestPlayerWithId } from "@tests/unit/GameState.test-helpers";

describe("sha256Hex", () => {
    it("matches the NIST test vector for 'abc'", () => {
        expect(sha256Hex("abc")).toBe(
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        );
    });

    it("matches the NIST test vector for empty string", () => {
        expect(sha256Hex("")).toBe(
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        );
    });

    it("handles multi-block inputs (> 64 bytes)", () => {
        expect(sha256Hex("a".repeat(100))).toBe(
            "2816597888e4a0d3a36b82b83316ab32680eb8f00f8cd3b904d681246d285a0e",
        );
    });
});

describe("playerSelfId", () => {
    it("is deterministic and stable", () => {
        expect(playerSelfId("uid-123")).toBe(playerSelfId("uid-123"));
    });

    it("differs across uids and never reveals the uid", () => {
        const a = playerSelfId("uid-aaa");
        const b = playerSelfId("uid-bbb");
        expect(a).not.toBe(b);
        expect(a).not.toContain("uid-aaa");
        expect(b).not.toContain("uid-bbb");
    });
});

describe("compactActivePlayers socketPlayerMap", () => {
    it("rebuilds socketPlayerMap to match compacted seats", () => {
        const base = buildInitialGameState();
        const players = makePlayersArray();
        players[0] = createTestPlayerWithId("A", "uid-a", 0);
        players[1] = null;
        players[2] = createTestPlayerWithId("B", "uid-b", 2);
        players[3] = createTestPlayerWithId("C", "uid-c", 3);

        const state:GameState = {
            ...base,
            status: "playing",
            players,
            connectedPlayers: 3,
            socketPlayerMap: new Map([
                ["uid-a", 0],
                ["uid-b", 2],
                ["uid-c", 3],
            ]),
        };

        const compacted = compactActivePlayers(state);

        expect(compacted.socketPlayerMap?.get("uid-a")).toBe(0);
        expect(compacted.socketPlayerMap?.get("uid-b")).toBe(1);
        expect(compacted.socketPlayerMap?.get("uid-c")).toBe(2);
        expect(compacted.players[0]?.uid).toBe("uid-a");
        expect(compacted.players[1]?.uid).toBe("uid-b");
        expect(compacted.players[2]?.uid).toBe("uid-c");
        expect(compacted.players).toHaveLength(players.length);
        expect(compacted.connectedPlayers).toBe(3);
    });

    it("drops departed (left) players from the rebuilt socketPlayerMap", () => {
        const base = buildInitialGameState();
        const players = makePlayersArray();
        players[0] = createTestPlayerWithId("A", "uid-a", 0);
        players[1] = { ...createTestPlayerWithId("B", "uid-b", 1), left: true };

        const state:GameState = {
            ...base,
            status: "playing",
            players,
            connectedPlayers: 1,
            socketPlayerMap: new Map([
                ["uid-a", 0],
                ["uid-b", 1],
            ]),
        };

        const compacted = compactActivePlayers(state);

        expect(compacted.players[0]?.uid).toBe("uid-a");
        expect(compacted.players[1]).toBeNull();
        expect(compacted.socketPlayerMap?.has("uid-a")).toBe(true);
        expect(compacted.socketPlayerMap?.has("uid-b")).toBe(false);
    });
});
