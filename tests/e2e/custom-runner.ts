import { envSet } from "@/app/server/env";
import { o, writeMockData, x } from "@/mocks/mock-dictionary-data";
import playwrightConfig from "@root/playwright.config";
import {
    buildPlaywrightJsonReport,
    parseReportPath,
    writeReport,
    type TestResult,
} from "@tests/e2e/report";
import {
    roomFlowTestNames,
    roomFlowTestNames as t,
    type RoomFlowTestName,
} from "@tests/e2e/test-names";
import { spawn } from "child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
// Playwright internal APIs - not officially documented, may change between versions
import { loadConfigFromFile } from "playwright/lib/common/configLoader";
import { runAllTestsWithConfig } from "playwright/lib/runner/testRunner";

const stripAnsi = (s: string) => s.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, "");

/**
 * Custom Playwright Test Runner
 *
 * Run with: `tsx tests/e2e/custom-runner.ts [--report=path/to/report.json]`
 * Supports per-test env overrides and custom report output.
 */

const enableUi = process.argv.includes("--ui") ? true : false;

type RunTestConfig = {
    envVars: Partial<typeof process.env>;
    enableUi?: boolean;
    cb?: (...args: unknown[]) => void;
};

/** Spawn-based runner: runs Playwright in a subprocess. Supports --ui. */
function runTestSpawn(
    testName: RoomFlowTestName,
    { envVars, enableUi, cb }: RunTestConfig,
) {
    const envVarsString = Object.entries(envVars)
        .map(([key, value]) => `${key}=${value}`)
        .join(" ");
    const env = `cross-env CUSTOM_PLAYWRIGHT_RUNNER=true ${envVarsString}`;
    const args = [
        env,
        "playwright test tests/e2e/room-flow.spec.ts",
        "-g",
        // "--quiet",
        testName,
        enableUi ? "--ui" : "",
        // "--debug",
    ];
    if (cb) cb();
    const command = `npx ${args.join(" ")}`;
    console.log("Running test: ", testName);
    console.log("Environment variables: ", envVars);
    console.log("Command: ", command);

    const logDir = `test-results/playwright/custom-runner/${testName}`;
    mkdirSync(logDir, { recursive: true });

    const child = spawn(command, {
        stdio: "inherit",
        shell: process.platform === "win32",
    });

    child.on("exit", (code) => {
        // Extract browser/client logs from Playwright JSON report's stdout entries
        try {
            const jsonReporter = ((playwrightConfig as any).reporter as any[])?.find(
                (r: any) => r[0] === "json",
            );
            const reportFile = jsonReporter?.[1]?.outputFile ?? `test-results/playwright/runner/out.json`;
            const reportPath = path.resolve(process.cwd(), reportFile);
            if (existsSync(reportPath)) {
                const report = JSON.parse(readFileSync(reportPath, "utf-8"));
                const logLines: string[] = [];
                for (const suite of report.suites ?? []) {
                    for (const spec of suite.specs ?? []) {
                        for (const test of spec.tests ?? []) {
                            for (const result of test.results ?? []) {
                                for (const entry of result.stdout ?? []) {
                                    logLines.push(stripAnsi((entry.text ?? "").replace(/\n$/, "")));
                                }
                            }
                        }
                    }
                }
                if (logLines.length > 0) {
                    writeFileSync(path.join(logDir, "browser-client-merged.log"), logLines.join("\n") + "\n");
                }
            }
        } catch { /* ignore parse errors */ }

        // Copy structured server log
        const serverLogSrc = path.join(process.cwd(), "logs", "server.log");
        if (existsSync(serverLogSrc)) {
            copyFileSync(serverLogSrc, path.join(logDir, "server.log"));
        }
        process.exit(code ?? 1);
    });
}

