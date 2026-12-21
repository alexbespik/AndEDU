"""OpenAI and Anthropic keys behind call_gemini (model_providers.py): the google-genai request is translated, the reply
reads like a google-genai one, and the server's fallback, cooldown and invalid-key handling apply. No network: every
request is answered by an httpx.MockTransport."""
from test_lab import LOCAL, TestClient, server, db, engage  # noqa: F401  (sets up the temp content dir first)

import json
import os
import unittest
from unittest import mock

import httpx
from google.genai import types

import model_providers as mp
import userkeys
from local_accounts import LocalAccountsCase, local_account


def setUpModule():
    server.TOPICS_DIR.mkdir(parents=True, exist_ok=True)
    db.init_db()
    engage.init()


class Recorder:
    """An httpx transport that records each request body and answers from a list of (status, json) replies."""

    def __init__(self, *replies):
        self.replies, self.requests = list(replies), []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append({"url": str(request.url), "headers": dict(request.headers), "body": json.loads(request.content or b"{}")})
        status, body = self.replies.pop(0) if len(self.replies) > 1 else self.replies[0]
        return httpx.Response(status, json=body)

    def client(self, provider, key="sk-test"):
        return mp.ProviderClient(provider, key, transport=httpx.MockTransport(self))


SCHEMA = types.Schema(type="OBJECT", properties={"steps": types.Schema(type="ARRAY", items=types.Schema(type="STRING"), min_items=2)},
                      required=["steps"])
TOOLS = [types.Tool(function_declarations=[types.FunctionDeclaration(name="emit_plan", description="The plan", parameters=SCHEMA)])]
FORCED = types.ToolConfig(function_calling_config=types.FunctionCallingConfig(mode="ANY"))
HISTORY = [types.Content(role="model", parts=[types.Part.from_text(text="Hi, I'm your tutor.")]),
           types.Content(role="user", parts=[types.Part.from_text(text="Explain this picture"),
                                             types.Part.from_bytes(data=b"\x89PNG", mime_type="image/png")])]


class KeysAndModels(unittest.TestCase):
    def test_provider_is_read_from_the_key(self):
        self.assertEqual(mp.provider_for_key("sk-ant-api03-x"), "anthropic")
        self.assertEqual(mp.provider_for_key("sk-proj-abc"), "openai")
        self.assertEqual(mp.provider_for_key("AIzaSyExample"), "gemini")

    def test_role_lists_keep_only_their_provider_and_env_lists_replace_the_defaults(self):
        env = {"SCIEDU_PLANNER_MODELS": "gemini-4-flash,claude-fable-5-2,gpt-6.3-astra"}
        self.assertEqual(mp.models_for("anthropic", "planner", env)[0], "claude-fable-5-2")
        self.assertEqual(mp.models_for("openai", "planner", env)[0], "gpt-6.3-astra")
        self.assertNotIn("gemini-4-flash", mp.models_for("openai", "planner", env))
        self.assertEqual(mp.models_for("openai", "lesson", {"SCIEDU_OPENAI_MODELS": "gpt-a, gpt-b"}), ["gpt-a", "gpt-b"])
        self.assertEqual(len(set(mp.models_for("anthropic", "planner", {}))), len(mp.models_for("anthropic", "planner", {})))

    def test_env_provider_follows_the_choice_only_when_its_key_is_set(self):
        self.assertEqual(mp.env_provider({"SCIEDU_PROVIDER": "anthropic", "GEMINI_API_KEY": "g"}), "gemini")
        self.assertEqual(mp.env_provider({"SCIEDU_PROVIDER": "anthropic", "GEMINI_API_KEY": "g", "ANTHROPIC_API_KEY": "sk-ant-x"}), "anthropic")
        self.assertEqual(mp.env_provider({"OPENAI_API_KEY": "sk-x"}), "openai")
        self.assertEqual(mp.env_provider({}), "gemini")


