import type {
    APIRequestContext,
    Browser,
    BrowserContext,
    Locator,
    Page,
} from "@playwright/test";
import { expect } from "@playwright/test";
import { envGet } from "@/app/server/env";
import { E2ETestAssertionError, TestEnvError } from "@/shared/errors";
import { gameStrings } from "@/lib/client/ui/game-strings";

export const E2E_TIMEOUT = 20_000;

export type LogEntry = {
    ts: number;
    msg: string;
    source: "client" | "browser" | "server";
};

/** Builds a tuple type of length N filled with T */
export type BuildTuple<T, N extends number, R extends T[] = []> =
    R["length"] extends N ? R : BuildTuple<T, N, [...R, T]>;

export type DomEntry = {
    homepageInput: Locator;
    highlightInput: Locator;
    wordInput: Locator;
    submitButton: Locator;
    loadingBlur: Locator;
    matchLetterDisplay: Locator;
    player1PanelHeartDisplay: Locator;
    player2PanelHeartDisplay: Locator;
    thisPlayerHeartDisplay: Locator;
    exitButton: Locator;
    page: Page;
};

/**
 * Validates env vars then throws on mismatch.
 * A: reads each `vars` entry via `envGet`
 * B: collects a message per mismatch mentioning the `testTitle`
 * C: throws `TestEnvError` with actual vs expected JSON
 */
export function assertEnvVarEquals(
    vars: Record<string, string>,
    testTitle: string,
) {
    const errors: string[] = [];
    for (const [varName, expectedValue] of Object.entries(vars)) {
        if (envGet(varName as keyof typeof process.env) != expectedValue) {
            errors.push(
                `${varName} must be ${expectedValue === "true" ? "enabled" : "disabled"} for the ${testTitle} e2e tests`,
            );
        }
    }
    if (errors.length > 0) {
        throw new TestEnvError(
            errors.join("\n") +
                "\nActual: " +
                JSON.stringify(
                    Object.fromEntries(
                        Object.entries(vars).map(([k]) => [
                            k,
                            envGet(k as keyof typeof process.env),
                        ]),
                    ),
                    null,
                    2,
                ) +
                "\nExpected: " +
                JSON.stringify(vars, null, 2),
        );
    }
}

/**
 * Sleeps then resolves.
 * A: waits `seconds * 1000` ms via `setTimeout`
 */
export async function pause(seconds: number) {
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
}

/**
 * Extracts the room id from the url.
 * A: matches `/room/([^/?#]+)` against the `url`
 * B: returns the captured id or throws `E2ETestAssertionError` for `/room/:id`
 */
