import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadConfig } from '../src/config'
import { CASES } from '../src/eval/cases'
import { passed, runCase, summarize, summaryLines, toMarkdown, type CaseResult } from '../src/eval/run'
import { createDemoRoles } from '../src/roles/demoRoles'
import { createLLMClient } from '../src/roles/llm'
import { createPromptRoles } from '../src/roles/promptRoles'
import { createPromptLoader } from '../src/roles/prompts'

const config = loadConfig()
const forceDemo = process.argv.includes('--demo')
if (config.configError && !forceDemo) {
  console.error(`❌ 配置有误：${config.configError}`)
  process.exit(1)
}
const demo = forceDemo || config.demo
const roles = demo ? createDemoRoles(0) : createPromptRoles(createLLMClient(config.llm), createPromptLoader(config.promptsDir))
const label = demo ? '演示规则（没有调用大模型）' : `${config.llmLabel}：${Object.entries(config.llm.models).map(([k, v]) => `${k}=${v}`).join('，')}，思考模式 ${config.thinking}`
const only = process.argv.find((a) => a.startsWith('--case='))?.slice(7)
const all = process.argv.includes('--all')

const cases = CASES.filter((x) => (only ? x.id === only : !demo || all || x.demoReady))
if (!cases.length) {
  console.error(`❌ 没有叫 ${only} 的剧本。可选：${CASES.map((x) => x.id).join('、')}`)
  process.exit(1)
}
const notes = !demo ? []
  : cases.every((x) => x.demoReady)
    ? [`演示规则只认识光合作用和梯度下降，只能跑标了 demoReady 的剧本，指标只用来检查评测流程本身。在 .env 里配置大模型后，会跑全部 ${CASES.length} 个剧本。`]
    : ['演示规则只认识光合作用和梯度下降，其余剧本的漏洞它抓不到，这次的指标没有意义，只检查流程能不能跑通。']

console.log(`冒烟评测 · ${label}\n${notes.map((n) => `${n}\n`).join('')}`)
const t0 = Date.now()
const results: CaseResult[] = []
for (const c of cases) {
  process.stdout.write(`▶ ${c.title} … `)
  const r = await runCase(c, roles, demo)
  results.push(r)
  const failed = r.checks.filter((k) => !k.ok)
  console.log(r.error ? `出错：${r.error}` : failed.length ? `${failed.length} 项没通过` : '通过', `（${(r.ms / 1000).toFixed(1)}s）`)
  for (const k of r.checks) console.log(`   ${k.ok ? '✅' : '❌'} ${k.name}${k.detail ? `：${k.detail}` : ''}`)
}
const dir = join(config.dataDir, 'eval')
mkdirSync(dir, { recursive: true })
const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}${demo ? '-demo' : ''}.md`)
writeFileSync(file, toMarkdown(results, label, notes), 'utf8')
const pass = results.filter(passed).length
console.log(`\n汇总\n\n${summaryLines(summarize(results)).join('\n')}\n`)
console.log(`${pass}/${results.length} 个剧本的检查项全部通过，用时 ${((Date.now() - t0) / 1000).toFixed(0)}s。完整对话和报告：${file}`)
process.exit(pass === results.length ? 0 : 1)
