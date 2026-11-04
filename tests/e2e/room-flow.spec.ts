import type {
APIRequestContext,
BrowserContext,
CDPSession,
Locator,
Page,
} from "@playwright/test";
import { expect, test } from "@playwright/test";
import { decomposeSyllable } from "@/app/hangul-decomposer";
import { envGet } from "@/app/server/env";
import { E2ETestAssertionError } from "@/shared/errors";
import { roomFlowTestNames } from "@tests/e2e/test-names";
import { gameStrings } from "@/lib/client/ui/game-strings";
import {
    E2E_TIMEOUT,
    assertEnvVarEquals,
    collectAndPrintMergedLogs,
    enterNameAndOpenLobby,
    expectWinner,
    hostCreateRoom,
    isLobbyPage,
    joinRoomPage,
    navigateToGameStart,
    pause,
    setupPages,
    testCleanUp,
    waitForHostCanStart,
    waitForRoomPageReady,
    type DomEntry,
    type LogEntry,
} from "@tests/e2e/room-flow-helpers";

test.beforeEach(async () => {
    if (
        envGet("MOCK_GET_RANDOM_WORD") != "true" ||
        envGet("MOCK_LOOKUP_WORD") != "true" ||
        envGet("MOCK_WORD_VALIDATION_FAIL") == "true" ||
        envGet("SITE_PASSWORD") == ""
    ) {
        console.warn(
            `[e2e WARNING] It is recommended to run e2e tests with MOCK_GET_RANDOM_WORD=true, MOCK_LOOKUP_WORD=true and MOCK_WORD_VALIDATION_FAIL!=true. Current: MOCK_GET_RANDOM_WORD=${envGet("MOCK_GET_RANDOM_WORD")}, MOCK_LOOKUP_WORD=${envGet("MOCK_LOOKUP_WORD")}, MOCK_WORD_VALIDATION_FAIL=${envGet("MOCK_WORD_VALIDATION_FAIL")}`,
        );
    }
});

/* ========================================================================== */
/* ============================== T E S T S ================================= */
/* ========================================================================== */
test(
    roomFlowTestNames.resetAfterReload,
    async ({ browser, request }, testInfo) => {
        assertEnvVarEquals(
            {
                MOCK_GET_RANDOM_WORD: "true",
                MOCK_LOOKUP_WORD: "true",
                MOCK_WORD_VALIDATION_FAIL: "false",
            },
            testInfo.title,
        );

        const { pages, contexts, clientLogs, log } = await setupPages(
            browser,
            1,
        );
        const [pageA] = pages;

        let cdp: CDPSession | null = null;

        try {
            await enterNameAndOpenLobby(pageA, "Foo", log);
            void await hostCreateRoom(
                pageA,
                log,
                `E2E Reset ${Date.now()}`,
            );
            await waitForHostCanStart(pageA, false);

            log("hard reload with cleared site data");
            cdp = await pageA.context().newCDPSession(pageA);
            await cdp.send("Network.clearBrowserCache");
            await cdp.send("Network.clearBrowserCookies");
            await pageA.evaluate(() => {
                localStorage.clear();
                sessionStorage.clear();
            });
            await cdp.send("Page.reload", { ignoreCache: true });

            log("expect redirect to home after reload without persisted session");
            await expect(pageA).not.toHaveURL(/\/room\//, {
                timeout: E2E_TIMEOUT,
            });
            await expect(
                pageA.getByRole("textbox", { name: /your name/i }),
            ).toBeVisible({ timeout: E2E_TIMEOUT });
        } catch (error) {
            log(
                `TEST ERROR: ${error instanceof Error ? error.message : String(error)}`,
            );
            if (error instanceof Error && error.stack) {
                log(`Stack trace: ${error.stack}`);
            }
            throw error;
        } finally {
            if (cdp) {
                try {
                    await cdp.detach();
                } catch (cleanupError) {
                    log(`Failed to detach CDP session: ${cleanupError}`);
                }
            }
            await testCleanUp(contexts, clientLogs, request, log);
        }
    },
);