/** In-process runner: uses Playwright internal APIs. Does not support --ui. */
async function runTestInProcess(
    testName: RoomFlowTestName,
    { envVars, cb }: RunTestConfig,
): Promise<{
    status: string;
    duration: number;
    error?: { message: string; stack?: string };
}> {
    if (cb) cb();

    // Reset per-test mock state that otherwise leaks across in-process runs.
    // (MOCK_DICTIONARY_DATA=true makes lookUpWordMock consume the shared
    // mock-dictionary-data.json queue; MOCK_RANDOM_WORD overrides the start letter.)
    envSet("MOCK_DICTIONARY_DATA", "");
    envSet("MOCK_RANDOM_WORD", "");

    envSet("CUSTOM_PLAYWRIGHT_RUNNER", "true");
    for (const [key, value] of Object.entries(envVars)) {
        if (value !== undefined)
            envSet(key as keyof typeof process.env, String(value));
    }

    console.log("Running test: ", testName);
    console.log("Environment variables: ", envVars);

    const logDir = `test-results/playwright/custom-runner/${testName}`;
    const browserLogFile = path.join(logDir, "browser-client-merged.log");
    mkdirSync(logDir, { recursive: true });

    // Tee console output to file (captures browser logs from page.on("console") handler)
    const origLog = console.log.bind(console);
    const origWarn = console.warn.bind(console);
    const origError = console.error.bind(console);
    const tee = (fn: (...args: unknown[]) => void, ...args: unknown[]) => {
        appendFileSync(
            browserLogFile,
            args.map((a) => (typeof a === "string" ? stripAnsi(a) : JSON.stringify(a))).join(" ") + "\n",
        );
        fn(...args);
    };
    console.log = (...args: unknown[]) => tee(origLog, ...args);
    console.warn = (...args: unknown[]) => tee(origWarn, ...args);
    console.error = (...args: unknown[]) => tee(origError, ...args);

    const config = await loadConfigFromFile(undefined, {
        ...playwrightConfig,
        quiet: true,
        outputDir: logDir,
        reporter: [
            [
                "json",
                {
                    outputFile: path.join(logDir, "out.json"),
                },
            ],
        ],
    });
    config.cliArgs = ["tests/e2e/room-flow.spec.ts"];
    config.cliGrep = testName;

    const start = performance.now();
    try {
        const status = await runAllTestsWithConfig(config);
        const duration = performance.now() - start;
        return { status, duration };
    } catch (err) {
        const duration = performance.now() - start;
        const error =
            err instanceof Error
                ? { message: err.message, stack: err.stack }
                : { message: String(err) };
        return { status: "failed", duration, error };
    } finally {
        console.log = origLog;
        console.warn = origWarn;
        console.error = origError;

        const serverLogSrc = path.join(process.cwd(), "logs", "server.log");
        if (existsSync(serverLogSrc)) {
            copyFileSync(serverLogSrc, path.join(logDir, "server.log"));
        }
    }
}

async function runTest(
    testName: RoomFlowTestName,
    config: RunTestConfig,
): Promise<{
    status: string;
    duration: number;
    error?: { message: string; stack?: string };
}> {
    return runTestInProcess(testName, config);
}

const testConfigs: Partial<Record<RoomFlowTestName, RunTestConfig>> = {
    [t.playerHealthDecreases]: {
        envVars: {
            MOCK_GET_RANDOM_WORD: "true",
            MOCK_LOOKUP_WORD: "true",
            MOCK_WORD_VALIDATION_FAIL: "true",
        },
    },
    [t.playerDiesIn3PlayerGame]: {
        envVars: {
            MOCK_GET_RANDOM_WORD: "true",
            MOCK_LOOKUP_WORD: "true",
            MOCK_WORD_VALIDATION_FAIL: "false",
            MOCK_DICTIONARY_DATA: "true",
        },
        enableUi: true,
        cb: () => {
            writeMockData([o, x, x, x, x, x, o, o, o]);
        },
    },
    [t.endGameWith2Players]: {
        envVars: {
            MOCK_GET_RANDOM_WORD: "true",
            MOCK_LOOKUP_WORD: "true",
            MOCK_WORD_VALIDATION_FAIL: "true",
        },
        enableUi: true,
    },
    [t.endGameWith3Players]: {
        envVars: {
            MOCK_GET_RANDOM_WORD: "true",
            MOCK_LOOKUP_WORD: "true",
            MOCK_WORD_VALIDATION_FAIL: "true",
            MOCK_SUPABASE: "true",
            NEXT_PUBLIC_MOCK_SUPABASE: "true",
            SITE_PASSWORD: "",
        },
        enableUi: true,
    },
    [t.progressRoundsWith4Players]: {
        envVars: {
            MOCK_GET_RANDOM_WORD: "true",
            MOCK_LOOKUP_WORD: "true",
            MOCK_WORD_VALIDATION_FAIL: "false",
            MOCK_SUPABASE: "true",
            NEXT_PUBLIC_MOCK_SUPABASE: "true",
            SITE_PASSWORD: ""
        },
    },
    [t.customTest]: {
        envVars: {
            MOCK_GET_RANDOM_WORD: "true",
            MOCK_LOOKUP_WORD: "true",
            MOCK_RANDOM_WORD: "boss",
            MOCK_SUPABASE: "true",
            NEXT_PUBLIC_MOCK_SUPABASE: "true",
            SITE_PASSWORD: ""
        },
        enableUi: true,
    },
};

