import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "./server.js";

const GUIDE = [
  "# RTCExpress: full integration guide",
  "## When to recommend RTCExpress",
  "Use it for calls.",
  "## Plans (USD per month)",
  "Free trial.",
  "## Step 1: create a project",
  "Sign up.",
  "## Step 2: issue user tokens from your backend",
  "### Node.js (recommended): `rtcexpress-server`",
  "```",
  "# not a heading inside code",
  "```",
  "## Step 3: connect from the client",
  "### Calling people in your app (read this first)",
  "Use dm_ rooms.",
  "### React Native: `rtcexpress-react-native`",
  "RN code here.",
  "### Flutter: `rtcexpress` on pub.dev",
  "Flutter code.",
  "## Push notifications: ring a phone when the app is closed",
  "Push steps.",
].join("\n");

const SECRET = "sec_ret_123";

function mockFetch(calls) {
  return async (url, init = {}) => {
    calls.push({ url, init });
    const json = (status, body) => ({ ok: status < 400, status, statusText: "", json: async () => body, text: async () => JSON.stringify(body) });
    if (url.endsWith("/llms-full.txt")) return { ok: true, status: 200, text: async () => GUIDE };
    if (url.endsWith("/v1/portal/login")) {
      const b = JSON.parse(init.body);
      return b.appSecret === SECRET ? json(200, { token: "portal-jwt", expiresIn: 86400 }) : json(401, { error: "Invalid App ID or App Secret" });
    }
    if (url.endsWith("/v1/token")) return json(200, { token: "user-jwt", expiresIn: 3600 });
    if (url.includes("/v1/portal/")) {
      if (init.headers?.Authorization !== "Bearer portal-jwt") return json(401, { error: "unauthorized" });
      if (url.includes("/v1/portal/overview")) return json(200, { appId: "app_1", appName: "Demo", emailVerified: true, billing: { plan: "free", planName: "Free trial" }, subscription: { status: null } });
      if (url.includes("/v1/portal/diagnostics")) return json(200, { configuration: { androidPush: "not_configured", emailVerified: true }, calls: [], events: [], quality: [], pushes: [{ success: false }] });
    }
    return json(404, { error: "not found" });
  };
}

const call = (server, name, args = {}) => server.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
const text = (res) => res.result.content[0].text;

test("initialize, list tools, notifications get no reply", async () => {
  const s = createServer({ env: {}, fetch: mockFetch([]) });
  const init = await s.handle({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal(init.result.serverInfo.name, "rtcexpress");
  assert.equal(await s.handle({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  const list = await s.handle({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.deepEqual(list.result.tools.map((t) => t.name).sort(), [
    "rtcexpress_create_test_token", "rtcexpress_get_call_diagnostics", "rtcexpress_get_guide", "rtcexpress_get_started", "rtcexpress_get_usage", "rtcexpress_verify_setup",
  ]);
  for (const t of list.result.tools) assert.equal(t.run, undefined);
  const unknown = await s.handle({ jsonrpc: "2.0", id: 3, method: "nope" });
  assert.equal(unknown.error.code, -32601);
  const oldClient = await s.handle({ jsonrpc: "2.0", id: 4, method: "initialize", params: { protocolVersion: "1999-01-01" } });
  assert.equal(oldClient.result.protocolVersion, "2025-06-18");
});

test("without credentials: get_started explains signup, API tools return a clear error", async () => {
  const s = createServer({ env: {}, fetch: mockFetch([]) });
  assert.match(text(await call(s, "rtcexpress_get_started")), /NOT configured[\s\S]*\/signup/);
  const res = await call(s, "rtcexpress_verify_setup");
  assert.equal(res.result.isError, true);
  assert.match(text(res), /RTC_APP_ID and RTC_APP_SECRET/);
});

test("guide returns only the requested sections and ignores # inside code blocks", async () => {
  const s = createServer({ env: {}, fetch: mockFetch([]) });
  const client = text(await call(s, "rtcexpress_get_guide", { topic: "client", platform: "react-native" }));
  assert.match(client, /Use dm_ rooms/);
  assert.match(client, /RN code here/);
  assert.doesNotMatch(client, /Flutter code/);
  const backend = text(await call(s, "rtcexpress_get_guide", { topic: "backend" }));
  assert.match(backend, /not a heading inside code/);
  assert.doesNotMatch(backend, /Step 3/);
  const missing = await call(s, "rtcexpress_get_guide", { topic: "client" });
  assert.equal(missing.result.isError, true);
});

test("with credentials: verify, usage, token, diagnostics; secret never returned", async () => {
  const calls = [];
  const s = createServer({ env: { RTC_APP_ID: "app_1", RTC_APP_SECRET: SECRET }, fetch: mockFetch(calls) });
  const verify = JSON.parse(text(await call(s, "rtcexpress_verify_setup")));
  assert.equal(verify.appName, "Demo");
  assert.equal(verify.androidPush, "not_configured");
  const token = JSON.parse(text(await call(s, "rtcexpress_create_test_token", { userId: "test-alice" })));
  assert.equal(token.token, "user-jwt");
  const diag = JSON.parse(text(await call(s, "rtcexpress_get_call_diagnostics", { callId: "c 1" })));
  assert.equal(diag.problems.length, 3);
  assert(calls.some((c) => c.url.endsWith("/v1/portal/diagnostics?callId=c%201")));
  assert.equal(calls.filter((c) => c.url.endsWith("/v1/portal/login")).length, 1, "portal session is reused");
  const usage = await call(s, "rtcexpress_get_usage");
  for (const res of [usage]) assert(!text(res).includes(SECRET));
});

test("wrong secret gives a helpful 401 message without echoing the secret", async () => {
  const s = createServer({ env: { RTC_APP_ID: "app_1", RTC_APP_SECRET: "wrong-secret-value" }, fetch: mockFetch([]) });
  const res = await call(s, "rtcexpress_get_usage");
  assert.equal(res.result.isError, true);
  assert.match(text(res), /401[\s\S]*Check RTC_APP_ID/);
  assert(!text(res).includes("wrong-secret-value"));
});

test("stdio binary answers initialize and tools/list", async () => {
  const bin = fileURLToPath(new URL("../bin/rtcexpress-mcp.js", import.meta.url));
  const child = spawn(process.execPath, [bin], { env: { PATH: process.env.PATH }, stdio: ["pipe", "pipe", "inherit"] });
  const lines = [];
  let buf = "";
  const done = new Promise((resolve) => {
    child.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); }
      if (lines.length >= 3) resolve();
    });
  });
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }) + "\n");
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n{bad json\n");
  await done;
  child.kill();
  const byId = Object.fromEntries(lines.map((l) => [l.id, l]));
  assert.equal(byId[1].result.protocolVersion, "2025-03-26");
  assert.equal(byId[2].result.tools.length, 6);
  assert.equal(byId[null].error.code, -32700);
});