test(
    roomFlowTestNames.dualBrowserJoin,
    async ({ browser, request }, testInfo) => {
        // Assert appropriate env
        assertEnvVarEquals(
            {
                MOCK_GET_RANDOM_WORD: "true",
                MOCK_LOOKUP_WORD: "true",
                MOCK_WORD_VALIDATION_FAIL: "false",
            },
            testInfo.title,
        );

        /**
         * Regression guard: verify two isolated browsers can both join a room and render all player slots.
         */
        const { pages, contexts, clientLogs, log, dom } = await setupPages(
            browser,
            2,
        );
        const [pageA] = pages;

        try {
            await navigateToGameStart(pages, dom, log);
            const playersA = pageA.locator("#players");

            log("assert #players visible");
            await expect(playersA).toBeVisible({ timeout: 5_000 });

            log(`assert #players has ${pages.length} children`);
            await expect(playersA.locator("> *")).toHaveCount(pages.length, {
                timeout: E2E_TIMEOUT,
            });
        } catch (error) {
            log(
                `TEST ERROR: ${error instanceof Error ? error.message : String(error)}`,
            );
            if (error instanceof Error && error.stack) {
                log(`Stack trace: ${error.stack}`);
            }
            throw error; // Re-throw after logging
        } finally {
            await testCleanUp(contexts, clientLogs, request, log);
        }
    },
);

test(
    roomFlowTestNames.turnChangeUpdatesHighlight,
    async ({ browser, request }, testInfo) => {
        // Assert appropriate env
        assertEnvVarEquals(
            {
                MOCK_GET_RANDOM_WORD: "true",
                MOCK_LOOKUP_WORD: "true",
                MOCK_WORD_VALIDATION_FAIL: "false",
            },
            testInfo.title,
        );

        /**
         * Reads the match letter then asserts the highlight value.
         * A: reads the text of the `matchLetterDisplay`
         * B: reads the value of the `highlightInputLocator`
         * C: expects it to equal `decomposeSyllable(letter)[0]`
         */
        async function assertHighlightValue(
            dom: { matchLetterDisplay: Locator },
            highlightInputLocator: Locator,
        ) {
            const currentMatchLetterDisplay =
                await dom.matchLetterDisplay.textContent();
            if (!currentMatchLetterDisplay)
                throw new E2ETestAssertionError(
                    "Match letter display not found",
                );
            const highlightInputValue =
                await highlightInputLocator.inputValue();
            const highlightExpectValue = decomposeSyllable(
                currentMatchLetterDisplay,
            )[0];
            log(
                `assertHighlightValue: highlightInputValue: ${highlightInputValue}, highlightExpectValue: ${highlightExpectValue}`,
            );
            expect(highlightInputValue).toBe(highlightExpectValue);
            return highlightExpectValue;
        }

        /**
         * Picks a random Hangul syllable.
         * A: picks a code between `U+AC00` and `U+D7A3`
         * B: returns it via `String.fromCharCode`
         */
        function randomHangulBlock() {
            // Hangul syllables range: U+AC00 (44032) to U+D7A3 (55203)
            const start = 0xac00;
            const end = 0xd7a3;
            const code = Math.floor(Math.random() * (end - start + 1)) + start;
            return String.fromCharCode(code);
        }

        const { pages, contexts, clientLogs, log, dom } = await setupPages(
            browser,
            2,
        );
        const [] = pages;

        try {
            await navigateToGameStart(pages, dom, log);

            log("find which client has the opening turn");
            let activeDom = dom[0];
            let inactiveDom = dom[1];
            if (!(await dom[0].wordInput.isEnabled({ timeout: E2E_TIMEOUT }))) {
                if (
                    await dom[1].wordInput.isEnabled({ timeout: E2E_TIMEOUT })
                ) {
                    activeDom = dom[1];
                    inactiveDom = dom[0];
                } else {
                    throw new E2ETestAssertionError(
                        "No enabled word input after game start",
                    );
                }
            }

            log("get initial highlight value from active player");
            const highlightValueActive = await assertHighlightValue(
                activeDom,
                activeDom.highlightInput,
            );
            log(`initial highlight value: ${highlightValueActive}`);

            const matchLetter =
                await activeDom.matchLetterDisplay.textContent();
            if (!matchLetter)
                throw new E2ETestAssertionError(
                    "Match letter display not found",
                );
            const wordToSubmit = matchLetter + randomHangulBlock();
            log(`typing word: ${wordToSubmit}`);
            await activeDom.wordInput.fill(wordToSubmit, {
                timeout: E2E_TIMEOUT,
            });

            log("submitting word");
            await activeDom.submitButton.click();

            log("waiting for turn to change");
            await expect(activeDom.wordInput).toBeDisabled({
                timeout: E2E_TIMEOUT,
            });

            const expectedNewMatchLetter = wordToSubmit.slice(-1);
            log(`waiting for new matchLetter to be: ${expectedNewMatchLetter}`);
            await expect(activeDom.matchLetterDisplay).toHaveText(
                expectedNewMatchLetter,
                { timeout: E2E_TIMEOUT },
            );
            await expect(inactiveDom.matchLetterDisplay).toHaveText(
                expectedNewMatchLetter,
                { timeout: E2E_TIMEOUT },
            );

            log("verifying turn moved to the other player");
            await expect(inactiveDom.wordInput).toBeEnabled({
                timeout: E2E_TIMEOUT,
            });
            await expect(activeDom.wordInput).toBeDisabled({
                timeout: E2E_TIMEOUT,
            });

            log("assert highlight value on the new active player");
            const highlightValueNext = await assertHighlightValue(
                inactiveDom,
                inactiveDom.highlightInput,
            );
            log(`highlight value after turn change: ${highlightValueNext}`);
        } catch (error) {
            log(
                `TEST ERROR: ${error instanceof Error ? error.message : String(error)}`,
            );
            if (error instanceof Error && error.stack) {
                log(`Stack trace: ${error.stack}`);
            }
            throw error; // Re-throw after logging
        } finally {
            await testCleanUp(contexts, clientLogs, request, log);
        }
    },
);