class OpenAIRequests(unittest.TestCase):
    def test_conversation_images_json_and_system_instruction(self):
        rec = Recorder((200, {"output": [{"type": "message", "content": [{"type": "output_text", "text": '{"ok": true}'}]}]}))
        cfg = types.GenerateContentConfig(system_instruction="Be brief.", response_mime_type="application/json", temperature=0.3)
        out = rec.client("openai").generate("gpt-6.2-sol", HISTORY, cfg)
        body = rec.requests[0]["body"]
        self.assertEqual(rec.requests[0]["url"], "https://api.openai.com/v1/responses")
        self.assertEqual(rec.requests[0]["headers"]["authorization"], "Bearer sk-test")
        self.assertEqual([m["role"] for m in body["input"]], ["assistant", "user"])
        self.assertEqual(body["input"][0]["content"][0], {"type": "output_text", "text": "Hi, I'm your tutor."})
        self.assertTrue(body["input"][1]["content"][1]["image_url"].startswith("data:image/png;base64,"))
        self.assertEqual(body["text"], {"format": {"type": "json_object"}})
        self.assertIn("Be brief.", body["instructions"])
        self.assertIn("JSON", body["instructions"])
        self.assertNotIn("temperature", body)  # reasoning models refuse it
        self.assertEqual(out.text, '{"ok": true}')
        self.assertIsNone(out.function_calls)

    def test_forced_function_call_comes_back_as_google_function_calls(self):
        rec = Recorder((200, {"output": [{"type": "function_call", "name": "emit_plan", "arguments": '{"steps": ["a", "b"]}', "call_id": "c1"}]}))
        out = rec.client("openai").generate("gpt-6.2-sol", "Plan it", types.GenerateContentConfig(tools=TOOLS, tool_config=FORCED))
        body = rec.requests[0]["body"]
        self.assertEqual(body["tool_choice"], "required")
        tool = body["tools"][0]
        self.assertEqual((tool["type"], tool["name"]), ("function", "emit_plan"))
        self.assertEqual(tool["parameters"], {"type": "object", "required": ["steps"],
                                              "properties": {"steps": {"type": "array", "items": {"type": "string"}, "minItems": 2}}})
        self.assertEqual([(c.name, c.args) for c in out.function_calls], [("emit_plan", {"steps": ["a", "b"]})])
        self.assertEqual(out.candidates[0].content.parts[0].function_call.name, "emit_plan")
        self.assertIsNone(out.text)

    def test_web_search_only_on_request_and_citations_become_grounding_chunks(self):
        rec = Recorder((200, {"output": [{"type": "message", "content": [{"type": "output_text", "text": "{}", "annotations": [
            {"type": "url_citation", "url": "https://example.org/a", "title": "A"}]}]}]}))
        grounded = types.GenerateContentConfig(tools=[types.Tool(google_search=types.GoogleSearch())])
        out = rec.client("openai").generate("gpt-6.2-sol", "Check this", grounded, search=True)
        self.assertEqual(rec.requests[0]["body"]["tools"], [{"type": "web_search"}])
        chunk = out.candidates[0].grounding_metadata.grounding_chunks[0]
        self.assertEqual((chunk.web.uri, chunk.web.title), ("https://example.org/a", "A"))
        rec.client("openai").generate("gpt-6.2-sol", "Check this", grounded, search=False)
        self.assertNotIn("tools", rec.requests[1]["body"])


class AnthropicRequests(unittest.TestCase):
    def test_messages_start_with_the_student_and_carry_images_and_pdfs(self):
        rec = Recorder((200, {"content": [{"type": "text", "text": "Look at the axes."}], "stop_reason": "end_turn"}))
        contents = HISTORY + [types.Part.from_bytes(data=b"%PDF-1.7", mime_type="application/pdf"), "and this"]
        cfg = types.GenerateContentConfig(system_instruction="Be brief.", temperature=1.4)
        out = rec.client("anthropic", "sk-ant-k").generate("claude-sonnet-5-5", contents, cfg)
        req = rec.requests[0]
        self.assertEqual(req["url"], "https://api.anthropic.com/v1/messages")
        self.assertEqual(req["headers"]["x-api-key"], "sk-ant-k")
        body = req["body"]
        self.assertEqual([m["role"] for m in body["messages"]], ["user", "assistant", "user"])
        last = body["messages"][-1]["content"]
        self.assertEqual([b["type"] for b in last], ["text", "image", "document", "text"])
        self.assertEqual(last[1]["source"]["media_type"], "image/png")
        self.assertEqual((body["system"], body["temperature"]), ("Be brief.", 1.0))
        self.assertEqual(out.text, "Look at the axes.")

    def test_tools_forced_web_search_and_tool_use(self):
        rec = Recorder((200, {"content": [{"type": "tool_use", "id": "t1", "name": "emit_plan", "input": {"steps": ["x", "y"]}}]}))
        out = rec.client("anthropic", "sk-ant-k").generate("claude-sonnet-5-5", "Plan", types.GenerateContentConfig(tools=TOOLS, tool_config=FORCED))
        body = rec.requests[0]["body"]
        self.assertEqual(body["tool_choice"], {"type": "any"})
        self.assertEqual(body["tools"][0]["input_schema"]["properties"]["steps"]["minItems"], 2)
        self.assertEqual(out.function_calls[0].args, {"steps": ["x", "y"]})
        rec.client("anthropic", "sk-ant-k").generate("claude-sonnet-5-5", "Check", types.GenerateContentConfig(), search=True)
        self.assertEqual(rec.requests[1]["body"]["tools"][0]["type"], "web_search_20250305")
        self.assertNotIn("tool_choice", rec.requests[1]["body"])

    def test_errors_carry_the_status(self):
        rec = Recorder((429, {"type": "error", "error": {"type": "rate_limit_error", "message": "slow down"}}))
        with self.assertRaises(mp.ProviderError) as ctx:
            rec.client("anthropic", "sk-ant-k").generate("claude-sonnet-5-5", "Hi")
        self.assertEqual(ctx.exception.code, 429)
        self.assertIn("slow down", str(ctx.exception))
        self.assertNotIn("sk-ant-k", str(ctx.exception) + repr(rec.client("anthropic", "sk-ant-k")))


