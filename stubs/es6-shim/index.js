import { writeFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const markerFile = resolve(__dirname, "es6-shim-stub-loaded.txt");
try {
    writeFileSync(
        markerFile,
        `es6-shim stub loaded at ${new Date().toISOString()}\n`,
    );
} catch {
    // Fail silently in restricted environments.
}