test(
    roomFlowTestNames.gameStartsAfterBothPlayersJoin,
    async ({ browser, request }, testInfo) => {
        // Assert appropriate env
        assertEnvVarEquals(
            {
                MOCK_GET_RANDOM_WORD: "true",
                MOCK_LOOKUP_WORD: "true",
                MOCK_WORD_VALIDATION_FAIL: "false",
            },
            testInfo.title,
        );

        const { pages, contexts, clientLogs, log, dom } = await setupPages(
            browser,
            2,
        );
        const [pageA] = pages;
        try {
            await navigateToGameStart(pages, dom, log, { startGame: false });

            log("both players see waiting overlay");
            await expect(
                pageA.getByText(/waiting for game to start/i),
            ).toBeVisible({ timeout: E2E_TIMEOUT });
            await expect(
                pages[1].getByText(/waiting for game to start/i),
            ).toBeVisible({ timeout: E2E_TIMEOUT });

            log("host starts the game");
            await pageA
                .getByRole("button", {
                    name: gameStrings.startGame,
                })
                .click();

            log("playing UI appears on both clients");
            await expect(dom[0].submitButton).toBeVisible({
                timeout: E2E_TIMEOUT,
            });
            await expect(dom[1].submitButton).toBeVisible({
                timeout: E2E_TIMEOUT,
            });
        } catch (err) {
            log(
                `TEST ERROR: ${err instanceof Error ? err.message : String(err)}`,
            );
            throw err;
        } finally {
            await testCleanUp(contexts, clientLogs, request, log);
        }
    },
);

/* ========================================================================== */
/* ============================= CUSTOM RUNNER ============================== */
/* ========================================================================== */

test(
    roomFlowTestNames.playerHealthDecreases,
    async ({ request, browser }, testInfo) => {
        if (envGet("CUSTOM_PLAYWRIGHT_RUNNER") !== "true") test.skip();
        assertEnvVarEquals(
            {
                MOCK_GET_RANDOM_WORD: "true",
                MOCK_LOOKUP_WORD: "true",
                MOCK_WORD_VALIDATION_FAIL: "true",
            },
            testInfo.title,
        );

        const TIMEOUT = E2E_TIMEOUT;
        const { pages, contexts, clientLogs, log, dom } = await setupPages(
            browser,
            2,
        );

        try {
            await navigateToGameStart(pages, dom, log);

            // type an invalid word on page A
            log("type an invalid word on A");
            const currentMatchLetter =
                await dom[0].matchLetterDisplay.textContent();
            if (!currentMatchLetter)
                throw new E2ETestAssertionError(
                    "Match letter display for pageA did not resolve",
                );
            await dom[0].wordInput.fill(currentMatchLetter, {
                timeout: TIMEOUT,
            });

            // submit the word on page A
            log("submit the word on A");
            await dom[0].submitButton.click();

            // assert the input is error

            log(
                "make sure the main hearts display for PlayerA decreases by one",
            );
            await expect(
                dom[0].thisPlayerHeartDisplay.locator("span > svg"),
            ).toHaveCount(4, { timeout: TIMEOUT });

            log(
                "make sure the main hearts display for PlayerB does NOT decrease",
            );
            await expect(
                dom[1].thisPlayerHeartDisplay.locator("span > svg"),
            ).toHaveCount(5, { timeout: TIMEOUT });

            log("make sure the PlayerA heart display also decreases on PageA");
            await expect(dom[0].player1PanelHeartDisplay).toHaveCount(4, {
                timeout: TIMEOUT,
            });

            log("make sure the Player2's heart doesn't change on PageA");
            await expect(dom[0].player2PanelHeartDisplay).toHaveCount(5, {
                timeout: TIMEOUT,
            });

            log("make sure PlayerA's heart display has decreased on PageB");
            await expect(dom[1].player1PanelHeartDisplay).toHaveCount(4, {
                timeout: TIMEOUT,
            });
        } catch (err) {
            log(
                `TEST ERROR: ${err instanceof Error ? err.message : String(err)}`,
            );
            throw err;
        } finally {
            await testCleanUp(contexts, clientLogs, request, log);
        }
    },
);

