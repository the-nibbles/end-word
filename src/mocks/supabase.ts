import type { SupabaseClient } from "@supabase/supabase-js";
import { createMockBrowserClient } from "@/app/server/supabase/mock/createClient";
import {
	MOCK_AUTH_COOKIE,
	setBrowserAuthCookie,
} from "@/app/server/supabase/mock/auth";

/**
 * Test helper that mirrors `npm run dev:mock` client behavior:
 * `src/lib/supabase/client.ts` returns `createMockBrowserClient()` when
 * `NEXT_PUBLIC_MOCK_SUPABASE=true`, and that client reads the session from
 * the `mock-supabase-uid` document cookie (see `mock/auth.ts`).
 *
 * Usage:
 * ```ts
 * const { client, userId } = mockAuthenticatedSupabaseClient("user-1");
 * vi.mocked(useSupabase).mockReturnValue(client);
 * ```
 */
export function mockAuthenticatedSupabaseClient(userId: string): {
	client: SupabaseClient;
	userId: string;
} {
	setBrowserAuthCookie(userId);
	return { client: createMockBrowserClient(), userId };
}

/** Clear the mock auth cookie so `getUser()`/`getSession()` resolve to null. */
export function clearMockSupabaseSession(): void {
	if (typeof document === "undefined") return;
	document.cookie = `${MOCK_AUTH_COOKIE}=; path=/; max-age=0`;
}

/** Unauthenticated mock client (no cookie set). */
export function mockUnauthenticatedSupabaseClient(): {
	client: SupabaseClient;
} {
	clearMockSupabaseSession();
	return { client: createMockBrowserClient() };
}
