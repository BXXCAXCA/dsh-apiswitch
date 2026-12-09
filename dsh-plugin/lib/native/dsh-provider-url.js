// Resolve only an OpenAI-compatible base URL from the active DSH profile.
// Credentials and custom headers stay in DSH and are never returned.
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import yaml from '../vendor/yaml/dist/index.js'

function safeUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return ''
  try {
    const parsed = new URL(value.trim())
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) return ''
    return parsed.toString().replace(/\/+$/, '')
  } catch { return '' }
}

export async function dshProviderUrl(providerId, { llm, env = process.env, profileDir } = {}) {
  if (!providerId) return ''
  // Some DSH versions expose a URL in the public provider metadata.
  try {
    if (typeof llm?.listProviders === 'function') {
      const entries = await llm.listProviders()
      const provider = Array.isArray(entries) ? entries.find((item) => item?.id === providerId) : null
      const api = provider?.api || provider?.type
      if (!api || api === 'openai-completions') {
        const url = safeUrl(provider?.baseURL || provider?.baseUrl)
        if (url) return url
      }
    }
  } catch { /* fall through to local profile */ }
  const dshHome = env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const profile = profileDir || env.DSH_PROFILE_DIR || path.join(dshHome, 'profiles', 'desktop')
  for (const filename of ['cordis.patch.yml', 'cordis.yml']) {
    try {
      const file = path.join(profile, filename)
      const stat = await fs.stat(file)
      if (stat.size > 4 * 1024 * 1024) continue
      const document = yaml.parse(await fs.readFile(file, 'utf8'), { maxAliasCount: 0 })
      if (!Array.isArray(document)) continue
      for (const entry of document) {
        if (entry?.id !== 'llm-pi-ai' && entry?.name !== '@deepseek-ai/dsh-llm-pi-ai') continue
        const provider = entry?.config?.providers?.[providerId]
        if (!provider || (provider.api && provider.api !== 'openai-completions')) continue
        const url = safeUrl(provider.baseURL || provider.baseUrl)
        if (url) return url
      }
    } catch { /* absent, unavailable, or not a supported configuration */ }
  }
  return ''
}
