/**
 * APISwitch for DeepSeek Harness - browser half.
 *
 * Adds Settings -> APISwitch (and a plugin card in Plugins). The panel is the
 * console of the native engine: it lists providers, unified models and the
 * request log, and writes the whole configuration back through
 * PUT /api/apiswitch/config. No route ever returns an upstream API key, so a
 * stored key is shown only as a "saved" placeholder.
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
    const STATE_URL = '/api/apiswitch/state'
    const CONFIG_URL = '/api/apiswitch/config'
    const PROBE_URL = '/api/apiswitch/probe'
    const DISCOVER_URL = '/api/apiswitch/discover'
    const LOGS_URL = '/api/apiswitch/logs?limit=200'

    /* ------------------------------------------------------------- 文案 */

    const ZH = {
      'nav': 'APISwitch',
      'title': 'APISwitch 网关',
      'description': '供应商与模型在网关侧切换，Harness 始终只连一个 OpenAI 兼容端点。',
      'header.upstream': '已有上游',
      'header.noUpstream': '未配置上游',
      'header.providerId': '对外 provider：{id}',
      'action.refresh': '刷新',
      'action.refreshing': '刷新中…',
      'action.save': '保存',
      'action.cancel': '取消',
      'action.close': '收起',
      'action.reset': '还原',
      'action.edit': '编辑',
      'action.remove': '删除',
      'action.add': '新增供应商',
      'action.addModel': '添加模型',
      'action.addCandidate': '添加候选',
      'action.removeRow': '移除',
      'action.up': '上移',
      'action.down': '下移',
      'action.probe': '探测',
      'action.probing': '探测中…',
      'action.discover': '获取模型',
      'action.discovering': '获取中…',
      'tab.providers': '供应商',
      'tab.models': '统一模型',
      'tab.logs': '日志',
      'providers.hint': '供应商按卡片管理：启用、改地址、放模型，密钥只留在本机。',
      'providers.empty': '还没有供应商。',
      'providers.emptyHint': '点“新增供应商”填 baseUrl 与密钥，再探测可用模型。',
      'providers.models': '{n} 个模型',
      'providers.enabled': '已启用',
      'providers.disabled': '已停用',
      'providers.enable': '启用',
      'providers.disable': '停用',
      'providers.keySaved': '已存密钥',
      'providers.keyMissing': '无密钥',
      'providers.headersSaved': '已存请求头',
      'providers.confirmDelete': '删除供应商 {id}？引用它的统一模型会保存失败。',
      'providers.editorNew': '新增供应商',
      'providers.editorEdit': '编辑供应商',
      'field.id': 'ID',
      'field.label': '名称',
      'field.baseUrl': 'Base URL',
      'field.apiKey': 'API Key',
      'field.apiKeyHint': '已保存，留空则保持不变。',
      'field.apiKeyPlaceholder': 'sk-...',
      'field.apiKeyEnv': '密钥环境变量',
      'field.timeoutMs': '超时（毫秒）',
      'field.headers': '请求头（JSON）',
      'field.headersHint': '已保存，留空则保持不变。',
      'field.headersSaved': '{}（保持不变）',
      'field.enabled': '启用该供应商',
      'field.models': '模型',
      'field.modelsEmpty': '还没有模型；探测后点模型名即可加入。',
      'field.modelId': '模型 ID',
      'field.modelLabel': '显示名',
      'field.contextWindow': '上下文',
      'field.maxTokens': '最大输出',
      'field.modelEnabled': '启用',
      'field.strategy': '策略',
      'field.candidates': '候选',
      'field.candidateProvider': '供应商',
      'field.candidateModel': '模型',
      'field.candidateEmpty': '还没有候选，先添加一条。',
      'field.chooseProvider': '（选择供应商）',
      'field.noModels': '（该供应商没有模型）',
      'field.gatewayEnabled': '网关启用',
      'field.port': '端口（0 = 自动）',
      'field.attempts': '尝试次数',
      'field.cooldownMs': '冷却（毫秒）',
      'field.failureThreshold': '失败阈值',
      'field.providerId': '对外 provider id',
      'field.displayName': '显示名',
      'models.hint': '统一模型把多个上游候选合成一个模型名，按顺序尝试。',
      'models.empty': '还没有统一模型。',
      'models.emptyHint': '不建统一模型也行：Harness 会直接看到“供应商/模型”。',
      'models.new': '新增统一模型',
      'models.edit': '编辑统一模型',
      'models.candidates': '{n} 个候选',
      'models.strategyPriority': '优先级',
      'models.strategyRoundRobin': '轮询',
      'models.confirmDelete': '删除统一模型 {id}？',
      'models.catalog': 'Harness 模型列表',
      'models.catalogHint': 'Harness 模型选择器里会出现的名字。',
      'models.catalogEmpty': '还没有可暴露的模型。',
      'settings.title': '设置',
      'settings.hint': '写入配置文档，保存后立即生效。',
      'logs.title': '请求日志',
      'logs.empty': '还没有调用记录。',
      'logs.emptyHint': '在 Harness 里发一次请求，这里就会出现时间、上游与耗时。',
      'logs.calls': '调用',
      'logs.failureRate': '失败率',
      'logs.averageLatency': '平均延迟',
      'logs.time': '时间',
      'logs.model': '模型',
      'logs.upstream': '上游',
      'logs.status': '状态',
      'logs.latency': '延迟',
      'logs.tokens': 'tokens 入/出',
      'logs.ok': '成功',
      'logs.failed': '失败',
      'logs.loading': '读取中…',
      'health.title': '冷却中',
      'health.failures': '失败 {n} 次',
      'health.remaining': '剩余 {n}',
      'notice.saved': '已保存。',
      'notice.providerSaved': '供应商已保存。',
      'notice.providerDeleted': '供应商已删除。',
      'notice.modelSaved': '统一模型已保存。',
      'notice.modelDeleted': '统一模型已删除。',
      'notice.settingsSaved': '设置已保存。',
      'notice.reordered': '候选顺序已更新。',
      'notice.probed': '探测完成：{n} 个模型。',
      'notice.discovered': '已获取 {n} 个模型。',
      'discover.title': '可用模型',
      'discover.hint': '点模型名加入下面的模型表。',
      'discover.empty': '点“探测”向上游要一次模型列表。',
      'provider.discoverHint': '新供应商先保存，才能“获取模型”。',
      'errors.load': '读取配置失败',
      'errors.save': '保存失败',
      'errors.idRequired': '请填写 ID。',
      'errors.candidates': '至少需要一条候选（供应商 + 模型）。',
      'errors.headersJson': '请求头必须是合法 JSON。',
      'errors.headersObject': '请求头必须是 JSON 对象。',
      'errors.headersValue': '请求头的值必须是字符串：',
      'errors.noModels': '上游没有返回模型。',
      'errors.unknown': '未知错误',
      'error': '出错',
    }

    const EN = {
      'nav': 'APISwitch',
      'title': 'APISwitch gateway',
      'description': 'Providers and models switch behind the gateway; Harness keeps talking to one OpenAI-compatible endpoint.',
      'header.upstream': 'upstream ready',
      'header.noUpstream': 'no upstream',
      'header.providerId': 'exposed provider: {id}',
      'action.refresh': 'Refresh',
      'action.refreshing': 'Refreshing...',
      'action.save': 'Save',
      'action.cancel': 'Cancel',
      'action.close': 'Close',
      'action.reset': 'Revert',
      'action.edit': 'Edit',
      'action.remove': 'Delete',
      'action.add': 'Add provider',
      'action.addModel': 'Add model',
      'action.addCandidate': 'Add candidate',
      'action.removeRow': 'Remove',
      'action.up': 'Move up',
      'action.down': 'Move down',
      'action.probe': 'Probe',
      'action.probing': 'Probing...',
      'action.discover': 'Fetch models',
      'action.discovering': 'Fetching...',
      'tab.providers': 'Providers',
      'tab.models': 'Unified models',
      'tab.logs': 'Logs',
      'providers.hint': 'One card per provider: enable it, fix the URL, add models. Keys stay on this machine.',
      'providers.empty': 'No providers yet.',
      'providers.emptyHint': 'Add a provider with its baseUrl and key, then probe for models.',
      'providers.models': '{n} models',
      'providers.enabled': 'enabled',
      'providers.disabled': 'disabled',
      'providers.enable': 'Enable',
      'providers.disable': 'Disable',
      'providers.keySaved': 'key saved',
      'providers.keyMissing': 'no key',
      'providers.headersSaved': 'headers saved',
      'providers.confirmDelete': 'Delete provider {id}? Unified models that reference it will fail to save.',
      'providers.editorNew': 'New provider',
      'providers.editorEdit': 'Edit provider',
      'field.id': 'ID',
      'field.label': 'Label',
      'field.baseUrl': 'Base URL',
      'field.apiKey': 'API key',
      'field.apiKeyHint': 'Saved; leave empty to keep it.',
      'field.apiKeyPlaceholder': 'sk-...',
      'field.apiKeyEnv': 'Key environment variable',
      'field.timeoutMs': 'Timeout (ms)',
      'field.headers': 'Headers (JSON)',
      'field.headersHint': 'Saved; leave empty to keep them.',
      'field.headersSaved': '{} (keep saved)',
      'field.enabled': 'Enable this provider',
      'field.models': 'Models',
      'field.modelsEmpty': 'No models yet; probe, then click a model name to add it.',
      'field.modelId': 'Model ID',
      'field.modelLabel': 'Label',
      'field.contextWindow': 'Context',
      'field.maxTokens': 'Max output',
      'field.modelEnabled': 'On',
      'field.strategy': 'Strategy',
      'field.candidates': 'Candidates',
      'field.candidateProvider': 'Provider',
      'field.candidateModel': 'Model',
      'field.candidateEmpty': 'No candidates yet; add one.',
      'field.chooseProvider': '(pick a provider)',
      'field.noModels': '(this provider has no models)',
      'field.gatewayEnabled': 'Gateway enabled',
      'field.port': 'Port (0 = auto)',
      'field.attempts': 'Attempts',
      'field.cooldownMs': 'Cooldown (ms)',
      'field.failureThreshold': 'Failure threshold',
      'field.providerId': 'Exposed provider id',
      'field.displayName': 'Display name',
      'models.hint': 'A unified model merges several upstream candidates behind one name, tried in order.',
      'models.empty': 'No unified models yet.',
      'models.emptyHint': 'You can skip this: Harness sees "provider/model" for every enabled upstream model.',
      'models.new': 'Add unified model',
      'models.edit': 'Edit unified model',
      'models.candidates': '{n} candidates',
      'models.strategyPriority': 'priority',
      'models.strategyRoundRobin': 'round-robin',
      'models.confirmDelete': 'Delete unified model {id}?',
      'models.catalog': 'Harness model list',
      'models.catalogHint': 'The names the Harness model picker shows.',
      'models.catalogEmpty': 'No model to expose yet.',
      'settings.title': 'Settings',
      'settings.hint': 'Written to the config document; effective after save.',
      'logs.title': 'Request log',
      'logs.empty': 'No calls yet.',
      'logs.emptyHint': 'Send one request from Harness and the time, upstream and latency show up here.',
      'logs.calls': 'calls',
      'logs.failureRate': 'failure rate',
      'logs.averageLatency': 'avg latency',
      'logs.time': 'Time',
      'logs.model': 'Model',
      'logs.upstream': 'Upstream',
      'logs.status': 'Status',
      'logs.latency': 'Latency',
      'logs.tokens': 'tokens in/out',
      'logs.ok': 'ok',
      'logs.failed': 'error',
      'logs.loading': 'Loading...',
      'health.title': 'cooling down',
      'health.failures': '{n} failures',
      'health.remaining': '{n} left',
      'notice.saved': 'Saved.',
      'notice.providerSaved': 'Provider saved.',
      'notice.providerDeleted': 'Provider deleted.',
      'notice.modelSaved': 'Unified model saved.',
      'notice.modelDeleted': 'Unified model deleted.',
      'notice.settingsSaved': 'Settings saved.',
      'notice.reordered': 'Candidate order updated.',
      'notice.probed': 'Probed: {n} models.',
      'notice.discovered': 'Fetched {n} models.',
      'discover.title': 'Available models',
      'discover.hint': 'Click a model name to add it below.',
      'discover.empty': 'Press Probe to ask the upstream for its model list.',
      'provider.discoverHint': 'Save a new provider before fetching its models.',
      'errors.load': 'Could not read the configuration',
      'errors.save': 'Save failed',
      'errors.idRequired': 'An ID is required.',
      'errors.candidates': 'At least one candidate (provider + model) is required.',
      'errors.headersJson': 'Headers must be valid JSON.',
      'errors.headersObject': 'Headers must be a JSON object.',
      'errors.headersValue': 'Header values must be strings: ',
      'errors.noModels': 'The upstream returned no models.',
      'errors.unknown': 'Unknown error',
      'error': 'Error',
    }

    const text = { dict: EN, localeId: 'en', listeners: new Set() }

    function t(key, params) {
      const dict = text.dict || EN
      let value = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key
      if (typeof value !== 'string') return key
      if (params) {
        for (const name of Object.keys(params)) value = value.split('{' + name + '}').join(String(params[name]))
      }
      return value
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

    /* ------------------------------------------------------------- 样式 */

    const BORDER = '1px solid var(--dsh-border-color, rgba(128,128,128,0.28))'
    const SOFT_BORDER = '1px solid var(--dsh-border-color, rgba(128,128,128,0.18))'
    const ACCENT = 'var(--dsh-accent-color, #19DDEB)'

    const STYLE = {
      wrap: { display: 'flex', flexDirection: 'column', gap: '14px', padding: '4px 0 8px' },
      stack: { display: 'flex', flexDirection: 'column', gap: '10px' },
      card: {
        border: BORDER,
        borderRadius: '10px',
        padding: '14px 16px',
        background: 'var(--dsh-card-background, rgba(128,128,128,0.04))'
      },
      cardHead: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      cardTitle: { fontSize: '14px', fontWeight: 600, margin: 0 },
      cardHint: { fontSize: '11px', opacity: 0.62, lineHeight: 1.5 },
      sectionTitle: { fontSize: '12px', fontWeight: 600, margin: '0 0 2px' },
      row: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      title: { fontSize: '15px', fontWeight: 600, margin: 0 },
      subtitle: { fontSize: '12px', opacity: 0.72, margin: '6px 0 0', lineHeight: 1.5 },
      meta: { fontSize: '12px', opacity: 0.78, lineHeight: 1.7 },
      grow: { flex: '1 1 auto' },
      dot: { width: '8px', height: '8px', borderRadius: '50%', display: 'inline-block' },
      button: {
        fontSize: '12px',
        padding: '4px 11px',
        borderRadius: '7px',
        border: BORDER,
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        lineHeight: 1.5
      },
      primary: {
        fontSize: '12px',
        padding: '4px 11px',
        borderRadius: '7px',
        border: '1px solid ' + ACCENT,
        background: ACCENT,
        color: '#06222a',
        cursor: 'pointer',
        fontWeight: 600,
        lineHeight: 1.5
      },
      dangerButton: {
        fontSize: '12px',
        padding: '4px 11px',
        borderRadius: '7px',
        border: '1px solid var(--dsh-border-color, rgba(128,128,128,0.32))',
        background: 'transparent',
        color: 'var(--dsh-error-color, #d94a4a)',
        cursor: 'pointer',
        lineHeight: 1.5
      },
      chipButton: {
        fontSize: '11px',
        padding: '2px 8px',
        borderRadius: '999px',
        border: '1px dashed ' + ACCENT,
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
      },
      input: {
        fontSize: '12px',
        padding: '5px 9px',
        borderRadius: '7px',
        border: '1px solid var(--dsh-border-color, rgba(128,128,128,0.32))',
        background: 'transparent',
        color: 'inherit',
        width: '100%',
        boxSizing: 'border-box'
      },
      inputShort: { maxWidth: '110px' },
      textarea: {
        fontSize: '12px',
        padding: '5px 9px',
        borderRadius: '7px',
        border: '1px solid var(--dsh-border-color, rgba(128,128,128,0.32))',
        background: 'transparent',
        color: 'inherit',
        width: '100%',
        minHeight: '58px',
        boxSizing: 'border-box',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        resize: 'vertical'
      },
      select: {
        fontSize: '12px',
        padding: '5px 9px',
        borderRadius: '7px',
        border: '1px solid var(--dsh-border-color, rgba(128,128,128,0.32))',
        background: 'transparent',
        color: 'inherit',
        width: '100%',
        boxSizing: 'border-box'
      },
      grid: { display: 'flex', flexWrap: 'wrap', gap: '10px 12px', marginTop: '10px' },
      field: { display: 'flex', flexDirection: 'column', gap: '4px', flex: '1 1 220px', minWidth: '150px' },
      fieldLabel: { fontSize: '11px', opacity: 0.68 },
      fieldHint: { fontSize: '11px', opacity: 0.55 },
      check: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer' },
      checkLabel: { opacity: 0.85 },
      tag: {
        fontSize: '11px',
        padding: '2px 7px',
        borderRadius: '999px',
        border: SOFT_BORDER,
        opacity: 0.85,
        whiteSpace: 'nowrap'
      },
      tagOk: { borderColor: 'rgba(47,191,113,0.55)', color: 'var(--dsh-success-color, #1f9d5c)', opacity: 1 },
      tagWarn: { borderColor: 'rgba(217,138,0,0.55)', color: 'var(--dsh-warning-color, #b06f00)', opacity: 1 },
      tagError: { borderColor: 'rgba(217,74,74,0.55)', color: 'var(--dsh-error-color, #d94a4a)', opacity: 1 },
      tagAccent: { borderColor: ACCENT, color: 'inherit', opacity: 1 },
      tagMuted: { opacity: 0.6 },
      warn: { fontSize: '12px', color: 'var(--dsh-warning-color, #d98a00)', lineHeight: 1.6 },
      error: { fontSize: '12px', color: 'var(--dsh-error-color, #d94a4a)', lineHeight: 1.6, marginTop: '6px' },
      notice: { fontSize: '12px', color: 'var(--dsh-success-color, #1f9d5c)', lineHeight: 1.6, marginTop: '6px' },
      list: { display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' },
      chips: { display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' },
      divider: { height: '1px', background: 'var(--dsh-border-color, rgba(128,128,128,0.18))', margin: '12px 0' },
      modelRow: {
        display: 'flex',
        gap: '8px',
        flexWrap: 'wrap',
        alignItems: 'flex-end',
        padding: '8px 0',
        borderBottom: SOFT_BORDER
      },
      modelRowEnd: { display: 'flex', alignItems: 'center', gap: '8px', paddingBottom: '5px' },
      candidateRow: { display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 0', flexWrap: 'wrap' },
      candidateIndex: { fontSize: '11px', opacity: 0.55, minWidth: '14px' },
      code: {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: '11px',
        opacity: 0.9,
        wordBreak: 'break-all'
      },
      tabs: { display: 'flex', gap: '4px', borderBottom: SOFT_BORDER, paddingBottom: '6px' },
      tab: {
        fontSize: '12px',
        padding: '5px 12px',
        borderRadius: '7px 7px 0 0',
        border: '1px solid transparent',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        opacity: 0.7
      },
      tabActive: {
        border: BORDER,
        borderBottomColor: 'transparent',
        background: 'var(--dsh-card-background, rgba(128,128,128,0.06))',
        opacity: 1,
        fontWeight: 600
      },
      tableWrap: { overflowX: 'auto', marginTop: '10px' },
      table: { width: '100%', borderCollapse: 'collapse', fontSize: '12px' },
      th: {
        textAlign: 'left',
        fontSize: '11px',
        fontWeight: 600,
        opacity: 0.65,
        padding: '4px 8px',
        borderBottom: BORDER,
        whiteSpace: 'nowrap'
      },
      td: {
        fontSize: '12px',
        padding: '4px 8px',
        borderBottom: SOFT_BORDER,
        verticalAlign: 'top',
        whiteSpace: 'nowrap'
      },
      health: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginTop: '10px' },
      healthTitle: { fontSize: '11px', opacity: 0.7 },
      healthItem: {
        fontSize: '11px',
        padding: '2px 8px',
        borderRadius: '6px',
        border: '1px solid rgba(217,138,0,0.5)',
        color: 'var(--dsh-warning-color, #b06f00)'
      },
      empty: { fontSize: '12px', opacity: 0.72, lineHeight: 1.7, margin: '6px 0 0' },
      actions: { display: 'flex', alignItems: 'center', gap: '8px', marginTop: '12px', flexWrap: 'wrap' }
    }

    /* ------------------------------------------------------------- 数据 */

    function isObject(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value)
    }

    function clone(value) {
      return JSON.parse(JSON.stringify(value))
    }

    function trim(value) {
      if (typeof value === 'string') return value.trim()
      if (value === undefined || value === null) return ''
      return String(value).trim()
    }

    function integer(value, fallback) {
      const raw = value === undefined || value === null ? '' : String(value)
      const number = Number.parseInt(raw, 10)
      return Number.isFinite(number) && number >= 0 ? Math.trunc(number) : fallback
    }

    function messageOf(problem) {
      if (problem && typeof problem.message === 'string' && problem.message.length > 0) return problem.message
      const value = String(problem === undefined || problem === null ? '' : problem)
      return value.length > 0 ? value : t('errors.unknown')
    }

    function errorText(body, fallback) {
      if (body && typeof body.message === 'string' && body.message.length > 0) return body.message
      if (body && typeof body.error === 'string' && body.error.length > 0) return body.error
      return fallback || t('errors.save')
    }

    async function request(url, method, payload) {
      const options = { method: method || 'GET', credentials: 'same-origin', headers: {} }
      if (payload !== undefined) {
        options.headers['content-type'] = 'application/json'
        options.body = JSON.stringify(payload)
      }
      const response = await fetch(url, options)
      let body = null
      try {
        body = await response.json()
      } catch (error) {
        body = null
      }
      if (!response.ok) throw new Error(errorText(body, 'HTTP ' + response.status))
      return body || {}
    }

    function parseHeaders(textValue) {
      const raw = trim(textValue)
      if (raw.length === 0) return {}
      let value
      try {
        value = JSON.parse(raw)
      } catch (error) {
        throw new Error(t('errors.headersJson'))
      }
      if (!isObject(value)) throw new Error(t('errors.headersObject'))
      const headers = {}
      for (const key of Object.keys(value)) {
        const entry = value[key]
        if (typeof entry === 'string') headers[key] = entry
        else if (typeof entry === 'number' || typeof entry === 'boolean') headers[key] = String(entry)
        else throw new Error(t('errors.headersValue') + key)
      }
      return headers
    }

    function pad2(value) {
      return value < 10 ? '0' + value : String(value)
    }

    function formatTime(ts) {
      const value = Number(ts)
      if (!Number.isFinite(value) || value <= 0) return '--:--:--'
      const date = new Date(value)
      return pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds())
    }

    function formatMs(value) {
      const number = Number(value)
      if (!Number.isFinite(number) || number <= 0) return '-'
      return number >= 1000 ? (number / 1000).toFixed(2) + ' s' : Math.round(number) + ' ms'
    }

    function formatRate(value) {
      const number = Number(value)
      return (Number.isFinite(number) ? number * 100 : 0).toFixed(1) + '%'
    }

    function formatCount(value) {
      const number = Number(value)
      return Number.isFinite(number) ? String(Math.round(number)) : '0'
    }

    function formatSeconds(until) {
      const value = Number(until)
      if (!Number.isFinite(value)) return '0s'
      return Math.max(0, Math.ceil((value - Date.now()) / 1000)) + 's'
    }

    function modelDraft(model) {
      return {
        id: model && typeof model.id === 'string' ? model.id : '',
        label: model && typeof model.label === 'string' ? model.label : '',
        contextWindow: model && model.contextWindow ? String(model.contextWindow) : '',
        maxTokens: model && model.maxTokens ? String(model.maxTokens) : '',
        enabled: !model || model.enabled !== false
      }
    }

    function providerDraft(provider) {
      if (!provider) {
        return {
          originalId: '',
          isNew: true,
          id: '',
          label: '',
          baseUrl: '',
          apiKey: '',
          apiKeyEnv: '',
          timeoutMs: '120000',
          headersText: '',
          keySaved: false,
          headersSaved: false,
          enabled: true,
          models: []
        }
      }
      return {
        originalId: provider.id || '',
        isNew: false,
        id: provider.id || '',
        label: provider.label || '',
        baseUrl: provider.baseUrl || '',
        apiKey: '',
        apiKeyEnv: provider.apiKeyEnv || '',
        timeoutMs: String(provider.timeoutMs || 120000),
        headersText: '',
        keySaved: provider.hasApiKey === true,
        headersSaved: provider.hasHeaders === true,
        enabled: provider.enabled !== false,
        models: (Array.isArray(provider.models) ? provider.models : []).map(modelDraft)
      }
    }

    function providerPayload(draft) {
      const id = trim(draft.id)
      if (id.length === 0) throw new Error(t('errors.idRequired'))
      return {
        id: id,
        label: trim(draft.label) || id,
        baseUrl: trim(draft.baseUrl),
        apiKey: trim(draft.apiKey),
        apiKeyEnv: trim(draft.apiKeyEnv),
        headers: parseHeaders(draft.headersText),
        enabled: draft.enabled !== false,
        timeoutMs: integer(draft.timeoutMs, 120000),
        models: (Array.isArray(draft.models) ? draft.models : [])
          .filter((row) => trim(row.id) || trim(row.label) || trim(row.contextWindow) || trim(row.maxTokens))
          .map((row) => ({
            id: trim(row.id),
            label: trim(row.label) || trim(row.id),
            contextWindow: integer(row.contextWindow, 0),
            maxTokens: integer(row.maxTokens, 0),
            enabled: row.enabled !== false
          }))
      }
    }

    function probePayload(draft) {
      return {
        provider: {
          id: trim(draft.id) || 'probe',
          baseUrl: trim(draft.baseUrl),
          apiKey: trim(draft.apiKey),
          apiKeyEnv: trim(draft.apiKeyEnv),
          headers: parseHeaders(draft.headersText)
        }
      }
    }

    function firstCandidate(providers) {
      for (const provider of providers) {
        const models = Array.isArray(provider.models) ? provider.models : []
        if (models.length > 0 && models[0] && models[0].id) return { provider: provider.id, model: models[0].id }
      }
      return { provider: providers.length > 0 ? providers[0].id || '' : '', model: '' }
    }

    function unifiedDraft(model, providers) {
      if (!model) {
        const list = Array.isArray(providers) ? providers : []
        return {
          originalId: '',
          isNew: true,
          id: '',
          label: '',
          strategy: 'priority',
          contextWindow: '',
          maxTokens: '',
          enabled: true,
          candidates: list.length > 0 ? [firstCandidate(list)] : []
        }
      }
      return {
        originalId: model.id || '',
        isNew: false,
        id: model.id || '',
        label: model.label || '',
        strategy: model.strategy === 'round-robin' ? 'round-robin' : 'priority',
        contextWindow: model.contextWindow ? String(model.contextWindow) : '',
        maxTokens: model.maxTokens ? String(model.maxTokens) : '',
        enabled: model.enabled !== false,
        candidates: (Array.isArray(model.candidates) ? model.candidates : []).map((candidate) => ({
          provider: candidate && typeof candidate.provider === 'string' ? candidate.provider : '',
          model: candidate && typeof candidate.model === 'string' ? candidate.model : ''
        }))
      }
    }

    function unifiedPayload(draft) {
      const id = trim(draft.id)
      if (id.length === 0) throw new Error(t('errors.idRequired'))
      const candidates = (Array.isArray(draft.candidates) ? draft.candidates : [])
        .filter((candidate) => trim(candidate.provider) && trim(candidate.model))
        .map((candidate) => ({ provider: trim(candidate.provider), model: trim(candidate.model) }))
      if (candidates.length === 0) throw new Error(t('errors.candidates'))
      return {
        id: id,
        label: trim(draft.label) || id,
        enabled: draft.enabled !== false,
        strategy: draft.strategy === 'round-robin' ? 'round-robin' : 'priority',
        contextWindow: integer(draft.contextWindow, 0),
        maxTokens: integer(draft.maxTokens, 0),
        candidates: candidates
      }
    }

    function settingsValues(config) {
      const gateway = config && isObject(config.gateway) ? config.gateway : {}
      const routing = config && isObject(config.routing) ? config.routing : {}
      return {
        providerId: config && config.providerId ? config.providerId : 'apiswitch',
        displayName: config && config.displayName ? config.displayName : 'APISwitch',
        gatewayEnabled: gateway.enabled !== false,
        port: String(gateway.port || 0),
        attempts: String(routing.attempts || 3),
        cooldownMs: String(routing.cooldownMs === 0 ? 0 : routing.cooldownMs || 30000),
        failureThreshold: String(routing.failureThreshold || 2)
      }
    }

    function shiftItem(list, index, delta) {
      const next = list.slice()
      const target = index + delta
      if (target < 0 || target >= next.length) return next
      const item = next[index]
      next[index] = next[target]
      next[target] = item
      return next
    }

    /* ------------------------------------------------------------- 小组件 */

    const TONES = { ok: STYLE.tagOk, warn: STYLE.tagWarn, error: STYLE.tagError, accent: STYLE.tagAccent, muted: STYLE.tagMuted }

    function Chip(props) {
      const tone = props.tone && TONES[props.tone] ? TONES[props.tone] : null
      return h('span', { style: tone ? Object.assign({}, STYLE.tag, tone) : STYLE.tag }, props.children)
    }

    function Btn(props) {
      const style = props.primary ? STYLE.primary : props.danger ? STYLE.dangerButton : STYLE.button
      return h(
        'button',
        {
          type: 'button',
          style: style,
          onClick: props.onClick,
          disabled: props.disabled === true,
          title: props.title || ''
        },
        props.children
      )
    }

    function Input(props) {
      return h('input', {
        type: props.type || 'text',
        style: props.short ? Object.assign({}, STYLE.input, STYLE.inputShort) : STYLE.input,
        value: props.value === undefined || props.value === null ? '' : String(props.value),
        placeholder: props.placeholder || '',
        spellCheck: false,
        autoComplete: props.type === 'password' ? 'new-password' : 'off',
        disabled: props.disabled === true,
        onChange: (event) => props.onChange(event.target.value)
      })
    }

    function TextArea(props) {
      return h('textarea', {
        style: STYLE.textarea,
        rows: props.rows || 3,
        value: props.value === undefined || props.value === null ? '' : String(props.value),
        placeholder: props.placeholder || '',
        spellCheck: false,
        disabled: props.disabled === true,
        onChange: (event) => props.onChange(event.target.value)
      })
    }

    function Select(props) {
      return h(
        'select',
        {
          style: STYLE.select,
          value: props.value === undefined || props.value === null ? '' : String(props.value),
          disabled: props.disabled === true,
          onChange: (event) => props.onChange(event.target.value)
        },
        props.children
      )
    }

    function Check(props) {
      return h(
        'label',
        { style: STYLE.check },
        h('input', {
          type: 'checkbox',
          checked: props.checked === true,
          disabled: props.disabled === true,
          onChange: (event) => props.onChange(event.target.checked)
        }),
        h('span', { style: STYLE.checkLabel }, props.label)
      )
    }

    function Field(props) {
      return h(
        'label',
        { style: STYLE.field },
        h('span', { style: STYLE.fieldLabel }, props.label),
        props.hint ? h('span', { style: STYLE.fieldHint }, props.hint) : null,
        props.children
      )
    }

    function CardHead(props) {
      return h(
        'div',
        { style: STYLE.cardHead },
        h('h4', { style: STYLE.cardTitle }, props.title),
        props.hint ? h('span', { style: STYLE.cardHint }, props.hint) : null,
        h('span', { style: STYLE.grow }),
        props.children
      )
    }

    /* ------------------------------------------------------------- 供应商 */

    function ProviderList(props) {
      const providers = props.providers
      if (providers.length === 0) {
        return h(
          'div',
          { style: STYLE.card },
          h('h4', { style: STYLE.cardTitle }, t('providers.empty')),
          h('p', { style: STYLE.empty }, t('providers.emptyHint')),
          h('div', { style: STYLE.actions }, h(Btn, { primary: true, onClick: props.onCreate }, t('action.add')))
        )
      }
      return h(
        'div',
        { style: STYLE.stack },
        h(
          'div',
          { style: STYLE.row },
          h('span', { style: STYLE.cardHint }, t('providers.hint')),
          h('span', { style: STYLE.grow }),
          h(Btn, { primary: true, onClick: props.onCreate, disabled: props.busy }, t('action.add'))
        ),
        providers.map((provider, index) => {
          const models = Array.isArray(provider.models) ? provider.models : []
          const enabled = provider.enabled !== false
          return h(
            'div',
            { key: 'provider-' + (provider.id || index), style: STYLE.card },
            h(
              'div',
              { style: STYLE.cardHead },
              h('h4', { style: STYLE.cardTitle }, provider.label || provider.id),
              h(Chip, { tone: 'accent' }, provider.id),
              h(Chip, { tone: enabled ? 'ok' : 'muted' }, enabled ? t('providers.enabled') : t('providers.disabled')),
              h(Chip, null, t('providers.models', { n: models.length })),
              provider.hasApiKey ? h(Chip, { tone: 'ok' }, t('providers.keySaved')) : h(Chip, { tone: 'warn' }, t('providers.keyMissing')),
              provider.hasHeaders ? h(Chip, { tone: 'muted' }, t('providers.headersSaved')) : null,
              h('span', { style: STYLE.grow }),
              h(Btn, { onClick: () => props.onToggle(index), disabled: props.busy }, enabled ? t('providers.disable') : t('providers.enable')),
              h(Btn, { onClick: () => props.onEdit(index), disabled: props.busy }, t('action.edit')),
              h(Btn, { danger: true, onClick: () => props.onDelete(index), disabled: props.busy }, t('action.remove'))
            ),
            h('div', { style: STYLE.meta }, h('code', { style: STYLE.code }, provider.baseUrl || '-'))
          )
        })
      )
    }

    function ProviderEditor(props) {
      const draft = props.draft
      const disabled = props.busy !== ''
      const set = (patch) => props.onDraft(Object.assign({}, draft, patch))
      const updateModel = (index, patch) => {
        set({
          models: draft.models.map((row, position) => (position === index ? Object.assign({}, row, patch) : row))
        })
      }
      const addModel = () => {
        set({ models: draft.models.concat([{ id: '', label: '', contextWindow: '', maxTokens: '', enabled: true }]) })
      }
      const removeModel = (index) => {
        set({ models: draft.models.filter((row, position) => position !== index) })
      }
      const addDiscovered = (id) => {
        if (draft.models.some((row) => row.id === id)) return
        set({ models: draft.models.concat([{ id: id, label: id, contextWindow: '', maxTokens: '', enabled: true }]) })
      }

      const rows = draft.models.map((row, index) =>
        h(
          'div',
          { key: 'model-row-' + index, style: STYLE.modelRow },
          h(Field, { label: t('field.modelId') }, h(Input, { value: row.id, disabled: disabled, onChange: (value) => updateModel(index, { id: value }) })),
          h(Field, { label: t('field.modelLabel') }, h(Input, { value: row.label, disabled: disabled, onChange: (value) => updateModel(index, { label: value }) })),
          h(Field, { label: t('field.contextWindow') }, h(Input, { value: row.contextWindow, short: true, disabled: disabled, onChange: (value) => updateModel(index, { contextWindow: value }) })),
          h(Field, { label: t('field.maxTokens') }, h(Input, { value: row.maxTokens, short: true, disabled: disabled, onChange: (value) => updateModel(index, { maxTokens: value }) })),
          h(
            'div',
            { style: STYLE.modelRowEnd },
            h(Check, { checked: row.enabled !== false, label: t('field.modelEnabled'), disabled: disabled, onChange: (value) => updateModel(index, { enabled: value }) }),
            h(Btn, { danger: true, disabled: disabled, onClick: () => removeModel(index) }, t('action.removeRow'))
          )
        )
      )

      return h(
        'div',
        { style: STYLE.card },
        h(
          CardHead,
          { title: draft.isNew ? t('providers.editorNew') : t('providers.editorEdit') },
          h(Btn, { onClick: props.onCancel, disabled: disabled }, t('action.close'))
        ),
        h(
          'div',
          { style: STYLE.grid },
          h(Field, { label: t('field.id') }, h(Input, { value: draft.id, disabled: disabled, onChange: (value) => set({ id: value }) })),
          h(Field, { label: t('field.label') }, h(Input, { value: draft.label, placeholder: draft.id, disabled: disabled, onChange: (value) => set({ label: value }) })),
          h(Field, { label: t('field.baseUrl') }, h(Input, { value: draft.baseUrl, placeholder: 'https://api.example.com/v1', disabled: disabled, onChange: (value) => set({ baseUrl: value }) })),
          h(
            Field,
            { label: t('field.apiKey'), hint: draft.keySaved ? t('field.apiKeyHint') : '' },
            h(Input, {
              type: 'password',
              value: draft.apiKey,
              placeholder: draft.keySaved ? t('field.apiKeyHint') : t('field.apiKeyPlaceholder'),
              disabled: disabled,
              onChange: (value) => set({ apiKey: value })
            })
          ),
          h(Field, { label: t('field.apiKeyEnv') }, h(Input, { value: draft.apiKeyEnv, placeholder: 'DEEPSEEK_API_KEY', disabled: disabled, onChange: (value) => set({ apiKeyEnv: value }) })),
          h(Field, { label: t('field.timeoutMs') }, h(Input, { value: draft.timeoutMs, short: true, disabled: disabled, onChange: (value) => set({ timeoutMs: value }) })),
          h(
            Field,
            { label: t('field.headers'), hint: draft.headersSaved ? t('field.headersHint') : '' },
            h(TextArea, {
              value: draft.headersText,
              placeholder: draft.headersSaved ? t('field.headersSaved') : '{}',
              disabled: disabled,
              onChange: (value) => set({ headersText: value })
            })
          )
        ),
        h(
          'div',
          { style: STYLE.actions },
          h(Check, { checked: draft.enabled !== false, label: t('field.enabled'), disabled: disabled, onChange: (value) => set({ enabled: value }) })
        ),
        h('div', { style: STYLE.divider }),
        h(
          'div',
          { style: STYLE.cardHead },
          h('h5', { style: STYLE.sectionTitle }, t('field.models')),
          h('span', { style: STYLE.grow }),
          h(Btn, { onClick: addModel, disabled: disabled }, t('action.addModel'))
        ),
        rows.length === 0 ? h('p', { style: STYLE.empty }, t('field.modelsEmpty')) : h('div', null, rows),
        h('div', { style: STYLE.divider }),
        h(
          'div',
          { style: STYLE.cardHead },
          h('h5', { style: STYLE.sectionTitle }, t('discover.title')),
          h('span', { style: STYLE.cardHint }, t('discover.hint')),
          h('span', { style: STYLE.grow }),
          h(Btn, { onClick: props.onProbe, disabled: disabled }, props.busy === 'probe' ? t('action.probing') : t('action.probe')),
          h(Btn, { onClick: props.onDiscover, disabled: disabled }, props.busy === 'discover' ? t('action.discovering') : t('action.discover'))
        ),
        draft.isNew ? h('p', { style: STYLE.cardHint }, t('provider.discoverHint')) : null,
        props.discovered.length === 0
          ? h('p', { style: STYLE.empty }, t('discover.empty'))
          : h(
              'div',
              { style: STYLE.chips },
              props.discovered.map((id) => h('button', { key: 'chip-' + id, type: 'button', style: STYLE.chipButton, onClick: () => addDiscovered(id) }, id))
            ),
        h(
          'div',
          { style: STYLE.actions },
          h(Btn, { primary: true, onClick: props.onSave, disabled: disabled }, t('action.save')),
          h(Btn, { onClick: props.onCancel, disabled: disabled }, t('action.cancel'))
        )
      )
    }

    function ProvidersPane(props) {
      if (props.draft) {
        return h(ProviderEditor, {
          draft: props.draft,
          busy: props.busy,
          discovered: props.discovered,
          onDraft: props.onDraft,
          onSave: props.onSave,
          onCancel: props.onCancel,
          onProbe: props.onProbe,
          onDiscover: props.onDiscover
        })
      }
      return h(ProviderList, {
        providers: props.providers,
        busy: props.busy,
        onCreate: props.onCreate,
        onEdit: props.onEdit,
        onDelete: props.onDelete,
        onToggle: props.onToggle
      })
    }

    /* ------------------------------------------------------------- 统一模型 */

    function UnifiedList(props) {
      const models = props.models
      if (models.length === 0) {
        return h(
          'div',
          { style: STYLE.card },
          h('h4', { style: STYLE.cardTitle }, t('models.empty')),
          h('p', { style: STYLE.empty }, t('models.emptyHint')),
          h('div', { style: STYLE.actions }, h(Btn, { primary: true, onClick: props.onCreate }, t('models.new')))
        )
      }
      return h(
        'div',
        { style: STYLE.stack },
        h(
          'div',
          { style: STYLE.row },
          h('span', { style: STYLE.cardHint }, t('models.hint')),
          h('span', { style: STYLE.grow }),
          h(Btn, { primary: true, onClick: props.onCreate, disabled: props.busy }, t('models.new'))
        ),
        models.map((model, index) => {
          const candidates = Array.isArray(model.candidates) ? model.candidates : []
          return h(
            'div',
            { key: 'unified-' + (model.id || index), style: STYLE.card },
            h(
              'div',
              { style: STYLE.cardHead },
              h('h4', { style: STYLE.cardTitle }, model.label || model.id),
              h(Chip, { tone: 'accent' }, model.id),
              h(Chip, { tone: model.enabled === false ? 'muted' : 'ok' }, model.strategy === 'round-robin' ? t('models.strategyRoundRobin') : t('models.strategyPriority')),
              h(Chip, null, t('models.candidates', { n: candidates.length })),
              model.enabled === false ? h(Chip, { tone: 'muted' }, t('providers.disabled')) : null,
              h('span', { style: STYLE.grow }),
              h(Btn, { onClick: () => props.onEdit(index), disabled: props.busy }, t('action.edit')),
              h(Btn, { danger: true, onClick: () => props.onDelete(index), disabled: props.busy }, t('action.remove'))
            ),
            h(
              'div',
              { style: { marginTop: '8px' } },
              candidates.map((candidate, position) =>
                h(
                  'div',
                  { key: 'candidate-' + position, style: STYLE.candidateRow },
                  h('span', { style: STYLE.candidateIndex }, String(position + 1)),
                  h('code', { style: STYLE.code }, candidate.provider + ' / ' + candidate.model),
                  h('span', { style: STYLE.grow }),
                  h(Btn, { title: t('action.up'), disabled: props.busy || position === 0, onClick: () => props.onShift(index, position, -1) }, '\u2191'),
                  h(Btn, { title: t('action.down'), disabled: props.busy || position === candidates.length - 1, onClick: () => props.onShift(index, position, 1) }, '\u2193'),
                  h(Btn, { danger: true, disabled: props.busy || candidates.length <= 1, onClick: () => props.onRemoveCandidate(index, position) }, '\u2715')
                )
              )
            )
          )
        })
      )
    }

    function UnifiedEditor(props) {
      const draft = props.draft
      const providers = props.providers
      const disabled = props.busy !== ''
      const set = (patch) => props.onDraft(Object.assign({}, draft, patch))
      const modelsOf = (providerId) => {
        const provider = providers.find((entry) => entry.id === providerId)
        return provider && Array.isArray(provider.models) ? provider.models : []
      }
      const updateCandidate = (index, patch) => {
        set({
          candidates: draft.candidates.map((row, position) => (position === index ? Object.assign({}, row, patch) : row))
        })
      }
      const addCandidate = () => {
        set({ candidates: draft.candidates.concat([firstCandidate(providers)]) })
      }
      const removeCandidate = (index) => {
        set({ candidates: draft.candidates.filter((row, position) => position !== index) })
      }

      const rows = draft.candidates.map((candidate, index) => {
        const models = modelsOf(candidate.provider)
        const providerOptions = [
          h('option', { key: 'empty-provider', value: '' }, t('field.chooseProvider')),
          ...providers.map((provider) => h('option', { key: 'provider-' + provider.id, value: provider.id }, provider.label || provider.id))
        ]
        const modelOptions = [
          h('option', { key: 'empty-model', value: '' }, models.length === 0 ? t('field.noModels') : t('field.chooseProvider')),
          ...models.map((model) => h('option', { key: 'model-' + model.id, value: model.id }, model.label || model.id))
        ]
        if (candidate.model && !models.some((model) => model.id === candidate.model)) {
          modelOptions.push(h('option', { key: 'kept-model', value: candidate.model }, candidate.model))
        }
        return h(
          'div',
          { key: 'candidate-row-' + index, style: STYLE.candidateRow },
          h('span', { style: STYLE.candidateIndex }, String(index + 1)),
          h(
            Field,
            { label: t('field.candidateProvider') },
            h(
              Select,
              {
                value: candidate.provider,
                disabled: disabled,
                onChange: (value) => {
                  const next = modelsOf(value)
                  updateCandidate(index, { provider: value, model: next.length > 0 ? next[0].id : '' })
                }
              },
              providerOptions
            )
          ),
          h(Field, { label: t('field.candidateModel') }, h(Select, { value: candidate.model, disabled: disabled, onChange: (value) => updateCandidate(index, { model: value }) }, modelOptions)),
          h(
            'div',
            { style: STYLE.modelRowEnd },
            h(Btn, { title: t('action.up'), disabled: disabled || index === 0, onClick: () => set({ candidates: shiftItem(draft.candidates, index, -1) }) }, '\u2191'),
            h(Btn, { title: t('action.down'), disabled: disabled || index === draft.candidates.length - 1, onClick: () => set({ candidates: shiftItem(draft.candidates, index, 1) }) }, '\u2193'),
            h(Btn, { danger: true, disabled: disabled || draft.candidates.length <= 1, onClick: () => removeCandidate(index) }, t('action.removeRow'))
          )
        )
      })

      return h(
        'div',
        { style: STYLE.card },
        h(
          CardHead,
          { title: draft.isNew ? t('models.new') : t('models.edit') },
          h(Btn, { onClick: props.onCancel, disabled: disabled }, t('action.close'))
        ),
        h(
          'div',
          { style: STYLE.grid },
          h(Field, { label: t('field.id') }, h(Input, { value: draft.id, disabled: disabled, onChange: (value) => set({ id: value }) })),
          h(Field, { label: t('field.label') }, h(Input, { value: draft.label, placeholder: draft.id, disabled: disabled, onChange: (value) => set({ label: value }) })),
          h(
            Field,
            { label: t('field.strategy') },
            h(
              Select,
              { value: draft.strategy, disabled: disabled, onChange: (value) => set({ strategy: value }) },
              h('option', { key: 'priority', value: 'priority' }, t('models.strategyPriority')),
              h('option', { key: 'round-robin', value: 'round-robin' }, t('models.strategyRoundRobin'))
            )
          ),
          h(Field, { label: t('field.contextWindow') }, h(Input, { value: draft.contextWindow, short: true, disabled: disabled, onChange: (value) => set({ contextWindow: value }) })),
          h(Field, { label: t('field.maxTokens') }, h(Input, { value: draft.maxTokens, short: true, disabled: disabled, onChange: (value) => set({ maxTokens: value }) })),
          h('div', { style: STYLE.modelRowEnd }, h(Check, { checked: draft.enabled !== false, label: t('field.enabled'), disabled: disabled, onChange: (value) => set({ enabled: value }) }))
        ),
        h('div', { style: STYLE.divider }),
        h(
          'div',
          { style: STYLE.cardHead },
          h('h5', { style: STYLE.sectionTitle }, t('field.candidates')),
          h('span', { style: STYLE.grow }),
          h(Btn, { onClick: addCandidate, disabled: disabled }, t('action.addCandidate'))
        ),
        draft.candidates.length === 0 ? h('p', { style: STYLE.empty }, t('field.candidateEmpty')) : h('div', null, rows),
        h(
          'div',
          { style: STYLE.actions },
          h(Btn, { primary: true, onClick: props.onSave, disabled: disabled }, t('action.save')),
          h(Btn, { onClick: props.onCancel, disabled: disabled }, t('action.cancel'))
        )
      )
    }

    function CatalogCard(props) {
      const catalog = Array.isArray(props.catalog) ? props.catalog : []
      return h(
        'div',
        { style: STYLE.card },
        h(
          'div',
          { style: STYLE.cardHead },
          h('h4', { style: STYLE.cardTitle }, t('models.catalog')),
          h('span', { style: STYLE.cardHint }, t('models.catalogHint'))
        ),
        catalog.length === 0
          ? h('p', { style: STYLE.empty }, t('models.catalogEmpty'))
          : h(
              'div',
              { style: STYLE.chips },
              catalog.slice(0, 24).map((entry) =>
                h(Chip, { key: 'catalog-' + entry.id, tone: 'muted' }, entry.id)
              ),
              catalog.length > 24 ? h(Chip, { tone: 'muted' }, '+' + (catalog.length - 24)) : null
            )
      )
    }

    /* ------------------------------------------------------------- 设置 */

    function SettingsCard(props) {
      const values = props.values
      const disabled = props.busy !== ''
      const set = (patch) => props.onChange(Object.assign({}, values, patch))
      return h(
        'div',
        { style: STYLE.card },
        h(
          'div',
          { style: STYLE.cardHead },
          h('h4', { style: STYLE.cardTitle }, t('settings.title')),
          h('span', { style: STYLE.cardHint }, t('settings.hint')),
          h('span', { style: STYLE.grow }),
          props.dirty ? h(Btn, { onClick: props.onReset, disabled: disabled }, t('action.reset')) : null,
          h(Btn, { primary: true, onClick: props.onSave, disabled: disabled || !props.dirty }, t('action.save'))
        ),
        h(
          'div',
          { style: STYLE.grid },
          h(Field, { label: t('field.providerId') }, h(Input, { value: values.providerId, disabled: disabled, onChange: (value) => set({ providerId: value }) })),
          h(Field, { label: t('field.displayName') }, h(Input, { value: values.displayName, disabled: disabled, onChange: (value) => set({ displayName: value }) })),
          h(Field, { label: t('field.port') }, h(Input, { value: values.port, short: true, disabled: disabled, onChange: (value) => set({ port: value }) })),
          h(Field, { label: t('field.attempts') }, h(Input, { value: values.attempts, short: true, disabled: disabled, onChange: (value) => set({ attempts: value }) })),
          h(Field, { label: t('field.cooldownMs') }, h(Input, { value: values.cooldownMs, short: true, disabled: disabled, onChange: (value) => set({ cooldownMs: value }) })),
          h(Field, { label: t('field.failureThreshold') }, h(Input, { value: values.failureThreshold, short: true, disabled: disabled, onChange: (value) => set({ failureThreshold: value }) })),
          h(
            'div',
            { style: STYLE.modelRowEnd },
            h(Check, { checked: values.gatewayEnabled !== false, label: t('field.gatewayEnabled'), disabled: disabled, onChange: (value) => set({ gatewayEnabled: value }) })
          )
        )
      )
    }

    function UnifiedPane(props) {
      const values = props.settingsValues
      return h(
        'div',
        { style: STYLE.stack },
        props.draft
          ? h(UnifiedEditor, {
              draft: props.draft,
              providers: props.providers,
              busy: props.busy,
              onDraft: props.onDraft,
              onSave: props.onSave,
              onCancel: props.onCancel
            })
          : h(UnifiedList, {
              models: props.models,
              busy: props.busy,
              onCreate: props.onCreate,
              onEdit: props.onEdit,
              onDelete: props.onDelete,
              onShift: props.onShift,
              onRemoveCandidate: props.onRemoveCandidate
            }),
        h(CatalogCard, { catalog: props.catalog }),
        h(SettingsCard, {
          values: values,
          dirty: props.settingsDirty,
          busy: props.busy,
          onChange: props.onSettingsChange,
          onSave: props.onSettingsSave,
          onReset: props.onSettingsReset
        })
      )
    }

    /* ------------------------------------------------------------- 日志 */

    function LogsPane(props) {
      const logs = props.logs
      const records = logs && Array.isArray(logs.records) ? logs.records : []
      const summary = logs && logs.summary ? logs.summary : null
      return h(
        'div',
        { style: STYLE.card },
        h(
          'div',
          { style: STYLE.cardHead },
          h('h4', { style: STYLE.cardTitle }, t('logs.title')),
          summary
            ? h(Chip, null, t('logs.calls') + ' ' + formatCount(summary.calls))
            : null,
          summary ? h(Chip, { tone: summary.failed > 0 ? 'warn' : 'ok' }, t('logs.failureRate') + ' ' + formatRate(summary.failureRate)) : null,
          summary ? h(Chip, null, t('logs.averageLatency') + ' ' + formatMs(summary.averageLatencyMs)) : null,
          h('span', { style: STYLE.grow }),
          h(Btn, { onClick: props.onRefresh, disabled: props.busy }, props.busy ? t('logs.loading') : t('action.refresh'))
        ),
        records.length === 0
          ? h('div', null, h('p', { style: STYLE.empty }, t('logs.empty')), h('p', { style: STYLE.cardHint }, t('logs.emptyHint')))
          : h(
              'div',
              { style: STYLE.tableWrap },
              h(
                'table',
                { style: STYLE.table },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', { style: STYLE.th }, t('logs.time')),
                    h('th', { style: STYLE.th }, t('logs.model')),
                    h('th', { style: STYLE.th }, t('logs.upstream')),
                    h('th', { style: STYLE.th }, t('logs.status')),
                    h('th', { style: STYLE.th }, t('logs.latency')),
                    h('th', { style: STYLE.th }, t('logs.tokens'))
                  )
                ),
                h(
                  'tbody',
                  null,
                  records.map((record, index) => {
                    const usage = record && isObject(record.usage) ? record.usage : null
                    const upstream = record && record.provider ? record.provider + ' \u2192 ' + (record.upstreamModel || record.model || '-') : record && record.upstreamModel ? record.upstreamModel : '-'
                    return h(
                      'tr',
                      { key: 'log-' + index },
                      h('td', { style: STYLE.td }, formatTime(record && record.ts)),
                      h('td', { style: STYLE.td }, h('code', { style: STYLE.code }, (record && record.model) || '-')),
                      h('td', { style: STYLE.td }, h('code', { style: STYLE.code }, upstream)),
                      h('td', { style: STYLE.td }, h(Chip, { tone: record && record.ok ? 'ok' : 'error' }, record && record.ok ? t('logs.ok') : t('logs.failed'))),
                      h('td', { style: STYLE.td }, formatMs(record && record.latencyMs)),
                      h('td', { style: STYLE.td }, usage ? formatCount(usage.inputTokens) + ' / ' + formatCount(usage.outputTokens) : '-')
                    )
                  })
                )
              )
            )
      )
    }

    /* ------------------------------------------------------------- 面板 */

    function Panel() {
      useText()
      const [data, setData] = useState(null)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [busy, setBusy] = useState('')
      const [tab, setTab] = useState('providers')
      const [draft, setDraft] = useState(null)
      const [unified, setUnified] = useState(null)
      const [discovered, setDiscovered] = useState([])
      const [logs, setLogs] = useState(null)
      const [logsBusy, setLogsBusy] = useState(false)
      const [settings, setSettings] = useState(null)

      const config = data && isObject(data.config) ? data.config : null
      const providers = config && Array.isArray(config.providers) ? config.providers : []
      const unifiedModels = config && Array.isArray(config.unifiedModels) ? config.unifiedModels : []
      const catalog = data && Array.isArray(data.catalog) ? data.catalog : []
      const upstream = Boolean(data && data.hasUpstream)
      const health = data && Array.isArray(data.health) ? data.health.filter((item) => item && item.cooling === true) : []

      const load = useCallback(async () => {
        try {
          const body = await request(STATE_URL, 'GET')
          setData(body)
          setError('')
          return body
        } catch (problem) {
          setError(messageOf(problem))
          return null
        }
      }, [])

      const loadLogs = useCallback(async () => {
        setLogsBusy(true)
        try {
          const body = await request(LOGS_URL, 'GET')
          setLogs({ records: Array.isArray(body.records) ? body.records : [], summary: body.summary || null })
          setError('')
        } catch (problem) {
          setError(messageOf(problem))
        } finally {
          setLogsBusy(false)
        }
      }, [])

      useEffect(() => {
        load()
      }, [load])

      useEffect(() => {
        if (tab === 'logs' && logs === null) loadLogs()
      }, [tab, logs, loadLogs])

      const run = async (label, task) => {
        setBusy(label)
        setError('')
        setNotice('')
        try {
          const message = await task()
          if (typeof message === 'string' && message.length > 0) setNotice(message)
        } catch (problem) {
          setError(messageOf(problem))
        } finally {
          setBusy('')
        }
      }

      const persist = async (next) => {
        const body = await request(CONFIG_URL, 'PUT', next)
        if (body && body.ok === false) throw new Error(errorText(body))
        await load()
        return body
      }

      const workingConfig = () => {
        if (!config) throw new Error(t('errors.load'))
        const next = clone(config)
        if (!Array.isArray(next.providers)) next.providers = []
        if (!Array.isArray(next.unifiedModels)) next.unifiedModels = []
        return next
      }

      /* 供应商动作 */

      const openProvider = (index) => {
        if (index === undefined) setDraft(providerDraft(null))
        else setDraft(providerDraft(providers[index]))
        setDiscovered([])
        setError('')
        setNotice('')
      }

      const closeProvider = () => {
        setDraft(null)
        setDiscovered([])
      }

      const saveProvider = () => {
        if (!draft) return undefined
        const current = draft
        return run('provider-save', async () => {
          const next = workingConfig()
          const record = providerPayload(current)
          const index = current.isNew ? -1 : next.providers.findIndex((entry) => entry.id === current.originalId)
          if (index >= 0) next.providers[index] = record
          else next.providers.push(record)
          await persist(next)
          setDraft(null)
          setDiscovered([])
          return t('notice.providerSaved')
        })
      }

      const toggleProvider = (index) => {
        const entry = providers[index]
        if (!entry) return undefined
        return run('provider-toggle', async () => {
          const next = workingConfig()
          const target = next.providers.find((provider) => provider.id === entry.id)
          if (!target) throw new Error(t('errors.load'))
          target.enabled = target.enabled === false
          await persist(next)
          return t('notice.saved')
        })
      }

      const deleteProvider = (index) => {
        const entry = providers[index]
        if (!entry) return undefined
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('providers.confirmDelete', { id: entry.id }))) return undefined
        return run('provider-delete', async () => {
          const next = workingConfig()
          next.providers = next.providers.filter((provider) => provider.id !== entry.id)
          await persist(next)
          setDraft(null)
          setDiscovered([])
          return t('notice.providerDeleted')
        })
      }

      const probeDraft = () => {
        if (!draft) return undefined
        const current = draft
        return run('probe', async () => {
          const body = await request(PROBE_URL, 'POST', probePayload(current))
          if (body && body.ok === false) throw new Error(errorText(body))
          const models = Array.isArray(body.models) ? body.models : []
          setDiscovered(models)
          await load()
          if (models.length === 0) return t('errors.noModels')
          return t('notice.probed', { n: models.length })
        })
      }

      const discoverDraft = () => {
        if (!draft) return undefined
        const current = draft
        if (current.isNew) return probeDraft()
        return run('discover', async () => {
          const body = await request(DISCOVER_URL, 'POST', { providerId: current.originalId })
          if (body && body.ok === false) throw new Error(errorText(body))
          const models = Array.isArray(body.models) ? body.models : []
          setDiscovered(models)
          await load()
          if (models.length === 0) return t('errors.noModels')
          return t('notice.discovered', { n: models.length })
        })
      }

      /* 统一模型动作 */

      const openUnified = (index) => {
        if (index === undefined) setUnified(unifiedDraft(null, providers))
        else setUnified(unifiedDraft(unifiedModels[index], providers))
        setError('')
        setNotice('')
      }

      const saveUnified = () => {
        if (!unified) return undefined
        const current = unified
        return run('model-save', async () => {
          const next = workingConfig()
          const record = unifiedPayload(current)
          const index = current.isNew ? -1 : next.unifiedModels.findIndex((entry) => entry.id === current.originalId)
          if (index >= 0) next.unifiedModels[index] = record
          else next.unifiedModels.push(record)
          await persist(next)
          setUnified(null)
          return t('notice.modelSaved')
        })
      }

      const deleteUnified = (index) => {
        const entry = unifiedModels[index]
        if (!entry) return undefined
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('models.confirmDelete', { id: entry.id }))) return undefined
        return run('model-delete', async () => {
          const next = workingConfig()
          next.unifiedModels = next.unifiedModels.filter((model) => model.id !== entry.id)
          await persist(next)
          setUnified(null)
          return t('notice.modelDeleted')
        })
      }

      const shiftCandidate = (modelIndex, candidateIndex, delta) => {
        const entry = unifiedModels[modelIndex]
        if (!entry) return undefined
        return run('candidate-shift', async () => {
          const next = workingConfig()
          const target = next.unifiedModels.find((model) => model.id === entry.id)
          if (!target) throw new Error(t('errors.load'))
          target.candidates = shiftItem(target.candidates, candidateIndex, delta)
          await persist(next)
          return t('notice.reordered')
        })
      }

      const removeCandidate = (modelIndex, candidateIndex) => {
        const entry = unifiedModels[modelIndex]
        if (!entry) return undefined
        return run('candidate-remove', async () => {
          const next = workingConfig()
          const target = next.unifiedModels.find((model) => model.id === entry.id)
          if (!target) throw new Error(t('errors.load'))
          target.candidates = target.candidates.filter((candidate, position) => position !== candidateIndex)
          await persist(next)
          return t('notice.reordered')
        })
      }

      /* 设置动作 */

      const currentSettings = settings || settingsValues(config)
      const saveSettings = () => {
        const values = currentSettings
        return run('settings-save', async () => {
          const next = workingConfig()
          next.providerId = trim(values.providerId)
          next.displayName = trim(values.displayName)
          next.gateway = { enabled: values.gatewayEnabled !== false, port: integer(values.port, 0) }
          next.routing = {
            attempts: integer(values.attempts, 3),
            cooldownMs: integer(values.cooldownMs, 30000),
            failureThreshold: integer(values.failureThreshold, 2)
          }
          await persist(next)
          setSettings(null)
          return t('notice.settingsSaved')
        })
      }

      const providerActions = {
        onCreate: () => openProvider(undefined),
        onEdit: (index) => openProvider(index),
        onDelete: deleteProvider,
        onToggle: toggleProvider,
        onDraft: setDraft,
        onSave: saveProvider,
        onCancel: closeProvider,
        onProbe: probeDraft,
        onDiscover: discoverDraft
      }

      const unifiedActions = {
        onCreate: () => openUnified(undefined),
        onEdit: (index) => openUnified(index),
        onDelete: deleteUnified,
        onShift: shiftCandidate,
        onRemoveCandidate: removeCandidate,
        onDraft: setUnified,
        onSave: saveUnified,
        onCancel: () => setUnified(null),
        onSettingsChange: setSettings,
        onSaveSettings: saveSettings,
        onResetSettings: () => setSettings(null)
      }

      const body =
        tab === 'providers'
          ? h(ProvidersPane, {
              providers: providers,
              draft: draft,
              busy: busy,
              discovered: discovered,
              onCreate: providerActions.onCreate,
              onEdit: providerActions.onEdit,
              onDelete: providerActions.onDelete,
              onToggle: providerActions.onToggle,
              onDraft: providerActions.onDraft,
              onSave: providerActions.onSave,
              onCancel: providerActions.onCancel,
              onProbe: providerActions.onProbe,
              onDiscover: providerActions.onDiscover
            })
          : tab === 'models'
            ? h(UnifiedPane, {
                models: unifiedModels,
                providers: providers,
                catalog: catalog,
                draft: unified,
                busy: busy,
                settingsValues: currentSettings,
                settingsDirty: settings !== null,
                onCreate: unifiedActions.onCreate,
                onEdit: unifiedActions.onEdit,
                onDelete: unifiedActions.onDelete,
                onShift: unifiedActions.onShift,
                onRemoveCandidate: unifiedActions.onRemoveCandidate,
                onDraft: unifiedActions.onDraft,
                onSave: unifiedActions.onSave,
                onCancel: unifiedActions.onCancel,
                onSettingsChange: unifiedActions.onSettingsChange,
                onSettingsSave: unifiedActions.onSaveSettings,
                onSettingsReset: unifiedActions.onResetSettings
              })
            : h(LogsPane, { logs: logs, busy: logsBusy, onRefresh: loadLogs })

      return h(
        'div',
        { style: STYLE.wrap },
        h(
          'div',
          { style: STYLE.card },
          h(
            'div',
            { style: STYLE.row },
            h('span', { style: Object.assign({}, STYLE.dot, { background: upstream ? '#2fbf71' : 'rgba(140,140,140,0.55)' }) }),
            h('h3', { style: STYLE.title }, t('title')),
            h(Chip, { tone: upstream ? 'ok' : 'muted' }, upstream ? t('header.upstream') : t('header.noUpstream')),
            config && config.providerId ? h(Chip, { tone: 'accent' }, t('header.providerId', { id: config.providerId })) : null,
            h('span', { style: STYLE.grow }),
            h(Btn, { primary: true, disabled: busy === 'refresh', onClick: () => run('refresh', load) }, busy === 'refresh' ? t('action.refreshing') : t('action.refresh'))
          ),
          h('p', { style: STYLE.subtitle }, t('description')),
          health.length === 0
            ? null
            : h(
                'div',
                { style: STYLE.health },
                h('span', { style: STYLE.healthTitle }, t('health.title')),
                health.map((item) =>
                  h(
                    'span',
                    { key: 'health-' + item.key, style: STYLE.healthItem },
                    h('code', { style: STYLE.code }, item.key),
                    ' · ' + t('health.failures', { n: item.failures }) + ' · ' + t('health.remaining', { n: formatSeconds(item.until) })
                  )
                )
              ),
          notice ? h('div', { style: STYLE.notice }, notice) : null,
          error ? h('div', { style: STYLE.error }, t('error') + ': ' + error) : null
        ),
        h(
          'div',
          { style: STYLE.tabs },
          [['providers', 'tab.providers'], ['models', 'tab.models'], ['logs', 'tab.logs']].map((entry) => {
            const active = tab === entry[0]
            return h(
              'button',
              {
                key: entry[0],
                type: 'button',
                style: active ? Object.assign({}, STYLE.tab, STYLE.tabActive) : STYLE.tab,
                onClick: () => setTab(entry[0])
              },
              t(entry[1])
            )
          })
        ),
        body
      )
    }

    function apply(ctx) {
      if (!bindLocale(ctx)) {
        try {
          if (typeof ctx.inject === 'function') ctx.inject(['locale'], () => bindLocale(ctx))
        } catch (error) {
          console.warn('[apiswitch] locale wait failed:', error && error.message ? error.message : error)
        }
      }
      const slots = typeof ctx.get === 'function' ? ctx.get('slots') : ctx.slots
      if (!slots) {
        console.warn('[apiswitch] slots service unavailable; the panel stays unregistered')
        return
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
