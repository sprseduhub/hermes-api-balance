"""API Balance: dashboard backend.

Shows the live credit balance of the provider that serves the model you are
chatting with, plus what was used today. Provider keys are read only through
Hermes's own secret route (agent.secret_scope.get_secret) and never leave the
server. Readings are kept in this plugin's own data folder.

Add a provider: write an async fetch(key) -> dict and add it to PROVIDERS.
"""
from __future__ import annotations

import asyncio
import json
import os
import time
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter

try:
    from zoneinfo import ZoneInfo
except Exception:  # pragma: no cover
    ZoneInfo = None  # type: ignore

NAME = "api-balance"
router = APIRouter()

DEFAULT_SETTINGS = {
    "timezone": "",          # IANA zone for when "used today" resets; empty = server local time
    "low_balance_usd": 1.0,  # show "Low soon" below this balance
    "low_percent": 20,       # ...or below this % of the highest balance seen (last top-up)
    "cache_seconds": 60,     # shortest gap between calls to a provider
    "default_provider": "",  # force one provider id (venice, openrouter, deepseek); empty = detect
}


# ------------------------------------------------------------ hermes glue
def _config() -> dict:
    try:
        from hermes_cli.config import load_config_readonly  # type: ignore

        return load_config_readonly() or {}
    except Exception:
        return {}


def _settings(cfg: dict) -> dict:
    s = dict(DEFAULT_SETTINGS)
    try:
        user = ((cfg.get("plugins") or {}).get("entries") or {}).get(NAME, {}).get("settings") or {}
        for k, v in user.items():
            if k in s and v not in (None, ""):
                s[k] = v
    except Exception:
        pass
    for k in ("low_balance_usd",):
        s[k] = float(s[k])
    for k in ("low_percent", "cache_seconds"):
        s[k] = int(s[k])
    return s


def _secret(name: str) -> str | None:
    try:
        from agent.secret_scope import get_secret  # type: ignore

        v = get_secret(name)
        return str(v).strip() if v else None
    except Exception:
        return None


def _data_dir() -> Path:
    try:
        from plugins.plugin_storage import plugin_data_dir  # type: ignore

        return Path(plugin_data_dir(NAME))
    except Exception:
        home = Path(os.environ.get("HERMES_HOME") or (Path.home() / ".hermes"))
        return home / "plugin-data" / NAME


def _read_json(p: Path):
    try:
        return json.loads(p.read_text())
    except Exception:
        return None


# ------------------------------------------------------------------- http
async def _get_json(url: str, key: str) -> dict:
    headers = {"Authorization": f"Bearer {key}", "Accept": "application/json"}
    try:
        import httpx

        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.get(url, headers=headers)
            if r.status_code != 200:
                raise RuntimeError(f"HTTP {r.status_code}")
            return r.json()
    except ImportError:
        import urllib.request

        def _do():
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=15) as resp:
                return json.loads(resp.read().decode())

        return await asyncio.to_thread(_do)


# -------------------------------------------------------------- providers
async def fetch_venice(key: str) -> dict:
    data = (await _get_json("https://api.venice.ai/api/v1/api_keys/rate_limits", key)).get("data") or {}
    b = data.get("balances") or {}
    usd, bundled, diem = (float(b.get(x) or 0) for x in ("USD", "BUNDLED_CREDITS", "DIEM"))
    return {"balance": round(usd + bundled, 6), "currency": "USD", "extra": {"diem": diem}}


async def fetch_openrouter(key: str) -> dict:
    out: dict = {"currency": "USD", "extra": {}}
    try:
        c = (await _get_json("https://openrouter.ai/api/v1/credits", key)).get("data") or {}
        out["balance"] = round(float(c.get("total_credits") or 0) - float(c.get("total_usage") or 0), 6)
    except Exception:
        pass
    try:
        k = (await _get_json("https://openrouter.ai/api/v1/key", key)).get("data") or {}
        if k.get("usage_daily") is not None:
            out["used_today_provider"] = float(k["usage_daily"])
        if k.get("limit_remaining") is not None:
            out["extra"]["key_limit_left"] = float(k["limit_remaining"])
        out["extra"]["free_tier"] = bool(k.get("is_free_tier"))
        if "balance" not in out and k.get("limit_remaining") is not None:
            out["balance"] = float(k["limit_remaining"])
    except Exception:
        pass
    if "balance" not in out:
        raise RuntimeError("OpenRouter did not return a balance")
    return out


async def fetch_deepseek(key: str) -> dict:
    d = await _get_json("https://api.deepseek.com/user/balance", key)
    infos = d.get("balance_infos") or []
    pick = next((i for i in infos if i.get("currency") == "USD"), infos[0] if infos else {})
    return {"balance": float(pick.get("total_balance") or 0), "currency": pick.get("currency") or "USD", "extra": {}}


