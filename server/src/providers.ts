export type Role = 'skeleton' | 'analyzer' | 'student' | 'evaluator'
export const ROLES: Role[] = ['skeleton', 'analyzer', 'student', 'evaluator']
export type Models = Record<Role, string>

/** 接口格式：OpenAI 兼容的 /chat/completions，或 Anthropic Messages 的 /v1/messages。 */
export type ApiFormat = 'openai' | 'anthropic'
/** Anthropic 接口的推理强度，从低到高。 */
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

export interface LLMSettings {
  baseUrl: string; apiKey: string; jsonMode: boolean; models: Models
  /** 不填就是 OpenAI 兼容格式。 */
  format?: ApiFormat
  /** 推理强度（只对 Anthropic 格式生效）。留空表示不开启思考、按模型默认。 */
  effort?: string
  /** 每个角色额外放进请求体的字段，例如关闭思考模式。 */
  extraBody: Record<Role, Record<string, unknown>>
  /** 打开了思考模式的角色：输出上限和超时会放宽，因为思考过程也算在里面。 */
  deep?: Partial<Record<Role, boolean>>
}
export interface ASRSettings { baseUrl: string; apiKey: string; model: string; label: string }

interface Preset {
  label: string; baseUrl: string; keyEnv: string[]; models?: Partial<Models>; modelHint?: string; keyUrl?: string
  /** 关闭 / 打开思考模式的请求字段。各家写法不同，没有的就不发。 */
  off?: Record<string, unknown>; on?: Record<string, unknown>
}

/**
 * 各家的接口地址和思考模式开关以 2026 年 11 月的官方文档为准。
 * 默认模型只给核实过的两家；豆包、智谱、硅基流动的模型名请从各自控制台复制。
 */
export const PRESETS: Record<string, Preset> = {
  deepseek: {
    label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', keyEnv: ['DEEPSEEK_API_KEY'], keyUrl: 'https://platform.deepseek.com/api_keys',
    models: { skeleton: 'deepseek-v4-pro', analyzer: 'deepseek-flash', student: 'deepseek-flash', evaluator: 'deepseek-v4-pro' },
    off: { thinking: { type: 'disabled' } }, on: { thinking: { type: 'enabled' } },
  },
  qwen: {
    label: '通义千问（阿里云百炼）', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', keyEnv: ['DASHSCOPE_API_KEY'],
    keyUrl: 'https://bailian.console.aliyun.com/',
    models: { skeleton: 'qwen-plus', analyzer: 'qwen-plus', student: 'qwen-flash', evaluator: 'qwen-plus' },
    off: { enable_thinking: false }, on: { enable_thinking: true },
  },
  doubao: {
    label: '豆包（火山方舟）', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', keyEnv: ['ARK_API_KEY'],
    keyUrl: 'https://console.volcengine.com/ark',
    off: { thinking: { type: 'disabled' } }, on: { thinking: { type: 'enabled' } },
    modelHint: '请在火山方舟控制台复制模型 ID 或推理接入点 ID，填到 LLM_MODEL。',
  },
  zhipu: {
    label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', keyEnv: ['ZHIPUAI_API_KEY', 'ZAI_API_KEY'],
    keyUrl: 'https://open.bigmodel.cn/',
    off: { thinking: { type: 'disabled' } }, on: { thinking: { type: 'enabled' } },
    modelHint: '请在智谱开放平台的模型列表里选一个，填到 LLM_MODEL。',
  },
  siliconflow: {
    label: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', keyEnv: ['SILICONFLOW_API_KEY'], keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    modelHint: '请在硅基流动模型广场复制模型名，填到 LLM_MODEL。',
  },
}

/** 拍照识别教材用的视觉模型默认值。只给确定支持图片输入的厂商；其余请在设置里填写。 */
export const VISION_DEFAULT: Record<string, string> = { qwen: 'qwen-vl-plus', zhipu: 'glm-4v-flash' }

export type Env = (key: string, fallback?: string) => string
export interface ResolvedLLM { settings: LLMSettings; provider: string; label: string; thinking: string; error: string | null }