test(
    roomFlowTestNames.playerDiesIn3PlayerGame,
    async ({ browser, request }, testInfo) => {
        if (envGet("CUSTOM_PLAYWRIGHT_RUNNER") !== "true") test.skip();
        assertEnvVarEquals({ MOCK_DICTIONARY_DATA: "true" }, testInfo.title);

        const TIMEOUT = E2E_TIMEOUT;
        const { pages, contexts, clientLogs, log, dom } = await setupPages(
            browser,
            3,
        );
        const [domA, domB, domC] = dom;

        try {
            await navigateToGameStart(pages, dom, log);

            log("get the current match letter for pageA");
            const currentMatchLetter =
                await domA.matchLetterDisplay.textContent();
            if (!currentMatchLetter)
                throw new E2ETestAssertionError(
                    "Match letter display for pageA did not resolve",
                );

            // Unique word per attempt so isWordAlreadyUsed never shadows the
            // MOCK_DICTIONARY_DATA o/x queue. Sandwich keeps the match letter
            // stable (first char must match, last char becomes next block).
            let wordCounter = 0;
            const uniqueWord = () =>
                `${currentMatchLetter}${wordCounter++}${currentMatchLetter}`;

            log("fill the current match letter on pageA");
            await domA.wordInput.fill(uniqueWord(), { timeout: TIMEOUT });
            await domA.submitButton.click();

            log("expect the turn to change from pageA to pageB");
            await expect(domA.page.getByText("Not your turn")).toBeVisible({
                timeout: TIMEOUT,
            });
            await expect(domB.wordInput).toBeEnabled({ timeout: TIMEOUT });
            await expect(domC.wordInput).toBeDisabled({ timeout: TIMEOUT });

            log(
                "fill the current match letter on pageB - expect invalid word (current health should be 5)",
            );
            await domB.wordInput.fill(uniqueWord(), { timeout: TIMEOUT });
            await domB.submitButton.click();

            log("expect the input is error on pageB");
            await expect(
                domB.thisPlayerHeartDisplay.locator("span > svg"),
            ).toHaveCount(4, { timeout: TIMEOUT });

            log(
                "fill the current match letter on pageB - expect invalid word (current health should be 4)",
            );
            await domB.wordInput.fill(uniqueWord(), { timeout: TIMEOUT });
            await domB.submitButton.click();

            log("expect the input is error on pageB");
            await expect(
                domB.thisPlayerHeartDisplay.locator("span > svg"),
            ).toHaveCount(3, { timeout: TIMEOUT });

            log(
                "fill the current match letter on pageB - expect invalid word (current health should be 3)",
            );
            await domB.wordInput.fill(uniqueWord(), { timeout: TIMEOUT });
            await domB.submitButton.click();

            log("expect the input is error on pageB");
            await expect(
                domB.thisPlayerHeartDisplay.locator("span > svg"),
            ).toHaveCount(2, { timeout: TIMEOUT });

            log(
                "fill the current match letter on pageB - expect invalid word (current health should be 2)",
            );
            await domB.wordInput.fill(uniqueWord(), { timeout: TIMEOUT });
            await domB.submitButton.click();

            log("expect the input is error on pageB");
            await expect(
                domB.thisPlayerHeartDisplay.locator("span > svg"),
            ).toHaveCount(1, { timeout: TIMEOUT });

            log(
                "fill the current match letter on pageB - expect invalid word (current health should be 1)",
            );
            await domB.wordInput.fill(uniqueWord(), { timeout: TIMEOUT });
            await domB.submitButton.click({ timeout: TIMEOUT });

            log("expect there to be an svg icon (X instead of a heart)");
            await expect(
                domB.thisPlayerHeartDisplay.locator("span > svg"),
            ).toHaveCount(1, { timeout: TIMEOUT });

            log("expect the turn to be on Player3");
            await expect(domB.page.getByText("Not your turn")).toBeVisible({
                timeout: TIMEOUT,
            });
            await expect(domC.wordInput).toBeEnabled({ timeout: TIMEOUT });
            await expect(domA.wordInput).toBeDisabled({ timeout: TIMEOUT });

            log("fill Player3 and go to next turn");
            await domC.wordInput.fill(uniqueWord(), { timeout: TIMEOUT });
            await domC.submitButton.click();

            log("expect Player3 to be disabled");
            await expect(domC.wordInput).toBeDisabled({ timeout: TIMEOUT });

            log("expect Player1 to be enabled");
            await expect(domA.wordInput).toBeEnabled({ timeout: TIMEOUT });

            log("fill Player1 and go to next turn");
            await domA.wordInput.fill(uniqueWord(), { timeout: TIMEOUT });
            await domA.submitButton.click();

            log("expect Player1 to be disabled");
            await expect(domA.wordInput).toBeDisabled({ timeout: TIMEOUT });

            log("expect Player2 to be disabled (skipped)");
            await expect(domB.wordInput).toBeDisabled({ timeout: TIMEOUT });

            log("expect Player3 to be enabled");
            await expect(domC.wordInput).toBeEnabled({ timeout: TIMEOUT });
        } catch (err) {
            log(
                `TEST ERROR: ${err instanceof Error ? err.message : String(err)}`,
            );
            throw err;
        } finally {
            await testCleanUp(contexts, clientLogs, request, log);
        }
    },
);

