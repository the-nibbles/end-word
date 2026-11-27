import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSupabase } from "@/app/components/SupabaseProvider";
import { useCurrentPlayer } from "@/app/hooks/useCurrentPlayer";
import { clearMockSupabaseSession, mockAuthenticatedSupabaseClient } from "../../src/mocks/supabase";
import {
    createTestPlayerWithId
} from "./GameState.test-helpers";

vi.mock("@/app/components/SupabaseProvider", () => ({
	useSupabase: vi.fn(),
}));

const mockedUseSupabase = vi.mocked(useSupabase);

describe("useCurrentPlayer (mock supabase)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		clearMockSupabaseSession();
	});

	it("returns the player whose uid matches the mock session user", async () => {
		const { client } = mockAuthenticatedSupabaseClient("user-2");
		mockedUseSupabase.mockReturnValue(client as never);

		const players = [
			createTestPlayerWithId("P1", "user-1", 0),
			createTestPlayerWithId("P2", "user-2", 1),
			null,
			null,
		];

        const { result } = renderHook(() => useCurrentPlayer(players));

        await waitFor(() => {
            const p = result.current[0];
            expect(p?.uid).toBe("user-2");
            expect(p?.name).toBe("P2");
		});
	});

	it("returns null when no player matches the session user", async () => {
		const { client } = mockAuthenticatedSupabaseClient("ghost-user");
		mockedUseSupabase.mockReturnValue(client as never);

		const players = [createTestPlayerWithId("P1", "user-1", 0), null, null, null];

		const { result } = renderHook(() => useCurrentPlayer(players));

		// Let the async getUser() effect settle; no match keeps null (warns, no throw).
		await waitFor(() => {
			expect(mockedUseSupabase).toHaveBeenCalled();
		});
        await new Promise((r) => setTimeout(r, 0));
        const [player,] = result.current;
		expect(player).toBeNull();
	});

	it("returns null when there is no session", async () => {
		const { client } = mockAuthenticatedSupabaseClient("user-1");
		mockedUseSupabase.mockReturnValue(client as never);
		clearMockSupabaseSession();

		const players = [createTestPlayerWithId("P1", "user-1", 0), null, null, null];

		const { result } = renderHook(() => useCurrentPlayer(players));

        await new Promise((r) => setTimeout(r, 0));
        const [player,] = result.current;
		expect(player).toBeNull();
	});
});
