"""
Remote MCP: the tools of mcp_server.py over Streamable HTTP at /mcp, behind OAuth 2.1, for MCP clients that take a URL
instead of starting a process (Gemini Spark: Connected Apps > add a custom app; also Claude.ai and ChatGPT connectors).

Spark walks this chain before its first tool call (docs/GEMINI_SPARK.md):
  POST /mcp with no token                          401; WWW-Authenticate points at the resource metadata
  GET  /.well-known/oauth-protected-resource/mcp   RFC 9728: which server issues tokens
  GET  /.well-known/oauth-authorization-server     RFC 8414: where to register, authorize and exchange
  POST /oauth/register                             RFC 7591: dynamic registration of a public client (no secret)
  GET  /oauth/authorize                            the student signs in with an &.edu account and allows the app
  POST /oauth/token                                RFC 7636: PKCE (S256) code exchange; refresh tokens rotate
  POST /mcp                                        JSON-RPC 2.0: initialize, tools/list, tools/call, ping

Off (404) unless SCIEDU_MCP_PUBLIC_URL names the https address clients reach (a tunnel or the hosted domain) and
accounts are on (SCIEDU_AUTH=1 or SCIEDU_LOCAL_ACCOUNTS=1). Only an account with a password can connect. A tool call
runs as that account: the request gets a short-lived session and goes through the normal API on 127.0.0.1 (validation,
scoping, rate limits, model budgets). With accounts on this computer the public address answers only the paths above.
"""
import asyncio
import base64
import hashlib
import hmac
import html
import json
import os
import re
import secrets
import threading
import time
import urllib.parse
from typing import Any, Callable, Dict, List, Optional

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response, StreamingResponse
from starlette.concurrency import run_in_threadpool

import db
import mcp_server

PUBLIC_URL = os.environ.get("SCIEDU_MCP_PUBLIC_URL", "").strip().rstrip("/")
# Spark does not re-authorize after a 401 (the app has to be removed and added again), so access tokens live long.
ACCESS_TTL = 30 * 86400
REFRESH_TTL = 90 * 86400
CODE_TTL = 300
SCOPE = "andedu"
REGISTRATIONS_PER_HOUR = 30   # registration is unauthenticated: a cap keeps a stranger from filling the table
KEEPALIVE_S = 25              # comment lines on the GET stream, so proxies and Spark don't drop it as idle
PUBLIC_PATHS = ("/mcp", "/oauth/", "/.well-known/oauth-")
FORWARDED_HEADERS = ("x-forwarded-for", "forwarded", "cf-connecting-ip", "x-real-ip")
_VERIFIER = re.compile(r"^[A-Za-z0-9._~-]{43,128}$")
_LOOPBACK = {"localhost", "127.0.0.1", "::1"}
_registrations: List[float] = []
_reg_lock = threading.Lock()
_hooks: Dict[str, Callable] = {}


def enabled() -> bool:
    return bool(PUBLIC_URL) and _hooks["scoped"]()


def resource_url() -> str:
    return f"{PUBLIC_URL}/mcp"


def _not_found() -> JSONResponse:
    return JSONResponse({"detail": "Not Found"}, status_code=404)


def _no_store(resp: Response) -> Response:
    resp.headers["Cache-Control"] = "no-store"
    resp.headers["Pragma"] = "no-cache"
    return resp


def _oauth_error(error: str, description: str, status: int = 400) -> Response:
    return _no_store(JSONResponse({"error": error, "error_description": description}, status_code=status))


def _resource_ok(value: str) -> bool:
    """RFC 8707: a client that names the resource must name this one."""
    return not value or value.rstrip("/") in (PUBLIC_URL, resource_url())


def _redirect_ok(uri: str) -> bool:
    try:
        u = urllib.parse.urlsplit(uri)
    except ValueError:
        return False
    if u.fragment or not u.netloc or len(uri) > 2000:
        return False
    return u.scheme == "https" or (u.scheme == "http" and (u.hostname or "") in _LOOPBACK)


def _is_public(request: Request) -> bool:
    """Accounts on this computer: did this request come through the public address (or any forwarding proxy)?"""
    host = (request.headers.get("host") or "").rsplit(":", 1)[0].lower()
    return host == urllib.parse.urlsplit(PUBLIC_URL).hostname or any(h in request.headers for h in FORWARDED_HEADERS)


# ---- discovery ----
def protected_resource_metadata():
    if not enabled():
        return _not_found()
    return JSONResponse({"resource": resource_url(), "authorization_servers": [PUBLIC_URL], "scopes_supported": [SCOPE],
                         "bearer_methods_supported": ["header"], "resource_name": "&.edu"})


