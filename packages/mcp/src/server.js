// RTCExpress MCP server: lets AI coding assistants (Claude, Cursor, VS Code, ...) set up and debug
// RTCExpress voice calls, video calls and in-app chat. Zero dependencies, Model Context Protocol over stdio.
//
// Credentials come from environment variables set in the assistant's MCP config:
//   RTC_APP_ID, RTC_APP_SECRET  (from https://rtc.devsquarelabs.com/portal)
// The App Secret is only ever sent to the RTCExpress API. No tool returns it.

export const SERVER_NAME = "rtcexpress";
export const SERVER_VERSION = "0.1.0";
const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SITE_URL = "https://rtc.devsquarelabs.com";

const PLATFORMS = {
  web: "Web (JavaScript / TypeScript)",
  "react-native": "React Native",
  flutter: "Flutter",
  android: "Android (Kotlin)",
};

export function createServer(options = {}) {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const apiUrl = (env.RTC_SERVER_URL || "https://api.devsquarelabs.com").replace(/\/+$/, "");
  const docsUrl = env.RTC_DOCS_URL || `${SITE_URL}/llms-full.txt`;
  const appId = env.RTC_APP_ID?.trim() || "";
  const appSecret = env.RTC_APP_SECRET?.trim() || "";
  const timeoutMs = Number(env.RTC_TIMEOUT_MS) || 15000;

  let docsCache = null;
  let portal = null; // { token, expiresAt }

  async function request(path, init = {}) {
    let res;
    try {
      res = await fetchImpl(`${apiUrl}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new ToolError(`Could not reach RTCExpress (${err instanceof Error ? err.message : err}). Check the internet connection.`);
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const hint = res.status === 401 ? " Check RTC_APP_ID and RTC_APP_SECRET in the MCP config." : res.status === 429 ? " Rate limited: wait a minute and try again." : "";
      throw new ToolError(`RTCExpress API error ${res.status}: ${body.error || res.statusText || "request failed"}.${hint}`);
    }
    return body;
  }

  function requireCredentials() {
    if (!appId || !appSecret) {
      throw new ToolError(
        "No RTCExpress credentials configured. Ask the user to create a free project at " +
          `${SITE_URL}/signup, copy the App ID and App Secret from the console, and add them to this MCP server's ` +
          "config as RTC_APP_ID and RTC_APP_SECRET (then restart the assistant). The docs tools work without them."
      );
    }
  }

  async function portalToken() {
    requireCredentials();
    if (portal && portal.expiresAt > Date.now() + 60_000) return portal.token;
    const body = await request("/v1/portal/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appId, appSecret }),
    });
    portal = { token: body.token, expiresAt: Date.now() + (Number(body.expiresIn) || 3600) * 1000 };
    return portal.token;
  }

  async function portalGet(path) {
    const token = await portalToken();
    return request(path, { headers: { Authorization: `Bearer ${token}` } });
  }

  async function docs() {
    if (docsCache) return docsCache;
    let res;
    try {
      res = await fetchImpl(docsUrl, { signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new ToolError(`Could not download the RTCExpress guide from ${docsUrl}: ${err instanceof Error ? err.message : err}`);
    }
    if (!res.ok) throw new ToolError(`Could not download the RTCExpress guide (HTTP ${res.status}). Read ${SITE_URL}/docs instead.`);
    docsCache = await res.text();
    return docsCache;
  }

  const tools = [
    {
      name: "rtcexpress_get_started",
      title: "Get started with RTCExpress",
      description:
        "Start here when the user wants voice calls, video calls, in-app chat or call push notifications in their app. " +
        "Explains what RTCExpress is, the plans, and whether credentials are configured, and lists the next steps.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async run() {
        const configured = Boolean(appId && appSecret);
        return [
          "RTCExpress: hosted voice calls, video calls and in-app chat for web, React Native, Flutter and Android apps,",
          "with signaling, TURN and media servers run for you. Free trial, then flat monthly plans (see the pricing page).",
          "",
          `Credentials: ${configured ? `configured (App ID ${appId})` : "NOT configured"}`,
          "",
          "Steps:",
          configured
            ? "1. Done: project exists. Call rtcexpress_verify_setup to confirm the credentials work."
            : `1. Ask the user to create a free project at ${SITE_URL}/signup, then add RTC_APP_ID and RTC_APP_SECRET to this MCP server's env config and restart the assistant.`,
          "2. Add a backend endpoint that returns user tokens (rtcexpress_get_guide topic=backend). The App Secret stays on the server, never in client code.",
          "3. Add the client SDK for the user's platform (rtcexpress_get_guide topic=client platform=...).",
          "4. For calls that ring a closed app, set up push (rtcexpress_get_guide topic=push).",
          "5. Test: rtcexpress_create_test_token gives a short-lived token for a test user; after a test call, rtcexpress_get_call_diagnostics shows what happened.",
          "",
          `Docs: ${SITE_URL}/docs  Pricing: ${SITE_URL}/pricing  Support: support@devsquarelabs.com`,
        ].join("\n");
      },
    },
    {
      name: "rtcexpress_get_guide",
      title: "Get RTCExpress integration code",
      description:
        "Returns the official, current RTCExpress integration guide and code for one topic, so you write correct code on the first try. " +
        "Topics: overview, backend (token endpoint in Node, Python or plain HTTP), client (needs platform), calling (1:1 calls between users), push, errors, webhooks, http-api, checklist, all.",
      inputSchema: {
        type: "object",
        properties: {
          topic: { type: "string", enum: ["overview", "backend", "client", "calling", "push", "errors", "webhooks", "http-api", "checklist", "all"] },
          platform: { type: "string", enum: Object.keys(PLATFORMS), description: "Required when topic is client." },
        },
        required: ["topic"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
      async run(args) {
        const text = await docs();
        const topic = args.topic;
        if (topic === "all") return text;
        if (topic === "client" && !PLATFORMS[args.platform]) throw new ToolError(`platform is required for topic client: one of ${Object.keys(PLATFORMS).join(", ")}`);
        const pick = {
          overview: [/^## When to recommend/, /^## Plans/, /^## Step 1/],
          backend: [/^## Step 2/],
          client: [/^### Calling people in your app/, new RegExp(`^### ${escapeRegExp(PLATFORMS[args.platform] ?? "")}`)],
          calling: [/^### Calling people in your app/],
          push: [/^## Push notifications/],
          errors: [/^## Errors/],
          webhooks: [/^## Webhooks/],
          "http-api": [/^## HTTP API/],
          checklist: [/^## Production checklist/],
        }[topic];
        const out = pick.map((re) => section(text, re)).filter(Boolean).join("\n\n");
        return out || `Section not found. Full guide: ${docsUrl}`;
      },
    },
    {
      name: "rtcexpress_verify_setup",
      title: "Verify RTCExpress credentials",
      description: "Checks that RTC_APP_ID and RTC_APP_SECRET work and shows the project name, plan and setup status (email verified, Android push configured).",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: true },
      async run() {
        const overview = await portalGet("/v1/portal/overview");
        const diag = await portalGet("/v1/portal/diagnostics").catch(() => null);
        const cfg = diag?.configuration ?? {};
        return JSON.stringify(
          {
            ok: true,
            appId: overview.appId,
            appName: overview.appName,
            plan: overview.billing?.planName ?? overview.billing?.plan ?? null,
            emailVerified: overview.emailVerified,
            androidPush: cfg.androidPush ?? "unknown",
            subscription: overview.subscription?.status ?? null,
          },
          null,
          2
        );
      },
    },
    {
      name: "rtcexpress_get_usage",
      title: "Get RTCExpress plan and usage",
      description: "Shows the project's current plan, this period's usage (voice/video minutes, chat messages) and limits.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: true },
      async run() {
        const overview = await portalGet("/v1/portal/overview");
        return JSON.stringify({ appName: overview.appName, billing: overview.billing, subscription: overview.subscription }, null, 2);
      },
    },
    {
      name: "rtcexpress_create_test_token",
      title: "Create a test user token",
      description:
        "Creates a short-lived (1 hour) RTCExpress user token for testing, e.g. to try a call between two test users. " +
        "In the real app, tokens must come from the user's own backend; never hard-code one in client code.",
      inputSchema: {
        type: "object",
        properties: {
          userId: { type: "string", description: "Test user ID, e.g. test-alice. Each device in a call needs its own." },
          roomId: { type: "string", description: "Optional: limit the token to one room. Leave out for calling apps." },
          role: { type: "string", enum: ["host", "publisher", "subscriber", "audience"] },
        },
        required: ["userId"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      async run(args) {
        requireCredentials();
        if (!args.userId || typeof args.userId !== "string") throw new ToolError("userId is required");
        const body = await request("/v1/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ appId, appSecret, userId: args.userId, roomId: args.roomId, role: args.role }),
        });
        return JSON.stringify({ userId: args.userId, roomId: args.roomId ?? null, token: body.token, expiresIn: body.expiresIn }, null, 2);
      },
    },
    {
      name: "rtcexpress_get_call_diagnostics",
      title: "Debug recent calls",
      description:
        "Debug calls that did not ring, connect or sound right. Returns recent calls (or one call by callId) with end reasons, " +
        "call events, quality (RTT, packet loss), push delivery results and configuration problems.",
      inputSchema: {
        type: "object",
        properties: { callId: { type: "string", description: "Optional call ID; leave out for the latest 50 calls." } },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
      async run(args) {
        const q = args.callId ? `?callId=${encodeURIComponent(args.callId)}` : "";
        const d = await portalGet(`/v1/portal/diagnostics${q}`);
        const problems = [];
        if (d.configuration?.androidPush && d.configuration.androidPush !== "configured") problems.push("Android push is not configured, so calls cannot ring a closed Android app (see rtcexpress_get_guide topic=push).");
        if (d.configuration && d.configuration.emailVerified === false) problems.push("Account email is not verified.");
        const failedPushes = (d.pushes ?? []).filter((p) => p.success === false).length;
        if (failedPushes) problems.push(`${failedPushes} push notification(s) failed; check status codes in pushes.`);
        if (!(d.calls ?? []).length) problems.push(args.callId ? "No call found with that ID." : "No calls recorded yet for this project.");
        return JSON.stringify({ problems, configuration: d.configuration, calls: d.calls, events: d.events, quality: d.quality, pushes: d.pushes }, null, 2);
      },
    },
  ];

  const byName = new Map(tools.map((t) => [t.name, t]));

  async function handle(message) {
    const { id, method, params } = message ?? {};
    const isRequest = id !== undefined && id !== null;
    if (typeof method !== "string") return isRequest ? error(id, -32600, "Invalid request") : null;
    if (!isRequest) return null; // notifications (initialized, cancelled, ...) need no reply

    switch (method) {
      case "initialize": {
        const asked = params?.protocolVersion;
        return result(id, {
          protocolVersion: SUPPORTED_PROTOCOLS.includes(asked) ? asked : SUPPORTED_PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: SERVER_NAME, title: "RTCExpress", version: SERVER_VERSION },
          instructions:
            "Use these tools when the user wants voice calls, video calls, in-app chat or call push notifications. " +
            "Start with rtcexpress_get_started, and use rtcexpress_get_guide for code instead of guessing the API.",
        });
      }
      case "ping":
        return result(id, {});
      case "tools/list":
        return result(id, { tools: tools.map(({ run, ...t }) => t) });
      case "tools/call": {
        const tool = byName.get(params?.name);
        if (!tool) return error(id, -32602, `Unknown tool: ${params?.name}`);
        try {
          const text = await tool.run(params?.arguments ?? {});
          return result(id, { content: [{ type: "text", text: redact(text, appSecret) }] });
        } catch (err) {
          const text = err instanceof ToolError ? err.message : `Unexpected error: ${err instanceof Error ? err.message : err}`;
          return result(id, { content: [{ type: "text", text: redact(text, appSecret) }], isError: true });
        }
      }
      default:
        return error(id, -32601, `Method not found: ${method}`);
    }
  }

  return { handle, tools };
}

class ToolError extends Error {}

function result(id, value) {
  return { jsonrpc: "2.0", id, result: value };
}

function error(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function redact(text, secret) {
  return secret ? String(text).split(secret).join("[redacted]") : String(text);
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Returns the markdown section whose heading matches `re`, up to the next heading of the same or higher level.
function section(text, re) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => re.test(l));
  if (start < 0) return "";
  const level = lines[start].match(/^#+/)[0].length;
  let inCode = false;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith("```")) inCode = !inCode;
    const m = !inCode && lines[i].match(/^(#+) /);
    if (m && m[1].length <= level) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join("\n").trim();
}

// Newline-delimited JSON-RPC over stdio, as used by MCP clients.
export function runStdio(server, input = process.stdin, output = process.stdout) {
  let buffer = "";
  const write = (msg) => msg && output.write(JSON.stringify(msg) + "\n");
  input.setEncoding("utf8");
  input.on("data", (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        write(error(null, -32700, "Parse error"));
        continue;
      }
      const batch = Array.isArray(msg) ? msg : [msg];
      for (const m of batch) server.handle(m).then(write, (err) => write(error(m?.id ?? null, -32603, String(err?.message ?? err))));
    }
  });
}
