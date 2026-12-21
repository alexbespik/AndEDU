"""Remote MCP for Gemini Spark (mcp_http.py): discovery, dynamic registration, PKCE sign-in, token rotation, tool calls
as the signed-in account, revocation, and the public address of accounts on this computer serving only these paths.
Tool calls reach the API over loopback, so a real server runs on a free local port for these tests."""
from test_lab import LOCAL, TestClient, server, db  # noqa: F401  (sets up the temp content dir first)

import base64
import hashlib
import secrets
import socket
import threading
import time
import unittest
import urllib.parse
import uuid
from unittest import mock

import uvicorn

import mcp_http
import mcp_server
import userkeys
from local_accounts import LocalAccountsMixin

PUBLIC = "https://spark.example.test"
REDIRECT = "https://gemini.example.test/oauth/callback"
PASSWORD = "correct horse battery"
_srv = None


def setUpModule():
    global _srv
    server.TOPICS_DIR.mkdir(parents=True, exist_ok=True)
    db.init_db()
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    _srv = uvicorn.Server(uvicorn.Config(server.app, log_level="warning", lifespan="off"))
    threading.Thread(target=_srv.run, kwargs={"sockets": [sock]}, daemon=True).start()
    deadline = time.time() + 10
    while not _srv.started and time.time() < deadline:
        time.sleep(0.02)
    mcp_server.API = f"http://127.0.0.1:{sock.getsockname()[1]}"


def tearDownModule():
    _srv.should_exit = True


def pkce():
    verifier = secrets.token_urlsafe(48)
    return verifier, base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


class RemoteCase(unittest.TestCase):
    local = False

    def setUp(self):
        super().setUp()
        if not self.local:
            server.AUTH_REQUIRED = True
        self._public = mock.patch.object(mcp_http, "PUBLIC_URL", PUBLIC)
        self._public.start()
        server.ALLOWED_HOSTS.add("spark.example.test")
        mcp_http._registrations.clear()
        server._rate_hits.pop(("auth", "testclient"), None)
        self.ctx = TestClient(server.app, base_url=PUBLIC)
        self.c = self.ctx.__enter__()
        self.tag = uuid.uuid4().hex[:6]

    def tearDown(self):
        self.ctx.__exit__(None, None, None)
        self._public.stop()
        server.ALLOWED_HOSTS.discard("spark.example.test")
        if not self.local:
            server.AUTH_REQUIRED = False
        db.close_all()
        super().tearDown()

    def account(self, name):
        with TestClient(server.app, base_url=LOCAL) as c:
            r = c.post("/api/auth/register", json={"name": name, "password": PASSWORD, "adult": True, "privacy": True})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def register_client(self, name="Gemini Spark"):
        r = self.c.post("/oauth/register", json={"client_name": name, "redirect_uris": [REDIRECT],
                                                 "token_endpoint_auth_method": "client_secret_basic"})
        self.assertEqual(r.status_code, 201, r.text)
        self.assertEqual(r.json()["token_endpoint_auth_method"], "none")
        return r.json()["client_id"]

    def authorize(self, client_id, name, password=PASSWORD, challenge=None, method="S256", **extra):
        form = {"response_type": "code", "client_id": client_id, "redirect_uri": REDIRECT, "state": "st8",
                "code_challenge": challenge, "code_challenge_method": method, "scope": "andedu",
                "resource": f"{PUBLIC}/mcp", "name": name, "password": password, "decision": "allow", **extra}
        return self.c.post("/oauth/authorize", data=form, headers={"Origin": PUBLIC}, follow_redirects=False)

    def code_from(self, r):
        self.assertEqual(r.status_code, 303, r.text)
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(r.headers["location"]).query))
        self.assertEqual((q["state"], q["iss"]), ("st8", PUBLIC))
        return q

    def tokens(self, client_id, name):
        verifier, challenge = pkce()
        code = self.code_from(self.authorize(client_id, name, challenge=challenge))["code"]
        r = self.c.post("/oauth/token", data={"grant_type": "authorization_code", "code": code, "redirect_uri": REDIRECT,
                                              "client_id": client_id, "code_verifier": verifier, "resource": f"{PUBLIC}/mcp"})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def rpc(self, access, method, params=None, mid=1):
        msg = {"jsonrpc": "2.0", "method": method, **({"params": params} if params is not None else {}), **({"id": mid} if mid else {})}
        return self.c.post("/mcp", json=msg, headers={"Authorization": f"Bearer {access}"})


