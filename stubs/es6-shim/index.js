// No-op replacement for es6-shim (required by node-wordnet).
//
// This file MUST stay CommonJS. node-wordnet does a runtime require("es6-shim"),
// and production runtimes (e.g. Vercel) do not support require() of ES modules,
// so an `import` here fails with "Cannot use import statement outside a module".
// package.json next to this file pins "type": "commonjs" to prevent regressions.
const fs = require("fs");
const path = require("path");

const markerFile = path.resolve(__dirname, "es6-shim-stub-loaded.txt");
try {
	fs.writeFileSync(markerFile, `es6-shim stub loaded at ${new Date().toISOString()}\n`);
} catch {
	// Fail silently in restricted environments.
}
