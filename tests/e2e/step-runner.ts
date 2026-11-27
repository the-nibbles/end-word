/**
 * Step Runner — debugger-style runner for room-flow.spec.ts
 *
 * WHY THIS EXISTS: `room-flow.spec.ts` registers its bodies via Playwright's
 * `test()` (side effects on import), so it cannot be imported line-by-line.
 * All sharable logic lives side-effect-free in `./room-flow-helpers`, and
 * this file rebuilds each spec test as an array of single-line Steps that
 * you can walk with `next()` like a debugger.
 *
 * Run with:
 *   tsx tests/e2e/step-runner.ts <testName> [--auto] [--break=<substr>]
 *     [--from=<N>] [--headed|--headless] [--slowmo=<ms>] [--no-cleanup]
 *
 *   <testName>  one of roomFlowTestNames (see tests/e2e/test-names.ts)
 *   default mode pauses before EVERY step (debugger-like):
 *     <Enter>/n = run next line, c = run to end, s = skip one line,
 *     l = list steps, b <text> = breakpoint, q = quit
 *   --auto      run all steps without pausing
 *   --break=    pause when step label contains this substring
 *   --from=     start at step index N (0-based, use with l to find N)
 *   --headed    show browser (default in step mode); --headless hides it
 *   --slowmo=   ms delay between Playwright actions
 *   --no-cleanup leave browser open at the end for manual inspection
 *
 * Programmatic (agent) use — import and step line-by-line:
 *   import { createDebugSession, buildSteps, Stepper } from "./step-runner";
 *   const { browser, session } = await createDebugSession("customTest", { headed: true });
 *   const stepper = new Stepper(buildSteps("customTest", session));
 *   await stepper.next(); // run line 0
 *   await stepper.next(); // run line 1 ...
 *   stepper.list();       // see where you are
 *   await stepper.runTo("submit"); // run until label match
 *   await stepper.runAll();        // finish
 */

import { chromium, expect, type Browser } from "@playwright/test";
import { createInterface } from "readline";
import { envSet } from "@/app/server/env";
import {
    E2E_TIMEOUT,
    enterNameAndOpenLobby,
    expectWinner,
    hostCreateRoom,
    joinRoomPage,
    navigateToGameStart,
    pause,
    setupPages,
    waitForHostCanStart,
    type DomEntry,
} from "@tests/e2e/room-flow-helpers";
import {
    roomFlowTestNames,
    type RoomFlowTestName,
} from "@tests/e2e/test-names";
import { gameStrings } from "@/lib/client/ui/game-strings";

/* ------------------------------------------------------------------ */
/* Per-test env presets (mirrors custom-runner.ts testConfigs.envVars; */
/* kept local so importing this file has no side effects).            */
/* ------------------------------------------------------------------ */

const TEST_ENVS: Partial<Record<RoomFlowTestName, Record<string, string>>> = {
    playerHealthDecreases: {
        MOCK_GET_RANDOM_WORD: "true",
        MOCK_LOOKUP_WORD: "true",
        MOCK_WORD_VALIDATION_FAIL: "true",
    },
    endGameWith2Players: {
        MOCK_GET_RANDOM_WORD: "true",
        MOCK_LOOKUP_WORD: "true",
        MOCK_WORD_VALIDATION_FAIL: "true",
    },
    progressRoundsWith4Players: {
        MOCK_GET_RANDOM_WORD: "true",
        MOCK_LOOKUP_WORD: "true",
        MOCK_WORD_VALIDATION_FAIL: "false",
        MOCK_SUPABASE: "true",
        NEXT_PUBLIC_MOCK_SUPABASE: "true",
        SITE_PASSWORD: "",
    },
    customTest: {
        MOCK_GET_RANDOM_WORD: "true",
        MOCK_LOOKUP_WORD: "true",
        MOCK_RANDOM_WORD: "boss",
        MOCK_SUPABASE: "true",
        NEXT_PUBLIC_MOCK_SUPABASE: "true",
        SITE_PASSWORD: "",
    },
};

