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
    const useRef = React.useRef
    const useEffect = React.useEffect
    const useCallback = React.useCallback
    const profileUI = createAPISwitchProfileUI(require,
      () => { const saved = readStatsWindow(); return { ...saved, range: saved.range === 'today' ? 'day' : saved.range } },
      (saved) => saveStatsWindow({ ...saved, range: saved.range === 'day' ? 'today' : saved.range }))

    const NS = 'apiswitch'
    const STATE_URL = '/api/apiswitch/state'
    const CONFIG_URL = '/api/apiswitch/config'
    const PROBE_URL = '/api/apiswitch/probe'
    const DISCOVER_URL = '/api/apiswitch/discover'
    const IMPORT_DSH_URL = '/api/apiswitch/import-dsh'
    const LOGS_URL = '/api/apiswitch/logs?limit=200'
    const STATS_URL = '/api/apiswitch/stats'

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
      'action.copyProvider': '复制',
      'providers.independentKey': '使用独立 API Key',
      'providers.independentHint': '接口地址会优先沿用原供应商；请填写副本的 API Key，保存后由 APISwitch 独立连接。',
      'errors.independentKey': '请填写接口地址和独立 API Key（或密钥环境变量）。',
      'notice.providerCopied': '已复制供应商，副本仅在 APISwitch 内使用。',
      'action.importDsh': '导入 DSH 供应商与模型',
      'notice.importDsh': '已同步 {providers} 个供应商，新增 {models} 个模型；跳过 {skipped} 个供应商。',
      'providers.dsh': '使用 DSH 原有配置',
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
      'tab.stats': '统计',
      'tab.profile': '用量统计',
      'stats.apiswitch': '故障转移统计',
      'stats.profileSource': 'DSH 用量由 dsh-profile-stats 提供；请保持该插件启用。',
      'stats.relay': '中转用量',
      'stats.direct': '供应商用量',
      'stats.relaySource': '中转用量来自 APISwitch 保留日志，按实际最终供应商归集；缺少用量的记录不计入 Token。',
      'stats.rawSource': '原始用量按供应商合并直接调用与 APISwitch 中转；中转用量是原始用量的一部分，请勿将两个模块相加。需启用 dsh-profile-stats。',
      'stats.reported': '已记录用量的请求：{reported} / {calls}',
      'stats.unattributed': '无法归属',
      'stats.splitHint': '中转用量展示 APISwitch 实际使用的供应商；原始用量将中转和其他调用归入原供应商。',
      'stats.fullReport': '查看完整 DSH 报告（包含以上两类）',
      'stats.hideReport': '收起完整 DSH 报告',
      'stats.cacheRead': '缓存读取',
      'stats.cacheWrite': '缓存写入',
      'stats.loadingProfile': '正在读取 DSH 用量…',
      'stats.profileError': '无法读取 DSH 用量，请确认 dsh-profile-stats 已启用。',
      'stats.profileScanning': 'DSH 会话仍在扫描，统计暂未完整。',
      'stats.overview': '用量概览',
      'stats.recorded': '已记录 Token',
      'stats.input': '输入',
      'stats.output': '输出',
      'stats.providerBreakdown': '供应商分布',
      'stats.noUsage': '当前时段暂无用量',
      'stats.totalRequests': '请求结果',
      'stats.trend': '每日用量',
      'stats.trendHint': '所选范围内最近 30 个有记录的日期',
      'stats.providersUsed': '有用量供应商',
      'stats.selectedPeriod': '统计范围已保存',
      'stats.rawIncludesRelay': '包含直接调用与中转调用；中转用量是本页的一部分，请勿重复相加。',
      'stats.activity': '用量日历',
      'stats.activityHint': '所选范围内最近 12 周；颜色越深，记录的 Token 越多。',
      'stats.activityMissing': '未记录',
      'stats.composition': 'Token 构成',
      'stats.modelsBreakdown': '模型分布',
      'stats.modelsHint': '仅包含可识别模型的用量；历史记录可能缺少明细。',
      'stats.coverage': '数据覆盖',
      'stats.coverageHint': '上游未报告用量或旧日志缺失时，统计可能不完整。',
      'stats.cacheHit': '缓存读取占输入',
      'stats.activeDays': '有用量记录的天数',
      'stats.today': '今天',
      'stats.week': '本周',
      'stats.month': '本月',
      'stats.all': '保留记录',
      'stats.custom': '固定日期',
      'stats.from': '开始日期',
      'stats.to': '结束日期',
      'stats.invalidRange': '请选择有效的开始和结束日期。',
      'stats.savedRange': '统计范围保存在当前设备上。',
      'stats.scope': '仅统计 APISwitch 保留的请求日志；轮转删除的历史不计入。Token 计入最终候选，旧记录可能缺少用量或尝试明细。',
      'stats.calls': '请求',
      'stats.success': '最终成功',
      'stats.failovers': '发生切换',
      'stats.tokens': 'Token 入 / 出',
      'stats.providers': '供应商',
      'stats.models': '统一模型',
      'stats.attempts': '尝试',
      'stats.failedAttempts': '失败尝试',
      'stats.finalCalls': '最终候选',
      'stats.empty': '此范围没有记录。',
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
      'settings.rateLimit': '429 限流冷却逐次增加：1 分钟、5 分钟、半小时、1 小时、5 小时、下一个本地零点、24 小时、7 天；成功后重置。',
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
      'logs.attempts': '切换明细',
      'logs.afterOutput': '输出后失败',
      'logs.noDetails': '历史记录无明细',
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
      'action.copyProvider': 'Copy',
      'providers.independentKey': 'Use a separate API key',
      'providers.independentHint': 'Enter an OpenAI-compatible endpoint and API key for this copy.',
      'errors.independentKey': 'Enter an endpoint and a separate API key or key environment variable.',
      'notice.providerCopied': 'Provider copied for use within APISwitch.',
      'action.importDsh': 'Import DSH providers and models',
      'notice.importDsh': 'Synced {providers} providers, added {models} models; skipped {skipped} providers.',
      'providers.dsh': 'Uses DSH configuration',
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
      'tab.stats': 'Statistics',
      'tab.profile': 'Usage',
      'stats.apiswitch': 'Failover stats',
      'stats.profileSource': 'DSH usage is provided by dsh-profile-stats; keep that plugin enabled.',
      'stats.relay': 'APISwitch routed usage',
      'stats.direct': 'Original provider usage',
      'stats.relaySource': 'Routed usage comes from retained APISwitch logs and is attributed to the final provider; requests with missing usage are excluded from token totals.',
      'stats.rawSource': 'Original usage combines direct and APISwitch calls by provider. Routed usage is a subset; do not add the two cards. Requires dsh-profile-stats.',
      'stats.reported': 'Requests with recorded usage: {reported} / {calls}',
      'stats.unattributed': 'Unattributed',
      'stats.splitHint': 'Routed usage shows the providers used by APISwitch; original usage combines routed and other calls under the original providers.',
      'stats.fullReport': 'Show full DSH report (includes both groups)',
      'stats.hideReport': 'Hide full DSH report',
      'stats.cacheRead': 'Cache read',
      'stats.cacheWrite': 'Cache write',
      'stats.loadingProfile': 'Loading DSH usage…',
      'stats.profileError': 'Cannot load DSH usage. Make sure dsh-profile-stats is enabled.',
      'stats.profileScanning': 'DSH sessions are still being scanned; totals are incomplete.',
      'stats.overview': 'Usage overview',
      'stats.recorded': 'Recorded tokens',
      'stats.input': 'Input',
      'stats.output': 'Output',
      'stats.providerBreakdown': 'Provider breakdown',
      'stats.noUsage': 'No usage in this period',
      'stats.totalRequests': 'Request outcomes',
      'stats.trend': 'Daily usage',
      'stats.trendHint': 'Last 30 recorded dates in the selected range',
      'stats.providersUsed': 'Providers with usage',
      'stats.selectedPeriod': 'Range saved on this device',
      'stats.rawIncludesRelay': 'Includes direct and routed calls. Routed usage is a subset; do not add the pages together.',
      'stats.activity': 'Usage calendar',
      'stats.activityHint': 'Last 12 weeks within the selected range; darker cells represent more recorded tokens.',
      'stats.activityMissing': 'Not recorded',
      'stats.composition': 'Token breakdown',
      'stats.modelsBreakdown': 'Model breakdown',
      'stats.modelsHint': 'Only usage with an identifiable model is included; older records may lack details.',
      'stats.coverage': 'Data coverage',
      'stats.coverageHint': 'Totals may be incomplete when providers do not report usage or older logs are missing.',
      'stats.cacheHit': 'Cache read share of input',
      'stats.activeDays': 'Days with recorded usage',
      'stats.today': 'Today',
      'stats.week': 'This week',
      'stats.month': 'This month',
      'stats.all': 'Retained logs',
      'stats.custom': 'Fixed dates',
      'stats.from': 'Start date',
      'stats.to': 'End date',
      'stats.invalidRange': 'Choose a valid start and end date.',
      'stats.savedRange': 'The statistics range is saved on this device.',
      'stats.scope': 'Only retained APISwitch request logs are counted; rotated-out history is excluded. Tokens are attributed to the final candidate. Older records may lack usage or attempt details.',
      'stats.calls': 'Requests',
      'stats.success': 'Final success',
      'stats.failovers': 'Failovers',
      'stats.tokens': 'Tokens in / out',
      'stats.providers': 'Providers',
      'stats.models': 'Unified models',
      'stats.attempts': 'Attempts',
      'stats.failedAttempts': 'Failed attempts',
      'stats.finalCalls': 'Final candidate',
      'stats.empty': 'No records in this range.',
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
      'settings.rateLimit': '429 cooldown escalates: 1 min, 5 min, 30 min, 1 hour, 5 hours, next local midnight, 24 hours, 7 days; success resets it.',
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
      'logs.attempts': 'Attempts',
      'logs.afterOutput': 'Failed after output',
      'logs.noDetails': 'No details for older records',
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
      tabs: { display: 'flex', flexWrap: 'wrap', gap: '4px', borderBottom: SOFT_BORDER, paddingBottom: '6px' },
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
      dashboard: { display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 },
      dashboardHeader: { border: SOFT_BORDER, borderRadius: '14px', padding: '18px 20px', background: 'var(--dsw-alias-bg-layer-1, var(--dsh-card-background, rgba(128,128,128,0.04)))' },
      dashboardTitle: { fontSize: '18px', fontWeight: 700, margin: 0, letterSpacing: '-0.02em' },
      dashboardSubtitle: { fontSize: '12px', opacity: 0.66, margin: '7px 0 0', lineHeight: 1.6 },
      dashboardControls: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      dashboardGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 310px), 1fr))', gap: '14px' },
      dashboardKpis: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: '12px' },
      dashboardColumns: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: '14px' },
      dashboardCard: { border: SOFT_BORDER, borderRadius: '14px', padding: '18px 20px', background: 'var(--dsw-alias-bg-layer-1, var(--dsh-card-background, rgba(128,128,128,0.04)))', minWidth: 0 },
      dashboardLabel: { fontSize: '12px', opacity: 0.68, margin: 0, lineHeight: 1.4 },
      dashboardValue: { fontSize: 'clamp(23px, 3vw, 32px)', fontWeight: 700, lineHeight: 1.2, letterSpacing: '-0.025em', fontVariantNumeric: 'tabular-nums', margin: '9px 0 0', overflowWrap: 'anywhere' },
      dashboardMetrics: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', marginTop: '18px' },
      dashboardMetric: { minWidth: 0, padding: '10px 12px', borderRadius: '9px', background: 'var(--dsw-alias-bg-base, rgba(128,128,128,0.06))' },
      dashboardMetricValue: { display: 'block', fontSize: '14px', fontWeight: 600, marginTop: '4px', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' },
      dashboardRow: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px', marginTop: '12px', fontSize: '12px', minWidth: 0 },
      dashboardTrack: { height: '6px', borderRadius: '999px', background: 'var(--dsw-alias-bg-base, rgba(128,128,128,0.12))', overflow: 'hidden', marginTop: '6px' },
      dashboardFill: { height: '100%', borderRadius: 'inherit', background: 'var(--dsw-alias-state-business-primary, var(--dsh-accent-color, #19ddeb))' },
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
        internalOnly: provider.internalOnly === true,
        dshProvider: provider.dshProvider || '',
        independentKey: false,
        isNew: false,
        id: provider.id || '',
        label: provider.label || '',
        baseUrl: provider.baseUrl || provider.suggestedBaseUrl || '',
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
      const independent = draft.internalOnly === true && Boolean(draft.dshProvider) && draft.independentKey === true
      if (independent && (!/^https?:\/\//i.test(trim(draft.baseUrl)) || (!trim(draft.apiKey) && !trim(draft.apiKeyEnv)))) throw new Error(t('errors.independentKey'))
      return {
        id: id,
        internalOnly: draft.internalOnly === true,
        dshProvider: independent ? '' : draft.dshProvider || '',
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
          style: props.compact ? Object.assign({}, STYLE.select, { width: 'auto', minWidth: '130px' }) : STYLE.select,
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
          h('div', { style: STYLE.actions }, h(Btn, { primary: true, onClick: props.onCreate }, t('action.add')), h(Btn, { onClick: props.onImport, disabled: props.busy }, t('action.importDsh')))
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
          h(Btn, { onClick: props.onImport, disabled: props.busy }, t('action.importDsh')),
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
              provider.dshProvider ? (provider.internalOnly ? null : h(Chip, { tone: 'ok' }, t('providers.dsh'))) : provider.hasApiKey ? h(Chip, { tone: 'ok' }, t('providers.keySaved')) : h(Chip, { tone: 'warn' }, t('providers.keyMissing')),
              provider.hasHeaders ? h(Chip, { tone: 'muted' }, t('providers.headersSaved')) : null,
              h('span', { style: STYLE.grow }),
              h(Btn, { onClick: () => props.onToggle(index), disabled: props.busy }, enabled ? t('providers.disable') : t('providers.enable')),
              provider.dshProvider && !provider.internalOnly ? null : h(Btn, { onClick: () => props.onEdit(index), disabled: props.busy }, t('action.edit')),
              h(Btn, { onClick: () => props.onCopy(index), disabled: props.busy }, t('action.copyProvider')),
              h(Btn, { danger: true, onClick: () => props.onDelete(index), disabled: props.busy }, t('action.remove'))
            ),
            h('div', { style: STYLE.meta }, h('code', { style: STYLE.code }, provider.dshProvider || provider.baseUrl || '-'))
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
          h(Field, { label: t('field.id') }, h(Input, { value: draft.id, disabled: disabled || (draft.internalOnly && !draft.isNew), onChange: (value) => set({ id: value }) })),
          h(Field, { label: t('field.label') }, h(Input, { value: draft.label, placeholder: draft.id, disabled: disabled, onChange: (value) => set({ label: value }) })),
          draft.dshProvider && !draft.independentKey ? null : h(React.Fragment, null,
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
          )
        ),
        draft.internalOnly && draft.dshProvider ? h('div', { style: STYLE.stack },
          h(Check, { checked: draft.independentKey === true, label: t('providers.independentKey'), disabled, onChange: (value) => set({ independentKey: value }) }),
          draft.independentKey ? h('p', { style: STYLE.cardHint }, t('providers.independentHint')) : null) : null,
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
        draft.dshProvider && !draft.independentKey ? null : h(React.Fragment, null,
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
            )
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
        onImport: props.onImport,
        onEdit: props.onEdit,
        onCopy: props.onCopy,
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
          h(Field, { label: t('field.cooldownMs'), hint: t('settings.rateLimit') }, h(Input, { value: values.cooldownMs, short: true, disabled: disabled, onChange: (value) => set({ cooldownMs: value }) })),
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
                    h('th', { style: STYLE.th }, t('logs.attempts')),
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
                      h('td', { style: STYLE.td },
                        Array.isArray(record?.attemptDetails) && record.attemptDetails.length > 0
                          ? record.attemptDetails.map((attempt, n) => h('div', { key: n },
                              (n + 1) + '. ' + (attempt.provider || '-') + ' / ' + (attempt.model || '-') + ' — ' +
                              (attempt.ok ? t('logs.ok') : t('logs.failed') + ' (' + (attempt.status || 'ERROR') + (attempt.httpStatus ? ', HTTP ' + attempt.httpStatus : '') + ')') +
                              (attempt.afterOutput ? ' · ' + t('logs.afterOutput') : '') + ' · ' + formatMs(attempt.latencyMs)))
                          : t('logs.noDetails')),
                      h('td', { style: STYLE.td }, formatMs(record && record.latencyMs)),
                      h('td', { style: STYLE.td }, usage ? formatCount(usage.inputTokens) + ' / ' + formatCount(usage.outputTokens) : '-')
                    )
                  })
                )
              )
            )
      )
    }

    const STATS_RANGE_KEY = 'apiswitch.stats.range.v1'
    function saveStatsWindow(value) {
      try {
        window.localStorage.setItem(STATS_RANGE_KEY, JSON.stringify(value))
        if (typeof window.dispatchEvent === 'function' && typeof window.Event === 'function') window.dispatchEvent(new window.Event('apiswitch-stats-range'))
      } catch {}
    }
    function readStatsWindow() {
      const localDay = new Date()
      const today = [localDay.getFullYear(), String(localDay.getMonth() + 1).padStart(2, '0'), String(localDay.getDate()).padStart(2, '0')].join('-')
      let saved = {}
      try { saved = JSON.parse(window.localStorage.getItem(STATS_RANGE_KEY) || '{}') || {} } catch {}
      return {
        range: ['today', 'week', 'month', 'all', 'custom'].includes(saved.range) ? saved.range : 'all',
        from: /^\d{4}-\d{2}-\d{2}$/.test(saved.from || '') ? saved.from : today,
        to: /^\d{4}-\d{2}-\d{2}$/.test(saved.to || '') ? saved.to : today
      }
    }

    function ReferenceUsagePane(props) {
      const [relay, setRelay] = useState(null)
      const [relayError, setRelayError] = useState('')
      const [details, setDetails] = useState(null)
      const loadRelay = useCallback(async (force = false) => {
        try {
          const result = await request(STATS_URL + '?range=all', 'GET')
          if (result?.ok === false) throw new Error(errorText(result))
          setRelay(result.summary || null)
          setRelayError('')
          try { setDetails(await request('/api/apiswitch/session-details' + (force ? '?refresh=1' : ''), 'GET')) } catch { setDetails(null) }
        } catch (error) { setRelayError(messageOf(error)) }
      }, [])
      useEffect(() => { loadRelay() }, [loadRelay])
      const project = useCallback((snapshot) => {
        if (!relay || (props.mode === 'original' && (!snapshot || !props.providerId))) return null
        return projectUsageSnapshot(snapshot, relay, props.providers, props.providerId, props.mode, details)
      }, [relay, props.providers, props.providerId, props.mode, details])
      return h('div', null,
        relayError ? h('div', { style: STYLE.error, role: 'alert' }, relayError) : null,
        h(profileUI.ProfilePage, { projectSnapshot: project, onRefreshRelay: () => loadRelay(true), accent: props.mode === 'original' ? '#6c63d9' : '#149ca9' }))
    }

    function OriginalUsagePane(props) {
      const snapshotState = profileUI.useSnapshot()
      return h(DshUsagePane, Object.assign({}, props, { snapshotState }))
    }

    function DshUsagePane(props) {
      const { snapshot, error, refresh } = props.snapshotState || {}
      const direct = snapshot && props.providerId ? splitDSHUsage(snapshot, props.range, props.from, props.to, props.providerId) : null
      const matches = props.relayData && props.relayData.range === props.range && (props.range !== 'custom' || (props.relayData.from === props.from && props.relayData.to === props.to))
      const relaySummary = matches ? props.relayData.summary : null
      const relay = relaySummary ? relayUsage(relaySummary, props.providers) : null
      const original = direct && relaySummary ? originalProviderUsage(direct.direct, relaySummary, props.providers) : null
      const isOriginal = props.mode === 'original'
      const row = isOriginal ? original : relay
      const title = t(isOriginal ? 'stats.direct' : 'stats.relay')
      const accent = isOriginal ? 'var(--dsw-alias-state-business-primary, #6c63d9)' : 'var(--dsh-accent-color, #19aab7)'
      const days = (row?.daily || []).slice(-30)
      const maxDay = Math.max(1, ...days.map((day) => Number(day.total) || 0))
      const cells = row ? usageCalendar(row.daily, props.range, props.from, props.to) : []
      const maxCell = Math.max(1, ...cells.map((cell) => Number(cell.total) || 0))
      const portions = row ? [
        { label: t('stats.input'), value: row.input, color: '#3977d5' },
        { label: t('stats.output'), value: row.output, color: '#1b9d91' },
        { label: t('stats.cacheRead'), value: row.cacheRead, color: '#8b6bc4' },
        { label: t('stats.cacheWrite'), value: row.cacheWrite, color: '#d88b42' }
      ] : []
      let sweep = 0
      const stops = portions.map((part) => {
        const start = sweep
        sweep += row.total > 0 ? part.value / row.total * 100 : 0
        return part.color + ' ' + start + '% ' + sweep + '%'
      })
      const metric = (label, value, primary) => h('div', { key: label, style: Object.assign({}, STYLE.dashboardCard, primary ? { borderTop: '3px solid ' + accent } : null) },
        h('p', { style: STYLE.dashboardLabel }, label), h('p', { style: STYLE.dashboardValue }, typeof value === 'string' ? value : formatCount(value)))
      const inputTotal = row ? row.input + row.cacheRead + row.cacheWrite : 0
      return h('div', { style: STYLE.dashboard },
        h('div', { style: STYLE.dashboardHeader },
          h('div', { style: STYLE.cardHead }, h('div', null, h('h4', { style: STYLE.dashboardTitle }, title),
            h('p', { style: STYLE.dashboardSubtitle }, t(isOriginal ? 'stats.rawIncludesRelay' : 'stats.relaySource'))), h('span', { style: STYLE.grow }),
            h('div', { style: STYLE.dashboardControls },
              h(Select, { value: props.range, compact: true, onChange: props.onRange }, ['today', 'week', 'month', 'all', 'custom'].map((range) => h('option', { key: range, value: range }, t('stats.' + range)))),
              h(Btn, { onClick: () => { if (isOriginal && refresh) refresh(); props.onRefresh() }, disabled: props.relayBusy }, t('action.refresh')))),
          props.range === 'custom' ? h('div', { style: STYLE.row },
            h(Field, { label: t('stats.from') }, h(Input, { type: 'date', value: props.from, onChange: props.onFrom })),
            h(Field, { label: t('stats.to') }, h(Input, { type: 'date', value: props.to, onChange: props.onTo }))) : null,
          props.invalid ? h('p', { style: STYLE.error }, t('stats.invalidRange')) : null,
          h('p', { style: STYLE.cardHint }, t('stats.selectedPeriod')),
          isOriginal ? h('p', { style: STYLE.cardHint }, t('stats.rawSource')) : null,
          isOriginal && snapshot?.firstScan ? h('p', { style: STYLE.cardHint }, t('stats.profileScanning')) : null,
          isOriginal && error ? h('p', { style: STYLE.error }, t('stats.profileError')) : isOriginal && !snapshot ? h('p', { style: STYLE.cardHint }, t('stats.loadingProfile')) : null),
        row && !props.invalid ? h('div', { style: STYLE.dashboardKpis },
          metric(t('stats.recorded'), row.total, true), metric(t('stats.input'), row.input), metric(t('stats.output'), row.output),
          metric(t('stats.cacheRead'), row.cacheRead), metric(t('stats.cacheWrite'), row.cacheWrite),
          metric(t('stats.cacheHit'), inputTotal > 0 ? (row.cacheRead / inputTotal * 100).toFixed(1) + '%' : '—'),
          metric(t('stats.providersUsed'), row.providers.length), metric(t('stats.activeDays'), (row.daily || []).filter((day) => day.total > 0).length)) : null,
        row && !props.invalid ? h('section', { style: STYLE.dashboardCard },
          h('h4', { style: STYLE.cardTitle }, t('stats.activity')),
          h('p', { style: STYLE.cardHint }, t('stats.activityHint')),
          h('div', { style: { overflowX: 'auto', padding: '10px 2px 4px' } },
            h('div', { style: { display: 'grid', gridTemplateRows: 'repeat(7, 12px)', gridAutoFlow: 'column', gridAutoColumns: '12px', gap: '4px', width: 'max-content' } },
              cells.map((cell) => {
                const ratio = cell.total === null ? 0 : Math.max(0, Math.min(1, cell.total / maxCell))
                const background = cell.total === null ? 'rgba(128,128,128,0.12)' : isOriginal ? 'rgba(108,99,217,' + (0.22 + ratio * 0.72) + ')' : 'rgba(25,170,183,' + (0.22 + ratio * 0.72) + ')'
                const label = cell.date + ': ' + (cell.total === null ? t('stats.activityMissing') : formatCount(cell.total) + ' Token')
                return h('span', { key: cell.date, title: label, tabIndex: 0, 'aria-label': label, style: { width: '12px', height: '12px', background, borderRadius: '3px' } })
              }))),
          cells.length ? h('div', { style: Object.assign({}, STYLE.dashboardRow, { marginTop: '4px' }) }, h('span', null, cells[0].date), h('span', null, cells[cells.length - 1].date)) : null) : null,
        row && !props.invalid ? h('div', { style: STYLE.dashboardColumns },
          h('section', { style: STYLE.dashboardCard }, h('h4', { style: STYLE.cardTitle }, t('stats.trend')),
            h('p', { style: STYLE.cardHint }, t('stats.trendHint')),
            days.length ? h('div', { style: { display: 'flex', alignItems: 'end', gap: '4px', height: '132px', marginTop: '18px', borderBottom: SOFT_BORDER } },
              days.map((day) => h('div', { key: day.date, title: day.date + ': ' + formatCount(day.total), 'aria-label': day.date + ': ' + formatCount(day.total), style: { flex: '1 1 0', minWidth: 0, height: Math.max(2, day.total / maxDay * 100) + '%', background: accent, opacity: 0.8, borderRadius: '5px 5px 0 0' } })))
              : h('p', { style: STYLE.cardHint }, t('stats.noUsage')),
            days.length ? h('div', { style: Object.assign({}, STYLE.dashboardRow, { marginTop: '6px' }) }, h('span', null, days[0].date), h('span', null, days[days.length - 1].date)) : null),
          h('section', { style: STYLE.dashboardCard }, h('div', { style: STYLE.cardHead }, h('h4', { style: STYLE.cardTitle }, t('stats.providerBreakdown')),
            h('span', { style: STYLE.grow }), h('span', { style: STYLE.dashboardLabel }, formatCount(row.providers.length))),
            row.providers.length ? row.providers.map((provider) => {
              const share = row.total > 0 ? Math.min(100, Math.max(0, provider.total / row.total * 100)) : 0
              return h('div', { key: provider.id }, h('div', { style: STYLE.dashboardRow },
                h('span', { style: { overflowWrap: 'anywhere' } }, provider.label || provider.id),
                h('span', { style: { flexShrink: 0, fontVariantNumeric: 'tabular-nums' } }, formatCount(provider.total) + ' · ' + share.toFixed(1) + '%')),
                h('div', { style: STYLE.dashboardTrack, role: 'progressbar', 'aria-label': provider.id, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(share) },
                  h('div', { style: Object.assign({}, STYLE.dashboardFill, { width: share + '%', background: accent }) })))
            }) : h('p', { style: STYLE.cardHint }, t('stats.noUsage')))) : null,
        row && !props.invalid ? h('div', { style: STYLE.dashboardColumns },
          h('section', { style: STYLE.dashboardCard }, h('h4', { style: STYLE.cardTitle }, t('stats.composition')),
            h('div', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '22px', marginTop: '18px' } },
              h('div', { role: 'img', 'aria-label': portions.map((p) => p.label + ': ' + formatCount(p.value)).join(', '), style: { width: '112px', height: '112px', flex: '0 0 112px', borderRadius: '50%', display: 'grid', placeItems: 'center', background: row.total > 0 ? 'conic-gradient(' + stops.join(', ') + ')' : 'rgba(128,128,128,0.15)' } },
                h('div', { style: { width: '72px', height: '72px', borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--dsw-alias-bg-layer-1, #fff)', fontSize: '11px', fontWeight: 600, textAlign: 'center' } }, formatCount(row.total))),
              h('div', { style: { flex: '1 1 160px' } }, portions.map((part) => h('div', { key: part.label, style: Object.assign({}, STYLE.dashboardRow, { marginTop: '7px' }) },
                h('span', null, h('span', { style: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: part.color, marginRight: '7px' } }), part.label),
                h('span', null, formatCount(part.value) + ' · ' + (row.total ? (part.value / row.total * 100).toFixed(1) : '0.0') + '%')))))),
          h('section', { style: STYLE.dashboardCard }, h('h4', { style: STYLE.cardTitle }, t('stats.modelsBreakdown')),
            h('p', { style: STYLE.cardHint }, t('stats.modelsHint')),
            row.models?.length ? row.models.map((model) => {
              const share = row.total > 0 ? Math.min(100, Math.max(0, model.total / row.total * 100)) : 0
              return h('div', { key: model.id }, h('div', { style: STYLE.dashboardRow }, h('span', { style: { overflowWrap: 'anywhere' } }, model.id),
                h('span', { style: { flexShrink: 0, fontVariantNumeric: 'tabular-nums' } }, formatCount(model.total) + ' · ' + share.toFixed(1) + '%')),
              h('div', { style: STYLE.dashboardTrack, role: 'progressbar', 'aria-label': model.id, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(share) },
                h('div', { style: Object.assign({}, STYLE.dashboardFill, { width: share + '%', background: accent }) })))
            }) : h('p', { style: STYLE.cardHint }, t('stats.noUsage')))) : null,
        row && !props.invalid ? h('section', { style: STYLE.dashboardCard }, h('h4', { style: STYLE.cardTitle }, t('stats.coverage')),
          h('p', { style: STYLE.cardHint }, t('stats.coverageHint')),
          relaySummary ? h('p', { style: STYLE.cardHint }, t('stats.reported', { reported: relaySummary.usageReported, calls: relaySummary.calls })) : null) : null,
        relaySummary?.unattributedTokens > 0 ? h('div', { style: STYLE.card }, t('stats.relay') + ' · ' + t('stats.unattributed') + ': ' + formatCount(relaySummary.unattributedTokens) + ' Token') : null,
        isOriginal && direct && !props.invalid && direct.unattributed > 0 ? h('div', { style: STYLE.card }, t('stats.direct') + ' · ' + t('stats.unattributed') + ': ' + formatCount(direct.unattributed) + ' Token') : null)
    }

    function StatsPane(props) {
      const matches = props.data && props.data.range === props.range && (props.range !== 'custom' || (props.data.from === props.from && props.data.to === props.to))
      const summary = matches ? props.data.summary : null
      const providers = summary && Array.isArray(summary.providers) ? summary.providers : []
      const models = summary && Array.isArray(summary.models) ? summary.models : []
      const tokens = (row) => formatCount(row.inputTokens) + ' / ' + formatCount(row.outputTokens)
      const table = (headers, rows) => h('div', { style: STYLE.tableWrap },
        h('table', { style: STYLE.table },
          h('thead', null, h('tr', null, headers.map((name) => h('th', { key: name, style: STYLE.th }, name)))),
          h('tbody', null, rows.map((cells, index) => h('tr', { key: index }, cells.map((cell, column) => h('td', { key: column, style: STYLE.td }, cell)))))))
      const stat = (label, value) => h('div', { key: label, style: STYLE.dashboardCard },
        h('p', { style: STYLE.dashboardLabel }, label), h('p', { style: STYLE.dashboardValue }, value))
      return h('div', { style: STYLE.dashboard },
        h('div', { style: STYLE.dashboardHeader },
          h('div', { style: STYLE.cardHead }, h('h4', { style: STYLE.dashboardTitle }, t('stats.apiswitch')),
            h('span', { style: STYLE.grow }),
            h(Select, { value: props.range, compact: true, disabled: props.busy, onChange: props.onRange },
              ['today', 'week', 'month', 'custom'].map((range) => h('option', { key: range, value: range }, t('stats.' + range)))),
            h(Btn, { onClick: props.onRefresh, disabled: props.busy }, t('action.refresh'))),
          props.range === 'custom' ? h('div', { style: STYLE.row },
            h(Field, { label: t('stats.from') }, h(Input, { type: 'date', value: props.from, onChange: props.onFrom })),
            h(Field, { label: t('stats.to') }, h(Input, { type: 'date', value: props.to, onChange: props.onTo }))) : null,
          props.invalid ? h('p', { style: STYLE.error }, t('stats.invalidRange')) : null,
          h('p', { style: STYLE.cardHint }, t('stats.savedRange')),
          h('p', { style: STYLE.cardHint }, t('stats.scope'))),
        summary ? h('div', { style: STYLE.dashboardGrid },
          stat(t('stats.calls'), formatCount(summary.calls)),
          stat(t('stats.success'), formatCount(summary.ok)),
          stat(t('logs.failed'), formatCount(summary.failed)),
          stat(t('stats.failovers'), formatCount(summary.failovers)),
          stat(t('stats.tokens'), tokens(summary))) : null,
        summary && summary.calls > 0 ? h('div', { style: STYLE.dashboardCard },
          h('h4', { style: STYLE.cardTitle }, t('stats.providers')),
          table([t('stats.providers'), t('stats.attempts'), t('stats.failedAttempts'), t('stats.finalCalls'), t('stats.tokens')],
            providers.map((row) => [row.id, formatCount(row.attempts), formatCount(row.failedAttempts), formatCount(row.finalCalls), tokens(row)])),
          h('h4', { style: STYLE.cardTitle }, t('stats.models')),
          table([t('stats.models'), t('stats.calls'), t('stats.tokens')], models.map((row) => [row.id, formatCount(row.calls), tokens(row)])))
          : summary ? h('div', { style: STYLE.dashboardCard }, t('stats.empty')) : null)
    }

    /* ------------------------------------------------------------- 面板 */

    function Panel(props) {
      useText()
      const [data, setData] = useState(null)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [busy, setBusy] = useState('')
      const [tab, setTab] = useState(props?.initialTab === 'relay' ? 'relay' : 'providers')
      const [draft, setDraft] = useState(null)
      const [unified, setUnified] = useState(null)
      const [discovered, setDiscovered] = useState([])
      const [logs, setLogs] = useState(null)
      const [logsBusy, setLogsBusy] = useState(false)
      const [stats, setStats] = useState(null)
      const [statsBusy, setStatsBusy] = useState(false)
      const [statsWindow, setStatsWindow] = useState(readStatsWindow)
      const statsRange = tab === 'stats' && statsWindow.range === 'all' ? 'month' : statsWindow.range
      const statsInvalid = statsRange === 'custom' && (!statsWindow.from || !statsWindow.to || statsWindow.from > statsWindow.to)
      const updateStatsWindow = (patch) => {
        const next = Object.assign({}, statsWindow, patch)
        setStatsWindow(next)
        saveStatsWindow(next)
      }
      const statsRequest = useRef(0)
      const [settings, setSettings] = useState(null)

      const config = data && isObject(data.config) ? data.config : null
      const providers = config && Array.isArray(config.providers) ? config.providers : []
      const unifiedModels = config && Array.isArray(config.unifiedModels) ? config.unifiedModels : []
      const catalog = data && Array.isArray(data.catalog) ? data.catalog : []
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

      const loadStats = useCallback(async () => {
        const generation = ++statsRequest.current
        if (statsInvalid) { setStats(null); setStatsBusy(false); return }
        setStatsBusy(true)
        try {
          const dates = statsRange === 'custom' ? '&from=' + encodeURIComponent(statsWindow.from) + '&to=' + encodeURIComponent(statsWindow.to) : ''
          const body = await request(STATS_URL + '?range=' + encodeURIComponent(statsRange) + dates, 'GET')
          if (body?.ok === false) throw new Error(errorText(body))
          if (generation !== statsRequest.current) return
          setStats(body)
          setError('')
        } catch (problem) { if (generation === statsRequest.current) setError(messageOf(problem)) }
        finally { if (generation === statsRequest.current) setStatsBusy(false) }
      }, [statsRange, statsWindow.from, statsWindow.to, statsInvalid])

      useEffect(() => {
        load()
      }, [load])

      useEffect(() => {
        if (typeof window.addEventListener !== 'function') return
        const sync = () => setStatsWindow(readStatsWindow())
        window.addEventListener('apiswitch-stats-range', sync)
        window.addEventListener('storage', sync)
        return () => {
          window.removeEventListener('apiswitch-stats-range', sync)
          window.removeEventListener('storage', sync)
        }
      }, [])

      useEffect(() => {
        if (tab === 'logs' && logs === null) loadLogs()
      }, [tab, logs, loadLogs])

      useEffect(() => {
        if (tab === 'stats' || tab === 'relay' || tab === 'original') loadStats()
      }, [tab, statsRange, loadStats])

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
        if (current.isNew || current.independentKey) return probeDraft()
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
        onImport: () => run('import-dsh', async () => {
          const body = await request(IMPORT_DSH_URL, 'POST', {})
          if (body && body.ok === false) throw new Error(errorText(body))
          await load()
          return t('notice.importDsh', { providers: body.providers || 0, models: body.models || 0, skipped: (body.skipped || []).length })
        }),
        onEdit: (index) => openProvider(index),
        onCopy: (index) => run('provider-copy', async () => {
          const entry = providers[index]
          if (!entry) throw new Error(t('errors.load'))
          const result = await request('/api/apiswitch/copy-provider', 'POST', { providerId: entry.id })
          if (result?.ok === false) throw new Error(errorText(result))
          await load()
          return t('notice.providerCopied')
        }),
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
              onImport: providerActions.onImport,
              onEdit: providerActions.onEdit,
              onCopy: providerActions.onCopy,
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
            : tab === 'relay' || tab === 'original'
              ? h(ReferenceUsagePane, { key: tab, mode: tab, providerId: config?.providerId, providers })
            : tab === 'stats'
              ? h(StatsPane, { data: stats, busy: statsBusy, range: statsRange, from: statsWindow.from, to: statsWindow.to, invalid: statsInvalid, onRange: (value) => updateStatsWindow({ range: value }), onFrom: (value) => updateStatsWindow({ from: value }), onTo: (value) => updateStatsWindow({ to: value }), onRefresh: loadStats })
              : h(LogsPane, { logs: logs, busy: logsBusy, onRefresh: loadLogs })

      return h(
        'div',
        { style: STYLE.wrap },
        health.length ? h('div', { style: STYLE.health },
          h('span', { style: STYLE.healthTitle }, t('health.title')),
          health.map((item) => h('span', { key: 'health-' + item.key, style: STYLE.healthItem },
            h('code', { style: STYLE.code }, item.key),
            ' · ' + t('health.failures', { n: item.failures }) + ' · ' + t('health.remaining', { n: formatSeconds(item.until) })))) : null,
        notice ? h('div', { style: STYLE.notice }, notice) : null,
        error ? h('div', { style: STYLE.error, role: 'alert' }, t('error') + ': ' + error) : null,
        h(
          'div',
          { style: STYLE.tabs },
          [['relay', 'stats.relay'], ['original', 'stats.direct'], ['stats', 'stats.apiswitch'], ['providers', 'tab.providers'], ['models', 'tab.models'], ['logs', 'tab.logs']].map((entry) => {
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
          }),
          h('span', { style: STYLE.grow }),
          h(Btn, { disabled: busy === 'refresh', onClick: () => run('refresh', load) }, busy === 'refresh' ? t('action.refreshing') : t('action.refresh'))
        ),
        body
      )
    }

    function SidebarIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 20
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M4 20h16M6 17v-5M12 17V5M18 17V9' }))
    }

    function SidebarPage() {
      return h('div', { style: { height: '100%', overflowY: 'auto', boxSizing: 'border-box', padding: '24px', background: 'var(--dsw-alias-bg-base)' } },
        h(Panel, { initialTab: 'relay' }))
    }

    function apply(ctx) {
      try { profileUI.attachLocale(ctx) } catch {}
      if (!bindLocale(ctx)) {
        try {
          if (typeof ctx.inject === 'function') ctx.inject(['locale'], () => { bindLocale(ctx) })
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
        slots.inject('sidebar.panellist', () =>
          slots.register({ name: 'sidebar.panellist', id: 'apiswitch-stats', order: 25, label: () => t('nav') }, SidebarIcon)
        )
        slots.inject('main', () =>
          slots.register({ name: 'main', key: 'apiswitch-stats' }, SidebarPage)
        )
      } catch (error) {
        console.warn('[apiswitch] sidebar registration failed:', error && error.message ? error.message : error)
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


/** Calendar cells never treat missing records as reported zero usage. */
function usageCalendar(daily, range, from, to, now = new Date()) {
  const key = (date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
  const parse = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null
    const [year, month, day] = value.split('-').map(Number)
    const date = new Date(year, month - 1, day)
    return key(date) === value ? date : null
  }
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  let end = range === 'custom' ? parse(to) : new Date(today)
  if (!end) return []
  if (end > today) end = new Date(today)
  let start = new Date(end)
  start.setDate(start.getDate() - 83)
  let bounded = null
  if (range === 'today') bounded = new Date(today)
  if (range === 'week') { bounded = new Date(today); bounded.setDate(bounded.getDate() - (bounded.getDay() + 6) % 7) }
  if (range === 'month') bounded = new Date(today.getFullYear(), today.getMonth(), 1)
  if (range === 'custom') bounded = parse(from)
  if (range === 'custom' && !bounded) return []
  if (bounded && bounded > start) start = bounded
  const values = new Map((daily || []).map((item) => [item.date, item.total]))
  const cells = []
  for (const cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
    const date = key(cursor)
    cells.push({ date, total: values.has(date) ? values.get(date) : null })
  }
  return cells
}

/** Build the relay card from final-provider records, never from DSH route totals. */
function relayUsage(summary, providers) {
  const names = new Map((providers || []).map((provider) => [provider.id, provider.label || provider.dshProvider || provider.id]))
  const number = (value) => Number.isFinite(value) && value > 0 ? value : 0
  const totalOf = (row) => number(row.inputTokens) + number(row.outputTokens) + number(row.cacheReadTokens) + number(row.cacheWriteTokens)
  return {
    input: number(summary.inputTokens), output: number(summary.outputTokens), cacheRead: number(summary.cacheReadTokens), cacheWrite: number(summary.cacheWriteTokens),
    total: totalOf(summary),
    daily: Array.isArray(summary.daily) ? summary.daily : [],
    models: Array.isArray(summary.upstreamModels) ? summary.upstreamModels : [],
    providers: (summary.providers || []).filter((row) => row.usageReported > 0)
      .map((row) => ({ id: row.id, label: names.get(row.id) || row.id, total: totalOf(row) }))
      .sort((a, b) => b.total - a.total || a.id.localeCompare(b.id))
  }
}

/** Combine non-APISwitch DSH usage with APISwitch logs under the actual route. */
function originalProviderUsage(direct, relay, providers) {
  const number = (value) => Number.isFinite(value) && value > 0 ? value : 0
  const configs = new Map((providers || []).map((provider) => [provider.id, provider]))
  const rows = new Map()
  for (const item of direct.providers || []) {
    rows.set(item.id, { id: item.id, label: item.id, total: number(item.total) })
  }
  for (const item of relay.providers || []) {
    if (!(item.usageReported > 0)) continue
    const config = configs.get(item.id)
    const id = config?.dshProvider || item.id
    if (!id) continue
    const row = rows.get(id) || { id, label: config?.label || id, total: 0 }
    row.total += number(item.inputTokens) + number(item.outputTokens) + number(item.cacheReadTokens) + number(item.cacheWriteTokens)
    rows.set(id, row)
  }
  const input = number(direct.input) + number(relay.inputTokens)
  const output = number(direct.output) + number(relay.outputTokens)
  const cacheRead = number(direct.cacheRead) + number(relay.cacheReadTokens)
  const cacheWrite = number(direct.cacheWrite) + number(relay.cacheWriteTokens)
  const daily = new Map()
  const models = new Map()
  for (const item of [...(direct.models || []), ...(relay.upstreamModels || [])]) {
    if (!item?.id) continue
    models.set(item.id, (models.get(item.id) ?? 0) + number(item.total))
  }
  for (const day of [...(direct.daily || []), ...(relay.daily || [])]) {
    if (!day?.date) continue
    const row = daily.get(day.date) || { date: day.date, total: 0 }
    row.total += number(day.total)
    daily.set(day.date, row)
  }
  return { input, output, cacheRead, cacheWrite, total: input + output + cacheRead + cacheWrite, daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)),
    models: [...models].map(([id, total]) => ({ id, total })).sort((a, b) => b.total - a.total || a.id.localeCompare(b.id)),
    providers: [...rows.values()].sort((a, b) => b.total - a.total || a.id.localeCompare(b.id)) }
}

/** Partition DSH's decoded per-provider slots without adding APISwitch logs again. */
function splitDSHUsage(snapshot, range, from, to, route, now = new Date()) {
  const localKey = (date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
  const today = localKey(now)
  const beginning = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (range === 'week') beginning.setDate(beginning.getDate() - (beginning.getDay() + 6) % 7)
  if (range === 'month') beginning.setDate(1)
  const lower = range === 'custom' ? from : range === 'all' ? '' : localKey(beginning)
  const upper = range === 'custom' ? to : today
  const group = () => ({ total: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, providers: [], models: [], daily: [] })
  const result = { relay: group(), direct: group(), unattributed: 0 }
  const maps = { relay: new Map(), direct: new Map() }
  const modelMaps = { relay: new Map(), direct: new Map() }
  const number = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0
  for (const day of Array.isArray(snapshot?.daily) ? snapshot.daily : []) {
    if (typeof day?.date !== 'string' || (lower && day.date < lower) || (upper && day.date > upper)) continue
    let accounted = 0
    const dayTotals = { relay: 0, direct: 0 }
    for (const slot of Array.isArray(day.slots) ? day.slots : []) {
      if (!Array.isArray(slot)) continue
      const provider = typeof slot[1] === 'string' ? slot[1] : ''
      const parts = [4, 5, 6, 7].map((index) => number(slot[index]))
      const total = parts.reduce((sum, value) => sum + value, 0)
      accounted += total
      if (!provider || provider === 'unknown') { result.unattributed += total; continue }
      const key = provider === route ? 'relay' : 'direct'
      dayTotals[key] += total
      const target = result[key]
      const model = typeof slot[2] === 'string' && slot[2] ? slot[2] : 'unknown'
      modelMaps[key].set(model, (modelMaps[key].get(model) ?? 0) + total)
      target.input += parts[0]
      target.cacheRead += parts[1]
      target.cacheWrite += parts[2]
      target.output += parts[3]
      target.total += total
      const providerUsage = maps[key].get(provider) || { id: provider, total: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0 }
      providerUsage.total += total
      providerUsage.input += parts[0]
      providerUsage.cacheRead += parts[1]
      providerUsage.cacheWrite += parts[2]
      providerUsage.output += parts[3]
      maps[key].set(provider, providerUsage)
    }
    for (const key of ['relay', 'direct']) if (dayTotals[key] > 0) result[key].daily.push({ date: day.date, total: dayTotals[key] })
    result.unattributed += Math.max(0, number(day.tokens) - accounted)
  }
  for (const key of ['relay', 'direct']) {
    result[key].providers = [...maps[key].values()].sort((a, b) => b.total - a.total || a.id.localeCompare(b.id))
    result[key].models = [...modelMaps[key]].map(([id, total]) => ({ id, total })).sort((a, b) => b.total - a.total || a.id.localeCompare(b.id))
  }
  return result
}

/** Project retained relay records and direct DSH slots into the reference dashboard's daily schema. */
function projectUsageSnapshot(source, relay, providers, route, mode, details) {
  const days = new Map()
  const configured = new Map((providers || []).map((item) => [item.id, item]))
  const number = (v) => Number.isFinite(v) && v > 0 ? v : 0
  const add = (date, slot) => {
    const [hour, provider, model, project] = slot
    if (!provider || provider === 'unknown') return
    const parts = slot.slice(4, 8).map(number)
    const amount = parts.reduce((a, b) => a + b, 0)
    if (!amount) return
    let day = days.get(date)
    if (!day) {
      day = { date, tokens: 0, calls: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, byProvider: {}, providerUsage: {}, byModel: {}, byProject: {}, byProjectSubagent: {}, mix: [], slots: [] }
      days.set(date, day)
    }
    day.tokens += amount
    day.inputTokens += parts[0]; day.cacheReadTokens += parts[1]; day.cacheWriteTokens += parts[2]; day.outputTokens += parts[3]
    day.byProvider[provider] = (day.byProvider[provider] || 0) + amount
    const usage = day.providerUsage[provider] || { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }
    usage.inputTokens += parts[0]; usage.cacheReadTokens += parts[1]; usage.cacheWriteTokens += parts[2]; usage.outputTokens += parts[3]
    day.providerUsage[provider] = usage
    if (model) day.byModel[model] = (day.byModel[model] || 0) + amount
    if (project) day.byProject[project] = (day.byProject[project] || 0) + amount
    day.slots.push([hour, provider, model, project, ...parts])
  }
  if (mode === 'original') for (const day of source?.daily || []) {
    for (const slot of day.slots || []) if (Array.isArray(slot) && slot[1] !== route) add(day.date, slot)
  }
  for (const slot of relay.usageSlots || []) {
    const date = new Date(slot[0] * 3600000)
    if (!Number.isFinite(date.getTime())) continue
    const key = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
    const provider = configured.get(slot[1])
    add(key, [slot[0], provider?.dshProvider || slot[1], slot[2], '', ...slot.slice(4, 8)])
  }
  // Match direct session totals to the snapshot by day and provider before
  // accepting their estimated content breakdown. Relay rows were uniquely
  // matched to retained request records by the host.
  const directExpected = new Map()
  if (mode === 'original') for (const sourceDay of source?.daily || []) for (const slot of sourceDay.slots || []) {
    if (!Array.isArray(slot) || !slot[1] || slot[1] === 'unknown' || slot[1] === route) continue
    const key = JSON.stringify([sourceDay.date, slot[1]])
    const parts = directExpected.get(key) || [0, 0, 0, 0]
    for (let i = 0; i < 4; i++) parts[i] += number(slot[i + 4])
    directExpected.set(key, parts)
  }
  const directGroups = new Map()
  if (mode === 'original') for (const item of details?.direct || []) {
    const key = JSON.stringify([item.date, item.provider])
    const group = directGroups.get(key) || { date: item.date, parts: [0, 0, 0, 0], mix: Array(8).fill(0) }
    for (let i = 0; i < 4; i++) group.parts[i] += number(item.parts?.[i])
    for (let i = 0; i < 8; i++) group.mix[i] += number(item.mix?.[i])
    directGroups.set(key, group)
  }
  const addMix = (day, mix) => { if (!day.mix.length) day.mix = Array(8).fill(0); for (let i = 0; i < 8; i++) day.mix[i] += number(mix?.[i]) }
  for (const [key, group] of directGroups) {
    const expected = directExpected.get(key)
    if (expected && expected.every((value, i) => value === group.parts[i]) && days.has(group.date)) addMix(days.get(group.date), group.mix)
  }
  // If the session service is unavailable, an unchanged source day can still
  // safely use its own aggregate classification.
  if (mode === 'original' && !details?.available) for (const sourceDay of source?.daily || []) {
    const day = days.get(sourceDay.date)
    const slots = Array.isArray(sourceDay.slots) ? sourceDay.slots : []
    const mix = Array.isArray(sourceDay.mix) ? sourceDay.mix : []
    if (!day || !slots.length || mix.length !== 8 || !mix.every((v) => Number.isFinite(v) && v >= 0)) continue
    if (slots.some((slot) => !Array.isArray(slot) || !slot[1] || slot[1] === 'unknown' || slot[1] === route)) continue
    const total = slots.reduce((sum, slot) => sum + slot.slice(4, 8).reduce((n, v) => n + number(v), 0), 0)
    if (total === number(sourceDay.tokens) && day.tokens === total && mix.reduce((sum, v) => sum + v, 0) <= total + 1) day.mix = mix.slice()
  }
  const paths = { ...(source?.projects || {}) }
  for (const item of details?.relay || []) {
    const day = days.get(item.date)
    if (!day) continue
    const config = configured.get(item.provider)
    const provider = config?.dshProvider || item.provider
    if (!provider || !day.byProvider[provider]) continue
    addMix(day, item.mix)
    const amount = (item.parts || []).reduce((sum, v) => sum + number(v), 0)
    if (item.project) {
      day.byProject[item.project] = (day.byProject[item.project] || 0) + amount
      if (item.projectPath) paths[item.project] = item.projectPath
    }
  }
  const daily = [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
  const byProvider = {}
  let tokens = 0, longestStreak = 0, currentStreak = 0, streak = 0, last = null
  for (const day of daily) {
    tokens += day.tokens
    for (const [id, amount] of Object.entries(day.byProvider)) byProvider[id] = (byProvider[id] || 0) + amount
    const current = new Date(day.date + 'T12:00:00')
    if (last) { const next = new Date(last); next.setDate(next.getDate() + 1); streak = next.toDateString() === current.toDateString() ? streak + 1 : 1 } else streak = 1
    longestStreak = Math.max(longestStreak, streak); last = current
  }
  if (last) { const today = new Date(); const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1); if (last.toDateString() === today.toDateString() || last.toDateString() === yesterday.toDateString()) currentStreak = streak }
  return { ...(source || {}), projects: paths, update: null, daily, totals: { tokens, calls: 0, byProvider, longestStreak, currentStreak }, slotKeys: undefined }
}

/** Embedded dsh-profile-stats 2.4.21 UI (MIT); see THIRD_PARTY_NOTICES.md. */
function createAPISwitchProfileUI(require, readSaved, saveRange) {
    const React = require('react')
    const h = React.createElement
    const useState = React.useState
    const useEffect = React.useEffect
    const useMemo = React.useMemo
    const useCallback = React.useCallback
    const useRef = React.useRef
    const useLayoutEffect = React.useLayoutEffect || React.useEffect

    const NS = 'dsh-profile-stats'
    const SNAPSHOT_URL = '/api/dsh-profile-stats/snapshot'
    const REFRESH_URL = '/api/dsh-profile-stats/refresh'
    const UPDATE_URL = '/api/dsh-profile-stats/update'
    const ALIAS_URL = '/api/dsh-profile-stats/alias'
    const BILLING_URL = '/api/dsh-profile-stats/billing'
    const PANEL_ID = 'profile'
    const STYLE_ID = 'dsh-profile-stats-style'
    /** 指标卡里的迷你柱：最近多少天。 */
    /** 活动图窗口：本周 + 之前 52 周。 */
    const ACTIVITY_WEEKS = 53

    /* -------------------------------------------------------------- 文案字典 */

    const EN = {
      'panel.title': 'Profile',
      'stat.longestTurn': 'Longest task',
      'stat.longestStreak': 'Longest streak',
      'stat.currentStreak': 'Current streak',
      'section.activity': 'Token activity',
      'section.model': 'Token by model',
      'section.breakdown': 'Token stats',
      'section.provider': 'Provider split',
      'mode.day': 'Daily',
      'mode.week': 'Weekly',
      'mode.total': 'Cumulative',
      'grain.day': 'Daily',
      'grain.week': 'Weekly',
      'grain.month': 'Monthly',
      'range.day': 'Today',
      'range.week': 'This week',
      'range.month': 'This month',
      'range.all': 'All time',
      'range.custom': 'Custom',
      'range.from': 'From',
      'range.to': 'To',
      'action.apply': 'Apply',
      'stat.streak': 'Active streak',
      'stat.best': 'best {n}d',
      'stat.todayHit': 'Cache hit today',
      'provider.rename': 'Rename',
      'section.project': 'Projects',
      'project.colName': 'Project',
      'project.colSubagent': 'Subagents',
      'project.unknown': 'Unknown project',
      'project.others': 'Other projects ({count})',
      'model.modeTokens': 'Tokens',
      'model.modeShare': 'Share',
      'stat.tokens': 'Total tokens',
      'stat.cost': '{range} spend',
      'stat.totalCost': 'Total spend',
      'cost.hintUnset': '{count} provider(s) without a billing method are not included',
      'cost.hintUnpriced': 'Usage without a known list price is not included',
      'cost.hintPeak': 'For models with peak pricing (DeepSeek), the share of the list-price value used in peak hours (Beijing time, weekdays 9–12 and 14–18)',
      'provider.colCost': 'Spend',
      'billing.official': 'List price',
      'billing.multiplier': 'Discount',
      'billing.plan': 'Monthly',
      'billing.free': 'Not mine',
      'billing.factor': 'Multiplier',
      'billing.monthly': '¥ per month',
      'billing.since': 'Since',
      'billing.reset': 'Default',
      'billing.cancel': 'Cancel',
      'billing.listValue': 'At list price {value}',
      'billing.excluded': 'Excluded',
      'billing.planMonth': 'Since {start} {used} / fee {fee}',
      'billing.tagPlan': 'plan',
      'billing.unpriced': 'No list price: {models}',
      'billing.saveFailed': 'Not saved: {reason}',
      'billing.tagUnsaved': 'not saved',
      'stat.rangeTokens': '{range} tokens',
      'action.export': 'Export',
      'action.exportCsv': 'CSV (daily)',
      'action.exportJson': 'JSON (snapshot)',
      'delta.hint': 'Versus the same days of the previous period, today excluded',
      'legend.less': 'Less',
      'legend.more': 'More',
      'tip.tokens': '{value} tokens',
      'tip.none': 'No activity',
      'tip.weekRange': '{start} – {end}',
      'tip.through': 'Through {date}',
      'tip.average7': '7-day average',
      'tip.total': 'Total',
      'chart.total': 'total {value}',
      'chart.empty': 'No data',
      'model.others': 'Other models',
      'model.unknown': 'Unknown model',
      'lens.total': 'Total',
      'lens.system': 'System prompt',
      'lens.tools': 'Tool definitions',
      'lens.user': 'User messages',
      'lens.inject': 'Injected context',
      'lens.skill': 'Skill injections',
      'lens.toolCalls': 'Tool calls',
      'lens.thinking': 'Reasoning',
      'lens.answers': 'Answers',
      'provider.deepseek-account': 'DeepSeek account',
      'provider.deepseek-official': 'DeepSeek official',
      'provider.deepseek-modlens': 'DeepSeek ModLens',
      'provider.unknown': 'Unknown',
      'provider.remove': 'Remove',
      'provider.settings': 'Provider settings',
      'action.back': 'Back',
      'settings.colId': 'Provider',
      'settings.colName': 'Display name',
      'settings.colUsage': 'All time',
      'settings.colBilling': 'Billing',
      'settings.removed': 'Removed',
      'billing.unset': 'Not set',
      'provider.restore': 'Restore',
      'provider.colName': 'Provider',
      'provider.colAmount': 'Tokens',
      'provider.colShare': 'Share',
      'provider.colHit': 'Cache hit',
      'status.loading': 'Scanning local session logs…',
      'action.refresh': 'Refresh',
      'action.retry': 'Retry',
      'action.update': 'Update to {version}',
      'action.updating': 'Updating…',
      'error.title': 'Failed to load usage stats',
      'error.stale': 'The last refresh failed',
      'empty.title': 'No sessions yet',
      'unit.day': 'd',
      'unit.hourShort': 'h',
      'unit.minuteShort': 'm',
      'unit.none': '—',
      'aria.activity': 'Token activity chart',
      'aria.model': 'Token by model chart',
      'aria.lens': 'Token stats chart',
      'aria.range': 'Time range',
      'aria.spark': 'Daily token trend (7-day average)',
      'aria.sparkDaily': 'Tokens per day',
      'aria.sparkWeekly': 'Tokens per week',
    }

    const ZH = {
      'panel.title': '个人主页',
      'stat.longestTurn': '最长任务用时',
      'stat.longestStreak': '最长连续天数',
      'stat.currentStreak': '当前连续天数',
      'section.activity': 'Token 活动',
      'section.model': '模型分布',
      'section.breakdown': 'Token 统计',
      'section.provider': '供应商分类',
      'mode.day': '每天',
      'mode.week': '每周',
      'mode.total': '累计总量',
      'grain.day': '按日',
      'grain.week': '按周',
      'grain.month': '按月',
      'range.day': '本日',
      'range.week': '本周',
      'range.month': '本月',
      'range.all': '累计',
      'range.custom': '自定义',
      'range.from': '开始',
      'range.to': '结束',
      'action.apply': '确定',
      'stat.streak': '连续天数',
      'stat.best': '最长 {n} 天',
      'stat.todayHit': '今日缓存命中率',
      'provider.rename': '改名',
      'section.project': '项目',
      'project.colName': '项目',
      'project.colSubagent': '子代理',
      'project.unknown': '未知项目',
      'project.others': '其他项目（{count}）',
      'model.modeTokens': '用量',
      'model.modeShare': '占比',
      'stat.tokens': '累计 Token 数',
      'stat.cost': '{range}花费',
      'stat.totalCost': '累计花费',
      'cost.hintUnset': '另有 {count} 家未设置计费方式，未计入',
      'cost.hintUnpriced': '部分用量没有已知的官方价，未计入',
      'cost.hintPeak': '有高峰 / 空闲时段的模型（DeepSeek）按官方价折算，高峰时段（北京时间工作日 9–12、14–18 点）的占比',
      'provider.colCost': '费用',
      'billing.official': '官方价',
      'billing.multiplier': '倍率',
      'billing.plan': '包月',
      'billing.free': '不计入',
      'billing.factor': '倍数',
      'billing.monthly': '月费（元）',
      'billing.since': '开始日期',
      'billing.reset': '恢复默认',
      'billing.cancel': '取消',
      'billing.listValue': '按官方价算 {value}',
      'billing.excluded': '不计入',
      'billing.planMonth': '{start} 起已用 {used} / 月费 {fee}',
      'billing.tagPlan': '包月',
      'billing.unpriced': '没有官方价：{models}',
      'billing.saveFailed': '没有存上：{reason}',
      'billing.tagUnsaved': '未保存',
      'stat.rangeTokens': '{range} Token',
      'action.export': '导出',
      'action.exportCsv': 'CSV（按天）',
      'action.exportJson': 'JSON（快照）',
      'delta.hint': '与上一周期的同样天数相比（不含今天）',
      'legend.less': '少',
      'legend.more': '多',
      'tip.tokens': '{value} tokens',
      'tip.none': '无活动',
      'tip.weekRange': '{start} – {end}',
      'tip.through': '截至 {date}',
      'tip.average7': '7 日均值',
      'tip.total': '合计',
      'chart.total': '总计 {value}',
      'chart.empty': '暂无数据',
      'model.others': '其他模型',
      'model.unknown': '未知模型',
      'lens.total': '总用量',
      'lens.system': '系统提示词',
      'lens.tools': '工具定义',
      'lens.user': '用户消息',
      'lens.inject': '注入内容',
      'lens.skill': '技能注入',
      'lens.toolCalls': '工具调用',
      'lens.thinking': '模型思考',
      'lens.answers': '模型回复',
      'provider.deepseek-account': 'DeepSeek 账号',
      'provider.deepseek-official': 'DeepSeek 官方',
      'provider.deepseek-modlens': 'DeepSeek ModLens',
      'provider.unknown': '未知来源',
      'provider.remove': '删除',
      'provider.settings': '供应商设置',
      'action.back': '返回',
      'settings.colId': '供应商',
      'settings.colName': '显示名',
      'settings.colUsage': '累计用量',
      'settings.colBilling': '计费方式',
      'settings.removed': '已删除',
      'billing.unset': '未设置',
      'provider.restore': '恢复',
      'provider.colName': '供应商',
      'provider.colAmount': '用量',
      'provider.colShare': '占比',
      'provider.colHit': '命中率',
      'status.loading': '正在统计本地会话日志…',
      'action.refresh': '刷新',
      'action.retry': '重试',
      'action.update': '更新到 {version}',
      'action.updating': '更新中…',
      'error.title': '读取用量统计失败',
      'error.stale': '最近一次刷新失败',
      'empty.title': '还没有可统计的会话',
      'unit.day': '天',
      'unit.hourShort': '小时',
      'unit.minuteShort': '分',
      'unit.none': '—',
      'aria.activity': 'Token 活动图',
      'aria.model': '模型分布图',
      'aria.lens': 'Token 统计环形图',
      'aria.range': '时间范围',
      'aria.spark': '每日用量趋势（7 日均线）',
      'aria.sparkDaily': '每日用量',
      'aria.sparkWeekly': '每周用量',
    }

    const localeBridge = {
      translate: null,
      localeId: 'zh-CN',
      listeners: new Set(),
      notify() {
        for (const listener of Array.from(localeBridge.listeners)) {
          try {
            listener()
          } catch (error) {
            console.warn('[dsh-profile-stats] locale listener failed', error)
          }
        }
      },
    }

    function fallbackTranslate(key) {
      const dict = String(localeBridge.localeId || '').toLowerCase().startsWith('zh') ? ZH : EN
      return dict[key] || ZH[key] || EN[key] || key
    }

    function format(template, vars) {
      if (!vars) return template
      return String(template).replace(/\{(\w+)\}/g, (match, name) => (vars[name] === undefined ? match : String(vars[name])))
    }

    function t(key, vars) {
      const translate = localeBridge.translate
      let text
      try {
        text = translate ? translate(key) : fallbackTranslate(key)
      } catch {
        text = fallbackTranslate(key)
      }
      if (!text || text === key) text = fallbackTranslate(key)
      return format(text, vars)
    }

    function currentLocaleId() {
      return localeBridge.localeId || 'zh-CN'
    }

    function isChineseLocale() {
      return String(currentLocaleId()).toLowerCase().startsWith('zh')
    }

    function useLocaleRevision() {
      const [, setRevision] = useState(0)
      useEffect(() => {
        const listener = () => setRevision((value) => value + 1)
        localeBridge.listeners.add(listener)
        return () => {
          localeBridge.listeners.delete(listener)
        }
      }, [])
      return null
    }

    function attachLocale(ctx) {
      if (localeBridge.translate) return true
      const locale = typeof ctx.get === 'function' ? ctx.get('locale') : undefined
      if (!locale) return false
      try {
        const snapshot = locale.getLocale ? locale.getLocale() : undefined
        // 中文包的 locale id 不一定是 zh-CN（可能是 zh / zh-Hans / zh-TW…），
        // 只注册死 zh-CN 会让中文界面回落到英文包，标签就变成 "Profile"。
        // 所以把当前语言目录里所有 zh* 以及激活语言本身都注册上。
        const localeIds = new Set(['en', 'zh-CN'])
        if (snapshot && typeof snapshot.active === 'string') localeIds.add(snapshot.active)
        const languages = snapshot && Array.isArray(snapshot.locales) ? snapshot.locales : []
        for (const language of languages) {
          if (!language || typeof language.id !== 'string') continue
          if (language.id === 'en' || language.id.toLowerCase().startsWith('zh')) localeIds.add(language.id)
        }
        // HMR 重载同一模块时 (ns, locale) 可能已经注册过：重复注册只抛这一条，
        // 不该连带让文案绑定失败，所以每份字典各自吞掉自己的错。
        for (const id of localeIds) {
          const dict = id.toLowerCase().startsWith('zh') ? ZH : EN
          try {
            locale.register(NS, id, dict)
          } catch (error) {
            console.warn(`[dsh-profile-stats] 文案 ${id} 已注册，复用现有字典：`, error && error.message ? error.message : error)
          }
        }
        localeBridge.translate = locale.bind(NS)
        if (snapshot && snapshot.active) localeBridge.localeId = snapshot.active
        if (typeof locale.subscribe === 'function') {
          locale.subscribe(() => {
            const next = locale.getLocale ? locale.getLocale() : undefined
            if (next && next.active) localeBridge.localeId = next.active
            localeBridge.notify()
          })
        }
        return true
      } catch (error) {
        console.warn('[dsh-profile-stats] 绑定文案失败：', error && error.message ? error.message : error)
        return false
      }
    }

    /* ---------------------------------------------------------------- 数值格式 */

    function toNumber(value) {
      return typeof value === 'number' && Number.isFinite(value) ? value : 0
    }

    /**
     * ≥ 1 万的数 → { value, unit }，一位小数：中文界面用「万 / 亿」，其他语言用 K / M / B。
     * 单位按「取一位小数之后」的值来选：99,999,999 不能显示成「10000.0 万」，999,950 不能显示成「1000.0K」。
     */
    function bigNumberParts(number) {
      const steps = isChineseLocale()
        ? [
            [1e8, '亿'],
            [1e4, '万'],
          ]
        : [
            [1e9, 'B'],
            [1e6, 'M'],
            [1e3, 'K'],
          ]
      for (let index = 0; index < steps.length; index += 1) {
        const [size, unit] = steps[index]
        if (number < size && index < steps.length - 1) continue
        const text = (number / size).toFixed(1)
        const bigger = steps[index - 1]
        if (bigger && Number(text) * size >= bigger[0]) return { value: (number / bigger[0]).toFixed(1), unit: bigger[1] }
        return { value: text, unit }
      }
      return { value: String(number), unit: '' }
    }

    /** 数和单位之间：中文的「万 / 亿」隔一个空格（1.2 万），K / M / B 紧挨着（1.2K）。 */
    function unitGap(unit) {
      return /^[KMB]$/.test(unit) ? '' : ' '
    }

    /** 列表的分隔符：中文用顿号，其他语言用逗号。 */
    function listJoin(items) {
      return items.join(isChineseLocale() ? '、' : ', ')
    }

    /**
     * token 数 → { value, unit }：一万以下写全（9,999），一万起见 bigNumberParts。
     * 只在渲染那一步调用；任何求和、占比都用原始整数。
     */
    function tokenParts(value) {
      const number = toNumber(value)
      if (number <= 0) return { value: '0', unit: '' }
      if (number >= 1e4) return bigNumberParts(number)
      return { value: number.toLocaleString(currentLocaleId()), unit: '' }
    }

    function formatTokens(value) {
      const parts = tokenParts(value)
      return parts.unit ? `${parts.value}${unitGap(parts.unit)}${parts.unit}` : parts.value
    }

    /** 纵轴刻度文案：去掉多余的 .0（1.0 亿 → 1 亿，1.0B → 1B）。 */
    function formatAxis(value) {
      const number = toNumber(value)
      if (number <= 0) return '0'
      return formatTokens(number).replace(/\.0(?=\s|[KMB])/, '')
    }

    /**
     * 百分比（0–100）→ 文案。极小的非零值写成「<0.1%」而不是「0.0%」（否则看起来像没有），
     * 不足 100 的值不会被四舍五入成「100.0%」。
     */
    function formatPercent(value, digits = 1) {
      const number = toNumber(value)
      if (number <= 0) return '0%'
      const step = Math.pow(10, -digits)
      if (number < step / 2) return `<${step.toFixed(digits)}%`
      if (number >= 100) return '100%'
      if (number >= 100 - step / 2) return `>${(100 - step).toFixed(digits)}%`
      return `${number.toFixed(digits)}%`
    }

    /** 纵轴步长取整齐值：1 / 2 / 2.5 / 5 × 10ⁿ，token 是整数所以步长至少为 1。 */
    function niceStep(max, count) {
      if (!(max > 0)) return 1
      const rough = max / (count || 4)
      const magnitude = Math.pow(10, Math.floor(Math.log10(rough)))
      const normalized = rough / magnitude
      const multiplier = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10
      return Math.max(1, multiplier * magnitude)
    }

    /** 坐标轴：{ max, ticks }，max 是步长的整数倍且不小于数据最大值。 */
    function niceScale(max, count) {
      const step = niceStep(max, count)
      const top = Math.max(step, Math.ceil(toNumber(max) / step) * step)
      const ticks = []
      for (let index = 0; index * step <= top + step / 1000; index += 1) ticks.push(index * step)
      return { max: top, step, ticks }
    }

    /** 毫秒 → [{ value, unit }]，例如 1 小时 2 分；没有数据时返回 null。 */
    function durationParts(ms) {
      const value = toNumber(ms)
      if (value <= 0) return null
      const totalMinutes = Math.round(value / 60000)
      const hours = Math.floor(totalMinutes / 60)
      const minutes = totalMinutes % 60
      if (hours <= 0) return [{ value: String(Math.max(minutes, 1)), unit: t('unit.minuteShort') }]
      if (minutes === 0) return [{ value: String(hours), unit: t('unit.hourShort') }]
      return [
        { value: String(hours), unit: t('unit.hourShort') },
        { value: String(minutes), unit: t('unit.minuteShort') },
      ]
    }

    /* ---------------------------------------------------------------- 日期 */

    function startOfDay(date) {
      const copy = new Date(date.getTime())
      copy.setHours(0, 0, 0, 0)
      return copy
    }

    /**
     * 本地日历 ± n 天。必须按年/月/日推，不能用「毫秒 − n × 86400000」：
     * 夏令时切换日只有 23/25 小时，毫秒差会落到前一天 23:00，周桶键变成周日、日桶跳过一天。
     */
    function addDays(date, days) {
      return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
    }

    /** 周一为一周起点的当地日期（热力图与模型分布同一口径）。 */
    function startOfWeek(date) {
      const copy = startOfDay(date)
      return addDays(copy, -((copy.getDay() + 6) % 7))
    }

    function localDateKey(date) {
      const year = date.getFullYear()
      const month = String(date.getMonth() + 1).padStart(2, '0')
      const day = String(date.getDate()).padStart(2, '0')
      return `${year}-${month}-${day}`
    }

    /** 'YYYY-MM-DD' → 本地 Date；格式不对返回 null（不拿字符串直接比大小）。 */
    function parseDateKey(key) {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''))
      if (!match) return null
      const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      return Number.isNaN(date.getTime()) ? null : date
    }

    /* ------------------------------------------------------------ 时间范围 */

    /** 顶部范围：本日、本周（周一起算）、本月、累计（不限起点）、自定义。 */
    const RANGE_IDS = ['day', 'week', 'month', 'all', 'custom']

    function daysBetween(start, end) {
      return Math.round((startOfDay(end).getTime() - startOfDay(start).getTime()) / 86400000) + 1
    }

    /**
     * 范围 → 起止日期键。
     *   本日：今天一天（kind = 'day'）；
     *   本周：本周一到今天（kind = 'week'，周一起算，和活动图一致；环比按周对齐）；
     *   本月：1 号到今天（kind = 'month'，环比按自然月对齐）；
     *   累计：没有起点（用今天作终点），环比没有「上一期」；
     *   自定义：custom = { startKey, endKey }，终点不晚于今天、起止颠倒时自动对调。
     * 不认识的范围也当累计处理。
     */
    function rangeWindow(range, todayKey, custom) {
      const end = parseDateKey(todayKey)
      if (range === 'day' && end) return { range, kind: 'day', days: 1, startKey: todayKey, endKey: todayKey }
      if (range === 'week' && end) {
        const first = startOfWeek(end)
        return { range, kind: 'week', days: daysBetween(first, end), startKey: localDateKey(first), endKey: todayKey }
      }
      if (range === 'month' && end) {
        return { range, kind: 'month', days: end.getDate(), startKey: localDateKey(new Date(end.getFullYear(), end.getMonth(), 1)), endKey: todayKey }
      }
      if (range === 'custom' && end && custom) {
        let first = parseDateKey(custom.startKey)
        let last = parseDateKey(custom.endKey)
        if (first && last) {
          if (first.getTime() > last.getTime()) [first, last] = [last, first]
          if (last.getTime() > end.getTime()) last = end
          if (first.getTime() > last.getTime()) first = last
          return { range, kind: 'custom', days: daysBetween(first, last), startKey: localDateKey(first), endKey: localDateKey(last) }
        }
      }
      return { range, days: 0, startKey: '', endKey: todayKey }
    }

    /**
     * 环比要比的两段：本期里已经过完的天（不含今天）对上一期的前同样天数。
     * 直接拿「含今天的 N 天」去比「完整的上一个 N 天」会偏低——今天还没过完，越早看越低。
     * 没有「上一期」的范围返回 null（页面据此不显示环比）：不限起点的；本日（今天还没过完）；本周一、本月 1 号（本期还没有过完的天）。
     */
    function deltaWindows(rangeWin, todayKey) {
      if (!rangeWin || !rangeWin.startKey || !(rangeWin.days >= 1)) return null
      const start = parseDateKey(rangeWin.startKey)
      const end = parseDateKey(rangeWin.endKey)
      if (!start || !end) return null
      // 终点是今天时今天还没过完，不算；自定义范围整段都在过去时每一天都已过完
      const endsToday = !todayKey || rangeWin.endKey >= todayKey
      const lastFull = endsToday ? addDays(end, -1) : end
      if (lastFull.getTime() < start.getTime()) return null
      const current = { startKey: rangeWin.startKey, endKey: localDateKey(lastFull) }
      if (rangeWin.kind === 'week') {
        // 本周：对上周从周一起的同样天数（本周一、二对上周一、二）
        const previousStart = addDays(start, -7)
        return {
          current,
          previous: { startKey: localDateKey(previousStart), endKey: localDateKey(addDays(previousStart, daysBetween(start, lastFull) - 1)) },
        }
      }
      if (rangeWin.kind === 'month') {
        // 本月：对上个月从 1 号起的同样天数（11 月 1–7 日对 10 月 1–7 日），不超过上个月的最后一天
        const finished = daysBetween(start, lastFull)
        const previousStart = new Date(start.getFullYear(), start.getMonth() - 1, 1)
        const previousMonthEnd = new Date(start.getFullYear(), start.getMonth(), 0)
        let previousEnd = addDays(previousStart, finished - 1)
        if (previousEnd.getTime() > previousMonthEnd.getTime()) previousEnd = previousMonthEnd
        return { current, previous: { startKey: localDateKey(previousStart), endKey: localDateKey(previousEnd) } }
      }
      return {
        current,
        previous: { startKey: localDateKey(addDays(start, -rangeWin.days)), endKey: localDateKey(addDays(lastFull, -rangeWin.days)) },
      }
    }

    function emptyUsage() {
      return { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }
    }

    /** 把一份四项用量加进 target（没有就新建），返回 target。 */
    function addUsage(target, usage) {
      const sum = target || emptyUsage()
      const source = usage || {}
      sum.inputTokens += toNumber(source.inputTokens)
      sum.cacheReadTokens += toNumber(source.cacheReadTokens)
      sum.cacheWriteTokens += toNumber(source.cacheWriteTokens)
      sum.outputTokens += toNumber(source.outputTokens)
      return sum
    }

    /**
     * 缓存命中率（0–100）= 缓存命中 ÷ 全部输入（未缓存输入 + 缓存命中 + 缓存写入）。
     * 缓存写入要付费、不是命中，只进分母；没有写入时就是 DeepSeek 的 命中 ÷（命中 + 未命中）。
     * 没有任何输入时返回 null（页面显示「—」，不显示 0%）。
     */
    function cacheHitRate(usage) {
      const source = usage || {}
      const read = Math.max(0, toNumber(source.cacheReadTokens))
      const all = read + Math.max(0, toNumber(source.inputTokens)) + Math.max(0, toNumber(source.cacheWriteTokens))
      return all > 0 ? (read / all) * 100 : null
    }

    /** Token 统计的八类，顺序和宿主每日明细里的 mix 数组一致（index.js 的 MIX_KEYS）。 */
    const MIX_KEYS = ['system', 'tools', 'user', 'inject', 'skill', 'toolCalls', 'thinking', 'answers']

    function emptySummary() {
      return {
        tokens: 0,
        calls: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        byProvider: {},
        providerUsage: {},
        byModel: {},
        byProject: {},
        byProjectSubagent: {},
        mix: MIX_KEYS.map(() => 0),
        days: 0,
        activeDays: 0,
      }
    }

    /** 用日明细汇总一段窗口（起止都包含，任一端为空表示不设限）。 */
    function summarizeDaily(daily, startKey, endKey) {
      const summary = emptySummary()
      for (const entry of indexDaily(daily).values()) {
        const date = entry.date
        if (startKey && date < startKey) continue
        if (endKey && date > endKey) continue
        const tokens = toNumber(entry.tokens)
        summary.days += 1
        if (tokens > 0) summary.activeDays += 1
        summary.tokens += tokens
        summary.calls += toNumber(entry.calls)
        summary.inputTokens += toNumber(entry.inputTokens)
        summary.outputTokens += toNumber(entry.outputTokens)
        // 旧版宿主的日明细只有读写合并的 cacheTokens（升级后宿主重载前会短暂遇到）
        summary.cacheReadTokens += toNumber(entry.cacheReadTokens === undefined ? entry.cacheTokens : entry.cacheReadTokens)
        summary.cacheWriteTokens += toNumber(entry.cacheWriteTokens)
        if (Array.isArray(entry.mix)) for (let index = 0; index < MIX_KEYS.length; index += 1) summary.mix[index] += Math.max(0, toNumber(entry.mix[index]))
        for (const [id, amount] of Object.entries(entry.byProvider || {})) {
          summary.byProvider[id] = toNumber(summary.byProvider[id]) + toNumber(amount)
        }
        for (const [id, usage] of Object.entries(entry.providerUsage || {})) {
          summary.providerUsage[id] = addUsage(summary.providerUsage[id], usage)
        }
        for (const [id, amount] of Object.entries(entry.byModel || {})) {
          summary.byModel[id] = toNumber(summary.byModel[id]) + toNumber(amount)
        }
        for (const [id, amount] of Object.entries(entry.byProject || {})) {
          summary.byProject[id] = toNumber(summary.byProject[id]) + toNumber(amount)
        }
        for (const [id, amount] of Object.entries(entry.byProjectSubagent || {})) {
          summary.byProjectSubagent[id] = toNumber(summary.byProjectSubagent[id]) + toNumber(amount)
        }
      }
      return summary
    }

    /** 汇总结果 → Token 统计需要的 totals 形状。 */
    function lensTotalsOf(summary) {
      return { tokens: summary.tokens, mix: summary.mix }
    }

    /** 日明细 → 连续日序列（缺的补 0），给指标卡的迷你趋势用。 */
    function dailySeries(daily, startKey, endKey) {
      const byDate = indexDaily(daily)
      const start = parseDateKey(startKey)
      const end = parseDateKey(endKey)
      const points = []
      if (!start || !end) return points
      for (let date = start; date.getTime() <= end.getTime(); date = addDays(date, 1)) {
        const key = localDateKey(date)
        const entry = byDate.get(key)
        points.push({ key, tokens: entry ? toNumber(entry.tokens) : 0 })
      }
      return points
    }

    /** 7 日移动平均：开头的 6 天用窗口之外的上下文补齐，避免趋势线起步被削平。 */
    function movingAverage(daily, points, windowSize = 7) {
      if (points.length === 0) return []
      const byDate = indexDaily(daily)
      const first = parseDateKey(points[0].key)
      const context = []
      for (let offset = windowSize - 1; offset >= 1; offset -= 1) {
        const key = localDateKey(addDays(first, -offset))
        const entry = byDate.get(key)
        context.push(entry ? toNumber(entry.tokens) : 0)
      }
      const values = context.concat(points.map((point) => toNumber(point.tokens)))
      return points.map((_, index) => {
        let sum = 0
        for (let cursor = index; cursor < index + windowSize; cursor += 1) sum += values[cursor] || 0
        return sum / windowSize
      })
    }

    /**
     * 第一张卡右边的趋势画什么（主人指定）：
     *   - 本日：最近 7 天，一天一根柱（kind = 'days'），今天那根是 current；
     *   - 本周：最近 4 周（含本周），一周一根柱，柱高是那一周的合计（kind = 'weeks'），本周那根是 current；
     *   - 本月：本月每天的用量，折线（kind = 'line'）；自定义 31 天以内同样画每天；
     *   - 累计：最近 90 天的 7 日均线（kind = 'average'）；更长的自定义画整个窗口的 7 日均线。
     * 窗口都以范围的终点为准（自定义的终点可以在过去）。没有终点时返回 null。
     */
    function tokenTrend(daily, range, rangeWin, todayKey) {
      const end = rangeWin ? parseDateKey(rangeWin.endKey) : null
      if (!end) return null
      const endKey = rangeWin.endKey
      if (range === 'day') {
        const points = dailySeries(daily, localDateKey(addDays(end, -6)), endKey)
        return { kind: 'days', points: points.map((point) => ({ ...point, current: point.key === todayKey })) }
      }
      if (range === 'week') {
        const byDate = indexDaily(daily)
        const thisWeek = startOfWeek(end)
        const points = []
        for (let back = 3; back >= 0; back -= 1) {
          const start = addDays(thisWeek, -7 * back)
          const startKey = localDateKey(start)
          const sunday = localDateKey(addDays(start, 6))
          // 本周只算到范围终点（今天）
          const stopKey = sunday > endKey ? endKey : sunday
          let tokens = 0
          for (let date = start; localDateKey(date) <= stopKey; date = addDays(date, 1)) {
            const entry = byDate.get(localDateKey(date))
            if (entry) tokens += toNumber(entry.tokens)
          }
          points.push({ key: startKey, endKey: stopKey, tokens, current: back === 0 })
        }
        return { kind: 'weeks', points }
      }
      if (range === 'month' || (range === 'custom' && rangeWin.days > 0 && rangeWin.days <= 31)) {
        return { kind: 'line', points: dailySeries(daily, rangeWin.startKey, endKey) }
      }
      // 累计只画最近 90 天，避免几百个点挤成一团
      const startKey = rangeWin.startKey || localDateKey(addDays(end, -89))
      const points = dailySeries(daily, startKey, endKey)
      return { kind: 'average', points, average: movingAverage(daily, points) }
    }

    /** 环比百分比；上一期为 0 时没有意义（不显示）。 */
    function deltaPercent(current, previous) {
      if (!(previous > 0)) return null
      return ((toNumber(current) - toNumber(previous)) / previous) * 100
    }

    /** 环比文案。上一期用量很少时可以到几万个百分点：四位数起不留小数、加千分位（+57,893%），免得撑宽卡片。 */
    function formatDelta(value) {
      const number = toNumber(value)
      const sign = number > 0 ? '+' : ''
      if (Math.abs(number) >= 1000) return `${sign}${Math.round(number).toLocaleString('en-US')}%`
      return `${sign}${number.toFixed(1)}%`
    }

    /* ------------------------------------------------------------ 费用 */

    /**
     * DeepSeek 官方价（元 / 百万 token），按生效时间（UTC 毫秒）排列。出处：api-docs.deepseek.com 的价格页，
     * 以及 2026-08-13、2026-09-10 两份调价公告里的价格表。空闲时段是高峰价的一半（见 isPeakHour）。
     * 2026-08-17 00:00（北京时间）之前的价格官方文档里查不到，那段用量算「未定价」，不硬编。
     * 旧模型名 deepseek-v4-flash / -vision 已由 V4.1 Flash 提供、按 Flash 价计费；中转站的 deepseek-v4-1-flash* 同属 Flash。
     * 火山方舟独有的 deepseek-v4-1-flash 经济版（-economy）单独一档，按方舟模型价格页的按量价（2026-11）：比 Flash 便宜两成。
     */
    const OFFICIAL_PRICES = [
      { family: 'flash', from: Date.UTC(2026, 7, 16, 16), peak: { hit: 0.1, miss: 3, output: 9 }, offPeak: { hit: 0.05, miss: 1.5, output: 4.5 } },
      { family: 'flash', from: Date.UTC(2026, 8, 10, 4), peak: { hit: 0.04, miss: 2, output: 8 }, offPeak: { hit: 0.02, miss: 1, output: 4 } },
      { family: 'pro', from: Date.UTC(2026, 7, 16, 16), peak: { hit: 0.3, miss: 9, output: 27 }, offPeak: { hit: 0.15, miss: 4.5, output: 13.5 } },
      { family: 'flash-economy', from: Date.UTC(2026, 7, 16, 16), peak: { hit: 0.032, miss: 1.6, output: 6.4 }, offPeak: { hit: 0.016, miss: 0.8, output: 3.2 } },
    ]

    /** 2026 年法定节假日（国务院办公厅 2025-11-04 通知）：这些天全天按空闲时段计价。周末本来就是空闲时段。 */
    const CN_HOLIDAYS = [
      ['2026-01-01', '2026-01-03'],
      ['2026-02-15', '2026-02-23'],
      ['2026-04-04', '2026-04-06'],
      ['2026-05-01', '2026-05-05'],
      ['2026-06-19', '2026-06-21'],
      ['2026-09-25', '2026-09-27'],
      ['2026-10-01', '2026-10-07'],
    ]

    /** 直连 DeepSeek 官方 API 的供应商 id：没设置计费方式时按官方价算花费；其余没设置的只显示官方价折算。 */
    const OFFICIAL_PROVIDERS = ['deepseek-official', 'deepseek-account']

    let holidayKeys = null
    function holidaySet() {
      if (holidayKeys) return holidayKeys
      holidayKeys = new Set()
      for (const [first, last] of CN_HOLIDAYS) {
        const end = parseDateKey(last)
        for (let date = parseDateKey(first); date && end && date.getTime() <= end.getTime(); date = addDays(date, 1)) holidayKeys.add(localDateKey(date))
      }
      return holidayKeys
    }

    /** 模型 → 价格系列（flash / pro）；不是 DeepSeek 模型时返回 ''（没有内置官方价）。 */
    function priceFamily(model) {
      const id = modelBaseId(model)
      if (!id.startsWith('deepseek-')) return ''
      if (/(^|-)pro(-|$)/.test(id)) return 'pro'
      if (/(^|-)flash(-|$)/.test(id)) return /(^|-)economy(-|$)/.test(id) ? 'flash-economy' : 'flash'
      return ''
    }

    /**
     * 去掉 Ollama 的「名字:标签」里的标签（宿主已经把点、下划线换成了「-」）：
     *   云端（:cloud、:671b-cloud）跑的就是官方那个模型，标签整个去掉，和官方的算同一个模型；
     *   本地的参数量（:14b、:1-5b）留成名字的一部分（deepseek-r1:14b 是蒸馏的小模型，和官方 R1 不是一个东西）；
     *   :latest、量化格式（q4-k-m、fp16）这类去掉。
     */
    function modelBaseId(model) {
      const text = String(model || '').toLowerCase()
      const colon = text.indexOf(':')
      if (colon <= 0) return text
      const name = text.slice(0, colon)
      const tag = text.slice(colon + 1)
      if (/(^|-)cloud$/.test(tag)) return name
      const size = tag.match(/^(\d+(?:-\d+)?[bm])(?:-|$)/)
      return size ? `${name}-${size[1].replace('-', '.')}` : name
    }

    /** UTC 小时序号 → 是否 DeepSeek 高峰时段：北京时间周一至周五 9–12、14–18 点，法定节假日除外。 */
    function isPeakHour(epochHour) {
      const beijing = new Date((toNumber(epochHour) + 8) * 3600000)
      const weekday = beijing.getUTCDay()
      if (weekday === 0 || weekday === 6) return false
      const hour = beijing.getUTCHours()
      if (!((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18))) return false
      const key = `${beijing.getUTCFullYear()}-${String(beijing.getUTCMonth() + 1).padStart(2, '0')}-${String(beijing.getUTCDate()).padStart(2, '0')}`
      return !holidaySet().has(key)
    }

    /**
     * 某个模型在某个小时的官方单价（每百万 token）：{ currency, miss, hit, write, output, peak, timed }；没有已知价格时返回 null。
     * flat 为 true 时不分峰谷，一律按高峰时段价：只有直连 DeepSeek 官方、按官方价计费的供应商才真的分峰谷；
     * 中转站、coding plan 这些全天一个价，而中转站报的「官方价 X 折」都是拿 DeepSeek 的高峰价当基准
     * （apiranking 汇总的二十多家逐家核对过），方舟按量的 V4-Pro 一口价也等于高峰价，所以统一价用高峰价。
     *   DeepSeek 的 Flash / Pro：内置的人民币价表（按调用时间选调价、分高峰 / 空闲时段，timed = true），
     *     2026-08-17 之前没有已知价格（不退回价格表，免得用别家转售的旧价）；
     *   其他模型：宿主随快照发来的价格表（LiteLLM，美元），缓存读 / 写没有单独价格时按未缓存输入价。
     */
    function officialRate(model, epochHour, table, flat) {
      const family = priceFamily(model)
      if (family) {
        const at = toNumber(epochHour) * 3600000
        let row = null
        for (const candidate of OFFICIAL_PRICES) {
          if (candidate.family === family && candidate.from <= at && (!row || candidate.from > row.from)) row = candidate
        }
        if (!row) return null
        const peak = !flat && isPeakHour(epochHour)
        // 统一价（flat）= 高峰价；按官方价计费的按调用时间分高峰 / 空闲
        const price = flat || peak ? row.peak : row.offPeak
        return { currency: 'CNY', miss: price.miss, hit: price.hit, write: price.miss, output: price.output, peak, timed: !flat }
      }
      const listed = table && Object.prototype.hasOwnProperty.call(table, model) && Array.isArray(table[model]) ? table[model] : null
      if (!listed) return null
      const [input, output, cacheRead, cacheWrite] = listed
      if (![input, output].every((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0)) return null
      // 输入输出都是 0：四项全 0 才是官方标明的免费；[0, 0, null, null] 是还没定价的占位
      if (input === 0 && output === 0 && !(cacheRead === 0 && cacheWrite === 0)) return null
      const or = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : input)
      return { currency: 'USD', miss: input, hit: or(cacheRead), write: or(cacheWrite), output, peak: false, timed: false }
    }

    /** 计费方式：官方价、倍率（官方价 × 倍数）、包月、不计入。 */
    const BILLING_MODES = ['official', 'multiplier', 'plan', 'free']

    /** 某个供应商的计费方式：本机设置的优先（不认识的写法当没设置）；没设置时官方直连按官方价，其余是「未设置」。 */
    function billingOf(provider, settings) {
      const entry = settings && settings[provider]
      if (entry && BILLING_MODES.includes(entry.mode)) return entry
      return OFFICIAL_PROVIDERS.includes(provider) ? { mode: 'official', auto: true } : { mode: 'unset' }
    }

    function daysInMonth(date) {
      return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
    }

    /**
     * 一段日期内的费用（人民币）。slots 是宿主按小时记的 [小时序号, 供应商, 模型, 项目键, 未缓存输入, 缓存读, 缓存写, 输出]。
     * options：{ table（价格表：模型 → [输入, 输出, 缓存读, 缓存写] 美元 / 百万），usdCny（美元兑人民币） }
     *   value     按官方价折算（所有人都有；美元价按汇率换算）。只有计费方式是「官方价」的供应商（直连 DeepSeek）分峰谷，
     *             其余（倍率、包月、不计入、未设置）一律按不分峰谷的统一价（高峰时段价，中转站的「官方价」就是它）
     *   peakValue / peakBase  分峰谷计价的那部分里，高峰时段的部分 / 全部——高峰占比只看这些
     *   spend     按各家计费方式：官方 = value，倍率 = value × 倍数，包月 = value（用量换算成钱；月费只用来对比，见 planCycleStart），
     *             不计入 = 0，未设置 = 不知道（不算进 spend，列在 unset 里）
     *   unpricedTokens  花费要按官方价算、却没有已知官方价的用量（官方 / 倍率 / 包月）：这部分没算进 spend。
     *             不计入的用量不需要官方价，不算在里面
     *   byProject 各项目的花费；用量全部来自未设置 / 不计入的供应商的项目不出现（页面写「—」，不是 ¥0）
     */
    function computeCosts(daily, startKey, endKey, settings, todayKey, options) {
      const table = (options && options.table) || {}
      const usdCny = options && typeof options.usdCny === 'number' && options.usdCny > 0 ? options.usdCny : 1
      const toCny = (amount, currency) => (currency === 'USD' ? amount * usdCny : amount)
      const result = { spend: 0, value: 0, peakValue: 0, peakBase: 0, usdValue: 0, unpricedTokens: 0, byProvider: {}, byProject: {}, unset: [] }
      const rowOf = (id) => {
        if (!Object.prototype.hasOwnProperty.call(result.byProvider, id)) {
          const bill = billingOf(id, settings)
          result.byProvider[id] = { spend: bill.mode === 'unset' ? null : 0, value: 0, unpricedTokens: 0, mode: bill.mode, billing: bill, models: [], unpriced: [] }
        }
        return result.byProvider[id]
      }
      const addProject = (key, amount) => {
        result.byProject[key] = toNumber(result.byProject[key]) + amount
      }
      const entries = indexDaily(daily)
      for (const entry of entries.values()) {
        if ((startKey && entry.date < startKey) || (endKey && entry.date > endKey)) continue
        for (const slot of entry.slots || []) {
          const [hour, id, model, project] = slot
          const input = toNumber(slot[4])
          const read = toNumber(slot[5])
          const write = toNumber(slot[6])
          const output = toNumber(slot[7])
          const tokens = input + read + write + output
          const row = rowOf(id)
          if (!row.models.includes(model)) row.models.push(model)
          const bill = row.billing
          // 只有按官方价计费的（直连 DeepSeek）分峰谷；其余按统一价换算
          const rate = officialRate(model, hour, table, bill.mode !== 'official')
          const value = rate ? toCny((input * rate.miss + read * rate.hit + write * rate.write + output * rate.output) / 1e6, rate.currency) : null
          if (value !== null) {
            row.value += value
            result.value += value
            if (rate.currency === 'USD') result.usdValue += value
            if (rate.timed) {
              result.peakBase += value
              if (rate.peak) result.peakValue += value
            }
          }
          // 这一格的花费要不要用官方价：官方、倍率、包月要；未设置的格子显示的也是官方价
          const needsList = bill.mode === 'official' || bill.mode === 'multiplier' || bill.mode === 'plan' || bill.mode === 'unset'
          if (value === null && needsList) {
            row.unpricedTokens += tokens
            if (!row.unpriced.includes(model)) row.unpriced.push(model)
            if (bill.mode !== 'unset') result.unpricedTokens += tokens
          }
          let spend = 0
          if (bill.mode === 'official') spend = value === null ? 0 : value
          else if (bill.mode === 'multiplier') spend = value === null ? 0 : value * toNumber(bill.factor)
          else if (bill.mode === 'plan') spend = value === null ? 0 : value
          if (bill.mode === 'unset' || bill.mode === 'free') continue
          row.spend += spend
          result.spend += spend
          addProject(project, spend)
        }
      }
      for (const [id, row] of Object.entries(result.byProvider)) if (row.mode === 'unset') result.unset.push(id)
      result.unset.sort()
      return result
    }

    /**
     * 包月这一个订阅月从哪天开始：开始日期是几号，每个月就从几号续费（那个月没有这一天时取月末）；
     * 没填开始日期按自然月（1 号）。开始日期在今天之后时返回开始日期（还没开始，本月已用是 0）。
     */
    function planCycleStart(since, todayKey) {
      const today = parseDateKey(todayKey)
      if (!today) return ''
      const start = validDateKey(since) ? parseDateKey(since) : null
      if (!start) return localDateKey(new Date(today.getFullYear(), today.getMonth(), 1))
      if (start.getTime() > today.getTime()) return since
      const day = start.getDate()
      const anchorIn = (year, month) => {
        const first = new Date(year, month, 1)
        return new Date(first.getFullYear(), first.getMonth(), Math.min(day, daysInMonth(first)))
      }
      let anchor = anchorIn(today.getFullYear(), today.getMonth())
      if (anchor.getTime() > today.getTime()) anchor = anchorIn(today.getFullYear(), today.getMonth() - 1)
      if (anchor.getTime() < start.getTime()) anchor = start
      return localDateKey(anchor)
    }

    /** 真实存在的日历日 YYYY-MM-DD（2026-02-31 不算），年份在 2000 ~ 2100 之间。 */
    function validDateKey(text) {
      if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
      const year = Number(text.slice(0, 4))
      const date = parseDateKey(text)
      return year >= 2000 && year <= 2100 && Boolean(date) && localDateKey(date) === text
    }

    /**
     * 金额 → 显示片段：100 元以下两位小数（¥5.50），以上一位（¥1,234.5）；一万起写「¥1.2 万」（英文界面写 ¥12.3K）；
     * 极小的非零值写「<¥0.01」。格式按「取整之后」的值选：99.996 是 ¥100，9999.96 是 ¥1.0 万，不会出现 ¥100.00 / ¥10,000。
     */
    function moneyParts(value) {
      const number = toNumber(value)
      if (number <= 0) return [{ prefix: '¥', value: '0', unit: '' }]
      if (number < 0.005) return [{ prefix: '<¥', value: '0.01', unit: '' }]
      const cents = Math.round(number * 100) / 100
      if (cents < 100) return [{ prefix: '¥', value: cents.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), unit: '' }]
      const tenths = Math.round(number * 10) / 10
      // 100 元以上的整数（月费 199）不写「.0」
      if (tenths < 1e4) return [{ prefix: '¥', value: tenths.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace(/\.0$/, ''), unit: '' }]
      const big = bigNumberParts(number)
      return [{ prefix: '¥', value: big.value, unit: big.unit }]
    }

    function formatMoney(value) {
      const part = moneyParts(value)[0]
      return `${part.prefix}${part.value}${part.unit ? `${unitGap(part.unit)}${part.unit}` : ''}`
    }

    /* -------------------------------------------------------- 导出（CSV / JSON） */

    function downloadFile(name, type, text) {
      if (typeof document === 'undefined' || typeof Blob === 'undefined') return false
      const blob = new Blob([text], { type })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      return true
    }

    /** CSV 单元格：含逗号、引号或换行时用双引号包起来，内部引号写两遍（RFC 4180）。 */
    function csvCell(value) {
      const text = String(value)
      // 不用含引号的正则字面量：test/helpers/client-source.mjs 按引号切片源码，会把它当成字符串开头
      const quoted = ['"', ',', '\r', '\n'].some((char) => text.includes(char))
      return quoted ? `"${text.split('"').join('""')}"` : text
    }

    /** 每天一行；供应商按范围内总量降序各占一列。Excel 需要 BOM 才认 UTF-8。 */
    function buildCsv(daily, summary, startKey, endKey) {
      const providers = Object.keys(summary.byProvider || {}).sort(
        (left, right) => toNumber(summary.byProvider[right]) - toNumber(summary.byProvider[left]) || (left < right ? -1 : 1),
      )
      const rows = []
      rows.push(['date', 'tokens', 'calls', 'input', 'output', 'cache_read', 'cache_write', ...providers].map(csvCell).join(','))
      for (const entry of indexDaily(daily).values()) {
        if (startKey && entry.date < startKey) continue
        if (endKey && entry.date > endKey) continue
        rows.push(
          [
            entry.date,
            toNumber(entry.tokens),
            toNumber(entry.calls),
            toNumber(entry.inputTokens),
            toNumber(entry.outputTokens),
            toNumber(entry.cacheReadTokens === undefined ? entry.cacheTokens : entry.cacheReadTokens),
            toNumber(entry.cacheWriteTokens),
            ...providers.map((id) => toNumber((entry.byProvider || {})[id])),
          ]
            .map(csvCell)
            .join(','),
        )
      }
      return `\ufeff${rows.join('\r\n')}\r\n`
    }

    function formatDate(date, options) {
      try {
        return new Intl.DateTimeFormat(currentLocaleId(), options).format(date)
      } catch {
        return localDateKey(date)
      }
    }

    /** 自定义范围的简写：今年的写「10/1–10/31」，跨年或往年带上年份。 */
    function rangeText(rangeWin, todayKey) {
      const start = parseDateKey(rangeWin && rangeWin.startKey)
      const end = parseDateKey(rangeWin && rangeWin.endKey)
      if (!start || !end) return ''
      const thisYear = (parseDateKey(todayKey) || new Date()).getFullYear()
      const options = start.getFullYear() === thisYear && end.getFullYear() === thisYear ? { month: 'numeric', day: 'numeric' } : { year: 'numeric', month: 'numeric', day: 'numeric' }
      const first = formatDate(start, options)
      return start.getTime() === end.getTime() ? first : `${first}–${formatDate(end, options)}`
    }

    function monthLabel(date) {
      return formatDate(date, { month: 'short' })
    }

    /* ------------------------------------------------------------ 数据派生 */

    /** daily[] → Map(dateKey → entry)，只收格式正确的日期。 */
    function indexDaily(daily) {
      const map = new Map()
      for (const entry of Array.isArray(daily) ? daily : []) {
        if (entry && parseDateKey(entry.date)) map.set(entry.date, entry)
      }
      return map
    }

    /** 指标卡里不跟范围走的几个数。 */
    function deriveKpis(snapshot) {
      const totals = (snapshot && snapshot.totals) || {}
      return {
        tokens: toNumber(totals.tokens),
        longestTurnMs: toNumber(totals.longestTurnMs),
        longestStreak: toNumber(totals.longestStreak),
        currentStreak: toNumber(totals.currentStreak),
      }
    }

    /* -------------------------------------------------------------- 数据拉取 */

    /**
     * 宿主把 slots 里的供应商 / 模型 / 项目换成了编号（对照表在 slotKeys，省掉快照的大半体积）：还原成名字，
     * 后面的计算都按名字来。旧版宿主没有 slotKeys，slots 里本来就是名字，原样返回。
     */
    function decodeSnapshot(payload) {
      if (!payload || typeof payload !== 'object' || !payload.slotKeys || typeof payload.slotKeys !== 'object' || !Array.isArray(payload.daily)) return payload
      const keys = payload.slotKeys
      const pick = (list, index) => (Array.isArray(list) && typeof list[index] === 'string' ? list[index] : '')
      const daily = payload.daily.map((entry) =>
        entry && Array.isArray(entry.slots)
          ? {
              ...entry,
              slots: entry.slots.map((slot) =>
                Array.isArray(slot) ? [slot[0], pick(keys.providers, slot[1]), pick(keys.models, slot[2]), pick(keys.projects, slot[3]), ...slot.slice(4)] : slot,
              ),
            }
          : entry,
      )
      return { ...payload, daily }
    }

    /**
     * 快照轮询。`reload()` 立刻重拉一次；`refresh()` 先请求宿主重扫，再立刻重拉——
     * 新快照带 scanning: true，于是切到 900ms 快轮询，扫描进度和新数字马上可见。
     * 宿主给快照带 ETag：浏览器自己带 If-None-Match 去问，没变时宿主回 304；ETag 和上一份一样时也不重新解析、不触发重绘。
     */
    function useSnapshot(intervalMs = 45000) {
      const [snapshot, setSnapshot] = useState(null)
      const [error, setError] = useState(null)
      const loaderRef = useRef(null)

      useEffect(() => {
        let alive = true
        let timer = null
        // 每次请求一个序号：连点刷新时，先发出的慢请求不能覆盖后发出的新结果。
        let ticket = 0
        let lastTag = ''
        let lastPayload = null

        const schedule = (delay) => {
          if (timer) clearTimeout(timer)
          timer = setTimeout(load, delay)
        }

        const load = async () => {
          ticket += 1
          const mine = ticket
          if (timer) {
            clearTimeout(timer)
            timer = null
          }
          // 宿主卡住时不能让轮询永久停摆：15 秒没回应就当失败，按失败节奏重试。
          const controller = typeof AbortController === 'function' ? new AbortController() : null
          const abortTimer = controller ? setTimeout(() => controller.abort(), 15000) : null
          try {
            const response = await fetch(SNAPSHOT_URL, {
              headers: { accept: 'application/json' },
              cache: 'no-cache',
              signal: controller ? controller.signal : undefined,
            })
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const tag = response.headers && typeof response.headers.get === 'function' ? response.headers.get('etag') || '' : ''
            if (tag && tag === lastTag && lastPayload) {
              if (!alive || mine !== ticket) return
              setError(null)
              schedule(lastPayload.scanning ? 900 : intervalMs)
              return
            }
            const payload = decodeSnapshot(await response.json())
            if (!alive || mine !== ticket) return
            const next = payload && typeof payload === 'object' ? payload : null
            lastTag = tag
            lastPayload = next
            setSnapshot(next)
            setError(null)
            schedule(next && next.scanning ? 900 : intervalMs)
          } catch (failure) {
            if (!alive || mine !== ticket) return
            setError(failure || new Error('request failed'))
            schedule(4000)
          } finally {
            if (abortTimer) clearTimeout(abortTimer)
          }
        }

        loaderRef.current = load
        load()
        return () => {
          alive = false
          loaderRef.current = null
          if (timer) clearTimeout(timer)
        }
      }, [intervalMs])

      const reload = useCallback(() => (loaderRef.current ? loaderRef.current() : Promise.resolve()), [])

      const refresh = useCallback(async () => {
        try {
          await fetch(REFRESH_URL, { method: 'POST' })
        } catch {
          /* 宿主没回应也照样重拉一次快照，错误态由快照请求呈现 */
        }
        return reload()
      }, [reload])

      return { snapshot, error, refresh, reload }
    }

    function prefersReducedMotion() {
      try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      } catch {
        return false
      }
    }

    /**
     * 数值过渡：目标值变化时用 requestAnimationFrame 从当前显示值缓动到新值（三次缓出）。
     * 只影响显示，data-value 等属性始终给原始整数；没有 rAF 或用户要求减少动效时直接跳到终值。
     */
    function useTween(target, duration) {
      const [shown, setShown] = useState(target)
      const current = useRef(target)
      useEffect(() => {
        const raf = typeof window !== 'undefined' ? window.requestAnimationFrame : undefined
        const from = current.current
        if (typeof raf !== 'function' || prefersReducedMotion() || from === target) {
          current.current = target
          setShown(target)
          return undefined
        }
        let frame = 0
        let began = null
        const step = (time) => {
          if (began === null) began = time
          const progress = Math.min(1, (time - began) / duration)
          const eased = 1 - Math.pow(1 - progress, 3)
          const value = progress >= 1 ? target : from + (target - from) * eased
          current.current = value
          setShown(value)
          if (progress < 1) frame = raf(step)
        }
        frame = raf(step)
        return () => {
          if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame)
        }
      }, [target, duration])
      return shown
    }

    /** 组件是否仍挂载（异步流程里决定还要不要 setState）。 */
    function useMounted() {
      const mounted = useRef(true)
      useEffect(() => {
        mounted.current = true
        return () => {
          mounted.current = false
        }
      }, [])
      return mounted
    }

    /* ------------------------------------------------------------------ 图标 */

    function ProfileIcon(props) {
      const size = props && typeof props.size === 'number' ? props.size : 20
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          style: { display: 'block' },
        },
        h('circle', { cx: 12, cy: 8.2, r: 3.5 }),
        h('path', { d: 'M4.9 19.6c.7-3.2 3.6-5.1 7.1-5.1s6.4 1.9 7.1 5.1' }),
      )
    }

    /** 小图标集（内联 SVG，currentColor 描边，随主题走）。 */
    const ICON_PATHS = {
      tokens: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3zM4.5 7.7L12 12l7.5-4.3M12 12v8.6',
      clock: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z',
      calendar: 'M4 7h16v13H4zM8 3v4m8-4v4M4 11h16',
      flame: 'M12 21c3.9 0 6-2.4 6-5.4 0-4.2-4.2-5.6-3.3-10.6-2.6.8-4.2 3.1-4.2 5 0 1.1.4 1.9.4 2.7 0 1.1-.8 1.8-1.7 1.8-1 0-1.9-.9-1.9-2.2-1 1.4-1.3 2.9-1.3 4.2C6 18.6 8.1 21 12 21z',
      refresh: 'M20 12a8 8 0 11-2.3-5.6M20 4v4h-4',
      update: 'M12 16V4m-5 5l5-5 5 5M5 20h14',
      download: 'M12 4v10m-4.5-4l4.5 4.5 4.5-4.5M5 20h14',
      alert: 'M12 8v5m0 3.5v.01M10.3 3.9L2.6 17.5A2 2 0 004.3 20.5h15.4a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z',
      edit: 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4',
      trash: 'M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5M10 11v5.5m4-5.5v5.5',
      sliders: 'M4 7h8M16 7h4M14 5v4M4 17h4M12 17h8M10 15v4',
      back: 'M19 12H5M11 6l-6 6 6 6',
      chevron: 'M6 9l6 6 6-6',
      wallet: 'M4 7.5A1.5 1.5 0 015.5 6H18a2 2 0 012 2v9a2 2 0 01-2 2H6a2 2 0 01-2-2V7.5zM4 8l12-3.5V6M16 13h2',
      target: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 16.5a4.5 4.5 0 100-9 4.5 4.5 0 000 9zM12 12.6a.6.6 0 100-1.2.6.6 0 000 1.2z',
      database: 'M4 6a8 3 0 1 0 16 0a8 3 0 1 0 -16 0M4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0',
    }

    function Icon(props) {
      return h(
        'svg',
        {
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          focusable: 'false',
        },
        h('path', { d: ICON_PATHS[props.name] || ICON_PATHS.tokens }),
      )
    }

    /* ------------------------------------------------------------ 模型名称 */

    const MODEL_VENDORS = {
      deepseek: 'DeepSeek', claude: 'Claude', gpt: 'GPT', gemini: 'Gemini', qwen: 'Qwen',
      glm: 'GLM', kimi: 'Kimi', doubao: 'Doubao', llama: 'Llama', mistral: 'Mistral',
      grok: 'Grok', ernie: 'ERNIE', hunyuan: 'Hunyuan', minimax: 'MiniMax', yi: 'Yi',
      step: 'Step', o: 'OpenAI o',
    }

    /**
     * 无版本号的别名 → 归入对应家族。官方渠道的 `deepseek-flash` 就是 V4.1 Flash 的别名
     * （请求什么就回什么，日志里不会自带版本号）。
     */
    const MODEL_ALIASES = {
      'deepseek-flash': 'deepseek-v4-1-flash',
      'deepseek-pro': 'deepseek-v4-1-pro',
    }

    /**
     * 型号家族：用户只关心版本 + 档位，不关心供应商写法。
     * deepseek-v4-flash / deepseek-v4-flash-vision → v4 flash；deepseek-v4-1-flash / -economy → v4.1 flash；
     * 无版本别名按 MODEL_ALIASES 归并；其余保留各自的归一化 id。
     *
     * 只有 DeepSeek 自家型号才按 flash / pro 归族，而且 flash / pro 必须是独立的一段：
     * 旧实现对任何含 "pro" / "flash" 子串的 id 都套 DeepSeek 家族，gemini-2-5-pro 被叫成
     * 「DeepSeek V4.1 Pro」、glm-4-flash 被并进「DeepSeek V4.1 Flash」、deepseek-prover-v2 成了「V2 Pro」。
     */
    function modelFamily(id) {
      const text = modelBaseId(id)
      if (MODEL_ALIASES[text]) return MODEL_ALIASES[text]
      if (!/^deepseek(-|$)/.test(text)) return text
      const tier = /(^|-)pro(-|$)/.test(text) ? 'pro' : /(^|-)flash(-|$)/.test(text) ? 'flash' : ''
      if (!tier) return text
      // 版本号是家族的一部分：v4-flash 与 v4-1-flash 是两个家族
      const match = text.match(/-v(\d+)(?:-(\d+))?/)
      const version = match ? (match[2] ? `v${match[1]}-${match[2]}` : `v${match[1]}`) : ''
      const key = version ? `deepseek-${version}-${tier}` : `deepseek-${tier}`
      return MODEL_ALIASES[key] || key
    }

    /** deepseek-v4-1-flash → 「DeepSeek V4.1 Flash」；不带版本时就是「DeepSeek Flash」。 */
    function familyLabel(key) {
      const match = String(key).match(/^deepseek-(v\d+(?:-\d+)?-)?(flash|pro)$/)
      if (!match) return prettyModelName(key)
      const version = match[1] ? match[1].replace(/-$/, '').replace('-', '.').toUpperCase() : ''
      const tier = match[2] === 'flash' ? 'Flash' : 'Pro'
      return ['DeepSeek', version, tier].filter(Boolean).join(' ')
    }

    /** 把归一化后的模型 id 转成可读名字：deepseek-v4-1-flash → DeepSeek V4.1 Flash。 */
    function prettyModelName(id) {
      if (!id || id === 'unknown') return t('model.unknown')
      const parts = String(id).split('-').filter(Boolean)
      const out = []
      for (let index = 0; index < parts.length; index += 1) {
        const piece = parts[index]
        if (index === 0 && MODEL_VENDORS[piece]) {
          out.push(MODEL_VENDORS[piece])
          continue
        }
        if (/^v\d+$/.test(piece) && index + 1 < parts.length && /^\d+$/.test(parts[index + 1])) {
          out.push(`${piece.toUpperCase()}.${parts[index + 1]}`)
          index += 1
          continue
        }
        // 宿主把版本号里的点归一成了短横线：claude-3-5-sonnet → 「Claude 3.5 Sonnet」，gemini-2-5-pro → 「Gemini 2.5 Pro」
        if (/^\d+$/.test(piece) && index + 1 < parts.length && /^\d+$/.test(parts[index + 1])) {
          out.push(`${piece}.${parts[index + 1]}`)
          index += 1
          continue
        }
        // 参数量写大写：14b → 14B、1.5b → 1.5B
        if (/^\d+(\.\d+)?[bm]$/.test(piece)) {
          out.push(piece.toUpperCase())
          continue
        }
        out.push(piece.charAt(0).toUpperCase() + piece.slice(1))
      }
      return out.join(' ')
    }

    /* ------------------------------------------------------------ 活动图数据 */

    /** 活动图几何（SVG 用户单位）：格距 10、格子 8，三档共用同一坐标系，所以切换时高度不变。 */
    const ACT_PITCH = 10
    const ACT_CELL = 8
    const ACT_HEIGHT = 7 * ACT_PITCH - (ACT_PITCH - ACT_CELL)

    /**
     * 近 12 个月（53 周，周一起算）的活动数据：
     *   cells  每天一格：tokens / level（0–4，按非零日的四分位）/ future（今天之后）
     *   weeks  每周一列：tokens（周合计）/ cumulative（截至该周的全部用量，含窗口之前）
     *   months 月份标签所在列（相邻标签至少隔 3 列，冲突时丢掉靠前的残月）
     */
    function buildActivity(daily, today) {
      const byDate = indexDaily(daily)
      const todayStart = startOfDay(today)
      const todayKey = localDateKey(todayStart)
      // 恰好 53 列：本周 + 之前 52 周（「今天 − 370 天再对齐到周一」会多出一列）
      const start = addDays(startOfWeek(todayStart), -(ACTIVITY_WEEKS - 1) * 7)
      const startKey = localDateKey(start)

      // 窗口之前的用量是「累计」的起点。键已校验为 YYYY-MM-DD（定长、补零），字典序即日期序。
      let baseline = 0
      for (const [key, entry] of byDate) {
        if (key < startKey) baseline += toNumber(entry.tokens)
      }

      const cells = []
      const weeks = []
      const monthStarts = []
      let running = baseline
      let windowTokens = 0
      for (let col = 0; ; col += 1) {
        const weekStart = addDays(start, col * 7)
        if (weekStart.getTime() > todayStart.getTime()) break
        let weekTokens = 0
        let lastKey = localDateKey(weekStart)
        for (let row = 0; row < 7; row += 1) {
          const date = addDays(weekStart, row)
          const key = localDateKey(date)
          const future = date.getTime() > todayStart.getTime()
          const entry = future ? null : byDate.get(key)
          const tokens = entry ? toNumber(entry.tokens) : 0
          if (!future) {
            weekTokens += tokens
            lastKey = key
          }
          if (date.getDate() === 1) monthStarts.push({ col, date })
          cells.push({ key, col, row, tokens, future, today: key === todayKey })
        }
        running += weekTokens
        windowTokens += weekTokens
        weeks.push({ col, startKey: localDateKey(weekStart), endKey: lastKey, tokens: weekTokens, cumulative: running })
      }

      const months = []
      for (const item of monthStarts) {
        const previous = months[months.length - 1]
        if (previous && item.col - previous.col < 3) months.pop()
        months.push({ col: item.col, label: monthLabel(item.date), key: localDateKey(item.date) })
      }
      if (months.length > 0 && months[0].col < 2 && months.length > 1 && months[1].col - months[0].col < 4) months.shift()

      // 四档阈值：非零日的 25 / 50 / 75 分位
      const values = cells
        .filter((cell) => !cell.future && cell.tokens > 0)
        .map((cell) => cell.tokens)
        .sort((left, right) => left - right)
      const quantile = (ratio) => values[Math.min(values.length - 1, Math.max(0, Math.floor(values.length * ratio)))]
      const thresholds = values.length > 0 ? [quantile(0.25), quantile(0.5), quantile(0.75)] : []
      const level = (value) => {
        if (!(value > 0) || thresholds.length === 0) return 0
        if (value <= thresholds[0]) return 1
        if (value <= thresholds[1]) return 2
        if (value <= thresholds[2]) return 3
        return 4
      }
      for (const cell of cells) cell.level = cell.future ? 0 : level(cell.tokens)

      return { columns: weeks.length, cells, weeks, months, windowTokens, baseline, todayKey }
    }

    /* ------------------------------------------------------------ 浮层 */

    /**
     * 每张图一个鼠标位置跟踪器：mousemove 只更新坐标并通知浮层自己挪位置，
     * 不触发整张图重渲染（活动图有 371 个格子，每移动一像素都重渲染太浪费）。
     */
    function createPointer() {
      const listeners = new Set()
      const pointer = {
        x: 0,
        y: 0,
        active: false,
        move(x, y) {
          pointer.x = x
          pointer.y = y
          pointer.active = true
          for (const listener of Array.from(listeners)) listener()
        },
        /** 鼠标离开：停止跟随。reposition = true（改用键盘时）还要让浮层立刻回到锚点，即使选中项没变、组件不重渲染。 */
        leave(reposition) {
          pointer.active = false
          if (reposition) for (const listener of Array.from(listeners)) listener()
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
      }
      return pointer
    }

    function usePointer() {
      const ref = useRef(null)
      if (!ref.current) ref.current = createPointer()
      return ref.current
    }

    /**
     * 悬浮浮层。先以 visibility:hidden 渲染，layout effect 里量出真实尺寸再定位：
     *   - 鼠标悬浮时显示在鼠标右下方并跟着鼠标走，右边 / 下边放不下就翻到左边 / 上边；
     *   - 键盘聚焦（没有鼠标位置）时贴着锚点（柱子 / 格子）显示，优先上方，放不下翻到下方。
     * 最后都夹在面板可视区（.dps-root 与视口的交集）以内。用 position:fixed，但会量出包含块的
     * 实际原点再修正——祖先有 transform / 容器查询时也不会错位。
     */
    function Popover(props) {
      const ref = useRef(null)
      const anchor = props.anchor
      const pointer = props.pointer || null
      const latest = useRef(null)
      latest.current = { anchor, pointer }

      const place = () => {
        const element = ref.current
        const current = latest.current
        if (!element || !current.anchor || typeof element.getBoundingClientRect !== 'function') return
        element.style.left = '0px'
        element.style.top = '0px'
        const origin = element.getBoundingClientRect()
        const viewportWidth = (typeof window !== 'undefined' && window.innerWidth) || origin.right + 1000
        const viewportHeight = (typeof window !== 'undefined' && window.innerHeight) || origin.bottom + 1000
        const root = typeof element.closest === 'function' ? element.closest('.dps-root') : null
        const area = root ? root.getBoundingClientRect() : { left: 0, top: 0, right: viewportWidth, bottom: viewportHeight }
        const bounds = {
          left: Math.max(area.left, 0) + 8,
          top: Math.max(area.top, 0) + 8,
          right: Math.min(area.right, viewportWidth) - 8,
          bottom: Math.min(area.bottom, viewportHeight) - 8,
        }
        const width = origin.width
        const height = origin.height
        let left
        let top
        if (current.pointer && current.pointer.active) {
          const { x, y } = current.pointer
          left = x + 14
          if (left + width > bounds.right) left = x - 14 - width
          top = y + 18
          if (top + height > bounds.bottom) top = y - 12 - height
        } else {
          const box = current.anchor
          const gap = 10
          left = box.left + box.width / 2 - width / 2
          top = box.top - gap - height
          if (top < bounds.top) {
            const below = box.top + box.height + gap
            if (below + height <= bounds.bottom) top = below
          }
        }
        // 最后夹一次：锚点可能在可视区外（图表下半截滚出了视口），浮层也要完整可见
        left = Math.max(bounds.left, Math.min(left, bounds.right - width))
        top = Math.max(bounds.top, Math.min(top, bounds.bottom - height))
        element.style.left = `${Math.round(left - origin.left)}px`
        element.style.top = `${Math.round(top - origin.top)}px`
        element.style.visibility = 'visible'
      }

      useLayoutEffect(place)
      useEffect(() => (pointer ? pointer.subscribe(place) : undefined), [pointer])
      if (!anchor) return null
      return h(
        'div',
        { ref, className: 'dps-pop', role: 'tooltip', style: { left: '0px', top: '0px', visibility: 'hidden' } },
        props.children,
      )
    }

    /** 屏幕阅读器用的实时播报（键盘移动图表焦点时读出浮层内容）。 */
    function LiveText(props) {
      return h('span', { className: 'dps-sr', 'aria-live': 'polite', 'aria-atomic': 'true' }, props.text || '')
    }

    /* -------------------------------------------------------------- 活动图 */

    function weekdayLabel(row) {
      // 第 0 行是周一；2026-11-02 是周一，借它取本地化的星期名
      const date = new Date(2026, 10, 2 + row)
      return formatDate(date, isChineseLocale() ? { weekday: 'narrow' } : { weekday: 'short' })
    }

    function ActivityCard(props) {
      const today = props.today
      const [mode, setMode] = useState('day')
      const [active, setActive] = useState(null)
      const plotRef = useRef(null)
      const pointer = usePointer()
      const data = useMemo(() => buildActivity(props.daily, today), [props.daily, localDateKey(today)])
      // 顶部选了时间范围时，把窗口内的格子描出来（热力图本身仍是全年视图）。
      const rangeStart = props.rangeStartKey || ''
      const rangeEnd = props.rangeEndKey || ''
      const inRange = (key) => Boolean(rangeStart) && key >= rangeStart && key <= rangeEnd
      const columns = Math.max(1, data.columns)
      const width = columns * ACT_PITCH - (ACT_PITCH - ACT_CELL)
      const height = ACT_HEIGHT
      const daily = mode === 'day'

      let maxValue = 0
      for (const week of data.weeks) maxValue = Math.max(maxValue, mode === 'total' ? week.cumulative : week.tokens)
      const scale = niceScale(maxValue > 0 ? maxValue : 1, 3)
      const yOf = (value) => height - (scale.max > 0 ? (value / scale.max) * height : 0)

      const cellAt = (col, row) => data.cells[col * 7 + row] || null
      const clampActive = (col, row) => {
        const safeCol = Math.max(0, Math.min(columns - 1, col))
        let safeRow = Math.max(0, Math.min(6, row))
        // 本周今天之后的格子不可选
        while (safeRow > 0 && cellAt(safeCol, safeRow) && cellAt(safeCol, safeRow).future) safeRow -= 1
        return { col: safeCol, row: safeRow }
      }

      const onMove = (event) => {
        pointer.move(event.clientX, event.clientY)
        const element = plotRef.current
        if (!element || typeof element.getBoundingClientRect !== 'function') return
        const rect = element.getBoundingClientRect()
        if (!(rect.width > 0)) return
        const unit = rect.width / width
        const col = Math.floor((event.clientX - rect.left) / unit / ACT_PITCH)
        const row = Math.floor((event.clientY - rect.top) / unit / ACT_PITCH)
        if (col < 0 || col >= columns) return
        const next = daily ? clampActive(col, row) : { col, row: 0 }
        if (daily && (row < 0 || row > 6 || (cellAt(col, row) && cellAt(col, row).future))) {
          if (active) setActive(null)
          return
        }
        if (!active || active.col !== next.col || active.row !== next.row) setActive(next)
      }

      const todayCell = data.cells.find((cell) => cell.today)
      const onKeyDown = (event) => {
        // 键盘操作时浮层回到贴着格子 / 柱子显示（没有鼠标位置可跟）
        pointer.leave(true)
        const current = active || (todayCell ? { col: todayCell.col, row: todayCell.row } : { col: columns - 1, row: 0 })
        let next = null
        if (event.key === 'ArrowLeft') next = { col: current.col - 1, row: current.row }
        else if (event.key === 'ArrowRight') next = { col: current.col + 1, row: current.row }
        else if (event.key === 'ArrowUp' && daily) next = { col: current.col, row: current.row - 1 }
        else if (event.key === 'ArrowDown' && daily) next = { col: current.col, row: current.row + 1 }
        else if (event.key === 'Home') next = { col: 0, row: current.row }
        else if (event.key === 'End') next = { col: columns - 1, row: current.row }
        else if (event.key === 'Escape') {
          setActive(null)
          return
        }
        if (!next) return
        if (typeof event.preventDefault === 'function') event.preventDefault()
        setActive(clampActive(next.col, daily ? next.row : 0))
      }
      const onFocus = () => {
        if (!active) setActive(todayCell ? { col: todayCell.col, row: daily ? todayCell.row : 0 } : { col: columns - 1, row: 0 })
      }

      // —— 图形 ——
      let layer
      if (daily) {
        layer = h(
          'g',
          { key: 'day', className: 'dps-act-layer', 'data-layer': 'day' },
          data.cells
            .filter((cell) => !cell.future)
            .map((cell) =>
              h('rect', {
                key: cell.key,
                className: 'dps-act-cell',
                x: cell.col * ACT_PITCH,
                y: cell.row * ACT_PITCH,
                width: ACT_CELL,
                height: ACT_CELL,
                rx: 1.8,
                'data-cell': cell.key,
                'data-tokens': cell.tokens,
                'data-level': cell.level,
                'data-today': cell.today ? 'true' : 'false',
                'data-in-range': inRange(cell.key) ? 'true' : 'false',
              }),
            ),
        )
      } else if (mode === 'week') {
        layer = h(
          'g',
          { key: 'week', className: 'dps-act-layer', 'data-layer': 'week' },
          data.weeks.map((week) => {
            const top = yOf(week.tokens)
            const barHeight = week.tokens > 0 ? Math.max(0.8, height - top) : 0
            return h('rect', {
              key: week.startKey,
              className: 'dps-act-bar',
              style: { '--i': week.col },
              x: week.col * ACT_PITCH,
              y: height - barHeight,
              width: ACT_CELL,
              height: barHeight,
              rx: 1.5,
              'data-week': week.startKey,
              'data-tokens': week.tokens,
              'data-active': active && active.col === week.col ? 'true' : 'false',
            })
          }),
        )
      } else {
        const points = data.weeks.map((week) => [week.col * ACT_PITCH + ACT_CELL / 2, yOf(week.cumulative)])
        const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point[0].toFixed(2)} ${point[1].toFixed(2)}`).join(' ')
        const area = points.length > 0 ? `${line} L${points[points.length - 1][0].toFixed(2)} ${height} L${points[0][0].toFixed(2)} ${height} Z` : ''
        const last = data.weeks[data.weeks.length - 1]
        layer = h(
          'g',
          { key: 'total', className: 'dps-act-layer', 'data-layer': 'total' },
          h('path', { className: 'dps-act-area', d: area }),
          h('path', {
            className: 'dps-act-line',
            d: line,
            'data-cumulative': 'true',
            'data-points': data.weeks.length,
            'data-last': last ? last.cumulative : 0,
            'data-first': data.weeks.length > 0 ? data.weeks[0].cumulative : 0,
          }),
          active && points[active.col]
            ? h('circle', { className: 'dps-act-dot', cx: points[active.col][0], cy: points[active.col][1], r: 2.4 })
            : null,
        )
      }

      const grid = daily
        ? null
        : h(
            'g',
            { className: 'dps-act-grid', 'aria-hidden': true },
            scale.ticks.map((tick) => h('line', { key: tick, x1: 0, x2: width, y1: yOf(tick), y2: yOf(tick) })),
          )

      let highlight = null
      if (active) {
        if (daily) {
          highlight = h('rect', {
            className: 'dps-act-focus',
            x: active.col * ACT_PITCH - 1,
            y: active.row * ACT_PITCH - 1,
            width: ACT_CELL + 2,
            height: ACT_CELL + 2,
            rx: 2.6,
          })
        } else {
          highlight = h('rect', {
            className: 'dps-act-band',
            x: active.col * ACT_PITCH - 1,
            y: 0,
            width: ACT_CELL + 2,
            height,
            rx: 2,
          })
        }
      }

      // —— 浮层 ——
      let tip = null
      let liveText = ''
      if (active && plotRef.current && typeof plotRef.current.getBoundingClientRect === 'function') {
        const rect = plotRef.current.getBoundingClientRect()
        const unit = rect.width / width
        const week = data.weeks[active.col]
        let title = ''
        let value = 0
        let anchorTop = rect.top
        if (daily) {
          const cell = cellAt(active.col, active.row)
          if (cell) {
            title = formatDate(parseDateKey(cell.key), { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })
            value = cell.tokens
            anchorTop = rect.top + active.row * ACT_PITCH * unit
          }
        } else if (week) {
          const startDate = parseDateKey(week.startKey)
          const endDate = parseDateKey(week.endKey)
          const short = { month: 'short', day: 'numeric' }
          if (mode === 'week') {
            // 这一周截到今天、只剩一天（今天是周一）：写单个日期，不写「11月9日 – 11月9日」
            title =
              week.startKey === week.endKey
                ? formatDate(startDate, { month: 'long', day: 'numeric', weekday: 'short' })
                : t('tip.weekRange', { start: formatDate(startDate, short), end: formatDate(endDate, short) })
            value = week.tokens
          } else {
            title = t('tip.through', { date: formatDate(endDate, { year: 'numeric', month: 'short', day: 'numeric' }) })
            value = week.cumulative
          }
          anchorTop = rect.top + yOf(value) * unit
        }
        const valueText = value > 0 ? t('tip.tokens', { value: formatTokens(value) }) : t('tip.none')
        liveText = `${title} ${valueText}`
        tip = h(
          Popover,
          {
            pointer,
            anchor: {
              left: rect.left + active.col * ACT_PITCH * unit,
              top: anchorTop,
              width: ACT_CELL * unit,
              height: daily ? ACT_CELL * unit : 1,
            },
          },
          h('div', { className: 'dps-pop-title' }, title),
          h('div', { className: 'dps-pop-value', 'data-dps-field': 'tip-value' }, valueText),
        )
      }

      // —— 左侧标签：每天档是星期，另外两档是纵轴刻度 ——
      const gutter = daily
        ? [0, 2, 4].map((row) =>
            h(
              'span',
              { key: `r${row}`, style: { top: `${((row * ACT_PITCH + ACT_CELL / 2) / height) * 100}%` } },
              weekdayLabel(row),
            ),
          )
        : scale.ticks
            .filter((tick) => tick > 0)
            .map((tick) => h('span', { key: `t${tick}`, style: { top: `${(yOf(tick) / height) * 100}%` } }, formatAxis(tick)))

      // 图例行三档都占位（非每天档只是隐藏内容），切换时卡片高度不变
      const legend = h(
        'div',
        { className: 'dps-act-legend', 'aria-hidden': true, 'data-hidden': daily ? 'false' : 'true' },
        h('span', null, t('legend.less')),
        [0, 1, 2, 3, 4].map((level) => h('i', { key: level, 'data-level': level })),
        h('span', null, t('legend.more')),
      )

      return h(
        'section',
        { className: 'dps-panel dps-act', 'data-dps-card': 'activity', 'data-mode': mode, 'data-window-total': data.windowTokens },
        h(
          'header',
          { className: 'dps-panel-head' },
          h('div', { className: 'dps-panel-title' }, h('h2', null, t('section.activity'))),
          h(Segmented, {
            control: 'activity-mode',
            label: t('section.activity'),
            value: mode,
            onChange: (next) => {
              setMode(next)
              setActive(null)
            },
            options: [
              { id: 'day', label: t('mode.day') },
              { id: 'week', label: t('mode.week') },
              { id: 'total', label: t('mode.total') },
            ],
          }),
        ),
        h(
          'div',
          { className: 'dps-act-body' },
          h('div', { className: 'dps-act-gutter', 'data-kind': daily ? 'weekday' : 'axis', 'aria-hidden': true }, gutter),
          h(
              'div',
              {
                ref: plotRef,
                className: 'dps-act-plot',
                tabIndex: 0,
                role: 'group',
                'aria-label': t('aria.activity'),
                onMouseMove: onMove,
                onMouseLeave: () => {
                  pointer.leave()
                  setActive(null)
                },
                onKeyDown,
                onFocus,
                onBlur: () => setActive(null),
              },
              h(
                'svg',
                {
                  className: 'dps-act-svg',
                  viewBox: `0 0 ${width} ${height}`,
                  'data-dps-chart': 'activity',
                  'aria-hidden': true,
                  focusable: 'false',
                },
                grid,
                highlight && !daily ? highlight : null,
                layer,
                highlight && daily ? highlight : null,
              ),
            ),
          h('span', { className: 'dps-act-corner', 'aria-hidden': true }),
          h(
            'div',
            { className: 'dps-act-months', 'aria-hidden': true },
            data.months.map((month) =>
              h(
                'span',
                {
                  key: month.key,
                  // 最右侧两列放不下整段标签：改为右对齐，避免溢出卡片
                  style: month.col > columns - 3 ? { right: 0 } : { left: `${((month.col * ACT_PITCH) / width) * 100}%` },
                },
                month.label,
              ),
            ),
          ),
        ),
        legend,
        h(LiveText, { text: liveText }),
        tip,
      )
    }

    /* ------------------------------------------------------------ 模型分布数据 */

    /**
     * 模型分布自己的时间窗，不跟顶部范围走：按日看最近 7 天、按周看最近 4 周、按月看最近 6 个月（都含今天所在的桶）；
     * 默认按周。前 6 个家族各自一段，其余合成「其他模型」。
     */
    const MODEL_GRAINS = ['day', 'week', 'month']
    const MODEL_COUNTS = { day: 7, week: 4, month: 6 }
    const MODEL_DEFAULT_GRAIN = 'week'
    const MODEL_TOP = 6
    const SERIES_COLORS = ['var(--dps-s1)', 'var(--dps-s2)', 'var(--dps-s3)', 'var(--dps-s4)', 'var(--dps-s5)', 'var(--dps-s6)']
    const OTHER_COLOR = 'var(--dps-other)'

    /** 窗口内的桶（含没有活动的桶）：key + 起止日期。周一起算；本周/本月的终点截到今天。 */
    function modelBucketFrames(granularity, today, count = MODEL_COUNTS[granularity] || MODEL_COUNTS.week) {
      const todayStart = startOfDay(today)
      const total = Math.max(1, Math.round(toNumber(count) || MODEL_COUNTS.week))
      const frames = []
      for (let offset = total - 1; offset >= 0; offset -= 1) {
        if (granularity === 'month') {
          const start = new Date(todayStart.getFullYear(), todayStart.getMonth() - offset, 1)
          const last = new Date(start.getFullYear(), start.getMonth() + 1, 0)
          const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`
          frames.push({ key, start, end: last.getTime() > todayStart.getTime() ? todayStart : last })
        } else if (granularity === 'week') {
          const start = addDays(startOfWeek(todayStart), -offset * 7)
          const last = addDays(start, 6)
          frames.push({ key: localDateKey(start), start, end: last.getTime() > todayStart.getTime() ? todayStart : last })
        } else {
          const day = addDays(todayStart, -offset)
          frames.push({ key: localDateKey(day), start: day, end: day })
        }
      }
      return frames
    }

    function modelBucketKeyOf(date, granularity) {
      if (granularity === 'month') return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      if (granularity === 'week') return localDateKey(startOfWeek(date))
      return localDateKey(date)
    }

    /**
     * count 个桶 × 模型家族。全程原始整数：桶合计、家族合计、头部总计都是同一批整数相加，
     * 纵轴按最高的那根堆叠柱取整齐刻度。桶按日历对齐（周一起算、按月从 1 号起），最后一个桶是今天所在的那一周 / 那个月。
     */
    function buildModelSeries(daily, granularity, today, count = MODEL_COUNTS[granularity]) {
      const buckets = modelBucketFrames(granularity, today, count).map((frame) => ({ ...frame, values: {}, total: 0 }))
      const index = new Map(buckets.map((bucket) => [bucket.key, bucket]))
      for (const entry of indexDaily(daily).values()) {
        const bucket = index.get(modelBucketKeyOf(parseDateKey(entry.date), granularity))
        if (!bucket) continue
        for (const [raw, amount] of Object.entries(entry.byModel || {})) {
          const value = toNumber(amount)
          if (!(value > 0)) continue
          const family = modelFamily(raw)
          bucket.values[family] = (bucket.values[family] || 0) + value
          bucket.total += value
        }
      }
      const familyTotals = new Map()
      for (const bucket of buckets) {
        for (const [family, value] of Object.entries(bucket.values)) familyTotals.set(family, (familyTotals.get(family) || 0) + value)
      }
      const ranked = [...familyTotals.entries()]
        .filter(([, value]) => value > 0)
        .sort((left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : 1))
      const top = ranked.slice(0, MODEL_TOP)
      const rest = ranked.slice(MODEL_TOP)
      const series = top.map(([family, value], position) => ({
        key: family,
        name: familyLabel(family),
        color: SERIES_COLORS[position],
        total: value,
        members: [family],
      }))
      if (rest.length > 0) {
        series.push({
          key: '__other',
          name: `${t('model.others')} (${rest.length})`,
          color: OTHER_COLOR,
          total: rest.reduce((sum, [, value]) => sum + value, 0),
          members: rest.map(([family]) => family),
        })
      }
      const restSet = new Set(rest.map(([family]) => family))
      let total = 0
      let max = 0
      for (const bucket of buckets) {
        bucket.segments = series.map((item) => {
          let value = 0
          if (item.key === '__other') {
            for (const [family, amount] of Object.entries(bucket.values)) if (restSet.has(family)) value += amount
          } else {
            value = bucket.values[item.key] || 0
          }
          return { key: item.key, value }
        })
        total += bucket.total
        max = Math.max(max, bucket.total)
      }
      return { granularity, buckets, series, total, axis: niceScale(max > 0 ? max : 1, 4) }
    }

    /** 饼图的几何（viewBox 280 × 240）：圆心、半径；占比不到 6% 的扇区不在圆外写百分比（挤在一起读不了，看图例和浮层）。 */
    const PIE_CX = 140
    const PIE_CY = 120
    const PIE_R = 84
    const PIE_LABEL_MIN = 0.06

    /**
     * 饼图的扇区：values 是各项用量（非负），按给定顺序从 12 点钟方向顺时针排；返回和 values 等长的
     * { fraction（占总量的比例 0–1）, start, end, mid（弧度，12 点钟 = 0，顺时针增大）}。总量为 0 时返回空数组。
     */
    function pieSlices(values) {
      const amounts = (values || []).map((value) => Math.max(0, toNumber(value)))
      const total = amounts.reduce((sum, value) => sum + value, 0)
      if (!(total > 0)) return []
      let angle = 0
      return amounts.map((value) => {
        const fraction = value / total
        const start = angle
        angle += fraction * Math.PI * 2
        return { fraction, start, end: angle, mid: (start + angle) / 2 }
      })
    }

    /**
     * 饼图上非零扇区最少画多大（弧度，约 5.2°）：扇区之间那圈 2px 的分隔描边会把 0.4%（1.4°，外圈只有 2px 宽）
     * 这样的细扇区整个盖住，看起来只剩一条深色的线。按这个角度画，外圈约 7.6px，去掉两边描边还露出约 6px 颜色。
     */
    const PIE_MIN_ANGLE = 0.09

    /**
     * 饼图实际画出来的扇区：fraction 是原始占比（图例、浮层、圆外的百分比都用它），start / end / mid 只管画——
     * 角度交给 ringSegments 分（不留缝），不到 PIE_MIN_ANGLE 的非零扇区按它画，多出来的从其余扇区按比例扣。
     */
    function pieLayout(values) {
      return ringSegments(values, 0, PIE_MIN_ANGLE).map((slice) => ({ ...slice, mid: (slice.start + slice.end) / 2 }))
    }

    /** 一个扇区的 SVG 路径（圆心 cx, cy，半径 r）；一整圈（只有一个家族）画成圆。 */
    function pieArc(cx, cy, r, start, end) {
      const num = (value) => Math.round(value * 100) / 100
      if (end - start >= Math.PI * 2 - 1e-9) {
        return `M ${num(cx)} ${num(cy - r)} A ${num(r)} ${num(r)} 0 1 1 ${num(cx)} ${num(cy + r)} A ${num(r)} ${num(r)} 0 1 1 ${num(cx)} ${num(cy - r)} Z`
      }
      const x1 = cx + r * Math.sin(start)
      const y1 = cy - r * Math.cos(start)
      const x2 = cx + r * Math.sin(end)
      const y2 = cy - r * Math.cos(end)
      const large = end - start > Math.PI ? 1 : 0
      return `M ${num(cx)} ${num(cy)} L ${num(x1)} ${num(y1)} A ${num(r)} ${num(r)} 0 ${large} 1 ${num(x2)} ${num(y2)} Z`
    }

    /** 横轴刻度文案；withYear 时带上年份（跨年的范围里，年份变了的那个刻度）。 */
    function bucketTick(bucket, granularity, withYear) {
      if (granularity === 'month') return withYear ? formatDate(bucket.start, { year: 'numeric', month: 'short' }) : monthLabel(bucket.start)
      return formatDate(bucket.start, withYear ? { year: 'numeric', month: 'numeric', day: 'numeric' } : { month: 'numeric', day: 'numeric' })
    }

    /**
     * 哪些刻度显示、哪些带年份。最多 12 个刻度：
     *   按月且超过 12 个月：每 2 / 3 / 4 / 6 / 12 个月标一个，落在日历月上（1 月、7 月……），不会出现「6月 1月 8月」这种跳着走的序列；
     *   其他：从最右边（今天）往左每隔 every 个标一个，最后一个标签总在。
     * 范围跨年时，第一个刻度和年份变了的刻度带上年份。
     */
    function tickPlan(buckets, granularity) {
      const count = buckets.length
      let shown
      if (granularity === 'month' && count > 12) {
        const step = [2, 3, 4, 6, 12].find((size) => Math.ceil(count / size) <= 12) || 12 * Math.ceil(count / 144)
        shown = buckets.map((bucket) => (bucket.start.getFullYear() * 12 + bucket.start.getMonth()) % step === 0)
      } else {
        const every = Math.ceil(count / 12)
        shown = buckets.map((bucket, position) => every <= 1 || (count - 1 - position) % every === 0)
      }
      const multiYear = count > 0 && buckets[0].start.getFullYear() !== buckets[count - 1].start.getFullYear()
      let lastYear = null
      return buckets.map((bucket, position) => {
        if (!shown[position]) return { shown: false, withYear: false }
        const year = bucket.start.getFullYear()
        const withYear = multiYear && year !== lastYear
        lastYear = year
        return { shown: true, withYear }
      })
    }

    function bucketTitle(bucket, granularity) {
      if (granularity === 'month') return formatDate(bucket.start, { year: 'numeric', month: 'long' })
      // 这一周只过了一天（今天是周一）：写单个日期，不写「11月9日 – 11月9日」
      if (localDateKey(bucket.start) === localDateKey(bucket.end)) return formatDate(bucket.start, { month: 'long', day: 'numeric', weekday: 'short' })
      if (granularity === 'week' || granularity === 'month') {
        const short = { month: 'short', day: 'numeric' }
        return t('tip.weekRange', { start: formatDate(bucket.start, short), end: formatDate(bucket.end, short) })
      }
      return formatDate(bucket.start, { month: 'long', day: 'numeric', weekday: 'short' })
    }

    /* -------------------------------------------------------------- 模型分布 */

    function ModelCard(props) {
      const today = props.today
      const endDate = startOfDay(today)
      // 模型分布有自己的时间窗，不跟顶部范围走：显示什么只由卡片右上角的粒度开关决定
      const [granularity, setGranularity] = useState(MODEL_DEFAULT_GRAIN)
      const barsRef = useRef(null)
      const pointer = usePointer()
      const todayKey = localDateKey(endDate)
      const data = useMemo(() => buildModelSeries(props.daily, granularity, endDate, MODEL_COUNTS[granularity]), [props.daily, granularity, todayKey])
      const count = data.buckets.length
      const empty = data.total <= 0
      // 用量（堆叠柱，高度 = token 数）/ 占比（饼图：窗口内各模型占总量的比例）
      const [mode, setMode] = useState('tokens')
      const share = mode === 'share'
      // 悬浮 / 键盘选中的柱子（饼图里是扇区）只在同一粒度、同一视图下有效，换了就自然失效
      const scope = `${granularity}|${mode}`
      const itemCount = share ? data.series.length : count
      const sliceRefs = useRef([])
      const [activeState, setActiveState] = useState(null)
      const active = activeState && activeState.scope === scope && activeState.index < itemCount ? activeState.index : null
      const setActive = (index) => setActiveState(index === null || index === undefined ? null : { scope, index })

      const indexFromEvent = (event) => {
        const element = barsRef.current
        if (!element || typeof element.getBoundingClientRect !== 'function') return null
        const rect = element.getBoundingClientRect()
        if (!(rect.width > 0)) return null
        const position = Math.floor(((event.clientX - rect.left) / rect.width) * count)
        return position >= 0 && position < count ? position : null
      }
      const onMove = (event) => {
        pointer.move(event.clientX, event.clientY)
        const position = indexFromEvent(event)
        if (position !== active) setActive(position)
      }
      const onKeyDown = (event) => {
        pointer.leave(true)
        // 柱状图默认从最右边（今天）开始；饼图从最大的扇区开始
        const current = active === null ? (share ? 0 : itemCount - 1) : active
        let next = null
        if (event.key === 'ArrowLeft' || (share && event.key === 'ArrowUp')) next = Math.max(0, current - 1)
        else if (event.key === 'ArrowRight' || (share && event.key === 'ArrowDown')) next = Math.min(itemCount - 1, current + 1)
        else if (event.key === 'Home') next = 0
        else if (event.key === 'End') next = itemCount - 1
        else if (event.key === 'Escape') {
          setActive(null)
          return
        }
        if (next === null) return
        if (typeof event.preventDefault === 'function') event.preventDefault()
        setActive(next)
      }

      const slices = share ? pieLayout(data.series.map((item) => item.total)) : []
      const ticks = data.axis.ticks
      const axisMax = data.axis.max
      const tickText = (tick) => formatAxis(tick)

      const columns = data.buckets.map((bucket, position) => {
        const height = axisMax > 0 ? (bucket.total / axisMax) * 100 : 0
        return h(
          'div',
          {
            key: bucket.key,
            className: 'dps-mc-col',
            'data-bucket': bucket.key,
            'data-total': bucket.total,
            'data-active': active === position ? 'true' : 'false',
            'data-dim': active !== null && active !== position ? 'true' : 'false',
          },
          h(
            'div',
            { className: 'dps-mc-stack', style: { height: `${height}%`, '--i': position } },
            bucket.segments
              .filter((segment) => segment.value > 0)
              .map((segment) =>
                h('span', {
                  key: segment.key,
                  className: 'dps-mc-seg',
                  'data-series': segment.key,
                  'data-value': segment.value,
                  style: {
                    height: `${(segment.value / bucket.total) * 100}%`,
                    background: (data.series.find((item) => item.key === segment.key) || {}).color,
                  },
                }),
              ),
          ),
        )
      })

      let tip = null
      let liveText = ''
      if (share) {
        // 饼图：浮层写这个家族的占比和用量，位置跟着鼠标；键盘 / 悬停图例时贴着扇区
        const item = data.series[active === null ? -1 : active]
        const node = item ? sliceRefs.current[active] : null
        if (item && node && typeof node.getBoundingClientRect === 'function') {
          const rect = node.getBoundingClientRect()
          const percent = data.total > 0 ? (item.total / data.total) * 100 : 0
          liveText = `${item.name} ${formatPercent(percent)} ${formatTokens(item.total)}`
          tip = h(
            Popover,
            { pointer, anchor: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } },
            h('div', { className: 'dps-pop-title' }, item.name),
            h(
              'div',
              { className: 'dps-pop-rows' },
              h(
                'div',
                { className: 'dps-pop-row' },
                h('i', { style: { background: item.color } }),
                h('span', { className: 'dps-pop-name' }, t('model.modeShare')),
                h('span', { className: 'dps-pop-num' }, formatPercent(percent)),
              ),
              h(
                'div',
                { className: 'dps-pop-row' },
                h('i', null),
                h('span', { className: 'dps-pop-name' }, t('model.modeTokens')),
                h('span', { className: 'dps-pop-num' }, formatTokens(item.total)),
              ),
            ),
          )
        }
      } else if (active !== null && data.buckets[active] && barsRef.current && typeof barsRef.current.getBoundingClientRect === 'function') {
        const bucket = data.buckets[active]
        const rect = barsRef.current.getBoundingClientRect()
        const columnWidth = rect.width / count
        const top = rect.top + rect.height * (1 - (axisMax > 0 ? bucket.total / axisMax : 0))
        const title = bucketTitle(bucket, granularity)
        const rows = data.series
          .map((item, position) => ({ item, value: bucket.segments[position] ? bucket.segments[position].value : 0 }))
          .filter((row) => row.value > 0)
        liveText = `${title} ${t('tip.total')} ${formatTokens(bucket.total)}`
        tip = h(
          Popover,
          { pointer, anchor: { left: rect.left + active * columnWidth, top, width: columnWidth, height: 1 } },
          h('div', { className: 'dps-pop-title' }, title),
          rows.length === 0
            ? h('div', { className: 'dps-pop-value' }, t('tip.none'))
            : h(
                'div',
                { className: 'dps-pop-rows' },
                rows.map((row) =>
                  h(
                    'div',
                    { key: row.item.key, className: 'dps-pop-row' },
                    h('i', { style: { background: row.item.color } }),
                    h('span', { className: 'dps-pop-name' }, row.item.name),
                    h('span', { className: 'dps-pop-num' }, formatTokens(row.value)),
                  ),
                ),
                rows.length > 1
                  ? h(
                      'div',
                      { className: 'dps-pop-row dps-pop-sum' },
                      h('i', null),
                      h('span', { className: 'dps-pop-name' }, t('tip.total')),
                      h('span', { className: 'dps-pop-num' }, formatTokens(bucket.total)),
                    )
                  : null,
              ),
        )
      }

      const legend = data.series.length
        ? h(
            'ul',
            { className: 'dps-legend' },
            data.series.map((item, position) =>
              h(
                'li',
                {
                  key: item.key,
                  'data-series': item.key,
                  'data-value': item.total,
                  'data-share': data.total > 0 ? (item.total / data.total) * 100 : 0,
                  title: item.key === '__other' ? listJoin(item.members.map(familyLabel)) : undefined,
                  onMouseEnter: share ? () => setActive(position) : undefined,
                  onMouseLeave: share ? () => setActive(null) : undefined,
                },
                h('i', { style: { background: item.color } }),
                h('span', { className: 'dps-legend-name' }, item.name),
                h('span', { className: 'dps-legend-value' }, share ? formatPercent(data.total > 0 ? (item.total / data.total) * 100 : 0) : formatTokens(item.total)),
              ),
            ),
          )
        : null

      return h(
        'section',
        { className: 'dps-panel dps-mc', 'data-dps-card': 'model', 'data-grain': granularity, 'data-mode': mode, 'data-empty': empty ? 'true' : 'false' },
        h(
          'header',
          { className: 'dps-panel-head' },
          h(
            'div',
            { className: 'dps-panel-title' },
            h('h2', null, t('section.model')),
            h(
              'span',
              { className: 'dps-panel-meta', 'data-dps-field': 'model-total', 'data-value': data.total },
              t('chart.total', { value: formatTokens(data.total) }),
            ),
          ),
          h(
            'div',
            { className: 'dps-panel-tools' },
            h(Segmented, {
              control: 'model-mode',
              label: t('section.model'),
              value: mode,
              onChange: (next) => {
                setMode(next)
                setActive(null)
              },
              options: [
                { id: 'tokens', label: t('model.modeTokens') },
                { id: 'share', label: t('model.modeShare') },
              ],
            }),
            h(Segmented, {
              control: 'model-grain',
              label: t('section.model'),
              value: granularity,
              onChange: (next) => {
                setGranularity(next)
                setActive(null)
              },
              options: MODEL_GRAINS.map((id) => ({ id, label: t(`grain.${id}`) })),
            }),
          ),
        ),
        share
          ? h(
              'div',
              { className: 'dps-mc-pie' },
              h(
                'div',
                {
                  className: 'dps-pie-plot',
                  tabIndex: 0,
                  role: 'group',
                  'aria-label': t('aria.model'),
                  'data-dps-chart': 'model-pie',
                  onMouseMove: (event) => pointer.move(event.clientX, event.clientY),
                  onMouseLeave: () => {
                    pointer.leave()
                    setActive(null)
                  },
                  onKeyDown,
                  onFocus: () => {
                    if (active === null && data.series.length > 0) setActive(0)
                  },
                  onBlur: () => setActive(null),
                },
                h(
                  'svg',
                  { key: granularity, className: 'dps-pie', viewBox: '0 0 280 240', 'aria-hidden': true, focusable: 'false' },
                  h('circle', { className: 'dps-pie-track', cx: PIE_CX, cy: PIE_CY, r: PIE_R }),
                  slices.map((slice, position) => {
                    const item = data.series[position]
                    // 悬停 / 选中的扇区向外挪一点，其余变淡
                    const lift = active === position ? 5 : 0
                    return h('path', {
                      key: item.key,
                      ref: (node) => {
                        sliceRefs.current[position] = node
                      },
                      className: 'dps-pie-slice',
                      d: pieArc(PIE_CX, PIE_CY, PIE_R, slice.start, slice.end),
                      fill: item.color,
                      'data-slice': item.key,
                      'data-value': item.total,
                      'data-share': slice.fraction * 100,
                      'data-active': active === position ? 'true' : 'false',
                      'data-dim': active !== null && active !== position ? 'true' : 'false',
                      style: { transform: `translate(${(lift * Math.sin(slice.mid)).toFixed(2)}px, ${(-lift * Math.cos(slice.mid)).toFixed(2)}px)` },
                      onMouseEnter: () => setActive(position),
                    })
                  }),
                  // 只给够大的扇区写百分比（放在圆外，用文字色不用系列色）；小的看图例和浮层
                  slices.map((slice, position) =>
                    slice.fraction >= PIE_LABEL_MIN
                      ? h(
                          'text',
                          {
                            key: `label-${data.series[position].key}`,
                            className: 'dps-pie-label',
                            x: (PIE_CX + (PIE_R + 12) * Math.sin(slice.mid)).toFixed(2),
                            y: (PIE_CY - (PIE_R + 12) * Math.cos(slice.mid)).toFixed(2),
                            textAnchor: Math.sin(slice.mid) > 0.25 ? 'start' : Math.sin(slice.mid) < -0.25 ? 'end' : 'middle',
                            dominantBaseline: 'middle',
                          },
                          formatPercent(slice.fraction * 100),
                        )
                      : null,
                  ),
                ),
                empty ? h('div', { className: 'dps-mc-empty' }, t('chart.empty')) : null,
              ),
            )
          : h(
          'div',
          { className: 'dps-mc-chart', style: { '--mc-count': data.buckets.length } },
          h(
            'div',
            { className: 'dps-mc-axis', 'aria-hidden': true },
            ticks.map((tick) =>
              h('span', { key: tick, 'data-tick': tick, style: { bottom: `${(tick / axisMax) * 100}%` } }, empty && tick > 0 ? '' : tickText(tick)),
            ),
          ),
          h(
            'div',
            {
              className: 'dps-mc-plot',
              tabIndex: 0,
              role: 'group',
              'aria-label': t('aria.model'),
              onMouseMove: onMove,
              onMouseLeave: () => {
                pointer.leave()
                setActive(null)
              },
              onKeyDown,
              onFocus: () => {
                if (active === null) setActive(count - 1)
              },
              onBlur: () => setActive(null),
            },
            h(
              'div',
              { className: 'dps-mc-grid', 'aria-hidden': true },
              ticks.map((tick) => h('i', { key: tick, style: { bottom: `${(tick / axisMax) * 100}%` } })),
            ),
            h('div', { ref: barsRef, className: 'dps-mc-bars', 'data-dps-chart': 'model', key: `${granularity}|${mode}` }, columns),
            empty ? h('div', { className: 'dps-mc-empty' }, t('chart.empty')) : null,
          ),
          h('span', { className: 'dps-mc-corner', 'aria-hidden': true }),
          h(
            'div',
            { className: 'dps-mc-ticks', 'aria-hidden': true },
            tickPlan(data.buckets, granularity).map((plan, position) => {
              const bucket = data.buckets[position]
              return h('span', { key: bucket.key, 'data-thin': plan.shown ? 'false' : 'true' }, plan.shown ? bucketTick(bucket, granularity, plan.withYear) : '')
            }),
          ),
        ),
        legend,
        h(LiveText, { text: liveText }),
        tip,
      )
    }

    /* ------------------------------------------------------------ Token 统计 */

    /**
     * Token 统计的派生值：范围内的 token 按「花在什么内容上」分成八类（宿主每日明细里的 mix，顺序见 MIX_KEYS）。
     *   总用量 = 范围内日明细的 tokens 之和（供应商报的数）
     *   八类是宿主按每一步的上下文估算比例分摊出来的，每一步八类之和等于那一步的 token 数
     *   各项占比的分母 = 八类之和（partsTotal）：加起来恰好 100%，和环形的弧长同一个分母
     * 旧版宿主的日明细没有 mix：八类全是 0，页面画空环、占比写「—」。
     */
    function deriveLens(totals) {
      const source = totals || {}
      const count = (value) => Math.max(0, toNumber(value))
      const mix = Array.isArray(source.mix) ? source.mix : []
      const parts = MIX_KEYS.map((key, index) => ({ key, value: count(mix[index]) }))
      return { total: count(source.tokens), parts, partsTotal: parts.reduce((sum, part) => sum + part.value, 0) }
    }

    /** 八类的颜色：只用主题 token 调出来，浅色 / 深色都分得开。 */
    const LENS_COLORS = {
      system: 'color-mix(in srgb,var(--dps-accent) 60%,var(--dps-ink))',
      tools: 'var(--dsw-alias-state-warn-primary)',
      user: 'var(--dsw-alias-state-success-primary)',
      inject: 'color-mix(in srgb,var(--dps-accent) 30%,var(--dsw-alias-state-error-primary))',
      skill: 'color-mix(in srgb,var(--dsw-alias-state-warn-primary) 45%,var(--dsw-alias-state-error-primary))',
      toolCalls: 'color-mix(in srgb,var(--dps-accent) 45%,var(--dsw-alias-state-success-primary))',
      thinking: 'color-mix(in srgb,var(--dps-accent) 68%,var(--dsw-alias-state-error-primary))',
      answers: 'color-mix(in srgb,var(--dsw-alias-state-error-primary) 60%,var(--dps-ink))',
    }

    /** 环形图的几何（viewBox 100 × 100）：半径、环宽，段与段之间的缝、极小段的最短弧长（都是 viewBox 里的长度）。 */
    const RING_R = 43
    const RING_WIDTH = 12
    const RING_GAP = 1.8
    const RING_MIN = 2.4

    /**
     * 环形图的分段：values 是各项用量（非负），按给定顺序从 12 点钟方向顺时针排；返回和 values 等长的
     * { fraction（占合计的比例 0–1）, start, end（弧度，12 点钟 = 0）}。fraction 是原始比例，start / end 只管画：
     * 非零段之间各留 gap 弧度的缝；不到 min 弧度的段按 min 画（看得见，但不会把 0.2% 画成 20%），
     * 多出来的弧长从其余各段按比例扣。只有一段非零时画一整圈、不留缝；为 0 的段 start = end。合计为 0 时返回空数组。
     */
    function ringSegments(values, gap, min) {
      const slices = pieSlices(values)
      const full = Math.PI * 2
      const shown = slices.filter((slice) => slice.fraction > 0)
      if (shown.length <= 1) return slices.map((slice) => ({ fraction: slice.fraction, start: 0, end: slice.fraction > 0 ? full : 0 }))
      const room = full - gap * shown.length
      const least = Math.min(min, room / shown.length)
      // 掉到下限以下的段固定按下限画，剩下的弧长再按比例分给其余各段；分完又有段不够下限就再分一轮
      const fixed = new Set()
      let spans = new Map()
      for (let round = 0; round <= shown.length; round += 1) {
        let free = 0
        for (const slice of shown) if (!fixed.has(slice)) free += slice.fraction
        const rest = room - fixed.size * least
        spans = new Map(shown.map((slice) => [slice, fixed.has(slice) ? least : (slice.fraction / free) * rest]))
        const below = shown.filter((slice) => !fixed.has(slice) && spans.get(slice) < least)
        if (!below.length) break
        for (const slice of below) fixed.add(slice)
      }
      let angle = gap / 2
      return slices.map((slice) => {
        const start = angle
        if (!(slice.fraction > 0)) return { fraction: slice.fraction, start, end: start }
        angle += spans.get(slice) + gap
        return { fraction: slice.fraction, start, end: start + spans.get(slice) }
      })
    }

    /** 环上一段的 SVG 路径（只有弧线，环宽靠描边）；一整圈画成两个半圆。 */
    function ringArc(cx, cy, r, start, end) {
      const num = (value) => Math.round(value * 100) / 100
      const point = (angle) => `${num(cx + r * Math.sin(angle))} ${num(cy - r * Math.cos(angle))}`
      const radius = `${num(r)} ${num(r)} 0`
      if (end - start >= Math.PI * 2 - 1e-9) return `M ${point(0)} A ${radius} 1 1 ${point(Math.PI)} A ${radius} 1 1 ${point(0)}`
      return `M ${point(start)} A ${radius} ${end - start > Math.PI ? 1 : 0} 1 ${point(end)}`
    }

    function LensCard(props) {
      const lens = useMemo(() => deriveLens(props.totals), [props.totals])
      const [hover, setHover] = useState(null)
      const basis = lens.partsTotal
      const share = (value) => (basis > 0 ? (value / basis) * 100 : 0)
      const percentText = (value) => (basis > 0 ? formatPercent(share(value)) : t('unit.none'))
      // 八类是按估算比例分摊的，用量前一律加「≈」；没有数据时写 0
      const amountText = (value) => (value > 0 ? `≈${formatTokens(value)}` : formatTokens(value))
      // 有数据时只列有用量的类别（没加载过技能就没有「技能注入」）；没有数据时八类都列出来
      const rows = lens.parts.filter((part) => basis === 0 || part.value > 0).map((part) => ({ ...part, label: t(`lens.${part.key}`) }))
      const arcs = ringSegments(
        rows.map((row) => row.value),
        RING_GAP / RING_R,
        RING_MIN / RING_R,
      )
      const totalParts = tokenParts(lens.total)
      const hoverHandlers = (key) => ({ onMouseEnter: () => setHover(key), onMouseLeave: () => setHover(null) })

      return h(
        'section',
        { className: 'dps-panel dps-lens', 'data-dps-card': 'lens', 'data-denominator': basis },
        h(
          'header',
          { className: 'dps-panel-head' },
          h('div', { className: 'dps-panel-title' }, h('h2', null, h(Icon, { name: 'database' }), t('section.breakdown'))),
        ),
        h(
          'div',
          { className: 'dps-lens-body' },
          h(
            'div',
            { className: 'dps-lens-ring' },
            h(
              'svg',
              {
                viewBox: '0 0 100 100',
                role: 'img',
                'aria-label': `${t('aria.lens')}: ${rows.map((row) => `${row.label} ${percentText(row.value)}`).join(', ')}`,
              },
              arcs.length ? null : h('circle', { className: 'dps-lens-track', cx: 50, cy: 50, r: RING_R, strokeWidth: RING_WIDTH }),
              rows.map((row, index) => {
                const arc = arcs[index]
                return h('path', {
                  key: row.key,
                  className: 'dps-lens-seg',
                  'data-segment': row.key,
                  'data-value': row.value,
                  'data-share': share(row.value),
                  'data-dim': hover && hover !== row.key ? 'true' : 'false',
                  d: arc && arc.end > arc.start ? ringArc(50, 50, RING_R, arc.start, arc.end) : undefined,
                  strokeWidth: RING_WIDTH,
                  style: { stroke: LENS_COLORS[row.key] },
                  ...hoverHandlers(row.key),
                })
              }),
            ),
            h(
              'div',
              { className: 'dps-lens-center', 'data-dps-metric': 'primary', 'data-value': lens.total },
              h(
                'div',
                { className: 'dps-lens-total' },
                h('span', null, totalParts.value),
                totalParts.unit ? h('span', { className: 'dps-lens-total-unit' }, totalParts.unit) : null,
              ),
              h('div', { className: 'dps-lens-total-label' }, t('lens.total')),
            ),
          ),
          h(
            'div',
            { className: 'dps-lens-legend', role: 'list', 'data-hovering': hover ? 'true' : 'false' },
            rows.map((row) =>
              h(
                'div',
                {
                  key: row.key,
                  className: 'dps-lens-item',
                  role: 'listitem',
                  'data-row': row.key,
                  'data-value': row.value,
                  'data-share': share(row.value),
                  'data-active': hover === row.key ? 'true' : 'false',
                  ...hoverHandlers(row.key),
                },
                h('i', { className: 'dps-lens-dot', style: { background: LENS_COLORS[row.key] }, 'aria-hidden': true }),
                h('span', { className: 'dps-lens-name' }, row.label),
                h('span', { className: 'dps-lens-share' }, percentText(row.value)),
                h('span', { className: 'dps-lens-value' }, amountText(row.value)),
              ),
            ),
          ),
        ),
      )
    }

    /* ------------------------------------------------------------ 供应商分类 */

    const NO_IDS = Object.freeze([])

    /** 显示名：本机起的名字（aliases，只存在本机）→ 内置文案 → 原始 id。 */
    function providerLabel(id, aliases) {
      const alias = aliases && typeof aliases[id] === 'string' ? aliases[id].trim() : ''
      if (alias) return alias
      const key = `provider.${id}`
      const text = t(key)
      return text === key ? String(id) : text
    }

    /**
     * byProvider（各家 token）+ providerUsage（各家四项用量）→ 降序行；前 6 个各一行，其余合成「其他」。
     * 占比的分母是这一档的全部合计；命中率按各家自己的四项算（「其他」用合并后的四项），
     * 这样每一行都能单独和那一家的后台对账。缺四项用量（旧版宿主）时命中率为 null。
     */
    function deriveProviders(byProvider, providerUsage) {
      const usageOf = providerUsage || {}
      const entries = Object.entries(byProvider || {})
        .map(([id, tokens]) => ({ id, tokens: toNumber(tokens), usage: usageOf[id] || null }))
        .filter((row) => row.tokens > 0)
        .sort((left, right) => right.tokens - left.tokens || (left.id < right.id ? -1 : 1))
      const total = entries.reduce((sum, row) => sum + row.tokens, 0)
      // 每家都单独一行，不合并成「其他」（主人：是哪家就显示哪家）
      return {
        total,
        rows: entries.map((row) => ({
          id: row.id,
          tokens: row.tokens,
          share: total > 0 ? (row.tokens / total) * 100 : 0,
          hitRate: row.usage ? cacheHitRate(row.usage) : null,
        })),
      }
    }

    /** 月费的上限，和宿主一致（index.js 的 PRICE_LIMIT）：超过的宿主会拒绝，编辑器里就不让点「确定」。 */
    const BILLING_LIMIT = 100000

    /** 文本 → 非负数，只认普通的小数写法（12、0.12、.5）；1e3、0x10、Infinity、负数、超过上限都返回 null。 */
    function billingNumber(text) {
      const trimmed = String(text === undefined || text === null ? '' : text).trim()
      if (!/^(\d+(\.\d*)?|\.\d+)$/.test(trimmed)) return null
      const value = Number(trimmed)
      return Number.isFinite(value) && value >= 0 && value <= BILLING_LIMIT ? value : null
    }

    /**
     * 编辑器里的草稿 → 要保存的计费方式；不完整或超出宿主的限制时返回 null（「确定」不可点）。
     * 包月的开始日期可以不填；填了就得是真实存在的日子。
     */
    function billingDraft(mode, fields) {
      if (mode === 'official' || mode === 'free') return { mode }
      if (mode === 'multiplier') {
        const factor = billingNumber(fields.factor)
        return factor === null || factor > 100 ? null : { mode, factor }
      }
      if (mode === 'plan') {
        const monthly = billingNumber(fields.monthly)
        if (monthly === null) return null
        const since = String(fields.since || '').trim()
        if (!since) return { mode, monthly }
        return validDateKey(since) ? { mode, monthly, since } : null
      }
      return null
    }

    /**
     * 供应商卡里展开的一行：选计费方式、填数字。只有标签和输入框；按官方价折算的金额写在左下角作参照。
     */
    function BillingEditor(props) {
      const current = props.billing && BILLING_MODES.includes(props.billing.mode) ? props.billing : { mode: 'official' }
      const [mode, setMode] = useState(current.mode)
      const text = (value) => (value === undefined || value === null ? '' : String(value))
      const [fields, setFields] = useState({
        factor: text(current.factor),
        monthly: text(current.monthly),
        since: current.since || '',
      })
      const draft = billingDraft(mode, fields)
      const onKeyDown = (event) => {
        if (event.key === 'Enter' && draft) props.onSave(draft)
        else if (event.key === 'Escape') props.onClose()
      }
      const field = (name, label, attrs) =>
        h(
          'label',
          { key: name, className: 'dps-date-field' },
          h('span', null, label),
          h('input', {
            className: 'dps-date dps-bill-input',
            'data-dps-field': `billing-${name}`,
            inputMode: 'decimal',
            value: fields[name],
            onChange: (event) => setFields({ ...fields, [name]: event.target.value }),
            onKeyDown,
            ...(attrs || {}),
          }),
        )
      let inputs = null
      if (mode === 'multiplier') inputs = h('div', { className: 'dps-bill-fields' }, field('factor', t('billing.factor')))
      else if (mode === 'plan') {
        inputs = h(
          'div',
          { className: 'dps-bill-fields' },
          field('monthly', t('billing.monthly')),
          field('since', t('billing.since'), { type: 'date', inputMode: undefined, className: 'dps-date' }),
        )
      }
      return h(
        'div',
        { className: 'dps-bill', 'data-dps-control': 'billing-editor', 'data-provider': props.provider, role: 'group', 'aria-label': props.label },
        h(Segmented, {
          control: 'billing-mode',
          label: props.label,
          value: mode,
          onChange: setMode,
          options: BILLING_MODES.map((id) => ({ id, label: t(`billing.${id}`) })),
        }),
        inputs,
        h(
          'div',
          { className: 'dps-bill-foot' },
          // 已经设成包月、编辑器也停在包月：左下角写这个订阅月用了多少（换算成钱）对比月费；否则写按官方价算多少
          mode === 'plan' && current.mode === 'plan' && props.planMonth
            ? h('span', { className: 'dps-bill-meta', 'data-dps-field': 'billing-plan-month' }, planMonthText(props.planMonth))
            : h('span', { className: 'dps-bill-meta', 'data-dps-field': 'billing-list-value' }, t('billing.listValue', { value: formatMoney(props.listValue) })),
          h('button', { type: 'button', className: 'dps-btn', 'data-dps-action': 'billing-reset', onClick: () => props.onSave(null) }, t('billing.reset')),
          h('button', { type: 'button', className: 'dps-btn', 'data-dps-action': 'billing-cancel', onClick: props.onClose }, t('billing.cancel')),
          h(
            'button',
            { type: 'button', className: 'dps-btn', 'data-primary': 'true', 'data-dps-action': 'billing-save', disabled: !draft, onClick: () => draft && props.onSave(draft) },
            t('action.apply'),
          ),
        ),
      )
    }

    /**
     * 包月这一期用了多少：「10/20 起已用 ¥23.02 / 月费 ¥49」。起算日直接写出来——填了开始日期时这一期是从续费日算的，
     * 叫「本月」会被当成自然月。
     */
    function planMonthText(month) {
      const start = parseDateKey(month && month.startKey)
      return t('billing.planMonth', {
        start: start ? formatDate(start, { month: 'numeric', day: 'numeric' }) : '',
        used: formatMoney(month ? month.used : 0),
        fee: formatMoney(month ? month.monthly : 0),
      })
    }

    /** 设置页里计费方式前面的小标签：倍率写倍数（×0.12），包月写「包月」；官方价不写。 */
    function billingTag(bill) {
      if (!bill) return ''
      if (bill.mode === 'multiplier') return `×${Number(bill.factor)}`
      if (bill.mode === 'plan') return t('billing.tagPlan')
      return ''
    }

    /** 供应商这一行的费用格：未设置写「—」，不计入写「不计入」，其余写金额。 */
    function costCellText(row) {
      if (!row) return t('unit.none')
      if (row.mode === 'unset') return t('unit.none')
      if (row.mode === 'free') return t('billing.excluded')
      if (row.spend === null || row.spend === undefined) return t('unit.none')
      return formatMoney(row.spend)
    }

    /**
     * 表格最右边费用列的宽度（量出最宽的金额）。每一行是单独的网格，列宽不能按内容自动撑开（各行会对不齐），
     * 写死又放不下「¥12.3 万」这类。量不到（没有布局）时用 CSS 里的默认宽度。
     */
    function useCostColumn(tableRef, key) {
      const [width, setWidth] = useState(0)
      useLayoutEffect(() => {
        const table = tableRef.current
        if (!table || typeof table.querySelectorAll !== 'function') return
        let cost = 0
        for (const node of table.querySelectorAll('.dps-prov-cost')) cost = Math.max(cost, toNumber(node.scrollWidth))
        const next = cost > 0 ? Math.ceil(cost) : 0
        setWidth((current) => (current === next ? current : next))
      }, [key])
      if (width <= 0) return undefined
      return { '--dps-cost-w': `${Math.max(68, width)}px` }
    }

    function ProviderCard(props) {
      // 跟随页面顶部的时间范围（只由顶部按钮控制）
      const summary = props.summary || emptySummary()
      const costs = props.costs || null
      const excluded = props.excluded || NO_IDS
      const data = useMemo(() => {
        const all = deriveProviders(summary.byProvider, summary.providerUsage)
        if (excluded.length === 0) return all
        // 刚删、宿主还没按新名单重扫完：先在这里藏起来，占比按剩下的算
        const kept = deriveProviders(
          Object.fromEntries(Object.entries(summary.byProvider || {}).filter(([id]) => !excluded.includes(id))),
          summary.providerUsage,
        )
        return kept.rows.length === all.rows.length ? all : kept
      }, [summary, excluded])
      const aliases = props.aliases || {}
      const tableRef = useRef(null)
      // 费用格：只显示金额（不计入写「不计入」，未设置写「—」）；计费方式、标签、包月用了多少都在设置页里
      const costCell = (row) => {
        const cost = costs ? costs.byProvider[row.id] || null : null
        const mode = cost ? cost.mode : billingOf(row.id, props.billingSettings).mode
        return h(
          'span',
          { className: 'dps-prov-cost', role: 'cell', 'data-mode': mode, 'data-spend': cost && cost.spend !== null ? cost.spend : '', 'data-list-value': cost ? cost.value : 0 },
          costs ? costCellText(cost || { mode, spend: null }) : t('unit.none'),
        )
      }
      const nameCell = (row) => {
        const label = providerLabel(row.id, aliases)
        const renamed = label !== providerLabel(row.id)
        return h(
          'span',
          { className: 'dps-prov-namecell', role: 'cell' },
          // 改过名的悬停时带上原始 id，对账时还能认出是哪个渠道
          h('span', { className: 'dps-prov-name', title: renamed ? `${label} · ${row.id}` : label }, label),
        )
      }
      // 费用列里每一格的文字变了才重新量列宽
      const costKey = [
        currentLocaleId(),
        ...data.rows.map((row) => {
          const cost = costs && costs.byProvider[row.id]
          return [row.id, cost ? cost.mode : '', cost && cost.spend !== null ? formatMoney(cost.spend) : ''].join(',')
        }),
      ].join(';')
      const costColumn = useCostColumn(tableRef, costKey)
      return h(
        'section',
        { className: 'dps-panel dps-prov', 'data-dps-card': 'provider', 'data-scope': props.scope || 'all' },
        h(
          'header',
          { className: 'dps-panel-head' },
          h(
            'div',
            { className: 'dps-panel-title' },
            h('h2', null, t('section.provider')),
            h('span', { className: 'dps-panel-meta', 'data-dps-field': 'provider-total', 'data-value': data.total }, t('chart.total', { value: formatTokens(data.total) })),
          ),
          // 右上角进设置页：改名、计费方式、删除 / 恢复都在那里
          props.onSettings
            ? h(
                'div',
                { className: 'dps-panel-tools' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dps-ghost dps-ghost-icon',
                    'data-dps-action': 'provider-settings',
                    'aria-label': t('provider.settings'),
                    title: t('provider.settings'),
                    onClick: props.onSettings,
                  },
                  h(Icon, { name: 'sliders' }),
                ),
              )
            : null,
        ),
        data.rows.length === 0
          ? h('div', { className: 'dps-prov-empty' }, t('chart.empty'))
          : h(
              'div',
              { ref: tableRef, className: 'dps-prov-table', role: 'table', style: costColumn },
              h(
                'div',
                { className: 'dps-prov-row dps-prov-th', role: 'row' },
                h('span', { role: 'columnheader' }, t('provider.colName')),
                h('span', { role: 'columnheader' }, t('provider.colAmount')),
                h('span', { role: 'columnheader' }, t('provider.colShare')),
                h('span', { role: 'columnheader' }, t('provider.colHit')),
                h('span', { role: 'columnheader' }, t('provider.colCost')),
              ),
              data.rows.map((row) =>
                h(
                  'div',
                  {
                    key: row.id,
                    className: 'dps-prov-row',
                    role: 'row',
                    'data-provider': row.id,
                    'data-value': row.tokens,
                    'data-share': row.share,
                    'data-hit': row.hitRate === null ? '' : row.hitRate,
                  },
                  nameCell(row),
                  h('span', { className: 'dps-prov-value', role: 'cell' }, formatTokens(row.tokens)),
                  h('span', { className: 'dps-prov-share', role: 'cell' }, formatPercent(row.share)),
                  h('span', { className: 'dps-prov-hit', role: 'cell' }, row.hitRate === null ? t('unit.none') : formatPercent(row.hitRate)),
                  costCell(row),
                  h(
                    'span',
                    { className: 'dps-prov-track', 'aria-hidden': true },
                    h('span', { className: 'dps-prov-fill', style: { width: `${row.share}%`, minWidth: row.tokens > 0 ? '3px' : '0px' } }),
                  ),
                ),
              ),
            ),
      )
    }

    /**
     * 供应商设置页（供应商卡右上角进来）：改显示名、选计费方式、删除 / 恢复，都在这里；卡片本身只读。
     * 页头是返回 + 标题；下面一张列表，每家一行：左边是显示名（直接点着改，平时看起来就是文字）和
     * 「原始 id · 累计用量」，右边是同宽的计费方式（标签 + 说明，点一下在下面展开计费编辑器）和删除。
     * 按累计用量排序；删掉的放在最下面「已删除」里，点「恢复」回来。显示名回车 / 失焦保存，Esc 放弃，
     * 清空或改回默认名字等于不起名。
     */
    function ProviderSettings(props) {
      const aliases = props.aliases || {}
      const errors = props.billingErrors || {}
      const excluded = props.excluded || NO_IDS
      const rows = (props.providers || []).filter((row) => !excluded.includes(row.id))
      const [billingOpen, setBillingOpen] = useState(null)
      // 正在改的显示名：{ id, draft }；ref 防止回车后失焦再存一次
      const [editing, setEditing] = useState(null)
      const editingRef = useRef(null)
      editingRef.current = editing
      const commit = () => {
        const current = editingRef.current
        if (!current) return
        editingRef.current = null
        setEditing(null)
        const before = typeof aliases[current.id] === 'string' ? aliases[current.id].trim() : ''
        const typed = current.draft.trim()
        // 改回默认名字（内置文案或原始 id）等于不起名
        const after = typed === providerLabel(current.id) ? '' : typed
        if (after !== before && props.onRename) props.onRename(current.id, after)
      }
      const billOf = (id) => {
        const cost = props.costs ? props.costs.byProvider[id] || null : null
        return cost ? cost.billing : billingOf(id, props.billingSettings)
      }
      const billingControl = (id) => {
        const bill = billOf(id)
        const failed = errors[id]
        const month = bill.mode === 'plan' && props.planMonths ? ownValue(props.planMonths, id) : null
        const tag = failed ? t('billing.tagUnsaved') : billingTag(bill)
        const text =
          bill.mode === 'unset'
            ? t('billing.unset')
            : bill.mode === 'plan'
              ? month
                ? planMonthText(month)
                : `${t('billing.monthly')} ${formatMoney(toNumber(bill.monthly))}`
              : t(`billing.${bill.mode}`)
        return h(
          'button',
          {
            type: 'button',
            className: 'dps-set-bill',
            'data-dps-action': 'billing',
            'data-mode': bill.mode,
            'data-error': failed ? 'true' : undefined,
            'aria-expanded': billingOpen === id ? 'true' : 'false',
            title: failed ? t('billing.saveFailed', { reason: failed }) : undefined,
            onClick: () => setBillingOpen(billingOpen === id ? null : id),
          },
          tag ? h('span', { className: 'dps-cost-tag', 'data-dps-field': 'billing-tag', 'data-error': failed ? 'true' : undefined }, tag) : null,
          h('span', { className: 'dps-set-billtext', 'data-dps-field': 'billing-text' }, text),
          h(Icon, { name: 'chevron' }),
        )
      }
      const nameField = (id) => {
        const label = providerLabel(id, aliases)
        return h(
          'label',
          { className: 'dps-set-namewrap' },
          h('input', {
            className: 'dps-set-name',
            'data-dps-field': 'provider-name-input',
            value: editing && editing.id === id ? editing.draft : label,
            placeholder: providerLabel(id),
            maxLength: 40,
            size: Math.max(6, Math.min(28, Array.from(editing && editing.id === id ? editing.draft || providerLabel(id) : label).length + 1)),
            'aria-label': `${t('provider.rename')} ${id}`,
            onFocus: () => setEditing({ id, draft: label }),
            onChange: (event) => setEditing({ id, draft: event.target.value }),
            onKeyDown: (event) => {
              if (event.key === 'Enter') commit()
              else if (event.key === 'Escape') {
                editingRef.current = null
                setEditing(null)
              }
            },
            onBlur: commit,
          }),
          h('span', { className: 'dps-set-pen', 'aria-hidden': true }, h(Icon, { name: 'edit' })),
        )
      }
      const list = rows.map((row) =>
        h(
          'div',
          { key: row.id, className: 'dps-set-row', role: 'row', 'data-provider': row.id },
          h(
            'div',
            { className: 'dps-set-who', role: 'cell' },
            nameField(row.id),
            h(
              'div',
              { className: 'dps-set-meta' },
              h('span', { className: 'dps-set-id', title: row.id }, row.id),
              h('span', { className: 'dps-set-usage', 'data-value': row.tokens }, formatTokens(row.tokens)),
            ),
          ),
          h('div', { className: 'dps-set-billcell', role: 'cell' }, billingControl(row.id)),
          h(
            'div',
            { className: 'dps-set-act', role: 'cell' },
            props.onExclude
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'dps-set-icon',
                    'data-dps-action': 'exclude',
                    'aria-label': `${t('provider.remove')} ${providerLabel(row.id, aliases)}`,
                    title: t('provider.remove'),
                    onClick: () => {
                      if (billingOpen === row.id) setBillingOpen(null)
                      props.onExclude(row.id, true)
                    },
                  },
                  h(Icon, { name: 'trash' }),
                )
              : null,
          ),
          billingOpen === row.id
            ? h(BillingEditor, {
                key: `billing-${row.id}`,
                provider: row.id,
                label: providerLabel(row.id, aliases),
                billing: billOf(row.id),
                listValue: props.costs && props.costs.byProvider[row.id] ? props.costs.byProvider[row.id].value : 0,
                planMonth: props.planMonths ? ownValue(props.planMonths, row.id) : null,
                onClose: () => setBillingOpen(null),
                onSave: (entry) => {
                  setBillingOpen(null)
                  if (props.onBilling) props.onBilling(row.id, entry)
                },
              })
            : null,
        ),
      )
      const removed = excluded.map((id) =>
        h(
          'div',
          { key: `removed-${id}`, className: 'dps-set-row', role: 'row', 'data-provider': id, 'data-excluded': 'true' },
          h(
            'div',
            { className: 'dps-set-who', role: 'cell' },
            h('span', { className: 'dps-set-label' }, providerLabel(id, aliases)),
            h('div', { className: 'dps-set-meta' }, h('span', { className: 'dps-set-id', title: id }, id)),
          ),
          h(
            'div',
            { className: 'dps-set-act', role: 'cell' },
            h('button', { type: 'button', className: 'dps-btn dps-set-restore', 'data-dps-restore': id, onClick: () => props.onExclude(id, false) }, t('provider.restore')),
          ),
        ),
      )
      return h(
        'div',
        { className: 'dps-set', 'data-dps-card': 'provider-settings' },
        h(
          'header',
          { className: 'dps-set-top' },
          h(
            'button',
            { type: 'button', className: 'dps-iconbtn', 'data-dps-action': 'settings-back', 'aria-label': t('action.back'), title: t('action.back'), onClick: props.onBack },
            h(Icon, { name: 'back' }),
          ),
          h('h1', { className: 'dps-set-title' }, t('provider.settings')),
        ),
        h(
          'section',
          { className: 'dps-panel dps-set-panel', role: 'table' },
          h(
            'div',
            { className: 'dps-set-row dps-set-th', role: 'row' },
            h('span', { role: 'columnheader' }, t('settings.colId')),
            h('span', { role: 'columnheader' }, t('settings.colBilling')),
            h('span', { role: 'columnheader', 'aria-hidden': true }),
          ),
          rows.length === 0 ? h('div', { className: 'dps-prov-empty' }, t('chart.empty')) : list,
        ),
        excluded.length > 0
          ? h(
              'section',
              { className: 'dps-panel dps-set-panel', role: 'table', 'data-dps-field': 'removed' },
              h('div', { className: 'dps-set-row dps-set-th', role: 'row' }, h('span', { role: 'columnheader' }, t('settings.removed'))),
              removed,
            )
          : null,
      )
    }

    /* ------------------------------------------------------------ 项目 */

    const PROJECT_ROWS = 8

    /** 路径的最后 n 段（Windows / POSIX 分隔符都认）。 */
    function pathTail(path, segments) {
      const parts = String(path || '').split(/[\\/]+/).filter(Boolean)
      return parts.length ? parts.slice(-segments).join('/') : String(path || '')
    }

    /**
     * byProject（各项目 token）+ byProjectSubagent（其中子代理会话的部分）+ paths（项目键 → 完整路径）
     * → 降序行；前 8 个各一行，其余合成「其他项目（N）」。名字取文件夹名；同名时带上上一级目录区分。
     */
    function deriveProjects(byProject, byProjectSubagent, paths) {
      const sub = byProjectSubagent || {}
      const pathOf = paths || {}
      const entries = Object.entries(byProject || {})
        .map(([id, tokens]) => ({ id, tokens: toNumber(tokens), subagent: Math.min(toNumber(sub[id]), toNumber(tokens)), path: pathOf[id] || id }))
        .filter((row) => row.tokens > 0)
        .sort((left, right) => right.tokens - left.tokens || (left.id < right.id ? -1 : 1))
      const total = entries.reduce((sum, row) => sum + row.tokens, 0)
      const subagentTotal = entries.reduce((sum, row) => sum + row.subagent, 0)
      const rows = entries.slice(0, PROJECT_ROWS)
      const rest = entries.slice(PROJECT_ROWS)
      // 文件夹名重复时逐级往上加目录，直到能区分（最多 3 级）
      const names = new Map()
      for (const row of rows) {
        if (!row.id) continue
        let depth = 1
        const clash = () => rows.some((other) => other !== row && other.id && pathTail(other.path, depth) === pathTail(row.path, depth))
        while (depth < 3 && clash()) depth += 1
        names.set(row.id, pathTail(row.path, depth))
      }
      const out = rows.map((row) => ({ ...row, name: row.id ? names.get(row.id) : '', other: false }))
      if (rest.length > 0) {
        out.push({
          id: '__other',
          tokens: rest.reduce((sum, row) => sum + row.tokens, 0),
          subagent: rest.reduce((sum, row) => sum + row.subagent, 0),
          path: rest.map((row) => row.path || row.id).join('\n'),
          name: '',
          other: true,
          count: rest.length,
        })
      }
      return {
        total,
        subagentTotal,
        rows: out.map((row) => ({
          ...row,
          share: total > 0 ? (row.tokens / total) * 100 : 0,
          subagentShare: row.tokens > 0 ? (row.subagent / row.tokens) * 100 : 0,
        })),
      }
    }

    function projectLabel(row) {
      if (row.other) return t('project.others', { count: row.count })
      return row.id ? row.name : t('project.unknown')
    }

    /** 项目卡：跟随顶部范围，按工作目录拆 token；进度条里浅色那段是子代理会话的用量。 */
    function ProjectCard(props) {
      const summary = props.summary || emptySummary()
      const data = useMemo(() => deriveProjects(summary.byProject, summary.byProjectSubagent, props.paths), [summary, props.paths])
      const costs = props.costs || null
      const shownIds = new Set(data.rows.map((row) => row.id))
      // 用量全部来自未设置 / 不计入的供应商的项目不在 byProject 里：写「—」，不写 ¥0
      const projectSpend = (row) => {
        if (!costs) return null
        if (row.other) {
          const rest = Object.entries(costs.byProject).filter(([id]) => !shownIds.has(id))
          return rest.length ? rest.reduce((sum, [, amount]) => sum + amount, 0) : null
        }
        return Object.prototype.hasOwnProperty.call(costs.byProject, row.id) ? toNumber(costs.byProject[row.id]) : null
      }
      return h(
        'section',
        { className: 'dps-panel dps-prov dps-proj', 'data-dps-card': 'project' },
        h(
          'header',
          { className: 'dps-panel-head' },
          h(
            'div',
            { className: 'dps-panel-title' },
            h('h2', null, t('section.project')),
            h('span', { className: 'dps-panel-meta', 'data-dps-field': 'project-total', 'data-value': data.total }, t('chart.total', { value: formatTokens(data.total) })),
          ),
        ),
        data.rows.length === 0
          ? h('div', { className: 'dps-prov-empty' }, t('chart.empty'))
          : h(
              'div',
              { className: 'dps-prov-table', role: 'table' },
              h(
                'div',
                { className: 'dps-prov-row dps-prov-th', role: 'row' },
                h('span', { role: 'columnheader' }, t('project.colName')),
                h('span', { role: 'columnheader' }, t('provider.colAmount')),
                h('span', { role: 'columnheader' }, t('provider.colShare')),
                h('span', { role: 'columnheader' }, t('project.colSubagent')),
                h('span', { role: 'columnheader' }, t('provider.colCost')),
              ),
              data.rows.map((row) =>
                h(
                  'div',
                  {
                    key: row.id || '__unknown',
                    className: 'dps-prov-row',
                    role: 'row',
                    'data-project': row.id,
                    'data-value': row.tokens,
                    'data-share': row.share,
                    'data-subagent': row.subagent,
                  },
                  h(
                    'span',
                    { className: 'dps-prov-namecell', role: 'cell' },
                    // 悬停看完整路径（「其他项目」列出被合并的那些）
                    h('span', { className: 'dps-prov-name', title: row.id ? row.path : projectLabel(row) }, projectLabel(row)),
                  ),
                  h('span', { className: 'dps-prov-value', role: 'cell' }, formatTokens(row.tokens)),
                  h('span', { className: 'dps-prov-share', role: 'cell' }, formatPercent(row.share)),
                  h('span', { className: 'dps-prov-hit', role: 'cell' }, row.subagent > 0 ? formatPercent(row.subagentShare) : t('unit.none')),
                  h(
                    'span',
                    { className: 'dps-prov-cost dps-proj-cost', role: 'cell', 'data-value': projectSpend(row) === null ? '' : projectSpend(row) },
                    projectSpend(row) === null ? t('unit.none') : formatMoney(projectSpend(row)),
                  ),
                  h(
                    'span',
                    { className: 'dps-prov-track', 'aria-hidden': true },
                    h(
                      'span',
                      { className: 'dps-proj-bar', style: { width: `${row.share}%`, minWidth: row.tokens > 0 ? '3px' : '0px' } },
                      h('span', { className: 'dps-proj-main', style: { flexGrow: row.tokens - row.subagent } }),
                      row.subagent > 0 ? h('span', { className: 'dps-proj-sub', style: { flexGrow: row.subagent } }) : null,
                    ),
                  ),
                ),
              ),
            ),
      )
    }

    /* ------------------------------------------------------------------- 样式 */

    const CSS = `
.dps-root{
--dps-ink:var(--dsw-alias-label-primary);
--dps-muted:var(--dsw-alias-label-secondary);
--dps-faint:color-mix(in srgb,var(--dsw-alias-label-secondary) 72%,transparent);
--dps-page:var(--dsw-alias-bg-base);
--dps-card:var(--dsw-alias-bg-layer-1);
--dps-line:var(--dsw-alias-border-l2);
--dps-hair:var(--dsw-alias-border-l1);
--dps-accent:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary));
--dps-on-accent:var(--dsw-alias-bg-base);
--dps-track:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);
--dps-hover:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);
--dps-shadow:var(--dsw-alias-bg-mask-2,transparent);
--dps-radius:16px;
--dps-s1:var(--dps-accent);
--dps-s2:var(--dsw-alias-state-success-primary);
--dps-s3:var(--dsw-alias-state-warn-primary);
--dps-s4:color-mix(in srgb,var(--dps-accent) 55%,var(--dsw-alias-state-error-primary));
--dps-s5:color-mix(in srgb,var(--dps-accent) 50%,var(--dsw-alias-state-success-primary));
--dps-s6:var(--dsw-alias-state-error-primary);
--dps-other:color-mix(in srgb,var(--dsw-alias-label-secondary) 50%,transparent);
height:100%;min-height:0;overflow-y:auto;overflow-x:hidden;box-sizing:border-box;
background:var(--dps-page);color:var(--dps-ink);
font-size:13px;line-height:1.45;-webkit-font-smoothing:antialiased}
.dps-root *,.dps-root *::before,.dps-root *::after{box-sizing:border-box}
.dps-root button{font-family:inherit}
.dps-root :focus-visible{outline:2px solid var(--dps-accent);outline-offset:2px}
.dps-page{container-type:inline-size;container-name:dps;max-width:1240px;margin:0 auto;padding:28px 32px 56px;display:flex;flex-direction:column;gap:16px}
.dps-top{display:flex;align-items:center;gap:14px;min-width:0;padding:2px 2px 6px}
.dps-avatar{flex:0 0 auto;width:48px;height:48px;border-radius:14px;display:grid;place-items:center;background:var(--dps-ink);color:var(--dps-page);font-size:20px;font-weight:650;letter-spacing:-.01em;user-select:none}
.dps-who{min-width:0;display:flex;flex-direction:column;gap:3px}
.dps-name{font-size:20px;font-weight:650;line-height:1.15;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dps-handle{font-size:13px;color:var(--dps-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dps-actions{margin-left:auto;display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px;flex:0 1 auto}
.dps-seg[data-dps-control="range"] button{padding:7px 10px}
.dps-iconbtn{appearance:none;width:36px;height:36px;border-radius:10px;border:1px solid var(--dps-line);background:var(--dps-card);color:var(--dps-muted);display:grid;place-items:center;cursor:pointer;transition:color .15s ease,background-color .15s ease}
.dps-iconbtn:hover{color:var(--dps-ink);background:var(--dps-hover)}
.dps-iconbtn svg{width:16px;height:16px;display:block}
.dps-iconbtn[data-busy="true"] svg{animation:dps-spin .9s linear infinite}
.dps-update{appearance:none;height:36px;display:inline-flex;align-items:center;gap:7px;padding:0 14px;border:0;border-radius:10px;background:var(--dps-accent);color:var(--dps-on-accent);font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap;transition:filter .15s ease}
.dps-update:hover{filter:brightness(1.06)}
.dps-update svg{width:15px;height:15px}
.dps-updating{display:inline-flex;align-items:center;gap:7px;height:36px;padding:0 12px;border-radius:10px;color:var(--dps-muted);font-size:13px;white-space:nowrap}
.dps-updating svg{width:15px;height:15px;animation:dps-spin .9s linear infinite}
@keyframes dps-spin{to{transform:rotate(360deg)}}
.dps-status{display:flex;align-items:center;gap:12px;min-height:42px;padding:9px 12px 9px 14px;border-radius:12px;border:1px solid var(--dps-line);background:var(--dps-card);font-size:13px;color:var(--dps-muted)}
.dps-status[data-kind="error"]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 50%,var(--dps-line));color:var(--dps-ink)}
.dps-status-icon{display:grid;place-items:center;color:var(--dsw-alias-state-error-primary)}
.dps-status-icon svg{width:16px;height:16px}
.dps-status-text{white-space:nowrap}
.dps-status-detail{color:var(--dps-muted);font-variant-numeric:tabular-nums;flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dps-status-count{font-variant-numeric:tabular-nums;color:var(--dps-ink);min-width:52px;text-align:right}
.dps-progress{flex:1 1 auto;height:4px;border-radius:999px;background:var(--dps-track);overflow:hidden}
.dps-progress > span{display:block;height:100%;border-radius:inherit;background:var(--dps-accent);transition:width .4s ease}
.dps-btn{appearance:none;height:30px;padding:0 12px;border-radius:8px;border:1px solid var(--dps-line);background:var(--dps-card);color:var(--dps-ink);font-size:12.5px;cursor:pointer;white-space:nowrap;transition:background-color .15s ease}
.dps-btn:hover{background:var(--dps-hover)}
.dps-seg{position:relative;display:inline-grid;grid-auto-flow:column;grid-auto-columns:1fr;padding:2px;border-radius:9px;background:var(--dps-track);flex:0 0 auto}
.dps-seg-thumb{position:absolute;top:2px;bottom:2px;left:2px;width:calc((100% - 4px) / var(--count));transform:translateX(calc(var(--index) * 100%));border-radius:7px;background:var(--dps-card);box-shadow:0 0 0 1px var(--dps-line),0 1px 2px var(--dps-shadow);transition:transform .22s cubic-bezier(.3,.7,.2,1),left .22s cubic-bezier(.3,.7,.2,1),width .22s cubic-bezier(.3,.7,.2,1)}
.dps-seg[data-fit="true"]{grid-auto-columns:auto}
.dps-seg[data-fit="true"]:not([data-measured="true"]) button[aria-pressed="true"]{background:var(--dps-card);box-shadow:0 0 0 1px var(--dps-line)}
.dps-seg-text{display:inline-block;max-width:13em;overflow:hidden;text-overflow:ellipsis;vertical-align:top}
.dps-seg button{appearance:none;position:relative;border:0;background:transparent;color:var(--dps-muted);font-size:12px;line-height:1;padding:7px 12px;border-radius:7px;cursor:pointer;white-space:nowrap;transition:color .15s ease}
.dps-seg button:hover{color:var(--dps-ink)}
.dps-seg button[aria-pressed="true"]{color:var(--dps-ink);font-weight:600}
.dps-kpis{display:grid;grid-template-columns:minmax(0,1.2fr) repeat(4,minmax(0,1fr));gap:12px}
.dps-kpi{min-width:0;display:flex;flex-direction:column;justify-content:space-between;gap:16px;padding:16px 18px 18px;border:1px solid var(--dps-line);border-radius:var(--dps-radius);background:var(--dps-card)}
.dps-kpi[data-hero="true"]{border-color:color-mix(in srgb,var(--dps-accent) 30%,var(--dps-line));background:color-mix(in srgb,var(--dps-accent) 5%,var(--dps-card))}
.dps-kpi-label{display:flex;flex-wrap:wrap;align-items:center;gap:4px 7px;min-width:0;font-size:12.5px;color:var(--dps-muted)}
.dps-kpi-label svg{width:15px;height:15px;flex:0 0 auto}
.dps-kpi-label > span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dps-kpi[data-hero="true"] .dps-kpi-label svg{color:var(--dps-accent)}
.dps-kpi-body{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;min-width:0}
.dps-kpi-main{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 10px;flex:0 0 auto;max-width:100%}
.dps-kpi-main > *{flex:0 0 auto}
.dps-kpi-slot{display:inline-grid;justify-items:start;align-items:baseline}
.dps-kpi-slot > *{grid-area:1 / 1}
.dps-kpi-ghost{display:flex;align-items:baseline;white-space:nowrap;font-variant-numeric:tabular-nums;visibility:hidden;pointer-events:none}
.dps-kpi-ghost [data-ghost]::before{content:attr(data-ghost)}
.dps-kpi[data-hero="true"]{container:dps-hero / inline-size;--dps-trend-w:84px}
.dps-kpi[data-hero="true"] .dps-kpi-label{flex-wrap:nowrap}
.dps-kpi[data-hero="true"] .dps-kpi-label > span{flex:0 1 auto;min-width:0}
.dps-kpi[data-hero="true"] .dps-kpi-body{gap:14px}
.dps-kpi-dslot{flex:0 1 var(--dps-trend-w);display:flex;justify-content:center;margin-left:auto;min-width:0}
.dps-kpi-dslot .dps-delta{margin:-3px 0}
.dps-kpi-aside{flex:0 1 var(--dps-trend-w);min-width:0;margin-left:auto;margin-bottom:3px}
@container dps-hero (max-width:170px){.dps-kpi-aside{display:none}}
.dps-spark-area{fill:color-mix(in srgb,var(--dps-accent) 14%,transparent)}
.dps-spark-bars{display:flex;align-items:flex-end;justify-content:space-between;gap:3px;height:32px}
.dps-spark-bar{flex:1 1 0;min-width:0;max-width:20px;border-radius:2px 2px 0 0;background:color-mix(in srgb,var(--dps-accent) 38%,transparent);transition:background-color .12s ease}
.dps-spark-bar[data-current="true"],.dps-spark-bar[data-active="true"]{background:var(--dps-accent)}
.dps-spark-bars[data-hovering="true"] .dps-spark-bar[data-current="true"]:not([data-active="true"]){background:color-mix(in srgb,var(--dps-accent) 38%,transparent)}
.dps-kpi-value{display:flex;align-items:baseline;flex-wrap:nowrap;white-space:nowrap;min-width:0;font-variant-numeric:tabular-nums}
.dps-num{font-size:28px;font-weight:650;line-height:1;letter-spacing:-.02em}
.dps-num-empty{color:var(--dps-faint);font-weight:500}
.dps-unit{font-size:13px;font-weight:500;color:var(--dps-muted);margin:0 7px 0 3px}
.dps-unit:last-child{margin-right:0}
.dps-kpi[data-hero="true"] .dps-num{font-size:32px}
.dps-spark-wrap{position:relative;display:block}
.dps-spark{width:100%;height:32px;display:block}
.dps-spark-line{fill:none;stroke:var(--dps-accent);stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}
.dps-spark-end{position:absolute;width:8px;height:8px;border-radius:50%;background:var(--dps-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--dps-accent) 5%,var(--dps-card));transform:translate(-50%,-50%);pointer-events:none}

.dps-kpi-sub{font-size:12px;color:var(--dps-muted);white-space:nowrap;font-variant-numeric:tabular-nums}
.dps-unit.dps-unit-pre{margin:0 2px 0 0}
.dps-menu .dps-range-pop{flex-direction:row;align-items:flex-end;gap:10px;padding:12px}
.dps-date-field{display:flex;flex-direction:column;gap:5px;font-size:11.5px;color:var(--dps-muted);white-space:nowrap}
.dps-date{height:30px;padding:0 8px;border:1px solid var(--dps-line);border-radius:8px;background:var(--dps-card);color:var(--dps-ink);font:inherit;font-size:12.5px;color-scheme:light}
body[data-ds-dark-theme] .dps-date{color-scheme:dark}
.dps-range-pop .dps-btn{height:30px;padding:0 14px;border-radius:8px;text-align:center;border:1px solid var(--dps-line);background:var(--dps-card)}
.dps-btn[data-primary="true"]{background:var(--dps-accent);border-color:transparent;color:var(--dps-on-accent);font-weight:600}
.dps-btn[data-primary="true"]:hover{background:var(--dps-accent);filter:brightness(1.06)}
.dps-btn:disabled{opacity:.45;cursor:default}
.dps-delta{display:inline-flex;align-items:center;gap:3px;align-self:center;padding:3px 7px 3px 5px;border-radius:999px;font-size:11.5px;font-weight:600;line-height:1;white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--dps-muted);background:color-mix(in srgb,var(--dps-muted) 12%,transparent)}
.dps-delta svg{width:11px;height:11px;flex:0 0 auto}
.dps-delta[data-dir="up"]{color:var(--dsw-alias-state-error-primary)}
.dps-delta[data-dir="down"]{color:var(--dsw-alias-state-success-primary)}
.dps-delta[data-dir="up"]{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}
.dps-delta[data-dir="down"]{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 13%,transparent)}
.dps-menu{position:relative;display:flex}
.dps-menu-pop{position:absolute;right:0;top:calc(100% + 6px);z-index:80;min-width:156px;padding:5px;border-radius:10px;border:1px solid var(--dps-line);background:var(--dsw-alias-bg-layer-2);box-shadow:0 10px 30px var(--dps-shadow);display:flex;flex-direction:column;gap:2px}
.dps-menu-pop button{appearance:none;border:0;background:transparent;color:var(--dps-ink);font-size:12.5px;line-height:1.4;text-align:left;padding:8px 10px;border-radius:7px;cursor:pointer;white-space:nowrap}
.dps-menu-pop button:hover{background:var(--dps-hover)}
.dps-menu-pop .dps-menu-row{display:flex;align-items:center;justify-content:space-between;gap:18px}
.dps-menu-name{min-width:0;max-width:220px;overflow:hidden;text-overflow:ellipsis}
.dps-menu-act{flex:0 0 auto;font-size:12px;color:var(--dps-accent)}
.dps-grid{display:grid;grid-template-columns:minmax(0,1.62fr) minmax(0,1fr);gap:16px;align-items:stretch}
@container dps (max-width:860px){
.dps-top{flex-wrap:wrap}
.dps-actions{flex:1 1 100%;margin-left:0;justify-content:flex-start}
}
@container dps (max-width:1040px){
.dps-kpis{grid-template-columns:repeat(6,minmax(0,1fr))}
.dps-kpi{grid-column:span 2}
.dps-kpi[data-hero="true"],.dps-kpi[data-dps-kpi="cost"]{grid-column:span 3}
.dps-kpi[data-hero="true"]{--dps-trend-w:128px}
.dps-grid[data-row="lists"]{grid-template-columns:minmax(0,1fr)}
.dps-grid{grid-template-columns:minmax(0,1fr)}
}
@container dps (max-width:720px){
.dps-grid[data-row="lists"]{grid-template-columns:minmax(0,1fr)}
.dps-num{font-size:24px}
.dps-kpi[data-hero="true"] .dps-num{font-size:30px}
}
@keyframes dps-enter{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes dps-fade{from{opacity:0}to{opacity:1}}
@keyframes dps-rise{from{transform:scaleY(0)}to{transform:scaleY(1)}}
@keyframes dps-wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
.dps-page > *{animation:dps-enter .5s cubic-bezier(.2,.7,.2,1) backwards}
.dps-page > :nth-child(2){animation-delay:40ms}
.dps-page > :nth-child(3){animation-delay:80ms}
.dps-page > :nth-child(4){animation-delay:130ms}
.dps-page > :nth-child(5){animation-delay:180ms}
.dps-page > :nth-child(6){animation-delay:230ms}
.dps-act-layer{animation:dps-fade .32s ease backwards}
.dps-act-layer[data-layer="week"] .dps-act-bar{transform-box:fill-box;transform-origin:50% 100%;animation:dps-rise .5s cubic-bezier(.2,.7,.2,1) backwards;animation-delay:calc(var(--i,0) * 6ms)}
.dps-act-layer[data-layer="total"]{animation:dps-wipe .7s cubic-bezier(.3,.6,.2,1) backwards}
.dps-mc-stack{transform-origin:50% 100%;animation:dps-rise .55s cubic-bezier(.2,.7,.2,1) backwards;animation-delay:calc(var(--i,0) * 26ms);transition:height .45s cubic-bezier(.3,.7,.2,1)}
@media (prefers-reduced-motion:reduce){.dps-root *,.dps-root *::before,.dps-root *::after{animation-duration:.001ms!important;animation-iteration-count:1!important;transition-duration:.001ms!important}}

.dps-panel{min-width:0;display:flex;flex-direction:column;gap:16px;padding:18px 20px 20px;border:1px solid var(--dps-line);border-radius:var(--dps-radius);background:var(--dps-card)}
.dps-panel-head{display:flex;align-items:center;justify-content:space-between;gap:10px 14px;flex-wrap:wrap;min-height:30px}
.dps-panel-title{display:flex;align-items:baseline;gap:10px;min-width:0;flex-wrap:wrap}
.dps-panel-title h2{margin:0;font-size:14px;font-weight:650;line-height:1.3;color:var(--dps-ink)}
.dps-panel-meta{font-size:12.5px;color:var(--dps-muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.dps-act-body{display:grid;grid-template-columns:40px minmax(0,1fr);grid-template-rows:auto auto;column-gap:8px;row-gap:6px}
.dps-act-gutter{position:relative;font-size:11px;color:var(--dps-faint);font-variant-numeric:tabular-nums}
.dps-act-gutter span{position:absolute;right:0;transform:translateY(-50%);line-height:1;white-space:nowrap}
.dps-act-plot{position:relative;min-width:0;border-radius:4px;cursor:default}
.dps-act-plot:focus-visible{outline-offset:6px}
.dps-act-svg{display:block;width:100%;height:auto;overflow:visible}
.dps-act-cell{fill:var(--dps-track)}
.dps-act-cell[data-level="1"],.dps-act-legend i[data-level="1"]{fill:color-mix(in srgb,var(--dps-accent) 28%,transparent);background:color-mix(in srgb,var(--dps-accent) 28%,transparent)}
.dps-act-cell[data-level="2"],.dps-act-legend i[data-level="2"]{fill:color-mix(in srgb,var(--dps-accent) 50%,transparent);background:color-mix(in srgb,var(--dps-accent) 50%,transparent)}
.dps-act-cell[data-level="3"],.dps-act-legend i[data-level="3"]{fill:color-mix(in srgb,var(--dps-accent) 74%,transparent);background:color-mix(in srgb,var(--dps-accent) 74%,transparent)}
.dps-act-cell[data-level="4"],.dps-act-legend i[data-level="4"]{fill:var(--dps-accent);background:var(--dps-accent)}
.dps-act-cell[data-in-range="true"]{stroke:color-mix(in srgb,var(--dps-accent) 55%,transparent);stroke-width:.9;vector-effect:non-scaling-stroke}
.dps-act-cell[data-today="true"]{stroke:var(--dps-ink);stroke-width:1.25;vector-effect:non-scaling-stroke}
.dps-act-focus{fill:none;stroke:var(--dps-ink);stroke-width:1.6;vector-effect:non-scaling-stroke;pointer-events:none}
.dps-act-band{fill:var(--dps-hover)}
.dps-act-bar{fill:color-mix(in srgb,var(--dps-accent) 72%,transparent);transition:fill .12s ease}
.dps-act-bar[data-active="true"]{fill:var(--dps-accent)}
.dps-act-grid line{stroke:var(--dps-line);stroke-width:1;stroke-dasharray:2 3;vector-effect:non-scaling-stroke}
.dps-act-area{fill:color-mix(in srgb,var(--dps-accent) 15%,transparent)}
.dps-act-line{fill:none;stroke:var(--dps-accent);stroke-width:2;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}
.dps-act-dot{fill:var(--dps-card);stroke:var(--dps-accent);stroke-width:2;vector-effect:non-scaling-stroke}
.dps-act-months{position:relative;height:14px;font-size:11px;line-height:14px;color:var(--dps-faint)}
.dps-act-months span{position:absolute;top:0;white-space:nowrap}
.dps-act-legend{display:flex;align-items:center;justify-content:flex-end;gap:3px;margin-top:-6px;font-size:11px;color:var(--dps-faint)}
.dps-act-legend[data-hidden="true"]{visibility:hidden}
.dps-act-legend span{margin:0 5px}
.dps-act-legend i{display:block;width:10px;height:10px;border-radius:2.5px;background:var(--dps-track)}
.dps-pop{position:fixed;z-index:60;pointer-events:none;min-width:128px;max-width:320px;padding:8px 11px 9px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dps-line);box-shadow:0 10px 30px var(--dps-shadow);color:var(--dps-ink);font-size:12px;line-height:1.5}
.dps-pop-title{font-size:11.5px;color:var(--dps-muted);white-space:nowrap}
.dps-pop-value{font-size:13px;font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap}
.dps-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.dps-mc{height:100%}
.dps-mc-chart{flex:1 1 auto;min-height:250px;display:grid;grid-template-columns:44px minmax(0,1fr);grid-template-rows:minmax(200px,1fr) auto;column-gap:8px;row-gap:8px}
.dps-mc-axis{position:relative;font-size:11px;color:var(--dps-faint);font-variant-numeric:tabular-nums}
.dps-mc-axis span{position:absolute;right:0;transform:translateY(50%);line-height:1;white-space:nowrap}
.dps-mc-plot{position:relative;min-width:0;border-radius:4px}
.dps-mc-plot:focus-visible{outline-offset:4px}
.dps-mc-grid{position:absolute;inset:0;pointer-events:none}
.dps-mc-grid i{position:absolute;left:0;right:0;height:0;border-top:1px dashed var(--dps-line)}
.dps-mc-grid i:first-child{border-top-style:solid}
.dps-mc-bars{position:absolute;inset:0;display:grid;grid-template-columns:repeat(var(--mc-count,12),minmax(0,1fr))}
.dps-mc-col{position:relative;min-width:0;display:flex;align-items:flex-end;justify-content:center;border-radius:7px 7px 0 0;transition:opacity .15s ease,background-color .15s ease}
.dps-mc-col[data-active="true"]{background:var(--dps-hover)}
.dps-mc-col[data-dim="true"]{opacity:.45}
.dps-mc-stack{width:min(30px,58%);min-height:0;display:flex;flex-direction:column-reverse;border-radius:5px 5px 1.5px 1.5px;overflow:hidden}
.dps-mc-seg{display:block;flex:0 0 auto;width:100%}
.dps-mc-seg + .dps-mc-seg{box-shadow:inset 0 -1.5px 0 var(--dps-card)}
.dps-mc-empty{position:absolute;inset:0;display:grid;place-items:center;font-size:12.5px;color:var(--dps-faint);pointer-events:none}
.dps-mc-pie{flex:1 1 auto;min-height:250px;display:flex;align-items:center;justify-content:center;padding-left:52px}
.dps-pie-plot{position:relative;width:100%;display:grid;place-items:center;border-radius:8px}
.dps-pie-plot:focus-visible{outline-offset:4px}
.dps-pie{display:block;width:min(100%,340px);height:auto;max-height:250px;overflow:visible;animation:dps-pie-in .45s cubic-bezier(.2,.7,.2,1) backwards}
.dps-pie-track{fill:none;stroke:var(--dps-track);stroke-width:1}
.dps-pie-slice{stroke:var(--dps-card);stroke-width:2;stroke-linejoin:round;transition:opacity .15s ease,transform .18s ease}
.dps-pie-slice[data-dim="true"]{opacity:.45}
.dps-pie-label{font-size:11px;fill:var(--dps-muted);font-variant-numeric:tabular-nums}
@keyframes dps-pie-in{from{opacity:0;transform:scale(.94)}to{opacity:1;transform:none}}
.dps-mc-ticks{display:grid;grid-template-columns:repeat(var(--mc-count,12),minmax(0,1fr));font-size:11px;color:var(--dps-faint);text-align:center;font-variant-numeric:tabular-nums}
.dps-mc-ticks span{white-space:nowrap;overflow:visible}
.dps-legend{list-style:none;margin:0;padding:2px 0 0 52px;display:flex;flex-wrap:wrap;justify-content:center;gap:8px 18px;font-size:12px}
.dps-legend li{display:inline-flex;align-items:center;gap:7px;min-width:0}
.dps-legend i{width:9px;height:9px;border-radius:2.5px;flex:0 0 auto}
.dps-legend-name{color:var(--dps-muted);white-space:nowrap}
.dps-legend-value{color:var(--dps-ink);font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.dps-pop-rows{display:flex;flex-direction:column;gap:3px;margin-top:6px;min-width:190px}
.dps-pop-row{display:grid;grid-template-columns:8px minmax(0,1fr) auto;align-items:center;gap:8px;font-size:12px}
.dps-pop-row i{display:block;width:8px;height:8px;border-radius:2px}
.dps-pop-name{color:var(--dps-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dps-pop-num{font-weight:600;font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.dps-pop-sum{margin-top:3px;padding-top:6px;border-top:1px solid var(--dps-line)}
.dps-pop-sum .dps-pop-name{color:var(--dps-ink)}
.dps-ghost{appearance:none;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 10px 0 9px;border-radius:8px;border:1px solid var(--dps-line);background:transparent;color:var(--dps-muted);font-size:12.5px;cursor:pointer;white-space:nowrap;transition:color .15s ease,background-color .15s ease}
.dps-ghost:hover{color:var(--dps-ink);background:var(--dps-hover)}
.dps-ghost svg{width:15px;height:15px}
.dps-panel-title h2 svg{display:inline-block;width:17px;height:17px;margin-right:8px;vertical-align:-3px}
.dps-lens-wrap{position:relative;display:flex;min-width:0}
.dps-lens-wrap > .dps-panel{flex:1;min-width:0}
.dps-lens-body{flex:1 1 auto;display:flex;flex-wrap:wrap;align-items:center;align-content:center;gap:16px 24px}
.dps-lens-ring{position:relative;flex:0 0 auto;width:112px;height:112px}
.dps-lens-ring svg{display:block;width:100%;height:100%;overflow:visible}
.dps-lens-track{fill:none;stroke:var(--dps-track)}
.dps-lens-seg{fill:none;stroke-linecap:butt;transition:opacity .15s ease}
.dps-lens-seg[data-dim="true"]{opacity:.35}
.dps-lens-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;pointer-events:none;text-align:center}
.dps-lens-total{display:flex;align-items:baseline;font-size:16px;font-weight:700;line-height:1.1;color:var(--dps-ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.dps-lens-total-unit{margin-left:1px;font-size:11px;font-weight:600}
.dps-lens-total-label{font-size:12px;line-height:1.2;color:var(--dps-muted);white-space:nowrap}
.dps-lens-legend{flex:1 1 220px;min-width:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px 26px}
.dps-lens-item{display:grid;grid-template-columns:10px minmax(0,1fr) auto;grid-template-areas:"dot name share" ". value value";align-items:center;column-gap:8px;row-gap:4px;min-width:0;transition:opacity .15s ease}
.dps-lens-legend[data-hovering="true"] .dps-lens-item:not([data-active="true"]){opacity:.5}
.dps-lens-dot{grid-area:dot;display:block;width:10px;height:10px;border-radius:3px}
.dps-lens-name{grid-area:name;min-width:0;font-size:13px;font-weight:650;color:var(--dps-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dps-lens-share{grid-area:share;font-size:13px;font-weight:650;color:var(--dps-ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.dps-lens-value{grid-area:value;font-size:12px;color:var(--dps-muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.dps-prov{flex:1 1 auto}
.dps-panel-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dps-proj-bar{display:flex;height:100%;border-radius:inherit;overflow:hidden;transition:width .45s cubic-bezier(.3,.7,.2,1)}
.dps-proj-main{flex:0 1 0;min-width:0;background:var(--dps-accent)}
.dps-proj-sub{flex:0 1 0;min-width:2px;background:color-mix(in srgb,var(--dps-accent) 45%,transparent)}
.dps-prov-table{display:flex;flex-direction:column;gap:14px}
.dps-prov-row{display:grid;grid-template-columns:minmax(0,1fr) 60px 44px 52px var(--dps-cost-w,68px);align-items:baseline;column-gap:10px;row-gap:7px;font-size:13px}
.dps-prov-th{margin-bottom:-6px;font-size:11.5px;color:var(--dps-faint)}
.dps-prov-th span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dps-prov-th span:nth-child(n+2),.dps-prov-value,.dps-prov-share,.dps-prov-hit,.dps-prov-costcell,.dps-prov-cost{text-align:right}
.dps-prov-cost{appearance:none;border:0;background:transparent;padding:0;font:inherit;font-size:13px;color:var(--dps-ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.dps-prov-cost[data-mode="free"],.dps-prov-cost[data-mode="unset"]{color:var(--dps-muted)}
.dps-proj .dps-prov-row{grid-template-columns:minmax(0,1fr) 60px 44px 62px var(--dps-cost-w,68px)}
.dps-bill{grid-column:1 / -1;display:flex;flex-direction:column;gap:10px;margin-top:2px;padding:12px;border:1px solid var(--dps-line);border-radius:10px;background:var(--dps-hover)}
.dps-bill .dps-seg{align-self:flex-start}
.dps-bill-fields{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px}
.dps-bill-input{width:104px}
.dps-cost-tag{display:inline-block;flex:0 0 auto;padding:0 5px;border-radius:4px;background:color-mix(in srgb,var(--dps-ink) 9%,var(--dps-card));color:var(--dps-ink);font-size:10.5px;font-weight:600;line-height:17px;white-space:nowrap}
.dps-ghost-icon{padding:0 7px}
.dps-set{display:flex;flex-direction:column;gap:16px;min-width:0}
.dps-set-top{display:flex;align-items:center;gap:12px;padding:2px 2px 4px}
.dps-set-title{margin:0;font-size:20px;font-weight:650;line-height:1.2;letter-spacing:-.01em;color:var(--dps-ink)}
.dps-set-panel{gap:0;padding:6px 20px}
.dps-set-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(220px,340px) 32px;align-items:center;column-gap:16px;padding:12px 0;border-top:1px solid var(--dps-line)}
.dps-set-row:first-child,.dps-set-th + .dps-set-row{border-top:0}
.dps-set-th{padding:10px 0 8px;font-size:11.5px;color:var(--dps-faint);border-bottom:1px solid var(--dps-line)}
.dps-set-who{display:flex;flex-direction:column;gap:3px;min-width:0}
.dps-set-namewrap{position:relative;display:inline-flex;align-items:center;max-width:100%;align-self:flex-start;margin-left:-7px;border-radius:7px;cursor:text}
.dps-set-name{appearance:none;min-width:0;max-width:100%;padding:3px 26px 3px 6px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--dps-ink);font:inherit;font-size:14px;font-weight:600;line-height:1.35;transition:background-color .15s ease,border-color .15s ease}
.dps-set-name::placeholder{color:var(--dps-faint);font-weight:500}
.dps-set-namewrap:hover .dps-set-name{background:var(--dps-hover)}
.dps-set-name:focus{outline:none;border-color:color-mix(in srgb,var(--dps-accent) 55%,var(--dps-line));background:var(--dps-card)}
.dps-set-pen{position:absolute;right:7px;display:grid;place-items:center;color:var(--dps-faint);opacity:0;pointer-events:none;transition:opacity .15s ease}
.dps-set-pen svg{width:13px;height:13px}
.dps-set-row:hover .dps-set-pen{opacity:1}
.dps-set-name:focus + .dps-set-pen{opacity:0}
.dps-set-label{font-size:14px;font-weight:600;color:var(--dps-muted)}
.dps-set-meta{display:flex;align-items:baseline;gap:8px;min-width:0;font-size:12px;color:var(--dps-muted)}
.dps-set-id{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dps-set-usage{flex:0 0 auto;font-variant-numeric:tabular-nums;white-space:nowrap}
.dps-set-usage::before{content:'·';margin-right:8px;color:var(--dps-faint)}
.dps-set-billcell{display:flex;min-width:0}
.dps-set-bill{appearance:none;display:flex;align-items:center;gap:8px;width:100%;min-width:0;min-height:34px;padding:6px 10px 6px 12px;text-align:left;border:1px solid var(--dps-line);border-radius:9px;background:var(--dps-card);color:var(--dps-ink);font:inherit;font-size:12.5px;cursor:pointer;transition:background-color .15s ease,border-color .15s ease}
.dps-set-bill:hover,.dps-set-bill[aria-expanded="true"]{background:var(--dps-hover)}
.dps-set-bill[aria-expanded="true"]{border-color:color-mix(in srgb,var(--dps-accent) 45%,var(--dps-line))}
.dps-set-bill > svg{width:14px;height:14px;flex:0 0 auto;margin-left:auto;color:var(--dps-faint);transition:transform .15s ease}
.dps-set-bill[aria-expanded="true"] > svg{transform:rotate(180deg)}
.dps-set-bill[data-mode="unset"],.dps-set-bill[data-mode="free"]{color:var(--dps-muted)}
.dps-set-billtext{min-width:0;font-variant-numeric:tabular-nums}
.dps-set-act{display:flex;justify-content:flex-end}
.dps-set-icon{appearance:none;display:grid;place-items:center;width:30px;height:30px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--dps-faint);cursor:pointer;transition:color .15s ease,background-color .15s ease}
.dps-set-icon svg{width:15px;height:15px}
.dps-set-icon:hover{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent)}
.dps-set-row .dps-bill{margin-top:0}
.dps-set-row[data-excluded="true"] .dps-set-act{grid-column:2 / -1}
.dps-set-restore{height:30px;padding:0 14px;border-radius:8px;border:1px solid var(--dps-line);background:var(--dps-card)}
@container dps (max-width:560px){
.dps-set-row{grid-template-columns:minmax(0,1fr) 32px;row-gap:10px}
.dps-set-row > .dps-set-billcell{grid-column:1 / -1;grid-row:2}
.dps-set-row > .dps-set-act{grid-column:2;grid-row:1}
.dps-set-th > span:nth-child(2){display:none}
.dps-set-row[data-excluded="true"]{grid-template-columns:minmax(0,1fr) auto}
.dps-set-row[data-excluded="true"] > .dps-set-act{grid-column:2;grid-row:1}
}
body[data-ds-dark-theme] .dps-cost-tag:not([data-error="true"]){background:color-mix(in srgb,var(--dps-ink) 14%,var(--dps-card))}
.dps-cost-tag[data-error="true"]{background:var(--dsw-alias-state-error-primary);color:var(--dps-card)}
.dps-bill-foot{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.dps-bill-meta{margin-right:auto;font-size:12px;color:var(--dps-muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.dps-bill .dps-btn{height:28px;padding:0 12px}
.dps-prov-namecell{position:relative;display:flex;align-items:center;min-width:0}
.dps-prov-name{min-width:0;color:var(--dps-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dps-prov-edit{appearance:none;display:grid;place-items:center;width:20px;height:20px;padding:0;border:0;border-radius:6px;background:var(--dps-card);color:var(--dps-muted);cursor:pointer;transition:background-color .15s ease}
.dps-prov-edit svg{width:13px;height:13px}
.dps-prov-edit:hover{background:color-mix(in srgb,var(--dps-ink) 7%,var(--dps-card));color:var(--dps-ink)}
.dps-prov-input{width:100%;min-width:0;height:24px;margin:-3px 0;padding:0 7px;border:1px solid var(--dps-accent);border-radius:6px;background:var(--dps-card);color:var(--dps-ink);font:inherit;font-size:13px;outline:none}
.dps-root .dps-prov-input:focus-visible{outline:none}
.dps-prov-value{font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.dps-prov-share{color:var(--dps-muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.dps-prov-hit{color:var(--dps-ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.dps-prov-track{grid-column:1 / -1;display:block;height:6px;border-radius:999px;background:var(--dps-track);overflow:hidden}
.dps-prov-fill{display:block;height:100%;border-radius:inherit;background:var(--dps-accent);transition:width .45s cubic-bezier(.3,.7,.2,1)}
.dps-prov-empty{flex:1 1 auto;display:grid;place-items:center;min-height:72px;font-size:12.5px;color:var(--dps-faint)}
`

    /* ------------------------------------------------------------ 通用组件 */

    /**
     * 样式注入：在首帧绘制前（layout effect）写入，并且总是写当前这份 CSS（热重载后不残留旧样式）。
     * 样式只有一个带 dps- 前缀的 <style>，常驻无副作用，不在卸载时删除（另一个实例可能还在用）。
     */
    function StyleTag() {
      useLayoutEffect(() => {
        if (typeof document === 'undefined' || !document.head) return
        let element = document.getElementById(STYLE_ID)
        if (!element) {
          element = document.createElement('style')
          element.id = STYLE_ID
          document.head.appendChild(element)
        }
        if (element.textContent !== CSS) element.textContent = CSS
      }, [])
      return null
    }

    /**
     * 分段开关。选中态用滑块表示（CSS 变量 --index / --count 定位），按钮带 aria-pressed，
     * data-dps-control / data-value 供测试与预览页定位。
     */
    /**
     * 分段开关。默认每段等宽，滑块按序号平移；fit = true 时每段按自己的文字宽度（顶部范围开关：自定义的日期可能很长，
     * 等宽会把六段一起撑宽、挤出窗口），滑块量出按下那段的位置和宽度。量不到（没有布局）时不画滑块，按下那段自己带底色。
     */
    function Segmented(props) {
      const options = props.options
      const index = Math.max(0, options.findIndex((option) => option.id === props.value))
      const groupRef = useRef(null)
      const [thumb, setThumb] = useState(null)
      const labels = options.map((option) => String(option.title || option.label)).join('\u0000')
      useLayoutEffect(() => {
        if (!props.fit) return undefined
        const group = groupRef.current
        const measure = () => {
          const button = group && typeof group.querySelector === 'function' ? group.querySelector('button[aria-pressed="true"]') : null
          const next = button && button.offsetWidth > 0 ? { left: button.offsetLeft, width: button.offsetWidth } : null
          setThumb((current) => (current && next && current.left === next.left && current.width === next.width ? current : next))
        }
        measure()
        if (typeof ResizeObserver !== 'function' || !group) return undefined
        const observer = new ResizeObserver(measure)
        observer.observe(group)
        return () => observer.disconnect()
      }, [props.fit, props.value, labels])
      const thumbStyle = props.fit ? (thumb ? { left: `${thumb.left}px`, width: `${thumb.width}px`, transform: 'none' } : { display: 'none' }) : undefined
      return h(
        'div',
        {
          ref: groupRef,
          className: 'dps-seg',
          role: 'group',
          'aria-label': props.label,
          'data-dps-control': props.control,
          'data-fit': props.fit ? 'true' : undefined,
          'data-measured': props.fit && thumb ? 'true' : undefined,
          style: { '--index': index, '--count': options.length },
          // ←/→ 从有焦点的那一段移到相邻一段并切换，焦点跟着走。按选中值算会出错：
          // 「自定义」只打开浮层、不改选中值，再按 ← 会从选中的那段往回跳，跳过中间的选项。
          onKeyDown: (event) => {
            const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
            if (!step) return
            if (typeof event.preventDefault === 'function') event.preventDefault()
            const focused = event.target && typeof event.target.getAttribute === 'function' ? event.target.getAttribute('data-value') : null
            const from = options.findIndex((option) => option.id === focused)
            const next = options[((from >= 0 ? from : index) + step + options.length) % options.length]
            props.onChange(next.id)
            const group = event.currentTarget
            if (group && typeof group.querySelector === 'function') {
              const button = group.querySelector(`button[data-value="${next.id}"]`)
              if (button && typeof button.focus === 'function') button.focus()
            }
          },
        },
        h('span', { className: 'dps-seg-thumb', 'aria-hidden': true, style: thumbStyle }),
        options.map((option) =>
          h(
            'button',
            {
              key: option.id,
              type: 'button',
              'data-value': option.id,
              'aria-pressed': option.id === props.value ? 'true' : 'false',
              title: option.title || undefined,
              onClick: () => {
                if (option.id !== props.value) props.onChange(option.id)
                else if (props.onReselect) props.onReselect(option.id)
              },
            },
            option.label,
          ),
        ),
      )
    }

    /** 数字 + 单位分开排版：数字大、单位小。 */
    function ValueParts(props) {
      const parts = props.parts
      if (!parts) return h('span', { className: 'dps-num dps-num-empty' }, t('unit.none'))
      return parts.map((part, index) =>
        h(
          React.Fragment,
          { key: index },
          part.prefix ? h('span', { className: 'dps-unit dps-unit-pre' }, part.prefix) : null,
          h('span', { className: 'dps-num' }, part.value),
          part.unit ? h('span', { className: 'dps-unit' }, part.unit) : null,
        ),
      )
    }

    /* ------------------------------------------------------------------ 页头 */

    /**
     * 浮层的关闭方式：点浮层外面、按 Esc。onClose(reason) 的 reason 是 'outside' 或 'escape'
     * （按 Esc 关掉时把焦点还给打开它的按钮；点外面时焦点已经在别处了，不抢）。
     */
    function useDismiss(open, wrapRef, onClose) {
      const closeRef = useRef(onClose)
      closeRef.current = onClose
      useEffect(() => {
        if (!open || typeof document === 'undefined') return undefined
        const outside = (event) => {
          if (wrapRef.current && typeof wrapRef.current.contains === 'function' && !wrapRef.current.contains(event.target)) closeRef.current('outside')
        }
        const onKey = (event) => {
          if (event.key === 'Escape') closeRef.current('escape')
        }
        document.addEventListener('mousedown', outside)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', outside)
          document.removeEventListener('keydown', onKey)
        }
      }, [open, wrapRef])
    }

    /** 把焦点还给浮层的开关按钮（selector 在 wrap 里找）。 */
    function focusWithin(wrapRef, selector) {
      const node = wrapRef.current
      const button = node && typeof node.querySelector === 'function' ? node.querySelector(selector) : null
      if (button && typeof button.focus === 'function') button.focus()
    }

    /** 导出按钮 + 下拉两项（CSV / JSON）。点外面或按 Esc 关闭。 */
    function ExportMenu(props) {
      const [open, setOpen] = useState(false)
      const wrapRef = useRef(null)
      useDismiss(open, wrapRef, (reason) => {
        setOpen(false)
        if (reason === 'escape') focusWithin(wrapRef, '[data-dps-action="export"]')
      })
      const pick = (format) => {
        setOpen(false)
        props.onExport(format)
      }
      return h(
        'div',
        { ref: wrapRef, className: 'dps-menu', 'data-dps-control': 'export' },
        h(
          'button',
          {
            type: 'button',
            className: 'dps-iconbtn',
            'data-dps-action': 'export',
            'aria-label': t('action.export'),
            'aria-haspopup': 'menu',
            'aria-expanded': open ? 'true' : 'false',
            title: t('action.export'),
            onClick: () => setOpen((value) => !value),
          },
          h(Icon, { name: 'download' }),
        ),
        open
          ? h(
              'div',
              { className: 'dps-menu-pop', role: 'menu' },
              h('button', { type: 'button', role: 'menuitem', 'data-dps-export': 'csv', onClick: () => pick('csv') }, t('action.exportCsv')),
              h('button', { type: 'button', role: 'menuitem', 'data-dps-export': 'json', onClick: () => pick('json') }, t('action.exportJson')),
            )
          : null,
      )
    }

    /** 自定义范围：两个原生日期框 + 确定。日期不早于有数据的第一天、不晚于今天；起止颠倒时自动对调。 */
    function RangePicker(props) {
      const [startKey, setStartKey] = useState(props.startKey || '')
      const [endKey, setEndKey] = useState(props.endKey || '')
      // 手动敲的日期能越过 max：两个都晚于今天时不能确定（否则会悄悄变成「今天」一天）
      const earliest = startKey <= endKey ? startKey : endKey
      const valid = Boolean(parseDateKey(startKey) && parseDateKey(endKey)) && (!props.maxKey || earliest <= props.maxKey)
      const apply = () => {
        if (!valid) return
        if (startKey <= endKey) props.onApply(startKey, endKey)
        else props.onApply(endKey, startKey)
      }
      const field = (label, value, setValue, name) =>
        h(
          'label',
          { className: 'dps-date-field' },
          h('span', null, label),
          h('input', {
            type: 'date',
            className: 'dps-date',
            'data-dps-field': name,
            value,
            min: props.minKey || undefined,
            max: props.maxKey || undefined,
            onChange: (event) => setValue(event.target.value),
          }),
        )
      return h(
        'div',
        {
          className: 'dps-menu-pop dps-range-pop',
          role: 'dialog',
          'aria-label': t('range.custom'),
          'data-dps-control': 'range-picker',
          onKeyDown: (event) => {
            if (event.key === 'Enter') apply()
          },
        },
        field(t('range.from'), startKey, setStartKey, 'range-start'),
        field(t('range.to'), endKey, setEndKey, 'range-end'),
        h('button', { type: 'button', className: 'dps-btn', 'data-primary': 'true', 'data-dps-action': 'range-apply', disabled: !valid, onClick: apply }, t('action.apply')),
      )
    }

    /**
     * 顶部范围开关 + 自定义日期浮层。点「自定义」高亮马上移过去、打开浮层，点「确定」才换数据；
     * 没点确定就关掉（点外面、Esc、再点一次自定义），高亮回到原来的范围。
     */
    function RangeControl(props) {
      const [picking, setPicking] = useState(false)
      const wrapRef = useRef(null)
      const focusCustom = () => focusWithin(wrapRef, 'button[data-value="custom"]')
      useDismiss(picking, wrapRef, (reason) => {
        setPicking(false)
        if (reason === 'escape') focusCustom()
      })
      const rangeWin = props.rangeWin || {}
      const isCustom = props.range === 'custom'
      const customText = isCustom ? rangeText(rangeWin, props.todayKey) : ''
      return h(
        'div',
        { ref: wrapRef, className: 'dps-menu dps-range-menu' },
        h(Segmented, {
          control: 'range',
          label: t('aria.range'),
          fit: true,
          // 浮层开着时高亮在「自定义」上（正在选日期），数据仍是原来的范围
          value: picking ? 'custom' : props.range,
          onChange: (id) => {
            if (id === 'custom') {
              setPicking(true)
              return
            }
            setPicking(false)
            props.onRange(id)
          },
          onReselect: (id) => {
            if (id === 'custom') setPicking((open) => !open)
          },
          options: RANGE_IDS.map((id) =>
            id === 'custom' && isCustom
              ? { id, label: h('span', { className: 'dps-seg-text' }, customText), title: customText }
              : { id, label: t(`range.${id}`) },
          ),
        }),
        picking
          ? h(RangePicker, {
              startKey: rangeWin.startKey || props.firstKey || props.todayKey,
              endKey: rangeWin.endKey || props.todayKey,
              minKey: props.firstKey,
              maxKey: props.todayKey,
              onApply: (startKey, endKey) => {
                setPicking(false)
                props.onCustom(startKey, endKey)
                focusCustom()
              },
            })
          : null,
      )
    }

    function Header(props) {
      const identity = props.identity
      const update = props.update
      const initial = String(identity.avatar || identity.name || 'D').trim().charAt(0).toUpperCase() || 'D'
      const updateReady = Boolean(update && update.available && update.latest && update.latest !== update.installed)
      return h(
        'header',
        { className: 'dps-top' },
        props.hideIdentity ? null : h('div', { className: 'dps-avatar', 'aria-hidden': true }, initial),
        props.hideIdentity ? null : h(
          'div',
          { className: 'dps-who' },
          h('div', { className: 'dps-name', 'data-dps-field': 'name' }, identity.name || 'DSH'),
          h('div', { className: 'dps-handle', 'data-dps-field': 'handle' }, identity.handle || '@local'),
        ),
        h(
          'div',
          { className: 'dps-actions' },
          h(RangeControl, {
            range: props.range,
            rangeWin: props.rangeWin,
            firstKey: props.firstKey,
            todayKey: props.todayKey,
            onRange: props.onRange,
            onCustom: props.onCustom,
          }),
          h(ExportMenu, { onExport: props.onExport }),
          props.updating
            ? h(
                'span',
                { className: 'dps-updating', role: 'status', 'data-dps-field': 'updating' },
                h(Icon, { name: 'refresh' }),
                t('action.updating'),
              )
            : updateReady
              ? h(
                  'button',
                  { type: 'button', className: 'dps-update', 'data-dps-action': 'update', onClick: props.onUpdate },
                  h(Icon, { name: 'update' }),
                  t('action.update', { version: update.latest }),
                )
              : null,
          h(
            'button',
            {
              type: 'button',
              className: 'dps-iconbtn',
              'data-dps-action': 'refresh',
              'data-busy': props.busy ? 'true' : 'false',
              'aria-busy': props.busy ? 'true' : 'false',
              'aria-label': t('action.refresh'),
              title: t('action.refresh'),
              onClick: props.onRefresh,
            },
            h(Icon, { name: 'refresh' }),
          ),
        ),
      )
    }

    /* ---------------------------------------------------------------- 状态条 */

    /**
     * 只在有事可说时出现：首次全量扫描的进度、读取失败（带重试）、没有任何会话。
     * 宿主在后台定时保鲜补扫时不提示——数字补扫完会自己更新。都是状态，不是说明文字。
     */
    function StatusBar(props) {
      const { snapshot, error, hasData } = props
      if (error) {
        return h(
          'div',
          { className: 'dps-status', 'data-kind': 'error', role: 'alert', 'data-dps-status': 'error' },
          h('span', { className: 'dps-status-icon' }, h(Icon, { name: 'alert' })),
          h('span', { className: 'dps-status-text' }, snapshot ? t('error.stale') : t('error.title')),
          h('span', { className: 'dps-status-detail' }, String((error && error.message) || '')),
          h(
            'button',
            { type: 'button', className: 'dps-btn', 'data-dps-action': 'retry', onClick: props.onRetry },
            t('action.retry'),
          ),
        )
      }
      if (!snapshot) return null
      const progress = snapshot.progress || {}
      const done = toNumber(progress.done)
      const total = toNumber(progress.total)
      // 只有首次全量扫描（数字还不完整）或者还没有任何数据时才显示进度
      if (snapshot.scanning && (snapshot.firstScan || !hasData)) {
        const ratio = total > 0 ? Math.min(1, done / total) : 0
        return h(
          'div',
          { className: 'dps-status', 'data-kind': 'scan', role: 'status', 'data-dps-status': 'scanning' },
          h('span', { className: 'dps-status-text' }, t('status.loading')),
          h(
            'span',
            {
              className: 'dps-progress',
              role: 'progressbar',
              'aria-valuemin': 0,
              'aria-valuemax': total || 1,
              'aria-valuenow': total > 0 ? done : 0,
            },
            h('span', { style: { width: `${ratio * 100}%` } }),
          ),
          total > 0 ? h('span', { className: 'dps-status-count', 'data-dps-field': 'progress' }, `${done}/${total}`) : null,
        )
      }
      if (!hasData) {
        return h(
          'div',
          { className: 'dps-status', 'data-kind': 'empty', role: 'status', 'data-dps-status': 'empty' },
          h('span', { className: 'dps-status-text' }, t('empty.title')),
        )
      }
      return null
    }

    /* -------------------------------------------------------------- 指标卡 */

    /**
     * 第一张卡右边的趋势（数据见 tokenTrend）。本日 / 本周画柱（当前那根用强调色），本月和自定义画每天的折线，
     * 累计画 7 日均线。宽度固定在 .dps-kpi-aside 里，不跟数字、环比的宽度走：切换范围、数字滚动时不伸缩不挪位。
     * 悬停写日期（一周写起止）与用量，浮层跟随鼠标，和其他图一致。
     */
    function TokenTrend(props) {
      const trend = props.trend || null
      const kind = trend ? trend.kind : 'line'
      const points = (trend && trend.points) || []
      const bars = kind === 'days' || kind === 'weeks'
      const values =
        kind === 'average' && Array.isArray(trend.average) && trend.average.length === points.length
          ? trend.average
          : points.map((point) => toNumber(point.tokens))
      const count = values.length
      const [hover, setHover] = useState(null)
      const wrapRef = useRef(null)
      const pointer = usePointer()
      // 折线只有一个点（本月 1 号）时没有走势可画
      if (count === 0 || (!bars && count === 1)) return null
      let max = 0
      for (const value of values) max = Math.max(max, value)

      const indexAt = (clientX) => {
        const node = wrapRef.current
        if (!node || typeof node.getBoundingClientRect !== 'function') return null
        const rect = node.getBoundingClientRect()
        if (!(rect.width > 0)) return null
        const ratio = (clientX - rect.left) / rect.width
        // 柱子：按等宽的格子取；折线：取离鼠标最近的点（点落在两端与等分处）
        const index = bars ? Math.floor(ratio * count) : Math.round(ratio * (count - 1))
        return Math.max(0, Math.min(count - 1, index))
      }
      const handlers = {
        onMouseEnter: (event) => {
          pointer.move(event.clientX, event.clientY)
          setHover(indexAt(event.clientX))
        },
        onMouseMove: (event) => {
          pointer.move(event.clientX, event.clientY)
          const index = indexAt(event.clientX)
          if (index !== hover) setHover(index)
        },
        onMouseLeave: () => {
          pointer.leave()
          setHover(null)
        },
      }

      const titleOf = (point) => {
        const start = parseDateKey(point.key)
        if (kind === 'weeks') {
          const end = parseDateKey(point.endKey)
          if (!start || !end) return point.key
          if (point.key === point.endKey) return formatDate(start, { month: 'long', day: 'numeric', weekday: 'short' })
          const short = { month: 'short', day: 'numeric' }
          return t('tip.weekRange', { start: formatDate(start, short), end: formatDate(end, short) })
        }
        return start ? formatDate(start, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }) : point.key
      }
      let tip = null
      if (hover !== null && hover < count && wrapRef.current && typeof wrapRef.current.getBoundingClientRect === 'function') {
        const rect = wrapRef.current.getBoundingClientRect()
        const value = values[hover]
        const anchorX = bars ? (hover + 0.5) / count : count <= 1 ? 0.5 : hover / (count - 1)
        tip = h(
          Popover,
          { pointer, anchor: { left: rect.left + anchorX * rect.width, top: rect.top, width: 0, height: rect.height } },
          h('div', { className: 'dps-pop-title' }, titleOf(points[hover])),
          h(
            'div',
            { className: 'dps-pop-value' },
            kind === 'average'
              ? `${t('tip.average7')} ${t('tip.tokens', { value: formatTokens(Math.round(value)) })}`
              : value > 0
                ? t('tip.tokens', { value: formatTokens(value) })
                : t('tip.none'),
          ),
        )
      }

      if (bars) {
        return h(
          'span',
          { ref: wrapRef, className: 'dps-spark-wrap', role: 'img', 'aria-label': kind === 'weeks' ? t('aria.sparkWeekly') : t('aria.sparkDaily'), ...handlers },
          h(
            'span',
            { className: 'dps-spark-bars', 'data-dps-field': 'trend-bars', 'data-kind': kind, 'data-hovering': hover !== null ? 'true' : 'false' },
            points.map((point, index) =>
              h('span', {
                key: point.key,
                className: 'dps-spark-bar',
                'data-key': point.key,
                'data-value': values[index],
                'data-current': point.current ? 'true' : 'false',
                'data-active': hover === index ? 'true' : 'false',
                // 高度严格按比例；非零的至少 2px，免得被峰值压成看不见
                style: { height: `${max > 0 ? (values[index] / max) * 100 : 0}%`, minHeight: values[index] > 0 ? '2px' : '0px' },
              }),
            ),
          ),
          tip,
        )
      }

      const width = Math.max(count * 4, 8)
      const height = 36
      const xOf = (index) => (count <= 1 ? width / 2 : (index / (count - 1)) * width)
      const yOf = (value) => height - (max > 0 ? (value / max) * (height - 4) : 0) - 2
      const line = values.map((value, index) => `${index === 0 ? 'M' : 'L'}${xOf(index).toFixed(2)} ${yOf(value).toFixed(2)}`).join(' ')
      const area = `${line} L${width.toFixed(2)} ${height} L0 ${height} Z`
      // 圆点标在悬停的那一天，平时标在最后一天
      const marked = hover !== null ? hover : count - 1
      // SVG 用 preserveAspectRatio="none" 横向拉满：画在里面的圆点会被拉成扁椭圆，所以圆点用 HTML 按百分比叠在上面
      return h(
        'span',
        { ref: wrapRef, className: 'dps-spark-wrap', ...handlers },
        h(
          'svg',
          {
            className: 'dps-spark',
            viewBox: `0 0 ${width} ${height}`,
            preserveAspectRatio: 'none',
            role: 'img',
            'aria-label': kind === 'average' ? t('aria.spark') : t('aria.sparkDaily'),
          },
          h('path', { className: 'dps-spark-area', d: area }),
          h('path', {
            className: 'dps-spark-line',
            d: line,
            'data-dps-field': kind === 'average' ? 'moving-average' : 'daily-line',
            'data-points': count,
            'data-values': kind === 'average' ? undefined : values.join(','),
            'data-last': points[count - 1].key,
          }),
        ),
        h('span', {
          className: 'dps-spark-end',
          'aria-hidden': true,
          style: { left: `${(xOf(marked) / width) * 100}%`, top: `${(yOf(values[marked]) / height) * 100}%` },
        }),
        tip,
      )
    }

    function Kpi(props) {
      return h(
        'div',
        {
          className: 'dps-kpi',
          'data-dps-kpi': props.id,
          'data-value': props.raw === undefined ? '' : String(props.raw),
          'data-hero': props.hero ? 'true' : 'false',
          title: props.title || undefined,
        },
        h('div', { className: 'dps-kpi-label' }, h(Icon, { name: props.icon }), h('span', null, props.label), props.badge || null),
        h(
          'div',
          { className: 'dps-kpi-body' },
          h(
            'div',
            { className: 'dps-kpi-main' },
            props.reserve
              ? // 数字格按最宽的写法占位（不可见、和数字叠在同一格）：数字滚动时位数和单位在变，
                // 放不放得下、环比在哪都按最宽的数算，滚到哪一帧都不跳。占位的字由 CSS 画，不进页面文本
                h(
                  'div',
                  { className: 'dps-kpi-slot' },
                  h('div', { className: 'dps-kpi-value', 'data-dps-field': 'value' }, h(ValueParts, { parts: props.parts })),
                  h(
                    'div',
                    { className: 'dps-kpi-ghost', 'aria-hidden': true },
                    h('span', { className: 'dps-num', 'data-ghost': props.reserve.value }),
                    h('span', { className: 'dps-unit', 'data-ghost': props.reserve.unit }),
                  ),
                )
              : h('div', { className: 'dps-kpi-value', 'data-dps-field': 'value' }, h(ValueParts, { parts: props.parts })),
            props.extra || null,
          ),
          props.aside ? h('div', { className: 'dps-kpi-aside' }, props.aside) : null,
        ),
      )
    }

    function KpiStrip(props) {
      const k = props.kpis
      const ready = props.ready
      const range = props.range || 'all'
      const summary = props.summary || emptySummary()
      const delta = props.delta === undefined ? null : props.delta
      // 首次拿到数据时从 0 计数到目标值，之后的变化做短过渡；未就绪时目标为 0（显示「—」）
      const shownRange = useTween(ready ? summary.tokens : 0, 900)
      const shownTurn = useTween(ready ? k.longestTurnMs : 0, 900)
      const shownLongest = useTween(ready ? k.longestStreak : 0, 700)
      const shownCurrent = useTween(ready ? k.currentStreak : 0, 700)
      const todayHit = props.todayHit === undefined ? null : props.todayHit
      const shownHit = useTween(ready && todayHit !== null ? todayHit : 0, 900)
      const costs = props.costs || null
      const shownCost = useTween(ready && costs ? costs.spend : 0, 900)
      // 所有有用量的供应商都没设置计费方式时，不知道花了多少：显示「—」
      const costKnown = Boolean(costs) && Object.values(costs.byProvider).some((row) => row.mode !== 'unset')
      const costHints = []
      if (costs && costs.unset.length) costHints.push(t('cost.hintUnset', { count: costs.unset.length }))
      if (costs && costs.unpricedTokens > 0) costHints.push(t('cost.hintUnpriced'))
      const tokenValue = (value) => [tokenParts(Math.round(value))]
      const dayValue = (value) => [{ value: String(Math.max(0, Math.round(toNumber(value)))), unit: t('unit.day') }]
      // 今日缓存命中率写到小数点后两位（主人要求：九十几时一位小数看不出差别）
      const percentValue = (value) => [{ value: formatPercent(value, 2).replace('%', ''), unit: '%' }]
      const rangeName = range === 'custom' ? rangeText(props.rangeWin, props.todayKey) : t(`range.${range}`)
      const rangeLabel = range === 'all' ? t('stat.tokens') : t('stat.rangeTokens', { range: rangeName })
      const costLabel = range === 'all' ? t('stat.totalCost') : t('stat.cost', { range: rangeName })
      const deltaChip =
        delta === null
          ? null
          : h(
              'span',
              {
                className: 'dps-delta',
                'data-dps-field': 'delta',
                'data-value': delta,
                'data-dir': delta >= 0 ? 'up' : 'down',
                title: t('delta.hint'),
              },
              h(
                'svg',
                { viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
                h('path', { d: delta >= 0 ? 'M6 10V2M2.6 5.4 6 2l3.4 3.4' : 'M6 2v8M2.6 6.6 6 10l3.4-3.4' }),
              ),
              formatDelta(delta),
            )
      return h(
        'section',
        { className: 'dps-kpis', 'data-dps-card': 'kpis', 'data-range': range },
        h(Kpi, {
          id: 'tokens',
          icon: 'tokens',
          hero: true,
          label: rangeLabel,
          raw: ready ? summary.tokens : undefined,
          parts: ready ? tokenValue(shownRange) : null,
          // 环比在标签行右边、趋势的正上方（两者同宽、居中对齐）。数字格按最宽的写法占位（一亿以下是四位整数的「万」，
          // 英文是三位整数的 M）：数字滚动时位数在变，放不放得下趋势按最宽的数算，趋势不跟着伸缩
          badge: deltaChip ? h('div', { className: 'dps-kpi-dslot' }, deltaChip) : null,
          aside: h(TokenTrend, { trend: ready ? props.trend : null }),
          reserve: isChineseLocale() ? { value: '8888.8', unit: '万' } : { value: '888.8', unit: 'M' },
        }),
        // 所选范围的花费（按各家计费方式；未设置的不计入，悬停写出来）
        h(Kpi, {
          id: 'cost',
          icon: 'wallet',
          label: costLabel,
          raw: ready && costKnown ? costs.spend : undefined,
          parts: ready && costKnown ? moneyParts(shownCost) : null,
          title: costHints.join('\n'),
        }),
        h(Kpi, {
          id: 'longestTurn',
          icon: 'clock',
          label: t('stat.longestTurn'),
          raw: ready && k.longestTurnMs > 0 ? k.longestTurnMs : undefined,
          parts: ready && k.longestTurnMs > 0 ? durationParts(Math.max(60000, shownTurn)) : null,
        }),
        // 最长 / 当前连续天数合成一张：两个数经常相同，各占一张卡太浪费
        h(Kpi, {
          id: 'streak',
          icon: 'flame',
          label: t('stat.streak'),
          raw: ready ? k.currentStreak : undefined,
          parts: ready ? dayValue(shownCurrent) : null,
          extra: ready
            ? h('span', { className: 'dps-kpi-sub', 'data-dps-field': 'longest', 'data-value': k.longestStreak }, t('stat.best', { n: Math.round(shownLongest) }))
            : null,
        }),
        h(Kpi, {
          id: 'todayHit',
          icon: 'target',
          label: t('stat.todayHit'),
          raw: ready && todayHit !== null ? todayHit : undefined,
          parts: ready && todayHit !== null ? percentValue(shownHit) : null,
        }),
      )
    }

    /* ------------------------------------------------------------------ 页面 */

    /** 对象自己的属性（不读原型上的同名属性）；没有时是 null。 */
    function ownValue(object, key) {
      return object && Object.prototype.hasOwnProperty.call(object, key) ? object[key] : null
    }

    /** 两个 JSON 值是否相同（键的顺序不算）。 */
    function sameValue(left, right) {
      const stable = (value) => {
        if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
        if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`
        return JSON.stringify(value === undefined ? null : value)
      }
      return stable(left) === stable(right)
    }

    function dropKey(object, key) {
      if (!Object.prototype.hasOwnProperty.call(object, key)) return object
      const next = { ...object }
      delete next[key]
      return next
    }

    /** 页面上的改动里，快照已经跟上的那些丢掉；都没跟上时返回原对象（不触发重绘）。 */
    function settleEdits(edits, savedOf) {
      let next = edits
      for (const [id, value] of Object.entries(edits)) if (sameValue(value === null ? null : value, savedOf(id))) next = dropKey(next, id)
      return next
    }

    /** POST 一份 JSON；宿主回 ok: false（或 HTTP 出错）时抛错，错误的 message 是宿主给的原因。 */
    async function postJson(url, body) {
      const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const result = await response.json().catch(() => null)
      if (!response.ok || !result || result.ok !== true) throw new Error((result && result.error) || `HTTP ${response.status}`)
      return result
    }

    function errorReason(error) {
      return String((error && error.message) || error || 'error')
    }

    function ProfilePage(props = {}) {
      useLocaleRevision()
      const source = useSnapshot()
      const { error, refresh, reload } = source
      const snapshot = useMemo(() => props.projectSnapshot ? props.projectSnapshot(source.snapshot) : source.snapshot, [props.projectSnapshot, source.snapshot])
      const mounted = useMounted()
      const [refreshing, setRefreshing] = useState(false)
      // 用户亲手点的刷新：图标一直转到这次重扫结束；宿主后台的保鲜补扫不转
      const [manualScan, setManualScan] = useState(false)
      const [updating, setUpdating] = useState(false)
      // 顶部时间范围：本日、本周、本月、累计、自定义（custom 记自定义的起止日期）；默认累计
      const [range, setRange] = useState(() => readSaved().range)
      const [custom, setCustom] = useState(() => {
        const saved = readSaved()
        return saved.from && saved.to ? { startKey: saved.from, endKey: saved.to } : null
      })
      useEffect(() => {
        const previous = readSaved()
        saveRange({ range, from: custom?.startKey || previous.from, to: custom?.endKey || previous.to })
      }, [range, custom])
      const applyCustom = useCallback((startKey, endKey) => {
        setCustom({ startKey, endKey })
        setRange('custom')
      }, [])
      // 供应商的本机显示名：快照里的 + 这次会话里刚改的（保存成功前先显示，失败就撤回）
      const [aliasEdits, setAliasEdits] = useState({})
      // 计费方式同理：id → 设置；null 表示刚恢复成默认
      const [billingEdits, setBillingEdits] = useState({})
      // 没存上的计费方式 / 汇率：id → 宿主给的原因（费用格的标签换成「未保存」，悬停写原因）
      const [billingErrors, setBillingErrors] = useState({})

      // 打开页面不再强制重扫：宿主在后台定时保鲜，读快照时数据旧了也会自己静默补扫。
      // 连点两下时第一下先结束：等所有这次点出来的请求都回来才停转，否则图标会在宿主还在扫的时候停下
      const refreshesRef = useRef(0)
      const runRefresh = useCallback(async () => {
        refreshesRef.current += 1
        setRefreshing(true)
        setManualScan(true)
        try {
          await Promise.all([refresh(), props.onRefreshRelay ? props.onRefreshRelay() : Promise.resolve()])
        } finally {
          refreshesRef.current -= 1
          if (mounted.current && refreshesRef.current === 0) setRefreshing(false)
        }
      }, [refresh, mounted])

      const totals = (snapshot && snapshot.totals) || {}
      const daily = snapshot && Array.isArray(snapshot.daily) ? snapshot.daily : []
      const scanning = Boolean(snapshot && snapshot.scanning)
      const hasData = toNumber(totals.calls) > 0 || toNumber(totals.tokens) > 0
      // 首次扫描还没有任何数据时显示「—」而不是一排 0
      const ready = Boolean(snapshot) && !(scanning && !hasData)
      const identity = (snapshot && snapshot.identity) || { name: 'DSH', handle: '@local' }
      const updateInfo = snapshot && snapshot.update ? snapshot.update : null

      const today = startOfDay(new Date())
      const todayKey = localDateKey(today)
      const kpis = useMemo(() => deriveKpis(snapshot), [snapshot])

      // —— 时间范围：汇总卡都从日明细重算，宿主算好的全局 totals 只留给连续天数等全局指标 ——
      const rangeWin = useMemo(() => rangeWindow(range, todayKey, custom), [range, todayKey, custom])
      const rangeSummary = useMemo(
        () => summarizeDaily(daily, rangeWin.startKey, rangeWin.endKey),
        [daily, rangeWin.startKey, rangeWin.endKey],
      )
      // 有数据的第一天（键已校验为定长 YYYY-MM-DD，字典序即日期序）
      const firstKey = useMemo(() => {
        let first = ''
        for (const key of indexDaily(daily).keys()) if (!first || key < first) first = key
        return first
      }, [daily])
      // 上一期必须完全落在有数据的日子里才比：只覆盖一部分时，环比会被放大成几百个百分点
      const delta = useMemo(() => {
        const windows = deltaWindows(rangeWin, todayKey)
        if (!windows || !firstKey || windows.previous.startKey < firstKey) return null
        const current = summarizeDaily(daily, windows.current.startKey, windows.current.endKey).tokens
        const previous = summarizeDaily(daily, windows.previous.startKey, windows.previous.endKey).tokens
        return deltaPercent(current, previous)
      }, [daily, rangeWin, firstKey, todayKey])
      const lensTotals = useMemo(() => lensTotalsOf(rangeSummary), [rangeSummary])
      const todaySummary = useMemo(() => summarizeDaily(daily, todayKey, todayKey), [daily, todayKey])
      const todayHit = useMemo(() => cacheHitRate(todaySummary), [todaySummary])
      const trend = useMemo(() => tokenTrend(daily, range, rangeWin, todayKey), [daily, range, rangeWin, todayKey])
      const projectPaths = (snapshot && snapshot.projects) || null
      const snapshotBilling = snapshot && snapshot.billing && snapshot.billing.providers
      const snapshotAliases = snapshot && snapshot.aliases && snapshot.aliases.providers
      const snapshotExcluded = snapshot && snapshot.aliases && Array.isArray(snapshot.aliases.excluded) ? snapshot.aliases.excluded : null
      const snapshotRate = snapshot && snapshot.billing && typeof snapshot.billing.usdCny === 'number' ? snapshot.billing.usdCny : null
      // 页面先显示刚改的值（保存中 / 刚存上还没拉到新快照）；快照里已经是这个值了就丢掉这条改动，之后以快照为准，
      // 否则别的窗口、手改的 billing.json 在这一页上永远看不到
      const latest = useRef({ billing: null, aliases: null })
      latest.current = { billing: snapshotBilling || {}, aliases: snapshotAliases || {} }
      useEffect(() => {
        setBillingEdits((current) => settleEdits(current, (id) => ownValue(snapshotBilling, id)))
      }, [snapshotBilling])
      useEffect(() => {
        setAliasEdits((current) => settleEdits(current, (id) => ownValue(snapshotAliases, id) || ''))
      }, [snapshotAliases])
      const [excludedEdits, setExcludedEdits] = useState({})
      useEffect(() => {
        setExcludedEdits((current) => settleEdits(current, (id) => Boolean(snapshotExcluded && snapshotExcluded.includes(id))))
      }, [snapshotExcluded])
      const excluded = useMemo(() => {
        const list = new Set(snapshotExcluded || [])
        for (const [id, value] of Object.entries(excludedEdits)) {
          if (value) list.add(id)
          else list.delete(id)
        }
        return [...list].sort()
      }, [snapshotExcluded, excludedEdits])
      const billingSettings = useMemo(() => {
        const merged = { ...(snapshotBilling || {}) }
        for (const [id, entry] of Object.entries(billingEdits)) {
          if (entry) merged[id] = entry
          else delete merged[id]
        }
        return merged
      }, [snapshotBilling, billingEdits])
      // 价格表（宿主只带用到的模型，美元）与汇率：本机 billing.json 里写了 usdCny 就用它，否则用宿主给的默认值（页面上不显示、不改）
      const priceTable = (snapshot && snapshot.prices && snapshot.prices.models) || null
      const defaultRate = snapshot && snapshot.prices && typeof snapshot.prices.defaultUsdCny === 'number' ? snapshot.prices.defaultUsdCny : 7
      const usdCny = snapshotRate !== null ? snapshotRate : defaultRate
      const priceOptions = useMemo(() => ({ table: priceTable, usdCny }), [priceTable, usdCny])
      const costs = useMemo(
        () => computeCosts(daily, rangeWin.startKey, rangeWin.endKey, billingSettings, todayKey, priceOptions),
        [daily, rangeWin.startKey, rangeWin.endKey, billingSettings, todayKey, priceOptions],
      )
      // 包月：这一个订阅月（开始日期的几号续费；没填按自然月）里用量换算成的钱，不跟顶部范围走
      const planMonths = useMemo(() => {
        const months = {}
        for (const [id, entry] of Object.entries(billingSettings)) {
          if (!entry || entry.mode !== 'plan') continue
          const startKey = planCycleStart(entry.since, todayKey)
          const cost = computeCosts(daily, startKey, todayKey, { [id]: entry }, todayKey, priceOptions).byProvider[id]
          months[id] = { startKey, used: cost && cost.spend !== null ? cost.spend : 0, monthly: toNumber(entry.monthly) }
        }
        return months
      }, [daily, billingSettings, todayKey, priceOptions])
      const saveBilling = useCallback(
        async (id, entry) => {
          setBillingEdits((current) => ({ ...current, [id]: entry }))
          setBillingErrors((current) => dropKey(current, id))
          try {
            const result = await postJson(BILLING_URL, { provider: id, billing: entry })
            // 宿主会整理写法（去掉多余字段、补上缓存写入价）：换成它存下的那份，快照跟上之后丢掉
            const saved = ownValue(result.billing && result.billing.providers, id)
            if (mounted.current) {
              setBillingEdits((current) => (sameValue(saved, ownValue(latest.current.billing, id)) ? dropKey(current, id) : { ...current, [id]: saved }))
            }
            reload()
          } catch (error) {
            console.warn('[dsh-profile-stats] 保存计费方式失败：', error && error.message ? error.message : error)
            if (mounted.current) {
              setBillingEdits((current) => dropKey(current, id))
              setBillingErrors((current) => ({ ...current, [id]: errorReason(error) }))
            }
          }
        },
        [reload, mounted],
      )
      const aliases = useMemo(() => ({ ...(snapshotAliases || {}), ...aliasEdits }), [snapshotAliases, aliasEdits])
      const saveAlias = useCallback(
        async (id, name) => {
          // 和宿主一样按字符截断，不把 emoji 切成半个
          const clean = Array.from(String(name || '').trim()).slice(0, 40).join('')
          setAliasEdits((current) => ({ ...current, [id]: clean }))
          try {
            const result = await postJson(ALIAS_URL, { provider: id, name: clean })
            const saved = ownValue(result.aliases && result.aliases.providers, id) || ''
            if (mounted.current) {
              setAliasEdits((current) => (saved === (ownValue(latest.current.aliases, id) || '') ? dropKey(current, id) : { ...current, [id]: saved }))
            }
            reload()
          } catch (error) {
            console.warn('[dsh-profile-stats] 保存供应商名称失败：', error && error.message ? error.message : error)
            if (mounted.current) setAliasEdits((current) => dropKey(current, id))
          }
        },
        [reload, mounted],
      )
      // 删除 / 恢复一家：宿主改名单后整份重扫（几秒），页面先按刚改的显示，再拉快照等它扫完；没存上就撤回
      const saveExcluded = useCallback(
        async (id, value) => {
          setExcludedEdits((current) => ({ ...current, [id]: value }))
          try {
            await postJson(ALIAS_URL, { provider: id, excluded: value })
            reload()
          } catch (error) {
            console.warn('[dsh-profile-stats] 保存供应商删除状态失败：', error && error.message ? error.message : error)
            if (mounted.current) setExcludedEdits((current) => dropKey(current, id))
          }
        },
        [reload, mounted],
      )
      // 供应商设置页：整页换成设置页，进去时滚到顶，回来时把供应商卡滚进视野
      const [settingsOpen, setSettingsOpen] = useState(false)
      const rootRef = useRef(null)
      const settingsWas = useRef(false)
      const openSettings = useCallback(() => setSettingsOpen(true), [])
      const closeSettings = useCallback(() => setSettingsOpen(false), [])
      useEffect(() => {
        const root = rootRef.current
        if (root && settingsOpen && typeof root.scrollIntoView === 'function') root.scrollIntoView({ block: 'start' })
        if (root && !settingsOpen && settingsWas.current && typeof root.querySelector === 'function') {
          const card = root.querySelector('[data-dps-card="provider"]')
          if (card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'nearest' })
        }
        settingsWas.current = settingsOpen
      }, [settingsOpen])
      // 设置页列出所有用过的供应商（累计用量排序）；计费编辑器里的「按官方价算」也按累计算
      const allProviders = useMemo(() => deriveProviders(snapshot && snapshot.totals ? snapshot.totals.byProvider : null, null).rows, [snapshot])
      const allCosts = useMemo(
        () => (settingsOpen ? computeCosts(daily, '', todayKey, billingSettings, todayKey, priceOptions) : null),
        [settingsOpen, daily, billingSettings, todayKey, priceOptions],
      )
      // 导出文件名带上范围：自定义写起止日期，本月写年月
      const exportName =
        range === 'custom'
          ? `dsh-profile-stats-${rangeWin.startKey}_${rangeWin.endKey}`
          : range === 'month'
            ? `dsh-profile-stats-month-${rangeWin.startKey.slice(0, 7)}-${todayKey}`
            : `dsh-profile-stats-${range}-${todayKey}`
      const handleExport = (format) => {
        if (format === 'csv') {
          downloadFile(`${exportName}.csv`, 'text/csv;charset=utf-8', buildCsv(daily, rangeSummary, rangeWin.startKey, rangeWin.endKey))
          return
        }
        const rows = indexDaily(daily)
        const entries = []
        for (const [date, entry] of rows) {
          if (rangeWin.startKey && date < rangeWin.startKey) continue
          if (date > rangeWin.endKey) continue
          entries.push(entry)
        }
        entries.sort((left, right) => (left.date < right.date ? -1 : 1))
        const payload = {
          exportedAt: new Date().toISOString(),
          range,
          window: { start: rangeWin.startKey || null, end: rangeWin.endKey },
          totals: {
            tokens: rangeSummary.tokens,
            calls: rangeSummary.calls,
            inputTokens: rangeSummary.inputTokens,
            outputTokens: rangeSummary.outputTokens,
            cacheReadTokens: rangeSummary.cacheReadTokens,
            cacheWriteTokens: rangeSummary.cacheWriteTokens,
            cacheHitRate: cacheHitRate(rangeSummary),
          },
          byProvider: rangeSummary.byProvider,
          providerUsage: rangeSummary.providerUsage,
          byModel: rangeSummary.byModel,
          // 上游 totalTokens 和四项之和对不上的步数（全部时间，正常应为 0）
          diagnostics: { usageMismatchCalls: toNumber(totals.usageMismatchCalls) },
          // 费用（人民币）：spend 按各家计费方式，officialValue 按官方价折算；未设置计费方式的供应商不计入 spend
          cost: {
            currency: 'CNY',
            spend: costs.spend,
            officialValue: costs.value,
            peakShare: costs.peakBase > 0 ? costs.peakValue / costs.peakBase : null,
            usdCny,
            priceTableDate: (snapshot && snapshot.prices && snapshot.prices.fetchedAt) || null,
            unpricedTokens: costs.unpricedTokens,
            unsetProviders: costs.unset,
            byProvider: Object.fromEntries(Object.entries(costs.byProvider).map(([id, row]) => [id, { mode: row.mode, spend: row.spend, officialValue: row.value }])),
            byProject: costs.byProject,
          },
          daily: entries,
        }
        downloadFile(`${exportName}.json`, 'application/json', JSON.stringify(payload, null, 2))
      }

      useEffect(() => {
        if (manualScan && !refreshing && snapshot && !snapshot.scanning) setManualScan(false)
      }, [manualScan, refreshing, snapshot])

      useEffect(() => {
        if (!updating || !updateInfo) return
        if (updateInfo.installed && updateInfo.installed === updateInfo.latest) setUpdating(false)
      }, [updating, updateInfo && updateInfo.installed, updateInfo && updateInfo.latest])

      const startUpdate = async () => {
        if (updating || !updateInfo) return
        const target = updateInfo.latest
        setUpdating(true)
        try {
          const response = await fetch(UPDATE_URL, { method: 'POST' })
          const result = await response.json().catch(() => null)
          // 宿主拒绝（非 registry 安装、已是最新…）就别空等 60 秒
          if (result && result.ok === false && result.error !== 'in-progress') {
            if (mounted.current) setUpdating(false)
            return
          }
        } catch {
          /* 重装期间路由会短暂消失，继续轮询 */
        }
        for (let attempt = 0; attempt < 40; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 1500))
          if (!mounted.current) return
          try {
            const response = await fetch(SNAPSHOT_URL, { cache: 'no-store' })
            const payload = await response.json()
            // 新版本的 client.js 只有重新加载页面才会生效
            if (payload && payload.update && payload.update.installed === target) {
              window.location.reload()
              return
            }
          } catch {
            /* 重装期间路由会短暂消失，继续等 */
          }
        }
        if (mounted.current) setUpdating(false)
      }

      if (settingsOpen) {
        return h(
          'div',
          { className: 'dps-root', ref: rootRef, style: props.accent ? { '--dps-accent': props.accent } : undefined },
          h(StyleTag, null),
          h(
            'div',
            { className: 'dps-page' },
            h(ProviderSettings, {
              providers: allProviders,
              aliases,
              onRename: saveAlias,
              excluded,
              onExclude: saveExcluded,
              costs: allCosts,
              billingSettings,
              billingErrors,
              planMonths,
              onBilling: saveBilling,
              onBack: closeSettings,
            }),
          ),
        )
      }

      return h(
        'div',
        { className: 'dps-root', ref: rootRef, style: props.accent ? { '--dps-accent': props.accent } : undefined },
        h(StyleTag, null),
        h(
          'div',
          { className: 'dps-page' },
          h(Header, {
            hideIdentity: Boolean(props.projectSnapshot),
            identity,
            update: updateInfo,
            updating,
            onUpdate: startUpdate,
            busy: refreshing || (manualScan && scanning),
            onRefresh: runRefresh,
            range,
            rangeWin,
            firstKey,
            todayKey,
            onRange: setRange,
            onCustom: applyCustom,
            onExport: handleExport,
          }),
          h(StatusBar, { snapshot, error, hasData, onRetry: reload }),
          h(KpiStrip, { kpis, ready, range, rangeWin, todayKey, summary: rangeSummary, delta, trend, todayHit, costs }),
          h(ActivityCard, { daily, today, rangeStartKey: rangeWin.startKey, rangeEndKey: rangeWin.endKey }),
          h(
            'div',
            { className: 'dps-grid', 'data-row': 'charts' },
            // 模型分布不跟顶部范围走
            h(ModelCard, { daily, today }),
            h('div', { className: 'dps-lens-wrap' },
              h(LensCard, { totals: props.projectSnapshot ? { tokens: lensTotals.mix.reduce((sum, value) => sum + value, 0), mix: lensTotals.mix } : lensTotals }),
              props.projectSnapshot && !lensTotals.mix.some((value) => value > 0) ? h('div', { style: { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--dsh-background-color, #fff)', opacity: 0.94, borderRadius: '16px', padding: '20px', textAlign: 'center' } }, '当前范围没有匹配到会话分类，点击刷新可重新检查') : null),
          ),
          h(
            'div',
            { className: 'dps-grid', 'data-row': 'lists' },
            h(ProjectCard, { summary: rangeSummary, paths: projectPaths, costs }),
            h(ProviderCard, {
              summary: rangeSummary,
              scope: range,
              aliases,
              excluded,
              costs,
              billingSettings,
              onSettings: openSettings,
            }),
          ),
        ),
      )
    }

    /* ------------------------------------------------------------------ 注册 */

    function apply(ctx) {
      const slots = typeof ctx.get === 'function' ? ctx.get('slots') : ctx.slots
      if (!slots) {
        console.warn('[dsh-profile-stats] slots 服务不可用，跳过个人主页注册')
        return
      }

      if (!attachLocale(ctx) && typeof ctx.inject === 'function') {
        try {
          ctx.inject(['locale'], () => {
            attachLocale(ctx)
          })
        } catch (error) {
          console.warn('[dsh-profile-stats] 等待 locale 服务失败：', error && error.message ? error.message : error)
        }
      }

      slots.inject('sidebar.panellist', () =>
        slots.register(
          {
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 20,
            label: () => t('panel.title'),
          },
          ProfileIcon,
        ),
      )

      slots.inject('main', () =>
        slots.register(
          {
            name: 'main',
            key: PANEL_ID,
          },
          ProfilePage,
        ),
      )
    }

    return { ProfilePage, attachLocale, useSnapshot }
}
