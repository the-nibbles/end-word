import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
    ...nextVitals,
    ...nextTs,
    {
        rules: {
            "@typescript-eslint/no-explicit-any": "off",
            "react-hooks/exhaustive-deps": "off"
        },
    },
    {
        // These files are CommonJS on purpose: they run in plain Node (not through a
        // bundler), so `import` breaks them at runtime. Notably stubs/es6-shim is
        // required by node-wordnet, which fails on runtimes without require(ESM).
        // Do not "fix" these to ESM — see stubs/es6-shim/index.js.
        files: ["stubs/**/*.js", "scripts/**/*.js"],
        rules: {
            "@typescript-eslint/no-require-imports": "off",
        },
    },
    // Override default ignores of eslint-config-next.
    globalIgnores([
        // Default ignores of eslint-config-next:
        ".next/**",
        "out/**",
        "build/**",
        "next-env.d.ts",
    ]),
]);

export default eslintConfig;
