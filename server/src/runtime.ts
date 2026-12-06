import { loadConfig, type Config } from './config'
import { createEngine, type Engine } from './core/engine'
import { createFileStore } from './core/store'
import { createDemoRoles } from './roles/demoRoles'
import { createLLMClient } from './roles/llm'
import { createPromptRoles } from './roles/promptRoles'
import { createPromptLoader } from './roles/prompts'
import type { Roles } from './roles/types'
import { createDemoBuddyRoles } from './buddy/demoRoles'
import { createBuddyEngine, type BuddyEngine } from './buddy/engine'
import { createBuddyRoles, type BuddyRoles } from './buddy/roles'
import { createBilling, type Billing } from './buddy/billing'
import { createDocStore } from './buddy/store'

export const buildRoles = (c: Config): Roles =>
  c.demo ? createDemoRoles(c.demoDelay) : createPromptRoles(createLLMClient(c.llm), createPromptLoader(c.promptsDir))

export const buildBuddyRoles = (c: Config): BuddyRoles =>
  c.demo ? createDemoBuddyRoles(c.demoDelay) : createBuddyRoles(createLLMClient(c.llm), createPromptLoader(c.promptsDir), c.vision)

export interface Runtime { config: Config; engine: Engine; buddy: BuddyEngine; billing: Billing; reload(): Config }

/** 配置可以在运行中重新读取：网页里保存模型设置后调用 reload()，不用重启服务。 */
export function createRuntime(): Runtime {
  const config = loadConfig()
  const engine = createEngine(createFileStore(config.dataDir), buildRoles(config), config.demo)
  let buddyRoles = { roles: buildBuddyRoles(config), demo: config.demo }
  const d = config.dataDir
  // 演示支付默认打开，方便比赛现场演示；正式上线前设 BILLING_DEMO_PAY=off 并接入真实支付
  const billing = createBilling({ accounts: createDocStore(d, 'accounts'), leads: createDocStore(d, 'leads') }, Date.now,
    { demoPay: (process.env.BILLING_DEMO_PAY ?? 'on') !== 'off' })
  const buddy = createBuddyEngine({
    books: createDocStore(d, 'books'), lessons: createDocStore(d, 'lessons'),
    studies: createDocStore(d, 'studies'), profiles: createDocStore(d, 'learners'), games: createDocStore(d, 'games'),
    memories: createDocStore(d, 'memories'), outlines: createDocStore(d, 'outlines'), models: createDocStore(d, 'models'),
  }, () => buddyRoles, Date.now, billing)
  const rt: Runtime = {
    config, engine, buddy, billing,
    reload() {
      const next = loadConfig()
      Object.assign(rt.config, { ...next, port: rt.config.port, host: rt.config.host, dataDir: rt.config.dataDir })
      engine.reconfigure(buildRoles(rt.config), rt.config.demo)
      buddyRoles = { roles: buildBuddyRoles(rt.config), demo: rt.config.demo }
      return rt.config
    },
  }
  return rt
}
