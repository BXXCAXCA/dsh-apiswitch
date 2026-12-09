# APISwitch for DeepSeek Harness (plugin)

A native DSH bundle. It registers the provider route `apiswitch`, serves its
configuration panel inside Harness settings, and keeps provider/model switching
behind one stable id. No Python, no sidecar process, no workspace `.env`.

## What it registers

| Kind | Entry | Does |
| --- | --- | --- |
| Host half | `lib/index.js` + `lib/native/*` | `ctx.llm.registerAdapter(['apiswitch'], …)`, the `/api/apiswitch/*` routes, and the optional loopback OpenAI endpoint |
| Browser half | `lib/client.js` | **设置 → APISwitch** and **插件 → APISwitch** (React panel, no iframe) |
| Bundle patch | `cordis.patch.yml` | inserts the row `apiswitch-deepseek-harness` |

## Requirements

- DeepSeek Harness `>=0.2.2-rc.1 <0.3.0-0` (see `engines.dsh`), verified with `0.2.2-rc.5`
- Node.js `>=20` — the harness runtime already provides it
- Nothing else: no Python, no PowerShell, no build step for consumers

## Install

```bash
dsh plugin --profile <profile> add ./dsh-plugin
# or from a tarball
npm pack ./dsh-plugin
dsh plugin --profile <profile> add ./apiswitch-deepseek-harness-dsh-1.0.0.tgz
```

Verify the layer without launching the GUI:

```bash
dsh --profile <profile> --dump-config | grep -A3 apiswitch
# == apiswitch-deepseek-harness-dsh
# - id: apiswitch-deepseek-harness
#   name: apiswitch-deepseek-harness-dsh
```

Remove it again with `dsh plugin --profile <profile> remove apiswitch-deepseek-harness-dsh`.

A git install (`github:BXXCAXCA/apiswitch-deepseek-harness`) runs `prepare` builds, which pnpm 10
blocks until the profile allows them; the tarball avoids that.

## Configure

In the providers tab, choose **Import DSH providers and models** to add models
from currently registered DSH providers. Imported entries refer to the original
DSH provider; DSH continues to manage credentials and make the upstream call.
Import again to add newly available models without overwriting existing entries.
Create a unified model and order its candidates to enable failover. Imported DSH
providers work through the DSH model adapter, not the optional loopback endpoint.

The bundle row accepts three optional fields:

```yaml
- insert:
    - id: apiswitch-deepseek-harness
      name: apiswitch-deepseek-harness-dsh
      config:
        home: 'C:\custom\data\directory'  # APISWITCH_HOME / $DSH_HOME/apiswitch / %LOCALAPPDATA%\APISwitchDeepSeekHarness\native
        providerId: apiswitch                # route id shown to Harness; pinned for the plugin's life
        gatewayPort: 0                       # 0 = pick a free loopback port
```

Everything else is edited in the panel and stored in `<home>/config.json` (mode 0600) with one
append-only `requests.jsonl` next to it.

## How switching works

1. The harness model picker lists the unified models (or, before any is declared, every enabled
   upstream model as `provider/model`).
2. The adapter forwards a request to the engine in-process.
3. The engine orders candidates by priority (or rotates for `round-robin`), skips candidates in
   cooldown, and streams the first one that answers.
4. A retryable failure before the first token fails over to the next candidate; anything after the
   first token is surfaced, never spliced.

Failures travel in-band as harness `finish` chunks with a harness failure code, so Harness reports
`AUTH`, `RATE_LIMIT`, `TIMEOUT`, `TRANSPORT` and friends instead of a generic error.

## Host API

Exact-path routes on the harness web server; mutating routes require a JSON body and a same-origin
request:

| Method | Path | Body / query |
| --- | --- | --- |
| GET | `/api/apiswitch/state` | – |
| PUT | `/api/apiswitch/config` | full configuration document |
| GET | `/api/apiswitch/logs` | `?limit=200` |
| POST | `/api/apiswitch/discover` | `{ providerId }` |
| POST | `/api/apiswitch/probe` | `{ provider: { id, baseUrl, apiKey, … } }` |

The browser API never returns an API key or provider headers; it returns `hasApiKey` and
`hasHeaders`. A PUT that leaves `apiKey` or `headers` empty keeps the saved value, so the panel can
send a redacted document back safely.

## Loopback endpoint

When `gateway.enabled` is true (default) the host half binds `127.0.0.1` on
`gateway.port` (0 picks a free port) and serves:

- `GET /health` → `{ status: 'ok', service: 'apiswitch', version }`
- `GET /v1/models` → the unified catalog
- `POST /v1/chat/completions` → SSE or a single JSON body

Set `gateway.token` in the panel to require `Authorization: Bearer <token>` for the `/v1` routes.

## Develop

The **APISwitch routed usage** and **Original provider usage** pages show routed
usage by the final upstream provider, and original usage combining DSH's other routes with APISwitch usage
attributed to the underlying provider. APISwitch usage is a subset of original
provider usage, not an additional total to add. The original-provider view needs
the local snapshot from dsh-profile-stats, which must be installed and enabled.
APISwitch figures are limited to retained request logs and recorded usage; old
or unattributed usage cannot be reliably mapped back to a provider. See
`THIRD_PARTY_NOTICES.md` for the dsh-profile-stats-derived client code license.

The **Failover statistics** tab summarizes APISwitch's retained request logs for today,
this week, this month, all retained records, or a fixed start and end date. The
selected range is stored on the current device and is shared by the settings and
sidebar entry when reopened. It separates retries from switches
between candidates and reports request counts, candidate attempts, failures and
recorded tokens by final provider and unified model. Older rotated-out logs are
not included; older records may lack attempt details or usage. This is not a
summary of every DSH session or a billing estimate.
Both usage pages share the saved date range and chart the most recent 30 dates
with recorded usage within that range. They also show a 12-week usage calendar,
token composition, cache-read share and model/provider distributions. Calendar
cells without recorded usage are marked as unrecorded rather than zero.

```bash
npm test              # node --test: manifest, client, host, adapter, engine, gateway
```

- `lib/native/wire.js` — harness messages → Chat Completions messages and tools
- `lib/native/chunks.js` — engine events → harness chunk union (usage, finish, failures)
- `lib/native/adapter.js` — the `LlmAdapter` the harness calls
- `lib/native/engine.js`, `routing.js`, `models.js` — candidate planning and failover
- `lib/native/openai.js` — the upstream client and SSE reader
- `lib/native/gateway.js` — the optional OpenAI-compatible endpoint
- `docs/native-adapter-spec.md` (repository root) — the contract with path/line references

## Notes

- The endpoint stays on `127.0.0.1`; nothing is exposed to the network.
- The route is text-only: image blocks become `[image omitted: this route forwards text only]`.
- One provider id per plugin instance; change `providerId` in the row config, not at runtime.
- Failover only happens before the first token of an answer.
- Before output, a retryable failure is retried immediately three times on the
  same candidate. After four failed attempts, a 429 cools that provider/model.
  Repeated confirmed 429 failures escalate through
  1 minute, 5 minutes, 30 minutes, 1 hour, 5 hours, the next local midnight,
  24 hours, and 7 days (capped at 7 days). A successful call resets its sequence.
  While rate-limited, a candidate is skipped even when all candidates are cooling.
  Routing health is held in memory and resets on restart.