// End Screen Releated

test(
    roomFlowTestNames.endGameWith2Players,
    async ({ browser, request }, testInfo) => {
        if (envGet("CUSTOM_PLAYWRIGHT_RUNNER") !== "true") test.skip();
        assertEnvVarEquals(
            {
                MOCK_GET_RANDOM_WORD: "true",
                MOCK_LOOKUP_WORD: "true",
                MOCK_WORD_VALIDATION_FAIL: "true",
            },
            testInfo.title,
        );

        const TIMEOUT = E2E_TIMEOUT;
        const { pages, contexts, clientLogs, log, dom } = await setupPages(
            browser,
            2,
        );
        const [domA, domB] = dom;

        try {
            await navigateToGameStart(pages, dom, log);
            const currentMatchLetter =
                await domA.matchLetterDisplay.textContent({ timeout: TIMEOUT });
            if (!currentMatchLetter)
                throw new E2ETestAssertionError(
                    "Match letter display for pageA did not resolve",
                );

            for (let i = 0, max = 4; i < max; i++) {
                log(`type an invalid word on A (${i + 1}/${max})`);
                await domA.wordInput.fill(currentMatchLetter, {
                    timeout: TIMEOUT,
                });

                log(`submit the word on A (${i + 1}/${max})`);
                await domA.submitButton.click();

                log(
                    `make sure the main hearts display for PlayerA decreases by one (${i + 1}/${max})`,
                );
                await expect(
                    domA.thisPlayerHeartDisplay.locator("span > svg"),
                ).toHaveCount(5 - (i + 1), {
                    timeout: TIMEOUT,
                });
            }

            log("type an invalid word on A (5/5) to end the game");
            await domA.wordInput.fill(currentMatchLetter, { timeout: TIMEOUT });
            await domA.submitButton.click();

            log("expect Player2 to win on both clients");
            await expectWinner(domA.page, "Player2");
            await expectWinner(domB.page, "Player2");
        } catch (err) {
            log(
                `TEST ERROR: ${err instanceof Error ? err.message : String(err)}`,
            );
            throw err;
        } finally {
            await testCleanUp(contexts, clientLogs, request, log);
        }
    },
);

