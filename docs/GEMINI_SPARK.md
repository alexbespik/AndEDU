# &.edu in Gemini Spark (remote MCP)

Gemini Spark (the agent in the Gemini app) can use your own tools through a **custom Connected App**: you paste the URL
of a remote MCP server, sign in once, and Spark can call that server's tools. &.edu serves its MCP tools (the same ones
`mcp_server.py` gives Claude Code and agy, plus the Teacher tools) at **`/mcp`** for that.

Nothing here is reachable from the internet until you set it up. This page describes how; no tunnel or deployment is
configured in the repository.

## What Spark requires, and what &.edu answers

Spark only connects to a server that speaks OAuth 2.1 the standard way. Before its first tool call it walks this chain
([spark-agent-tools](https://github.com/ghchinoy/spark-agent-tools/blob/main/docs/blog-post.md) has full traces):

| Step | Spec | &.edu (`mcp_http.py`) |
|---|---|---|
| Probe the URL without a token | MCP authorization | `401` with `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp"` |
| Find the authorization server | RFC 9728 | `GET /.well-known/oauth-protected-resource[/mcp]` |
| Find its endpoints | RFC 8414 | `GET /.well-known/oauth-authorization-server` |
| Register itself, no human involved | RFC 7591 | `POST /oauth/register` (public client, no secret; at most 30 per hour) |
| The student signs in and allows it | OAuth 2.1 + PKCE (RFC 7636, S256 only) | `GET/POST /oauth/authorize`: an &.edu sign-in page |
| Exchange the code | RFC 7636 | `POST /oauth/token` (refresh tokens rotate on every use) |
| Use the tools | MCP Streamable HTTP | `POST /mcp` (JSON-RPC), `GET /mcp` (keep-alive stream), `HEAD /mcp` |

Access tokens last 30 days: Spark does not sign in again after a `401` (the app has to be removed and added again),
so short tokens would break the connection every hour.

## Turning it on

1. Accounts must be on: the hosted server (`SCIEDU_AUTH=1`) or the desktop app (accounts on this computer). Without
   accounts every `/mcp` and `/oauth` path answers 404.
2. Set **`SCIEDU_MCP_PUBLIC_URL`** to the https address Spark will reach, without a path, e.g.
   `SCIEDU_MCP_PUBLIC_URL=https://edu.example.org`. Its host is added to the allowed hosts.
3. The account that connects needs a **password**. A password-less account on this computer cannot connect (anyone who
   reached the address could otherwise open it by name).
4. Make the address reach `127.0.0.1:8090` (below), then in the Gemini app: Spark > Connected Apps > add a custom app >
   paste `https://<your address>/mcp` > sign in with your &.edu name and password > Allow.

The backend keeps listening on 127.0.0.1 only. Tool calls run as the signed-in account: each request gets a session
that ends with it, and goes through the normal API (validation, scoping, rate limits, the daily model budget).

## Getting an https address (not set up yet)

| Option | Notes |
|---|---|
| Hosted server (`docker compose --profile tls`, Caddy) | Caddy already proxies every path to the backend; set `SCIEDU_MCP_PUBLIC_URL=https://$SCIEDU_DOMAIN`. |
| Cloudflare named tunnel (`cloudflared tunnel ...`) | Stable hostname. A quick tunnel (`--url`) changes its hostname every run, which breaks the Spark connection. |
| ngrok with a reserved domain | Same caveat for random domains. |

A tunnel must keep the original `Host` header (both do by default). With accounts on this computer, requests through
the public address (that host, or any request carrying `X-Forwarded-For`, `Forwarded`, `CF-Connecting-IP` or
`X-Real-IP`) reach **only** `/mcp`, `/oauth/*` and `/.well-known/oauth-*`; the app itself stays local.

On the desktop the account must be unlocked in the app (signed in, within its auto-lock time): while it is locked, tool
calls answer with the sign-in message instead of acting.

## Connected apps

- `GET /api/mcp/connections` (signed in): `{enabled, url, connections: [{clientId, name, connectedAt, expiresAt}]}`.
- `DELETE /api/mcp/connections/{clientId}`: ends that app's tokens; Spark then needs the app added again.
- Changing the password on this computer and deleting the account end every remote sign-in.

## What Spark can do once connected

Every tool in `mcp_server.py` (`tools/list` has the full list): `whoami` first for the `user_id` other tools need,
then lessons and simulations (`get_topic`, `save_topic`, `attach_simulation`, ...), the Teacher tools
(`teacher_create_course`, `teacher_draft_lesson`, `teacher_save_lesson`, classrooms and scores), languages, history,
advisor and campus. The tool descriptions are what Spark's model reads to decide how to call them, and Spark shows the
tool name and arguments before each call.