def authorization_server_metadata():
    if not enabled():
        return _not_found()
    return JSONResponse({
        "issuer": PUBLIC_URL,
        "authorization_endpoint": f"{PUBLIC_URL}/oauth/authorize",
        "token_endpoint": f"{PUBLIC_URL}/oauth/token",
        "registration_endpoint": f"{PUBLIC_URL}/oauth/register",
        "scopes_supported": [SCOPE],
        "response_types_supported": ["code"],
        "response_modes_supported": ["query"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": ["none"],
        "code_challenge_methods_supported": ["S256"],
        "authorization_response_iss_parameter_supported": True,
    })


# ---- RFC 7591 dynamic client registration ----
async def register_client(request: Request):
    if not enabled():
        return _not_found()
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        return _oauth_error("invalid_client_metadata", "Send the client metadata as a JSON object.")
    uris = body.get("redirect_uris")
    if not (isinstance(uris, list) and 0 < len(uris) <= 10 and all(isinstance(u, str) and _redirect_ok(u) for u in uris)):
        return _oauth_error("invalid_redirect_uri", "redirect_uris: 1 to 10 https addresses (http only for localhost).")
    now = time.time()
    with _reg_lock:
        _registrations[:] = [t for t in _registrations if t > now - 3600]
        if len(_registrations) >= REGISTRATIONS_PER_HOUR:
            return _oauth_error("temporarily_unavailable", "Too many app registrations this hour. Try again later.", 429)
        _registrations.append(now)
    name = " ".join(str(body.get("client_name") or "").split())[:100]
    client_id = await run_in_threadpool(db.oauth_add_client, name, uris, now - 86400)
    # public clients only: whatever auth method was asked for, the answer is "none" with PKCE (RFC 7591 lets us choose)
    return _no_store(JSONResponse({
        "client_id": client_id, "client_id_issued_at": int(now), "client_name": name, "redirect_uris": uris,
        "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"],
        "token_endpoint_auth_method": "none", "scope": SCOPE}, status_code=201))


# ---- authorization (the student signs in and allows the app) ----
AUTHORIZE_FIELDS = ("response_type", "client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method",
                    "scope", "resource")


def _back(redirect_uri: str, state: str, **params) -> Response:
    """303 to the client's registered redirect address with these parameters, its state and our issuer (RFC 9207)."""
    u = urllib.parse.urlsplit(redirect_uri)
    query = urllib.parse.parse_qsl(u.query, keep_blank_values=True)
    query += [(k, v) for k, v in params.items()] + ([("state", state)] if state else []) + [("iss", PUBLIC_URL)]
    return _no_store(RedirectResponse(urllib.parse.urlunsplit(u._replace(query=urllib.parse.urlencode(query))),
                                      status_code=303))


def _check_authorize(p: Dict[str, str]):
    """(client, None) when the request is sound; otherwise (None, the response): a page while the redirect address is
    unverified, an error sent back to the app after that."""
    client = db.oauth_client(p["client_id"])
    if not client:
        return None, _page("This app is not registered here any more. Remove it and add it again in the app that sent you.",
                           status=400)
    if p["redirect_uri"] not in client["redirect_uris"]:
        return None, _page("This app asked to return to an address it did not register.", status=400)
    if p["response_type"] != "code":
        return None, _back(p["redirect_uri"], p["state"], error="unsupported_response_type")
    if p["code_challenge_method"] != "S256" or not _VERIFIER.match(p["code_challenge"]):
        return None, _back(p["redirect_uri"], p["state"], error="invalid_request",
                           error_description="PKCE with code_challenge_method S256 is required.")
    if not _resource_ok(p["resource"]):
        return None, _back(p["redirect_uri"], p["state"], error="invalid_target")
    return client, None


PAGE_CSS = """body{font:15px/1.5 system-ui,sans-serif;max-width:26rem;margin:3rem auto;padding:0 1rem;color:#1c1f24;background:#f6f5f2}
@media (prefers-color-scheme:dark){body{color:#e6e4df;background:#16181b}input{background:#22252a;color:inherit}}
h1{font-size:1.4rem}form{display:grid;gap:.7rem}label{display:grid;gap:.2rem}input{font:inherit;padding:.5rem;border:1px solid #888;border-radius:6px}
.row{display:flex;gap:.6rem}button{font:inherit;padding:.5rem 1rem;border-radius:6px;border:1px solid #888;cursor:pointer}
button[value=allow]{background:#2f5d50;color:#fff;border-color:#2f5d50}.err{color:#b3261e}.muted{opacity:.75;font-size:.9rem}"""


