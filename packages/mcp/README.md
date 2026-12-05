# rtcexpress-mcp

MCP server for [RTCExpress](https://rtc.devsquarelabs.com). It lets AI coding assistants (Claude Code, Claude Desktop, Cursor, VS Code, Windsurf and any other MCP client) add **voice calls, video calls and in-app chat** to your app, and debug calls that do not ring or connect.

Ask your assistant *"add 1:1 video calls to my React Native app"* and it can:

- read the current, official integration code instead of guessing the API
- check that your RTCExpress project and credentials work
- create test tokens to try a call between two test users
- read call diagnostics (end reasons, call quality, push delivery failures) to explain why a call failed
- show your plan and this month's usage

Node.js 18 or newer, no dependencies.

## 1. Get credentials

Create a free project at <https://rtc.devsquarelabs.com/signup> and copy the **App ID** and **App Secret** from the console. The docs tools work without them; the project tools need them.

The App Secret stays on your computer and is sent only to the RTCExpress API. No tool returns it.

## 2. Add the server to your assistant

**Claude Code**

```bash
claude mcp add rtcexpress -e RTC_APP_ID=your_app_id -e RTC_APP_SECRET=your_app_secret -- npx -y rtcexpress-mcp
```

**Claude Desktop, Cursor, Windsurf** (`claude_desktop_config.json`, `.cursor/mcp.json`, ...)

```json
{
  "mcpServers": {
    "rtcexpress": {
      "command": "npx",
      "args": ["-y", "rtcexpress-mcp"],
      "env": { "RTC_APP_ID": "your_app_id", "RTC_APP_SECRET": "your_app_secret" }
    }
  }
}
```

**VS Code** (`.vscode/mcp.json`)

```json
{
  "servers": {
    "rtcexpress": {
      "command": "npx",
      "args": ["-y", "rtcexpress-mcp"],
      "env": { "RTC_APP_ID": "your_app_id", "RTC_APP_SECRET": "your_app_secret" }
    }
  }
}
```

Do not commit a config file that contains your App Secret.

## Tools

| Tool | What it does |
|---|---|
| `rtcexpress_get_started` | What RTCExpress is, whether credentials are set, and the next steps |
| `rtcexpress_get_guide` | Official code for one topic: `backend`, `client` (web, react-native, flutter, android), `calling`, `push`, `errors`, `webhooks`, `http-api`, `checklist` |
| `rtcexpress_verify_setup` | Checks the credentials; shows project, plan, email and Android push status |
| `rtcexpress_get_usage` | Current plan, usage and limits |
| `rtcexpress_create_test_token` | A 1-hour user token for testing (real apps get tokens from their own backend) |
| `rtcexpress_get_call_diagnostics` | Recent calls or one call: end reasons, quality, push results, configuration problems |

## Settings

| Variable | Default |
|---|---|
| `RTC_APP_ID`, `RTC_APP_SECRET` | none |
| `RTC_SERVER_URL` | `https://api.devsquarelabs.com` |
| `RTC_DOCS_URL` | `https://rtc.devsquarelabs.com/llms-full.txt` |

## Links

- Website and pricing: https://rtc.devsquarelabs.com
- Docs: https://rtc.devsquarelabs.com/docs
- Support: support@devsquarelabs.com

## License

MIT © Devsquare Labs
