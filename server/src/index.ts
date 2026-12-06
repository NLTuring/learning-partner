import { buildApp } from './app'
import { createRuntime } from './runtime'

const rt = createRuntime()
const config = rt.config
const app = await buildApp(rt)

await app.listen({ port: config.port, host: config.host })
console.log(`Learning Partner 已启动：http://${config.host}:${config.port}`)
if (config.configError) console.warn(`⚠️ 大模型配置有误，先用演示模式运行：${config.configError}`)
else if (config.demo) console.log('当前是演示模式（没有配置大模型），AI 角色由简单规则模拟。可以在网页"设置"里接入大模型。')
else {
  const m = config.llm.models
  const from = config.source === 'ui' ? '网页设置' : '.env'
  console.log(`已连接 ${config.llmLabel}（来自${from}）：备课 ${m.skeleton}，助教 ${m.analyzer}，学生 ${m.student}，评审 ${m.evaluator}（思考模式：${config.thinking}）`)
}