def _page(message: str, *, form: str = "", status: int = 200, form_action: str = "'self'") -> HTMLResponse:
    body = (f"<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
            f"<title>&amp;.edu: connect an app</title><style>{PAGE_CSS}</style></head><body><h1>&amp;.edu</h1>{message and f'<p>{message}</p>'}{form}</body></html>")
    resp = HTMLResponse(body, status_code=status)
    resp.headers["Content-Security-Policy"] = (f"default-src 'none'; style-src 'unsafe-inline'; form-action {form_action}; "
                                               "frame-ancestors 'none'; base-uri 'none'")
    return _no_store(resp)


def _consent_page(p: Dict[str, str], client: Dict[str, Any], error: str = "", name: str = "", status: int = 200) -> HTMLResponse:
    e = html.escape
    app_name = e(client["client_name"] or "An app")
    target = urllib.parse.urlsplit(p["redirect_uri"])
    hidden = "".join(f"<input type=hidden name={k} value=\"{e(p[k])}\">" for k in AUTHORIZE_FIELDS)
    form = (f"<p><b>{app_name}</b> wants to use your &amp;.edu account. It will be able to read and change your courses, "
            f"lessons and activities and spend your account's model budget, like you can in the app.</p>"
            f"<p class=muted>After you allow it you go back to {e(target.netloc)}. Only accounts with a password can connect.</p>"
            + (f"<p class=err role=alert>{e(error)}</p>" if error else "")
            + f"<form method=post action=/oauth/authorize>{hidden}"
            f"<label>Account name <input name=name autocomplete=username required value=\"{e(name)}\"></label>"
            f"<label>Password <input name=password type=password autocomplete=current-password required></label>"
            f"<div class=row><button name=decision value=allow>Allow</button>"
            f"<button name=decision value=deny formnovalidate>Cancel</button></div></form>")
    # Chrome applies form-action to the redirect after the post: the app's own origin must be allowed too
    return _page("", form=form, status=status, form_action=f"'self' {target.scheme}://{target.netloc}")


def authorize_page(request: Request):
    if not enabled():
        return _not_found()
    p = {k: request.query_params.get(k, "") for k in AUTHORIZE_FIELDS}
    client, problem = _check_authorize(p)
    return problem or _consent_page(p, client)


async def authorize_submit(request: Request):
    if not enabled():
        return _not_found()
    form = await request.form()
    p = {k: str(form.get(k) or "") for k in AUTHORIZE_FIELDS}
    client, problem = _check_authorize(p)
    if problem:
        return problem
    if form.get("decision") != "allow":
        return _back(p["redirect_uri"], p["state"], error="access_denied")
    name, password = str(form.get("name") or ""), str(form.get("password") or "")
    try:
        user = await run_in_threadpool(_hooks["verify_login"], request, name, password)  # scrypt: off the event loop
    except Exception as exc:  # the app's sign-in backoff (429) and its message
        detail = getattr(exc, "detail", None)
        if not isinstance(detail, str):
            raise
        return _consent_page(p, client, detail, name, status=getattr(exc, "status_code", 400))
    if not user:
        return _consent_page(p, client, "Wrong name or password. (An account without a password cannot connect apps: "
                                        "set one in the account menu first.)", name, status=401)
    code = secrets.token_urlsafe(32)
    await run_in_threadpool(db.oauth_save_code, code, client["client_id"], user["id"], p["redirect_uri"],
                            p["code_challenge"], CODE_TTL)
    return _back(p["redirect_uri"], p["state"], code=code)


# ---- token endpoint ----
def _client_id(request: Request, form) -> str:
    """Public clients send client_id in the body; some send it as the HTTP Basic user (with an empty secret)."""
    if form.get("client_id"):
        return str(form["client_id"])
    auth = request.headers.get("authorization") or ""
    if auth.lower().startswith("basic "):
        try:
            return urllib.parse.unquote(base64.b64decode(auth[6:]).decode().split(":", 1)[0])
        except (ValueError, UnicodeDecodeError):
            return ""
    return ""