class ServerAccounts(RemoteCase):
    def test_off_without_a_public_url(self):
        with mock.patch.object(mcp_http, "PUBLIC_URL", ""):
            for path in ("/.well-known/oauth-authorization-server", "/.well-known/oauth-protected-resource/mcp"):
                self.assertEqual(self.c.get(path).status_code, 404, path)
            self.assertEqual(self.c.post("/mcp", json={}).status_code, 404)

    def test_discovery_chain_points_from_401_to_the_endpoints(self):
        r = self.c.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
        self.assertEqual(r.status_code, 401)
        self.assertIn(f'resource_metadata="{PUBLIC}/.well-known/oauth-protected-resource/mcp"', r.headers["www-authenticate"])
        self.assertEqual(self.c.head("/mcp").status_code, 401)
        prm = self.c.get("/.well-known/oauth-protected-resource/mcp").json()
        self.assertEqual((prm["resource"], prm["authorization_servers"]), (f"{PUBLIC}/mcp", [PUBLIC]))
        meta = self.c.get("/.well-known/oauth-authorization-server").json()
        self.assertEqual(meta["issuer"], PUBLIC)
        self.assertEqual(meta["registration_endpoint"], f"{PUBLIC}/oauth/register")
        self.assertEqual(meta["code_challenge_methods_supported"], ["S256"])

    def test_sign_in_exchange_and_tool_calls_act_as_the_account(self):
        name = f"Spark Ann {self.tag}"
        ann = self.account(name)
        client_id = self.register_client()
        page = self.c.get("/oauth/authorize", params={"response_type": "code", "client_id": client_id, "redirect_uri": REDIRECT,
                                                      "code_challenge": pkce()[1], "code_challenge_method": "S256", "state": "st8"})
        self.assertEqual(page.status_code, 200)
        self.assertIn("Gemini Spark", page.text)
        self.assertIn("frame-ancestors 'none'", page.headers["content-security-policy"])

        bad = self.authorize(client_id, name, password="wrong password", challenge=pkce()[1])
        self.assertEqual(bad.status_code, 401)
        self.assertNotIn("location", bad.headers)

        verifier, challenge = pkce()
        code = self.code_from(self.authorize(client_id, name, challenge=challenge))["code"]
        exchange = {"grant_type": "authorization_code", "code": code, "redirect_uri": REDIRECT, "client_id": client_id}
        r = self.c.post("/oauth/token", data={**exchange, "code_verifier": pkce()[0]})
        self.assertEqual(r.json()["error"], "invalid_grant")
        r = self.c.post("/oauth/token", data={**exchange, "code_verifier": verifier})
        self.assertEqual(r.json()["error"], "invalid_grant", "a code is spent by its first exchange, right or wrong")

        tok = self.tokens(client_id, name)
        self.assertEqual(tok["token_type"], "Bearer")
        init = self.rpc(tok["access_token"], "initialize", {"protocolVersion": "2025-06-18"}).json()
        self.assertEqual(init["result"]["serverInfo"]["name"], "andedu")
        names = {t["name"] for t in self.rpc(tok["access_token"], "tools/list").json()["result"]["tools"]}
        self.assertIn("whoami", names)
        sessions_before = db.conn().execute("SELECT COUNT(*) FROM sessions WHERE user_id = ?", (ann["user"]["id"],)).fetchone()[0]
        who = self.rpc(tok["access_token"], "tools/call", {"name": "whoami", "arguments": {}}).json()["result"]
        self.assertFalse(who.get("isError"), who)
        self.assertIn(ann["user"]["id"], who["content"][0]["text"])
        sessions_after = db.conn().execute("SELECT COUNT(*) FROM sessions WHERE user_id = ?", (ann["user"]["id"],)).fetchone()[0]
        self.assertEqual(sessions_after, sessions_before, "the per-request session ends with the request")
        self.assertEqual(self.rpc(tok["access_token"], "notifications/initialized", mid=None).status_code, 202)
        self.assertEqual(self.rpc(tok["access_token"], "no/such/method").json()["error"]["code"], -32601)

    def test_refresh_tokens_rotate(self):
        name = f"Spark Ben {self.tag}"
        self.account(name)
        client_id = self.register_client()
        tok = self.tokens(client_id, name)
        refresh = {"grant_type": "refresh_token", "refresh_token": tok["refresh_token"], "client_id": client_id}
        fresh = self.c.post("/oauth/token", data=refresh).json()
        self.assertNotEqual(fresh["access_token"], tok["access_token"])
        self.assertEqual(self.c.post("/oauth/token", data=refresh).json()["error"], "invalid_grant")
        other = self.register_client("Other app")
        r = self.c.post("/oauth/token", data={**refresh, "refresh_token": fresh["refresh_token"], "client_id": other})
        self.assertEqual(r.json()["error"], "invalid_grant", "a refresh token works only for the app it was issued to")

    def test_bad_requests_never_reach_sign_in(self):
        r = self.c.post("/oauth/register", json={"redirect_uris": ["http://evil.example.test/cb"]})
        self.assertEqual(r.json()["error"], "invalid_redirect_uri")
        client_id = self.register_client()
        r = self.authorize(client_id, "anyone", challenge="short", method="plain")
        self.assertEqual(dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(r.headers["location"]).query))["error"], "invalid_request")
        r = self.authorize(client_id, "anyone", challenge=pkce()[1], redirect_uri="https://elsewhere.example.test/cb")
        self.assertEqual(r.status_code, 400)
        self.assertNotIn("location", r.headers)
        r = self.authorize(client_id, "anyone", challenge=pkce()[1], resource="https://other.example.test/mcp")
        self.assertIn("error=invalid_target", r.headers["location"])
        r = self.authorize(client_id, "anyone", challenge=pkce()[1], decision="deny")
        self.assertIn("error=access_denied", r.headers["location"])

    def test_registrations_are_capped_per_hour(self):
        with mock.patch.object(mcp_http, "REGISTRATIONS_PER_HOUR", 2):
            self.register_client()
            self.register_client()
            r = self.c.post("/oauth/register", json={"redirect_uris": [REDIRECT]})
        self.assertEqual(r.status_code, 429)

    def test_disconnect_ends_the_apps_tokens(self):
        name = f"Spark Cy {self.tag}"
        cy = self.account(name)
        client_id = self.register_client()
        tok = self.tokens(client_id, name)
        me = {"Authorization": f"Bearer {cy['token']}"}
        with TestClient(server.app, base_url=LOCAL) as c:
            listed = c.get("/api/mcp/connections", headers=me).json()
            self.assertEqual(listed["url"], f"{PUBLIC}/mcp")
            self.assertEqual([x["clientId"] for x in listed["connections"]], [client_id])
            self.assertEqual(c.delete(f"/api/mcp/connections/{client_id}", headers=me).status_code, 200)
        r = self.rpc(tok["access_token"], "tools/list")
        self.assertEqual(r.status_code, 401)
        self.assertIn('error="invalid_token"', r.headers["www-authenticate"])
        r = self.c.post("/oauth/token", data={"grant_type": "refresh_token", "refresh_token": tok["refresh_token"], "client_id": client_id})
        self.assertEqual(r.json()["error"], "invalid_grant")

    def test_deleting_the_account_removes_its_sign_ins(self):
        name = f"Spark Dee {self.tag}"
        dee = self.account(name)
        tok = self.tokens(self.register_client(), name)
        db.delete_user(dee["user"]["id"])
        self.assertEqual(self.rpc(tok["access_token"], "tools/list").status_code, 401)
        self.assertEqual(db.conn().execute("SELECT COUNT(*) FROM oauth_tokens WHERE user_id = ?", (dee["user"]["id"],)).fetchone()[0], 0)


