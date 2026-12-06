import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sleep } from '../core/util'

/**
 * 按集合存 JSON 文档：data/<集合>/<id>.json。启动后按需读入并缓存在内存里；
 * 写盘按文件排队，先写临时文件再改名，和会话存储的做法一致。
 */
export interface DocStore<T extends { id: string }> {
  get(id: string): Promise<T | null>
  put(doc: T): Promise<void>
  list(filter?: (d: T) => boolean): Promise<T[]>
  remove(id: string): Promise<void>
}

const SAFE = /^[\w-]{1,80}$/

export function createDocStore<T extends { id: string }>(dataDir: string, name: string): DocStore<T> {
  const dir = join(dataDir, name)
  const cache = new Map<string, T>()
  const queues = new Map<string, Promise<void>>()
  let ready: Promise<void> | null = null
  const file = (id: string) => {
    if (!SAFE.test(id)) throw new Error(`非法的文档编号：${id}`)
    return join(dir, `${id}.json`)
  }

  const init = () =>
    (ready ??= (async () => {
      await mkdir(dir, { recursive: true })
      for (const f of await readdir(dir)) {
        if (!f.endsWith('.json')) continue
        try {
          const d = JSON.parse(await readFile(join(dir, f), 'utf8')) as T
          cache.set(d.id, d)
        } catch { /* 跳过损坏的文件 */ }
      }
    })())

  function write(id: string, body: string) {
    const f = file(id)
    const prev = queues.get(f) ?? Promise.resolve()
    const next = prev.then(async () => {
      const tmp = `${f}.${process.pid}.tmp`
      await writeFile(tmp, body, 'utf8')
      for (let i = 0; ; i++) {
        try {
          await rename(tmp, f)
          return
        } catch (e) {
          if (i >= 4) throw e
          await sleep(30 * (i + 1))
        }
      }
    })
    queues.set(f, next.catch(() => {}))
    return next
  }

  return {
    async get(id) {
      await init()
      return cache.get(id) ?? null
    },
    async put(doc) {
      await init()
      cache.set(doc.id, doc)
      await write(doc.id, JSON.stringify(doc))
    },
    async list(filter) {
      await init()
      const all = [...cache.values()]
      return filter ? all.filter(filter) : all
    },
    async remove(id) {
      await init()
      cache.delete(id)
      await (queues.get(file(id)) ?? Promise.resolve())
      await rm(file(id), { force: true })
    },
  }
}