class ServerRouting(unittest.TestCase):
    """The .env key is Anthropic's: call_gemini falls back between models, cools them down and stops on a bad key."""

    def setUp(self):
        env = mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "sk-ant-env", "SCIEDU_PROVIDER": "anthropic"})
        env.start()
        self.addCleanup(env.stop)
        state = mock.patch.multiple(server, MODEL_COOLDOWN={}, GROUNDING_PAUSED_UNTIL=0.0, GEMINI_KEY_INVALID=False,
                                    _ENV_PROVIDER_CLIENTS={})
        state.start()
        self.addCleanup(state.stop)

    def use(self, rec):
        server._ENV_PROVIDER_CLIENTS["anthropic"] = ("sk-ant-env", rec.client("anthropic", "sk-ant-env"))

    def test_quota_falls_back_to_the_next_model_and_cools_the_first_down(self):
        rec = Recorder((429, {"error": {"message": "rate limited"}}), (200, {"content": [{"type": "text", "text": "ok"}]}))
        self.use(rec)
        out = server._real_call_gemini("Hello", role="lesson")
        self.assertEqual(out.text, "ok")
        first, second = (r["body"]["model"] for r in rec.requests)
        self.assertNotEqual(first, second)
        self.assertGreater(server.MODEL_COOLDOWN[first], 0)
        self.assertNotIn(second, server.MODEL_COOLDOWN)

    def test_a_rejected_key_stops_at_once_with_the_providers_name(self):
        rec = Recorder((401, {"error": {"message": "invalid x-api-key"}}))
        self.use(rec)
        with self.assertRaises(server.KeyRejected) as ctx:
            server._real_call_gemini("Hello", role="lesson")
        self.assertEqual(len(rec.requests), 1)
        self.assertTrue(server.GEMINI_KEY_INVALID)
        self.assertIn("Anthropic rejected", server.friendly_ai_error(ctx.exception))

    def test_status_names_the_provider(self):
        status = TestClient(server.app, base_url=LOCAL).get("/api/status").json()
        self.assertEqual((status["gemini_configured"], status["model_provider"]), (True, "anthropic"))


class AccountKeys(LocalAccountsCase):
    def test_an_account_can_save_an_openai_key_and_its_calls_go_to_openai(self):
        headers, uid = local_account("Provider student")
        c = TestClient(server.app, base_url=LOCAL)
        with mock.patch.object(userkeys, "check_key", return_value="ok"):
            r = c.put("/api/me/gemini-key", json={"key": "sk-proj-student-key", "mode": "fast"}, headers=headers)
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["provider"], "openai")
        self.assertEqual(c.get("/api/auth/me", headers=headers).json()["keyProvider"], "openai")
        h = userkeys.handle_for(uid)
        self.assertIsInstance(h.client, mp.ProviderClient)
        self.assertEqual(h.client.provider, "openai")

    def test_a_rejected_anthropic_key_names_anthropic(self):
        headers, _ = local_account("Provider student 2")
        with mock.patch.object(userkeys, "check_key", return_value="invalid"):
            r = TestClient(server.app, base_url=LOCAL).put("/api/me/gemini-key", json={"key": "sk-ant-wrong-key"}, headers=headers)
        self.assertEqual(r.status_code, 400)
        self.assertIn("Anthropic rejected this key", r.json()["detail"])


if __name__ == "__main__":
    unittest.main()