test(
    roomFlowTestNames.endGameWith3Players,
    async ({ browser, request }, testInfo) => {
        if (envGet("CUSTOM_PLAYWRIGHT_RUNNER") !== "true") test.skip();
        assertEnvVarEquals(
            {
                MOCK_GET_RANDOM_WORD: "true",
                MOCK_LOOKUP_WORD: "true",
                MOCK_WORD_VALIDATION_FAIL: "true",
                MOCK_SUPABASE: "true",
                NEXT_PUBLIC_MOCK_SUPABASE: "true",
                SITE_PASSWORD: "",
            },
            testInfo.title,
        );

        const TIMEOUT = E2E_TIMEOUT;
        const { pages, contexts, clientLogs, log, dom } = await setupPages(
            browser,
            3,
        );
        const [domA, domB, domC] = dom;

        try {
            await navigateToGameStart(pages, dom, log);
            const currentMatchLetter =
                await domA.matchLetterDisplay.textContent({ timeout: TIMEOUT });
            if (!currentMatchLetter)
                throw new E2ETestAssertionError(
                    "Match letter display for pageA did not resolve",
                );

            for (let i = 0, max = 5; i < max; i++) {
                log(`type an invalid word on A (${i + 1}/${max})`);
                await domA.wordInput.fill(currentMatchLetter, {
                    timeout: TIMEOUT,
                });
                log(`submit the word on A (${i + 1}/${max})`);
                await domA.submitButton.click();
                await pause(0.5);
            }

            log("expect Player1 to be out and Player2 to have the turn");
            await expect(domA.wordInput).toBeDisabled({ timeout: TIMEOUT });
            await expect(domB.wordInput).toBeEnabled({ timeout: TIMEOUT });

            for (let i = 0, max = 5; i < max; i++) {
                log(`type an invalid word on B (${i + 1}/${max})`);
                await domB.wordInput.fill(currentMatchLetter, {
                    timeout: TIMEOUT,
                });
                log(`submit the word on B (${i + 1}/${max})`);
                await domB.submitButton.click();
                await pause(0.5);
            }

            log("expect Player3 to win on all clients");
            await expectWinner(domA.page, "Player3");
            await expectWinner(domB.page, "Player3");
            await expectWinner(domC.page, "Player3");
        } catch (err) {
            log(
                `TEST ERROR: ${err instanceof Error ? err.message : String(err)}`,
            );
            throw err;
        } finally {
            await testCleanUp(contexts, clientLogs, request, log);
        }
    },
);

test(
    roomFlowTestNames.progressRoundsWith4Players,
    async ({ browser, request }, testInfo) => {
        if (envGet("CUSTOM_PLAYWRIGHT_RUNNER") !== "true") test.skip();
        assertEnvVarEquals(
            {
                MOCK_GET_RANDOM_WORD: "true",
                MOCK_LOOKUP_WORD: "true",
                MOCK_WORD_VALIDATION_FAIL: "false",
            },
            testInfo.title,
        );

        const TIMEOUT = E2E_TIMEOUT;
        const { pages, contexts, clientLogs, log, dom } = await setupPages(
            browser,
            4,
        );
        const [domA, domB, domC, domD] = dom;

        try {
            await navigateToGameStart(pages, dom, log);

            const ml0 = (await domA.matchLetterDisplay.textContent({
                timeout: TIMEOUT,
            }))!;
            if (!ml0) throw new E2ETestAssertionError("Match letter not found");
            log(`Initial match letter: "${ml0}"`);

            // Suffixes that avoid validateKoreanWord rejections (no "다" or "요" endings)
            const SUFFIXES = [
                "가",
                "거",
                "고",
                "구",
                "그",
                "기",
                "너",
                "노",
                "누",
                "느",
                "니",
                "더",
            ];

            for (let round = 0; round < 12; round++) {
                const player = [domA, domB, domC, domD][round % 4];
                const name = `Player${(round % 4) + 1}`;
                log(`round ${round}: ${name} submits`);

                // Read fresh match letter from the current player's page
                const ml = await player.matchLetterDisplay.textContent({
                    timeout: TIMEOUT,
                });
                if (!ml)
                    throw new E2ETestAssertionError(
                        `Match letter not found at round ${round}`,
                    );
                const word = ml + SUFFIXES[round];
                log(`  word="${word}" ml="${ml}"`);

                // Interact with the UI: type via fill and click submit
                await player.wordInput.fill(word, { timeout: TIMEOUT });
                await pause(0.5);
                await player.submitButton.click();

                // Wait for turn to advance — the round counter on domA reflects all submissions
                const expectedRound = String(round + 1);
                log(`waiting for round to advance to ${expectedRound}`);
                await expect(
                    domA.page
                        .locator("div.g2.inline-flex")
                        .filter({ hasText: /Round/ })
                        .locator("span.font-semibold"),
                ).toHaveText(expectedRound, { timeout: TIMEOUT });
            }

            log("assert round counter shows 12 after 12 submissions");
            await expect(
                domA.page
                    .locator("div.g2.inline-flex")
                    .filter({ hasText: /Round/ })
                    .locator("span.font-semibold"),
            ).toHaveText("12", { timeout: TIMEOUT });
        } catch (err) {
            log(
                `TEST ERROR: ${err instanceof Error ? err.message : String(err)}`,
            );
            throw err;
        } finally {
            await testCleanUp(contexts, clientLogs, request, log);
        }
    },
);

