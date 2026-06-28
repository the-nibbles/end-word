# Testing

> **INSTRUCTION MANUAL** — Follow the commands in this file as a step-by-step script. Do not improvise your own approach. When the golden rule says "Ask the user for help", do that instead of guessing.

---

## Testing Routes

Testing routes are named, documented sequences that an agent can execute on demand. When asked to perform testing, the agent must present the available routes to the user and ask which to run.

| Route | Description | Steps |
|-------|-------------|-------|
| **Navigate to Start** | From zero to a started game: enter name, create room, start | 5 |

---

## Test Suite Overview

| Layer | Framework | Config | Location |
|-------|-----------|--------|----------|
| E2E | Playwright | `playwright.config.ts`, `playwright.prod.config.ts` | `tests/e2e/` |
| Unit | Vitest | `vitest.config.ts` | `tests/unit/` |

**Run commands**:
- `npm run test:unit` — All unit tests
- `npm run test:watch` — Unit tests in watch mode
- `npm run test:playwright` — Full E2E suite
- `npm run test:playwright:custom <testName>` — Run specific E2E test by name

---

## E2E Tests (`tests/e2e/`)

### Test Names

Defined in `tests/e2e/test-names.ts`. All named tests run via the custom runner.

### Custom Test Slot

**`roomFlowTestNames.customTest`** (line 1182 in `room-flow.spec.ts`) — the only function I am allowed to edit for new E2E tests.

Run with:
```
npm run test:playwright:custom customTest
```

The test is gated by `CUSTOM_PLAYWRIGHT_RUNNER !== "true"` → `test.skip()`, so it only runs through the custom runner.

### Log Capture (`tests/e2e/custom-runner.ts`)

Both runners (`runTestInProcess` for `main()` suite, `runTestSpawn` for single-test CLI arg) save logs per test to:

```
test-results/playwright/custom-runner/<testName>/
├── browser-client-merged.log   ← browser console + client logs, ANSI-stripped
├── server.log                  ← structured server logs (copied from logs/server.log)
├── out.json                    ← Playwright JSON report (with stdout embedded)
```

**In-process runner** (`main()`): monkey-patches `console.log/warn/error` to tee output to `browser-client-merged.log` during the run. Copies `logs/server.log` in `finally` block.

**Spawn runner** (single test via `npx ... playwright test`): extracts `stdout` entries from Playwright's JSON report (`out.json`) after subprocess exits. Copies `logs/server.log` in `exit` handler.

`stdio: "inherit"` is used for spawn (preserves terminal output + UI mode). ANSI escape codes are stripped via `stripAnsi()`.

### `navigateToGameStart()` Flow

The single-call setup that goes from zero to a started game:

1. **`enterNameAndOpenLobby(page, name, log)`**
   - Navigate to `/`
   - Fill name input with player name
   - Click "Go to lobby"
   - Wait for URL to be `/lobby`

2. **`hostCreateRoom(page, log, roomName, language, solo)`**
   - Fill room name
   - Set language (Korean/English)
   - Set timer duration (15s/30s/45s/60s/90s)
   - Click "Create & join"
   - Wait for URL to be `/room/:id`

3. ***(multiplayer only)* `joinRoomPage(page, roomId, log)`**
   - Navigate to `/room/:roomId`
   - Wait for "Join as Player" button, click it
   - Wait for "Waiting for game to start..." to appear

4. **`waitForHostCanStart(hostPage)`**
   - **Poll for `Players (N)` list to show expected count**
   - Click "Start game"

5. Wait until at least one submit button is enabled → game is live

### Setup & Teardown Pattern (`room-flow.spec.ts`)

```ts
test(roomFlowTestNames.customTest, async ({ browser, request }, testInfo) => {
    if (envGet("CUSTOM_PLAYWRIGHT_RUNNER") !== "true") test.skip();
    assertEnvVarEquals({ /* env vars */ }, testInfo.title);

    const TIMEOUT = E2E_TIMEOUT;
    const { pages, contexts, clientLogs, log, dom } = await setupPages(browser, N);
    // or: const [domA, domB, ...] = dom;

    try {
        await navigateToGameStart(pages, dom, log, { language: "en", solo: true });
        // ... test interactions and assertions ...
    } catch (err) {
        log(`TEST ERROR: ${err instanceof Error ? err.message : String(err)}`);
        throw err;
    } finally {
        await testCleanUp(contexts, clientLogs, request, log);
    }
});
```

### `setupPages(browser, N)` Returns

- `pages` — `Page[]` (browser pages, one per player)
- `contexts` — `BrowserContext[]`
- `dom` — `DomEntry[]` (pre-configured locators per page)
- `clientLogs` — `LogEntry[]` (accumulated console + server logs)
- `log(message)` — Timestamped logger that pushes to `clientLogs`

### `DomEntry` Locators

| Field | Description |
|-------|-------------|
| `homepageInput` | Name input on homepage |
| `highlightInput` | Hidden highlight input (for Korean composition) |
| `wordInput` | Active word submission input |
| `submitButton` | Submit word button |
| `loadingBlur` | Backdrop blur overlay during loading |
| `matchLetterDisplay` | Current match letter display |
| `player1PanelHeartDisplay` | Player1's heart icons in roster |
| `player2PanelHeartDisplay` | Player2's heart icons in roster |
| `thisPlayerHeartDisplay` | Current player's heart icons |
| `page` | The underlying Playwright page |

### Environment Variable Assertions

