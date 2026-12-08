# APISwitch for DeepSeek Harness

APISwitch for DeepSeek Harness is a plugin-focused fork of
[APISwitch](https://github.com/BXXCAXCA/apiswitch). It runs a **native, multi-provider model
router inside DeepSeek Harness**: the harness talks to one provider id, and which real provider or
model answers is decided on the plugin side. Switching a provider never touches a workspace, a
`.env`, or the harness configuration.

Version: `1.0.0`

## Why

Harness stores a provider, an endpoint and a credential per model. When a provider changes, every
workspace that names that provider has to change with it. APISwitch removes that coupling:

- One stable route id, `apiswitch`, forever.
- Any number of upstream providers (DeepSeek, GLM, Qwen, ModelScope, any OpenAI-compatible API).
- Unified model ids such as `deepseek-v4-pro` that fan out to an ordered candidate list with
  failover, cooldown and round-robin.
- Everything is configured in Harness itself: **设置 → APISwitch**.

Scope: provider and model switching only. No protocol conversion beyond the OpenAI Chat
Completions wire format, and no image-capability supplementation — image blocks on this route are
replaced with a short text placeholder.

## Install

The repository ships a DSH bundle in `dsh-plugin/` (package `apiswitch-deepseek-harness-dsh`).

```powershell
dsh plugin --profile desktop add .\dsh-plugin
dsh --profile desktop --dump-config | Select-String apiswitch
```

Restart Harness and open **设置 → APISwitch** (also listed under **插件 → APISwitch**). The row
inserted by the bundle is:

```yaml
- insert:
    - id: apiswitch-deepseek-harness
      name: apiswitch-deepseek-harness-dsh
```

Optional row config:

```yaml
      config:
        home: 'C:\custom\data\directory'   # default: APISWITCH_HOME, else $DSH_HOME/apiswitch
        providerId: apiswitch                  # route id shown in Harness
        gatewayPort: 0                         # 0 = any free loopback port
```

Remove it with `dsh plugin --profile desktop remove apiswitch-deepseek-harness-dsh`.

## Configure

The panel has three tabs. Everything is stored in one JSON document and applied to the next model
call; no restart is needed.

1. **供应商 (Providers)** — add an upstream: id, label, base URL, API key (or an environment
   variable name), extra headers, timeout, and the models it serves. **探测 (probe)** and
   **获取模型 (discover)** read the endpoint's `/v1/models` so model rows can be added by clicking.
2. **统一模型 (Unified models)** — create the model id Harness will see, then chain candidates
   `provider/model` in priority order. Strategy is `priority` (fail over down the list) or
   `round-robin` (rotate the starting point). With no unified model defined the route still works
   as a passthrough catalog named `<provider>/<model>`.
3. **日志 (Logs)** — one record per call: model, chosen provider, upstream model, latency, tokens,
   and the error when it failed.

Until a provider is saved the picker only shows `apiswitch` with no models, which is expected.

## How switching works

1. Pick `apiswitch` (or a unified model id) in Harness as usual.
2. Harness sends the request to the plugin's adapter — in-process, no network hop.
3. The engine plans attempts from the unified model's candidate list, skips cooling candidates,
   and streams the first one that answers.
4. A retryable failure before the first token moves to the next candidate. A failure after the
   first token is surfaced instead of silently retried, so the user never sees a spliced answer.

Retry classification, token accounting (`inputTokens` excludes cached prompt tokens), tool calls,
reasoning blocks and finish reasons are translated to the harness vocabulary in
`dsh-plugin/lib/native/`. The contract is documented with path/line references in
[docs/native-adapter-spec.md](docs/native-adapter-spec.md).

## Optional: use the route outside Harness

The host half also serves a loopback-only OpenAI-compatible endpoint, so scripts and other tools can
use the same routing. It is on by default on a free port (reported by the panel as the base URL).

```dotenv
DEEPSEEK_BASE_URL=http://127.0.0.1:<port>/v1
DEEPSEEK_API_KEY=<gateway token, if one is configured>
```

`GET /v1/models` lists the unified catalog, `POST /v1/chat/completions` accepts streaming and
non-streaming requests, and `GET /health` answers without credentials. Set a token in the panel's
settings if other local users must not call it; an empty token means "loopback callers only".

## Where state lives

| What | Where |
| --- | --- |
| Configuration | `$APISWITCH_HOME/config.json` (mode 0600), else `$DSH_HOME/apiswitch/config.json`, else `%LOCALAPPDATA%\APISwitchDeepSeekHarness\native\config.json` |
| Request log | `requests.jsonl` next to it |
| Secrets | only in `config.json`; the browser API returns `hasApiKey` / `hasHeaders` instead of values |

Deleting `config.json` resets the plugin to an empty default the next time Harness starts.

## Host API

Registered with `ctx.webServer.register` (same-origin only; mutating routes require a JSON body):

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/apiswitch/state` | config (redacted), catalog, routing health, totals, endpoint info |
| PUT | `/api/apiswitch/config` | replace the configuration (empty `apiKey`/`headers` keep the saved values) |
| GET | `/api/apiswitch/logs?limit=200` | recent call records, newest first, plus a summary |
| POST | `/api/apiswitch/discover` | `{ providerId }` → models served by a saved provider |
| POST | `/api/apiswitch/probe` | `{ provider }` → models served by an unsaved draft |

## Legacy: the Python gateway

Earlier releases shipped a FastAPI gateway (`backend/`), a Vue console (`frontend/`) and the
PowerShell lifecycle scripts (`scripts/start-plugin.ps1`, `connect-harness.ps1`,
`stop-plugin.ps1`). They remain in the repository for the standalone desktop build, but **the DSH
bundle no longer uses them**: version 1.0.0 has no Python dependency, no sidecar process, and no
workspace `.env` rewriting. Do not run both paths against the same data directory.

## Development

```bash
cd dsh-plugin
node --test          # 60+ tests: adapter contract, engine failover, gateway, host routes, panel
```

Legacy checks (only needed when touching the Python console):

```powershell
python -m pytest backend/tests -q
python -m ruff check backend --select F,E9
Set-Location frontend; npm ci; npm run test; npm run build
```

Compatibility: `engines.dsh >=0.2.2-rc.1 <0.3.0-0`, verified against Harness `0.2.2-rc.5`.
The bundle keeps the endpoint on `127.0.0.1` and never prints provider keys.