const TEST_PLAYER_COUNT: Partial<Record<RoomFlowTestName, number>> = {
    resetAfterReload: 1,
    dualBrowserJoin: 2,
    turnChangeUpdatesHighlight: 2,
    gameStartsAfterBothPlayersJoin: 2,
    playerHealthDecreases: 2,
    playerDiesIn3PlayerGame: 3,
    endGameWith2Players: 2,
    endGameWith3Players: 3,
    progressRoundsWith4Players: 4,
    customTest: 2,
};

/* ------------------------------------------------------------------ */
/* Step model                                                          */
/* ------------------------------------------------------------------ */

export type Step = {
    /** Short label shown in `l`; Mãatch with --break / runTo. */
    label: string;
    /** One Playwright line (one fill, click, expect, goto, …). */
    fn: () => Promise<unknown>;
};

const step = (label: string, fn: () => Promise<unknown>): Step => ({
    label,
    fn,
});

export type DebugSession = {
    browser: Browser;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pages: any[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    contexts: any[];
    dom: DomEntry[];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    clientLogs: any[];
    log: (m: string) => void;
    cleanup: () => Promise<void>;
};

/** Launch headed Chromium, apply per-test env, open N isolated pages. */
export async function createDebugSession(
    testName: RoomFlowTestName,
    opts: { headed?: boolean; slowmo?: number } = {},
): Promise<{ browser: Browser; session: DebugSession }> {
    const env = TEST_ENVS[testName] ?? {};
    envSet("CUSTOM_PLAYWRIGHT_RUNNER", "true");
    for (const [k, v] of Object.entries(env))
        envSet(k as keyof typeof process.env, v);

    const browser = await chromium.launch({
        headless: opts.headed === false,
        slowMo: opts.slowmo ?? 0,
    });
    const n = TEST_PLAYER_COUNT[testName] ?? 2;
    const base = await setupPages(browser, n);
    const cleanup = async () => {
        await Promise.allSettled(base.contexts.map((c) => c.close()));
        await browser.close().catch(() => {});
    };
    return {
        browser,
        session: { browser, ...base, cleanup },
    };
}

/* ------------------------------------------------------------------ */
/* Step builders — one Step per Playwright line, mirroring            */
/* room-flow.spec.ts. Add new tests here following the same pattern.  */
/* ------------------------------------------------------------------ */

function commonSetupSteps(
    s: DebugSession,
    opts: { startGame?: boolean; language?: "en" | "ko" } = {},
): Step[] {
    const { pages, dom, log } = s;
    const [host, ...guests] = pages;
    const out: Step[] = [];
    pages.forEach((p, i) =>
        out.push(
            step(`enterNameAndOpenLobby Player${i + 1}`, () =>
                enterNameAndOpenLobby(p, `Player${i + 1}`, log),
            ),
        ),
    );
    let roomId = "";
    out.push(
        step("hostCreateRoom", async () => {
            const r = await hostCreateRoom(host, log, undefined, opts.language ?? "ko");
            roomId = r.roomId;
        }),
    );
    guests.forEach((g, i) =>
        out.push(
            step(`joinRoomPage guest${i + 2}`, () =>
                joinRoomPage(g, roomId, log),
            ),
        ),
    );
    out.push(
        step(`waitForHostCanStart(startGame=${opts.startGame ?? true})`, () =>
            waitForHostCanStart(host, opts.startGame ?? true),
        ),
    );
    if (opts.startGame ?? true)
        out.push(
            step("wait until a submitButton is enabled", () =>
                navigateToGameStartWaitOnly(dom),
            ),
        );
    return out;
}

async function navigateToGameStartWaitOnly(dom: DomEntry[]) {
    await expect
        .poll(async () => {
            for (const entry of dom)
                if (await entry.submitButton.isEnabled({ timeout: E2E_TIMEOUT }))
                    return true;
            return false;
        })
        .toBe(true);
}

/** Full line-by-line steps for a test name. */
export function buildSteps(
    testName: RoomFlowTestName,
    session: DebugSession,
): Step[] {
    const { dom, log } = session;
    const [domA, domB, domC] = dom;

    switch (testName) {
        case "dualBrowserJoin": {
            const pages = dom.map((d) => d.page);
            return [
                ...commonSetupSteps(session),
                step("assert #players visible", () =>
                    expect(pages[0].locator("#players")).toBeVisible({
                        timeout: 5_000,
                    }),
                ),
                step(`assert #players has ${pages.length} children`, () =>
                    expect(pages[0].locator("#players > *")).toHaveCount(
                        pages.length,
                        { timeout: E2E_TIMEOUT },
                    ),
                ),
            ];
        }

        case "playerHealthDecreases": {
            let ml = "";
            return [
                ...commonSetupSteps(session),
                step("read matchLetter", async () => {
                    ml = (await domA.matchLetterDisplay.textContent()) ?? "";
                    if (!ml) throw new Error("match letter missing");
                    log(`matchLetter=${ml}`);
                }),
                step("fill invalid word on A", () =>
                    domA.wordInput.fill(ml, { timeout: E2E_TIMEOUT }),
                ),
                step("click submit on A", () => domA.submitButton.click()),
                step("expect A hearts 5->4", () =>
                    expect(
                        domA.thisPlayerHeartDisplay.locator("span > svg"),
                    ).toHaveCount(4, { timeout: E2E_TIMEOUT }),
                ),
                step("expect B hearts stay 5", () =>
                    expect(
                        domB.thisPlayerHeartDisplay.locator("span > svg"),
                    ).toHaveCount(5, { timeout: E2E_TIMEOUT }),
                ),
                step("expect A panel P1 hearts 4", () =>
                    expect(domA.player1PanelHeartDisplay).toHaveCount(4, {
                        timeout: E2E_TIMEOUT,
                    }),
                ),
                step("expect A panel P2 hearts 5", () =>
                    expect(domA.player2PanelHeartDisplay).toHaveCount(5, {
                        timeout: E2E_TIMEOUT,
                    }),
                ),
                step("expect B panel P1 hearts 4", () =>
                    expect(domB.player1PanelHeartDisplay).toHaveCount(4, {
                        timeout: E2E_TIMEOUT,
                    }),
                ),
            ];
        }

        case "endGameWith2Players": {
            let ml = "";
            const steps: Step[] = [...commonSetupSteps(session)];
            steps.push(
                step("read matchLetter", async () => {
                    ml = (await domA.matchLetterDisplay.textContent()) ?? "";
                    if (!ml) throw new Error("match letter missing");
                }),
            );
            for (let i = 0; i < 4; i++) {
                steps.push(
                    step(`fill invalid word A (${i + 1}/4)`, () =>
                        domA.wordInput.fill(ml, { timeout: E2E_TIMEOUT }),
                    ),
                    step(`submit A (${i + 1}/4)`, () =>
                        domA.submitButton.click(),
                    ),
                    step(`expect A hearts ${5 - (i + 1)}`, () =>
                        expect(
                            domA.thisPlayerHeartDisplay.locator("span > svg"),
                        ).toHaveCount(5 - (i + 1), { timeout: E2E_TIMEOUT }),
                    ),
                );
            }
            steps.push(
                step("fill final invalid word A (5/5)", () =>
                    domA.wordInput.fill(ml, { timeout: E2E_TIMEOUT }),
                ),
                step("submit final word A", () => domA.submitButton.click()),
                step("expectWinner Player2 on A", () =>
                    expectWinner(domA.page, "Player2"),
                ),
                step("expectWinner Player2 on B", () =>
                    expectWinner(domB.page, "Player2"),
                ),
            );
            return steps;
        }

        case "customTest": {
            // Mirrors the active customTest in room-flow.spec.ts:
            // navigate (no start) -> assert playing -> switch -> assert spectating.
            const [host] = dom;
            const hostRoleText = () =>
                host.page.getByText(gameStrings.hostRoleText);
            const hostSwitchButton = () =>
                host.page.getByRole("listitem").first().locator("button");
            return [
                ...commonSetupSteps(session, {
                    startGame: false,
                    language: "en",
                }),
                step("expect host role 'playing'", () =>
                    expect(hostRoleText()).toContainText("playing", {
                        timeout: E2E_TIMEOUT,
                    }),
                ),
                step("click host role switch", () =>
                    hostSwitchButton().click(),
                ),
                step("expect host role 'spectating'", () =>
                    expect(hostRoleText()).toContainText("spectating", {
                        timeout: E2E_TIMEOUT,
                    }),
                ),
            ];
        }

        case "gameStartsAfterBothPlayersJoin": {
            const pages = dom.map((d) => d.page);
            return [
                ...commonSetupSteps(session, { startGame: false }),
                step("expect waiting overlay on A", () =>
                    expect(
                        pages[0].getByText(/waiting for game to start/i),
                    ).toBeVisible({ timeout: E2E_TIMEOUT }),
                ),
                step("expect waiting overlay on B", () =>
                    expect(
                        pages[1].getByText(/waiting for game to start/i),
                    ).toBeVisible({ timeout: E2E_TIMEOUT }),
                ),
                step("host clicks startGame", () =>
                    pages[0]
                        .getByRole("button", { name: gameStrings.startGame })
                        .click(),
                ),
                step("expect submit visible on A", () =>
                    expect(domA.submitButton).toBeVisible({
                        timeout: E2E_TIMEOUT,
                    }),
                ),
                step("expect submit visible on B", () =>
                    expect(domB.submitButton).toBeVisible({
                        timeout: E2E_TIMEOUT,
                    }),
                ),
            ];
        }

        default: {
            // Generic fallback for the remaining tests: full setup, then a
            // hint step. Expand per-test like the cases above as needed.
            log(`[step-runner] no line-by-line builder for ${testName} yet — setup only`);
            void pause;
            void domC;
            return [
                ...commonSetupSteps(session),
                step(`TODO: expand ${testName} line-by-line`, async () => {
                    log(
                        `Add a case for ${testName} in buildSteps() mirroring room-flow.spec.ts`,
                    );
                }),
            ];
        }
    }
}

/* ------------------------------------------------------------------ */
/* Stepper — the debugger core                                         */
/* ------------------------------------------------------------------ */

export class Stepper {
    steps: Step[];
    pc = 0;
    breakpoints: string[] = [];

    constructor(steps: Step[]) {
        this.steps = steps;
    }

    get done() {
        return this.pc >= this.steps.length;
    }

    list(radius = 3) {
        return this.steps
            .map((s, i) => {
                const cursor = i === this.pc ? "=>" : "  ";
                const bp = this.breakpoints.some((b) => s.label.includes(b))
                    ? "●"
                    : " ";
                const near = Math.abs(i - this.pc) <= radius ? "" : "";
                return `${cursor}${bp} [${i}] ${s.label}${near}`;
            })
            .join("\n");
    }

    /** Run exactly one line (like F10 / next). */
    async next(): Promise<void> {
        if (this.done) {
            console.log("[stepper] already at end");
            return;
        }
        const s = this.steps[this.pc];
        console.log(`\n[step ${this.pc}/${this.steps.length - 1}] ${s.label}`);
        const t0 = performance.now();
        try {
            await s.fn();
            console.log(`  ok (${Math.round(performance.now() - t0)}ms)`);
        } catch (e) {
            console.error(
                `  FAILED: ${e instanceof Error ? e.message : String(e)}`,
            );
            throw e;
        } finally {
            this.pc++;
        }
    }

    /** Skip one line without running it. */
    skip() {
        if (!this.done) console.log(`[stepper] skip [${this.pc}] ${this.steps[this.pc].label}`);
        this.pc++;
    }

    /** Run until a label substring matches (exclusive — stops before it). */
    async runTo(substr: string): Promise<void> {
        while (!this.done && !this.steps[this.pc].label.includes(substr))
            await this.next();
    }

    /** Run to end, honouring breakpoints. */
    async runAll(): Promise<void> {
        while (!this.done) {
            const s = this.steps[this.pc];
            if (this.breakpoints.some((b) => s.label.includes(b))) {
                console.log(`[breakpoint] paused before [${this.pc}] ${s.label}`);
                return;
            }
            await this.next();
        }
        console.log("[stepper] finished all steps");
    }
}

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */

function parseArgs(argv: string[]) {
    const positional = argv.filter((a) => !a.startsWith("--"));
    const has = (k: string) => argv.includes(k);
    const val = (k: string) => {
        const hit = argv.find((a) => a.startsWith(`${k}=`));
        return hit ? hit.split("=").slice(1).join("=") : undefined;
    };
    return {
        testName: positional[0] as RoomFlowTestName | undefined,
        auto: has("--auto"),
        from: val("--from") ? Number(val("--from")) : 0,
        brk: val("--break"),
        headed: has("--headed") ? true : has("--headless") ? false : undefined,
        slowmo: val("--slowmo") ? Number(val("--slowmo")) : 0,
        noCleanup: has("--no-cleanup"),
    };
}

async function interactiveLoop(stepper: Stepper): Promise<"quit" | "end"> {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const ask = (q: string) =>
        new Promise<string>((res) => rl.question(q, res));
    console.log("\n" + stepper.list(100));
    console.log(
        "\nCommands: <Enter>/n next · c continue · s skip · l list · b <text> breakpoint · q quit\n",
    );
    try {
        while (!stepper.done) {
            const cur = stepper.steps[stepper.pc];
            const ans = (await ask(`[${stepper.pc}] ${cur.label} > `)).trim();
            if (ans === "" || ans === "n") {
                try {
                    await stepper.next();
                } catch {
                    const retry = await ask("step failed. (r)etry / (s)kip / (q)uit > ");
                    if (retry.trim() === "s") stepper.skip();
                    else if (retry.trim() === "q") return "quit";
                    else stepper.pc--; // retry same step (next() already advanced)
                }
            } else if (ans === "c") {
                await stepper.runAll();
                if (!stepper.done) continue; // hit breakpoint — keep looping
                return "end";
            } else if (ans === "s") stepper.skip();
            else if (ans === "l") console.log("\n" + stepper.list(100));
            else if (ans.startsWith("b ")) {
                stepper.breakpoints.push(ans.slice(2).trim());
                console.log(`breakpoint: ${ans.slice(2).trim()}`);
            } else if (ans === "q") return "quit";
            else console.log("unknown command (n/c/s/l/b/q)");
        }
        return "end";
    } finally {
        rl.close();
    }
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const allowed = Object.values(roomFlowTestNames) as string[];
    if (!args.testName || !allowed.includes(args.testName)) {
        console.error(`Usage: tsx tests/e2e/step-runner.ts <testName> [flags]\n  tests: ${allowed.join(", ")}`);
        process.exit(1);
    }
    if (args.brk === undefined) {
        const envBrk = process.env.STEP_BREAK;
        if (envBrk) args.brk = envBrk;
    }

    const headed = args.headed ?? !args.auto; // visible by default when stepping
    console.log(`[step-runner] ${args.testName} (headed=${headed})`);
    console.log("[step-runner] dev server must be running at http://localhost:3000");

    const { session } = await createDebugSession(args.testName, {
        headed,
        slowmo: args.slowmo,
    });
    const stepper = new Stepper(buildSteps(args.testName, session));
    if (args.brk) stepper.breakpoints.push(args.brk);
    stepper.pc = Math.max(0, Math.min(args.from, stepper.steps.length - 1));

    let outcome: "quit" | "end" = "end";
    try {
        if (args.auto) await stepper.runAll();
        else outcome = await interactiveLoop(stepper);
        console.log(
            outcome === "quit"
                ? `[step-runner] quit at step ${stepper.pc}/${stepper.steps.length}`
                : `[step-runner] PASSED ${args.testName} (${stepper.steps.length} steps)`,
        );
    } catch (e) {
        console.error(`[step-runner] FAILED at step ${stepper.pc}:`, e);
        process.exitCode = 1;
    } finally {
        if (args.noCleanup || outcome === "quit") {
            console.log("[step-runner] leaving browser open (--no-cleanup). Ctrl+C to exit.");
            await new Promise(() => {}); // park for manual inspection
        } else {
            await session.cleanup();
        }
    }
}

const isDirectRun =
    process.argv[1]?.replace(/\\/g, "/").endsWith("tests/e2e/step-runner.ts") ??
    false;
if (isDirectRun) void main();
