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

- DeepSeek Harness `>=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-rc.1 <0.3.1-0` (see `engines.dsh`); verified with `0.2.2-rc.5`. The 0.3.0-rc.1 LLM runtime has been smoke-tested; full desktop UI verification is pending
- Node.js `>=20` — the harness runtime already provides it
- Nothing else: no Python, no PowerShell, no build step for consumers

## Install

```bash
# from the GitHub subdirectory (pnpm 9+)
dsh plugin --profile <profile> add "https://github.com/BXXCAXCA/dsh-apiswitch.git#path:/dsh-plugin"
# or from a local checkout / tarball
dsh plugin --profile <profile> add ./dsh-plugin
npm pack ./dsh-plugin
dsh plugin --profile <profile> add ./dsh-apiswitch-1.0.6.tgz
```

Verify the layer without launching the GUI:

```bash
dsh --profile <profile> --dump-config | grep -A3 apiswitch
# == dsh-apiswitch
# - id: apiswitch-deepseek-harness
#   name: dsh-apiswitch
```

Remove it again with `dsh plugin --profile <profile> remove dsh-apiswitch`.

The GitHub spec points at `dsh-plugin/`, where the npm package manifest and DSH bundle patch live.

## Configure

In the providers tab, choose **Import DSH providers and models** to add models
from currently registered DSH providers. Imported entries refer to the original
DSH provider; DSH continues to manage credentials and make the upstream call.
Import again to add newly available models and fill missing context window values
when DSH can resolve them, without overwriting existing configured values.
Create a unified model and order its candidates to enable failover. Imported DSH
providers work through the DSH model adapter, not the optional loopback endpoint.

The bundle row accepts three optional fields:

```yaml
- insert:
    - id: apiswitch-deepseek-harness
      name: dsh-apiswitch
      config:
        home: 'C:\custom\data\directory'  # APISWITCH_HOME / $DSH_HOME/apiswitch / %LOCALAPPDATA%\APISwitchDeepSeekHarness\native
        providerId: apiswitch                # route id shown to Harness; pinned for the plugin's life
        gatewayPort: 0                       # 0 = pick a free loopback port
```

Everything else is edited in the panel and stored in `<home>/config.json` (mode 0600) with one
append-only `requests.jsonl` next to it.

## How switching works

1. The harness model picker lists the unified models (or, before any is declared, every enabled
   upstream model as `provider/model`, excluding internal-only provider copies).
2. The adapter forwards a request in-process; imported DSH providers use their original DSH adapters.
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
| GET | `/api/apiswitch/stats` | retained request statistics and date range |
| GET | `/api/apiswitch/session-details` | matched session statistics; no conversation contents |
| GET | `/api/apiswitch/profile/snapshot` | local DSH usage snapshot |
| POST | `/api/apiswitch/profile/refresh` | rescan local sessions |
| POST | `/api/apiswitch/profile/alias` | save provider display settings |
| POST | `/api/apiswitch/profile/billing` | save provider billing settings |
| POST | `/api/apiswitch/import-dsh` | import DSH providers and models |
| POST | `/api/apiswitch/copy-provider` | `{ providerId }` |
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

The **中转用量** (routed usage) and **供应商用量** (provider usage) pages show
APISwitch's retained requests by final provider, and direct DSH usage combined
with APISwitch usage under the underlying provider. Routed usage is already part
of provider usage; do not add the two totals. APISwitch scans local DSH sessions itself; no separate statistics plugin is required.
The content classification method is adapted from
[dsh-profile-stats](https://github.com/Lovenndme/dsh-profile-stats); categories are estimates; project and category details are available only
for records that can be reliably matched to local sessions. Retired logs, missing
usage and incomplete matches can make history incomplete.

The **故障转移统计** page summarizes retained requests, retries and switches for
today, this week, this month or a custom range. Its selected range is saved on
the device. The current log and at most two rotated files are retained; rotation
starts at about 2 MB per file. Records rotated out are excluded.

A provider copy stays internal to APISwitch and does not add passthrough models
to the DSH model picker. A DSH provider copy can opt into an independent API key:
APISwitch attempts to prefill a compatible source URL and then connects directly.
Enter the address manually if it cannot be determined; the original DSH provider
is not modified.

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
