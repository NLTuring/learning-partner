import { loadConfig } from '../src/config'
import { checkASR, checkLLM } from '../src/roles/check'

const config = loadConfig()
if (config.configError) {
  console.error(`❌ 配置有误：${config.configError}`)
  process.exit(1)
}
if (config.demo) {
  console.log('还没有配置大模型密钥。复制 .env.example 为 .env，填上 LLM_PROVIDER 和对应的密钥后再运行。')
  process.exit(1)
}
console.log(`正在测试 ${config.llmLabel}（${config.llm.baseUrl}），思考模式：${config.thinking}\n`)
const items = await checkLLM(config.llm)
if (config.asr) items.push(await checkASR(config.asr))
for (const i of items) console.log(`${i.ok ? '✅' : '❌'} ${i.name}  ${i.ms}ms  ${i.detail}`)
const bad = items.filter((i) => !i.ok).length
console.log(bad ? `\n${bad} 项没通过，按上面的提示改 .env 后再试。` : '\n全部通过。可以运行 npm run eval 跑冒烟评测。')
process.exit(bad ? 1 : 0)
