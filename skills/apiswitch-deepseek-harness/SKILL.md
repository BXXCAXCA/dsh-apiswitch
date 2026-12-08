---
name: apiswitch-deepseek-harness
description: Configure APISwitch inside DeepSeek Harness so many upstream providers and models sit behind one stable provider id, switch or fail over providers without touching workspaces, and inspect routing health and call logs. Use when the user asks to run Harness through APISwitch, combine several model providers, rename or fail over Harness models, diagnose why a Harness model call failed, or install the APISwitch Harness bundle.
---

# APISwitch for DeepSeek Harness

APISwitch is a native DeepSeek Harness bundle. It registers one model route (`apiswitch`) and
decides, inside the harness process, which real provider and model answers. Switching a provider is
a configuration change in the panel — never a workspace edit, never a harness restart. There is no
Python process and no sidecar; the optional loopback OpenAI endpoint is served by the same host half.

Scope: provider/model switching only. There is no protocol conversion beyond OpenAI Chat
Completions, and no image supplementation (image blocks become a text placeholder).

## Install or upgrade

```bash
dsh plugin --profile <profile> add ./dsh-plugin
dsh --profile <profile> --dump-config | grep -A3 apiswitch
```

Restart the harness afterwards; the panel appears at **设置 → APISwitch** and **插件 → APISwitch**.
Remove with `dsh plugin --profile <profile> remove apiswitch-deepseek-harness-dsh`. The native
bundle needs no checkout on disk; use the row's `config.home` only when the data directory must
live somewhere other than the default.

## Where state lives

`$APISWITCH_HOME/config.json` (or `$APISWITCH_DATA_DIR`), else `$DSH_HOME/apiswitch/config.json`,
else `%LOCALAPPDATA%\APISwitchDeepSeekHarness\native\config.json`; the call log is
`requests.jsonl` beside it. Never print an API key: the browser API only exposes `hasApiKey`.

## Configure

In the panel:

1. **供应商** — id, label, base URL, API key or `apiKeyEnv`, extra headers, timeout, models.
   **获取模型** reads the endpoint's `/v1/models`; **探测** does the same for an unsaved draft.
2. **统一模型** — the model id Harness sees, plus ordered `provider/model` candidates, strategy
   `priority` (failover) or `round-robin`, optional context window and max output tokens.
3. **日志** — model, chosen provider, upstream model, latency, tokens, error.

With no unified model the route still lists every enabled upstream model as `<provider>/<model>`.

## Inspect routing

Routes are exact paths on the harness web server; reads need no body, writes require JSON and a
same-origin request (a loopback `curl` without browser headers is accepted):

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/apiswitch/state` | configuration (redacted), catalog, cooldown/failure health, totals, endpoint |
| PUT | `/api/apiswitch/config` | replace the configuration; empty `apiKey`/`headers` keep saved values |
| GET | `/api/apiswitch/logs?limit=200` | recent calls, newest first, plus a summary |
| POST | `/api/apiswitch/discover` | `{ providerId }` → that provider's models |
| POST | `/api/apiswitch/probe` | `{ provider }` → models of an unsaved draft |

A degraded upstream shows as a cooling candidate in `health` with its failure count and remaining
cooldown. A model call failing in Harness with `AUTH`, `RATE_LIMIT`, `TIMEOUT` or `TRANSPORT`
points at the candidate that answered last — check `/api/apiswitch/logs` first.

## Loopback endpoint

When `gateway.enabled` is true the host binds `127.0.0.1` and serves `/health`,
`/v1/models` and `/v1/chat/completions`; with `gateway.token` set, `/v1` requires
`Authorization: Bearer <token>`. This is optional: Harness reaches the same routing in-process.

## Legacy Python gateway

`backend/`, `frontend/` and `scripts/*.ps1` belong to the standalone desktop gateway from earlier
releases. A bundle installation must not start them; they are not used by version 1.0.0.

## Safety

- Keep every listener on `127.0.0.1`.
- Never reveal provider keys, headers, or `gateway.token` in chat or logs.
- Do not change provider credentials or delete the data directory unless the user asks.
- Failover is decided before the first token; do not promise mid-answer recovery.
