# APISwitch for DeepSeek Harness

APISwitch for DeepSeek Harness is a plugin-focused fork of
[APISwitch](https://github.com/BXXCAXCA/apiswitch). It runs a loopback-only, multi-provider AI
gateway for DeepSeek Harness and keeps the provider/model routing controls that matter to Harness.

Version: `0.2.0`

## What changed from APISwitch

- Added a Codex plugin manifest and a dedicated `apiswitch-deepseek-harness` skill.
- Added idempotent plugin start, workspace connection, and stop scripts.
- Added a plugin-managed local Harness API key. It automatically has access to every enabled
  unified model, including models created after first startup.
- Removed the Client Management and generic Agent Configuration pages from the plugin UI.
- Kept provider instances, upstream models, unified models, auxiliary workflows, routing, budgets,
  logs, accounting, protocol conversion, and privacy settings.
- Uses `%LOCALAPPDATA%\APISwitchDeepSeekHarness` by default, separate from desktop APISwitch data.
- Ships an installable DeepSeek Harness bundle (`dsh-plugin/`, package `apiswitch-deepseek-harness-dsh`).
  `dsh plugin --profile <profile> add ./dsh-plugin` adds it under **设置 → APISwitch** and
  **插件 → APISwitch**.
- The bundle owns the gateway lifecycle. Start, stop, workspace connection, and the embedded
  console all read the real port back from the host, so an auto-shifted port (8080 busy → 8081) no
  longer breaks the embedded page.
- Provider and model switching stays behind one stable OpenAI-compatible endpoint: Harness is never
  edited when an upstream provider changes. No protocol conversion and no image-capability
  supplementation are part of this path.
- Configuration edits are written by the embedded UI directly to the plugin-managed SQLite database,
  so provider/model/routing changes persist across Harness and gateway restarts.

## Architecture

```text
DeepSeek Harness
       |
       | OpenAI-compatible request + plugin-managed local key
       v
APISwitch Harness gateway (127.0.0.1 only)
       |
       +-- unified model routing and failover
       +-- auxiliary vision/file/audio workflows
       +-- budgets, usage, logs, and structured errors
       |
       v
DeepSeek / GLM / Qwen / compatible providers
```

## Run from source

Requirements: Windows PowerShell and Python 3.11+. Node.js/npm is needed only when starting from a
source checkout without a prebuilt `frontend/dist` directory. Without npm the gateway still starts and
serves its API for Harness; only the embedded console is skipped, and the DSH panel tells you how to
build it.

```powershell
.\scripts\start-plugin.ps1
```

The command returns JSON with the local management UI and gateway addresses. The plaintext Harness
key is not printed. `console_ready` tells you whether `frontend/dist` was available, and
`APISWITCH_PIP_INDEX_URL` points first-run dependency installation at a reachable PyPI mirror when
pypi.org is slow or blocked.

Connect a workspace:

```powershell
.\scripts\connect-harness.ps1 -Workspace C:\absolute\path\to\workspace
```

This updates only these entries in the workspace's `.env` file:

```dotenv
DEEPSEEK_BASE_URL=http://127.0.0.1:<port>/v1
DEEPSEEK_API_KEY=<plugin-managed-local-key>
```

Stop the gateway without deleting configuration:

```powershell
.\scripts\stop-plugin.ps1
```

## Install as a DeepSeek Harness plugin

The repository doubles as a DSH bundle: `dsh-plugin/` is the installable package
(`apiswitch-deepseek-harness-dsh`, `engines.dsh >=0.2.2-rc.1 <0.3.0-0`, bundle patch
`cordis.patch.yml`).

```powershell
dsh plugin --profile desktop add .\dsh-plugin
dsh --profile desktop --dump-config | Select-String apiswitch
```

Restart Harness and open **设置 → APISwitch**. The panel reports whether the gateway runs and on
which port, can start and stop it, lists the unified models, and writes
`DEEPSEEK_BASE_URL` / `DEEPSEEK_API_KEY` into a workspace `.env`. The embedded console is loaded
from the port the host reports, not a hardcoded 8080.

If the bundle cannot locate this checkout, point it there in the plugin row config:

```yaml
- insert:
    - id: apiswitch-deepseek-harness
      name: apiswitch-deepseek-harness-dsh
      config:
        root: 'C:\path\to\apiswitch-deepseek-harness'
```

Remove it again with `dsh plugin --profile desktop remove apiswitch-deepseek-harness-dsh`. The
bundle's own tests run with `npm test` inside `dsh-plugin/`.

## Configure models

1. Add one or more provider instances.
2. Pull or add their upstream models.
3. Create Harness-facing unified model names, such as `deepseek-v4-pro` or
   `deepseek-v4-flash`.
4. Bind candidates from any provider and drag them into failover priority order.
5. Optionally add vision, file, audio, or context auxiliary workflows.
6. Connect the target workspace and start DeepSeek Harness normally.

The dedicated Harness key sees all enabled unified models automatically. No client token or generic
Agent configuration step is required.

## Development checks

```powershell
python -m pytest backend/tests -q
python -m ruff check backend --select F,E9
Set-Location frontend
npm ci
npm run test
npm run build
```

The GitHub Actions workflow validates the backend, frontend, sensitive-data scan, plugin manifest,
and distributable plugin archive.