def _s256(verifier: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


def _issue(user_id: str, client_id: str) -> Response:
    access = db.oauth_issue(user_id, client_id, "access", ACCESS_TTL)
    refresh = db.oauth_issue(user_id, client_id, "refresh", REFRESH_TTL)
    return _no_store(JSONResponse({"access_token": access, "token_type": "Bearer", "expires_in": ACCESS_TTL,
                                   "refresh_token": refresh, "scope": SCOPE}))


def _exchange(grant: str, client_id: str, form: Dict[str, str]) -> Response:
    if grant == "authorization_code":
        row = db.oauth_take_code(form.get("code", ""))  # deleted here whatever follows: a code works once
        if not row or row["client_id"] != client_id or row["redirect_uri"] != form.get("redirect_uri", ""):
            return _oauth_error("invalid_grant", "The code is unknown, used, expired or was issued to another app.")
        verifier = form.get("code_verifier", "")
        if not _VERIFIER.match(verifier) or not hmac.compare_digest(_s256(verifier), row["code_challenge"]):
            return _oauth_error("invalid_grant", "code_verifier does not match the code_challenge.")
        if not _resource_ok(form.get("resource", "")):
            return _oauth_error("invalid_target", "This server issues tokens only for its own /mcp.")
        return _issue(row["user_id"], client_id)
    if grant == "refresh_token":
        found = db.oauth_take_refresh(form.get("refresh_token", ""))
        if not found or found["client_id"] != client_id:
            return _oauth_error("invalid_grant", "The refresh token is unknown, used, expired or belongs to another app.")
        return _issue(found["user_id"], client_id)
    return _oauth_error("unsupported_grant_type", "Use authorization_code or refresh_token.")


async def token(request: Request):
    if not enabled():
        return _not_found()
    form = await request.form()
    client_id = _client_id(request, form)
    if not client_id or not db.oauth_client(client_id):
        return _oauth_error("invalid_client", "Unknown client_id.", 401)
    fields = {k: str(v) for k, v in form.items() if isinstance(v, str)}
    return await run_in_threadpool(_exchange, fields.get("grant_type", ""), client_id, fields)


# ---- MCP over Streamable HTTP ----
def _bearer(request: Request) -> Optional[Dict[str, Any]]:
    auth = request.headers.get("authorization") or ""
    return db.oauth_token(auth[7:].strip(), "access") if auth.lower().startswith("bearer ") else None


def _challenge(request: Request) -> Response:
    """401 that tells the client where sign-in starts (RFC 9728 section 5.1)."""
    value = f'Bearer resource_metadata="{PUBLIC_URL}/.well-known/oauth-protected-resource/mcp", scope="{SCOPE}"'
    if request.headers.get("authorization"):
        value += ', error="invalid_token"'
    return JSONResponse({"detail": "Sign in to continue."}, status_code=401, headers={"WWW-Authenticate": value})


def _rpc_error(mid, code: int, message: str) -> Dict[str, Any]:
    return {"jsonrpc": "2.0", "id": mid, "error": {"code": code, "message": message}}


def _run(user_id: str, messages: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Answers each JSON-RPC message with mcp_server.handle. Tool calls reach the API with a session made for this
    request and ended after it, so they act exactly as the account would in the app."""
    session = db.create_session(user_id) if any(m.get("method") == "tools/call" for m in messages) else ""
    reset = mcp_server.REQUEST_TOKEN.set(session)
    try:
        out = []
        for m in messages:
            if "method" not in m:  # a client response: this server sends no requests
                continue
            mid = m.get("id")
            try:
                result = mcp_server.handle(m)
            except LookupError as e:
                if mid is not None:
                    out.append(_rpc_error(mid, -32601, f"Method not found: {e}"))
                continue
            except Exception as e:  # noqa: BLE001  one broken tool must not turn the whole batch into a 500
                if mid is not None:
                    out.append(_rpc_error(mid, -32603, f"Internal error: {type(e).__name__}"))
                continue
            if mid is not None and result is not None:
                out.append({"jsonrpc": "2.0", "id": mid, "result": result})
        return out
    finally:
        mcp_server.REQUEST_TOKEN.reset(reset)
        if session:
            db.end_session(session)


async def mcp_post(request: Request):
    if not enabled():
        return _not_found()
    who = await run_in_threadpool(_bearer, request)
    if not who:
        return _challenge(request)
    try:
        payload = json.loads(await request.body())
    except (ValueError, UnicodeDecodeError):
        return JSONResponse(_rpc_error(None, -32700, "Parse error"), status_code=400)
    batch = isinstance(payload, list)
    messages = payload if batch else [payload]
    if not messages or not all(isinstance(m, dict) for m in messages):
        return JSONResponse(_rpc_error(None, -32600, "Invalid request"), status_code=400)
    replies = await run_in_threadpool(_run, who["user_id"], messages)
    if not replies:  # notifications and responses only
        return Response(status_code=202)
    return JSONResponse(replies if batch else replies[0])


async def mcp_stream(request: Request):
    """GET: the server-to-client stream. This server never sends requests or notifications, so it carries only
    keep-alive comments; HEAD answers whether the token is good (Spark probes with it)."""
    if not enabled():
        return _not_found()
    if not await run_in_threadpool(_bearer, request):
        return _challenge(request)
    if request.method == "HEAD":
        return Response(status_code=200)

    async def keepalive():
        yield ": &.edu\n\n"
        while not await request.is_disconnected():
            await asyncio.sleep(KEEPALIVE_S)
            yield ": keep-alive\n\n"
    return StreamingResponse(keepalive(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


def mcp_delete():
    if not enabled():
        return _not_found()
    return Response(status_code=405, headers={"Allow": "GET, HEAD, POST"})  # stateless: no session to end


# ---- the signed-in account's connections (account menu, scripts) ----
def connections():
    me = _hooks["current_user"]()
    rows = db.oauth_connections(me["id"]) if me else []
    return {"enabled": enabled(), "url": resource_url() if PUBLIC_URL else None,
            "connections": [{"clientId": r["client_id"], "name": r["client_name"] or "Unnamed app",
                             "connectedAt": r["connected_at"], "expiresAt": r["expires_at"]} for r in rows]}


def disconnect(client_id: str):
    me = _hooks["current_user"]()
    if not me or not db.oauth_revoke(me["id"], client_id):
        return JSONResponse({"detail": "No such connection."}, status_code=404)
    return {"status": "disconnected"}


def register(app: FastAPI, *, scoped: Callable[[], bool], local_mode: Callable[[], bool],
             verify_login: Callable[[Request, str, str], Optional[Dict[str, Any]]],
             current_user: Callable[[], Optional[Dict[str, Any]]], allowed_hosts: set):
    """Adds the routes and, when SCIEDU_MCP_PUBLIC_URL is set, its host to the allowed hosts. verify_login(request,
    name, password) returns {id, name} for an account with that password, None otherwise (may raise the app's 429)."""
    _hooks.update(scoped=scoped, local_mode=local_mode, verify_login=verify_login, current_user=current_user)
    if not os.environ.get("ANDEDU_API"):  # tool calls go to this same server
        mcp_server.API = f"http://127.0.0.1:{os.environ.get('SCIEDU_PORT', '8090')}"
    if PUBLIC_URL:
        if not PUBLIC_URL.startswith("https://"):
            print("[WARN] SCIEDU_MCP_PUBLIC_URL should be an https address: OAuth clients refuse plain http.")
        allowed_hosts.add((urllib.parse.urlsplit(PUBLIC_URL).hostname or "").lower())

    @app.middleware("http")
    async def public_address_serves_mcp_only(request: Request, call_next):
        """Accounts on this computer: a tunnel to this machine reaches the remote MCP paths and nothing else (the
        sign-in screen there would open any password-less account by its name)."""
        if (PUBLIC_URL and local_mode() and not request.url.path.startswith(PUBLIC_PATHS) and _is_public(request)):
            return _not_found()
        return await call_next(request)

    app.add_api_route("/.well-known/oauth-protected-resource", protected_resource_metadata, methods=["GET"], include_in_schema=False)
    app.add_api_route("/.well-known/oauth-protected-resource/mcp", protected_resource_metadata, methods=["GET"], include_in_schema=False)
    app.add_api_route("/.well-known/oauth-authorization-server", authorization_server_metadata, methods=["GET"], include_in_schema=False)
    app.add_api_route("/oauth/register", register_client, methods=["POST"], include_in_schema=False)
    app.add_api_route("/oauth/authorize", authorize_page, methods=["GET"], include_in_schema=False)
    app.add_api_route("/oauth/authorize", authorize_submit, methods=["POST"], include_in_schema=False)
    app.add_api_route("/oauth/token", token, methods=["POST"], include_in_schema=False)
    app.add_api_route("/mcp", mcp_post, methods=["POST"], include_in_schema=False)
    app.add_api_route("/mcp", mcp_stream, methods=["GET", "HEAD"], include_in_schema=False)
    app.add_api_route("/mcp", mcp_delete, methods=["DELETE"], include_in_schema=False)
    app.add_api_route("/api/mcp/connections", connections, methods=["GET"])
    app.add_api_route("/api/mcp/connections/{client_id}", disconnect, methods=["DELETE"])
