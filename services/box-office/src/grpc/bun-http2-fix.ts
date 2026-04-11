// Bun's node:http2 server incorrectly sends ENABLE_PUSH=1 in its
// SETTINGS frame. RFC 7540 §6.5.2 says servers MUST NOT send this.
// Node's nghttp2 client rejects it with FRAME_SIZE_ERROR (-505),
// killing the gRPC connection before any RPC can execute.
//
// This module patches http2.createServer to inject enablePush=false.
// Import it before @grpc/grpc-js in any Bun gRPC server entrypoint.
//
// eslint-disable-next-line @typescript-eslint/no-require-imports
const http2 = require("node:http2");
const _origCreateServer = http2.createServer;
http2.createServer = function (opts: any, ...args: any[]) {
  opts = opts || {};
  opts.settings = { ...opts.settings, enablePush: false };
  return _origCreateServer.call(this, opts, ...args);
};