Always assert required env vars at the top of each test:

| Test Scenario | Env Vars |
|---------------|----------|
| Standard E2E | `MOCK_GET_RANDOM_WORD=true`, `MOCK_LOOKUP_WORD=true`, `MOCK_WORD_VALIDATION_FAIL=false` |
| Health/Death tests | `MOCK_WORD_VALIDATION_FAIL=true` (causes every word to fail validation, enabling death-by-submission) |
| Mock Supabase | `MOCK_SUPABASE=true`, `NEXT_PUBLIC_MOCK_SUPABASE=true`, `SITE_PASSWORD=""` |

### Multiplayer Waiting

Must wait/poll for the `Players (N)` text + correct list item count **before** clicking "Start game". The host should not start until all expected players have joined.

### Common Test Patterns (from existing tests)

- **Heart count assertions**: `dom[0].thisPlayerHeartDisplay.locator("span")` — count spans to determine health (5 hearts = full health, 4 = damaged, 1 skull = dead)
- **Turn detection**: `dom.wordInput.isEnabled()` — active player has the only enabled input
- **Match letter**: `dom.matchLetterDisplay.textContent()` — read current match letter, submit word starting with it
- **Round counter**: Locate element with `div.g2.inline-flex` containing "Round" text, read `span.font-semibember` value
- **Winner detection**: `expectWinner(page, "PlayerName")` — checks for "Winner is:" text and `.stat-value` with winner name

---

## Unit Tests (`tests/unit/`)

### Setup (`setup.ts`)
- MSW test server starts once via `startMswTestServer()`
- After each test: `resetMswHandlers()` + optional localStorage clear
- MSW mocks: dictionary API at `http://localhost:8000/lookup/:word` and `/dictionary/word/:word`

### Critical Rule
In `tests/unit/setup.ts`, all `import` statements MUST come before `process.env` assignments due to ESM import hoisting.

### Test Helpers (`tests/unit/GameState.test-helpers.ts`)
- `createTestPlayer(name, uid?, seat?)` — Build a `Player` object
- `createTestPlayerWithId(name, uid, seat?)` — Build a `PlayerWithId`
- `createTestGameState(overrides?)` — Build default `GameState` with optional overrides
- `createGameStateWithPlayers(players[])` — Build state with specific player slots filled

### Mock Dictionary Data
- `src/mocks/handlers.ts` — Word lookup returns `{ key, data: [word, word+"ed", word+"ing"] }`
- `MOCK_LOOKUP_WORD=true` enables mock lookups

---

## Agent-Browser Patterns (Interactive Testing)

> **INSTRUCTION MANUAL SECTION** — The commands below are to be executed verbatim, one by one. Do not paraphrase, combine, or skip steps. Run them as written.

### Setup

Two manual prerequisites:
1. Dev server running: `npm run dev:mock` (in background subagent)
2. Browser at `localhost:3000`: `agent-browser --headed open http://localhost:3000`

### Golden Rule: When Stuck, Ask the User

Do NOT guess commands. Do NOT try random approaches. Do NOT spiral. **Ask the user for help.**

### Prerequsites for this session

- `agent-browser open http://localhost:3000` — already navigated to the app
- Dev server already running on port 3000

### Reliable Cross-Process Commands

These survive across separate agent-browser invocations (no shared session state needed):

| Goal | Command |
|------|---------|
| See what's on the page | `snapshot` or `snapshot -i` (interactive elements only) |
| Click a button | `find role button click --name "ButtonText"` |
| Check URL | `get url` |
| Get element value | `get value 'css-selector'` or `eval "...value"` |
| Fill a text input | `eval "document.querySelector('input').focus(); document.querySelector('input').select()"` then `keyboard type "text"` |
| Execute JS | `eval "console.log(document.title)"` |

### Why Refs (@eN) Are Tricky

Each `agent-browser` invocation is an independent process. Refs from a `snapshot` are only valid within that same process.

**Works**: `batch --bail @('snapshot -i', 'click @e3')` — both commands share one process.
**Fails**: `snapshot -i` then separately `click @e3` — ref e3 expired.

### When a Command Fails

| Symptom | Likely Cause | Fix |
|---------|-------------|-----|
| "Element not found" | Stale refs | Take a new `snapshot -i` |
| Command silent/nothing happens | Wrong element type | Check the snapshot for the exact role/name |
| Multiple commands in a row fail | Session may have dropped | Re-open with `agent-browser open http://localhost:3000` |
| Text input has garbage | Previous `fill` partially wrote | Use `eval` to clear: `querySelector('input').value = ''` |

### Navigate to Game Start — Run These Commands

Execute each command in order. Do not skip steps. Do not rephrase.

**Step 1 — Enter name & go to lobby** (prereq: already on `localhost:3000`):
```
eval "document.querySelector('input').focus(); document.querySelector('input').select()"
keyboard type "Player1"
find role button click --name "Go to lobby"
```

**Step 2 — Create room**:
```
eval "document.querySelector('input').focus(); document.querySelector('input').select()"
keyboard type "MyRoom"
find role button click --name "English"
find role button click --name "90s"
find role button click --name "Create &"
```

**Step 3 — Verify room page loaded**:
```
get url
```
Expected: `/room/:id`

**Step 4 — Start game** (solo — auto-joins, game auto-starts):
```
find role button click --name "Start game"
```

**Step 5 — Verify game is live**:
```
snapshot -i
```
Expected: enabled textbox + "Submit Word" button
