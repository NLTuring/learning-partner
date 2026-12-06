import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { CheckItem, LLMConfigInput, LLMConfigView, Meta, RoleKey } from '../../shared/types'
import { readSaved, settingsFile } from './config'
import { HttpError, userOf } from './core/util'
import { EFFORTS, maskKey, PRESETS, resolveLLM, ROLES, savedEnv, type SavedLLM } from './providers'
import { checkASR, checkLLM } from './roles/check'
import { PROMPT_VERSION } from './roles/prompts'
import type { Runtime } from './runtime'

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i
/** 只有在运行服务的这台电脑上打开网页才能改模型配置，防止别人改掉或套走你的密钥。 */
function localOnly(req: FastifyRequest) {
  const ipOk = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip)
  if (!ipOk || !LOCAL.test(req.headers.host ?? '')) throw new HttpError(403, '只能在运行服务的这台电脑上，用 localhost 打开网页来修改模型配置')
}

const ROLE_PROPS = Object.fromEntries(ROLES.map((r) => [r, { type: 'string', maxLength: 80 }]))
const inputSchema = {
  type: 'object', additionalProperties: false, required: ['provider'],
  properties: {
    provider: { enum: [...Object.keys(PRESETS), 'custom'] },
    apiKey: { type: 'string', maxLength: 300 }, baseUrl: { type: 'string', maxLength: 300, pattern: '^(https?://.*)?$' },
    model: { type: 'string', maxLength: 80 }, vision: { type: 'string', maxLength: 80 }, thinking: { enum: ['off', 'evaluator', 'on', 'default', ''] },
    format: { enum: ['openai', 'anthropic'] }, effort: { enum: ['', ...EFFORTS] },
    models: { type: 'object', additionalProperties: false, properties: ROLE_PROPS },
  },
} as const

export function registerLLMRoutes(app: FastifyInstance, rt: Runtime) {
  const c = () => rt.config

  /** 留空的密钥只在厂商和接口地址都没变时沿用旧的，免得把已保存的密钥发到别的地址去。 */
  function toSaved(b: LLMConfigInput): SavedLLM {
    const cur = c()
    const baseUrl = (b.baseUrl ?? '').trim()
    const target = (baseUrl || PRESETS[b.provider]?.baseUrl || '').replace(/\/+$/, '')
    let apiKey = (b.apiKey ?? '').trim()
    if (!apiKey && b.provider === cur.provider && target === cur.llm.baseUrl) apiKey = cur.llm.apiKey
    if (!apiKey) throw new HttpError(400, '请填写 API 密钥')
    const models: Partial<Record<RoleKey, string>> = {}
    for (const r of ROLES) if (b.models?.[r]?.trim()) models[r] = b.models[r]!.trim()
    const custom = b.provider === 'custom'
    return {
      provider: b.provider, apiKey, baseUrl: baseUrl || undefined, model: b.model?.trim() || undefined, models, thinking: b.thinking || 'off', vision: b.vision?.trim() || undefined,
      format: custom ? b.format ?? 'openai' : undefined, effort: custom && b.format === 'anthropic' ? b.effort || undefined : undefined,
    }
  }
  const resolveSaved = (s: SavedLLM) => resolveLLM(savedEnv((k, d = '') => (process.env[k] ?? '').trim() || d, s))

  app.get('/api/meta', async (): Promise<Meta> => {
    const k = c()
    return {
      demo: k.demo, asr: k.asr ? 'server' : 'browser', promptVersion: PROMPT_VERSION,
      provider: k.llm.apiKey ? k.llmLabel : null, models: k.demo ? null : { ...k.llm.models },
      thinking: k.demo ? null : k.thinking, configError: k.configError,
      format: k.llm.format ?? 'openai', effort: k.demo ? null : k.llm.effort || null,
    }
  })

  app.get('/api/llm/config', async (req): Promise<LLMConfigView> => {
    userOf(req)
    const k = c()
    const saved = readSaved(k.dataDir)
    let editable = true
    try {
      localOnly(req)
    } catch {
      editable = false
    }
    return {
      source: k.source, editable, provider: k.provider, baseUrl: k.provider === 'custom' ? k.llm.baseUrl : '',
      keyMasked: maskKey(k.llm.apiKey), model: saved?.model ?? '', models: saved?.models ?? {},
      effective: { ...k.llm.models }, thinking: k.thinking, error: k.configError, vision: saved?.vision ?? '', visionEffective: k.vision,
      format: k.llm.format ?? 'openai', effort: k.llm.effort ?? '',
      presets: Object.entries(PRESETS).map(([id, p]) => ({ id, label: p.label, baseUrl: p.baseUrl, models: p.models ?? {}, hint: p.modelHint ?? '', keyUrl: p.keyUrl ?? '' })),
    }
  })

  app.put('/api/llm/config', { schema: { body: inputSchema } }, async (req) => {
    userOf(req)
    localOnly(req)
    const saved = toSaved(req.body as LLMConfigInput)
    const r = resolveSaved(saved)
    if (r.error) throw new HttpError(400, r.error)
    const file = settingsFile(c().dataDir)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(`${file}.tmp`, JSON.stringify({ llm: saved }, null, 2), { encoding: 'utf8', mode: 0o600 })
    renameSync(`${file}.tmp`, file)
    rt.reload()
    return { ok: true }
  })

  app.delete('/api/llm/config', async (req) => {
    userOf(req)
    localOnly(req)
    rmSync(settingsFile(c().dataDir), { force: true })
    rt.reload()
    return { ok: true }
  })

  let lastCheck = 0
  /** 不带 body 测当前配置；带 body 测还没保存的配置（同样只允许本机）。 */
  app.post('/api/llm/check', async (req): Promise<{ items: CheckItem[] }> => {
    userOf(req)
    const draft = req.body && (req.body as LLMConfigInput).provider ? (req.body as LLMConfigInput) : null
    let settings = c().llm
    if (draft) {
      localOnly(req)
      const r = resolveSaved(toSaved(draft))
      if (r.error) throw new HttpError(400, r.error)
      settings = r.settings
    } else if (c().demo) throw new HttpError(409, c().configError ?? '还没有配置大模型密钥')
    if (Date.now() - lastCheck < 5000) throw new HttpError(429, '刚测过，请稍等几秒')
    lastCheck = Date.now()
    const items = await checkLLM(settings)
    if (!draft && c().asr) items.push(await checkASR(c().asr!))
    return { items }
  })
}
