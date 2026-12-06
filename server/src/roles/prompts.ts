import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** 改动 server/prompts 下任何提示词时升级版本号。它记录在每次会话和报告里，便于回溯对比。 */
export const PROMPT_VERSION = 'p0.5'

export type Vars = Record<string, string | number>

/** 单遍替换：插入的值里即使含有 {{…}} 也不会再被展开。 */
export function fill(tpl: string, vars: Vars, where = 'prompt'): string {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
    if (!(k in vars)) throw new Error(`${where}：缺少变量 ${k}`)
    return String(vars[k])
  })
}

/** 每次调用都从磁盘读取，改提示词后不用重启服务。HTML 注释是写给团队看的，不发给模型。 */
export function createPromptLoader(dir: string) {
  const raw = (name: string) => readFileSync(join(dir, `${name}.md`), 'utf8').replace(/<!--[\s\S]*?-->/g, '').trim()
  return {
    raw,
    render: (name: string, vars: Vars) => fill(raw(name), vars, name),
    sections(name: string): Record<string, string> {
      const out: Record<string, string> = {}
      let key = ''
      for (const line of raw(name).split(/\r?\n/)) {
        const m = line.match(/^##\s+(\S+)/)
        if (m) {
          key = m[1]
          out[key] = ''
        } else if (key) out[key] += `${line}\n`
      }
      for (const k of Object.keys(out)) out[k] = out[k].trim()
      return out
    },
  }
}