class LocalAccounts(LocalAccountsMixin, RemoteCase):
    local = True

    def local_password_account(self, name):
        stored, kek = userkeys.hash_password(PASSWORD)
        user = db.create_local_account(name, stored)
        db.set_consent(user["id"], "privacy", server.PRIVACY_VERSION)
        return user, kek

    def test_public_address_answers_only_the_remote_mcp_paths(self):
        self.assertEqual(self.c.get("/api/auth/profiles").status_code, 404)
        self.assertEqual(self.c.get("/.well-known/oauth-authorization-server").status_code, 200)
        with TestClient(server.app, base_url=LOCAL) as c:
            self.assertEqual(c.get("/api/auth/profiles").status_code, 200)
            self.assertEqual(c.get("/api/auth/profiles", headers={"X-Forwarded-For": "203.0.113.9"}).status_code, 404,
                             "anything forwarded by a tunnel counts as public")

    def test_an_account_without_a_password_cannot_connect(self):
        from local_accounts import local_account
        name = f"Spark Open {self.tag}"
        local_account(name)
        r = self.authorize(self.register_client(), name, password="", challenge=pkce()[1])
        self.assertEqual(r.status_code, 401)
        self.assertNotIn("location", r.headers)

    def test_tools_need_the_account_unlocked_on_this_computer(self):
        name = f"Spark Eve {self.tag}"
        user, kek = self.local_password_account(name)
        tok = self.tokens(self.register_client(), name)
        locked = self.rpc(tok["access_token"], "tools/call", {"name": "whoami", "arguments": {}}).json()["result"]
        self.assertTrue(locked["isError"])
        self.assertIn("401", locked["content"][0]["text"])
        server._unlock_entry(user["id"], kek)
        who = self.rpc(tok["access_token"], "tools/call", {"name": "whoami", "arguments": {}}).json()["result"]
        self.assertFalse(who.get("isError"), who)
        self.assertIn(user["id"], who["content"][0]["text"])


if __name__ == "__main__":
    unittest.main()
