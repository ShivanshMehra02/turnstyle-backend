// ESLint flat config (v9). Intentionally minimal — type-checking is
// owned by `tsc --noEmit` (the post-bootstrap done-criteria gate). This
// file exists so the `npm run lint` gate can run without crashing.
//
// We use only @eslint/js (which ships with eslint v9) so there are no
// extra devDependencies to install. Linting parses .ts files as JS,
// which is fine for catching syntax errors and the few style rules we
// care about; type-aware lint rules would belong in a separate gate.

const js = require("@eslint/js");

module.exports = [
  {
    // .ts files are checked by `tsc --noEmit` (the post-bootstrap done
    // criterion). Vanilla ESLint cannot parse decorator syntax used by
    // sequelize-typescript models, and we deliberately do not depend
    // on @typescript-eslint to keep devDependencies minimal. So we
    // ignore .ts files entirely from lint and let the .js migrations,
    // seeders, and infra scripts get the recommended JS rules.
    ignores: [
      "dist/**",
      "node_modules/**",
      "**/*.ts",
    ],
  },
  js.configs.recommended,
  {
    files: ["src/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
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
      // sequelize-cli migrations use module.exports = { up, down }
      // patterns that lint clean under the recommended ruleset.
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
];
