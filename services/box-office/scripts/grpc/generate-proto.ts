/**
 * Generate gRPC stubs for every .proto file under `proto/`. Output mirrors
 * the proto folder layout under `src/grpc/generated/`.
 *
 * Layout assumed (this is the convention every Bun/Hono service follows):
 *   proto/
 *     common/   shared types (e.g. common.proto with RequestContext)
 *     client/   contracts this service CONSUMES (other services own them)
 *     server/   contracts this service IMPLEMENTS
 *
 * Every .proto file in `client/` and `server/` may `import "common.proto"`
 * — we add `proto/common/` as an `-I` include dir on every protoc invocation
 * so the short import resolves regardless of which subfolder the consumer
 * lives in.
 *
 * Output:
 *   src/grpc/generated/
 *     <subfolder>/<file>_pb.js          (commonjs message stubs)
 *     <subfolder>/<file>_grpc_pb.js     (grpc-js service stubs)
 *     <subfolder>/<file>_pb.d.ts        (typescript declarations)
 *     <subfolder>/<file>_grpc_pb.d.ts
 *
 * The runtime client/server code under src/grpc/clients/ and src/grpc/server.ts
 * can import either the dynamic proto-loader output (current default) or
 * these generated stubs by FQN. Generation is idempotent — `bun proto:generate`
 * wipes `src/grpc/generated/` and rebuilds it from scratch.
 */

import * as fs from "fs";
import * as path from "path";
import { execSync } from "child_process";

// Bun ships `import.meta.dir`. We use it instead of __dirname so this script
// runs unmodified under `bun scripts/grpc/generate-proto.ts` without needing
// CommonJS/ESM interop helpers or @types/node. The cast is because the
// stock TypeScript ImportMeta type doesn't know about the Bun extension.
const SCRIPT_DIR = (import.meta as unknown as { dir: string }).dir;

const PROTO_ROOT = path.resolve(SCRIPT_DIR, "../../proto");
const OUTPUT_ROOT = path.resolve(SCRIPT_DIR, "../../src/grpc/generated");

const COMMON_DIR = path.join(PROTO_ROOT, "common");
const HAS_COMMON = fs.existsSync(COMMON_DIR);

console.log("Proto root: ", PROTO_ROOT);
console.log("Output root:", OUTPUT_ROOT);

// Cross-platform plugin path for protoc-gen-ts (TS declarations).
const TS_PLUGIN = path.join(
  SCRIPT_DIR,
  "../../node_modules/.bin",
  process.platform === "win32" ? "protoc-gen-ts.cmd" : "protoc-gen-ts",
);

interface ProtoFile {
  /** Absolute path on disk. */
  absolutePath: string;
  /** Path relative to PROTO_ROOT (what protoc receives as the input). */
  relativePath: string;
  /** Subfolder under PROTO_ROOT (e.g. "client", "server", "common"). */
  subfolder: string;
}

function walkProtos(rootDir: string, subfolder = ""): ProtoFile[] {
  const results: ProtoFile[] = [];
  const dir = path.join(rootDir, subfolder);
  if (!fs.existsSync(dir)) return results;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = subfolder ? path.join(subfolder, entry.name) : entry.name;
    const abs = path.join(rootDir, rel);
    if (entry.isDirectory()) {
      results.push(...walkProtos(rootDir, rel));
    } else if (entry.isFile() && entry.name.endsWith(".proto")) {
      results.push({
        absolutePath: abs,
        relativePath: rel,
        subfolder: subfolder || ".",
      });
    }
  }
  return results;
}

function ensureDir(p: string): void {
  fs.mkdirSync(p, { recursive: true });
}

function rebuildOutputDir(): void {
  fs.rmSync(OUTPUT_ROOT, { recursive: true, force: true });
  ensureDir(OUTPUT_ROOT);
}

