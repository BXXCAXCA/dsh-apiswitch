# APISwitch for DeepSeek Harness (plugin)

DSH bundle that runs the APISwitch gateway, shows its console inside
**Settings -> APISwitch**, and keeps provider/model switching behind one stable
OpenAI-compatible endpoint. Harness itself never has to be reconfigured when a
provider changes: you switch on the gateway side, the endpoint stays the same.

## What it registers

| Kind | Entry |
| --- | --- |
| Host half | `lib/index.js` - `/api/apiswitch/*` routes: status, start, stop, connect, models |
| Browser half | `lib/client.js` - Settings -> APISwitch and Plugins -> APISwitch |
| Bundle patch | `cordis.patch.yml` - inserts the row `apiswitch-deepseek-harness` |

The host half starts and stops the gateway through the checkout's own scripts
(`scripts/start-plugin.ps1`, `stop-plugin.ps1`, `connect-harness.ps1`), so the
plugin and the scripts can never disagree about ports or paths.

## Requirements

- DeepSeek Harness `>=0.2.2-rc.1 <0.3.0-0` (see `engines.dsh`)
- Node.js `>=20` for the host half
- Windows PowerShell, plus the APISwitch checkout that owns `scripts/start-plugin.ps1`
- Python 3.11+ for the gateway itself (`scripts/start-plugin.ps1` creates its venv on first start)

## Install

From the repository checkout, with the bundle directory as the spec:

```bash
dsh plugin --profile <profile> add ./dsh-plugin
```

or from a packed tarball:

```bash
npm pack ./dsh-plugin
dsh plugin --profile <profile> add ./apiswitch-deepseek-harness-dsh-0.2.0.tgz
```

The command appends the package to `dsh.profile.bundles` in the profile. A git
install (`github:BXXCAXCA/apiswitch-deepseek-harness`) only works when the
profile allows build scripts for that package; shipping the tarball avoids that.

Verify the layer without launching the GUI:

```bash
dsh --profile <profile> --dump-config | grep apiswitch
```

Remove it again with:

```bash
dsh plugin --profile <profile> remove apiswitch-deepseek-harness-dsh
```

## Configure

The bundle row accepts three optional fields. Uncomment them in
`cordis.patch.yml` (or override the row in the profile patch):

```yaml
- insert:
    - id: apiswitch-deepseek-harness
      name: apiswitch-deepseek-harness-dsh
      config:
        root: 'E:\DSH\apiswitch-deepseek-harness'
        port: 8080
        autoStart: false
```

| Key | Meaning |
| --- | --- |
| `root` | APISwitch checkout holding `scripts/start-plugin.ps1`. Falls back to `APISWITCH_PLUGIN_ROOT`, the recorded `runtime.json`, then the module's own parents. |
| `port` | Preferred port. The gateway increments when it is busy; the panel always reads the real port back from the host. |
| `autoStart` | `true` starts the gateway when Harness starts. Off by default so installing the plugin never installs Python dependencies unasked. |

Data lives in `%LOCALAPPDATA%\APISwitchDeepSeekHarness` (`runtime.json`,
`harness.token`, `master.key`, database, file storage). Override with
`APISWITCH_DATA_DIR` / `config.dataDir`.

## How switching works

1. `Start gateway` launches APISwitch on loopback and reports its real port.
2. In the embedded console you add providers and pin unified model names (if the checkout has no
   built `frontend/dist` and npm is unavailable, the panel says so instead of showing a blank frame)
   (e.g. `gpt-4o-mini` stays `gpt-4o-mini` whichever upstream serves it).
3. `Connect a workspace` writes `DEEPSEEK_BASE_URL=http://127.0.0.1:<port>/v1`
   and `DEEPSEEK_API_KEY` into that workspace's `.env`.
4. Harness keeps using one endpoint. Changing the upstream provider or model
   happens in the gateway, not in Harness.

The token is read on the host and never sent to the browser: the panel's model
list comes from `GET /api/apiswitch/models`, which proxies `/v1/models`.

## Routes

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/apiswitch/status` | GET | running, port, webUrl, baseUrl, pluginRoot, dataRoot |
| `/api/apiswitch/start` | POST | run `start-plugin.ps1` (optional `{ "port": 8080 }`) |
| `/api/apiswitch/stop` | POST | run `stop-plugin.ps1` |
| `/api/apiswitch/connect` | POST | run `connect-harness.ps1 -Workspace <path>` |
| `/api/apiswitch/models` | GET | proxied `/v1/models` (ids only) |

POSTs are same-origin only and require `application/json`.

## Develop

```bash
cd dsh-plugin
npm test        # manifest, patch, entry points, loader envelope, locales
```

The tests import `lib/index.js` and check the host export surface, so a broken
host half fails before it ever reaches a profile.

## Notes

- The gateway stays on `127.0.0.1`; the plugin never exposes it on a LAN address.
- Start/stop are serialized in the host, so double clicks cannot race two gateways.
- Nothing here converts protocols or adds image support to models: the point is
  switching providers and models behind one endpoint.
