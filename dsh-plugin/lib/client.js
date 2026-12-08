/**
 * APISwitch for DeepSeek Harness - browser half.
 *
 * Adds Settings -> APISwitch (and a plugin card in Plugins). The panel talks only
 * to the same-origin routes of lib/index.js; the gateway console is an iframe
 * whose URL comes from the host, so a port that moved from 8080 to 8081 still works.
 */
window.__ModuleLoader__.load({
  id: 'apiswitch-deepseek-harness-dsh',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const useState = React.useState
    const useEffect = React.useEffect
    const useCallback = React.useCallback

    const NS = 'apiswitch'
    const STATUS_URL = '/api/apiswitch/status'
    const START_URL = '/api/apiswitch/start'
    const STOP_URL = '/api/apiswitch/stop'
    const CONNECT_URL = '/api/apiswitch/connect'
    const MODELS_URL = '/api/apiswitch/models'
    const POLL_MS = 5000

    const ZH = {
      'nav': 'APISwitch',
      'title': 'APISwitch 网关',
      'subtitle': '供应商与模型在网关侧切换，Harness 始终只连一个 OpenAI 兼容端点。',
      'status.running': '运行中',
      'status.stopped': '未运行',
      'status.probing': '探测中…',
      'status.port': '端口',
      'status.version': '网关版本',
      'status.root': '安装目录',
      'status.missingRoot': '未找到安装目录，请在插件配置中填写 root（指向包含 scripts/start-plugin.ps1 的目录）。',
      'action.start': '启动网关',
      'action.starting': '启动中…',
      'action.stop': '停止网关',
      'action.stopping': '停止中…',
      'action.restart': '重启',
      'action.open': '在新标签页打开',
      'action.copy': '复制 BASE_URL',
      'action.copied': '已复制',
      'connect.title': '连接工作区',
      'connect.hint': '把 DEEPSEEK_BASE_URL / DEEPSEEK_API_KEY 写入该工作区的 .env，让 Harness 走本机网关。',
      'connect.placeholder': '例如 E:\\projects\\my-app',
      'connect.submit': '写入 .env',
      'connect.busy': '写入中…',
      'connect.done': '已写入',
      'models.title': '统一模型',
      'models.empty': '网关运行后这里会列出可切换的统一模型。',
      'models.more': '还有 {n} 个',
      'frame.title': '网关控制台',
      'frame.missing': '网关正在运行，但没有找到控制台构建产物（frontend/dist）。请在 frontend/ 目录执行 "npm ci && npm run build"，或直接使用打包好的发行版。',
      'error': '出错'
    }
    const EN = {
      'nav': 'APISwitch',
      'title': 'APISwitch gateway',
      'subtitle': 'Providers and models switch behind the gateway; Harness keeps talking to one OpenAI-compatible endpoint.',
      'status.running': 'running',
      'status.stopped': 'stopped',
      'status.probing': 'probing...',
      'status.port': 'port',
      'status.version': 'gateway version',
      'status.root': 'installation',
      'status.missingRoot': 'Installation not found. Set root in the plugin config to the directory that holds scripts/start-plugin.ps1.',
      'action.start': 'Start gateway',
      'action.starting': 'Starting...',
      'action.stop': 'Stop gateway',
      'action.stopping': 'Stopping...',
      'action.restart': 'Restart',
      'action.open': 'Open in a new tab',
      'action.copy': 'Copy BASE_URL',
      'action.copied': 'Copied',
      'connect.title': 'Connect a workspace',
      'connect.hint': 'Writes DEEPSEEK_BASE_URL / DEEPSEEK_API_KEY into that workspace .env so Harness uses the local gateway.',
      'connect.placeholder': 'e.g. E:\\projects\\my-app',
      'connect.submit': 'Write .env',
      'connect.busy': 'Writing...',
      'connect.done': 'Written',
      'models.title': 'Unified models',
      'models.empty': 'Once the gateway runs, the switchable unified models appear here.',
      'models.more': '{n} more',
      'frame.title': 'Gateway console',
      'frame.missing':
        'The gateway is running, but no console build was found (frontend/dist). Run "npm ci && npm run build" in frontend/, or use the packaged release.',
      'error': 'Error'
    }

    const text = { dict: EN, localeId: 'en', listeners: new Set() }

    function t(key) {
      const value = text.dict && Object.prototype.hasOwnProperty.call(text.dict, key) ? text.dict[key] : key
      return typeof value === 'string' ? value : key
    }

    function bindLocale(ctx) {
      const locale = typeof ctx.get === 'function' ? ctx.get('locale') : undefined
      if (!locale) return false
      let snapshot
      try {
        snapshot = locale.getLocale ? locale.getLocale() : undefined
      } catch (error) {
        snapshot = undefined
      }
      const ids = new Set(['en', 'zh-CN'])
      if (snapshot && typeof snapshot.active === 'string') ids.add(snapshot.active)
      const languages = snapshot && Array.isArray(snapshot.locales) ? snapshot.locales : []
      for (const language of languages) {
        if (!language || typeof language.id !== 'string') continue
        if (language.id === 'en' || language.id.toLowerCase().indexOf('zh') === 0) ids.add(language.id)
      }
      for (const id of ids) {
        try {
          locale.register(NS, id, id.toLowerCase().indexOf('zh') === 0 ? ZH : EN)
        } catch (error) {
          // HMR reload registers the same namespace twice; reuse the existing dictionary.
        }
      }
      const pick = (id) => (id && id.toLowerCase().indexOf('zh') === 0 ? ZH : EN)
      const apply = (next) => {
        text.dict = pick(next && next.active ? next.active : text.localeId)
        if (next && next.active) text.localeId = next.active
        for (const listener of text.listeners) listener()
      }
      text.dict = pick(snapshot && snapshot.active ? snapshot.active : text.localeId)
      if (typeof locale.subscribe === 'function') {
        try {
          locale.subscribe(() => {
            apply(locale.getLocale ? locale.getLocale() : undefined)
          })
        } catch (error) {
          // Locale subscription is optional.
        }
      }
      return true
    }

    function useText() {
      const [, force] = useState(0)
      useEffect(() => {
        const listener = () => force((value) => value + 1)
        text.listeners.add(listener)
        return () => {
          text.listeners.delete(listener)
        }
      }, [])
      return t
    }

    /* --------------------------------------------------------------- 样式 */

    const STYLE = {
      wrap: { display: 'flex', flexDirection: 'column', gap: '16px', padding: '4px 0 8px' },
      card: {
        border: '1px solid var(--dsh-border-color, rgba(128,128,128,0.28))',
        borderRadius: '10px',
        padding: '14px 16px',
        background: 'var(--dsh-card-background, rgba(128,128,128,0.04))'
      },
      row: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
      title: { fontSize: '15px', fontWeight: 600, margin: 0 },
      subtitle: { fontSize: '12px', opacity: 0.72, margin: '4px 0 0', lineHeight: 1.5 },
      dot: { width: '8px', height: '8px', borderRadius: '50%', display: 'inline-block' },
      meta: { fontSize: '12px', opacity: 0.78, lineHeight: 1.7 },
      button: {
        fontSize: '12px',
        padding: '5px 12px',
        borderRadius: '7px',
        border: '1px solid var(--dsh-border-color, rgba(128,128,128,0.32))',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer'
      },
      primary: {
        fontSize: '12px',
        padding: '5px 12px',
        borderRadius: '7px',
        border: '1px solid var(--dsh-accent-color, #19DDEB)',
        background: 'var(--dsh-accent-color, #19DDEB)',
        color: '#06222a',
        cursor: 'pointer',
        fontWeight: 600
      },
      input: {
        flex: '1 1 260px',
        minWidth: '200px',
        fontSize: '12px',
        padding: '5px 9px',
        borderRadius: '7px',
        border: '1px solid var(--dsh-border-color, rgba(128,128,128,0.32))',
        background: 'transparent',
        color: 'inherit'
      },
      tag: {
        fontSize: '11px',
        padding: '2px 7px',
        borderRadius: '999px',
        border: '1px solid var(--dsh-border-color, rgba(128,128,128,0.32))',
        opacity: 0.85
      },
      warn: { fontSize: '12px', color: 'var(--dsh-warning-color, #d98a00)', lineHeight: 1.6 },
      error: { fontSize: '12px', color: 'var(--dsh-error-color, #d94a4a)', lineHeight: 1.6 },
      frame: {
        width: '100%',
        height: '560px',
        border: '1px solid var(--dsh-border-color, rgba(128,128,128,0.28))',
        borderRadius: '10px',
        background: 'transparent'
      },
      list: { display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }
    }

    /* --------------------------------------------------------------- 数据 */

    async function call(url, options) {
      const res = await fetch(url, Object.assign({ credentials: 'same-origin' }, options || {}))
      let body = null
      try {
        body = await res.json()
      } catch (error) {
        body = null
      }
      if (!res.ok) {
        const message = body && body.message ? body.message : body && body.error ? body.error : 'HTTP ' + res.status
        throw new Error(message)
      }
      return body || {}
    }

    function postJson(url, payload) {
      return call(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload === undefined ? {} : payload)
      })
    }

    function useStatus(active) {
      const [status, setStatus] = useState(null)
      const [error, setError] = useState('')
      const load = useCallback(async () => {
        try {
          const next = await call(STATUS_URL)
          setStatus(next)
          setError('')
        } catch (problem) {
          setError(problem && problem.message ? problem.message : String(problem))
        }
      }, [])
      useEffect(() => {
        if (!active) return undefined
        let cancelled = false
        const tick = () => {
          if (!cancelled) load()
        }
        tick()
        const timer = setInterval(tick, POLL_MS)
        return () => {
          cancelled = true
          clearInterval(timer)
        }
      }, [active, load])
      return { status, error, reload: load, setStatus }
    }

    function useModels(running) {
      const [models, setModels] = useState([])
      useEffect(() => {
        if (!running) {
          setModels([])
          return undefined
        }
        let cancelled = false
        const load = async () => {
          try {
            const body = await call(MODELS_URL)
            if (!cancelled && body && Array.isArray(body.models)) setModels(body.models)
          } catch (error) {
            if (!cancelled) setModels([])
          }
        }
        load()
        const timer = setInterval(load, 15000)
        return () => {
          cancelled = true
          clearInterval(timer)
        }
      }, [running])
      return models
    }

    /* --------------------------------------------------------------- 组件 */

    function Panel() {
      const tr = useText()
      const { status, error, reload } = useStatus(true)
      const [busy, setBusy] = useState('')
      const [actionError, setActionError] = useState('')
      const [workspace, setWorkspace] = useState('')
      const [copied, setCopied] = useState(false)
      const running = Boolean(status && status.running)
      const models = useModels(running)

      useEffect(() => {
        if (typeof window === 'undefined' || !window.localStorage) return
        const saved = window.localStorage.getItem('apiswitch.workspace')
        if (saved) setWorkspace(saved)
      }, [])

      const run = async (label, task) => {
        setBusy(label)
        setActionError('')
        try {
          await task()
        } catch (problem) {
          setActionError(problem && problem.message ? problem.message : String(problem))
        } finally {
          setBusy('')
          reload()
        }
      }

      const start = () => run('start', () => postJson(START_URL, {}))
      const stop = () => run('stop', () => postJson(STOP_URL))
      const restart = () => run('restart', async () => {
        await postJson(STOP_URL)
        await postJson(START_URL, {})
      })
      const connect = () => {
        const target = workspace.trim()
        if (!target) return
        if (typeof window !== 'undefined' && window.localStorage) window.localStorage.setItem('apiswitch.workspace', target)
        return run('connect', () => postJson(CONNECT_URL, { workspace: target }))
      }
      const copyBase = async () => {
        if (!status || !status.baseUrl || typeof navigator === 'undefined' || !navigator.clipboard) return
        try {
          await navigator.clipboard.writeText(status.baseUrl)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch (problem) {
          setActionError(problem && problem.message ? problem.message : String(problem))
        }
      }

      const busyLabel = busy === 'start' ? t('action.starting') : busy === 'stop' ? t('action.stopping') : busy === 'connect' ? t('connect.busy') : ''
      const dotColor = running ? '#2fbf71' : status ? 'rgba(140,140,140,0.85)' : 'rgba(140,140,140,0.5)'

      return h(
        'div',
        { style: STYLE.wrap },
        h(
          'div',
          { style: STYLE.card },
          h(
            'div',
            { style: STYLE.row },
            h('span', { style: Object.assign({}, STYLE.dot, { background: dotColor }) }),
            h('h3', { style: STYLE.title }, t('title')),
            h('span', { style: STYLE.tag }, running ? t('status.running') : status ? t('status.stopped') : t('status.probing')),
            status && status.port ? h('span', { style: STYLE.meta }, t('status.port') + ' ' + status.port) : null,
            status && status.version ? h('span', { style: STYLE.tag }, 'v' + status.version) : null,
            h('span', { style: { flex: '1 1 auto' } }),
            h(
              'button',
              { style: STYLE.primary, onClick: running ? restart : start, disabled: Boolean(busy) },
              running ? t('action.restart') : t('action.start')
            ),
            running ? h('button', { style: STYLE.button, onClick: stop, disabled: Boolean(busy) }, t('action.stop')) : null,
            running && status.consoleReady
              ? h('button', { style: STYLE.button, onClick: () => window.open(status.webUrl, '_blank', 'noopener') }, t('action.open'))
              : null
          ),
          h('p', { style: STYLE.subtitle }, t('subtitle')),
          busyLabel ? h('div', { style: STYLE.meta }, busyLabel) : null,
          error || actionError ? h('div', { style: STYLE.error, key: 'err' }, t('error') + ': ' + (actionError || error)) : null,
          status && !status.pluginRoot ? h('div', { style: STYLE.warn }, t('status.missingRoot')) : null,
          status && status.pluginRoot ? h('div', { style: STYLE.meta }, t('status.root') + ': ' + status.pluginRoot) : null,
          running && status.baseUrl
            ? h(
                'div',
                { style: Object.assign({}, STYLE.row, { marginTop: '10px' }) },
                h('code', { style: STYLE.tag }, status.baseUrl),
                h('button', { style: STYLE.button, onClick: copyBase }, copied ? t('action.copied') : t('action.copy'))
              )
            : null
        ),
        h(
          'div',
          { style: STYLE.card },
          h('h3', { style: STYLE.title }, t('connect.title')),
          h('p', { style: STYLE.subtitle }, t('connect.hint')),
          h(
            'div',
            { style: Object.assign({}, STYLE.row, { marginTop: '8px' }) },
            h('input', {
              style: STYLE.input,
              value: workspace,
              spellCheck: false,
              placeholder: t('connect.placeholder'),
              onChange: (event) => setWorkspace(event.target.value)
            }),
            h('button', { style: STYLE.button, onClick: connect, disabled: Boolean(busy) || !workspace.trim() }, t('connect.submit'))
          )
        ),
        h(
          'div',
          { style: STYLE.card },
          h('h3', { style: STYLE.title }, t('models.title')),
          models.length === 0
            ? h('p', { style: STYLE.subtitle }, t('models.empty'))
            : h(
                'div',
                { style: STYLE.list },
                models.slice(0, 24).map((model) => h('span', { key: model.id, style: STYLE.tag }, model.id)),
                models.length > 24 ? h('span', { style: STYLE.tag }, t('models.more').replace('{n}', String(models.length - 24))) : null
              )
        ),
        running && status.webUrl && status.consoleReady
          ? h('iframe', {
              key: status.webUrl,
              src: status.webUrl,
              title: t('frame.title'),
              style: STYLE.frame,
              allow: 'clipboard-write'
            })
          : running && status.webUrl
            ? h('p', { style: STYLE.warn }, t('frame.missing'))
            : null
      )
    }

    function apply(ctx) {
      const slots = typeof ctx.get === 'function' ? ctx.get('slots') : ctx.slots
      if (!slots) {
        console.warn('[apiswitch] slots service unavailable; the panel stays unregistered')
        return
      }
      if (!bindLocale(ctx)) {
        try {
          if (typeof ctx.inject === 'function') ctx.inject(['locale'], () => bindLocale(ctx))
        } catch (error) {
          console.warn('[apiswitch] locale wait failed:', error && error.message ? error.message : error)
        }
      }
      try {
        slots.inject('settings.section', () =>
          slots.register({ name: 'settings.section', id: 'apiswitch', order: 35, label: () => t('nav'), locale: NS }, Panel)
        )
      } catch (error) {
        console.warn('[apiswitch] settings.section registration failed:', error && error.message ? error.message : error)
      }
      try {
        slots.inject('plugins.bundle.config', () =>
          slots.register({ name: 'plugins.bundle.config', key: 'apiswitch-deepseek-harness-dsh', locale: NS }, Panel)
        )
      } catch (error) {
        console.warn('[apiswitch] plugins.bundle.config registration failed:', error && error.message ? error.message : error)
      }
    }

    return { inject: ['slots'], apply }
  }
})
