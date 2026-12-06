import { existsSync } from 'node:fs'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import type { StreamEvent, TurnKind } from '../../shared/types'
import type { Emit } from './core/context'
import { HttpError, isUuid, userOf } from './core/util'
import { registerLLMRoutes } from './llmRoutes'
import { PaywallError } from './buddy/billing'
import { registerBuddyRoutes } from './buddy/routes'
import type { Runtime } from './runtime'

const idParams = { type: 'object', properties: { id: { type: 'string', maxLength: 40 } }, required: ['id'] } as const

/** 以 SSE 推送事件。第一次推送前才接管响应，所以推送前抛出的错误仍按普通 JSON 错误返回。 */
async function sse(reply: FastifyReply, run: (emit: Emit) => Promise<void>) {
  let started = false
  const emit: Emit = (e: StreamEvent) => {
    if (!started) {
      started = true
      reply.hijack()
      reply.raw.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive', 'x-accel-buffering': 'no',
      })
    }
    if (!reply.raw.destroyed) reply.raw.write(`data: ${JSON.stringify(e)}\n\n`)
  }
  try {
    await run(emit)
    if (started) emit({ type: 'done' })
  } catch (e) {
    if (!started) throw e
    emit({ type: 'error', message: e instanceof HttpError ? e.message : `出错了：${(e as Error).message}` })
    emit({ type: 'done' })
  } finally {
    if (started) reply.raw.end()
  }
  return started ? reply : { ok: true }
}

export async function buildApp(rt: Runtime) {
  const { config, engine } = rt
  const app = Fastify({ logger: { level: 'warn' }, bodyLimit: 1024 * 1024 })

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, _req, reply) => {
    if (err instanceof PaywallError) return reply.status(402).send({ error: err.message, paywall: err.paywall })
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message })
    if (err.validation) return reply.status(400).send({ error: '提交的内容格式不对' })
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.message })
    app.log.error(err)
    return reply.status(500).send({ error: '服务器出错了，请稍后再试' })
  })

  registerLLMRoutes(app, rt)
  registerBuddyRoutes(app, () => rt.buddy, rt.billing)
  app.get('/api/concepts', async (req) => engine.concepts(userOf(req)))

  app.post('/api/sessions', {
    schema: {
      body: {
        type: 'object', additionalProperties: false,
        required: ['concept', 'depth', 'persona', 'mode', 'duration', 'selfRating'],
        properties: {
          concept: { type: 'string', minLength: 1, maxLength: 40 },
          material: { type: 'string', maxLength: 12000 },
          depth: { enum: ['intro', 'exam', 'pro'] },
          persona: { enum: ['kid', 'layman', 'stickler'] },
          mode: { enum: ['text', 'voice'] },
          duration: { enum: [5, 10, 15] },
          selfRating: { type: 'integer', minimum: 1, maximum: 5 },
          retakeOf: { type: 'string', maxLength: 40 },
        },
      },
    },
  }, async (req) => ({ id: await engine.create(userOf(req), req.body as never) }))

  app.post('/api/sessions/:id/prepare', {
    schema: { params: idParams, body: { type: 'object', properties: { force: { type: 'boolean' } } } },
  }, async (req) => {
    const { id } = req.params as { id: string }
    return engine.prepare(userOf(req), id, !!(req.body as { force?: boolean } | undefined)?.force)
  })

  app.post('/api/sessions/:id/open', { schema: { params: idParams } }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const u = userOf(req)
    return sse(reply, (emit) => engine.open(u, id, emit))
  })

  app.post('/api/sessions/:id/turns', {
    schema: {
      params: idParams,
      body: {
        type: 'object', required: ['text'],
        properties: { text: { type: 'string', maxLength: 2000 }, kind: { enum: ['normal', 'done_explaining', 'dont_know'] } },
      },
    },
  }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const { text, kind } = req.body as { text: string; kind?: TurnKind }
    const u = userOf(req)
    return sse(reply, (emit) => engine.turn(u, id, text, kind ?? 'normal', emit))
  })

  app.get('/api/sessions/:id', { schema: { params: idParams } }, async (req) =>
    engine.get(userOf(req), (req.params as { id: string }).id))
  app.post('/api/sessions/:id/finish', { schema: { params: idParams } }, async (req) =>
    engine.finish(userOf(req), (req.params as { id: string }).id))
  app.post('/api/sessions/:id/hint', { schema: { params: idParams } }, async (req) =>
    ({ text: await engine.hint(userOf(req), (req.params as { id: string }).id) }))

  const itemBody = (withReason: boolean) => ({
    type: 'object', required: withReason ? ['itemId', 'reason'] : ['itemId'],
    properties: { itemId: { type: 'string', maxLength: 20 }, reason: { type: 'string', minLength: 1, maxLength: 300 } },
  })
  app.post('/api/sessions/:id/dispute', { schema: { params: idParams, body: itemBody(true) } }, async (req) => {
    const { itemId, reason } = req.body as { itemId: string; reason: string }
    return engine.dispute(userOf(req), (req.params as { id: string }).id, itemId, reason)
  })
  app.post('/api/sessions/:id/out-of-scope', { schema: { params: idParams, body: itemBody(false) } }, async (req) =>
    engine.exclude(userOf(req), (req.params as { id: string }).id, (req.body as { itemId: string }).itemId))

  app.addContentTypeParser(['audio/wav', 'audio/x-wav'], { parseAs: 'buffer', bodyLimit: 12 * 1024 * 1024 }, (_req, body, done) => done(null, body))
  app.post('/api/transcribe', async (req) => {
    const u = userOf(req)
    const asr = config.asr
    if (!asr) throw new HttpError(501, '服务端没有配置语音识别')
    const audio = req.body
    if (!Buffer.isBuffer(audio) || audio.length < 2000) throw new HttpError(400, '录音太短了')
    const sid = (req.query as { session?: string }).session
    const words = isUuid(sid) ? await engine.hotwords(u, sid).catch(() => []) : []
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(audio)], { type: 'audio/wav' }), 'speech.wav')
    form.append('model', asr.model)
    if (words.length) form.append('prompt', words.join('，'))
    const res = await fetch(`${asr.baseUrl}/audio/transcriptions`, {
      method: 'POST', headers: { authorization: `Bearer ${asr.apiKey}` }, body: form, signal: AbortSignal.timeout(60000),
    })
    if (!res.ok) throw new HttpError(502, `语音识别失败（${res.status}）`)
    return { text: String(((await res.json()) as { text?: unknown }).text ?? '').trim() }
  })

  app.get('/api/me/export', async (req) => ({ ...(await engine.exportUser(userOf(req)) as object), buddy: await rt.buddy.exportUser(userOf(req)) }))
  app.delete('/api/me', async (req) => {
    const u = userOf(req)
    const n = (await engine.deleteUser(u)) + (await rt.buddy.deleteUser(u))
    await rt.billing.deleteUser(u)
    return { deleted: n }
  })

  if (existsSync(config.webDist)) {
    // wildcard 模式按请求现查文件，重新构建前端后不用重启服务
    await app.register(fastifyStatic, { root: config.webDist })
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith('/api/') ? reply.status(404).send({ error: '接口不存在' })
        // 带扩展名的路径是静态文件，找不到就 404，不要拿首页冒充（浏览器会把 HTML 当脚本执行，页面一片空白）
        : /\.\w{1,8}(\?|$)/.test(req.url) ? reply.status(404).send('Not Found')
          : reply.sendFile('index.html'))
  }
  return app
}
