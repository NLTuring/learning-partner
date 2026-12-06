import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveASR, resolveLLM, savedEnv, VISION_DEFAULT, type ASRSettings, type LLMSettings, type SavedLLM } from './providers'

export type { ASRSettings, LLMSettings, Models } from './providers'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const envFile = resolve(ROOT, '.env')
if (existsSync(envFile) && typeof process.loadEnvFile === 'function') process.loadEnvFile(envFile)

const env = (k: string, d = '') => (process.env[k] ?? '').trim() || d

export interface Config {
  port: number; host: string; dataDir: string; webDist: string; promptsDir: string
  llm: LLMSettings; llmLabel: string; provider: string; thinking: string; asr: ASRSettings | null
  /** 拍照导入教材用的视觉模型。没有配置时只能导入 PDF 和文字。 */
  vision: string
  /** 大模型配置从哪来：网页里保存的、.env 里的，还是都没有。 */
  source: 'ui' | 'env' | 'none'
  /** 没有密钥，或配置有误时为 true：用规则模拟各个 AI 角色。 */
  demo: boolean
  /** 有密钥但配置不完整时的说明，启动时打印，设置页也会显示。 */
  configError: string | null
  /** 演示模式下模拟"思考""打字"的时间倍数，测试时设为 0。 */
  demoDelay: number
}

export const settingsFile = (dataDir: string) => join(dataDir, 'settings.json')

export function readSaved(dataDir: string): SavedLLM | null {
  try {
    const s = JSON.parse(readFileSync(settingsFile(dataDir), 'utf8')) as { llm?: SavedLLM }
    return s.llm?.provider ? s.llm : null
  } catch {
    return null
  }
}

export function loadConfig(): Config {
  const dataDir = resolve(ROOT, env('DATA_DIR', 'server/data'))
  const saved = readSaved(dataDir)
  const llm = resolveLLM(savedEnv(env, saved))
  return {
    port: Number(env('API_PORT', '8787')),
    host: env('HOST', '127.0.0.1'),
    dataDir,
    webDist: resolve(ROOT, 'web/dist'),
    promptsDir: resolve(ROOT, 'server/prompts'),
    llm: llm.settings, llmLabel: llm.label, provider: llm.provider, thinking: llm.thinking,
    asr: resolveASR(env),
    // Anthropic 格式的模型都能看图，没单独配视觉模型时直接用备课那个
    vision: saved?.vision || env('LLM_MODEL_VISION', VISION_DEFAULT[llm.provider] ?? (llm.settings.format === 'anthropic' ? llm.settings.models.skeleton : '')),
    source: saved ? 'ui' : llm.settings.apiKey ? 'env' : 'none',
    demo: !llm.settings.apiKey || !!llm.error,
    configError: llm.error,
    demoDelay: Number(env('DEMO_DELAY', '1')),
  }
}
