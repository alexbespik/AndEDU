"""OpenAI (ChatGPT) and Anthropic (Claude) API keys behind the app's Gemini call interface.

server.call_gemini builds google-genai requests (contents, GenerateContentConfig with a system instruction, JSON
output, function tools, Google Search) and reads google-genai replies (.text, .function_calls, .candidates[0]).
ProviderClient.generate takes the same request, sends it to the OpenAI Responses API or the Anthropic Messages API
over plain HTTPS (httpx, no SDK), and answers with an object of the same shape, so no caller changes.

Which provider a key belongs to is read from the key itself: Anthropic keys start with "sk-ant-", OpenAI keys with
"sk-", anything else is a Gemini key. Standard library plus httpx only: the desktop bundle copies root *.py files.
"""
import base64
import json
import os
from types import SimpleNamespace
from typing import Any, Dict, List, Mapping, Optional

import httpx

PROVIDERS = ("gemini", "openai", "anthropic")
NAMES = {"gemini": "Google Gemini", "openai": "OpenAI (ChatGPT)", "anthropic": "Anthropic (Claude)"}
SHORT = {"gemini": "Google", "openai": "OpenAI", "anthropic": "Anthropic"}
ENV_KEYS = {"gemini": ("api_KEY", "GEMINI_API_KEY"), "openai": ("OPENAI_API_KEY",), "anthropic": ("ANTHROPIC_API_KEY",)}
OPENAI_URL = "https://api.openai.com/v1"
ANTHROPIC_URL = "https://api.anthropic.com/v1"
ANTHROPIC_VERSION = "2023-06-01"
ANTHROPIC_WEB_SEARCH = {"type": "web_search_20250305", "name": "web_search", "max_uses": 5}
MAX_OUTPUT_TOKENS = 16000
TIMEOUT = httpx.Timeout(300.0, connect=15.0)