export function resolveLLM(env: Env): ResolvedLLM {
  const provider = env('LLM_PROVIDER', env('LLM_BASE_URL') ? 'custom' : 'deepseek').toLowerCase()
  const p = PRESETS[provider]
  let error: string | null = null
  if (!p && provider !== 'custom') error = `LLM_PROVIDER 填的「${provider}」不认识，可选：${Object.keys(PRESETS).join('、')}、custom`

  const baseUrl = (env('LLM_BASE_URL') || p?.baseUrl || '').replace(/\/+$/, '')
  const apiKey = env('LLM_API_KEY') || (p?.keyEnv ?? []).map((k) => env(k)).find(Boolean) || ''
  const models = {} as Models
  for (const r of ROLES) models[r] = env(`LLM_MODEL_${r.toUpperCase()}`) || env('LLM_MODEL') || p?.models?.[r] || ''
  if (apiKey && !error) {
    if (!baseUrl) error = '自定义接口需要填 LLM_BASE_URL'
    else if (ROLES.some((r) => !models[r])) error = `还没填模型名（LLM_MODEL）。${p?.modelHint ?? ''}`
  }

  let extra: Record<string, unknown> = {}
  const raw = env('LLM_EXTRA_BODY')
  if (raw) {
    try {
      extra = JSON.parse(raw) as Record<string, unknown>
    } catch {
      error ??= 'LLM_EXTRA_BODY 不是合法的 JSON'
    }
  }
  // 只有自定义接口能选 Anthropic 格式；预设的几家都是 OpenAI 兼容地址
  const format: ApiFormat = provider === 'custom' && env('LLM_API_FORMAT').toLowerCase() === 'anthropic' ? 'anthropic' : 'openai'
  const effort = format === 'anthropic' ? env('LLM_EFFORT').toLowerCase() : ''
  if (effort && !(EFFORTS as readonly string[]).includes(effort)) error ??= `LLM_EFFORT 填的「${effort}」不认识，可选：${EFFORTS.join('、')}`
  const thinking = env('LLM_THINKING', 'off').toLowerCase()
  const extraBody = {} as LLMSettings['extraBody']
  const deepRoles: Partial<Record<Role, boolean>> = {}
  for (const r of ROLES) {
    if (format === 'anthropic') {
      // Anthropic 格式由推理强度控制思考，所有角色一样
      extraBody[r] = { ...extra }
      if (effort) deepRoles[r] = true
      continue
    }
    const deep = thinking === 'on' || (thinking === 'evaluator' && (r === 'evaluator' || r === 'skeleton'))
    const t = thinking === 'default' ? undefined : deep ? p?.on : p?.off
    extraBody[r] = { ...(t ?? {}), ...extra }
    if (deep || thinking === 'default') deepRoles[r] = true
  }
  return {
    settings: { baseUrl, apiKey, jsonMode: env('LLM_JSON_MODE', 'true') !== 'false', models, extraBody, deep: deepRoles, format, effort },
    provider, label: p?.label ?? (format === 'anthropic' ? 'Anthropic 兼容接口' : '自定义接口'), thinking, error,
  }
}

/** 在网页"设置"里保存的模型配置，存在 server/data/settings.json。 */
export interface SavedLLM {
  provider: string; apiKey: string; baseUrl?: string; model?: string
  models?: Partial<Models>; thinking?: string; extraBody?: string
  /** 视觉模型名，用于拍照导入教材。留空时用厂商的默认值。 */
  vision?: string
  /** 自定义接口的格式和推理强度。 */
  format?: ApiFormat; effort?: string
}

const LLM_KEYS = ['LLM_PROVIDER', 'LLM_API_KEY', 'LLM_BASE_URL', 'LLM_MODEL', 'LLM_THINKING', 'LLM_EXTRA_BODY', 'LLM_API_FORMAT', 'LLM_EFFORT',
  ...ROLES.map((r) => `LLM_MODEL_${r.toUpperCase()}`), ...Object.values(PRESETS).flatMap((p) => p.keyEnv)]

/** 网页里保存过配置时，大模型相关的设置全部以它为准，不再混用 .env 里的同类设置。 */
export function savedEnv(base: Env, s: SavedLLM | null): Env {
  if (!s) return base
  const v: Record<string, string> = {
    LLM_PROVIDER: s.provider, LLM_API_KEY: s.apiKey, LLM_BASE_URL: s.baseUrl ?? '', LLM_MODEL: s.model ?? '',
    LLM_THINKING: s.thinking ?? '', LLM_EXTRA_BODY: s.extraBody ?? '', LLM_API_FORMAT: s.format ?? '', LLM_EFFORT: s.effort ?? '',
  }
  for (const r of ROLES) v[`LLM_MODEL_${r.toUpperCase()}`] = s.models?.[r] ?? ''
  return (k, d = '') => (LLM_KEYS.includes(k) ? (v[k] ?? '') || d : base(k, d))
}

export const maskKey = (k: string) => (!k ? '' : k.length <= 8 ? '••••' : `${k.slice(0, 3)}••••${k.slice(-4)}`)

export function resolveASR(env: Env): ASRSettings | null {
  if (env('ASR_PROVIDER').toLowerCase() === 'siliconflow') {
    const apiKey = env('ASR_API_KEY') || env('SILICONFLOW_API_KEY') || (env('LLM_PROVIDER') === 'siliconflow' ? env('LLM_API_KEY') : '')
    return apiKey
      ? { baseUrl: 'https://api.siliconflow.cn/v1', apiKey, model: env('ASR_MODEL', 'FunAudioLLM/SenseVoiceSmall'), label: '硅基流动 SenseVoice' }
      : null
  }
  const base = env('ASR_BASE_URL')
  return base ? { baseUrl: base.replace(/\/+$/, ''), apiKey: env('ASR_API_KEY'), model: env('ASR_MODEL', 'whisper-1'), label: '自定义语音识别' } : null
}
