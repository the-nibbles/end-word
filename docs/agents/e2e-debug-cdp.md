# E2E Debug Recipe: Playwright `--debug` + CDP + CLI stepping

> STATUS: attempt scrapped. The `--debug` + Inspector F-key stepping approach does not
> work as needed (pauses eat `expect.poll` budgets, one Inspector per page, focus
> juggling). Kept as a record of what was tried. Goal it served: let an AI agent
> triage Playwright tests by seeing the running line of test code plus live page state.

How to run a `tests/e2e/room-flow.spec.ts` test so an AI agent can watch and step it.
Distilled from debugging `endGameWith2Players` (passed 6.9m).

## 1. Env prerequisites

`room-flow.spec.ts` hard-skips / hard-fails without the right env:

- `CUSTOM_PLAYWRIGHT_RUNNER=true` or the test calls `test.skip()` (e.g. `room-flow.spec.ts:587`).
- Per-test mock matrix enforced by `assertEnvVarEquals`. For `endGameWith2Players` (`room-flow.spec.ts:588-594`):
  `MOCK_GET_RANDOM_WORD=true`, `MOCK_LOOKUP_WORD=true`, `MOCK_WORD_VALIDATION_FAIL=true`.
- Full matrix lives in `tests/e2e/custom-runner.ts` (`testConfigs`) and is mirrored in
  `tests/e2e/step-runner.ts` (`TEST_ENVS`). Check there before running any other test name.
- `envGet` reads `process.env` only (`src/app/server/env.ts:21`) — `dotenv` injects from `.env`,
  so the test process itself needs the vars in its shell env, not just `.env.local`.
  Persist dev defaults in `.env.local` AND export them in the run command.

## 2. CDP wiring (`playwright.config.ts:8-21`)

- `PW_CDP_PORT` set → `headless: false`, `workers: 1`,
  `launchOptions.args: --remote-debugging-port=<port>` on the `browser`-fixture Chromium.
- Unset → headless, no endpoint, `playwright-cli attach --cdp` has nothing to connect to.
- Always set it for agent-driven runs.

## 3. Launch command (PowerShell, repo root)

```powershell
$env:MOCK_GET_RANDOM_WORD="true"; $env:MOCK_LOOKUP_WORD="true"; $env:MOCK_WORD_VALIDATION_FAIL="true"; $env:CUSTOM_PLAYWRIGHT_RUNNER="true"; $env:SUPPRESS="true"; $env:PW_CDP_PORT="9222"; npx playwright test tests/e2e/room-flow.spec.ts -g endGameWith2Players --debug
```

- Run in background; `--debug` blocks until the Inspector is driven.
- `webServer` (`playwright.config.ts:23-31`) auto-boots `npm run dev` — no manual dev server needed.
- Verify: `Invoke-RestMethod http://localhost:9222/json/version` returns a Chrome version.

## 4. Inspector behaviour (learnt the hard way)

- `--debug` pauses at start on `about:blank`. Nothing advances until Resume/Step is pressed.
- **One Inspector window per player page, not one per test.**
  `setupPages(browser, N)` (`tests/e2e/room-flow-helpers.ts:245-252`) does N×
  `browser.newContext()` + `ctx.newPage()`. Observed: 2 contexts → 2 `--app=data:text/html`
  Inspector windows (same parent chain `runner → process.js bridge`), created minutes apart,
  titles tracking each page URL (`/`, `/lobby`). Docs say "an inspector per test" — in this
  setup it is per context.
- Pending page = read Inspector titles: the one still on `/` is stuck in
  `enterNameAndOpenLobby`; the one on `/lobby` already finished it
  (`navigateToGameStart` enters the lobby sequentially, `room-flow-helpers.ts:430-432`).
- No CLI stepping API exists. Drive the Inspector with keystrokes:
  ```powershell
  $ws = New-Object -ComObject WScript.Shell
  $ws.AppActivate("Playwright Inspector"); $ws.SendKeys("{F10}")  # step over
  $ws.SendKeys("{F8}")   # resume / run
  ```
- Do not hand-drive the Inspector while an auto-resume loop runs — they fight.

## 5. Attach the CLI and monitor state

```powershell
npx --yes --package @playwright/cli playwright-cli attach --cdp http://localhost:9222
npx --yes --package @playwright/cli playwright-cli -s=e2e tab-list   # tabs appear as setupPages runs
npx --yes --package @playwright/cli playwright-cli -s=e2e snapshot
```

- Right after launch expect `0: about:blank`; after first Resume expect 2 tabs.
  Empty snapshot + `about:blank` = still paused before `setupPages`, not a failure.
- The runner's `log()` output is buffered under `--debug`; the `.out` file shows only
  `Running 1 test...` until the end (`1 passed (6.9m)` / failure + `Slow test file` note).

## 6. Auto-step until done (background monitor pattern)

```powershell
$ws = New-Object -ComObject WScript.Shell
for ($i=1; $i -le 40; $i++) {
  $procs = Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like "*Playwright Inspector*" }
  if (-not $procs) { "done"; break }
  $ws.AppActivate("Playwright Inspector") | Out-Null; Start-Sleep -Milliseconds 300; $ws.SendKeys("{F8}")
  Start-Sleep -Seconds 20
}
```

Stop condition: `1 passed|failed` in runner output, or zero Inspector windows.

## 7. Cleanup gotchas

- Killed `--debug` runs leave orphan Inspectors/browsers. Clean the whole tree:
  `taskkill /PID <runnerPid> /T /F` (runner → `process.js` bridge → chrome children).
- A second Inspector appearing minutes in is normal (second context), not a duplicate run.
  Confirm via `Get-CimInstance Win32_Process` parent chain before killing anything.

## 8. Alternative: programmatic stepping (no Inspector)

`tests/e2e/step-runner.ts` rebuilds tests as `Step[]` with a `Stepper` (`next()` / `runTo()` / `runAll()`).
Prefer it when you need deterministic single-line control instead of F-keys.
Per-test builders live in `buildSteps()`; `endGameWith2Players` is already implemented there.