# id -> (label, secret name, fetch, where to get a key)
PROVIDERS = {
    "venice": ("Venice", "VENICE_API_KEY", fetch_venice, "venice.ai/settings/api"),
    "openrouter": ("OpenRouter", "OPENROUTER_API_KEY", fetch_openrouter, "openrouter.ai/settings/keys"),
    "deepseek": ("DeepSeek", "DEEPSEEK_API_KEY", fetch_deepseek, "platform.deepseek.com/api_keys"),
}
LABELS = {"gemini": "Google Gemini", "nous": "Nous Portal", "nous-api": "Nous Portal", "anthropic": "Anthropic",
          "openai": "OpenAI", "openai-codex": "OpenAI Codex", "zai": "Z.ai"}


def _detect(cfg: dict, settings: dict, model: str) -> tuple[str, str]:
    """Which provider serves *model*. Returns (provider_id, model)."""
    m = cfg.get("model") or {}
    if isinstance(m, str):
        m = {"default": m}
    cfg_p = str(m.get("provider") or "").lower()
    base_url = str(m.get("base_url") or "")
    default = str(m.get("default") or m.get("model") or "")
    if cfg_p in ("", "auto", "custom"):
        for pid, host in (("venice", "venice.ai"), ("openrouter", "openrouter.ai"), ("deepseek", "deepseek.com")):
            if host in base_url:
                cfg_p = pid
    forced = str(settings.get("default_provider") or "").lower()
    model = (model or default).strip()
    if forced:
        return forced, model
    if not model or model == default:
        return cfg_p or "unknown", model
    if "/" in model and cfg_p not in ("venice",):
        return "openrouter", model
    return cfg_p or "unknown", model


# ------------------------------------------------------------------ state
_cache: dict = {}
_lock = asyncio.Lock()


def _today(tz: str) -> str:
    try:
        if tz and ZoneInfo:
            return datetime.now(ZoneInfo(tz)).strftime("%Y-%m-%d")
    except Exception:
        pass
    return time.strftime("%Y-%m-%d")


def _track(pid: str, bal: float, settings: dict) -> dict:
    """Used today and % left from saved readings. Top-ups don't count as usage."""
    d = _data_dir()
    f = d / "state.json"
    state = _read_json(f) or {}
    day = _today(settings["timezone"])
    s = state.get(pid) or {}
    last = s.get("last")
    if last is not None and bal > last + 0.005:
        s["peak"] = bal
        s["day_start"] = (s.get("day_start") or last) + (bal - last)
    if s.get("day") != day or s.get("day_start") is None:
        s["day"], s["day_start"] = day, bal
    s["peak"] = max(s.get("peak") or 0, bal)
    s["last"], s["last_ts"] = bal, time.time()
    state[pid] = s
    try:
        d.mkdir(parents=True, exist_ok=True)
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, indent=1))
        tmp.replace(f)
    except Exception:
        pass
    pct = 100.0 if s["peak"] <= 0 else max(0.0, min(100.0, bal / s["peak"] * 100))
    return {"used_today": round(max(0.0, s["day_start"] - bal), 4), "percent_left": round(pct, 1)}


async def _provider_card(pid: str, model: str, settings: dict, force: bool) -> dict:
    label = PROVIDERS[pid][0] if pid in PROVIDERS else LABELS.get(pid, pid.title() if pid != "unknown" else "Unknown")
    item = {"id": pid, "label": label, "model": model}
    if pid not in PROVIDERS:
        item.update({"ok": False, "supported": False,
                     "message": f"{label} doesn't share a balance through its API."})
        return item
    secret_name = PROVIDERS[pid][1]
    key = _secret(secret_name)
    if not key:
        item.update({"ok": False, "supported": True, "needs_key": True, "key_name": secret_name,
                     "key_hint": PROVIDERS[pid][3]})
        return item
    hit = _cache.get(pid)
    if hit and not force and time.time() - hit[0] < settings["cache_seconds"]:
        return {**hit[1], "model": model}
    try:
        r = await PROVIDERS[pid][2](key)
        item.update(r)
        item.update(_track(pid, r["balance"], settings))
        if r.get("used_today_provider") is not None:
            item["used_today"] = round(r["used_today_provider"], 4)
        item.update({"ok": True, "supported": True})
        item["low"] = r["balance"] < settings["low_balance_usd"] or item["percent_left"] < settings["low_percent"]
    except Exception as e:  # never leak the key
        msg = str(e)[:120]
        item.update({"ok": False, "supported": True, "error": msg, "key_name": secret_name,
                     "key_hint": PROVIDERS[pid][3]})
        last = ((_read_json(_data_dir() / "state.json") or {}).get(pid) or {}).get("last")
        if last is not None:
            item.update({"balance": last, "currency": "USD", "stale": True})
    _cache[pid] = (time.time(), item)
    return item


@router.get("/balance")
async def balance(refresh: int = 0, model: str = "", provider: str = ""):
    cfg = _config()
    settings = _settings(cfg)
    async with _lock:
        pid, mdl = (provider.lower(), model) if provider else _detect(cfg, settings, model)
        card = await _provider_card(pid, mdl, settings, bool(refresh))
    return {"providers": [card], "current": pid, "updated_at": time.time()}