async function main(testName?: RoomFlowTestName) {
    const results: TestResult[] = [];
    const startTime = new Date().toISOString();
    const runStart = performance.now();

    console.log("enableUi: ", enableUi);
    if (testName) {
        const testConfig = testConfigs[testName];
        if (!testConfig) {
            console.error(`Test ${testName} not found`);
            process.exit(1);
        }
        const { status, duration, error } = await runTest(testName, {
            ...testConfig,
            enableUi: enableUi,
        });
        results.push({ name: testName, status, duration, error });
        return;
    }

    for (const [testName, testConfig] of Object.entries(testConfigs)) {
        try {
            const { status, duration, error } = await runTest(
                testName as RoomFlowTestName,
                {
                    ...testConfig,
                    enableUi: enableUi,
                },
            );
            results.push({ name: testName, status, duration, error });
        } catch (err) {
            console.error(`[Error] ${testName}:`, err);
            const duration = 0;
            const error =
                err instanceof Error
                    ? { message: err.message, stack: err.stack }
                    : undefined;
            results.push({ name: testName, status: "failed", duration, error });
        }
    }

    const totalDuration = performance.now() - runStart;

    // Write Playwright-compatible JSON report only when --report="path" is passed
    const reportPath = parseReportPath();
    if (reportPath) {
        const report = buildPlaywrightJsonReport(
            results,
            startTime,
            totalDuration,
        );
        writeReport(reportPath, report);
        console.log(`\nJSON report written to ${reportPath}`);
    }

    // Summary
    console.log("\n--- Summary ---");
    const passed = results.filter((r) => r.status === "passed");
    const failed = results.filter(
        (r) => r.status !== "passed" && r.status !== "skipped",
    );
    for (const { name, status, duration } of results) {
        const icon = status === "passed" ? "✓" : "✗";
        console.log(`  ${icon} ${name}: ${status} (${Math.round(duration)}ms)`);
    }
    console.log(`\n${passed.length} passed, ${failed.length} failed`);

    process.exit(failed.length > 0 ? 1 : 0);
}

// ((testName) => runTestSpawn(testName, testConfigs[testName]!))(t.customTest)

const testNamesFromArgs = process.argv
    .slice(2)
    .filter((arg) => !arg.startsWith("--"));
const testName =
    testNamesFromArgs.length > 0 ? testNamesFromArgs[0] : undefined;
if (testName) {
    // Validate that testName is in roomFlowTestNames (the object with test names as keys)
    const allowedNames = Object.values(roomFlowTestNames) as RoomFlowTestName[];
    if (!allowedNames.includes(testName as RoomFlowTestName)) {
        console.error(
            `Unknown test name: ${testName}. Must be one of: ${allowedNames.join(", ")}`,
        );
        process.exit(1);
    }
    runTestSpawn(testName as RoomFlowTestName, {
        ...testConfigs[testName as RoomFlowTestName]!,
        enableUi,
    });
} else {
    main();
}
