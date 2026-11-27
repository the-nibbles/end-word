import { defineConfig } from "@playwright/test";

const isCustomRunner = process.env.CUSTOM_PLAYWRIGHT_RUNNER === "true";
// When PW_CDP_PORT is set (via custom-runner --cdp), expose Chromium's
// remote-debugging endpoint so `playwright-cli attach --cdp` can interact
// with the test browser. Forces headed mode for visibility.
const cdpPort = process.env.PW_CDP_PORT
    ? Number(process.env.PW_CDP_PORT)
    : undefined;

export default defineConfig({
    testDir: "tests/e2e",
    timeout: 120_000,
    retries: 0,
    workers: cdpPort ? 1 : undefined,
    use: {
        baseURL: "http://localhost:3000",
        headless: cdpPort ? false : true,
        launchOptions: cdpPort
            ? { args: [`--remote-debugging-port=${cdpPort}`] }
            : undefined,
    },
    webServer: {
        command: "npm run dev",
        url: "http://localhost:3000",
        timeout: 120_000,
         env: { SITE_PASSWORD: "" },
        // Custom runner relies on per-test env vars reaching server code, so always
        // start a fresh server instead of reusing an already running one.
        reuseExistingServer: !isCustomRunner,
    },
    quiet: true,
    outputDir: "test-results/playwright/runner/",
    reporter:[
        ["json", {outputFile: "test-results/playwright/runner/out.json"}]
    ]
});