/**
 * Runs the fn then always cleans up.
 * A: calls the `f`
 * B: logs the `TEST ERROR` and rethrows on failure
 * C: closes contexts and prints logs via `testCleanUp`
 */
async function _errorHandle(
    f: (...args: unknown[]) => unknown,
    log: (msg: string) => void,
    contexts: BrowserContext[],
    clientLogs: LogEntry[],
    request: APIRequestContext,
) {
    try {
        f();
    } catch (err) {
        log(`TEST ERROR: ${err instanceof Error ? err.message : String(err)}`);
        throw err;
    } finally {
        await testCleanUp(contexts, clientLogs, request, log);
    }
}

test(roomFlowTestNames.customTest, async ({ browser, request }, testInfo) => {
    if (envGet("CUSTOM_PLAYWRIGHT_RUNNER") !== "true")
        test.skip(true, "CUSTOM_PLAYWRIGHT_RUNNER not set to true");
    const { pages, contexts, clientLogs, log, dom } = await setupPages(
        browser,
        2,
    );

    try {
        await navigateToGameStart(pages, dom, log, {
            language: "en",
            solo: false,
            startGame: false,
        });

        const [host, domB] = dom;
        const hostRoleText = host.page.getByText(gameStrings.hostRoleText);
        const hostSwitchButton = host.page
            .getByRole("listitem")
            .first()
            .locator("button");

        await expect(hostRoleText).toContainText("playing", {
            timeout: E2E_TIMEOUT,
        });

        await hostSwitchButton.click();

        await expect(hostRoleText).toContainText("spectating", {
            timeout: E2E_TIMEOUT,
        });
        
    } catch (err) {
        log(`TEST ERROR: ${err instanceof Error ? err.message : String(err)}`);
        throw err;
    } finally {
        await testCleanUp(contexts, clientLogs, request, log);
    }
});

// test(roomFlowTestNames.customTest, async ({ browser, request }, testInfo) => {
//     if (envGet("CUSTOM_PLAYWRIGHT_RUNNER") !== "true") test.skip(true, "CUSTOM_PLAYWRIGHT_RUNNER not set to true");
//     const { pages, contexts, clientLogs, log, dom } = await setupPages(
//         browser,
//         4,
//     );

//     try {
//         await navigateToGameStart(pages, dom, log, {
//             language: "en",
//             solo: true,
//         });

//         const [domA, domB, domC] = dom;

//         await domB.exitButton.click();

//         await expect(domB.page.getByRole('button', { name: 'Yes' })).toBeVisible({timeout: E2E_TIMEOUT})

//         await domB.page.getByRole('button', { name: 'Yes' }).click({timeout: E2E_TIMEOUT});

//         await domB.page.waitForURL("**/lobby", { timeout: E2E_TIMEOUT });

//         await expect(domA.page.getByText('Player2').locator('../..').getByText("left", {exact: false})).toBeVisible({timeout: E2E_TIMEOUT});

//         await domA.page.waitForTimeout(E2E_TIMEOUT);

//         await expect(domA.page.getByText("Back to lobby")).not.toBeVisible({timeout: E2E_TIMEOUT})

//     } catch (err) {
//         log(`TEST ERROR: ${err instanceof Error ? err.message : String(err)}`);
//         throw err;
//     } finally {
//         await testCleanUp(contexts, clientLogs, request, log);
//     }
// });