function buildIncludeArgs(): string[] {
  // Order matters: more-specific first. Putting `proto/common/` first means
  // a bare `import "common.proto"` resolves to the shared file even if a
  // subfolder happens to ship its own version.
  const args: string[] = [];
  if (HAS_COMMON) args.push(`-I "${COMMON_DIR}"`);
  args.push(`-I "${PROTO_ROOT}"`);
  return args;
}

/**
 * Compile a common/ proto file with cwd set to the common directory so
 * the output lands at the generated/ root (no subdirectory nesting).
 */
function compileFileFromDir(file: ProtoFile, cwd: string): void {
  const outDir = OUTPUT_ROOT;
  ensureDir(outDir);

  const filename = path.basename(file.absolutePath);
  const includeArgs = [`-I "${cwd}"`];

  const jsCmd = [
    "grpc_tools_node_protoc",
    `--js_out=import_style=commonjs,binary:"${outDir}"`,
    `--grpc_out=grpc_js:"${outDir}"`,
    ...includeArgs,
    `"${filename}"`,
  ].join(" ");
  execSync(jsCmd, { stdio: "inherit", cwd });

  const tsCmd = [
    "grpc_tools_node_protoc",
    `--plugin=protoc-gen-ts="${TS_PLUGIN}"`,
    `--ts_out=grpc_js:"${outDir}"`,
    ...includeArgs,
    `"${filename}"`,
  ].join(" ");
  execSync(tsCmd, { stdio: "inherit", cwd });
}

function compileFile(file: ProtoFile): void {
  const outDir = OUTPUT_ROOT;
  ensureDir(outDir);

  const includeArgs = buildIncludeArgs();
  const inputArg = `"${file.relativePath}"`;

  // Stage 1: JS message + grpc-js service stubs.
  const jsCmd = [
    "grpc_tools_node_protoc",
    `--js_out=import_style=commonjs,binary:"${outDir}"`,
    `--grpc_out=grpc_js:"${outDir}"`,
    ...includeArgs,
    inputArg,
  ].join(" ");
  execSync(jsCmd, { stdio: "inherit", cwd: PROTO_ROOT });

  // Stage 2: TS declarations for both message and service stubs.
  const tsCmd = [
    "grpc_tools_node_protoc",
    `--plugin=protoc-gen-ts="${TS_PLUGIN}"`,
    `--ts_out=grpc_js:"${outDir}"`,
    ...includeArgs,
    inputArg,
  ].join(" ");
  execSync(tsCmd, { stdio: "inherit", cwd: PROTO_ROOT });
}

console.log("Scanning proto files...");
const allProtos = walkProtos(PROTO_ROOT);

if (allProtos.length === 0) {
  console.error(`No .proto files found under ${PROTO_ROOT}`);
  process.exit(1);
}

// Separate common/ files from the rest. Common files must be compiled
// with cwd=proto/common/ so their output lands at the generated/ root
// (not under generated/common/). Server/client protos that `import
// "common.proto"` emit `require('../common_pb.js')` — expecting it one
// level up from their own subfolder, i.e. at the generated root.
const commonProtos = allProtos.filter((f) => f.subfolder.startsWith("common"));
const compilableProtos = allProtos.filter((f) => !f.subfolder.startsWith("common"));

if (compilableProtos.length === 0) {
  console.error("No non-common .proto files found — nothing to compile");
  process.exit(1);
}

rebuildOutputDir();

// 1. Compile common/ protos first, with cwd=proto/common/ so output
//    goes to generated/ root (no subdirectory).
for (const file of commonProtos) {
  console.log(`  ${file.relativePath} (→ root)`);
  compileFileFromDir(file, COMMON_DIR);
}

// 2. Compile server/ and client/ protos normally.
for (const file of compilableProtos) {
  console.log(`  ${file.relativePath}`);
  compileFile(file);
}

console.log(`Generated ${allProtos.length} proto file(s) into ${OUTPUT_ROOT}`);
