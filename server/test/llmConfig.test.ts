import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app'
import { savedEnv } from '../src/providers'
import { createRuntime, type Runtime } from '../src/runtime'

const U = '11111111-2222-4333-8444-555555555555'
const dir = mkdtempSync(join(tmpdir(), 'feynman-cfg-'))
const KEYS = ['LLM_PROVIDER', 'LLM_API_KEY', 'DEEPSEEK_API_KEY', 'DASHSCOPE_API_KEY', 'LLM_MODEL', 'LLM_BASE_URL', 'LLM_THINKING']
const saved: Record<string, string | undefined> = {}
let rt: Runtime
let app: Awaited<ReturnType<typeof buildApp>>

beforeAll(async () => {
  for (const k of [...KEYS, 'DATA_DIR']) saved[k] = process.env[k]
  for (const k of KEYS) delete process.env[k]
  process.env.DATA_DIR = dir
  rt = createRuntime()
  app = await buildApp(rt)
})
afterAll(async () => {
  await app.close()
  for (const [k, v] of Object.entries(saved)) {
    if (v == null) delete process.env[k]
    else process.env[k] = v
  }
  rmSync(dir, { recursive: true, force: true })
})

const local = { 'x-user-id': U, host: 'localhost:5181' }
const call = (method: 'GET' | 'PUT' | 'DELETE', payload?: unknown, headers: Record<string, string> = local) =>
  app.inject({ method, url: '/api/llm/config', headers, payload: payload as never })

describe('网页里接入大模型', () => {
  it('没配置时是演示模式；网页保存后立即生效，密钥只返回打码后的样子', async () => {
    expect((await call('GET')).json()).toMatchObject({ source: 'none', editable: true, keyMasked: '' })
    const r = await call('PUT', { provider: 'deepseek', apiKey: 'sk-abcdef1234567890' })
    expect(r.statusCode).toBe(200)
    expect(rt.config.demo).toBe(false)
    expect(rt.config.source).toBe('ui')
    const v = (await call('GET')).json()
    expect(v.keyMasked).toBe('sk-••••7890')
    expect(JSON.stringify(v)).not.toContain('abcdef')
    expect(v.effective.student).toBe('deepseek-flash')
    expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')).llm.apiKey).toBe('sk-abcdef1234567890')
  })

  it('密钥留空时沿用旧的；换了接口地址就不沿用，免得把密钥发到别处', async () => {
    expect((await call('PUT', { provider: 'deepseek', thinking: 'evaluator' })).statusCode).toBe(200)
    expect(rt.config.llm.apiKey).toBe('sk-abcdef1234567890')
    expect(rt.config.thinking).toBe('evaluator')
    const r = await call('PUT', { provider: 'custom', baseUrl: 'https://evil.example.com/v1', model: 'x' })
    expect(r.statusCode).toBe(400)
    expect(r.json().error).toMatch(/密钥/)
  })

  it('配置不完整时不保存；只能在本机用 localhost 修改', async () => {
    const r = await call('PUT', { provider: 'doubao', apiKey: 'k' })
    expect(r.statusCode).toBe(400)
    expect(r.json().error).toMatch(/LLM_MODEL|模型/)
    expect(rt.config.provider).toBe('deepseek')
    const remote = await call('PUT', { provider: 'qwen', apiKey: 'k' }, { 'x-user-id': U, host: 'evil.example.com' })
    expect(remote.statusCode).toBe(403)
    expect((await call('GET', undefined, { 'x-user-id': U, host: 'evil.example.com' })).json().editable).toBe(false)
  })

  it('清除后回到 .env（这里没有 .env 配置，回到演示模式）', async () => {
    expect((await call('DELETE')).statusCode).toBe(200)
    expect(rt.config.demo).toBe(true)
    expect(rt.config.source).toBe('none')
  })

  it('网页保存的配置会盖住 .env 里所有大模型设置，不混用', () => {
    const base = (k: string, d = '') => ({ LLM_MODEL: 'env-model', DEEPSEEK_API_KEY: 'env-key', PORT: '1' } as Record<string, string>)[k] ?? d
    const env = savedEnv(base, { provider: 'qwen', apiKey: 'ui-key' })
    expect(env('LLM_MODEL')).toBe('')
    expect(env('DEEPSEEK_API_KEY')).toBe('')
    expect(env('LLM_API_KEY')).toBe('ui-key')
    expect(env('PORT')).toBe('1')
  })
})