# Current models as of December 2026; SCIEDU_OPENAI_MODELS / SCIEDU_ANTHROPIC_MODELS replace the list, and the role
# lists (SCIEDU_PLANNER_MODELS ...) may name models of any provider: each provider takes only its own.
DEFAULT_MODELS = {
    "openai": {"candidates": ["gpt-6.2-sol", "gpt-6.1-sol", "gpt-6.2-astra"], "planner": ["gpt-6.2-astra"]},
    "anthropic": {"candidates": ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"], "planner": ["claude-opus-5-5"]},
}


class ProviderError(Exception):
    """An API error with the HTTP status in `code` (None: no answer), like google.genai's ClientError."""

    def __init__(self, provider: str, code: Optional[int], message: str, retry_after: Optional[float] = None):
        super().__init__(f"{SHORT[provider]} API error {code if code is not None else '(no answer)'}: {message}")
        self.provider, self.code, self.message, self.retry_after = provider, code, message, retry_after


def provider_for_key(key: str) -> str:
    k = (key or "").strip()
    if k.startswith("sk-ant-"):
        return "anthropic"
    if k.startswith("sk-"):
        return "openai"
    return "gemini"


def provider_for_model(model: str) -> str:
    m = model.strip().lower()
    if m.startswith("claude"):
        return "anthropic"
    if m.startswith(("gpt", "chatgpt", "o1", "o3", "o4")):
        return "openai"
    return "gemini"


def _split(value: Optional[str]) -> List[str]:
    return [m.strip() for m in (value or "").split(",") if m.strip()]


def models_for(provider: str, role: Optional[str], env: Mapping[str, str] = os.environ) -> List[str]:
    """Models to try in order for a role: the role's own list (this provider's names only), then the provider list."""
    defaults = DEFAULT_MODELS[provider]
    own = _split(env.get(f"SCIEDU_{provider.upper()}_MODELS"))
    role_list = [m for m in _split(env.get(f"SCIEDU_{(role or '').upper()}_MODELS")) if provider_for_model(m) == provider] if role else []
    preferred = role_list or ([] if own else defaults.get(role or "", []))
    out: List[str] = []
    for m in preferred + (own or defaults["candidates"]):
        if m not in out:
            out.append(m)
    return out


def env_key(provider: str, env: Mapping[str, str] = os.environ) -> str:
    return next((env[k].strip() for k in ENV_KEYS[provider] if (env.get(k) or "").strip()), "")


def env_provider(env: Mapping[str, str] = os.environ) -> str:
    """The provider of the server-wide key: SCIEDU_PROVIDER when its key is set, else the first provider with a key."""
    chosen = (env.get("SCIEDU_PROVIDER") or "").strip().lower()
    if chosen in PROVIDERS and env_key(chosen, env):
        return chosen
    return next((p for p in PROVIDERS if env_key(p, env)), "gemini")


# ---- the google-genai request, read without importing google-genai ----
def _text_of(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    if getattr(value, "parts", None) is not None:
        return "\n".join(t for t in (_text_of(p) for p in value.parts) if t)
    if isinstance(value, (list, tuple)):
        return "\n".join(t for t in (_text_of(v) for v in value) if t)
    return getattr(value, "text", None) or ""


def _part(p: Any) -> Optional[Dict[str, Any]]:
    """{"text"} or {"mime", "data"} for one google-genai part (or plain string)."""
    if isinstance(p, str):
        return {"text": p} if p else None
    if getattr(p, "text", None):
        return {"text": p.text}
    blob = getattr(p, "inline_data", None)
    if blob is not None and getattr(blob, "data", None):
        return {"mime": blob.mime_type or "application/octet-stream", "data": blob.data}
    call = getattr(p, "function_call", None)
    if call is not None:
        return {"text": f"[called {call.name} with {json.dumps(dict(call.args or {}), ensure_ascii=False)}]"}
    result = getattr(p, "function_response", None)
    if result is not None:
        return {"text": f"[{result.name} returned {json.dumps(result.response, ensure_ascii=False, default=str)}]"}
    return None


def turns(contents: Any) -> List[Dict[str, Any]]:
    """[{role: user|assistant, parts: [...]}] with consecutive turns of one role merged."""
    items = contents if isinstance(contents, (list, tuple)) else [contents]
    out: List[Dict[str, Any]] = []
    loose: List[Dict[str, Any]] = []  # bare parts and strings form one user turn

    def add(role: str, parts: List[Dict[str, Any]]):
        if not parts:
            return
        if out and out[-1]["role"] == role:
            out[-1]["parts"].extend(parts)
        else:
            out.append({"role": role, "parts": list(parts)})

    for item in items:
        if getattr(item, "parts", None) is not None and hasattr(item, "role"):
            add("user", loose)
            loose = []
            add("assistant" if item.role == "model" else "user", [x for x in (_part(p) for p in item.parts) if x])
        else:
            x = _part(item)
            if x:
                loose.append(x)
    add("user", loose)
    return out


def _schema(s: Any) -> Dict[str, Any]:
    """A google-genai Schema (or its dict) as JSON Schema: lowercase types, camelCase limits."""
    if s is None:
        return {"type": "object", "properties": {}}
    d = s.model_dump(mode="json", exclude_none=True) if hasattr(s, "model_dump") else dict(s)

    def conv(node: Any) -> Any:
        if not isinstance(node, dict):
            return node
        out: Dict[str, Any] = {}
        for k, v in node.items():
            if k == "type":
                out["type"] = str(v).lower()
            elif k == "properties":
                out["properties"] = {name: conv(sub) for name, sub in v.items()}
            elif k == "items":
                out["items"] = conv(v)
            elif k in ("any_of", "anyOf"):
                out["anyOf"] = [conv(x) for x in v]
            elif k in ("description", "enum", "required", "minimum", "maximum", "format"):
                out[k] = v
            elif k in ("min_items", "max_items", "min_length", "max_length", "min_properties", "max_properties"):
                head, *rest = k.split("_")
                out[head + "".join(w.capitalize() for w in rest)] = int(v)
        if out.get("type") == "object":
            out.setdefault("properties", {})
        return out

    return conv(d)


def _functions(config: Any) -> List[Dict[str, Any]]:
    out = []
    for tool in getattr(config, "tools", None) or []:
        for fd in getattr(tool, "function_declarations", None) or []:
            schema = getattr(fd, "parameters_json_schema", None)
            out.append({"name": fd.name, "description": fd.description or "",
                        "parameters": schema if isinstance(schema, dict) else _schema(fd.parameters)})
    return out


def wants_search(config: Any) -> bool:
    return any(getattr(t, "google_search", None) is not None for t in (getattr(config, "tools", None) or []))


def _forced(config: Any) -> bool:
    mode = getattr(getattr(getattr(config, "tool_config", None), "function_calling_config", None), "mode", None)
    return mode is not None and any(w in str(mode).upper() for w in ("ANY", "REQUIRED"))


def _json_mode(config: Any) -> bool:
    return getattr(config, "response_mime_type", None) == "application/json"


JSON_NOTE = "Answer with one valid JSON value only: no Markdown fences and no text before or after it."


def _system(config: Any) -> str:
    system = _text_of(getattr(config, "system_instruction", None)).strip()
    if _json_mode(config):
        system = f"{system}\n\n{JSON_NOTE}".strip()
    return system


def _data_url(part: Dict[str, Any]) -> str:
    return f"data:{part['mime']};base64,{base64.b64encode(part['data']).decode()}"


# ---- the reply, in google-genai's shape ----
def reply(text: str, calls: List[Dict[str, Any]], sources: List[Dict[str, str]], finish: str = "STOP") -> SimpleNamespace:
    fcalls = [SimpleNamespace(name=c["name"], args=c["args"], id=c.get("id")) for c in calls]
    parts = ([SimpleNamespace(text=text, function_call=None)] if text else []) + \
            [SimpleNamespace(text=None, function_call=c) for c in fcalls]
    meta = SimpleNamespace(grounding_chunks=[SimpleNamespace(web=SimpleNamespace(uri=s["uri"], title=s.get("title") or ""))
                                             for s in sources]) if sources else None
    candidate = SimpleNamespace(content=SimpleNamespace(role="model", parts=parts), grounding_metadata=meta, finish_reason=finish)
    return SimpleNamespace(text=text or None, function_calls=fcalls or None, candidates=[candidate])


def _args(raw: Any) -> Dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    try:
        value = json.loads(raw or "{}")
    except (TypeError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


class ProviderClient:
    """One API key of OpenAI or Anthropic. `transport` lets tests answer without a network."""

    def __init__(self, provider: str, key: str, transport: Optional[httpx.BaseTransport] = None):
        if provider not in DEFAULT_MODELS:
            raise ValueError(f"unknown provider {provider!r}")
        self.provider, self._key, self._transport = provider, key, transport

    def __repr__(self):  # never the key
        return f"ProviderClient({self.provider!r})"

    def _post(self, url: str, headers: Dict[str, str], body: Dict[str, Any]) -> Dict[str, Any]:
        try:
            with httpx.Client(timeout=TIMEOUT, transport=self._transport) as http:
                r = http.post(url, headers=headers, json=body)
        except httpx.HTTPError as e:
            raise ProviderError(self.provider, None, type(e).__name__) from e
        try:
            data = r.json()
        except ValueError:
            data = {}
        if r.status_code != 200:
            err = data.get("error") if isinstance(data, dict) else None
            message = (err.get("message") if isinstance(err, dict) else None) or r.text[:300] or r.reason_phrase
            retry = r.headers.get("retry-after")
            raise ProviderError(self.provider, r.status_code, str(message),
                                float(retry) if retry and retry.replace(".", "", 1).isdigit() else None)
        return data

    def generate(self, model: str, contents: Any, config: Any = None, search: bool = False) -> SimpleNamespace:
        """One model call. `search`: let the model search the web (the provider's own tool), for grounded checks."""
        conversation = turns(contents)
        if self.provider == "openai":
            return self._openai(model, conversation, config, search)
        return self._anthropic(model, conversation, config, search)

    # -- OpenAI Responses API --
    def _openai(self, model: str, conversation, config, search: bool) -> SimpleNamespace:
        def block(role: str, p: Dict[str, Any]) -> Dict[str, Any]:
            if "text" in p:
                return {"type": "output_text" if role == "assistant" else "input_text", "text": p["text"]}
            if p["mime"].startswith("image/"):
                return {"type": "input_image", "image_url": _data_url(p)}
            ext = p["mime"].split("/")[-1].split(";")[0] or "bin"
            return {"type": "input_file", "filename": f"upload.{ext}", "file_data": _data_url(p)}

        body: Dict[str, Any] = {
            "model": model, "max_output_tokens": MAX_OUTPUT_TOKENS, "store": False,
            "input": [{"role": t["role"], "content": [block(t["role"], p) for p in t["parts"]]} for t in conversation],
        }
        system = _system(config)
        if system:
            body["instructions"] = system
        if _json_mode(config):
            body["text"] = {"format": {"type": "json_object"}}
        tools: List[Dict[str, Any]] = [{"type": "function", "name": f["name"], "description": f["description"],
                                        "parameters": f["parameters"], "strict": False} for f in _functions(config)]
        if search:
            tools.append({"type": "web_search"})
        if tools:
            body["tools"] = tools
            if _forced(config):
                body["tool_choice"] = "required"
        data = self._post(f"{OPENAI_URL}/responses", {"Authorization": f"Bearer {self._key}"}, body)
        texts, calls, sources = [], [], []
        for item in data.get("output") or []:
            if item.get("type") == "message":
                for c in item.get("content") or []:
                    if c.get("type") == "output_text":
                        texts.append(c.get("text") or "")
                        sources += [{"uri": a["url"], "title": a.get("title") or ""} for a in c.get("annotations") or []
                                    if a.get("type") == "url_citation" and a.get("url")]
            elif item.get("type") == "function_call":
                calls.append({"name": item.get("name"), "args": _args(item.get("arguments")), "id": item.get("call_id")})
        finish = "MAX_TOKENS" if (data.get("incomplete_details") or {}).get("reason") == "max_output_tokens" else "STOP"
        return reply("".join(texts), calls, sources, finish)

    # -- Anthropic Messages API --
    def _anthropic(self, model: str, conversation, config, search: bool) -> SimpleNamespace:
        def block(p: Dict[str, Any]) -> Dict[str, Any]:
            if "text" in p:
                return {"type": "text", "text": p["text"]}
            data = base64.b64encode(p["data"]).decode()
            if p["mime"] in ("image/png", "image/jpeg", "image/gif", "image/webp"):
                return {"type": "image", "source": {"type": "base64", "media_type": p["mime"], "data": data}}
            if p["mime"] == "application/pdf":
                return {"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": data}}
            return {"type": "text", "text": f"[an attachment of type {p['mime']} this model cannot read]"}

        messages = [{"role": t["role"], "content": [block(p) for p in t["parts"]]} for t in conversation]
        if not messages or messages[0]["role"] != "user":  # the API starts with the student's turn
            messages.insert(0, {"role": "user", "content": [{"type": "text", "text": "(The conversation so far.)"}]})
        body: Dict[str, Any] = {"model": model, "max_tokens": MAX_OUTPUT_TOKENS, "messages": messages}
        system = _system(config)
        if system:
            body["system"] = system
        temperature = getattr(config, "temperature", None)
        if isinstance(temperature, (int, float)):
            body["temperature"] = max(0.0, min(1.0, float(temperature)))
        tools: List[Dict[str, Any]] = [{"name": f["name"], "description": f["description"], "input_schema": f["parameters"]}
                                       for f in _functions(config)]
        if search:
            tools.append(dict(ANTHROPIC_WEB_SEARCH))
        if tools:
            body["tools"] = tools
            if _forced(config) and _functions(config):
                body["tool_choice"] = {"type": "any"}
        data = self._post(f"{ANTHROPIC_URL}/messages",
                          {"x-api-key": self._key, "anthropic-version": ANTHROPIC_VERSION}, body)
        texts, calls, sources = [], [], []
        for c in data.get("content") or []:
            if c.get("type") == "text":
                texts.append(c.get("text") or "")
                sources += [{"uri": x["url"], "title": x.get("title") or ""} for x in c.get("citations") or []
                            if x.get("url")]
            elif c.get("type") == "tool_use":
                calls.append({"name": c.get("name"), "args": _args(c.get("input")), "id": c.get("id")})
        finish = "MAX_TOKENS" if data.get("stop_reason") == "max_tokens" else "STOP"
        return reply("".join(texts), calls, sources, finish)


def check_key(provider: str, key: str, transport: Optional[httpx.BaseTransport] = None) -> str:
    """'ok', 'invalid' or 'unverified' (offline, quota, anything unclear), from one list-models request (8 s)."""
    if provider == "openai":
        url, headers = f"{OPENAI_URL}/models", {"Authorization": f"Bearer {key}"}
    else:
        url, headers = f"{ANTHROPIC_URL}/models", {"x-api-key": key, "anthropic-version": ANTHROPIC_VERSION}
    try:
        with httpx.Client(timeout=8.0, transport=transport) as http:
            r = http.get(url, headers=headers)
    except httpx.HTTPError:
        return "unverified"
    if r.status_code == 200:
        return "ok"
    return "invalid" if r.status_code == 401 else "unverified"  # 403: a restricted key that may still generate