export function roomIdFromUrl(url: string): string {
    const match = url.match(/\/room\/([^/?#]+)/);
    if (!match)
        throw new E2ETestAssertionError(`Expected /room/:id URL, got ${url}`);
    return match[1];
}

/**
 * Fetches server logs then prints merged logs.
 * A: GETs `/__test/server-logs` and expects `{ logs: { ts, msg }[] }`
 * B: merges the `clientLogs` with the server logs sorted by `ts`
 * C: prints the merged entries chronologically to the console
 */
export async function collectAndPrintMergedLogs(
    clientLogs: LogEntry[],
    request: APIRequestContext,
): Promise<void> {
    try {
        const logsRes = await request.get("/__test/server-logs");
        let serverLogs: LogEntry[] = [];
        if (logsRes.ok()) {
            try {
                const logs = await logsRes.json();
                if (Array.isArray(logs.logs)) {
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    serverLogs = logs.logs.map((l: any) => ({
                        ts: typeof l.ts === "number" ? l.ts : Date.now(),
                        msg:
                            typeof l.msg === "string"
                                ? l.msg
                                : JSON.stringify(l),
                        source: "server" as const,
                    }));
                }
            } catch (parseError) {
                console.warn(
                    "[collectAndPrintMergedLogs] Failed to parse server logs:",
                    parseError,
                );
            }
        } else {
            console.warn(
                `[collectAndPrintMergedLogs] Failed to fetch server logs: ${logsRes.status()} ${logsRes.statusText()}`,
            );
        }

        const merged = [
            ...clientLogs.map((l) => ({
                ...l,
                source: l.source ?? ("client" as const),
            })),
            ...serverLogs,
        ].sort((a, b) => a.ts - b.ts);

        console.log("----- merged logs (chronological) -----");
        for (const entry of merged) {
            console.log(
                new Date(entry.ts).toISOString(),
                `[${entry.source}]`,
                entry.msg,
            );
        }
        console.log("----- end merged logs -----");
    } catch (error) {
        console.error(
            "[collectAndPrintMergedLogs] Error collecting logs:",
            error,
        );
        if (clientLogs.length > 0) {
            console.log(
                "----- client logs only (server logs unavailable) -----",
            );
            for (const entry of clientLogs) {
                console.log(
                    new Date(entry.ts).toISOString(),
                    `[${entry.source}]`,
                    entry.msg,
                );
            }
            console.log("----- end client logs -----");
        }
    }
}

/**
 * Creates isolated pages then builds their locators.
 * A: creates `count` contexts on `http://localhost:3000` with `1000x1000` viewports
 * B: forwards each page console into the `clientLogs`
 * C: maps each page to a `DomEntry` with the name, highlight, word, submit, match-letter, hearts, and exit locators
 */
export async function setupPages(
    browser: Browser,
    count: number,
): Promise<{
    pages: Page[];
    contexts: BrowserContext[];
    dom: DomEntry[];
    clientLogs: LogEntry[];
    log: (message: string) => void;
}> {
    const baseURL = "http://localhost:3000";
    const clientLogs: LogEntry[] = [];
    const log = (message: string) => {
        const ts = Date.now();
        const entry: LogEntry = {
            ts,
            msg: `[client] ${message}`,
            source: "client",
        };
        clientLogs.push(entry);
        console.log(new Date(ts).toISOString(), entry.msg);
    };

    const attachConsole = (pageLabel: string, page: Page) => {
        page.on("console", (msg) => {
            const ts = Date.now();
            const line = `[browser:${pageLabel}] ${msg.type()}: ${msg.text()}`;
            clientLogs.push({ ts, msg: line, source: "browser" });
            console.log(new Date(ts).toISOString(), line);
        });
    };

    const playerPanelHearts = (page: Page, playerName: string) =>
        page
            .locator("#players > *")
            .filter({
                hasText: playerName,
            })
            .locator("span > svg");

    const locators = (page: Page): Omit<DomEntry, "page"> => ({
        homepageInput: page.getByRole("textbox", { name: /your name/i }),
        highlightInput: page.locator('input[aria-hidden="true"]').first(),
        wordInput: page.locator(
            'input[type="text"]:not([readonly]):not([aria-hidden="true"])',
        ),
        submitButton: page.getByRole("button", {
            name: gameStrings.submitButtonText,
        }),
        loadingBlur: page.locator("div.backdrop-blur-sm"),
        matchLetterDisplay: page
            .locator(`section[aria-label="${gameStrings.matchLetter}"]`)
            .locator("span.font-mono"),
        player1PanelHeartDisplay: playerPanelHearts(page, "Player1"),
        player2PanelHeartDisplay: playerPanelHearts(page, "Player2"),
        thisPlayerHeartDisplay: page.locator("div.g2-status-tile").filter({
            has: page.locator("span > svg"),
        }),
        exitButton: page.getByRole("button", { name: "Exit" }),
    });

    const browserOptions = { baseURL };
    const contexts: BrowserContext[] = [];
    const pages: Page[] = [];

    for (let i = 0; i < count; i++) {
        const ctx = await browser.newContext(browserOptions);
        const page = await ctx.newPage();
        await page.setViewportSize({ height: 1000, width: 1000 });
        attachConsole(String.fromCharCode(65 + i), page);
        contexts.push(ctx);
        pages.push(page);
    }

    const dom = pages.map((p) => ({ ...locators(p), page: p }));

    return {
        pages,
        contexts,
        dom,
        clientLogs,
        log,
    };
}


export async function isLobbyPage(page: Page): Promise<boolean> {
    await expect(page).toHaveURL(/\/lobby/, { timeout: E2E_TIMEOUT });
    await expect(page.getByRole("heading", { name: "Lobby" })).toBeVisible({
        timeout: E2E_TIMEOUT,
    });
    return true;
}

/**
 * Enters name on home then opens the lobby.
 * A: goes to the root page `/`
 * B: enters the `name` into the textbox
 * C: clicks `go to lobby` and waits for the url to change to "/lobby"
 */
export async function enterNameAndOpenLobby(
    page: Page,
    name: string,
    log: (message: string) => void,
) {
    log(`goto / and enter lobby as ${name}`);
    await page.goto("/", { timeout: E2E_TIMEOUT });
    await page
        .getByRole("textbox", { name: /your name/i })
        .waitFor({ state: "visible", timeout: E2E_TIMEOUT });
    await page.getByRole("textbox", { name: /your name/i }).fill(name);
    await page.getByRole("button", { name: /go to lobby/i }).click();
    await page.waitForURL("**/lobby", { timeout: E2E_TIMEOUT });
}

/**
 * > user must already be on the lobby page
 * Create a room, from the lobby page.
 * A: fills the `room name` placeholder with the `roomName`
 * B: clicks `english` or `korean` then clicks `create & join`
 * C: waits for the url to change to `/room/` and parses the id from it
 */
export async function hostCreateRoom(
    page: Page,
    log: (message: string) => void,
    roomName = `E2E Room ${Date.now()}`,
    language: "en" | "ko" = "ko",
): Promise<{ roomId: string; roomName: string }> {
    expect(isLobbyPage(page)).toBeTruthy();
    log(`host: create & join room "${roomName}" with language ${language}`);
    await page.getByPlaceholder(/room name/i).fill(roomName);
    if (language === "en") {
        await page.getByRole("button", { name: /english/i }).click();
    } else {
        await page.getByRole("button", { name: /korean/i }).click();
    }
    await page.getByRole("button", { name: /create & join/i }).click();
    try {
        await page.waitForURL("**/room/**", {
            timeout: E2E_TIMEOUT,
            waitUntil: "commit",
        });
    } catch {
        const errorText = await page
            .locator("p")
            .filter({ hasText: /failed|error|could not/i })
            .first()
            .textContent()
            .catch(() => null);
        throw new E2ETestAssertionError(
            `Host failed to create room${errorText ? `: ${errorText}` : ""} (url: ${page.url()})`,
        );
    }
    const roomId = roomIdFromUrl(page.url());
    log(`host: room id ${roomId}`);
    return { roomId, roomName };
}

/**
 * Waits for the room page then joins as player.
 * A: waits for the url to change to `/room/` with no `could not join` and no `joining room` text
 * B: clicks the `joinAsPlayer` button
 * C: checks for the "Waiting for game to start" screen to appear
 */
export async function waitForRoomPageReady(page: Page) {
    await page.waitForURL("**/room/**", { timeout: E2E_TIMEOUT });

    await expect(page.getByText(/could not join this room/i)).not.toBeVisible({
        timeout: E2E_TIMEOUT,
    });
    await expect(page.getByText(/joining room/i)).not.toBeVisible({
        timeout: E2E_TIMEOUT,
    });
    await expect(page.getByText(/loading.../i)).not.toBeVisible({
        timeout: E2E_TIMEOUT,
    });

    const joinButton = page.getByRole("button", {
        name: gameStrings.joinAsPlayer,
    });

    await joinButton.isVisible({ timeout: E2E_TIMEOUT });
    await joinButton.click();

    await expect
        .poll(
            async () =>
                await page
                    .getByText(/Waiting for game to start.../i)
                    .isVisible({ timeout: E2E_TIMEOUT }),
            { timeout: E2E_TIMEOUT },
        )
        .toBeTruthy();
}

/**
 * Joins an existing room then waits until ready.
 * A: goes to `/room/roomId`
 * B: waits for the room page to accept the player via `waitForRoomPageReady`
 */
export async function joinRoomPage(
    page: Page,
    roomId: string,
    log: (message: string) => void,
) {
    log(`[${page}] join room ${roomId}`);
    await page.goto(`/room/${roomId}`, { timeout: E2E_TIMEOUT });
    await waitForRoomPageReady(page);
}

/**
 * Waits for the start button then optionally starts the game.
 * A: polls for the `startGame` button to become visible
 * B: returns early when `startGame` is false
 * C: clicks the `startGame` button
 */
export async function waitForHostCanStart(hostPage: Page, startGame = true) {
    const startButton = hostPage.getByRole("button", {
        name: gameStrings.startGame,
    });
    await expect
        .poll(async () => startButton.isVisible(), {
            timeout: E2E_TIMEOUT,
        })
        .toBe(true);
    if (!startGame) return;
    await startButton.click();
}

/**
 * Logs players in then drives them to game start.
 * A: enters each page as `Player1..N` via `enterNameAndOpenLobby`
 * B: creates the room via `hostCreateRoom`, joins the guests, then waits via `waitForHostCanStart`
 * C: polls until a `submitButton` becomes enabled
 */
export async function navigateToGameStart(
    pages: Page[],
    dom: DomEntry[],
    log: (message: string) => void,
    options: {
        startGame?: boolean;
        language?: "en" | "ko";
        solo?: boolean;
    } = {},
) {
    const { startGame = true, language = "ko", solo = false } = options;
    const [hostPage, ...guestPages] = pages;

    for (let i = 0; i < pages.length; i++) {
        await enterNameAndOpenLobby(pages[i], `Player${i + 1}`, log);
    }

    const { roomId } = await hostCreateRoom(hostPage, log, undefined, language);

    for (const guestPage of guestPages) {
        await joinRoomPage(guestPage, roomId, log);
    }

    await waitForHostCanStart(hostPage, startGame);

    if (!startGame) {
        return;
    }

    if (!solo) {
        // reserved for API-start variants
    }

    log("wait until at least one client can submit");
    await expect
        .poll(async () => {
            for (const entry of dom) {
                if (await entry.submitButton.isEnabled({ timeout: E2E_TIMEOUT }))
                    return true;
            }
            return false;
        })
        .toBe(true);
}

/**
 * Asserts the end screen shows the winner.
 * A: waits for the `Winner is:` text to become visible
 * B: waits for the `.stat-value` containing the `winnerName` to become visible
 */
export async function expectWinner(page: Page, winnerName: string) {
    await expect(page.getByText("Winner is:")).toBeVisible({
        timeout: E2E_TIMEOUT,
    });
    await expect(
        page.locator(".stat-value").filter({ hasText: winnerName }),
    ).toBeVisible({ timeout: E2E_TIMEOUT });
}

/**
 * Closes contexts then prints merged logs.
 * A: closes each context in `contexts`
 * B: prints the `clientLogs` merged with server logs via `collectAndPrintMergedLogs`
 */
export async function testCleanUp(
    contexts: BrowserContext[],
    clientLogs: LogEntry[],
    // Kept loose so step-runner can pass a stub when running outside
    // the Playwright test runner (no APIRequestContext available there).
    request: Pick<APIRequestContext, "get"> | null,
    log: (message: string) => void,
) {
    await Promise.all(
        contexts.map((ctx, i) =>
            ctx.close().catch((err: unknown) => {
                log(`Failed to close context${i}: ${err}`);
            }),
        ),
    );
    if (request) await collectAndPrintMergedLogs(clientLogs, request as APIRequestContext);
}
