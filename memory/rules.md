# Rules

Hard constraints. No exceptions without explicit approval.

---

## R1: Never import server code into client components

`src/app/server/` contains server-only modules (env loading with `dotenv`, Supabase admin clients, `crypto.subtle`). Importing any into a `"use client"` component or `src/shared/` module either leaks secrets to the browser bundle or fails at runtime.

**Server-only files**: `src/lib/site-lock.ts`, `src/app/server/game/roomService.ts`, `src/app/server/game/hostRoleService.ts`, `src/app/server/game/roomDb.ts`, `src/app/server/game/roomBroadcast.ts`, `src/app/server/env.ts`, `src/app/server/logging.ts`, `src/app/server/supabase/server.ts`, `src/app/server/supabase/admin.ts`, `src/app/server/supabase/middleware.ts`.

**Shared values** that both sides need go in `src/shared/` (e.g. `src/shared/site-lock.ts`, `src/shared/consts.ts`, `src/shared/types.ts`).

---

## R2: Prefer existing state patterns before creating a new store

Two Zustand stores exist: `userStore` (`src/app/store/userStore.ts`) and `useInputStore` (inside `src/app/components/game/InputBox.tsx`, accessed via module-level imperative functions: `focusInputBox()`, `getInputValue()`, `resetInput()`, `setInputError()`).

The established cross-component state pattern is `useRef` + `MutableRefObject` (the `gameStateRef` pattern) passed through props.

If considering a new Zustand store, first check whether `userStore` or `gameStateRef` can serve. If not, scope the new store narrowly and place it in `src/app/store/`.

---

## R3: Always gate new broadcast events in the mock allowlist

Every realtime broadcast event (e.g. `EMOTE_EVENT`, `TYPING_DRAFT_EVENT`, `TIMER_SYNC_EVENT`) must be added to `ALLOWED_EVENTS` in `src/app/api/mock-supabase/broadcast/route.ts`. Without this, developers using `MOCK_SUPABASE=true` cannot receive the event, creating a silent gap between dev and production.

Also ensure the new event is handled in `useRoomChannel.ts` for client-side reception.

---

## R4: Always type new environment variables in `env.d.ts`

`src/app/env.d.ts` defines the `NodeJS.ProcessEnv` interface with JSDoc descriptions. Any new env var added to `.env`, `.env.prod`, Vercel environment, or accessed via `envGet()` must have a corresponding typed entry.

Notable vars still untyped and should be added: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SITE_PASSWORD`, `NODE_ENV`.

## R5: Keep `use-cases.md` up to date

When working on any feature or bug that touches a user flow, update [`use-cases.md`](use-cases.md) afterward:

- If the use case is already listed under **Explored** — add any new edge cases, outcomes, or visual behaviors discovered.
- If listed under **Unexplored** and you've now observed it — move it to **Explored** and document what actually happened (not just what was inferred).
- If entirely new — add it to the appropriate category with details.

## R7: Always run `npm run lint` and `npm run check` after every code change

After any code modification (new files, edits, deletions, renames), run both:

```
npm run lint
npm run check
```

`lint` catches `.ts`/`.tsx` code-quality issues (unused vars, `any`, import style).  
`check` (`tsc --noEmit`) catches TypeScript compilation errors (missing imports, type mismatches, duplicate identifiers).

Do not consider a change complete until both pass. If pre-existing errors exist, ensure no *new* errors were introduced (compare against a known-good baseline).

---

## R8: Present testing routes before executing

When the user asks to perform testing, the agent must first present the known testing routes from `testing.md`'s Testing Routes table and ask which to run. The agent must not begin any testing workflow without user confirmation.

---

## R9: API route handlers must explicitly distinguish the caller from the action target

Every API route that calls `getSessionUser()` derives the *caller's* identity from the session cookie. Do not assume that identity is also the *target* of the action.

**Pattern to follow** when a route performs an action on behalf of someone other than the caller:

1. Accept a `targetUserId` field in the request body.
2. Validate that the caller is authorized to act on behalf of `targetUserId` (e.g., verify the caller is the room host).
3. Pass `targetUserId` (not the caller's session ID) to the service function.
4. Log both `callerId` and `targetUserId` separately so the two are distinguishable in logs.

**Anti-pattern** (the bug that motivated this rule):
```typescript
// ❌ Route uses session user as both caller and target implicitly
const result = await handlePlayerExit(admin, roomId, { ...body, userId: user.id });
// When the host calls this on behalf of a disconnected player,
// user.id is the HOST, not the disconnected player. Room dissolves.
```

**Verification checklist for any API route edit:**
- [ ] Does this route call `getSessionUser()`?
- [ ] Is the session user always the person the action applies to, or could it be a proxy caller?
- [ ] If proxy: is there a `targetUserId` in the request body, and is it validated?
- [ ] Are `callerId` and `targetUserId` logged separately in this handler?

After any code modification (new files, edits, deletions, renames), run both:

```
npm run lint
npm run check
```

`lint` catches `.ts`/`.tsx` code-quality issues (unused vars, `any`, import style).  
`check` (`tsc --noEmit`) catches TypeScript compilation errors (missing imports, type mismatches, duplicate identifiers).

Do not consider a change complete until both pass. If pre-existing errors exist, ensure no *new* errors were introduced (compare against a known-good baseline).

---

## R8: Present testing routes before executing

When the user asks to perform testing, the agent must first present the known testing routes from `testing.md`'s Testing Routes table and ask which to run. The agent must not begin any testing workflow without user confirmation.

---

## R6: Memory files must be evidence-based, not assumed

Before writing any claim in a memory file (`memory/*.md`), verify it against the actual source code:

- **File paths** — does the file exist at that exact path? Open it and check.
- **Imports** — does the file actually import what you're claiming? Read the import block.
- **Function names / patterns** — are they spelled correctly and current? Grep the codebase.
- **"X is no longer used" / "Y replaces Z"** — verify both sides of the claim are true in the current code.

If you cannot verify a claim from source, either omit it or mark it with `[unverified]`. Never write a fact about the code from memory or from another memory file without checking the source.
