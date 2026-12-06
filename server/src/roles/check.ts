import type { CheckItem } from '../../../shared/types'
import type { ASRSettings, LLMSettings, Role } from '../providers'
import { ROLES } from '../providers'
import { createLLMClient } from './llm'

const NAMES: Record<Role, string> = { skeleton: '备课老师', analyzer: '助教', student: '学生', evaluator: '评审老师' }

/** 每个用到的模型各试一次：学生试流式输出，其余试 JSON 输出。花费在一分钱以内。 */
export async function checkLLM(s: LLMSettings): Promise<CheckItem[]> {
  const llm = createLLMClient(s)
  const groups = new Map<string, Role[]>()
  for (const r of ROLES) {
    const k = `${s.models[r]}|${JSON.stringify(s.extraBody[r])}|${r === 'student'}`
    groups.set(k, [...(groups.get(k) ?? []), r])
  }
  const out: CheckItem[] = []
  for (const roles of groups.values()) {
    const r = roles[0]
    const name = `${roles.map((x) => NAMES[x]).join('、')}（${s.models[r]}）`
    const t0 = Date.now()
    try {
      if (r === 'student') {
        let first = 0
        let text = ''
        for await (const d of llm.stream(r, [{ role: 'user', content: '用一句话打个招呼，不超过 10 个字。' }], { maxTokens: 60, timeoutMs: 30000 })) {
          first ||= Date.now() - t0
          text += d
        }
        out.push({ name, ok: true, ms: Date.now() - t0, detail: `首字 ${first}ms：${text.trim().slice(0, 20)}` })
      } else {
        const j = (await llm.json(r, [
          { role: 'system', content: '你是接口连通性测试。只输出 JSON。' },
          { role: 'user', content: '请输出 {"ok": true}' },
        ], { maxTokens: 800, timeoutMs: 60000 })) as { ok?: unknown }
        out.push({ name, ok: true, ms: Date.now() - t0, detail: j && typeof j === 'object' ? 'JSON 输出正常' : '返回的不是 JSON 对象' })
      }
    } catch (e) {
      out.push({ name, ok: false, ms: Date.now() - t0, detail: (e as Error).message })
    }
  }
  return out
}

/** 0.5 秒静音的 16kHz WAV。只用来确认接口地址、密钥和模型名对不对。 */
function silentWav(): Uint8Array {
  const n = 8000
  const v = new DataView(new ArrayBuffer(44 + n * 2))
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ')
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  w(36, 'data'); v.setUint32(40, n * 2, true)
  return new Uint8Array(v.buffer)
}

export async function checkASR(a: ASRSettings): Promise<CheckItem> {
  const t0 = Date.now()
  const name = `语音识别（${a.label}：${a.model}）`
  try {
    const form = new FormData()
    form.append('file', new Blob([silentWav()], { type: 'audio/wav' }), 'check.wav')
    form.append('model', a.model)
    const res = await fetch(`${a.baseUrl}/audio/transcriptions`, {
      method: 'POST', headers: { authorization: `Bearer ${a.apiKey}` }, body: form, signal: AbortSignal.timeout(30000),
    })
    const body = (await res.text()).slice(0, 200)
    if (res.ok) return { name, ok: true, ms: Date.now() - t0, detail: '接口正常' }
    if (res.status === 400 && !/model/i.test(body)) return { name, ok: true, ms: Date.now() - t0, detail: '接口连通（测试用的静音片段被拒，属正常）' }
    const detail = res.status === 401 ? '密钥不对' : res.status === 404 ? '接口地址或模型名不对' : `返回 ${res.status}：${body.slice(0, 80)}`
    return { name, ok: false, ms: Date.now() - t0, detail }
  } catch (e) {
    return { name, ok: false, ms: Date.now() - t0, detail: `连不上：${(e as Error).message}` }
  }
}
