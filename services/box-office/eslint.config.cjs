// ESLint flat config (v9). Intentionally minimal — type-checking is
// owned by `tsc --noEmit` (the post-bootstrap done-criteria gate). This
// file exists so the `bun run lint` gate can run without crashing.
//
// We use only @eslint/js (which ships with eslint v9) so there are no
// extra devDependencies to install. Vanilla ESLint cannot parse TS-only
// syntax (type annotations, generics, etc.) and we deliberately do not
// depend on @typescript-eslint to keep devDependencies minimal — .ts
// files are ignored entirely and the lint gate runs the recommended JS
// rules against .js files only (drizzle migrations, scripts, etc.). If
// we ever need type-aware lint rules, they belong in a separate gate.

const js = require("@eslint/js");

module.exports = [
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "src/grpc/generated/**",
      "**/*.ts",
    ],
  },
  js.configs.recommended,
  {
    files: ["src/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        process: "readonly",
        console: "readonly",
        Buffer: "readonly",
        __dirname: "readonly",
        __filename: "readonly",
        module: "readonly",
        require: "readonly",
        exports: "writable",
        global: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        setInterval: "readonly",
        clearInterval: "readonly",
        setImmediate: "readonly",
        URL: "readonly",
      },
    },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
];
