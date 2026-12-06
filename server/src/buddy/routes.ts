import type { FastifyInstance, FastifyReply } from 'fastify'
import { SUBJECT_LABEL, type BuddyEvent } from '../../../shared/buddy'
import { HttpError, userOf } from '../core/util'
import type { Billing } from './billing'
import type { BEmit, BuddyEngine, ImportBody } from './engine'

const idParams = { type: 'object', properties: { id: { type: 'string', maxLength: 40 } }, required: ['id'] } as const

/** 以 SSE 推送事件。第一次推送前出错仍按普通 JSON 错误返回。 */
async function sse<T>(reply: FastifyReply, run: (emit: BEmit) => Promise<T>) {
  let started = false
  const emit: BEmit = (e: BuddyEvent) => {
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

export function registerBuddyRoutes(app: FastifyInstance, engine: () => BuddyEngine, billing: Billing) {
  const E = engine
  const B = billing

  // ---------- 记忆中心 ----------
  app.get('/api/memory', async (req) => E().memory(userOf(req)))
  app.get('/api/memory/weekly', async (req) => E().weeklyReport(userOf(req)))
  app.get('/api/memory/due', async (req) => E().dueToday(userOf(req)))

  // ---------- 订阅 ----------
  app.get('/api/billing', async (req) => {
    const u = userOf(req)
    return B.view(u, await E().counts(u))
  })
  app.post('/api/billing/checkout', {
    schema: { body: { type: 'object', required: ['plan', 'cycle'], additionalProperties: false, properties: { plan: { enum: ['pro', 'school'] }, cycle: { enum: ['month', 'year'] } } } },
  }, async (req) => {
    const { plan, cycle } = req.body as { plan: 'pro' | 'school'; cycle: 'month' | 'year' }
    return B.checkout(userOf(req), plan, cycle)
  })
  app.post('/api/billing/orders/:id/pay', { schema: { params: idParams } }, async (req) => {
    const u = userOf(req)
    await B.payDemo(u, (req.params as { id: string }).id)
    return B.view(u, await E().counts(u))
  })
  app.post('/api/billing/cancel', async (req) => {
    const u = userOf(req)
    await B.cancel(u)
    return B.view(u, await E().counts(u))
  })
  app.post('/api/billing/leads', {
    schema: {
      body: {
        type: 'object', required: ['school', 'contact', 'phone'], additionalProperties: false,
        properties: {
          school: { type: 'string', minLength: 1, maxLength: 60 }, contact: { type: 'string', minLength: 1, maxLength: 30 },
          phone: { type: 'string', maxLength: 30 }, classes: { type: 'integer', minimum: 1, maximum: 500 }, note: { type: 'string', maxLength: 300 },
        },
      },
    },
  }, async (req) => B.lead(userOf(req), req.body as never))

  // ---------- 阿博的工具 ----------
  app.get('/api/lessons/:id/abo', { schema: { params: idParams } }, async (req) => E().aboTools(userOf(req), (req.params as { id: string }).id))
  app.post('/api/lessons/:id/outline', {
    schema: { params: idParams, body: { type: 'object', additionalProperties: false, properties: { focus: { type: 'string', maxLength: 200 } } } },
  }, async (req) => E().makeOutline(userOf(req), (req.params as { id: string }).id, (req.body as { focus?: string }).focus ?? ''))
  app.post('/api/lessons/:id/model', {
    schema: { params: idParams, body: { type: 'object', additionalProperties: false, properties: { problem: { type: 'string', maxLength: 600 } } } },
  }, async (req) => E().makeModel(userOf(req), (req.params as { id: string }).id, (req.body as { problem?: string }).problem ?? ''))
  app.delete('/api/outlines/:id', { schema: { params: idParams } }, async (req) => {
    await E().removeTool(userOf(req), 'outline', (req.params as { id: string }).id)
    return { ok: true }
  })
  app.delete('/api/models/:id', { schema: { params: idParams } }, async (req) => {
    await E().removeTool(userOf(req), 'model', (req.params as { id: string }).id)
    return { ok: true }
  })

  app.get('/api/books', async (req) => E().books(userOf(req)))

  app.post('/api/books', {
    bodyLimit: 8 * 1024 * 1024,
    schema: {
      body: {
        type: 'object', additionalProperties: false, required: ['title', 'subject', 'grade', 'pages'],
        properties: {
          title: { type: 'string', maxLength: 60 },
          subject: { enum: Object.keys(SUBJECT_LABEL) },
          grade: { type: 'integer', minimum: 1, maximum: 12 },
          pages: {
            type: 'array', minItems: 1, maxItems: 600,
            items: {
              type: 'object', required: ['text'], additionalProperties: false,
              properties: { page: { type: ['integer', 'null'], minimum: 0, maximum: 2000 }, text: { type: 'string', maxLength: 20000 } },
            },
          },
        },
      },
    },
  }, async (req) => ({ id: await E().importBook(userOf(req), req.body as ImportBody) }))

  app.post('/api/ocr', {
    bodyLimit: 12 * 1024 * 1024,
    schema: { body: { type: 'object', required: ['image'], properties: { image: { type: 'string', maxLength: 11 * 1024 * 1024 } } } },
  }, async (req) => {
    return E().ocr(userOf(req), (req.body as { image: string }).image)
  })

  app.delete('/api/books/:id', { schema: { params: idParams } }, async (req) => {
    await E().deleteBook(userOf(req), (req.params as { id: string }).id)
    return { ok: true }
  })
  app.get('/api/books/:id/lessons', { schema: { params: idParams } }, async (req) =>
    E().lessons(userOf(req), (req.params as { id: string }).id))

  app.post('/api/lessons/:id/prepare', { schema: { params: idParams } }, async (req) => {
    const l = await E().prepare(userOf(req), (req.params as { id: string }).id)
    return { status: l.status, error: l.error, title: l.title }
  })
  app.put('/api/lessons/:id', {
    schema: { params: idParams, body: { type: 'object', required: ['title'], properties: { title: { type: 'string', minLength: 1, maxLength: 40 } } } },
  }, async (req) => {
    await E().renameLesson(userOf(req), (req.params as { id: string }).id, (req.body as { title: string }).title)
    return { ok: true }
  })

  app.get('/api/lessons/:id/study', { schema: { params: idParams } }, async (req) =>
    E().study(userOf(req), (req.params as { id: string }).id))

  const textBody = { type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: 1000 } } } as const
  app.post('/api/lessons/:id/open', { schema: { params: idParams } }, async (req, reply) => {
    const u = userOf(req)
    return sse(reply, (emit) => E().open(u, (req.params as { id: string }).id, emit))
  })
  app.post('/api/lessons/:id/teach', { schema: { params: idParams, body: textBody } }, async (req, reply) => {
    const u = userOf(req)
    const text = (req.body as { text: string }).text
    if (!text.trim()) throw new HttpError(400, '说点什么再发送吧')
    return sse(reply, (emit) => E().teach(u, (req.params as { id: string }).id, text, emit))
  })
  app.post('/api/lessons/:id/ask', { schema: { params: idParams, body: textBody } }, async (req, reply) => {
    const u = userOf(req)
    return sse(reply, (emit) => E().ask(u, (req.params as { id: string }).id, (req.body as { text: string }).text, emit))
  })
  app.post('/api/lessons/:id/quiz', { schema: { params: idParams } }, async (req, reply) => {
    const u = userOf(req)
    return sse(reply, (emit) => E().quiz(u, (req.params as { id: string }).id, emit))
  })
  app.get('/api/lessons/:id/chess', { schema: { params: idParams } }, async (req) =>
    (await E().chessGet(userOf(req), (req.params as { id: string }).id)) ?? { game: null, steps: [] })
  app.post('/api/lessons/:id/chess', { schema: { params: idParams } }, async (req) =>
    E().chessStart(userOf(req), (req.params as { id: string }).id))
  app.post('/api/chess/:id/roll', { schema: { params: idParams } }, async (req) =>
    E().chessRoll(userOf(req), (req.params as { id: string }).id))
  app.post('/api/chess/:id/answer', {
    schema: { params: idParams, body: { type: 'object', required: ['choice'], additionalProperties: false, properties: { choice: { type: 'string', maxLength: 200 } } } },
  }, async (req) => E().chessAnswer(userOf(req), (req.params as { id: string }).id, (req.body as { choice: string }).choice))
  app.post('/api/lessons/:id/sleep', { schema: { params: idParams } }, async (req, reply) => {
    const u = userOf(req)
    return sse(reply, (emit) => E().sleep(u, (req.params as { id: string }).id, emit))
  })
}
